import { expect, test } from "@playwright/test";
import {
  heroReady,
  hydrated,
  isPhone,
  isWebKit,
  screenshot,
  signInWithMock,
  watchForErrors,
} from "./helpers";

const COMMAND = "npx -y switchboard-pro install";

test.describe("signed out", () => {
  for (const path of ["/dashboard", "/dashboard/", "/dashboard/x/../", "/dashboard?tab=usage"]) {
    test(`${path} redirects to sign-in`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/\/sign-in\?next=%2Fdashboard/);
      await expect(page.getByRole("heading", { name: "Sign in to Switchboard" })).toBeVisible();
    });
  }

  test("other spellings never show the dashboard", async ({ page }) => {
    for (const path of ["/Dashboard", "/DASHBOARD", "/%64ashboard", "/x/../dashboard"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: "Dev User" })).toHaveCount(0);
      await expect(page.getByText("Connected agents")).toHaveCount(0);
    }
  });
});

test.describe("sign in and out", () => {
  test("mock sign-in reaches the dashboard, leaving nothing in storage or the URL", async ({
    page,
  }, info) => {
    const problems = watchForErrors(page);
    await signInWithMock(page);
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("heading", { level: 1, name: "Dev User" })).toBeVisible();
    await expect(page.getByRole("table")).toBeVisible();
    await expect(page.locator('[data-state="loading"]')).toHaveCount(0);
    const stored = await page.evaluate(() => ({
      local: Object.keys(localStorage),
      session: Object.keys(sessionStorage),
      url: location.href,
    }));
    expect(stored.local).toEqual([]);
    expect(stored.session).toEqual([]);
    expect(stored.url).not.toMatch(/token|credential|session|email/i);
    expect(problems).toEqual([]);
    await screenshot(page, info, "dashboard", true);
  });

  test("the dashboard is never cached", async ({ page }) => {
    await signInWithMock(page);
    await expect(page).toHaveURL(/\/dashboard$/);
    const response = await page.request.get("/dashboard");
    expect(response.headers()["cache-control"]).toContain("no-store");
  });

  test("after sign-in the hero shows the install command", async ({ page }, info) => {
    await signInWithMock(page, "/#start");
    await expect(page).toHaveURL(/\/#start$/);
    await heroReady(page);
    await expect(page.getByText(COMMAND)).toBeVisible();
    await expect(page.getByRole("link", { name: /Sign in with Google/ })).toHaveCount(0);
    await screenshot(page, info, "landing-signed-in");
  });

  test("signing out returns to the landing page", async ({ page }) => {
    await signInWithMock(page);
    await expect(page).toHaveURL(/\/dashboard$/);
    await hydrated(page, "main button");
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/sign-in/);
  });

  for (const next of ["https://evil.com", "//evil.com", "/\\evil.com", "javascript:alert(1)"]) {
    test(`?next=${next} stays on this site`, async ({ page, baseURL }) => {
      await signInWithMock(page, next);
      await page.waitForURL((url) => url.pathname === "/dashboard");
      expect(new URL(page.url()).origin).toBe(new URL(baseURL!).origin);
    });
  }

  test("a backend failure shows the error page", async ({ page, context, baseURL }) => {
    await signInWithMock(page);
    await expect(page).toHaveURL(/\/dashboard$/);
    await context.addCookies([{ name: "sb_mock_scenario", value: "error", url: baseURL! }]);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Something went wrong." })).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  });
});

test.describe("copy the install command", () => {
  test("copies the exact command, with the right message for the device", async ({ page, context }, info) => {
    if (!isWebKit(info)) await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await signInWithMock(page, "/#start");
    await heroReady(page);
    await hydrated(page, "header#start code");
    await page.getByRole("button", { name: "Copy" }).first().click();
    if (isPhone(info) || info.project.use.hasTouch) {
      await expect(
        page.getByRole("status").filter({ hasText: "paste it in your computer's terminal" }),
      ).toBeVisible();
    } else {
      await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
    }
    if (!isWebKit(info)) expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(COMMAND);
  });

  test("falls back to selecting the text when the clipboard is blocked", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: () => Promise.reject(new Error("blocked")) },
      });
    });
    await signInWithMock(page, "/#start");
    await hydrated(page, "header#start code");
    await page.getByRole("button", { name: "Copy" }).first().click();
    await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe(COMMAND);
  });
});

test.describe("in-app browsers", () => {
  test("Instagram's browser gets an Open in browser message instead of Google sign-in", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 300.0.0",
    });
    const page = await context.newPage();
    await page.goto("/sign-in");
    await expect(page.getByTestId("webview-notice")).toContainText("Instagram");
    await expect(page.getByTestId("mock-sign-in")).toHaveCount(0);
    await context.close();
  });
});
