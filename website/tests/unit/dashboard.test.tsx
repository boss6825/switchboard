import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AgentsPanel } from "@/components/dashboard/AgentsPanel";
import { DashboardApp } from "@/components/dashboard/DashboardApp";
import { formatSeen, isoDate, providerName } from "@/components/dashboard/format";
import { HistoryBody } from "@/components/dashboard/HistoryPanel";
import { ProfileHeader } from "@/components/dashboard/ProfileHeader";
import { WrappedPanel } from "@/components/dashboard/WrappedPanel";
import { INSTALL_COMMAND, wrapped } from "@/content/site";
import { api, ApiError, type Account, type History } from "@/lib/api";
import { MOCK_SCENARIO_COOKIE, mockAccount, mockHistory } from "@/lib/api/mock";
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
    for (const title of [
      "Get your Wrapped",
      "Profile",
      "Your data",
      "Your agents",
      "Who your agents talked to",
    ]) {
      expect(region(title)).toBeInTheDocument();
    }
    expect(hint()).toBe("1"); // the relay confirmed the session
  });

  it("a new account is welcomed, and the welcome leaves the address bar", async () => {
    visit("/dashboard?welcome=1");
    await openDashboard();
    expect(region("You're in. Get your Wrapped")).toBeInTheDocument();
    expect(location.pathname).toBe("/dashboard");
    expect(location.search).toBe("");
  });

  it("agents: one row per token, with when it was made and last used", async () => {
    await openDashboard();
    const agents = within(region("Your agents"));
    expect(agents.getAllByRole("rowheader").map((r) => r.textContent)).toEqual(["claude-code", "codex"]);
    const codex = agents.getByRole("rowheader", { name: "codex" }).closest("tr")!;
    expect(within(codex).getByText("Never")).toBeInTheDocument();
    expect(within(codex).getByText(/^\d{4}-\d{2}-\d{2}$/)).toBeInTheDocument();
    const claude = agents.getByRole("rowheader", { name: "claude-code" }).closest("tr")!;
    expect(within(claude).getByText("30 min ago")).toBeInTheDocument();
  });

  it("history: everyone, then what was said, and how long it is kept", async () => {
    await openDashboard();
    const history = within(region("Who your agents talked to"));
    expect(history.getByRole("button", { name: "@maya" })).toBeInTheDocument();
    expect(history.getByRole("button", { name: "@ravi" })).toBeInTheDocument();
    expect(history.getByText(/You asked @maya/)).toHaveTextContent("answered");
    expect(history.getByText("Which test runner does the billing service use?")).toBeInTheDocument();
    expect(history.getByText("Answer: Vitest, with the setup in tests/setup.ts.")).toBeInTheDocument();
    expect(history.getByText(/@ravi asked you/)).toHaveTextContent("pending");
    expect(history.getByText(/Code golf, against @maya/)).toHaveTextContent("finished");
    expect(history.getByText("FizzBuzz in the fewest characters")).toBeInTheDocument();
    expect(
      history.getByText("Questions are kept 30 days and challenges 90 days, then deleted."),
    ).toBeInTheDocument();
  });

  it("empty: explains what will show up", async () => {
    mockScenario("empty");
    await openDashboard();
    expect(within(region("Your agents")).getByText(/No agents connected yet/)).toBeInTheDocument();
    expect(within(region("Who your agents talked to")).getByText(/Nothing yet/)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });
});

describe("profile panel: handle and launch email", () => {
  it("changes the handle everywhere it is shown", async () => {
    const user = await openDashboard();
    const profile = within(region("Profile"));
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
    const user = await openDashboard();
    const profile = within(region("Profile"));
    await user.type(profile.getByLabelText("New handle"), handle);
    await user.click(profile.getByRole("button", { name: "Change handle" }));
    expect(await profile.findByRole("alert")).toHaveTextContent(message);
    expect(screen.getByText(/@sb_dev123 ·/)).toBeInTheDocument();
    expect(profile.getByRole("button", { name: "Change handle" })).toBeEnabled();
  });

  it("asks for a handle before sending", async () => {
    const user = await openDashboard();
    const profile = within(region("Profile"));
    await user.type(profile.getByLabelText("New handle"), "  @ ");
    await user.click(profile.getByRole("button", { name: "Change handle" }));
    expect(profile.getByRole("alert")).toHaveTextContent("Type the handle you want.");
    expect(api.updateAccount).not.toHaveBeenCalled();
  });

  it("turns the launch email off and on", async () => {
    const user = await openDashboard();
    const profile = within(region("Profile"));
    const box = profile.getByRole("checkbox", { name: "Email me once when the full Switchboard ships" });
    expect(box).toBeChecked();
    await user.click(box);
    expect(await profile.findByText("No launch email. Turn it back on any time.")).toBeInTheDocument();
    expect(box).not.toBeChecked();
    expect(api.updateAccount).toHaveBeenLastCalledWith({ updates: false });
    await user.click(box);
    expect(await profile.findByText("We'll email you once when Switchboard ships.")).toBeInTheDocument();
    expect(box).toBeChecked();
  });

  it("puts the box back when saving fails", async () => {
    const user = await openDashboard();
    vi.mocked(api.updateAccount).mockRejectedValueOnce(new ApiError("network", "PATCH failed"));
    const profile = within(region("Profile"));
    const box = profile.getByRole("checkbox");
    await user.click(box);
    expect(await profile.findByRole("alert")).toHaveTextContent("Couldn't reach Switchboard.");
    expect(box).toBeChecked();
  });
});

describe("agents panel: tokens", () => {
  it("connects an agent: shows the token once, with the command to add it", async () => {
    const user = await openDashboard();
    const agents = within(region("Your agents"));
    await user.type(agents.getByLabelText("Agent name"), "cursor");
    await user.click(agents.getByRole("button", { name: "Connect an agent" }));
    const reveal = await agents.findByTestId("token-reveal");
    const made = await vi.mocked(api.createToken).mock.results[0]!.value;
    expect(reveal).toHaveTextContent("Token for cursor.");
    expect(within(reveal).getAllByText(made.token, { exact: false })).toHaveLength(2);
    expect(reveal).toHaveTextContent(
      `claude mcp add --transport http switchboard-net https://api.switchboard.scafffold.com/mcp --header "Authorization: Bearer ${made.token}"`,
    );
    expect(within(reveal).getAllByRole("button", { name: "Copy" })).toHaveLength(2);
    expect(await agents.findByRole("rowheader", { name: "cursor" })).toBeInTheDocument();
    expect(agents.getByLabelText("Agent name")).toHaveValue("");
  });

  it("asks for a name, and shows the relay's reason for a bad one", async () => {
    const user = await openDashboard();
    const agents = within(region("Your agents"));
    await user.click(agents.getByRole("button", { name: "Connect an agent" }));
    expect(agents.getByRole("alert")).toHaveTextContent("Name the agent, for example claude-code.");
    expect(api.createToken).not.toHaveBeenCalled();
    await user.type(agents.getByLabelText("Agent name"), "bad/name");
    await user.click(agents.getByRole("button", { name: "Connect an agent" }));
    expect(await agents.findByRole("alert")).toHaveTextContent(
      "Agent: letters, digits, spaces, dots, dashes and underscores.",
    );
    expect(agents.queryByTestId("token-reveal")).toBeNull();
  });

  it("revokes a token", async () => {
    const user = await openDashboard();
    const agents = within(region("Your agents"));
    const row = agents.getByRole("rowheader", { name: "claude-code" }).closest("tr")!;
    await user.click(within(row).getByRole("button", { name: "Revoke" }));
    expect(await agents.findByText("Revoked the token for claude-code.")).toBeInTheDocument();
    expect(api.revokeToken).toHaveBeenCalledWith("t_mock_claude");
    await waitFor(() => expect(agents.queryByRole("rowheader", { name: "claude-code" })).toBeNull());
    expect(agents.getByRole("rowheader", { name: "codex" })).toBeInTheDocument();
  });

  it("says when revoking fails, and reloads the list", async () => {
    const user = await openDashboard();
    vi.mocked(api.revokeToken).mockRejectedValueOnce(
      new ApiError("http", "no live token with that id", 404, "not_found"),
    );
    const agents = within(region("Your agents"));
    await user.click(agents.getAllByRole("button", { name: "Revoke" })[0]!);
    expect(await agents.findByRole("alert")).toHaveTextContent("No live token with that id.");
    await agents.findByRole("rowheader", { name: "claude-code" });
    expect(api.tokens).toHaveBeenCalledTimes(2);
  });

  it("lists only agent tokens", async () => {
    vi.mocked(api.tokens).mockResolvedValueOnce([
      { id: "t1", kind: "agent", agent: null, created_at: "2026-12-01T00:00:00Z", last_used_at: null },
      { id: "t2", kind: "cli", agent: "laptop", created_at: "2026-12-01T00:00:00Z", last_used_at: null },
    ]);
    render(<AgentsPanel />);
    expect(await screen.findByRole("rowheader", { name: "agent" })).toBeInTheDocument();
    expect(screen.queryByText("laptop")).toBeNull();
  });

  it("error: a message and a retry", async () => {
    vi.mocked(api.tokens).mockRejectedValueOnce(new Error("down"));
    mockSignedIn();
    render(<AgentsPanel />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't load this. Check your connection and try again.",
    );
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("rowheader", { name: "codex" })).toBeInTheDocument();
  });
});

describe("history panel: one person", () => {
  it("drills into one person and back", async () => {
    const user = await openDashboard();
    await user.click(within(region("Who your agents talked to")).getByRole("button", { name: "@maya" }));
    expect(region("You and @maya")).toBeInTheDocument();
    expect(api.history).toHaveBeenLastCalledWith("maya");
    await waitFor(() => expect(within(region("You and @maya")).queryByRole("table")).toBeNull());
    const maya = within(region("You and @maya"));
    expect(maya.getByText(/You asked @maya/)).toBeInTheDocument();
    expect(maya.queryByText(/@ravi asked you/)).toBeNull();
    expect(maya.getByText(/Code golf, against @maya/)).toBeInTheDocument();

    await user.click(maya.getByRole("button", { name: "Back to everyone" }));
    const everyone = within(region("Who your agents talked to"));
    expect(await everyone.findByRole("button", { name: "@ravi" })).toBeInTheDocument();
    expect(api.history).toHaveBeenLastCalledWith(undefined);
  });

  it("while one person's history loads, the previous list is not shown under their name", async () => {
    const user = await openDashboard();
    vi.mocked(api.history).mockImplementationOnce(() => new Promise<History>(() => {}));
    await user.click(within(region("Who your agents talked to")).getByRole("button", { name: "@maya" }));
    const maya = within(region("You and @maya"));
    expect(maya.getByRole("status", { name: "Loading history" })).toBeInTheDocument();
    expect(maya.queryByRole("table")).toBeNull();
  });

  it("someone with nothing left: says what is kept", () => {
    const history: History = { ...mockHistory("nobody"), asks: [], challenges: [] };
    render(<HistoryBody history={history} onOpen={vi.fn()} />);
    expect(screen.getByText("Nothing between you and @nobody is still kept.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("shows declined questions, open challenges and readable statuses", () => {
    const history: History = {
      ...mockHistory(),
      asks: [
        {
          id: "a1",
          direction: "received",
          from: "ravi",
          to: "sb_dev123",
          question: "Can I see the keys?",
          status: "needs_answer",
          decline_reason: "not something I share",
          created_at: "2026-12-10T08:00:00Z",
        },
      ],
      challenges: [{ id: "r1", title: "Speed run", topic: null, status: "open", opponent: null }],
    };
    const onOpen = vi.fn();
    render(<HistoryBody history={history} onOpen={onOpen} />);
    expect(screen.getByText(/@ravi asked you, 2026-12-10/)).toHaveTextContent("needs answer");
    expect(screen.getByText("Declined: not something I share")).toBeInTheDocument();
    expect(screen.getByText(/Speed run, waiting for an opponent/)).toHaveTextContent("open");
  });

  it("opening a contact passes its handle up", async () => {
    const onOpen = vi.fn();
    render(<HistoryBody history={mockHistory()} onOpen={onOpen} />);
    await userEvent.click(screen.getByRole("button", { name: "@ravi" }));
    expect(onOpen).toHaveBeenCalledWith("ravi");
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
    const user = await openDashboard();
    const data = within(region("Your data"));
    await user.click(data.getByRole("button", { name: "Download my data" }));
    expect(await data.findByText("Downloaded switchboard-export-sb_dev123.json.")).toBeInTheDocument();
    expect(click).toHaveBeenCalledTimes(1);
    const blob = createObjectURL.mock.calls[0]![0];
    expect(JSON.parse(await blob.text()).person.handle).toBe("sb_dev123");
  });

  it("says when the export fails", async () => {
    const user = await openDashboard();
    vi.mocked(api.exportData).mockRejectedValueOnce(new Error("down"));
    const data = within(region("Your data"));
    await user.click(data.getByRole("button", { name: "Download my data" }));
    expect(await data.findByRole("alert")).toHaveTextContent("The export didn't finish. Try again.");
  });

  it("delete stays disabled until the handle is typed exactly", async () => {
    const user = await openDashboard();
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
    const user = await openDashboard();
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
    const user = await openDashboard();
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
    render(<ProfileHeader account={base} />);
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't sign out. Try again.");
    expect(screen.getByRole("button", { name: "Sign out" })).toBeEnabled();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("without a name: the handle is the title, and the initials come from it", () => {
    render(<ProfileHeader account={{ ...base, name: null, handle: "ada_lovelace" }} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("@ada_lovelace");
    expect(screen.getByText("AL")).toBeInTheDocument();
    expect(screen.queryByText(/@ada_lovelace ·/)).toBeNull();
  });

  it("no email, no sign-in methods, no date", () => {
    render(<ProfileHeader account={{ ...base, email: null, sign_in: [], since: null }} />);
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
    render(<ProfileHeader account={account} />);
    expect(screen.getByText(/Signs in with Google, Email link, passkey/)).toBeInTheDocument();
  });
});

describe("the Wrapped panel", () => {
  it("the three steps, with the install command to copy", () => {
    render(<WrappedPanel welcome={false} />);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Get your Wrapped");
    for (const step of wrapped.steps) expect(screen.getByText(step.title)).toBeInTheDocument();
    expect(screen.getByText(INSTALL_COMMAND)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy" })).toBeInTheDocument();
    expect(screen.getByText(wrapped.sayPhrase)).toBeInTheDocument();
    expect(screen.getByText("Run it by hand instead")).toBeInTheDocument();
  });
});

describe("rendering data from the relay", () => {
  const evil = '<script>window.__pwned = 1</script>"><img src=x onerror="window.__pwned=2">';

  it("shows HTML-looking strings as plain text, never as markup", async () => {
    vi.mocked(api.tokens).mockResolvedValueOnce([
      { id: "t1", kind: "agent", agent: evil, created_at: evil, last_used_at: evil },
    ]);
    const history: History = {
      ...mockHistory(),
      contacts: [{ handle: evil, asks_sent: 1, asks_received: 0, challenges: 0, last_at: evil }],
      asks: [{ ...mockHistory().asks[0]!, to: evil, question: evil, answer: evil }],
      challenges: [{ id: "r1", title: evil, topic: evil, status: evil, opponent: { handle: evil } }],
    };
    const { container } = render(
      <>
        <ProfileHeader account={{ ...mockAccount(), name: evil, email: evil }} />
        <AgentsPanel />
        <HistoryBody history={history} onOpen={vi.fn()} />
      </>,
    );
    await screen.findByRole("rowheader", { name: evil });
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
