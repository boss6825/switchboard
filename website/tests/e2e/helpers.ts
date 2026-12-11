import { expect, type Page, type TestInfo } from "@playwright/test";
import path from "node:path";

export const SCREENSHOTS = path.join(process.cwd(), "test-results", "screenshots");

export const isPhone = (info: TestInfo) => (info.project.use.viewport?.width ?? 1366) <= 600;
export const isTablet = (info: TestInfo) => {
  const width = info.project.use.viewport?.width ?? 1366;
  return (
    width > 600 && width <= 1100 && Boolean(info.project.use.isMobile ?? info.project.name.includes("ipad"))
  );
};
export const isWebKit = (info: TestInfo) =>
  info.project.use.browserName === "webkit" || info.project.name.includes("webkit");

/** Fails the test on console errors, page errors or failed requests. Call before navigating. */
export function watchForErrors(page: Page) {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(`console: ${message.text()}`);
  });
  page.on("pageerror", (error) => problems.push(`page error: ${error.message}`));
  page.on("requestfailed", (request) => {
    // a navigation away cancels in-flight prefetches; that's not a failure
    if (/ERR_ABORTED|cancelled|Load request cancelled/i.test(request.failure()?.errorText ?? "")) return;
    problems.push(`request failed: ${request.url()} ${request.failure()?.errorText}`);
  });
  page.on("response", (response) => {
    if (response.status() >= 400) problems.push(`HTTP ${response.status()}: ${response.url()}`);
  });
  return problems;
}

/** Waits until the page is interactive: React has attached its handlers to the given element. */
export async function hydrated(page: Page, selector = "body") {
  await page.waitForFunction((sel) => {
    const el = document.querySelector(sel);
    return !!el && Object.keys(el).some((key) => key.startsWith("__react"));
  }, selector);
}

/** Waits until the hero has drawn its cord and every image has loaded. */
export async function heroReady(page: Page) {
  await page.waitForFunction(() => {
    const wire = document.querySelector('[data-testid="hero-wire"]');
    return (
      !!wire?.getAttribute("d") &&
      [...document.images].every((img) => img.complete && img.naturalWidth > 0) &&
      document.fonts.status === "loaded"
    );
  });
}

export async function signInWithMock(page: Page, next?: string) {
  await page.goto(next ? `/sign-in?next=${encodeURIComponent(next)}` : "/sign-in");
  await hydrated(page, '[data-testid="mock-sign-in"]');
  await page.getByTestId("mock-sign-in").click();
}

export async function noHorizontalOverflow(page: Page) {
  const { scroll, inner } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    inner: window.innerWidth,
  }));
  expect(scroll, "page is wider than the screen").toBeLessThanOrEqual(inner);
}

export async function screenshot(page: Page, info: TestInfo, name: string, fullPage = false) {
  await page.screenshot({
    path: path.join(SCREENSHOTS, `${info.project.name}-${name}.png`),
    fullPage,
    animations: "disabled",
  });
}
