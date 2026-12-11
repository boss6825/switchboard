import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AgentsPanel, AgentsTable, formatSeen } from "@/components/dashboard/AgentsPanel";
import { ProfileHeader } from "@/components/dashboard/ProfileHeader";
import { UsagePanel, formatReset } from "@/components/dashboard/UsagePanel";
import { api } from "@/lib/api";
import { mockAgents, mockUsage } from "@/lib/api/mock";

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const never = () => new Promise<never>(() => {});

beforeEach(() => {
  router.replace.mockReset();
  router.refresh.mockReset();
});

describe("agents panel", () => {
  it("loading: shows a skeleton", () => {
    vi.spyOn(api, "agents").mockImplementation(never);
    render(<AgentsPanel />);
    expect(screen.getByRole("status", { name: "Loading agents" })).toBeInTheDocument();
  });

  it("data: lists every agent with its status", async () => {
    vi.spyOn(api, "agents").mockResolvedValue(mockAgents());
    render(<AgentsPanel />);
    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(screen.getAllByRole("row")).toHaveLength(7); // header + 6 agents
    expect(screen.getByText("Claude Code")).toBeInTheDocument();
    expect(screen.getByText("At its limit")).toBeInTheDocument();
    expect(screen.getByText("Not installed")).toBeInTheDocument();
  });

  it("empty: explains how agents appear", async () => {
    vi.spyOn(api, "agents").mockResolvedValue([]);
    render(<AgentsPanel />);
    expect(await screen.findByText(/No agents yet/)).toBeInTheDocument();
  });

  it("error: shows a message and retries", async () => {
    const agents = vi
      .spyOn(api, "agents")
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce(mockAgents());
    render(<AgentsPanel />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/Couldn't load/);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(agents).toHaveBeenCalledTimes(2);
  });
});

describe("usage panel", () => {
  it("loading, data, empty and error", async () => {
    vi.spyOn(api, "usage").mockImplementation(never);
    const loading = render(<UsagePanel />);
    expect(screen.getByRole("status", { name: "Loading usage" })).toBeInTheDocument();
    loading.unmount();

    vi.spyOn(api, "usage").mockResolvedValue(mockUsage());
    const data = render(<UsagePanel />);
    expect(await screen.findAllByRole("meter")).toHaveLength(3); // one item has no known limit
    expect(screen.getByText(/At its limit/)).toBeInTheDocument();
    data.unmount();

    vi.spyOn(api, "usage").mockResolvedValue([]);
    const empty = render(<UsagePanel />);
    expect(await screen.findByText(/No usage reported yet/)).toBeInTheDocument();
    empty.unmount();

    vi.spyOn(api, "usage").mockRejectedValue(new Error("down"));
    render(<UsagePanel />);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });
});

describe("rendering data from the API", () => {
  const evil = '<script>window.__pwned = 1</script>"><img src=x onerror="window.__pwned=2">';

  it("shows HTML-looking strings as plain text, never as markup", () => {
    const { container } = render(
      <>
        <ProfileHeader user={{ id: "1", name: evil, email: "a@example.com", avatarUrl: null }} />
        <AgentsTable
          agents={[{ id: "claude", name: evil, status: "connected", version: evil, lastSeenAt: null }]}
        />
      </>,
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(evil);
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img[onerror]")).toBeNull();
    expect((window as { __pwned?: number }).__pwned).toBeUndefined();
  });
});

describe("profile and sign out", () => {
  it("shows initials without an avatar, and signs out to the home page", async () => {
    const signOut = vi.spyOn(api, "signOut").mockResolvedValue();
    render(
      <ProfileHeader user={{ id: "1", name: "Ada Lovelace", email: "ada@example.com", avatarUrl: null }} />,
    );
    expect(screen.getByText("AL")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
    expect(signOut).toHaveBeenCalled();
  });

  it("says so when signing out fails", async () => {
    vi.spyOn(api, "signOut").mockRejectedValue(new Error("down"));
    render(
      <ProfileHeader
        user={{
          id: "1",
          name: "Ada",
          email: "ada@example.com",
          avatarUrl: "https://lh3.googleusercontent.com/a",
        }}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Couldn't sign out/);
  });
});

describe("time labels", () => {
  const now = Date.parse("2026-12-11T12:00:00Z");
  it.each([
    [null, "Never"],
    ["2026-12-11T11:59:50Z", "Just now"],
    ["2026-12-11T11:30:00Z", "30 min ago"],
    ["2026-12-11T06:00:00Z", "6 h ago"],
  ])("last seen %s", (iso, label) => expect(formatSeen(iso, now)).toBe(label));
  it("last seen long ago shows a date", () => expect(formatSeen("2026-11-01T00:00:00Z", now)).toMatch(/Nov/));
  it.each([
    [null, "No reset time"],
    ["2026-12-11T11:00:00Z", "Resets now"],
    ["2026-12-11T12:20:00Z", "Resets in 20 min"],
    ["2026-12-11T17:00:00Z", "Resets in 5 h"],
  ])("resets %s", (iso, label) => expect(formatReset(iso, now)).toBe(label));
  it("a far reset shows a date", () => expect(formatReset("2027-01-31T00:00:00Z", now)).toMatch(/Jan/));
});
