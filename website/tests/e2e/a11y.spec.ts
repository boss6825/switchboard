import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { heroReady, hydrated, openAccountDetails, openDashboard, signInWithMock } from "./helpers";

// desktop and phone sizes are enough for axe; the other projects repeat them
test.beforeEach(({}, info) => {
  test.skip(
    !["desktop-1366", "pixel-7", "iphone-13-webkit"].includes(info.project.name),
    "axe runs on a desktop and two phones",
  );
});

const scan = async (page: Page) => {
  // let one-off animations finish (the install command fades in), so axe sees the final colours;
  // looping ones (the mascot bob, the cord's dashes, loading shimmer) never finish and are skipped
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join(", ")})`);
};

test("landing page: no serious or critical violations", async ({ page }) => {
  await page.goto("/");
  await heroReady(page);
  expect(await scan(page)).toEqual([]);
});

test("sign-in page: no serious or critical violations", async ({ page }) => {
  await page.goto("/sign-in");
  await hydrated(page, '[data-testid="mock-sign-in"]');
  expect(await scan(page)).toEqual([]);
});

test("sign-in page with the link sent and an error shown: no serious or critical violations", async ({
  page,
}) => {
  await page.goto("/sign-in?error=nonce");
  await hydrated(page, "form");
  await page.getByLabel("Email me a sign-in link").fill("dev@example.com");
  await page.getByRole("button", { name: "Send link" }).click();
  await expect(page.getByTestId("mock-link")).toBeVisible();
  expect(await scan(page)).toEqual([]);
});

test("verify page (a used link): no serious or critical violations", async ({ page }) => {
  await page.goto("/auth/verify#token=used");
  await expect(page.getByRole("link", { name: "Get a new sign-in link" })).toBeVisible();
  expect(await scan(page)).toEqual([]);
});

test("dashboard: no serious or critical violations", async ({ page }) => {
  await openDashboard(page);
  expect(await scan(page)).toEqual([]);
});

test("Wrapped preview: no serious or critical violations", async ({ page }) => {
  await signInWithMock(page, "/wrapped");
  await page.waitForURL((url) => url.pathname === "/wrapped");
  await expect(page).toHaveTitle("Code Wrapped · Switchboard");
  await expect(page.getByRole("region", { name: "Sample Wrapped cards" })).toBeVisible();
  expect(await scan(page)).toEqual([]);
});

test("account details: no serious or critical violations", async ({ page }) => {
  await openAccountDetails(page);
  expect(await scan(page)).toEqual([]);
});

for (const path of ["/privacy", "/terms", "/stats"]) {
  test(`${path}: no serious or critical violations`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator("h1")).toBeVisible();
    expect(await scan(page)).toEqual([]);
  });
}

test("404 page: no serious or critical violations", async ({ page }) => {
  await page.goto("/missing-page");
  expect(await scan(page)).toEqual([]);
});
