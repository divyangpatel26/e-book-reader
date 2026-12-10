import { expect, test } from "@playwright/test";
import { SAMPLE, closeAll, registerApi, signedInContext, uploadApi, waitReady } from "./helpers";

test.describe("authorization & private storage", () => {
  test("another user cannot read, modify or download someone else's book", async ({ browser, baseURL }) => {
    const { context: alice } = await signedInContext(browser, baseURL!);
    const bookId = await uploadApi(alice.request, SAMPLE);
    await waitReady(alice.request, bookId);
    const fileUrl = (await (await alice.request.get(`/api/books/${bookId}/file`)).json()).data.url as string;

    const { context: mallory } = await signedInContext(browser, baseURL!);
    for (const path of [`/api/books/${bookId}`, `/api/books/${bookId}/progress`, `/api/books/${bookId}/file`, `/api/books/${bookId}/cover`, `/api/books/${bookId}/highlights`, `/api/books/${bookId}/search?q=keeper`]) {
      expect((await mallory.request.get(path)).status(), path).toBe(404);
    }
    expect((await mallory.request.patch(`/api/books/${bookId}`, { data: { title: "pwned" } })).status()).toBe(404);
    expect((await mallory.request.delete(`/api/books/${bookId}`)).status()).toBe(404);
    const bulk = await (await mallory.request.post("/api/books/bulk", { data: { bookIds: [bookId], action: "delete" } })).json();
    expect(bulk.data.affected).toBe(0);
    const page = await mallory.newPage();
    const res = await page.goto(`/reader/${bookId}`);
    expect(res?.status()).toBe(404);

    // Alice's book is untouched
    expect((await alice.request.get(`/api/books/${bookId}`)).status()).toBe(200);

    // Signed URLs: valid ones work with range requests; tampered ones are rejected.
    const ranged = await alice.request.get(fileUrl, { headers: { Range: "bytes=0-1023" } });
    expect(ranged.status()).toBe(206);
    expect(ranged.headers()["content-range"]).toMatch(/^bytes 0-1023\//);
    const tampered = fileUrl.slice(0, -3) + (fileUrl.endsWith("AAA") ? "BBB" : "AAA");
    expect((await mallory.request.get(tampered)).status()).toBe(403);
    await closeAll(alice, mallory);
  });

  test("rejects cross-site mutating requests", async ({ page, baseURL }) => {
    await registerApi(page.request, baseURL!, "csrf");
    const res = await page.request.post("/api/collections", { data: { name: "x" }, headers: { Origin: "https://evil.example" } });
    expect(res.status()).toBe(403);
  });

  test("validates input on the server", async ({ page, baseURL }) => {
    await registerApi(page.request, baseURL!, "validate");
    const res = await page.request.post("/api/goals", { data: { goalType: "NOPE", targetValue: -1 } });
    expect(res.status()).toBe(422);
    expect((await res.json()).error.code).toBe("validation_error");
  });
});
