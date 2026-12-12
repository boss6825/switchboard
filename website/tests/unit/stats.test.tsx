import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StatsBoard } from "@/components/stats/StatsBoard";
import { COUNTER_URL } from "@/content/site";
import {
  STATS_REVALIDATE_SECONDS,
  fetchStats,
  last30Days,
  osName,
  osSplit,
  topSources,
  type Stats,
} from "@/lib/stats/counter";

import { stubMatchMedia } from "./setup";

const at = "2026-12-12T09:30:00.000Z";
const stats = (over: Partial<Stats> = {}): Stats => ({
  machines: 1234,
  installs: 1500,
  wrapped: { machines: 321, runs: 4567 },
  newMachinesByDay: { "2026-12-12": 7, "2026-12-11": 3, "2026-11-13": 2, "2026-11-12": 99 },
  os: { darwin: 70, linux: 25, win32: 5 },
  sources: {
    clicks: [
      { name: "x.com/abc", n: 40 },
      { name: "direct", n: 500 },
    ],
    pageVisits: [{ name: "/", n: 900 }],
    referrers: [
      { name: "news.ycombinator.com", n: 60 },
      { name: "github.com", n: 10 },
    ],
  },
  npmDownloadsLastYear: 98765,
  persistent: true,
  at,
  ...over,
});

describe("last30Days", () => {
  const now = Date.parse(at);

  it("the last 30 UTC days, oldest first, ending today", () => {
    const days = last30Days({}, now);
    expect(days).toHaveLength(30);
    expect(days[0]!.day).toBe("2026-11-13");
    expect(days[29]!.day).toBe("2026-12-12");
    expect(days.every((d) => d.n === 0)).toBe(true);
  });

  it("puts each day's count in place, and leaves out older days", () => {
    const days = last30Days(stats().newMachinesByDay, now);
    expect(days[29]).toEqual({ day: "2026-12-12", n: 7 });
    expect(days[28]).toEqual({ day: "2026-12-11", n: 3 });
    expect(days[0]).toEqual({ day: "2026-11-13", n: 2 });
    expect(days.reduce((sum, d) => sum + d.n, 0)).toBe(12); // 2026-11-12 is 31 days back
  });

  it("uses UTC days, not the local clock", () => {
    const lateNight = Date.parse("2026-12-12T23:59:59Z");
    expect(last30Days({}, lateNight)[29]!.day).toBe("2026-12-12");
    expect(last30Days({}, lateNight + 1000)[29]!.day).toBe("2026-12-13");
  });
});

describe("osSplit", () => {
  it("the leading OS as a rounded share, and the runner-up", () => {
    expect(osSplit({ linux: 25, darwin: 70, win32: 5 })).toEqual({ share: 70, top: "macOS", next: "Linux" });
    expect(osSplit({ linux: 2, darwin: 1 })).toEqual({ share: 67, top: "Linux", next: "macOS" });
  });

  it("one OS: no runner-up", () => {
    expect(osSplit({ win32: 3 })).toEqual({ share: 100, top: "Windows", next: null });
  });

  it("nothing counted: null", () => {
    expect(osSplit({})).toBeNull();
    expect(osSplit({ darwin: 0, linux: 0 })).toBeNull();
  });

  it("an OS it doesn't know keeps its key as its name", () => {
    expect(osName("freebsd")).toBe("freebsd");
    expect(osSplit({ freebsd: 1 })?.top).toBe("freebsd");
  });
});

describe("topSources", () => {
  it("merges shared links and referring sites, biggest first, without 'direct'", () => {
    expect(topSources(stats().sources)).toEqual([
      { name: "news.ycombinator.com", n: 60, how: "site" },
      { name: "x.com/abc", n: 40, how: "shared link" },
      { name: "github.com", n: 10, how: "site" },
    ]);
  });

  it("page visits are not sources", () => {
    expect(topSources(stats().sources).map((s) => s.name)).not.toContain("/");
  });

  it("keeps at most `limit` rows", () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ name: `site${i}`, n: i }));
    expect(topSources({ clicks: [], pageVisits: [], referrers: many })).toHaveLength(8);
    expect(topSources({ clicks: [], pageVisits: [], referrers: many }, 3).map((s) => s.n)).toEqual([
      11, 10, 9,
    ]);
  });
});

describe("fetchStats", () => {
  const answer = (status: number, body: unknown) =>
    vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(body), { status }));

  it("reads the counter's API, cached for a minute", async () => {
    const fetch = answer(200, stats());
    await expect(fetchStats(fetch)).resolves.toEqual(stats());
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(`${COUNTER_URL}/api/stats`);
    expect(init).toMatchObject({ next: { revalidate: STATS_REVALIDATE_SECONDS } });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("null when the counter is down, answers an error, or sends the wrong shape", async () => {
    await expect(fetchStats(answer(503, { error: "down" }))).resolves.toBeNull();
    await expect(fetchStats(answer(200, { machines: "many" }))).resolves.toBeNull();
    await expect(
      fetchStats(vi.fn<typeof fetch>().mockRejectedValue(new TypeError("offline"))),
    ).resolves.toBeNull();
    await expect(
      fetchStats(vi.fn<typeof fetch>().mockResolvedValue(new Response("<html>", { status: 200 }))),
    ).resolves.toBeNull();
  });

  it("uses the global fetch by default", async () => {
    const fetch = answer(200, stats());
    vi.stubGlobal("fetch", fetch);
    await expect(fetchStats()).resolves.toMatchObject({ machines: 1234 });
    vi.unstubAllGlobals();
  });
});

describe("StatsBoard", () => {
  beforeEach(() => {
    stubMatchMedia(() => false);
  });
  it("without numbers: says the count isn't available, and still explains how it is counted", () => {
    render(<StatsBoard stats={null} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Installed on this many computers");
    expect(screen.getByRole("status")).toHaveTextContent("The count isn't available right now.");
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByText("sw telemetry off")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "privacy page" })).toHaveAttribute("href", "/privacy");
    expect(screen.getByRole("link", { name: "GitHub" })).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("the counter, the other counts, 30 days of new machines and where people come from", () => {
    const { container } = render(<StatsBoard stats={stats()} />);
    expect(screen.getByRole("img", { name: "1,234 machines" })).toHaveTextContent("1234");
    expect(screen.getByText(/machines have installed Switchboard/)).toBeInTheDocument();
    const counts = within(screen.getByRole("region", { name: "Other counts" }));
    expect(counts.getByText("321")).toBeInTheDocument();
    expect(counts.getByText("4,567")).toBeInTheDocument();
    expect(counts.getByText("98,765")).toBeInTheDocument();
    expect(counts.getByText("70%")).toBeInTheDocument();
    expect(counts.getByText("on macOS, then Linux")).toBeInTheDocument();

    expect(
      screen.getByRole("img", { name: "12 new machines in the last 30 days, 7 today" }),
    ).toBeInTheDocument();
    const lamps = container.querySelectorAll("[data-lit]");
    expect(lamps).toHaveLength(30);
    expect(lamps[29]).toHaveAttribute("data-today", "true");
    expect(lamps[29]).toHaveAttribute("title", "2026-12-12: 7 new");
    expect([...lamps].filter((l) => l.getAttribute("data-lit") === "true")).toHaveLength(3);

    const sources = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(sources).toEqual([
      "news.ycombinator.com (site)60",
      "x.com/abc (shared link)40",
      "github.com (site)10",
    ]);
    expect(screen.getByText("Updated 2026-12-12 09:30 UTC. Refreshes every minute.")).toBeInTheDocument();
  });

  it("pads a small count to four wheels, and says 'machine' for one", () => {
    render(<StatsBoard stats={stats({ machines: 1 })} />);
    expect(screen.getByRole("img", { name: "1 machine" })).toHaveTextContent("0001");
    expect(screen.getByText(/machine has installed Switchboard/)).toBeInTheDocument();
  });

  it("missing pieces: n/a, no OS split, no sources, and a counter without a database", () => {
    render(
      <StatsBoard
        stats={stats({
          npmDownloadsLastYear: null,
          os: {},
          sources: { clicks: [{ name: "direct", n: 3 }], pageVisits: [], referrers: [] },
          persistent: false,
        })}
      />,
    );
    expect(screen.getByText("n/a")).toBeInTheDocument();
    expect(screen.getByText("by operating system")).toBeInTheDocument();
    expect(screen.getByText("No visits counted yet.")).toBeInTheDocument();
    expect(screen.getByText(/running without a database/)).toBeInTheDocument();
  });
});
