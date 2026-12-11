// Redis over Upstash's REST API (what the Vercel Marketplace Redis integration
// provides), with no client library: one POST to /pipeline per batch.
// Without credentials (local runs, tests) it falls back to an in-memory store
// that understands the handful of commands the counter uses.

const URL_ = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

export const persistent = () => !!(URL_() && TOKEN());

export async function pipeline(commands) {
  if (!persistent()) return memory(commands);
  const r = await fetch(`${URL_().replace(/\/$/, "")}/pipeline`, {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN()}`, "content-type": "application/json" },
    body: JSON.stringify(commands),
  });
  if (!r.ok) throw new Error(`redis ${r.status}`);
  const out = await r.json();
  for (const x of out) if (x.error) throw new Error(`redis: ${x.error}`);
  return out.map((x) => x.result);
}

// ------------------------------------------------------------ in memory

const mem = (globalThis.__sbCounterMem ||= new Map());

function memory(commands) {
  return commands.map(([cmd, key, ...args]) => {
    const c = cmd.toUpperCase();
    if (c === "SADD") {
      const s = mem.get(key) || new Set();
      mem.set(key, s);
      let added = 0;
      for (const v of args) if (!s.has(v)) s.add(v), added++;
      return added;
    }
    if (c === "SCARD") return mem.get(key)?.size || 0;
    if (c === "INCR" || c === "INCRBY") {
      const v = (Number(mem.get(key)) || 0) + (c === "INCR" ? 1 : Number(args[0]));
      mem.set(key, v);
      return v;
    }
    if (c === "GET") return mem.get(key) == null ? null : String(mem.get(key));
    if (c === "EXPIRE") return 1;
    if (c === "HINCRBY") {
      const h = mem.get(key) || new Map();
      mem.set(key, h);
      const v = (h.get(args[0]) || 0) + Number(args[1]);
      h.set(args[0], v);
      return v;
    }
    if (c === "HGETALL") {
      const h = mem.get(key);
      return h ? [...h.entries()].flatMap(([k, v]) => [k, String(v)]) : [];
    }
    throw new Error(`memory store: ${c} not supported`);
  });
}

// ["a", "1", "b", "2"] -> { a: 1, b: 2 }
export const hash = (flat) => {
  const o = {};
  for (let i = 0; i + 1 < (flat || []).length; i += 2) o[flat[i]] = Number(flat[i + 1]);
  return o;
};

// At most `perHour` requests an hour per caller. The IP is only used inside a
// salted hash, in a key that expires with the hour.
import crypto from "node:crypto";
export async function limited(request, perHour) {
  const ip = (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "local";
  const salt = process.env.COUNTER_SALT || "switchboard";
  const hour = new Date().toISOString().slice(0, 13);
  const key = `sb:rl:${crypto.createHash("sha256").update(`${salt}:${ip}`).digest("hex").slice(0, 16)}:${hour}`;
  const [hits] = await pipeline([["INCR", key], ["EXPIRE", key, "3600"]]);
  return hits > perHour;
}
