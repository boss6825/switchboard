import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SignInPanel } from "@/components/auth/SignInPanel";
import { SignInReturn } from "@/components/auth/SignInReturn";
import { HeroCta } from "@/components/hero/HeroCta";
import { INSTALL_COMMAND, hero } from "@/content/site";
import { api, ApiError } from "@/lib/api";
import { MOCK_LINK_TOKEN, mockAccount } from "@/lib/api/mock";
import { auth } from "@/lib/auth";
import { SIGN_IN_ERRORS } from "@/lib/auth/google";
import { rememberNext, signInPending, takeNext } from "@/lib/auth/redirect";
import { DESKTOP_UA, INSTAGRAM_UA, hint, setHint, userAgent, visit } from "./helpers";
import { stubMatchMedia } from "./setup";

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() };
let search = new URLSearchParams();
vi.mock("next/navigation", () => ({ useRouter: () => router, useSearchParams: () => search }));

const methods = { google_client_id: null, email: true, site_url: null, relay_url: "mock" };

beforeEach(() => {
  router.replace.mockReset();
  search = new URLSearchParams();
  userAgent(DESKTOP_UA);
  stubMatchMedia(() => false);
  auth.forget();
  vi.spyOn(auth, "currentAccount").mockResolvedValue(null);
  vi.spyOn(auth, "config").mockResolvedValue(methods);
});

/** The panel's alert line is always there (empty when all is well): wait for its words. */
const alertSays = (text: string) => waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(text));
const emailInput = () => screen.getByLabelText("Email me a sign-in link");
const sendLink = async (email: string) => {
  const user = userEvent.setup();
  await screen.findByRole("button", { name: "Send link" });
  if (email) await user.type(emailInput(), email);
  await user.click(screen.getByRole("button", { name: "Send link" }));
};

describe("sign-in panel (mock mode)", () => {
  it("waits for the relay before showing any control", async () => {
    render(<SignInPanel />);
    expect(screen.queryByTestId("mock-sign-in")).toBeNull();
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(await screen.findByTestId("mock-sign-in")).toHaveTextContent("Continue with Google (mock)");
    expect(screen.getByText(/Mock mode: no Google account is used/)).toBeInTheDocument();
    expect(screen.queryByTestId("google-button")).toBeNull();
  });

  it("the mock Google button signs in through the mock link and goes to ?next=", async () => {
    search = new URLSearchParams("next=/#start");
    const verify = vi.spyOn(api, "verifyEmailSignIn");
    render(<SignInPanel />);
    await userEvent.click(await screen.findByTestId("mock-sign-in"));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/#start"));
    expect(verify).toHaveBeenCalledWith(MOCK_LINK_TOKEN);
    expect(hint()).toBe("1");
  });

  it("never follows ?next= to another site", async () => {
    search = new URLSearchParams("next=https://evil.com");
    vi.spyOn(api, "verifyEmailSignIn").mockResolvedValue({ account: mockAccount(), created: false });
    render(<SignInPanel />);
    await userEvent.click(await screen.findByTestId("mock-sign-in"));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/dashboard"));
  });

  it("shows an error when the mock sign-in fails, and lets you try again", async () => {
    vi.spyOn(api, "verifyEmailSignIn").mockRejectedValue(new Error("down"));
    render(<SignInPanel />);
    await userEvent.click(await screen.findByTestId("mock-sign-in"));
    await alertSays("Sign-in didn't finish. Please try again.");
    expect(screen.getByTestId("mock-sign-in")).toBeEnabled();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("already signed in: goes straight on, without asking which methods exist", async () => {
    search = new URLSearchParams("next=/stats");
    vi.spyOn(auth, "currentAccount").mockResolvedValue(mockAccount());
    render(<SignInPanel />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/stats"));
    expect(auth.config).not.toHaveBeenCalled();
  });

  it("says so when the relay can't be reached", async () => {
    vi.spyOn(auth, "currentAccount").mockRejectedValue(new Error("offline"));
    render(<SignInPanel />);
    await alertSays("Couldn't reach Switchboard. Check your connection and reload the page.");
    expect(screen.queryByTestId("mock-sign-in")).toBeNull();
  });

  it("shows the message for a failed Google sign-in (?error=)", async () => {
    search = new URLSearchParams("error=nonce");
    render(<SignInPanel />);
    await screen.findByTestId("mock-sign-in");
    expect(screen.getByRole("alert")).toHaveTextContent(SIGN_IN_ERRORS.nonce!);
  });

  it("an unknown ?error= code gets the general message, never the code itself", async () => {
    search = new URLSearchParams("error=<b>x</b>");
    render(<SignInPanel />);
    await screen.findByTestId("mock-sign-in");
    expect(screen.getByRole("alert")).toHaveTextContent(SIGN_IN_ERRORS.other!);
    expect(screen.getByRole("alert")).not.toHaveTextContent("<b>");
  });
});

describe("sign-in panel: email link", () => {
  it("sends the link, remembers where to go, and offers the mock link", async () => {
    search = new URLSearchParams("next=/#wrapped");
    const start = vi.spyOn(api, "startEmailSignIn");
    render(<SignInPanel />);
    await sendLink("  dev@example.com ");
    expect(await screen.findByText(/Sent\. Open the link we emailed to/)).toHaveTextContent(
      "Sent. Open the link we emailed to dev@example.com. It works once, for 15 minutes.",
    );
    expect(start).toHaveBeenCalledWith("dev@example.com");
    expect(emailInput()).toHaveValue("");
    expect(screen.getByTestId("mock-link")).toHaveAttribute("href", `/auth/verify#token=${MOCK_LINK_TOKEN}`);
    expect(screen.getByRole("alert")).toBeEmptyDOMElement();
    // the link opens in another tab, so ?next= waits in this browser
    expect(signInPending()).toBe(true);
    expect(takeNext()).toBe("/#wrapped");
    expect(hint()).toBeUndefined(); // sending a link signs no one in
  });

  it("asks for an address before sending", async () => {
    const start = vi.spyOn(api, "startEmailSignIn");
    render(<SignInPanel />);
    await sendLink("");
    expect(screen.getByRole("alert")).toHaveTextContent("Type your email address first.");
    expect(emailInput()).toHaveFocus();
    expect(start).not.toHaveBeenCalled();
  });

  it("shows the relay's reason when the address is refused", async () => {
    render(<SignInPanel />);
    await sendLink("not-an-email");
    await alertSays("That does not look like an email address.");
    expect(screen.queryByTestId("mock-link")).toBeNull();
    expect(screen.getByRole("button", { name: "Send link" })).toBeEnabled();
  });

  it("says when the relay can't be reached", async () => {
    vi.spyOn(api, "startEmailSignIn").mockRejectedValue(new ApiError("network", "POST failed"));
    render(<SignInPanel />);
    await sendLink("dev@example.com");
    await alertSays("Couldn't reach Switchboard. Check your connection and try again.");
  });

  it("a second send clears the old message", async () => {
    vi.spyOn(api, "startEmailSignIn")
      .mockRejectedValueOnce(
        new ApiError("http", "too many sign-in emails; try again in an hour", 429, "rate_limited"),
      )
      .mockResolvedValueOnce({ expiresIn: 900 });
    render(<SignInPanel />);
    await sendLink("dev@example.com");
    await alertSays("Too many sign-in emails; try again in an hour.");
    await sendLink("dev@example.com");
    await screen.findByTestId("mock-link");
    expect(screen.getByRole("alert")).toBeEmptyDOMElement();
  });
});

describe("sign-in panel: in-app browsers", () => {
  beforeEach(() => userAgent(INSTAGRAM_UA));

  it("asks to open the page in a real browser, and still offers the email link", async () => {
    render(<SignInPanel />);
    expect(await screen.findByTestId("webview-notice")).toHaveTextContent(/inside Instagram/);
    expect(screen.queryByTestId("mock-sign-in")).toBeNull();
    expect(screen.queryByText("or")).toBeNull();
    await sendLink("dev@example.com");
    expect(await screen.findByTestId("mock-link")).toBeInTheDocument();
  });

  it("copies the page's address for pasting into a browser", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<SignInPanel />);
    await userEvent.click(await screen.findByRole("button", { name: "Copy link" }));
    expect(writeText).toHaveBeenCalledWith(location.href);
    expect(screen.getByRole("button", { name: "Link copied" })).toBeInTheDocument();
  });

  it("stays on Copy link when the clipboard is blocked", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("NotAllowedError"));
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<SignInPanel />);
    await userEvent.click(await screen.findByRole("button", { name: "Copy link" }));
    expect(writeText).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Copy link" })).toBeInTheDocument();
  });
});

describe("back from Google: SignInReturn on the landing page", () => {
  it("an error from the relay goes to the sign-in page with its code", async () => {
    visit("/?signin_error=nonce#top");
    render(<SignInReturn />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/sign-in?error=nonce"));
    expect(location.search).toBe(""); // the code is gone from the address bar
    expect(location.hash).toBe("#top");
    expect(auth.currentAccount).not.toHaveBeenCalled();
  });

  it("a new account goes to the dashboard with a welcome", async () => {
    visit("/?new=1");
    vi.spyOn(auth, "currentAccount").mockResolvedValue(mockAccount());
    render(<SignInReturn />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/dashboard?welcome=1"));
    expect(location.search).toBe("");
  });

  it("a new account that started somewhere else goes back there", async () => {
    visit("/?new=1");
    rememberNext("/#wrapped");
    vi.spyOn(auth, "currentAccount").mockResolvedValue(mockAccount());
    render(<SignInReturn />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/#wrapped"));
    expect(signInPending()).toBe(false);
  });

  it("a returning account goes where the sign-in started", async () => {
    rememberNext("/stats");
    vi.spyOn(auth, "currentAccount").mockResolvedValue(mockAccount());
    render(<SignInReturn />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/stats"));
  });

  it("an ordinary visit asks nothing and goes nowhere", async () => {
    render(<SignInReturn />);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(auth.currentAccount).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("a pending sign-in that did not finish stays on the page", async () => {
    rememberNext("/stats");
    render(<SignInReturn />);
    await waitFor(() => expect(auth.currentAccount).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("after deleting the account, says so", async () => {
    visit("/?deleted=1");
    render(<SignInReturn />);
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Your account and everything in it is deleted.",
    );
    expect(location.search).toBe("");
  });
});

describe("hero buttons", () => {
  it("signed out: Get your Wrapped starts sign-up, then on to the dashboard", async () => {
    render(<HeroCta />);
    const link = await screen.findByRole("link", { name: hero.signIn });
    expect(link).toHaveAttribute("href", "/sign-in?next=%2Fdashboard");
    expect(screen.getByRole("link", { name: hero.whatIs })).toHaveAttribute("href", "/#what");
    expect(screen.queryByText(INSTALL_COMMAND)).toBeNull();
  });

  it("signed in: the install command and a link to the account", async () => {
    setHint();
    vi.mocked(auth.currentAccount).mockRestore(); // the real check, which announces its answer
    vi.spyOn(api, "account").mockResolvedValue(mockAccount());
    render(<HeroCta />);
    expect(await screen.findByText(INSTALL_COMMAND)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Your account" })).toHaveAttribute("href", "/dashboard");
    expect(screen.queryByRole("link", { name: hero.signIn })).toBeNull();
  });
});
