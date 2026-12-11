import { expect, test } from "@playwright/test";
import { heroReady } from "./helpers";

// headers come from the server, not the device: check them once
test.beforeEach(({}, info) => {
  test.skip(info.project.name !== "desktop-1366", "headers are the same on every device");
});

const directive = (csp: string, name: string) =>
  csp
    .split(";")
    .map((d) => d.trim())
    .find((d) => d.startsWith(`${name} `)) ?? "";

for (const path of ["/", "/sign-in", "/missing"]) {
  test(`security headers on ${path}`, async ({ request }) => {
    const response = await request.get(path);
    const h = response.headers();
    const csp = h["content-security-policy"] ?? "";
    expect(csp).not.toContain("unsafe-eval");
    expect(directive(csp, "script-src")).toBe(
      "script-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/client",
    );
    expect(directive(csp, "connect-src")).toMatch(
      /^connect-src 'self'( https:\/\/[^ ]+)* https:\/\/accounts\.google\.com\/gsi\/$/,
    );
    expect(directive(csp, "frame-ancestors")).toBe("frame-ancestors 'none'");
    expect(directive(csp, "object-src")).toBe("object-src 'none'");
    expect(directive(csp, "base-uri")).toBe("base-uri 'self'");
    expect(h["strict-transport-security"]).toMatch(/max-age=\d{8}/);
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["permissions-policy"]).toContain("camera=()");
    expect(h["x-powered-by"]).toBeUndefined();
  });
}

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
