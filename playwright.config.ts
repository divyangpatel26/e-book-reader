import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);
const baseURL = `http://localhost:${PORT}`;

/**
 * E2E tests run against a production build (`npm run build` first).
 * The server uses a 5 MB upload limit so oversize rejection is quick to test.
 */
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 2,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1360, height: 860 } }, testIgnore: /(mobile|registration)\.spec/ },
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /mobile\.spec/ },
    // Changes the site-wide registration mode, so it runs alone after everything else.
    {
      name: "registration",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1360, height: 860 } },
      testMatch: /registration\.spec/,
      dependencies: ["desktop", "mobile"],
    },
  ],
  webServer: {
    command: `npx next start -p ${PORT}`,
    url: `${baseURL}/login`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      BETTER_AUTH_URL: baseURL,
      NEXT_PUBLIC_APP_URL: baseURL,
      MAX_UPLOAD_MB: "5",
      AUTH_RATE_LIMIT: "off",
      SKIP_RECOVERY: "1",
    },
  },
});
