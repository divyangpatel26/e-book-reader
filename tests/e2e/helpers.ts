import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { expect, type APIRequestContext, type Browser, type BrowserContext, type Page } from "@playwright/test";

export const SAMPLE = path.resolve("samples/folio-sample-book.pdf");
const GEN_DIR = path.resolve("test-results/generated");

/** Generates (once) a PDF with the given number of pages using the sample generator. */
export function generatedPdf(pages: number) {
  const file = path.join(GEN_DIR, `book-${pages}.pdf`);
  if (!existsSync(file)) {
    mkdirSync(GEN_DIR, { recursive: true });
    execFileSync("node", ["scripts/generate-sample-pdf.mjs", String(pages), file]);
  }
  return file;
}

export function uniqueEmail(tag: string) {
  return `e2e-${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.test`;
}

export const PASSWORD = "correct-horse-battery";

/** Registers a user through the auth API; the context keeps the session cookie. */
export async function registerApi(request: APIRequestContext, baseURL: string, tag = "user") {
  const email = uniqueEmail(tag);
  const res = await request.post("/api/auth/sign-up/email", {
    data: { name: `E2E ${tag}`, email, password: PASSWORD },
    headers: { Origin: baseURL },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  return email;
}

export async function loginApi(request: APIRequestContext, baseURL: string, email: string) {
  const res = await request.post("/api/auth/sign-in/email", { data: { email, password: PASSWORD }, headers: { Origin: baseURL } });
  expect(res.ok(), await res.text()).toBeTruthy();
}

export async function uploadApi(request: APIRequestContext, file: string, name = path.basename(file)) {
  const { readFileSync } = await import("node:fs");
  const res = await request.post("/api/books/upload", {
    data: readFileSync(file),
    headers: { "Content-Type": "application/pdf", "X-File-Name": encodeURIComponent(name) },
  });
  expect(res.status(), await res.text()).toBe(201);
  const { data } = await res.json();
  return data.id as string;
}

export async function waitReady(request: APIRequestContext, bookId: string, timeoutMs = 120_000) {
  const start = Date.now();
  for (;;) {
    const res = await request.get(`/api/books/${bookId}`);
    const { data } = await res.json();
    if (data.processingStatus === "READY") return data;
    if (data.processingStatus === "FAILED") throw new Error(`processing failed: ${data.processingError}`);
    if (Date.now() - start > timeoutMs) throw new Error("timed out waiting for processing");
    await new Promise((r) => setTimeout(r, 500));
  }
}

/** A fresh browser context signed in as a new or existing user ("another device"). */
export async function signedInContext(browser: Browser, baseURL: string, email?: string) {
  const context = await browser.newContext({ baseURL, viewport: { width: 1360, height: 860 } });
  if (email) await loginApi(context.request, baseURL, email);
  else email = await registerApi(context.request, baseURL);
  return { context, email };
}

export async function openReader(page: Page, bookId: string) {
  await page.goto(`/reader/${bookId}`);
  await expect(page.getByTestId("reader-scroll")).toBeVisible();
  await expect(page.locator("[data-page-number][data-rendered]").first()).toBeVisible();
}

export async function currentPage(page: Page) {
  return Number(await page.getByTestId("page-input").inputValue());
}

/** Scrolls the continuous view so the reading line sits `offset` of the way down `pageNum`. */
export async function scrollToPosition(page: Page, pageNum: number, offset: number) {
  await page.evaluate(
    async ({ pageNum, offset }) => {
      const s = document.querySelector<HTMLElement>("[data-testid=reader-scroll]")!;
      const go = () => {
        const el = document.querySelector<HTMLElement>(`[data-page-number="${pageNum}"]`);
        if (!el) return false;
        s.scrollTop = parseFloat(el.style.top) + el.offsetHeight * offset - s.clientHeight * 0.15;
        return true;
      };
      // Jump near the page first so it gets mounted by the virtualizer.
      for (let i = 0; i < 20 && !go(); i++) {
        s.scrollTop = (s.scrollHeight * (pageNum - 1)) / Number(document.querySelector("[data-testid=page-indicator]")!.textContent!.match(/of (\d+)/)![1]);
        await new Promise((r) => setTimeout(r, 100));
      }
      await new Promise((r) => setTimeout(r, 150));
      go();
    },
    { pageNum, offset },
  );
}

export async function waitSaved(page: Page) {
  await expect(page.getByTestId("sync-status")).toHaveAttribute("data-status", "saved", { timeout: 20_000 });
}

export async function serverProgress(request: APIRequestContext, bookId: string) {
  const res = await request.get(`/api/books/${bookId}/progress`);
  return (await res.json()).data as { currentPage: number; normalizedScrollPosition: number; version: number; readingMode: string };
}

export async function closeAll(...contexts: BrowserContext[]) {
  await Promise.all(contexts.map((c) => c.close()));
}
