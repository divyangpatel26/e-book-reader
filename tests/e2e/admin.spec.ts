import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { PASSWORD, SAMPLE, closeAll, signedInContext, uploadApi, waitReady } from "./helpers";

function makeAdmin(email: string) {
  execFileSync("node", ["scripts/make-admin.mjs", email], { stdio: "pipe" });
}

test.describe("admin panel", () => {
  test.setTimeout(150_000);

  test("readers can't see or call the admin panel", async ({ browser, baseURL }) => {
    const { context } = await signedInContext(browser, baseURL!);
    const page = await context.newPage();
    expect((await page.goto("/admin"))?.status()).toBe(404);
    expect((await context.request.get("/api/admin/overview")).status()).toBe(403);
    expect((await context.request.get("/api/admin/users")).status()).toBe(403);
    expect((await context.request.post("/api/auth/admin/set-role", { data: { userId: "x", role: "admin" } })).ok()).toBe(false);
    await page.goto("/dashboard");
    await expect(page.getByRole("link", { name: "Admin" })).toHaveCount(0);
    await closeAll(context);
  });

  test("admin manages users: overview, ban/unban, roles, impersonation, delete", async ({ browser, baseURL }) => {
    // A reader with a book, and an admin.
    const { context: reader, email: readerEmail } = await signedInContext(browser, baseURL!);
    const bookId = await uploadApi(reader.request, SAMPLE);
    await waitReady(reader.request, bookId);
    const fileUrl = (await (await reader.request.get(`/api/books/${bookId}/file`)).json()).data.url as string;

    const { context: adminCtx, email: adminEmail } = await signedInContext(browser, baseURL!);
    makeAdmin(adminEmail);
    await adminCtx.clearCookies();
    await adminCtx.request.post("/api/auth/sign-in/email", { data: { email: adminEmail, password: PASSWORD }, headers: { Origin: baseURL! } });
    const page = await adminCtx.newPage();

    // Overview
    await page.goto("/dashboard");
    await page.getByRole("link", { name: "Admin" }).first().click();
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByTestId("admin-tile-Users")).toBeVisible();
    await expect(page.getByText("Service health")).toBeVisible();

    // Find the reader
    await page.getByRole("link", { name: "Users" }).last().click();
    await page.getByLabel("Search users").fill(readerEmail);
    const row = page.locator(`[data-testid=admin-user-row][data-email="${readerEmail}"]`);
    await expect(row).toBeVisible();
    await expect(row).toContainText("1"); // one book

    // Ban → reader is signed out and can't sign back in
    await row.getByRole("button", { name: `Actions for ${readerEmail}` }).click();
    await page.getByRole("menuitem", { name: "Ban…" }).click();
    await page.getByLabel("Reason (shown to admins only)").fill("e2e test");
    await page.getByRole("button", { name: "Ban user" }).click();
    await expect(row).toContainText("banned");
    expect((await reader.request.get("/api/books")).status()).toBe(401);
    const blocked = await reader.request.post("/api/auth/sign-in/email", { data: { email: readerEmail, password: PASSWORD }, headers: { Origin: baseURL! } });
    expect(blocked.ok()).toBe(false);
    expect(await blocked.text()).toContain("suspended");

    // Unban → can sign in again
    await row.getByRole("button", { name: `Actions for ${readerEmail}` }).click();
    await page.getByRole("menuitem", { name: "Unban" }).click();
    await expect(row).not.toContainText("banned");
    const back = await reader.request.post("/api/auth/sign-in/email", { data: { email: readerEmail, password: PASSWORD }, headers: { Origin: baseURL! } });
    expect(back.ok()).toBe(true);

    // Role: make admin, then remove
    await row.getByRole("button", { name: `Actions for ${readerEmail}` }).click();
    await page.getByRole("menuitem", { name: "Make admin" }).click();
    await expect(row.getByText("admin", { exact: true })).toBeVisible();
    await row.getByRole("button", { name: `Actions for ${readerEmail}` }).click();
    await page.getByRole("menuitem", { name: "Remove admin role" }).click();
    await expect(row.getByText("admin", { exact: true })).toHaveCount(0);

    // Impersonate → banner, reader's library → stop
    await row.getByRole("button", { name: `Actions for ${readerEmail}` }).click();
    await page.getByRole("menuitem", { name: "View as this user" }).click();
    await expect(page.getByText("You are viewing Folio as")).toBeVisible();
    await expect(page.getByText(readerEmail).first()).toBeVisible();
    await page.getByRole("button", { name: "Stop impersonating" }).click();
    await expect(page).toHaveURL(/\/admin\/users/);
    await expect(page.getByText("You are viewing Folio as")).toHaveCount(0);

    // Books tab lists the reader's book
    await page.getByRole("link", { name: "Books" }).last().click();
    await page.getByLabel("Search books").fill(readerEmail);
    await expect(page.getByTestId("admin-book-row")).toHaveCount(1);

    // Delete the account → data and stored files are gone
    await page.getByRole("link", { name: "Users" }).last().click();
    await page.getByLabel("Search users").fill(readerEmail);
    await row.getByRole("button", { name: `Actions for ${readerEmail}` }).click();
    await page.getByRole("menuitem", { name: "Delete account…" }).click();
    await page.getByRole("button", { name: "Delete permanently" }).click();
    await expect(page.getByText("No users match.")).toBeVisible();
    await expect.poll(async () => (await adminCtx.request.get(fileUrl.startsWith("http") ? fileUrl : `${baseURL}${fileUrl}`)).status(), { timeout: 15_000 }).toBe(404);

    // The admin can't lock themselves out from their own row
    await page.getByLabel("Search users").fill(adminEmail);
    const self = page.locator(`[data-testid=admin-user-row][data-email="${adminEmail}"]`);
    await self.getByRole("button", { name: `Actions for ${adminEmail}` }).click();
    await expect(page.getByRole("menuitem", { name: "Remove admin role" })).toBeDisabled();
    await expect(page.getByRole("menuitem", { name: "Ban…" })).toBeDisabled();
    await expect(page.getByRole("menuitem", { name: "Delete account…" })).toBeDisabled();

    await closeAll(reader, adminCtx);
  });
});
