import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { SAMPLE, registerApi, uploadApi, waitReady } from "./helpers";

test.describe("upload & library", () => {
  test.beforeEach(async ({ page, baseURL }) => {
    await registerApi(page.request, baseURL!, "upload");
  });

  test("uploads a valid PDF through the UI and processes it into a book", async ({ page }) => {
    await page.goto("/library");
    await page.getByRole("button", { name: "Upload book" }).first().click();
    await page.getByTestId("upload-input").setInputFiles(SAMPLE);
    const row = page.getByTestId("upload-row").first();
    await expect(row).toHaveAttribute("data-state", "done", { timeout: 60_000 });
    await page.keyboard.press("Escape");
    const card = page.getByTestId("book-card").first();
    await expect(card).toContainText("The Keeper");
    await expect(card).toContainText("120 pages");

    // Book details: metadata + table of contents extracted from the PDF
    const id = await card.getAttribute("data-book-id");
    const detail = await (await page.request.get(`/api/books/${id}`)).json();
    expect(detail.data.author).toBe("Folio Sample Press");
    expect(detail.data.toc.length).toBe(14);
    expect(detail.data.hasTextLayer).toBe(true);
    expect((await page.request.get(`/api/books/${id}/cover`)).headers()["content-type"]).toBe("image/jpeg");
  });

  test("rejects a non-PDF file even with a .pdf name", async ({ page }) => {
    const res = await page.request.post("/api/books/upload", {
      data: Buffer.from("<html><body>not a pdf</body></html>".repeat(100)),
      headers: { "Content-Type": "application/pdf", "X-File-Name": "fake.pdf" },
    });
    expect(res.status()).toBe(415);
    expect((await res.json()).error.code).toBe("not_pdf");

    await page.goto("/library");
    await page.getByRole("button", { name: "Upload book" }).first().click();
    await page.getByTestId("upload-input").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
    await expect(page.getByTestId("upload-row").first()).toHaveAttribute("data-state", "failed");
    await expect(page.getByTestId("upload-row").first()).toContainText("Only PDF files");
  });

  test("rejects files over the size limit", async ({ page }) => {
    const big = Buffer.concat([readFileSync(SAMPLE), Buffer.alloc(6 * 1024 * 1024)]); // limit is 5 MB in e2e
    const res = await page.request.post("/api/books/upload", {
      data: big,
      headers: { "Content-Type": "application/pdf", "X-File-Name": "big.pdf" },
    });
    expect(res.status()).toBe(413);
  });

  test("detects duplicates", async ({ page }) => {
    const id = await uploadApi(page.request, SAMPLE);
    await waitReady(page.request, id);
    const res = await page.request.post("/api/books/upload", {
      data: readFileSync(SAMPLE),
      headers: { "Content-Type": "application/pdf", "X-File-Name": "again.pdf" },
    });
    expect(res.status()).toBe(409);
    expect((await res.json()).error.details.bookId).toBe(id);
  });

  test("search, favorite and delete a book", async ({ page }) => {
    const id = await uploadApi(page.request, SAMPLE);
    await waitReady(page.request, id);
    await page.goto("/library");
    await page.getByLabel("Search library").fill("keeper");
    await expect(page.getByTestId("book-card")).toHaveCount(1);
    await page.getByLabel("Search library").fill("zzzz-no-match");
    await expect(page.getByText("No matching books")).toBeVisible();
    await page.getByLabel("Search library").fill("");

    await page.getByTestId("book-card").first().hover();
    const saved = page.waitForResponse((r) => r.url().endsWith(`/api/books/${id}`) && r.request().method() === "PATCH");
    await page.getByRole("button", { name: "Add to favorites" }).first().click();
    await saved;
    await page.goto("/favorites");
    await expect(page.getByTestId("book-card")).toHaveCount(1);

    await page.getByRole("button", { name: /Actions for/ }).first().click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("button", { name: "Delete permanently" }).click();
    await expect(page.getByText("No favorites yet")).toBeVisible();
    expect((await page.request.get(`/api/books/${id}`)).status()).toBe(404);
  });
});
