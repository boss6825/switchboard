import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { heroReady, signInWithMock } from "./helpers";

// desktop and phone sizes are enough for axe; the other projects repeat them
test.beforeEach(({}, info) => {
  test.skip(
    !["desktop-1366", "pixel-7", "iphone-13-webkit"].includes(info.project.name),
    "axe runs on a desktop and two phones",
  );
});

const scan = async (page: import("@playwright/test").Page) => {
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
  expect(await scan(page)).toEqual([]);
});

test("dashboard: no serious or critical violations", async ({ page }) => {
  await signInWithMock(page);
  await expect(page.getByRole("table")).toBeVisible();
  expect(await scan(page)).toEqual([]);
});

test("404 page: no serious or critical violations", async ({ page }) => {
  await page.goto("/missing-page");
  expect(await scan(page)).toEqual([]);
});
