import { expect, test } from "@playwright/test";
import { hydrated, isPhone, screenshot } from "./helpers";

test.describe("phone and tablet nav", () => {
  test.skip(
    ({ viewport }) => (viewport?.width ?? 1366) > 900,
    "the menu button replaces the links up to 900px",
  );

  test("the menu opens, closes, and closes with Esc", async ({ page }, info) => {
    await page.goto("/");
    await hydrated(page, "nav button");
    // the button's name changes between "Open menu" and "Close menu", so find it by what it controls
    const button = page.locator("nav button[aria-controls]");
    const menu = page.locator(`[id="${await button.getAttribute("aria-controls")}"]`);
    await button.click();
    await expect(menu).toBeVisible();
    await expect(page.getByRole("button", { name: "Close menu" })).toHaveAttribute("aria-expanded", "true");
    await screenshot(page, info, "menu");
    await page.getByRole("button", { name: "Close menu" }).click();
    await expect(menu).toBeHidden();
    await page.getByRole("button", { name: "Open menu" }).click();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(page.getByRole("button", { name: "Open menu" })).toBeFocused();
  });

  test("a menu link takes you there and closes the menu", async ({ page }) => {
    await page.goto("/");
    await hydrated(page, "nav button");
    const button = page.locator("nav button[aria-controls]");
    const menu = page.locator(`[id="${await button.getAttribute("aria-controls")}"]`);
    await button.click();
    // the footer has a "What is it" link too; use the menu's
    await menu.getByRole("link", { name: "What is it" }).click();
    await expect(page).toHaveURL(/#what$/);
    await expect(page.getByRole("button", { name: "Open menu" })).toHaveAttribute("aria-expanded", "false");
  });
});

test.describe("tap targets", () => {
  test.skip(({ viewport }) => (viewport?.width ?? 1366) > 600, "phones only");

  for (const path of ["/", "/sign-in", "/missing"]) {
    test(`every link and button on ${path} is at least 44 x 44`, async ({ page }, info) => {
      expect(isPhone(info)).toBe(true);
      await page.goto(path);
      // measure the settled layout: entry animations (CopyCommand's pop scales from 0.94) shrink boxes mid-flight
      await page.evaluate(() =>
        Promise.all(
          document
            .getAnimations()
            .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
            .map((a) => a.finished.catch(() => undefined)),
        ),
      );
      const small = await page.evaluate(() => {
        // WCAG 2.5.8's "inline" exception: a link inside a sentence is as tall as the line it sits in
        // (the sign-in page's "terms" and "Privacy"). Controls on their own must still be 44 x 44.
        const inSentence = (el: HTMLElement) =>
          el.tagName === "A" &&
          el.parentElement?.tagName === "P" &&
          (el.parentElement.textContent ?? "").trim().length > (el.textContent ?? "").trim().length;
        return [...document.querySelectorAll<HTMLElement>("a[href], button")]
          .filter((el) => {
            const style = getComputedStyle(el);
            return (
              style.visibility !== "hidden" &&
              style.display !== "none" &&
              el.getClientRects().length > 0 &&
              !el.classList.contains("skip-link") &&
              !inSentence(el)
            );
          })
          .map((el) => ({
            label: el.textContent?.trim() || el.getAttribute("aria-label"),
            box: el.getBoundingClientRect(),
          }))
          .filter(({ box }) => box.width < 44 || box.height < 44)
          .map(({ label, box }) => `${label} (${Math.round(box.width)}x${Math.round(box.height)})`);
      });
      expect(small).toEqual([]);
    });
  }
});

test("the 404 page renders", async ({ page }, info) => {
  const response = await page.goto("/no-such-page");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("This page doesn't exist.");
  await expect(page.getByRole("link", { name: "Back to Switchboard" })).toBeVisible();
  await screenshot(page, info, "404");
});

test("the sign-in page renders", async ({ page }, info) => {
  await page.goto("/sign-in");
  await hydrated(page, '[data-testid="mock-sign-in"]');
  await expect(page.locator("h1")).toHaveCount(1);
  await screenshot(page, info, "sign-in");
});
