import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SignInPanel } from "@/components/auth/SignInPanel";
import { HeroCta } from "@/components/hero/HeroCta";
import { INSTALL_COMMAND } from "@/content/site";
import { api, HINT_COOKIE } from "@/lib/api";
import { mockUser } from "@/lib/api/mock";
import { stubMatchMedia } from "./setup";

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() };
let search = new URLSearchParams();
vi.mock("next/navigation", () => ({ useRouter: () => router, useSearchParams: () => search }));

const userAgent = (ua: string) =>
  Object.defineProperty(navigator, "userAgent", { value: ua, configurable: true });

beforeEach(() => {
  router.replace.mockReset();
  search = new URLSearchParams();
  userAgent("Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537.36");
  stubMatchMedia(() => false);
});

describe("sign-in panel (mock mode)", () => {
  it("signs in and goes to ?next= when it is a path on this site", async () => {
    search = new URLSearchParams("next=/#start");
    const signIn = vi.spyOn(api, "signInWithGoogle").mockResolvedValue(mockUser);
    render(<SignInPanel />);
    await userEvent.click(screen.getByTestId("mock-sign-in"));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/#start"));
    expect(signIn).toHaveBeenCalledWith(expect.any(String));
  });

  it("never follows ?next= to another site", async () => {
    search = new URLSearchParams("next=https://evil.com");
    vi.spyOn(api, "signInWithGoogle").mockResolvedValue(mockUser);
    render(<SignInPanel />);
    await userEvent.click(screen.getByTestId("mock-sign-in"));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/dashboard"));
  });

  it("shows an error when sign-in fails, and lets you try again", async () => {
    vi.spyOn(api, "signInWithGoogle").mockRejectedValue(new Error("down"));
    render(<SignInPanel />);
    await userEvent.click(screen.getByTestId("mock-sign-in"));
    expect(await screen.findByRole("alert")).toHaveTextContent(/didn't finish/);
    expect(screen.getByTestId("mock-sign-in")).toBeEnabled();
  });

  it("in an in-app browser: asks to open the page in a real browser, with a copy-link button", async () => {
    userAgent("Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Mobile/15E148 Instagram 300.0");
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<SignInPanel />);
    expect(screen.getByTestId("webview-notice")).toHaveTextContent(/inside Instagram/);
    expect(screen.queryByTestId("mock-sign-in")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Copy link" }));
    expect(writeText).toHaveBeenCalledWith(location.href);
    expect(screen.getByRole("button", { name: "Link copied" })).toBeInTheDocument();
  });
});

describe("hero buttons", () => {
  it("signed out: Sign in with Google, linking to /sign-in with a safe next", async () => {
    render(<HeroCta />);
    const link = await screen.findByRole("link", { name: /Sign in with Google/ });
    expect(link).toHaveAttribute("href", "/sign-in?next=%2F%23start");
    expect(screen.queryByText(INSTALL_COMMAND)).toBeNull();
  });

  it("signed in: the install command takes the button's place", async () => {
    document.cookie = `${HINT_COOKIE}=1; Path=/`;
    vi.spyOn(api, "me").mockResolvedValue(mockUser);
    render(<HeroCta />);
    expect(await screen.findByText(INSTALL_COMMAND)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Sign in with Google/ })).toBeNull();
    expect(screen.getByRole("link", { name: "What is Switchboard?" })).toBeInTheDocument();
  });
});

describe("Google Identity Services loader", () => {
  it("loads Google's script once, renders the button, and passes the ID token on", async () => {
    vi.resetModules();
    const { renderGoogleButton, loadGoogle, GIS_SRC, forgetGoogleChoice } = await import("@/lib/auth/google");
    const initialize = vi.fn();
    const renderButton = vi.fn();
    const disableAutoSelect = vi.fn();
    const onCredential = vi.fn();
    const pending = renderGoogleButton(
      document.createElement("div"),
      "id.apps.googleusercontent.com",
      onCredential,
      vi.fn(),
    );
    const script = document.head.querySelector<HTMLScriptElement>(`script[src="${GIS_SRC}"]`)!;
    expect(script).not.toBeNull();
    window.google = { accounts: { id: { initialize, renderButton, disableAutoSelect } } };
    await act(async () => {
      script.onload?.(new Event("load"));
      await pending;
    });
    expect(initialize).toHaveBeenCalledWith(
      expect.objectContaining({ client_id: "id.apps.googleusercontent.com", ux_mode: "popup" }),
    );
    expect(renderButton).toHaveBeenCalled();
    initialize.mock.calls[0]![0].callback({ credential: "jwt" });
    expect(onCredential).toHaveBeenCalledWith("jwt");
    await expect(loadGoogle()).resolves.toBe(window.google);
    forgetGoogleChoice();
    expect(disableAutoSelect).toHaveBeenCalled();
    delete window.google;
  });

  it("reports when Google can't be reached", async () => {
    vi.resetModules();
    const { loadGoogle, GIS_SRC } = await import("@/lib/auth/google");
    document.head.querySelectorAll(`script[src="${GIS_SRC}"]`).forEach((s) => s.remove());
    const pending = loadGoogle();
    document.head.querySelector<HTMLScriptElement>(`script[src="${GIS_SRC}"]`)!.onerror?.(new Event("error"));
    await expect(pending).rejects.toThrow(/Couldn't reach Google/);
  });
});
