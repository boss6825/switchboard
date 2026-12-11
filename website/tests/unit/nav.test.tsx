import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { MobileMenu } from "@/components/ui/MobileMenu";
import { Nav } from "@/components/ui/Nav";
import { navLinks } from "@/content/site";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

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
    expect(screen.getByRole("link", { name: "Install" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Close menu" }));
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(document.getElementById(button.getAttribute("aria-controls")!)).not.toBeVisible();
  });

  it("closes with Esc and puts focus back on the button", async () => {
    const { user, button } = setup();
    await user.click(button);
    expect(screen.getByRole("link", { name: "Install" })).toHaveFocus();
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

  it("closes when a link is chosen", async () => {
    const { user, button } = setup();
    await user.click(button);
    await user.click(screen.getByRole("link", { name: "What is it" }));
    expect(button).toHaveAttribute("aria-expanded", "false");
  });
});

describe("nav", () => {
  it("has a labelled landmark with the site links", () => {
    render(<Nav />);
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(nav).toBeInTheDocument();
    const github = screen.getAllByRole("link", { name: /GitHub/ })[0]!;
    expect(github).toHaveAttribute("rel", "noopener noreferrer");
  });
});
