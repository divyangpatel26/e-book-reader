import { expect, test } from "@playwright/test";
import { currentPage, generatedPdf, openReader, registerApi, scrollToPosition, serverProgress, uploadApi, waitReady, waitSaved } from "./helpers";

test.describe("large documents", () => {
  test.setTimeout(240_000);

  test("opens a 1,000-page PDF with virtualized rendering", async ({ page, baseURL }) => {
    await registerApi(page.request, baseURL!, "large");
    const file = generatedPdf(1000);
    const id = await uploadApi(page.request, file, "thousand-pages.pdf");
    const book = await waitReady(page.request, id, 200_000);
    expect(book.totalPages).toBe(1000);

    await openReader(page, id);
    await page.getByTestId("page-input").fill("900");
    await page.getByTestId("page-input").press("Enter");
    await expect.poll(() => currentPage(page)).toBe(900);
    await expect(page.locator('[data-page-number="900"][data-rendered]')).toBeVisible();

    // Only a handful of pages are mounted, and only nearby ones hold canvases.
    const mounted = await page.locator("[data-page-number]").count();
    const canvases = await page.locator("[data-page-number] canvas").count();
    expect(mounted).toBeLessThan(12);
    expect(canvases).toBeLessThan(8);

    await scrollToPosition(page, 901, 0.5);
    await waitSaved(page);
    expect((await serverProgress(page.request, id)).currentPage).toBe(901);
  });
});
