// Where people come from. Links shared in posts and READMEs point at
// /go/<source> (for example /go/x or /go/linkedin-wrapped); this counts the
// source and the referring site, then sends the visitor on to the repository.
// The counter page also reports its own visit with ?to=none.
// A plain `npx switchboard-pro install` cannot be traced; these links can.

import { pipeline, limited } from "../lib/store.mjs";

const DEST = {
  github: "https://github.com/boss6825/switchboard#install",
  npm: "https://www.npmjs.com/package/switchboard-pro",
  page: "/",
};
const clean = (s, fallback) => {
  const v = String(s || "").toLowerCase().trim().slice(0, 40);
  return /^[a-z0-9][a-z0-9_.-]*$/.test(v) ? v : fallback;
};
const hostOf = (u) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
};

export async function handle(request) {
  if (request.method !== "GET") return Response.json({ error: "GET only" }, { status: 405 });
  const url = new URL(request.url);
  const to = url.searchParams.get("to") || "github";
  const src = clean(url.searchParams.get("src") || url.searchParams.get("utm_source"), "direct");
  const self = url.hostname.replace(/^www\./, "");
  let ref = hostOf(url.searchParams.get("ref") || request.headers.get("referer") || "");
  if (ref === self) ref = null;
  if (!(await limited(request, 60))) {
    const day = new Date().toISOString().slice(0, 10);
    const cmds = [["HINCRBY", to === "none" ? "sb:visits:src" : "sb:clicks:src", src, "1"], ["HINCRBY", "sb:visits:daily", day, "1"]];
    if (ref) cmds.push(["HINCRBY", "sb:referrers", clean(ref, "other"), "1"]);
    await pipeline(cmds);
  }
  if (to === "none") return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  return new Response(null, { status: 302, headers: { location: DEST[to] || DEST.github, "cache-control": "no-store" } });
}

export default { fetch: handle };
