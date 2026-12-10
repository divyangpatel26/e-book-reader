import { expect, test } from "@playwright/test";
import {
  SAMPLE, closeAll, currentPage, openReader, registerApi, scrollToPosition, serverProgress, signedInContext, uploadApi, waitReady, waitSaved,
} from "./helpers";

test.describe("reader & automatic reading progress", () => {
  let bookId: string;

  test.beforeEach(async ({ page, baseURL }) => {
    await registerApi(page.request, baseURL!, "reader");
    bookId = await uploadApi(page.request, SAMPLE);
    await waitReady(page.request, bookId);
  });

  test("navigates pages with the toolbar, keyboard and jump-to-page", async ({ page }) => {
    await openReader(page, bookId);
    await expect(page.getByTestId("page-indicator")).toContainText("of 120");
    await page.getByTestId("page-input").fill("42");
    await page.getByTestId("page-input").press("Enter");
    await expect.poll(() => currentPage(page)).toBe(42);
    await page.getByRole("button", { name: "Next page" }).last().click();
    await expect.poll(() => currentPage(page)).toBe(43);
    await page.getByTestId("reader-scroll").focus();
    await page.keyboard.press("End");
    await expect.poll(() => currentPage(page)).toBe(120);
    await page.keyboard.press("Home");
    await expect.poll(() => currentPage(page)).toBe(1);
  });

  test("auto-saves and restores the exact position after a refresh", async ({ page }) => {
    await openReader(page, bookId);
    await scrollToPosition(page, 37, 0.62);
    await expect
      .poll(async () => {
        const s = await serverProgress(page.request, bookId);
        return s ? `${s.currentPage}:${s.normalizedScrollPosition.toFixed(1)}` : "";
      }, { timeout: 20_000 })
      .toBe("37:0.6");
    const before = await page.getByTestId("reader-scroll").evaluate((e) => e.scrollTop);

    await page.reload();
    await expect(page.locator("[data-page-number][data-rendered]").first()).toBeVisible();
    await expect.poll(() => currentPage(page)).toBe(37);
    const after = await page.getByTestId("reader-scroll").evaluate((e) => e.scrollTop);
    expect(Math.abs(after - before)).toBeLessThan(4);
  });

  test("saves on close without waiting for the debounce, and resumes after signing in again", async ({ browser, baseURL }) => {
    const { context: a, email } = await signedInContext(browser, baseURL!);
    const id = await uploadApi(a.request, SAMPLE);
    await waitReady(a.request, id);
    const pa = await a.newPage();
    await openReader(pa, id);
    await scrollToPosition(pa, 64, 0.4);
    await pa.waitForTimeout(300); // well under the sync debounce
    await pa.close({ runBeforeUnload: true }); // tab closed → keepalive flush
    await a.close();

    // "Next day", new session, same account
    const { context: b } = await signedInContext(browser, baseURL!, email);
    const pb = await b.newPage();
    await pb.goto("/dashboard");
    await expect(pb.getByTestId("continue-hero")).toContainText("Page 64 of 120");
    await pb.getByTestId("resume-reading").click();
    await expect(pb.locator("[data-page-number][data-rendered]").first()).toBeVisible();
    await expect.poll(() => currentPage(pb)).toBe(64);
    await closeAll(b);
  });

  test("synchronizes position between two devices", async ({ browser, baseURL, page }) => {
    await openReader(page, bookId);
    await scrollToPosition(page, 80, 0.3);
    await waitSaved(page);

    // Phone-sized second device for the same account
    const cookies = await page.context().cookies();
    const phone = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await phone.addCookies(cookies);
    const pp = await phone.newPage();
    await openReader(pp, bookId);
    await expect.poll(() => currentPage(pp)).toBe(80);
    await closeAll(phone);
  });

  test("reads offline, keeps progress locally, and syncs after reconnecting", async ({ page, context }) => {
    await openReader(page, bookId);
    await scrollToPosition(page, 10, 0.2);
    await waitSaved(page);

    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await scrollToPosition(page, 12, 0.5);
    await expect(page.getByTestId("sync-status")).toHaveAttribute("data-status", "offline");
    expect((await page.evaluate(async () => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith("folio:progress:"))!)!)))).toMatchObject({
      synced: false,
      position: { page: 12 },
    });

    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await waitSaved(page);
    expect((await serverProgress(page.request, bookId)).currentPage).toBe(12);
  });

  test("a stale offline device never overwrites newer progress from another device", async ({ page, context, browser, baseURL }) => {
    await openReader(page, bookId);
    await scrollToPosition(page, 20, 0.1);
    await waitSaved(page);

    // Device A goes offline and keeps reading (page 25)…
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await scrollToPosition(page, 25, 0.1);
    await expect(page.getByTestId("sync-status")).toHaveAttribute("data-status", "offline");

    // …meanwhile device B reads further, online, later (page 90).
    const b = await browser.newContext({ baseURL });
    await b.addCookies(await context.cookies());
    const pb = await b.newPage();
    await openReader(pb, bookId);
    await scrollToPosition(pb, 90, 0.1);
    await waitSaved(pb);
    await closeAll(b);

    // Device A reconnects: its write is based on an old version → conflict, not an overwrite.
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(page.getByRole("alert").filter({ hasText: "on another device" })).toBeVisible();
    expect((await serverProgress(page.request, bookId)).currentPage).toBe(90);

    // Choosing the other device's position navigates there.
    await page.getByRole("button", { name: "Go to page 90" }).click();
    await expect.poll(() => currentPage(page)).toBe(90);
  });

  test("switches reading modes and remembers the mode", async ({ page }) => {
    await openReader(page, bookId);
    await page.getByRole("button", { name: "Reading mode" }).click();
    await page.getByRole("menuitem", { name: /Two-page/ }).click();
    await expect(page.locator("[data-page-number]").first()).toBeVisible();
    await page.getByRole("button", { name: "Next page" }).last().click();
    await waitSaved(page);
    expect((await serverProgress(page.request, bookId)).readingMode).toBe("double");
    await page.reload();
    await expect(page.getByRole("button", { name: "Reading mode" })).toContainText(/Two-page|/);
    expect((await serverProgress(page.request, bookId)).readingMode).toBe("double");
  });

  test("searches inside the book and jumps to the result", async ({ page }) => {
    await openReader(page, bookId);
    await page.getByRole("button", { name: "Search in book" }).click();
    await page.getByTestId("book-search-input").fill("Gulls in Spring");
    await page.getByTestId("book-search-input").press("Enter");
    await expect(page.getByTestId("search-hit").first()).toBeVisible();
    await page.getByTestId("search-hit").nth(1).click();
    await expect.poll(() => currentPage(page)).toBeGreaterThan(2);
    await expect(page.locator(".search-rect.active")).toBeVisible();
  });
});
