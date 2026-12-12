import { render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PrivacyPage from "@/app/(marketing)/privacy/page";
import StatsPage from "@/app/(marketing)/stats/page";
import TermsPage from "@/app/(marketing)/terms/page";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { GET as version } from "@/app/version.txt/route";
import { About } from "@/components/about/About";
import { Hero } from "@/components/hero/Hero";
import { Footer } from "@/components/ui/Footer";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Wrapped } from "@/components/wrapped/Wrapped";
import { CONTACT_EMAIL, COUNTER_URL, about, footer, hero, wrapped } from "@/content/site";
import { api } from "@/lib/api";
import { mockAccount } from "@/lib/api/mock";
import { auth } from "@/lib/auth";
import { contentSecurityPolicy, securityHeaders } from "@/lib/security";
import nextConfig from "@/next.config";
import { setHint } from "./helpers";
import { stubMatchMedia } from "./setup";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

beforeEach(() => auth.forget());

describe("landing page sections", () => {
  it("hero: one h1 with the serif 'Never', the subtitle and both buttons", async () => {
    stubMatchMedia((q) => q === "all" || q.includes("reduced-motion"));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    render(<Hero />);
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(h1).toHaveTextContent("Connect your coding agents to each other. Never hit a usage limit.");
    expect(h1.querySelector("em")).toHaveTextContent("Never");
    expect(screen.getByText(hero.subtitle)).toBeInTheDocument();
    expect(screen.getByAltText(hero.mascotAlt)).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: hero.signIn })).toHaveAttribute(
      "href",
      "/sign-in?next=%2Fwrapped",
    );
  });

  it("wrapped: the statement, three steps with a single prompt, and the facts", () => {
    render(<Wrapped />);
    const section = screen.getByRole("region", { name: wrapped.eyebrow });
    expect(section).toHaveAttribute("id", "wrapped");
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(
      `${wrapped.statement.before} ${wrapped.statement.emphasis}`,
    );
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      ...wrapped.steps.map((s) => s.title),
      ...wrapped.facts.map((f) => f.title),
    ]);
    expect(within(section).getByRole("button", { name: "Copy prompt" })).toBeVisible();
    expect(within(section).getByText("Read full prompt").nextElementSibling?.textContent).toBe(
      wrapped.prompt,
    );
    expect(screen.getByText(wrapped.steps[0].body)).toBeInTheDocument();
  });

  it("wrapped CTA: sign in when signed out, the preview when signed in", async () => {
    const signedOut = render(<Wrapped />);
    expect(await screen.findByRole("link", { name: wrapped.cta })).toHaveAttribute(
      "href",
      "/sign-in?next=%2Fwrapped",
    );
    signedOut.unmount();

    setHint();
    vi.spyOn(api, "account").mockResolvedValue(mockAccount());
    render(<Wrapped />);
    await waitFor(() =>
      expect(screen.getByRole("link", { name: wrapped.cta })).toHaveAttribute("href", "/wrapped"),
    );
  });

  it("about: the statement and three numbered columns", () => {
    render(<About />);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(about.statement.after);
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(
      about.columns.map((c) => c.title),
    );
  });

  it("footer: every link, external ones opening safely, and the new pages", () => {
    render(<Footer />);
    for (const column of footer.columns) {
      expect(screen.getByRole("navigation", { name: column.heading })).toBeInTheDocument();
    }
    for (const link of screen.getAllByRole("link").filter((a) => a.getAttribute("target") === "_blank")) {
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
    const project = within(screen.getByRole("navigation", { name: "Project" }));
    expect(project.getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "/privacy");
    expect(project.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/terms");
    const product = within(screen.getByRole("navigation", { name: "Product" }));
    expect(product.getByRole("link", { name: "Stats" })).toHaveAttribute("href", "/stats");
    expect(product.getByRole("link", { name: "Dashboard" })).toHaveAttribute("href", "/dashboard");
  });

  it("buttons default to type=button", () => {
    render(
      <>
        <Button>One</Button>
        <ButtonLink href="/x" variant="ghost">
          Two
        </ButtonLink>
      </>,
    );
    expect(screen.getByRole("button")).toHaveAttribute("type", "button");
    expect(screen.getByRole("link")).toHaveAttribute("href", "/x");
  });
});

describe("privacy, terms and stats pages", () => {
  it("privacy: one h1, the cookies it names, and a way to reach us", () => {
    render(<PrivacyPage />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Privacy");
    expect(screen.getByText(/Last updated \d{4}-\d{2}-\d{2}\./)).toBeInTheDocument();
    for (const cookie of ["sb_session", "sb_signed_in", "sb_gnonce", "sb_notify_launch"]) {
      expect(screen.getByText(cookie)).toBeInTheDocument();
    }
    expect(screen.getByRole("link", { name: CONTACT_EMAIL })).toHaveAttribute(
      "href",
      `mailto:${CONTACT_EMAIL}`,
    );
    expect(screen.getByRole("link", { name: "account page" })).toHaveAttribute("href", "/dashboard/account");
  });

  it("terms: one h1, linking to privacy, and a way to reach us", () => {
    render(<TermsPage />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Terms");
    expect(screen.getByRole("link", { name: "privacy page" })).toHaveAttribute("href", "/privacy");
    expect(screen.getByRole("link", { name: CONTACT_EMAIL })).toHaveAttribute(
      "href",
      `mailto:${CONTACT_EMAIL}`,
    );
  });

  it("stats: renders the counter's numbers, or says they are unavailable", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    vi.stubGlobal("fetch", fetch);
    fetch.mockResolvedValueOnce(new Response("down", { status: 503 }));
    const down = render(await StatsPage());
    expect(screen.getByRole("status")).toHaveTextContent("isn't available");
    expect(String(fetch.mock.calls[0]![0])).toBe(`${COUNTER_URL}/api/stats`);
    down.unmount();

    fetch.mockResolvedValueOnce(
      Response.json({
        machines: 42,
        installs: 50,
        wrapped: { machines: 1, runs: 2 },
        newMachinesByDay: {},
        os: {},
        sources: { clicks: [], pageVisits: [], referrers: [] },
        npmDownloadsLastYear: null,
        persistent: true,
        at: "2026-12-12T00:00:00.000Z",
      }),
    );
    render(await StatsPage());
    expect(screen.getByRole("img", { name: "42 machines" })).toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});

describe("routes and site files", () => {
  it("version.txt: the commit, as plain text that is never cached for long", async () => {
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "");
    const unknown = version();
    expect(await unknown.text()).toBe("unknown");
    expect(unknown.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(unknown.headers.get("cache-control")).toBe("public, max-age=0, must-revalidate");
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "abc123");
    expect(await version().text()).toBe("abc123");
    vi.unstubAllEnvs();
  });

  it("robots keeps signed-in and sign-in pages out of search", () => {
    const rules = robots().rules as { disallow: string[] };
    expect(rules.disallow).toEqual(expect.arrayContaining(["/dashboard", "/sign-in", "/auth/", "/account"]));
    expect(robots().sitemap).toBe("http://localhost:3000/sitemap.xml");
  });

  it("the sitemap lists the public pages only", () => {
    expect(sitemap().map((entry) => entry.url)).toEqual([
      "http://localhost:3000/",
      "http://localhost:3000/stats",
      "http://localhost:3000/privacy",
      "http://localhost:3000/terms",
    ]);
  });

  it("old addresses redirect: /account to account details, the old .html pages to the new ones", async () => {
    const redirects = await nextConfig.redirects!();
    const to = (source: string) => redirects.find((r) => r.source === source);
    expect(to("/account")).toMatchObject({ destination: "/dashboard/account", permanent: false });
    expect(to("/account.html")).toMatchObject({ destination: "/dashboard/account", permanent: false });
    expect(to("/privacy.html")).toMatchObject({ destination: "/privacy", permanent: true });
    expect(to("/terms.html")).toMatchObject({ destination: "/terms", permanent: true });
  });

  it("headers: security on every page, no-store on the dashboard, no referrer on the emailed link", async () => {
    const rules = await nextConfig.headers!();
    const keys = (source: string) =>
      Object.fromEntries(rules.find((r) => r.source === source)!.headers.map((h) => [h.key, h.value]));
    expect(Object.keys(keys("/:path*"))).toContain("Content-Security-Policy");
    expect(keys("/wrapped")["Cache-Control"]).toBe("private, no-store, max-age=0");
    expect(keys("/dashboard")["Cache-Control"]).toBe("private, no-store, max-age=0");
    expect(keys("/dashboard/:path*")["Cache-Control"]).toBe("private, no-store, max-age=0");
    expect(keys("/auth/:path*")).toEqual({
      "Cache-Control": "private, no-store, max-age=0",
      "Referrer-Policy": "no-referrer",
    });
  });
});

describe("security headers", () => {
  const env = {
    NEXT_PUBLIC_API_BASE_URL: "https://api.switchboard.example",
    NEXT_PUBLIC_SITE_URL: "https://switchboard.example",
  };
  const directive = (csp: string, name: string) => csp.split("; ").find((d) => d.startsWith(`${name} `));

  it("a strict production CSP", () => {
    const csp = contentSecurityPolicy(env);
    expect(csp).not.toContain("unsafe-eval");
    expect(directive(csp, "script-src")).toBe(
      "script-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/client",
    );
    expect(directive(csp, "connect-src")).toBe(
      "connect-src 'self' https://api.switchboard.example https://accounts.google.com/gsi/",
    );
    expect(directive(csp, "frame-ancestors")).toBe("frame-ancestors 'none'");
    expect(directive(csp, "object-src")).toBe("object-src 'none'");
    expect(directive(csp, "base-uri")).toBe("base-uri 'self'");
    expect(directive(csp, "form-action")).toBe("form-action 'self'");
    expect(csp).toContain("upgrade-insecure-requests");
  });

  it("upgrade-insecure-requests only for an https site (Safari applies it to localhost too)", () => {
    expect(contentSecurityPolicy({ ...env, NEXT_PUBLIC_SITE_URL: "http://localhost:3200" })).not.toContain(
      "upgrade-insecure-requests",
    );
  });

  it("the dev server alone may eval, and its websocket may connect", () => {
    expect(contentSecurityPolicy({}, true)).toContain("'unsafe-eval'");
    expect(directive(contentSecurityPolicy({}, true), "connect-src")).toContain("ws:");
    expect(directive(contentSecurityPolicy({}), "connect-src")).toBe(
      "connect-src 'self' https://accounts.google.com/gsi/",
    );
    expect(contentSecurityPolicy(env, true)).not.toContain("upgrade-insecure-requests");
  });

  it("all the other headers", () => {
    const headers = Object.fromEntries(securityHeaders(env).map((h) => [h.key, h.value]));
    expect(Object.keys(headers)).toEqual(
      expect.arrayContaining([
        "Content-Security-Policy",
        "Strict-Transport-Security",
        "X-Content-Type-Options",
        "Referrer-Policy",
        "Permissions-Policy",
        "X-Frame-Options",
      ]),
    );
    expect(headers["X-Frame-Options"]).toBe("DENY");
    expect(headers["Permissions-Policy"]).toContain(
      'identity-credentials-get=(self "https://accounts.google.com")',
    );
  });
});
