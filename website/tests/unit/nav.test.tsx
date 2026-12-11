import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MobileMenu } from "@/components/ui/MobileMenu";
import { Nav } from "@/components/ui/Nav";
import { navLinks } from "@/content/site";
import { api } from "@/lib/api";
import { mockAccount } from "@/lib/api/mock";
import { auth } from "@/lib/auth";
import { announceSession } from "@/lib/auth/hint";
import { setHint } from "./helpers";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

beforeEach(() => auth.forget());

const setup = () => {
  const user = userEvent.setup();
  render(<MobileMenu links={navLinks} />);
  const button = screen.getByRole("button", { name: "Open menu" });
  return { user, button };
};

describe("mobile menu", () => {
  it("opens and closes with the button", async () => {
    const { user, button } = setup();
    expect(button).toHaveAttribute("aria-expanded", "false");
    await user.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("link", { name: "Wrapped" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Close menu" }));
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(document.getElementById(button.getAttribute("aria-controls")!)).not.toBeVisible();
  });

  it("closes with Esc and puts focus back on the button", async () => {
    const { user, button } = setup();
    await user.click(button);
    expect(screen.getByRole("link", { name: "What is it" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(button).toHaveFocus();
  });

  it("keeps focus inside while open, in both directions", async () => {
    const { user, button } = setup();
    await user.click(button);
    const links = screen.getAllByRole("link");
    links.at(-1)!.focus();
    await user.tab();
    expect(button).toHaveFocus();
    await user.tab({ shift: true });
    expect(links.at(-1)).toHaveFocus();
    await user.tab();
    await user.tab();
    expect(links[0]).toHaveFocus();
  });

  it("locks page scrolling while open", async () => {
    const { user, button } = setup();
    await user.click(button);
    expect(document.documentElement.style.overflow).toBe("hidden");
    await user.keyboard("{Escape}");
    expect(document.documentElement.style.overflow).toBe("");
  });

  it("closes when a link is chosen, internal or external", async () => {
    const { user, button } = setup();
    await user.click(button);
    await user.click(screen.getByRole("link", { name: "What is it" }));
    expect(button).toHaveAttribute("aria-expanded", "false");
    await user.click(button);
    const github = screen.getByRole("link", { name: /GitHub/ });
    github.addEventListener("click", (e) => e.preventDefault()); // don't open a tab in jsdom
    await user.click(github);
    expect(button).toHaveAttribute("aria-expanded", "false");
  });
});

describe("nav", () => {
  // the menu's copy of each link is hidden until the menu opens; count both
  const links = (name: string | RegExp) => screen.queryAllByRole("link", { name, hidden: true });

  it("has a labelled landmark with the site links, external ones opening safely", async () => {
    render(<Nav />);
    const nav = screen.getByRole("navigation", { name: "Main" });
    for (const link of navLinks)
      expect(within(nav).getAllByText(new RegExp(link.label)).length).toBeGreaterThan(0);
    const github = links(/GitHub/)[0]!;
    expect(github).toHaveAttribute("target", "_blank");
    expect(github).toHaveAttribute("rel", "noopener noreferrer");
    expect(links("Stats")[0]).toHaveAttribute("href", "/stats");
  });

  it("signed out: Sign in, in the bar and the menu, without asking the relay", async () => {
    const ask = vi.spyOn(api, "account");
    render(<Nav />);
    expect(await screen.findAllByRole("link", { name: "Sign in", hidden: true })).toHaveLength(2);
    for (const link of links("Sign in")) expect(link).toHaveAttribute("href", "/sign-in");
    expect(links("Dashboard")).toHaveLength(0);
    expect(ask).not.toHaveBeenCalled();
  });

  it("signed in: Dashboard instead of Sign in", async () => {
    setHint();
    vi.spyOn(api, "account").mockResolvedValue(mockAccount());
    render(<Nav />);
    expect(await screen.findAllByRole("link", { name: "Dashboard", hidden: true })).toHaveLength(2);
    for (const link of links("Dashboard")) expect(link).toHaveAttribute("href", "/dashboard");
    expect(links("Sign in")).toHaveLength(0);
  });

  it("follows a sign-in and a sign-out on the same page", async () => {
    render(<Nav />);
    await screen.findAllByRole("link", { name: "Sign in", hidden: true });
    act(() => announceSession(mockAccount()));
    expect(links("Dashboard")).toHaveLength(2);
    act(() => announceSession(null));
    expect(links("Sign in")).toHaveLength(2);
    expect(links("Dashboard")).toHaveLength(0);
  });
});
