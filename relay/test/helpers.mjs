// Start a relay on a random port and talk to it. The database is an in-memory
// Postgres (PGlite) unless RELAY_TEST_DATABASE_URL points at a real server, in
// which case each relay gets a fresh database there, dropped when it closes.
import crypto from "node:crypto";
import { startRelay } from "../src/server.mjs";

const SERVER = process.env.RELAY_TEST_DATABASE_URL || "";

async function freshDatabase() {
  if (!SERVER) return { url: ":memory:", drop: async () => {} };
  const { default: pg } = await import("pg");
  const name = `relay_t_${crypto.randomBytes(6).toString("hex")}`;
  const admin = new pg.Client({ connectionString: SERVER });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();
  const u = new URL(SERVER);
  u.pathname = `/${name}`;
  return {
    url: u.toString(),
    drop: async () => {
      const c = new pg.Client({ connectionString: SERVER });
      await c.connect();
      await c.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await c.end();
    },
  };
}

export async function relay(overrides = {}) {
  const fresh = await freshDatabase();
  const r = await startRelay({ port: 0, host: "127.0.0.1", db: fresh.url, quiet: true, ...overrides });
  const close = r.close;
  r.close = async () => {
    await close();
    await fresh.drop();
  };
  const call = async (method, path, { token, body, headers = {}, raw = false } = {}) => {
    const h = { ...headers };
    if (token) h.authorization = `Bearer ${token}`;
    if (body !== undefined && !raw) h["content-type"] = "application/json";
    const res = await fetch(r.url + path, { method, headers: h, body: body === undefined ? undefined : raw ? body : JSON.stringify(body), redirect: "manual" });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {}
    return { status: res.status, json, text, headers: res.headers };
  };
  const signup = async (handle) => {
    const res = await call("POST", "/v1/signup", { body: { handle } });
    if (res.status !== 201) throw new Error(`signup ${handle}: ${res.status} ${res.text}`);
    return res.json.token;
  };
  // Two people with an active link between them.
  const linked = async (a = "alice", b = "bob") => {
    const ta = await signup(a);
    const tb = await signup(b);
    const inv = await call("POST", "/v1/invites", { token: ta, body: {} });
    const acc = await call("POST", "/v1/invites/accept", { token: tb, body: { code: inv.json.code } });
    if (acc.status !== 200) throw new Error(`accept: ${acc.status} ${acc.text}`);
    return { ta, tb };
  };
  return { ...r, call, signup, linked };
}
