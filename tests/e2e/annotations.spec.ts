import { expect, test } from "@playwright/test";
import { SAMPLE, currentPage, openReader, registerApi, uploadApi, waitReady } from "./helpers";

test.describe("bookmarks, highlights and notes", () => {
  let bookId: string;
  test.beforeEach(async ({ page, baseURL }) => {
    await registerApi(page.request, baseURL!, "notes");
    bookId = await uploadApi(page.request, SAMPLE);
    await waitReady(page.request, bookId);
  });

  test("creates, edits, navigates to and deletes manual bookmarks", async ({ page }) => {
    await openReader(page, bookId);
    await page.getByTestId("page-input").fill("33");
    await page.getByTestId("page-input").press("Enter");
    await expect.poll(() => currentPage(page)).toBe(33);
    await page.getByTestId("reader-scroll").focus();
    await page.keyboard.press("b");
    await expect(page.getByText("Bookmarked page 33")).toBeVisible();

    // Edit title + description
    await page.getByRole("button", { name: "Edit bookmark" }).click();
    await page.getByLabel("Name").fill("Storm chapter");
    await page.getByLabel("Description (optional)").fill("Re-read this part");
    await page.getByRole("button", { name: "Save" }).click();

    await expect.poll(async () => (await (await page.request.get(`/api/books/${bookId}/bookmarks`)).json()).data).toMatchObject([
      { pageNumber: 33, title: "Storm chapter", description: "Re-read this part" },
    ]);
    // Manual bookmarks never change the automatic reading position record
    const bm = (await (await page.request.get("/api/bookmarks")).json()).data;
    expect(bm).toHaveLength(1);

    await page.goto("/bookmarks");
    await expect(page.getByText("Storm chapter")).toBeVisible();
    await page.getByText("Storm chapter").click();
    await expect.poll(() => currentPage(page)).toBe(33);

    await page.goto("/bookmarks");
    await page.getByRole("button", { name: "Delete bookmark Storm chapter" }).click();
    await expect(page.getByText("No bookmarks yet")).toBeVisible();
  });

  test("highlights selected text with a note and lists it on the highlights page", async ({ page }) => {
    await openReader(page, bookId);
    await page.getByTestId("page-input").fill("5");
    await page.getByTestId("page-input").press("Enter");
    await expect(page.locator('[data-page-number="5"] .textLayer span').first()).toBeAttached();
    await page.evaluate(() => {
      const span = [...document.querySelectorAll<HTMLElement>('[data-page-number="5"] .textLayer span')].find((s) => (s.textContent ?? "").length > 30)!;
      span.scrollIntoView({ block: "center" });
      const r = document.createRange();
      r.setStart(span.firstChild!, 0);
      r.setEnd(span.firstChild!, 20);
      getSelection()!.removeAllRanges();
      getSelection()!.addRange(r);
      span.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    });
    const pop = page.getByTestId("selection-popover");
    await expect(pop).toBeVisible();
    await pop.getByRole("button", { name: "Note" }).click();
    await pop.getByTestId("hl-color-GREEN").click();
    await pop.getByLabel("Note for this highlight").fill("Lovely line");
    await pop.getByRole("button", { name: "Save highlight" }).click();
    await expect(page.locator('[data-page-number="5"] .hl-rect').first()).toBeVisible();

    await expect.poll(async () => (await (await page.request.get(`/api/books/${bookId}/highlights`)).json()).data[0]?.notes?.[0]?.content).toBe("Lovely line");
    const [h] = (await (await page.request.get(`/api/books/${bookId}/highlights`)).json()).data;
    expect(h.highlightColor).toBe("GREEN");
    expect(h.positionData.rects[0].w).toBeGreaterThan(0);
    expect(h.positionData.rects[0].w).toBeLessThanOrEqual(1);

    await page.goto("/highlights");
    await expect(page.getByText("Lovely line")).toBeVisible();

    // Export as Markdown
    const md = await page.request.get(`/api/export?bookId=${bookId}&format=md`);
    expect(await md.text()).toContain("Lovely line");
    const annotated = await page.request.get(`/api/export?bookId=${bookId}&format=annotated`);
    expect(annotated.headers()["content-type"]).toBe("application/pdf");
  });
});
