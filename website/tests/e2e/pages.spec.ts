import { expect, test } from "@playwright/test";
import { hydrated, noHorizontalOverflow, screenshot, watchForErrors } from "./helpers";

test.describe("privacy, terms and stats", () => {
  for (const [path, title] of [
    ["/privacy", "Privacy"],
    ["/terms", "Terms"],
  ] as const) {
    test(`${path} renders, with one h1 and no errors`, async ({ page }, info) => {
      const problems = watchForErrors(page);
      await page.goto(path);
      await expect(page.locator("h1")).toHaveCount(1);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
      await expect(page.getByText(/Last updated \d{4}-\d{2}-\d{2}\./)).toBeVisible();
      await expect(page.locator("main a[href^='mailto:']").first()).toBeVisible();
      await noHorizontalOverflow(page);
      expect(problems).toEqual([]);
      await screenshot(page, info, path.slice(1));
    });
  }

  test("/stats renders the counter, or says it isn't available", async ({ page }, info) => {
    // built from the counter's API when the site was built: either state is fine here
    await page.goto("/stats");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Installed on this many computers");
    await noHorizontalOverflow(page);
    await screenshot(page, info, "stats");
  });

  test("the footer links to privacy, terms and stats", async ({ page }) => {
    await page.goto("/");
    await hydrated(page, "footer a");
    const footer = page.locator("footer");
    await footer.getByRole("link", { name: "Privacy" }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Privacy");
    await page.goBack();
    await expect(footer.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/terms");
    await expect(footer.getByRole("link", { name: "Stats" })).toHaveAttribute("href", "/stats");
  });

  test("the sign-in page links to the terms and privacy", async ({ page }) => {
    await page.goto("/sign-in");
    await expect(page.getByRole("link", { name: "terms", exact: true })).toHaveAttribute("href", "/terms");
    await expect(page.getByRole("link", { name: "Privacy", exact: true })).toHaveAttribute(
      "href",
      "/privacy",
    );
  });
});

test.describe("old addresses and site files", () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== "desktop-1366", "server answers are the same on every device");
  });

  for (const [from, to, status] of [
    ["/account", "/dashboard/account", 307],
    ["/account.html", "/dashboard/account", 307],
    ["/privacy.html", "/privacy", 308],
    ["/terms.html", "/terms", 308],
    ["/index.html", "/", 308],
  ] as const) {
    test(`${from} redirects to ${to}`, async ({ request }) => {
      const response = await request.get(from, { maxRedirects: 0 });
      expect(response.status()).toBe(status);
      expect(response.headers()["location"]).toBe(to);
    });
  }

  test("version.txt answers the build's commit as plain text", async ({ request }) => {
    const response = await request.get("/version.txt");
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("text/plain");
    expect((await response.text()).trim()).toMatch(/^(unknown|[0-9a-f]{7,40})$/);
  });

  test("robots.txt keeps private pages out of search; the sitemap lists the public ones", async ({
    request,
  }) => {
    const robots = await (await request.get("/robots.txt")).text();
    for (const path of ["/dashboard", "/sign-in", "/auth/", "/account"])
      expect(robots).toContain(`Disallow: ${path}`);
    const sitemap = await (await request.get("/sitemap.xml")).text();
    for (const path of ["/stats", "/privacy", "/terms"]) expect(sitemap).toContain(`${path}</loc>`);
    expect(sitemap).not.toContain("/dashboard");
  });
});
