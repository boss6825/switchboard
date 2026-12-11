// The sign-in panel and agent tokens as they run against the real relay (live mode): Google's own
// button instead of the mock one, and the relay's address in the MCP command.
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SignInPanel } from "@/components/auth/SignInPanel";
import { AgentsPanel } from "@/components/dashboard/AgentsPanel";
import { api } from "@/lib/api";
import { auth } from "@/lib/auth";
import { renderGoogleButton } from "@/lib/auth/google";
import { signInPending, takeNext } from "@/lib/auth/redirect";
import { DESKTOP_UA, INSTAGRAM_UA, userAgent } from "./helpers";
import { stubMatchMedia } from "./setup";

vi.mock("@/lib/config", () => ({
  config: {
    NEXT_PUBLIC_SITE_URL: "https://switchboard.example",
    NEXT_PUBLIC_API_MODE: "live",
    NEXT_PUBLIC_API_BASE_URL: "https://relay.example",
  },
  isMock: false,
  relayUrl: "https://relay.example",
}));
vi.mock("@/lib/auth/google", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/google")>()),
  renderGoogleButton: vi.fn(),
}));

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() };
let search = new URLSearchParams();
vi.mock("next/navigation", () => ({ useRouter: () => router, useSearchParams: () => search }));

const offer = (google: string | null, email: boolean) =>
  vi.spyOn(auth, "config").mockResolvedValue({
    google_client_id: google,
    email,
    site_url: "https://switchboard.example",
    relay_url: "https://relay.example",
  });

beforeEach(() => {
  router.replace.mockReset();
  search = new URLSearchParams();
  userAgent(DESKTOP_UA);
  stubMatchMedia(() => false);
  vi.mocked(renderGoogleButton).mockReset().mockResolvedValue(undefined);
  vi.spyOn(auth, "currentAccount").mockResolvedValue(null);
});

describe("sign-in panel (live mode)", () => {
  it("renders Google's button with the relay's client ID, remembering where to go first", async () => {
    search = new URLSearchParams("next=/stats");
    offer("id.apps.googleusercontent.com", true);
    render(<SignInPanel />);
    const slot = await screen.findByTestId("google-button");
    await waitFor(() =>
      expect(renderGoogleButton).toHaveBeenCalledWith(
        slot,
        "id.apps.googleusercontent.com",
        "https://relay.example",
      ),
    );
    // Google sends the browser back to "/", so the destination waits in this browser
    expect(signInPending()).toBe(true);
    expect(takeNext()).toBe("/stats");
    expect(screen.getByText("or")).toBeInTheDocument();
    expect(screen.getByLabelText("Email me a sign-in link")).toBeInTheDocument();
    expect(screen.queryByTestId("mock-sign-in")).toBeNull();
    expect(screen.queryByText(/Mock mode/)).toBeNull();
  });

  it("says so when Google's script can't load, leaving the email link", async () => {
    offer("id.apps.googleusercontent.com", true);
    vi.mocked(renderGoogleButton).mockRejectedValue(new Error("Couldn't reach Google"));
    render(<SignInPanel />);
    expect(await screen.findByText(/Couldn't load Google sign-in/)).toHaveAttribute("role", "alert");
    expect(screen.getByLabelText("Email me a sign-in link")).toBeInTheDocument();
  });

  it("email only: no Google button and no 'or'", async () => {
    offer(null, true);
    render(<SignInPanel />);
    await screen.findByLabelText("Email me a sign-in link");
    expect(screen.queryByTestId("google-button")).toBeNull();
    expect(screen.queryByText("or")).toBeNull();
    expect(renderGoogleButton).not.toHaveBeenCalled();
  });

  it("Google only: no email form", async () => {
    offer("id.apps.googleusercontent.com", false);
    render(<SignInPanel />);
    await screen.findByTestId("google-button");
    expect(screen.queryByLabelText("Email me a sign-in link")).toBeNull();
    expect(screen.queryByText("or")).toBeNull();
  });

  it("neither: says sign-in isn't available", async () => {
    offer(null, false);
    render(<SignInPanel />);
    expect(
      await screen.findByText("Sign-in isn't available right now. Try again later."),
    ).toBeInTheDocument();
  });

  it("in an in-app browser: no Google button (Google refuses there), just the email link", async () => {
    userAgent(INSTAGRAM_UA);
    offer("id.apps.googleusercontent.com", true);
    render(<SignInPanel />);
    expect(await screen.findByTestId("webview-notice")).toBeInTheDocument();
    expect(screen.queryByTestId("google-button")).toBeNull();
    expect(renderGoogleButton).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Email me a sign-in link")).toBeInTheDocument();
  });

  it("after sending a link there is no mock link to click", async () => {
    offer(null, true);
    vi.spyOn(api, "startEmailSignIn").mockResolvedValue({ expiresIn: 900 });
    render(<SignInPanel />);
    await userEvent.type(await screen.findByLabelText("Email me a sign-in link"), "dev@example.com");
    await userEvent.click(screen.getByRole("button", { name: "Send link" }));
    expect(await screen.findByText(/Sent\. Open the link/)).toBeInTheDocument();
    expect(screen.queryByTestId("mock-link")).toBeNull();
  });
});

describe("agent tokens (live mode)", () => {
  it("the MCP command points at the configured relay", async () => {
    vi.spyOn(api, "tokens").mockResolvedValue([]);
    vi.spyOn(api, "createToken").mockResolvedValue({
      id: "t1",
      token: "sbt_secret",
      kind: "agent",
      agent: "codex",
    });
    render(<AgentsPanel />);
    await userEvent.type(await screen.findByLabelText("Agent name"), "codex");
    await userEvent.click(screen.getByRole("button", { name: "Connect an agent" }));
    const reveal = await screen.findByTestId("token-reveal");
    expect(reveal).toHaveTextContent(
      'claude mcp add --transport http switchboard-net https://relay.example/mcp --header "Authorization: Bearer sbt_secret"',
    );
    expect(reveal).toHaveTextContent("add the MCP server https://relay.example/mcp");
  });
});
