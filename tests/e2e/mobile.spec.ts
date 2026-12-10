import { expect, test } from "@playwright/test";
import { SAMPLE, currentPage, registerApi, uploadApi, waitReady } from "./helpers";

test.describe("mobile layout", () => {
  test("navigation drawer, dashboard and reader work on a phone", async ({ page, baseURL }) => {
    await registerApi(page.request, baseURL!, "mobile");
    const id = await uploadApi(page.request, SAMPLE);
    await waitReady(page.request, id);

    await page.goto("/dashboard");
    await expect(page.getByRole("button", { name: "Open navigation" })).toBeVisible();
    await page.getByRole("button", { name: "Open navigation" }).click();
    await page.getByRole("link", { name: "My Library" }).click();
    await expect(page).toHaveURL(/\/library/);
    await expect(page.getByTestId("book-card")).toHaveCount(1);

    await page.goto(`/reader/${id}`);
    await expect(page.locator("[data-page-number][data-rendered]").first()).toBeVisible();
    // the page fits the narrow screen
    const width = await page.locator("[data-page-number]").first().evaluate((e) => e.getBoundingClientRect().width);
    expect(width).toBeLessThanOrEqual(page.viewportSize()!.width);
    await page.getByRole("button", { name: "Next page" }).last().click();
    await expect.poll(() => currentPage(page)).toBe(2);
  });
});
