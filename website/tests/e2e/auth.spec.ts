import { expect, test } from "@playwright/test";
import {
  dashboardLoaded,
  heroReady,
  hintCookie,
  hydrated,
  isPhone,
  isWebKit,
  screenshot,
  signInWithEmailLink,
  signInWithMock,
  watchForErrors,
} from "./helpers";

const COMMAND = "npx -y switchboard-pro install";
const MOCK_LINK_TOKEN = "mock-link-token-0123456789abcdef";
// the nav's own links (the bar's, and the menu's on small screens); by address, as one of the two is always hidden
const SIGN_IN_LINK = 'nav[aria-label="Main"] a[href="/sign-in"]';
const ACCOUNT_LINK = 'nav[aria-label="Main"] a[href="/dashboard"]';

test.describe("signed out", () => {
  for (const path of ["/dashboard", "/dashboard/", "/dashboard?welcome=1"]) {
    test(`${path} sends you to sign in, showing no account data`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/\/sign-in\?next=%2Fdashboard$/);
      await expect(page.getByRole("heading", { name: "Sign in to Switchboard" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Dev User" })).toHaveCount(0);
    });
  }

  test("/account, the old address, goes to account details (and so to sign-in)", async ({ page }) => {
    await page.goto("/account");
    await expect(page).toHaveURL(/\/sign-in\?next=%2Fdashboard%2Faccount$/);
  });

  test("the nav offers Sign in, and the landing page asks nothing of the relay", async ({ page }) => {
    await page.goto("/");
    await hydrated(page, "nav a");
    await expect(page.locator(SIGN_IN_LINK).first()).toBeAttached();
    expect(await hintCookie(page)).toBeUndefined();
  });
});

test.describe("sign in with the mock Google button", () => {
  test("reaches the dashboard, leaving nothing behind in the URL or storage", async ({ page }, info) => {
    const problems = watchForErrors(page);
    await signInWithMock(page);
    await expect(page).toHaveURL(/\/dashboard$/);
    await dashboardLoaded(page);
    for (const panel of ["Get your Wrapped", "Coming soon"]) {
      await expect(page.getByRole("region", { name: panel, exact: true })).toBeVisible();
    }
    const stored = await page.evaluate(() => ({
      local: Object.keys(localStorage),
      session: Object.keys(sessionStorage),
      url: location.href,
    }));
    expect(stored.local).toEqual([]); // no pending sign-in left over
    expect(stored.session).toEqual(["sb_mock_store"]); // the mock relay's own data, in this tab only
    expect(stored.url).not.toMatch(/token|credential|session|email/i);
    expect(await hintCookie(page)).toBe("1");
    expect(problems).toEqual([]);
    await screenshot(page, info, "dashboard", true);
  });

  test("the dashboard is never cached", async ({ page }) => {
    await signInWithMock(page);
    await expect(page).toHaveURL(/\/dashboard$/);
    const response = await page.request.get("/dashboard");
    expect(response.headers()["cache-control"]).toContain("no-store");
  });

  test("after sign-in the hero shows the install command and the nav says Dashboard", async ({
    page,
  }, info) => {
    await signInWithMock(page, "/#start");
    await expect(page).toHaveURL(/\/#start$/);
    await heroReady(page);
    const hero = page.locator("header#start");
    await expect(hero.getByText(COMMAND)).toBeVisible();
    await expect(hero.getByRole("link", { name: "Dashboard" })).toHaveAttribute("href", "/dashboard");
    await expect(hero.getByRole("link", { name: "Get your Wrapped" })).toHaveCount(0);
    await expect(page.locator(ACCOUNT_LINK).first()).toHaveText("Dashboard");
    await expect(page.locator(SIGN_IN_LINK)).toHaveCount(0);
    await screenshot(page, info, "landing-signed-in");
  });

  test("already signed in: the sign-in page goes straight on", async ({ page }) => {
    await signInWithMock(page);
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto("/sign-in?next=%2Fstats");
    await expect(page).toHaveURL(/\/stats$/);
  });

  test("/account goes to account details when signed in", async ({ page }) => {
    await signInWithMock(page);
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto("/account");
    await expect(page).toHaveURL(/\/dashboard\/account$/);
    await dashboardLoaded(page);
  });

  test("signing out returns to the landing page, and the dashboard is closed again", async ({ page }) => {
    await signInWithMock(page);
    await dashboardLoaded(page);
    await hydrated(page, "main button");
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/$/);
    expect(await hintCookie(page)).toBeUndefined();
    await expect(page.locator(SIGN_IN_LINK).first()).toBeAttached();
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/sign-in\?next=%2Fdashboard$/);
  });

  for (const next of ["https://evil.com", "//evil.com", "/\\evil.com", "javascript:alert(1)"]) {
    test(`?next=${next} stays on this site`, async ({ page, baseURL }) => {
      await signInWithMock(page, next);
      await page.waitForURL((url) => url.pathname === "/dashboard");
      expect(new URL(page.url()).origin).toBe(new URL(baseURL!).origin);
    });
  }

  test("a relay failure shows the dashboard's error, with Try again", async ({ page, context, baseURL }) => {
    await signInWithMock(page);
    await dashboardLoaded(page);
    await context.addCookies([{ name: "sb_mock_scenario", value: "error", url: baseURL! }]);
    await page.reload();
    await expect(
      page.getByText("Couldn't load your account. Check your connection and try again."),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
    await expect(page).toHaveURL(/\/dashboard$/); // an error is not "signed out"
    await context.clearCookies({ name: "sb_mock_scenario" });
    await page.getByRole("button", { name: "Try again" }).click();
    await dashboardLoaded(page);
  });
});

test.describe("sign in with an emailed link", () => {
  test("the link signs you in and goes to the dashboard, the token gone from the address bar", async ({
    page,
  }) => {
    const problems = watchForErrors(page);
    await signInWithEmailLink(page);
    await page.waitForURL((url) => url.pathname === "/dashboard");
    await dashboardLoaded(page);
    expect(page.url()).not.toContain(MOCK_LINK_TOKEN);
    expect(await hintCookie(page)).toBe("1");
    expect(problems).toEqual([]);
  });

  test("goes back to where the sign-in started (?next=)", async ({ page }) => {
    await signInWithEmailLink(page, "/stats");
    await expect(page).toHaveURL(/\/stats$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Installed on this many computers" }),
    ).toBeVisible();
  });

  test("opened in a new tab, as from an email client, it still finds ?next=", async ({ page, context }) => {
    await page.goto("/wrapped");
    await expect(page).toHaveURL(/\/sign-in\?next=%2Fwrapped$/);
    await hydrated(page, "form");
    await page.getByLabel("Email me a sign-in link").fill("dev@example.com");
    await page.getByRole("button", { name: "Send link" }).click();
    const href = await page.getByTestId("mock-link").getAttribute("href");
    const tab = await context.newPage();
    await tab.goto(href!);
    await expect(tab).toHaveURL(/\/wrapped$/);
    await expect(tab.getByRole("heading", { name: "Your code, Wrapped." })).toBeVisible();
    await tab.close();
  });

  test("a used or wrong link says so, and offers a new one", async ({ page }) => {
    await page.goto("/auth/verify#token=not-the-mock-token");
    await expect(
      page.getByText("This sign-in link expired or was already used; ask for a new one."),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Get a new sign-in link" })).toHaveAttribute(
      "href",
      "/sign-in",
    );
    expect(page.url()).not.toContain("not-the-mock-token");
    expect(await hintCookie(page)).toBeUndefined();
  });

  test("a link with no token says so", async ({ page }) => {
    await page.goto("/auth/verify");
    await expect(page.getByText("This link has no sign-in code. Ask for a new link.")).toBeVisible();
  });

  test("a refused address shows the reason and no link", async ({ page }) => {
    await page.goto("/sign-in");
    await hydrated(page, "form");
    await page.getByLabel("Email me a sign-in link").fill("not-an-email");
    await page.getByRole("button", { name: "Send link" }).click();
    await expect(page.getByText("That does not look like an email address.")).toBeVisible();
    await expect(page.getByTestId("mock-link")).toHaveCount(0);
  });
});

test.describe("back from Google", () => {
  test("an error from the relay lands on the sign-in page with its message", async ({ page }) => {
    await page.goto("/?signin_error=nonce");
    await expect(page).toHaveURL(/\/sign-in\?error=nonce$/);
    await expect(page.getByText(/started in another tab or took too long/)).toBeVisible();
  });
});

test.describe("copy the install command", () => {
  test("copies the exact command, with the right message for the device", async ({ page, context }, info) => {
    if (!isWebKit(info)) await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await signInWithMock(page, "/#start");
    await heroReady(page);
    await hydrated(page, "header#start code");
    await page.locator("header#start").getByRole("button", { name: "Copy" }).click();
    if (isPhone(info) || info.project.use.hasTouch) {
      await expect(
        page.getByRole("status").filter({ hasText: "paste it in your computer's terminal" }),
      ).toBeVisible();
    } else {
      await expect(page.locator("header#start").getByRole("button", { name: "Copied" })).toBeVisible();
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
    await page.locator("header#start").getByRole("button", { name: "Copy" }).click();
    await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe(COMMAND);
  });
});

test.describe("in-app browsers", () => {
  test("Instagram's browser is asked to open a real browser, and keeps the email link", async ({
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
    await expect(page.getByLabel("Email me a sign-in link")).toBeVisible();
    await context.close();
  });
});
