// GET /api/stats: the public numbers behind the counter page. Cached at the
// edge for a minute, so a busy page costs one Redis call a minute.

import { pipeline, hash, persistent } from "../lib/store.mjs";

const NPM_PACKAGE = "switchboard-pro";

async function npmDownloads() {
  try {
    const r = await fetch(`https://api.npmjs.org/downloads/point/last-year/${NPM_PACKAGE}`, { signal: AbortSignal.timeout(3000) });
    if (!r.ok) return null;
    return (await r.json()).downloads ?? null;
  } catch {
    return null;
  }
}

export async function handle(request) {
  if (request.method !== "GET") return Response.json({ error: "GET only" }, { status: 405 });
  const [machines, installs, wrappedUsers, wrappedRuns, daily, os, clicks, visits, referrers] = await pipeline([
    ["SCARD", "sb:machines"],
    ["SCARD", "sb:installs"],
    ["SCARD", "sb:wrapped:users"],
    ["GET", "sb:wrapped:runs"],
    ["HGETALL", "sb:machines:daily"],
    ["HGETALL", "sb:os"],
    ["HGETALL", "sb:clicks:src"],
    ["HGETALL", "sb:visits:src"],
    ["HGETALL", "sb:referrers"],
  ]);
  const ranked = (flat) => Object.entries(hash(flat)).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, n]) => ({ name, n }));
  const days = hash(daily);
  const since = new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
  const last30 = Object.fromEntries(Object.entries(days).filter(([d]) => d >= since).sort());
  return Response.json(
    {
      machines: Number(machines) || 0,
      installs: Number(installs) || 0,
      wrapped: { machines: Number(wrappedUsers) || 0, runs: Number(wrappedRuns) || 0 },
      newMachinesByDay: last30,
      os: hash(os),
      sources: { clicks: ranked(clicks), pageVisits: ranked(visits), referrers: ranked(referrers) },
      npmDownloadsLastYear: await npmDownloads(),
      persistent: persistent(),
      at: new Date().toISOString(),
    },
    { headers: { "cache-control": "public, s-maxage=60, stale-while-revalidate=300" } },
  );
}

export default { fetch: handle };
