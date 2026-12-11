import { COUNTER_URL } from "@/content/site";
import { z } from "@/lib/zod";

// The counter's public numbers (GET /api/stats on the counter project). Read on this site's server
// and cached for a minute, so visitors never call the counter and it sees one request a minute.

const ranked = z.array(z.object({ name: z.string(), n: z.number() }));

export const statsSchema = z.object({
  machines: z.number().int().nonnegative(),
  installs: z.number().int().nonnegative(),
  wrapped: z.object({ machines: z.number().int().nonnegative(), runs: z.number().int().nonnegative() }),
  newMachinesByDay: z.record(z.string(), z.number()),
  os: z.record(z.string(), z.number()),
  sources: z.object({ clicks: ranked, pageVisits: ranked, referrers: ranked }),
  npmDownloadsLastYear: z.number().nullable(),
  persistent: z.boolean(),
  at: z.string(),
});
export type Stats = z.infer<typeof statsSchema>;

export const STATS_REVALIDATE_SECONDS = 60;

export async function fetchStats(fetchImpl: typeof fetch = fetch): Promise<Stats | null> {
  try {
    const response = await fetchImpl(`${COUNTER_URL}/api/stats`, {
      next: { revalidate: STATS_REVALIDATE_SECONDS },
      signal: AbortSignal.timeout(5000),
    } as RequestInit);
    if (!response.ok) return null;
    const parsed = statsSchema.safeParse(await response.json());
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

const OS_NAMES: Record<string, string> = { darwin: "macOS", linux: "Linux", win32: "Windows" };
export const osName = (key: string) => OS_NAMES[key] ?? key;

/** The last 30 UTC days, oldest first, with the count for each. */
export function last30Days(byDay: Record<string, number>, now = Date.now()) {
  const days: { day: string; n: number }[] = [];
  for (let i = 29; i >= 0; i--) {
    const day = new Date(now - i * 86400000).toISOString().slice(0, 10);
    days.push({ day, n: byDay[day] ?? 0 });
  }
  return days;
}

/** The leading OS as a share, and the runner-up's name. */
export function osSplit(os: Record<string, number>) {
  const sorted = Object.entries(os).sort((a, b) => b[1] - a[1]);
  const total = sorted.reduce((sum, [, n]) => sum + n, 0);
  if (!total || !sorted[0]) return null;
  return {
    share: Math.round((100 * sorted[0][1]) / total),
    top: osName(sorted[0][0]),
    next: sorted[1] ? osName(sorted[1][0]) : null,
  };
}

/** Shared links and referring sites, merged and ranked; "direct" left out. */
export function topSources(sources: Stats["sources"], limit = 8) {
  const rows = [
    ...sources.clicks.map((s) => ({ ...s, how: "shared link" as const })),
    ...sources.referrers.map((s) => ({ ...s, how: "site" as const })),
  ];
  return rows
    .filter((s) => s.name !== "direct")
    .sort((a, b) => b.n - a.n)
    .slice(0, limit);
}
