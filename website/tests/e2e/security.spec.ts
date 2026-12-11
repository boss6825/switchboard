import { expect, test } from "@playwright/test";
import { heroReady, hydrated } from "./helpers";

// headers come from the server, not the device: check them once
test.beforeEach(({}, info) => {
  test.skip(info.project.name !== "desktop-1366", "headers are the same on every device");
});

const directive = (csp: string, name: string) =>
  csp
    .split(";")
    .map((d) => d.trim())
    .find((d) => d.startsWith(`${name} `)) ?? "";

for (const path of ["/", "/sign-in", "/dashboard", "/auth/verify", "/privacy", "/stats", "/missing"]) {
  test(`security headers on ${path}`, async ({ request }) => {
    const response = await request.get(path);
    const h = response.headers();
    const csp = h["content-security-policy"] ?? "";
    expect(csp).not.toContain("unsafe-eval");
    // Google's script is allowed by address; no client ID is needed to build the policy
    expect(directive(csp, "script-src")).toBe(
      "script-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/client",
    );
    expect(directive(csp, "connect-src")).toMatch(
      /^connect-src 'self'( https?:\/\/[^ ]+)* https:\/\/accounts\.google\.com\/gsi\/$/,
    );
    expect(directive(csp, "frame-src")).toBe("frame-src https://accounts.google.com/gsi/");
    expect(directive(csp, "frame-ancestors")).toBe("frame-ancestors 'none'");
    expect(directive(csp, "object-src")).toBe("object-src 'none'");
    expect(directive(csp, "base-uri")).toBe("base-uri 'self'");
    expect(directive(csp, "form-action")).toBe("form-action 'self'");
    expect(csp).not.toContain("upgrade-insecure-requests"); // the e2e site is http://localhost
    expect(h["strict-transport-security"]).toMatch(/max-age=\d{8}/);
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["permissions-policy"]).toContain("camera=()");
    expect(h["x-powered-by"]).toBeUndefined();
  });
}

test("ordinary pages send the origin as referrer", async ({ request }) => {
  for (const path of ["/", "/sign-in", "/dashboard"]) {
    expect((await request.get(path)).headers()["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  }
});

test("the dashboard is never stored by a browser or cache", async ({ request }) => {
  expect((await request.get("/dashboard")).headers()["cache-control"]).toContain("no-store");
});

test("the emailed link's page is never cached and never sent as a referrer", async ({ request }) => {
  const h = (await request.get("/auth/verify")).headers();
  expect(h["cache-control"]).toContain("no-store");
  expect(h["referrer-policy"]).toBe("no-referrer");
});

test("hashed static assets are cached for a year", async ({ page, request }) => {
  const scripts: string[] = [];
  page.on("request", (r) => r.url().includes("/_next/static/") && scripts.push(r.url()));
  await page.goto("/");
  expect(scripts.length).toBeGreaterThan(0);
  const response = await request.get(scripts[0]!);
  expect(response.headers()["cache-control"]).toBe("public, max-age=31536000, immutable");
});

test("the landing page loads nothing from other sites", async ({ page, baseURL }) => {
  const origins = new Set<string>();
  page.on("request", (r) => origins.add(new URL(r.url()).origin));
  await page.goto("/");
  await heroReady(page);
  origins.delete("null");
  expect([...origins].filter((o) => !o.startsWith("data:"))).toEqual([new URL(baseURL!).origin]);
});

test("in mock mode the sign-in page loads nothing from Google, and sets no nonce", async ({
  page,
  baseURL,
}) => {
  const origins = new Set<string>();
  page.on("request", (r) => origins.add(new URL(r.url()).origin));
  await page.goto("/sign-in");
  await hydrated(page, '[data-testid="mock-sign-in"]');
  origins.delete("null");
  expect([...origins].filter((o) => !o.startsWith("data:"))).toEqual([new URL(baseURL!).origin]);
  expect((await page.context().cookies()).map((c) => c.name)).not.toContain("sb_gnonce");
});
