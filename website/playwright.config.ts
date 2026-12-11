import { defineConfig, devices } from "@playwright/test";

// End-to-end tests against the production build, in mock API mode.
// Test files end in .spec.ts, which the repo root's `node --test` never picks up.
const PORT = Number(process.env.E2E_PORT ?? 3200);
const BASE_URL = `http://localhost:${PORT}`;

// Windows' Smart App Control blocks Playwright's own (unsigned) browsers, so on Windows the Chromium
// projects run in the installed, signed Microsoft Edge. CI (Linux) uses Playwright's Chromium.
const channel = process.platform === "win32" && !process.env.CI ? "msedge" : undefined;
const chromium = { browserName: "chromium" as const, ...(channel ? { channel } : {}) };

const iPhone = devices["iPhone 13"];
const iPadPortrait = devices["iPad (gen 7)"];
const iPadLandscape = devices["iPad (gen 7) landscape"];

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "**/*.spec.ts",
  outputDir: "test-results/playwright",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0, // a flaky test is a bug to fix, not to retry
  workers: process.env.CI ? 2 : 4, // more than 4 browsers at once overloads a laptop and times tests out
  reporter: process.env.CI
    ? [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]]
    : "list",
  timeout: 45_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "desktop-1366",
      use: { ...devices["Desktop Chrome"], ...chromium, viewport: { width: 1366, height: 768 } },
    },
    {
      name: "desktop-1920",
      use: { ...devices["Desktop Chrome"], ...chromium, viewport: { width: 1920, height: 1080 } },
    },
    { name: "pixel-7", use: { ...devices["Pixel 7"], ...chromium } },
    { name: "iphone-13", use: { ...iPhone, ...chromium } },
    { name: "ipad-portrait", use: { ...iPadPortrait, ...chromium } },
    { name: "ipad-landscape", use: { ...iPadLandscape, ...chromium } },
    { name: "iphone-13-webkit", use: { ...iPhone } },
    { name: "ipad-portrait-webkit", use: { ...iPadPortrait } },
    { name: "ipad-landscape-webkit", use: { ...iPadLandscape } },
  ],
  webServer: {
    command: `pnpm build && pnpm start -p ${PORT}`,
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
    env: {
      NEXT_PUBLIC_SITE_URL: BASE_URL,
      NEXT_PUBLIC_API_MODE: "mock",
    },
  },
});
