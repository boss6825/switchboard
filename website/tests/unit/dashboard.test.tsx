import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccountDetailsApp } from "@/components/dashboard/AccountDetailsApp";
import { ComingSoonPanel } from "@/components/dashboard/ComingSoonPanel";
import { DashboardApp } from "@/components/dashboard/DashboardApp";
import { formatSeen, isoDate, providerName } from "@/components/dashboard/format";
import { ProfileHeader } from "@/components/dashboard/ProfileHeader";
import { WrappedPanel } from "@/components/dashboard/WrappedPanel";
import { wrapped } from "@/content/site";
import { api, ApiError, type Account } from "@/lib/api";
import { MOCK_SCENARIO_COOKIE, mockAccount } from "@/lib/api/mock";
import { auth } from "@/lib/auth";
import { fastMock, hint, mockScenario, mockSignedIn, visit } from "./helpers";
import { stubMatchMedia } from "./setup";

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

beforeEach(() => {
  router.replace.mockReset();
  stubMatchMedia(() => false);
  auth.forget();
  fastMock();
});

const region = (name: string | RegExp) => screen.getByRole("region", { name });
/** Signs the mock in and renders the whole dashboard, waiting for every panel to load. */
async function openDashboard() {
  mockSignedIn();
  const user = userEvent.setup();
  render(<DashboardApp />);
  await screen.findByRole("heading", { level: 1 });
  await waitFor(() => expect(document.querySelector('[data-state="loading"]')).toBeNull());
  return user;
}
/** The same, for the account details page. */
async function openAccount() {
  mockSignedIn();
  const user = userEvent.setup();
  render(<AccountDetailsApp />);
  await screen.findByRole("heading", { level: 1 });
  return user;
}
const link = { href: "/dashboard/account", label: "Account details" };

describe("dashboard: who can see it", () => {
  it("shows a loading state while the relay is asked", () => {
    mockSignedIn();
    render(<DashboardApp />);
    expect(screen.getByRole("status", { name: "Loading your account" })).toBeInTheDocument();
  });

  it("signed out: sends you to sign in, and shows no account data", async () => {
    render(<DashboardApp />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/sign-in?next=%2Fdashboard"));
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(api.tokens).not.toHaveBeenCalled();
    expect(api.history).not.toHaveBeenCalled();
  });

  it("relay down: says so, and loads on Try again", async () => {
    mockSignedIn();
    mockScenario("error");
    const user = userEvent.setup();
    render(<DashboardApp />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't load your account. Check your connection and try again.",
    );
    expect(router.replace).not.toHaveBeenCalled(); // an error is not "signed out"
    document.cookie = `${MOCK_SCENARIO_COOKIE}=; Max-Age=0; Path=/`;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Dev User" })).toBeInTheDocument();
  });
});

describe("dashboard: panels with the mock relay's data", () => {
  it("the profile header, and every panel", async () => {
    await openDashboard();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Dev User");
    expect(screen.getByText("dev@example.com")).toHaveTextContent("@sb_dev123 · dev@example.com");
    expect(screen.getByText(/Signs in with Email link · Member since \d{4}-\d{2}-\d{2}/)).toBeInTheDocument();
    expect(screen.getByText("DU")).toBeInTheDocument(); // initials
    for (const title of ["Get your Wrapped", "Coming soon"]) expect(region(title)).toBeInTheDocument();
    // handle, export and delete live on the account details page
    expect(screen.queryByRole("region", { name: "Your data" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Handle" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Your agents" })).toBeNull();
    expect(screen.getByRole("link", { name: "Account details" })).toHaveAttribute(
      "href",
      "/dashboard/account",
    );
    expect(hint()).toBe("1"); // the relay confirmed the session
  });

  it("a new account is welcomed, and the welcome leaves the address bar", async () => {
    visit("/dashboard?welcome=1");
    await openDashboard();
    expect(region("You're in. Get your Wrapped")).toBeInTheDocument();
    expect(location.pathname).toBe("/dashboard");
    expect(location.search).toBe("");
  });
});

describe("account details: handle", () => {
  it("changes the handle everywhere it is shown", async () => {
    const user = await openAccount();
    const profile = within(region("Handle"));
    await user.type(profile.getByLabelText("New handle"), "@New_Handle");
    await user.click(profile.getByRole("button", { name: "Change handle" }));
    expect(await profile.findByText("Your handle is now @new_handle.")).toBeInTheDocument();
    expect(api.updateAccount).toHaveBeenCalledWith({ handle: "New_Handle" });
    expect(profile.getByLabelText("New handle")).toHaveValue("");
    expect(profile.getByLabelText("New handle")).toHaveAttribute("placeholder", "new_handle");
    expect(screen.getByText("dev@example.com")).toHaveTextContent("@new_handle · dev@example.com");
    expect(screen.getByLabelText("Type new_handle to confirm")).toBeInTheDocument();
  });

  it.each([
    ["taken", "That handle is taken; pick another."],
    ["1abc", "A handle is 3-20 characters: letters, digits and _, starting with a letter."],
  ])("refuses %s with the relay's reason", async (handle, message) => {
    const user = await openAccount();
    const profile = within(region("Handle"));
    await user.type(profile.getByLabelText("New handle"), handle);
    await user.click(profile.getByRole("button", { name: "Change handle" }));
    expect(await profile.findByRole("alert")).toHaveTextContent(message);
    expect(screen.getByText(/@sb_dev123 ·/)).toBeInTheDocument();
    expect(profile.getByRole("button", { name: "Change handle" })).toBeEnabled();
  });

  it("asks for a handle before sending", async () => {
    const user = await openAccount();
    const profile = within(region("Handle"));
    await user.type(profile.getByLabelText("New handle"), "  @ ");
    await user.click(profile.getByRole("button", { name: "Change handle" }));
    expect(profile.getByRole("alert")).toHaveTextContent("Type the handle you want.");
    expect(api.updateAccount).not.toHaveBeenCalled();
  });
});

describe("data panel: export and delete", () => {
  it("downloads everything as one file", async () => {
    const createObjectURL = vi.fn<(blob: Blob) => string>(() => "blob:mock-export");
    Object.defineProperty(URL, "createObjectURL", { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: vi.fn(), configurable: true });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      expect(this.href).toBe("blob:mock-export");
      expect(this.download).toBe("switchboard-export-sb_dev123.json");
    });
    const user = await openAccount();
    const data = within(region("Your data"));
    await user.click(data.getByRole("button", { name: "Download my data" }));
    expect(await data.findByText("Downloaded switchboard-export-sb_dev123.json.")).toBeInTheDocument();
    expect(click).toHaveBeenCalledTimes(1);
    const blob = createObjectURL.mock.calls[0]![0];
    expect(JSON.parse(await blob.text()).person.handle).toBe("sb_dev123");
  });

  it("says when the export fails", async () => {
    const user = await openAccount();
    vi.mocked(api.exportData).mockRejectedValueOnce(new Error("down"));
    const data = within(region("Your data"));
    await user.click(data.getByRole("button", { name: "Download my data" }));
    expect(await data.findByRole("alert")).toHaveTextContent("The export didn't finish. Try again.");
  });

  it("delete stays disabled until the handle is typed exactly", async () => {
    const user = await openAccount();
    const data = within(region("Your data"));
    const confirm = data.getByLabelText("Type sb_dev123 to confirm");
    const remove = data.getByRole("button", { name: "Delete my account" });
    expect(remove).toBeDisabled();
    await user.type(confirm, "sb_dev12");
    expect(remove).toBeDisabled();
    await user.type(confirm, "3");
    expect(remove).toBeEnabled();
    await user.clear(confirm);
    await user.type(confirm, " @sb_dev123 ");
    expect(remove).toBeEnabled();
    await user.clear(confirm);
    await user.type(confirm, "SB_DEV123");
    expect(remove).toBeDisabled();
    expect(api.deleteAccount).not.toHaveBeenCalled();
  });

  it("deletes the account, forgets the session and says so on the home page", async () => {
    const user = await openAccount();
    expect(hint()).toBe("1");
    const data = within(region("Your data"));
    await user.type(data.getByLabelText("Type sb_dev123 to confirm"), "sb_dev123");
    await user.click(data.getByRole("button", { name: "Delete my account" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/?deleted=1"));
    expect(api.deleteAccount).toHaveBeenCalledTimes(1);
    expect(hint()).toBeUndefined();
    await expect(api.account()).resolves.toBeNull();
  });

  it("a failed delete says why and can be tried again", async () => {
    const user = await openAccount();
    vi.mocked(api.deleteAccount).mockRejectedValueOnce(
      new ApiError("http", "could not delete right now", 500, "internal"),
    );
    const data = within(region("Your data"));
    await user.type(data.getByLabelText("Type sb_dev123 to confirm"), "sb_dev123");
    await user.click(data.getByRole("button", { name: "Delete my account" }));
    expect(await data.findByRole("alert")).toHaveTextContent("Could not delete right now.");
    expect(data.getByRole("button", { name: "Delete my account" })).toBeEnabled();
    expect(router.replace).not.toHaveBeenCalled();
    expect(hint()).toBe("1");
  });
});

describe("account details page", () => {
  it("signed out: sends you to sign in, coming back here", async () => {
    render(<AccountDetailsApp />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/sign-in?next=%2Fdashboard%2Faccount"));
  });

  it("the handle and data panels, and a way back", async () => {
    await openAccount();
    for (const title of ["Handle", "Your data"]) expect(region(title)).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).toBeNull(); // no launch email any more
    expect(screen.getByRole("link", { name: "Back to dashboard" })).toHaveAttribute("href", "/dashboard");
  });
});

describe("coming soon: browser notification", () => {
  const stubNotification = (
    permission: NotificationPermission,
    answer: NotificationPermission = permission,
  ) => {
    const requestPermission = vi.fn(async () => answer);
    Object.defineProperty(window, "Notification", {
      value: { permission, requestPermission },
      configurable: true,
      writable: true,
    });
    return requestPermission;
  };
  beforeEach(() => localStorage.clear());

  it("says the agent network is coming", () => {
    stubNotification("default");
    render(<ComingSoonPanel />);
    expect(screen.getByRole("heading", { level: 3 })).toHaveTextContent(
      "Your agent can talk to anyone's agent on the internet",
    );
  });

  it("ticking asks the browser, and remembers a yes", async () => {
    const ask = stubNotification("default", "granted");
    render(<ComingSoonPanel />);
    const box = screen.getByRole("checkbox", { name: "Notify me in this browser when it ships" });
    expect(box).not.toBeChecked();
    await userEvent.click(box);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Done. This browser will tell you when it ships.")).toBeInTheDocument();
    expect(box).toBeChecked();
    expect(localStorage.getItem("sb_notify_launch")).toBe("1");
    await userEvent.click(box);
    expect(box).not.toBeChecked();
    expect(localStorage.getItem("sb_notify_launch")).toBeNull();
  });

  it("a blocked site: unticks and says how to allow it", async () => {
    const ask = stubNotification("denied");
    render(<ComingSoonPanel />);
    const box = screen.getByRole("checkbox");
    await userEvent.click(box);
    expect(ask).not.toHaveBeenCalled();
    expect(await screen.findByRole("alert")).toHaveTextContent("Notifications are blocked for this site.");
    expect(box).not.toBeChecked();
  });

  it("starts ticked when this browser already said yes", async () => {
    stubNotification("granted");
    localStorage.setItem("sb_notify_launch", "1");
    render(<ComingSoonPanel />);
    await waitFor(() => expect(screen.getByRole("checkbox")).toBeChecked());
  });

  it("a browser without notifications says so", async () => {
    // @ts-expect-error removing the API to simulate an old browser
    delete window.Notification;
    render(<ComingSoonPanel />);
    await userEvent.click(screen.getByRole("checkbox"));
    expect(await screen.findByRole("alert")).toHaveTextContent("This browser can't show notifications.");
  });
});

describe("profile header and sign out", () => {
  const base = mockAccount();

  it("signs out to the home page, forgetting the session", async () => {
    const user = await openDashboard();
    const disableAutoSelect = vi.fn();
    window.google = { accounts: { id: { disableAutoSelect } } } as unknown as typeof window.google;
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
    expect(api.signOut).toHaveBeenCalled();
    expect(disableAutoSelect).toHaveBeenCalled();
    expect(hint()).toBeUndefined();
    delete window.google;
  });

  it("says so when signing out fails", async () => {
    vi.mocked(api.signOut).mockRejectedValueOnce(new Error("down"));
    render(<ProfileHeader link={link} account={base} />);
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't sign out. Try again.");
    expect(screen.getByRole("button", { name: "Sign out" })).toBeEnabled();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("without a name: the handle is the title, and the initials come from it", () => {
    render(<ProfileHeader link={link} account={{ ...base, name: null, handle: "ada_lovelace" }} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("@ada_lovelace");
    expect(screen.getByText("AL")).toBeInTheDocument();
    expect(screen.queryByText(/@ada_lovelace ·/)).toBeNull();
  });

  it("no email, no sign-in methods, no date", () => {
    render(<ProfileHeader link={link} account={{ ...base, email: null, sign_in: [], since: null }} />);
    expect(screen.getByText("No email")).toBeInTheDocument();
    expect(screen.getByText("No sign-in methods")).toBeInTheDocument();
    expect(screen.queryByText(/Member since/)).toBeNull();
  });

  it("names each sign-in method once", () => {
    const method = { email: "a@example.com", since: null, last_used: null };
    const account: Account = {
      ...base,
      sign_in: [
        { provider: "google", ...method },
        { provider: "email", ...method },
        { provider: "google", ...method },
        { provider: "passkey", ...method },
      ],
    };
    render(<ProfileHeader link={link} account={account} />);
    expect(screen.getByText(/Signs in with Google, Email link, passkey/)).toBeInTheDocument();
  });
});

describe("the Wrapped panel", () => {
  it("the three steps, with the full prompt to copy", () => {
    render(<WrappedPanel welcome={false} />);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Get your Wrapped");
    for (const step of wrapped.steps) expect(screen.getByText(step.title)).toBeInTheDocument();
    expect(screen.getByText(/switchboard-pro@latest install$/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy prompt" })).toBeInTheDocument();
    expect(screen.getByText(wrapped.sayPhrase)).toBeInTheDocument();
    expect(screen.getByText("Run it by hand instead")).toBeInTheDocument();
  });
});

describe("rendering data from the relay", () => {
  const evil = '<script>window.__pwned = 1</script>"><img src=x onerror="window.__pwned=2">';

  it("shows HTML-looking strings as plain text, never as markup", async () => {
    const { container } = render(
      <ProfileHeader link={link} account={{ ...mockAccount(), name: evil, email: evil }} />,
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(evil);
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img[onerror]")).toBeNull();
    expect((window as { __pwned?: number }).__pwned).toBeUndefined();
  });
});

describe("dates and times", () => {
  const now = Date.parse("2026-12-11T12:00:00Z");

  it.each([
    [null, "Never"],
    ["not a date", "Never"],
    ["2026-12-11T11:59:50Z", "Just now"],
    ["2026-12-11T11:30:00Z", "30 min ago"],
    ["2026-12-11T06:00:00Z", "6 h ago"],
    ["2026-12-09T13:00:00Z", "47 h ago"],
    ["2026-11-01T00:00:00Z", "2026-11-01"],
  ])("last used %s -> %s", (iso, label) => expect(formatSeen(iso, now)).toBe(label));

  it("ISO-8601 dates in UTC, empty for none", () => {
    expect(isoDate("2026-12-11T23:30:00-05:00")).toBe("2026-12-12");
    expect(isoDate(null)).toBe("");
    expect(isoDate(undefined)).toBe("");
    expect(isoDate("garbage")).toBe("");
  });

  it("sign-in providers by name", () => {
    expect(providerName("google")).toBe("Google");
    expect(providerName("email")).toBe("Email link");
    expect(providerName("github")).toBe("github");
  });
});
