// POST /api/ping  { id, event, version, os }
// One per Switchboard install and per Wrapped run. The id is a random UUID made
// on the user's machine; nothing else about them is sent or stored. The caller's
// IP is used only as a salted hash in a one-hour rate-limit key that expires.

import { pipeline, limited } from "../lib/store.mjs";

const EVENTS = new Set(["install", "wrapped"]);
const OSES = new Set(["darwin", "linux", "win32", "freebsd", "openbsd", "android", "other"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const VERSION = /^\d{1,3}\.\d{1,3}\.\d{1,3}(?:-[\w.]{1,20})?$/;
const PER_HOUR = 30;

const json = (body, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

export async function handle(request) {
  if (request.method !== "POST") return json({ error: "POST only" }, 405);
  let b;
  try {
    b = await request.json();
  } catch {
    return json({ error: "body must be JSON" }, 400);
  }
  const id = String(b?.id || "").toLowerCase();
  const event = String(b?.event || "");
  const version = String(b?.version || "");
  const os = OSES.has(b?.os) ? b.os : "other";
  if (!UUID.test(id) || !EVENTS.has(event) || !VERSION.test(version)) return json({ error: "expected { id: uuid v4, event: install|wrapped, version: x.y.z, os }" }, 400);

  if (await limited(request, PER_HOUR)) return json({ ok: false, error: "rate limited" }, 429);

  const day = new Date().toISOString().slice(0, 10);
  const set = event === "install" ? "sb:installs" : "sb:wrapped:users";
  const [newMachine, newForEvent] = await pipeline([["SADD", "sb:machines", id], ["SADD", set, id]]);
  const after = [];
  if (newMachine) after.push(["HINCRBY", "sb:machines:daily", day, "1"], ["HINCRBY", "sb:os", os, "1"]);
  if (event === "wrapped") after.push(["INCR", "sb:wrapped:runs"]);
  if (newForEvent) after.push(["HINCRBY", `sb:${event}:versions`, version, "1"]);
  if (after.length) await pipeline(after);
  return json({ ok: true, new: !!newMachine });
}

export default { fetch: handle };
