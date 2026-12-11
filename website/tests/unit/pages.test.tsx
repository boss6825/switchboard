import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { About } from "@/components/about/About";
import { Hero } from "@/components/hero/Hero";
import { Footer } from "@/components/ui/Footer";
import { Button, ButtonLink } from "@/components/ui/Button";
import { about, footer, hero } from "@/content/site";
import { SESSION_COOKIE } from "@/lib/api";
import { mockUser } from "@/lib/api/mock";
import { contentSecurityPolicy, securityHeaders } from "@/lib/security";
import { stubMatchMedia } from "./setup";

const cookieStore = { get: vi.fn(), getAll: vi.fn(() => [] as { name: string; value: string }[]) };
vi.mock("next/headers", () => ({ cookies: async () => cookieStore }));

describe("landing page sections", () => {
  it("hero: one h1 with the serif 'never', the subtitle and both buttons", () => {
    stubMatchMedia((q) => q === "all" || q.includes("reduced-motion"));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    render(<Hero />);
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(h1).toHaveTextContent("Connect your agents so they never hit a limit.");
    expect(h1.querySelector("em")).toHaveTextContent("never");
    expect(screen.getByText(hero.subtitle)).toBeInTheDocument();
    expect(screen.getByAltText(hero.mascotAlt)).toBeInTheDocument();
  });

  it("about: the statement and three numbered columns", () => {
    render(<About />);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(about.statement.after);
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(
      about.columns.map((c) => c.title),
    );
  });

  it("footer: every link, external ones opening safely", () => {
    render(<Footer />);
    for (const column of footer.columns) {
      expect(screen.getByRole("navigation", { name: column.heading })).toBeInTheDocument();
    }
    for (const link of screen.getAllByRole("link").filter((a) => a.getAttribute("target") === "_blank")) {
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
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

describe("server session check", () => {
  it("no session cookie: signed out without calling the backend", async () => {
    const { getSessionUser } = await import("@/lib/auth/session");
    const { api } = await import("@/lib/api");
    const me = vi.spyOn(api, "me");
    cookieStore.get.mockReturnValue(undefined);
    await expect(getSessionUser()).resolves.toBeNull();
    expect(me).not.toHaveBeenCalled();
  });

  it("with a cookie: forwards the cookies to /me", async () => {
    const { getSessionUser } = await import("@/lib/auth/session");
    const { api } = await import("@/lib/api");
    const me = vi.spyOn(api, "me").mockResolvedValue(mockUser);
    cookieStore.get.mockReturnValue({ value: "abc" });
    cookieStore.getAll.mockReturnValue([{ name: SESSION_COOKIE, value: "abc" }]);
    await expect(getSessionUser()).resolves.toEqual(mockUser);
    expect(me).toHaveBeenCalledWith({ cookie: `${SESSION_COOKIE}=abc` });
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
    expect(csp).toContain("upgrade-insecure-requests");
  });

  it("upgrade-insecure-requests only for an https site (Safari applies it to localhost too)", () => {
    expect(contentSecurityPolicy({ ...env, NEXT_PUBLIC_SITE_URL: "http://localhost:3200" })).not.toContain(
      "upgrade-insecure-requests",
    );
  });

  it("the dev server alone may eval", () => {
    expect(contentSecurityPolicy({}, true)).toContain("'unsafe-eval'");
    expect(directive(contentSecurityPolicy({}), "connect-src")).toBe(
      "connect-src 'self' https://accounts.google.com/gsi/",
    );
  });

  it("all the other headers", () => {
    const names = securityHeaders(env).map((h) => h.key);
    expect(names).toEqual(
      expect.arrayContaining([
        "Content-Security-Policy",
        "Strict-Transport-Security",
        "X-Content-Type-Options",
        "Referrer-Policy",
        "Permissions-Policy",
        "X-Frame-Options",
      ]),
    );
  });
});
