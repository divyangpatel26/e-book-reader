import { expect, test } from "@playwright/test";
import { SAMPLE, currentPage, openReader, registerApi, serverProgress, uploadApi, waitReady } from "./helpers";

/**
 * Neon Realtime: an open reader is told the moment another device saves progress.
 * Skipped when the server has no NEON_REALTIME_* configuration.
 */
test.describe("realtime cross-device progress", () => {
  test.setTimeout(180_000);

  test("an open reader hears another device's progress live, even after the sealed query renews", async ({ page, baseURL }) => {
    await registerApi(page.request, baseURL!, "realtime");
    const bookId = await uploadApi(page.request, SAMPLE);
    await waitReady(page.request, bookId);
    const live = await page.request.post(`/api/books/${bookId}/progress/live`);
    test.skip(live.status() === 404, "Realtime not configured on this server");

    await openReader(page, bookId);
    await expect(page.getByTestId("live-status")).toHaveAttribute("data-status", "live", { timeout: 20_000 });

    const writeFromOtherDevice = async (pageNum: number) => {
      const cur = await serverProgress(page.request, bookId);
      const res = await page.request.put(`/api/books/${bookId}/progress`, {
        data: {
          currentPage: pageNum, normalizedScrollPosition: 0.1, zoomLevel: 1, readingMode: "continuous",
          baseVersion: cur?.version ?? 0, clientUpdatedAt: new Date().toISOString(), deviceId: "other-device-e2e",
        },
      });
      expect(res.status()).toBe(200);
    };

    await writeFromOtherDevice(77);
    const toast = page.getByText("You're on page 77 on another device.");
    await expect(toast).toBeVisible({ timeout: 10_000 });
    await page.getByRole("button", { name: "Jump there" }).click();
    await expect.poll(() => currentPage(page)).toBe(77);

    // Sealed queries expire after ~60 s; the client renews them. Still live afterwards:
    await page.waitForTimeout(75_000);
    await expect(page.getByTestId("live-status")).toHaveAttribute("data-status", "live");
    await writeFromOtherDevice(99);
    await expect(page.getByText("You're on page 99 on another device.")).toBeVisible({ timeout: 10_000 });
  });
});
