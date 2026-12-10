import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { PASSWORD, closeAll, signedInContext, uniqueEmail } from "./helpers";

/**
 * Registration mode is site-wide, so this file runs in its own Playwright project
 * after the other suites (see playwright.config.ts) and always restores OPEN.
 */
test.describe.configure({ mode: "serial" });

test.describe("admin-controlled registration", () => {
  test.setTimeout(150_000);

  test("admin switches sign-ups between open, approval-required and closed", async ({ browser, baseURL }) => {
    const { context: adminCtx, email: adminEmail } = await signedInContext(browser, baseURL!);
    execFileSync("node", ["scripts/make-admin.mjs", adminEmail], { stdio: "pipe" });
    await adminCtx.clearCookies();
    await adminCtx.request.post("/api/auth/sign-in/email", { data: { email: adminEmail, password: PASSWORD }, headers: { Origin: baseURL! } });
    const admin = await adminCtx.newPage();
    const visitor = await browser.newContext({ baseURL });
    const vp = await visitor.newPage();

    const signUpViaForm = async (email: string) => {
      await vp.goto("/register");
      await vp.getByLabel("Name").fill("New Reader");
      await vp.getByLabel("Email").fill(email);
      await vp.getByLabel("Password", { exact: true }).fill(PASSWORD);
      await vp.getByLabel("Confirm password").fill(PASSWORD);
      await vp.getByRole("button", { name: "Create account" }).click();
    };

    const setMode = async (mode: "OPEN" | "APPROVAL" | "CLOSED") => {
      const saved = admin.waitForResponse((r) => r.url().endsWith("/api/admin/settings") && r.request().method() === "PATCH" && r.ok());
      await admin.getByTestId(`registration-${mode}`).click();
      await saved;
      await expect(admin.getByTestId(`registration-${mode}`)).toHaveAttribute("aria-checked", "true");
    };

    try {
      await admin.goto("/admin/users");

      // CLOSED: no form, API refuses, landing page hides "Create account"
      await setMode("CLOSED");
      await vp.goto("/register");
      await expect(vp.getByTestId("registration-closed")).toBeVisible();
      const refused = await visitor.request.post("/api/auth/sign-up/email", {
        data: { name: "x", email: uniqueEmail("closed"), password: PASSWORD },
        headers: { Origin: baseURL! },
      });
      expect(refused.status()).toBe(403);
      await vp.goto("/");
      await expect(vp.getByRole("link", { name: "Create account" })).toHaveCount(0);

      // APPROVAL: sign-up succeeds but the account waits; sign-in is blocked until approved
      await setMode("APPROVAL");
      const pendingEmail = uniqueEmail("pending");
      await signUpViaForm(pendingEmail);
      await expect(vp.getByTestId("registration-pending")).toBeVisible();

      await vp.goto("/login");
      await vp.getByLabel("Email").fill(pendingEmail);
      await vp.getByLabel("Password").fill(PASSWORD);
      await vp.getByRole("button", { name: "Sign in" }).click();
      await expect(vp.getByRole("alert").filter({ hasText: "waiting for an administrator" })).toBeVisible();

      await admin.reload();
      await expect(admin.getByText(/waiting for approval/)).toBeVisible();
      await admin.getByRole("button", { name: "Review" }).click();
      await admin.getByLabel("Search users").fill(pendingEmail);
      const row = admin.locator(`[data-testid=admin-user-row][data-email="${pendingEmail}"]`);
      await expect(row).toContainText("pending");
      await row.getByRole("button", { name: `Approve ${pendingEmail}` }).click();
      await expect(row).toHaveCount(0); // approved → leaves the "awaiting approval" list

      await vp.getByRole("button", { name: "Sign in" }).click();
      await expect(vp).toHaveURL(/\/dashboard/);

      // Reject: a second pending sign-up is deleted
      await vp.context().clearCookies();
      const rejectEmail = uniqueEmail("reject");
      await signUpViaForm(rejectEmail);
      await expect(vp.getByTestId("registration-pending")).toBeVisible();
      await admin.getByLabel("Search users").fill(rejectEmail);
      const rrow = admin.locator(`[data-testid=admin-user-row][data-email="${rejectEmail}"]`);
      await rrow.getByRole("button", { name: `Reject ${rejectEmail}` }).click();
      await admin.getByRole("button", { name: "Reject and delete" }).click();
      await expect(admin.getByText("No users match.")).toBeVisible();

      // Readers can't change the setting
      expect((await visitor.request.patch("/api/admin/settings", { data: { registrationMode: "OPEN" }, headers: { Origin: baseURL! } })).status()).toBe(401);
    } finally {
      // Always restore OPEN for other test runs
      await adminCtx.request.patch("/api/admin/settings", { data: { registrationMode: "OPEN" }, headers: { Origin: baseURL! } });
      await closeAll(visitor, adminCtx);
    }

    const open = await browser.newContext({ baseURL });
    const res = await open.request.post("/api/auth/sign-up/email", { data: { name: "x", email: uniqueEmail("open"), password: PASSWORD }, headers: { Origin: baseURL! } });
    expect(res.status()).toBe(200);
    await closeAll(open);
  });
});
