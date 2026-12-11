import { expect, test } from "@playwright/test";
import {
  heroReady,
  hydrated,
  isPhone,
  isTablet,
  noHorizontalOverflow,
  screenshot,
  watchForErrors,
} from "./helpers";

test.describe("landing page", () => {
  test("loads with no console errors and no failed requests", async ({ page }, info) => {
    const problems = watchForErrors(page);
    await page.goto("/");
    await heroReady(page);
    await hydrated(page, "header#start");
    expect(problems).toEqual([]);
    await screenshot(page, info, "landing");
    await screenshot(page, info, "landing-full", true);
  });

  test("never scrolls sideways", async ({ page }) => {
    await page.goto("/");
    await heroReady(page);
    await noHorizontalOverflow(page);
    await page.locator("footer").scrollIntoViewIfNeeded();
    await noHorizontalOverflow(page);
  });

  test("the headline, the CTA and every agent are above the fold, and nothing covers the text", async ({
    page,
  }, info) => {
    await page.goto("/");
    await heroReady(page);
    const viewport = page.viewportSize()!;
    const box = async (selector: string) => (await page.locator(selector).first().boundingBox())!;
    const h1 = await box("h1");
    const cta = await box('header#start a[href^="/sign-in"]');
    const text = [h1, await box("header#start p"), cta];
    expect(h1.y + h1.height).toBeLessThanOrEqual(viewport.height);
    if (!isPhone(info)) expect(cta.y + cta.height).toBeLessThanOrEqual(viewport.height);
    const jacks = page.locator("[data-agent]");
    await expect(jacks).toHaveCount(6);
    for (const jack of await jacks.all()) {
      await expect(jack).toBeVisible();
      const j = (await jack.boundingBox())!;
      expect(j.x).toBeGreaterThanOrEqual(0);
      expect(j.x + j.width).toBeLessThanOrEqual(viewport.width);
      if (!isPhone(info) || isTablet(info))
        expect(j.y + j.height, "agent below the fold").toBeLessThanOrEqual(viewport.height);
      for (const t of text) {
        const overlap =
          j.x < t.x + t.width && j.x + j.width > t.x && j.y < t.y + t.height && j.y + j.height > t.y;
        expect(overlap, "an agent covers the hero text").toBe(false);
      }
    }
  });

  test("one h1, decorative graphics hidden from screen readers, real alt text", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("h1")).toHaveCount(1);
    for (const svg of await page.locator("svg").all()) {
      const hidden = await svg.evaluate((el) => el.closest('[aria-hidden="true"]') !== null);
      expect(hidden, "an SVG is exposed to screen readers").toBe(true);
    }
    await expect(page.locator("canvas")).toHaveAttribute("aria-hidden", "true");
    for (const img of await page.locator("img").all()) expect(await img.getAttribute("alt")).not.toBeNull();
    await expect(page.getByRole("img", { name: /mascot/ })).toBeVisible();
  });

  test("What is Switchboard? scrolls to the section", async ({ page }) => {
    await page.goto("/");
    await hydrated(page, "header#start");
    await page.getByRole("link", { name: "What is Switchboard?" }).click();
    await expect(page).toHaveURL(/#what$/);
    await expect(page.locator("#what h2")).toBeInViewport();
  });

  test("signed out, both sign-up buttons go to sign-in, then on to the dashboard", async ({ page }) => {
    await page.goto("/");
    await hydrated(page, "header#start");
    await expect(
      page.locator("header#start").getByRole("link", { name: "Get your Wrapped" }),
    ).toHaveAttribute("href", "/sign-in?next=%2Fdashboard");
    const wrapped = page.locator("#wrapped");
    await expect(wrapped.getByRole("link", { name: "Get your Wrapped" })).toHaveAttribute(
      "href",
      "/sign-in?next=%2Fdashboard",
    );
    await expect(wrapped.getByText("npx -y switchboard-pro install")).toBeVisible();
    await wrapped.getByRole("link", { name: "Get your Wrapped" }).click();
    await expect(page).toHaveURL(/\/sign-in\?next=%2Fdashboard$/);
  });

  test("with reduced motion the cord is still and there is no pulse", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce" });
    const page = await context.newPage();
    await page.goto("/");
    await heroReady(page);
    const d = await page.getByTestId("hero-wire").getAttribute("d");
    await expect(page.getByTestId("hero-pulse")).toBeHidden();
    await page.waitForTimeout(0);
    await expect.poll(() => page.getByTestId("hero-wire").getAttribute("d"), { timeout: 1500 }).toBe(d);
    await context.close();
  });

  test("motion allowed: the pulse travels and agents hit their limit", async ({ page }) => {
    await page.goto("/");
    await heroReady(page);
    await expect(page.locator("[data-agent][class*=limited]").first()).toBeVisible({ timeout: 8000 });
  });
});

test.describe("keyboard", () => {
  test.skip(({ isMobile }) => isMobile, "keyboard navigation is checked on desktop");

  test("every control on the landing page is reachable with Tab and shows a visible focus ring", async ({
    page,
  }) => {
    await page.goto("/");
    await hydrated(page, "header#start");
    const focusable = await page.locator("a[href]:visible, button:visible").count();
    const seen = new Set<string>();
    for (let i = 0; i < focusable + 2; i++) {
      await page.keyboard.press("Tab");
      const info = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return null;
        const style = getComputedStyle(el);
        const ring =
          style.boxShadow !== "none" || (style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0);
        // each element counts once, even when several links share an address
        el.dataset.focusOrder ??= String(document.querySelectorAll("[data-focus-order]").length);
        return { key: el.dataset.focusOrder, ring, label: el.textContent?.trim() };
      });
      if (!info) continue;
      expect(info.ring, `no focus ring on ${info.label}`).toBe(true);
      seen.add(info.key);
    }
    expect(seen.size).toBeGreaterThanOrEqual(focusable - 1); // everything but the off-screen skip link target
    // the skip link is the first stop
    await expect(page.locator("a.skip-link")).toHaveAttribute("data-focus-order", "0");
  });
});
