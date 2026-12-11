// The install counter (counter/, deployed on Vercel), run against its in-memory store.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;
// No network in tests: the npm downloads lookup gets a canned answer.
globalThis.fetch = async (url) => {
  assert.match(String(url), /api\.npmjs\.org/);
  return Response.json({ downloads: 1234 });
};
const ping = (await import("../counter/api/ping.js")).default;
const stats = (await import("../counter/api/stats.js")).default;

const post = (body, ip = "203.0.113.7") =>
  ping.fetch(new Request("http://x/api/ping", { method: "POST", headers: { "x-forwarded-for": ip }, body: typeof body === "string" ? body : JSON.stringify(body) }));

test("counter: unique machines, wrapped runs, and bad input rejected", async () => {
  const a = crypto.randomUUID();
  const b = crypto.randomUUID();
  assert.deepEqual(await (await post({ id: a, event: "install", version: "0.3.0", os: "darwin" })).json(), { ok: true, new: true });
  assert.deepEqual(await (await post({ id: a, event: "install", version: "0.3.0", os: "darwin" })).json(), { ok: true, new: false });
  await post({ id: b, event: "install", version: "0.3.0", os: "linux" });
  await post({ id: a, event: "wrapped", version: "0.3.0", os: "darwin" });
  await post({ id: a, event: "wrapped", version: "0.3.0", os: "darwin" });

  for (const bad of [{ id: "x", event: "install", version: "0.3.0" }, { id: a, event: "other", version: "0.3.0" }, { id: a, event: "install", version: "latest" }, "not json"])
    assert.equal((await post(bad)).status, 400, JSON.stringify(bad));
  assert.equal((await ping.fetch(new Request("http://x/api/ping"))).status, 405);

  const s = await (await stats.fetch(new Request("http://x/api/stats"))).json();
  assert.equal(s.machines, 2);
  assert.equal(s.installs, 2);
  assert.deepEqual(s.wrapped, { machines: 1, runs: 2 });
  assert.deepEqual(s.os, { darwin: 1, linux: 1 });
  assert.equal(Object.values(s.newMachinesByDay).reduce((x, y) => x + y, 0), 2);
  assert.equal(s.npmDownloadsLastYear, 1234);
  assert.equal(s.persistent, false);
});

test("counter: one IP is limited to 30 pings an hour", async () => {
  const id = crypto.randomUUID();
  const codes = [];
  for (let i = 0; i < 32; i++) codes.push((await post({ id, event: "wrapped", version: "0.3.0", os: "linux" }, "198.51.100.9")).status);
  assert.equal(codes.filter((c) => c === 200).length, 30);
  assert.deepEqual(codes.slice(30), [429, 429]);
});

test("counter: /go/<source> counts where people come from and redirects", async () => {
  const go = (await import("../counter/api/go.js")).default;
  const r = await go.fetch(new Request("http://c.test/api/go?src=LinkedIn-Wrapped", { headers: { referer: "https://www.x.com/post/1", "x-forwarded-for": "192.0.2.4" } }));
  assert.equal(r.status, 302);
  assert.match(r.headers.get("location"), /github\.com\/boss6825\/switchboard/);
  assert.equal((await go.fetch(new Request("http://c.test/api/go?to=none&src=<script>&ref=https%3A%2F%2Freddit.com%2Fr%2Fx"))).status, 204);
  const s = await (await stats.fetch(new Request("http://x/api/stats"))).json();
  assert.deepEqual(s.sources.clicks, [{ name: "linkedin-wrapped", n: 1 }]);
  assert.deepEqual(s.sources.pageVisits, [{ name: "direct", n: 1 }], "junk sources count as direct");
  assert.deepEqual(s.sources.referrers.map((x) => x.name).sort(), ["reddit.com", "x.com"]);
});
