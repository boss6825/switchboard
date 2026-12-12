// Wrapped's cost and tokens cards: reading token counts from each agent's
// files, pricing them, and the two cards. Offline: synthetic transcripts and a
// small price table, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { usageScan, priceFor, costOf, pbFields } from "../skills/switchboard/scripts/lib/wrapped-usage.mjs";
import { buildCards, compact, money, burnTier } from "../skills/switchboard/scripts/lib/wrapped-cards.mjs";

const PRICES = {
  models: {
    "claude-opus-5-5": { in: 4e-6, out: 2e-5, cr: 2e-7, cw: 5e-6, cw1h: 8e-6, fast: 2 },
    "gpt-6-astra": { in: 1e-5, out: 5e-5, cr: 1e-6, cw: null },
  },
};
const WIN = { since: Date.parse("2026-01-01T00:00:00Z"), until: Date.parse("2027-01-01T00:00:00Z") };
const jsonl = (rows) => rows.map((r) => JSON.stringify(r)).join("\n") + "\n";
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "sw-usage-"));

function withEnv(vars, fn) {
  const old = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  Object.assign(process.env, vars);
  return fn().finally(() => {
    for (const [k, v] of Object.entries(old)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  });
}

test("price lookup strips dates, effort and context suffixes, and finds point releases", () => {
  assert.equal(priceFor(PRICES, "claude-opus-5-5-20261101")[0], "claude-opus-5-5");
  assert.equal(priceFor(PRICES, "claude-opus-5-5[1m]")[0], "claude-opus-5-5");
  assert.equal(priceFor({ models: PRICES.models }, "gpt-6.3-astra-xhigh")[0], "gpt-6-astra");
  assert.match(priceFor({ models: {} }, "claude-sonnet-9")[0], /family estimate/);
});

test("cost splits by kind, prices 1-hour cache writes higher, and fast mode doubles", () => {
  const p = PRICES.models["claude-opus-5-5"];
  const u = { input: 1000, cacheRead: 1_000_000, cacheWrite: 10_000, cacheWrite1h: 4000, output: 2000, speed: "standard" };
  const c = costOf(p, u);
  assert.equal(c.input.toFixed(4), "0.0040");
  assert.equal(c.cacheRead.toFixed(4), "0.2000");
  assert.equal(c.cacheWrite.toFixed(4), (6000 * 5e-6 + 4000 * 8e-6).toFixed(4));
  assert.equal(c.output.toFixed(4), "0.0400");
  assert.equal(c.savings.toFixed(4), (1_000_000 * (4e-6 - 2e-7)).toFixed(4));
  const f = costOf(p, { ...u, speed: "fast" });
  assert.equal(f.total.toFixed(6), (c.total * 2).toFixed(6));
  assert.equal(f.premium.toFixed(6), c.total.toFixed(6));
});

test("Claude Code: streamed and resumed copies of a reply count once", async () => {
  const dir = tmp();
  const reply = (id, out, ts) => ({
    type: "assistant", requestId: `req_${id}`, timestamp: ts, sessionId: "s1",
    message: { id: `msg_${id}`, model: "claude-opus-5-5", usage: { input_tokens: 10, cache_read_input_tokens: 1000, cache_creation_input_tokens: 100, output_tokens: out, cache_creation: { ephemeral_1h_input_tokens: 100 } } },
  });
  const proj = path.join(dir, "projects", "-tmp-p");
  fs.mkdirSync(path.join(proj, "s1", "subagents"), { recursive: true });
  // One reply streamed as two lines (the first with a partial output count), and a second reply.
  fs.writeFileSync(path.join(proj, "s1.jsonl"), jsonl([reply("a", 5, "2026-03-01T10:00:00Z"), reply("a", 50, "2026-03-01T10:00:01Z"), reply("b", 20, "2026-03-01T10:01:00Z"), { type: "assistant", message: { model: "<synthetic>", usage: { output_tokens: 9 } } }]));
  // A resumed chat copies reply "a" into a new file; a sub-agent made its own call.
  fs.writeFileSync(path.join(proj, "s2.jsonl"), jsonl([reply("a", 50, "2026-03-01T10:00:01Z")]));
  fs.writeFileSync(path.join(proj, "s1", "subagents", "agent-x.jsonl"), jsonl([reply("c", 30, "2026-03-02T09:00:00Z")]));
  // Last year's reply is outside the window.
  fs.writeFileSync(path.join(proj, "old.jsonl"), jsonl([reply("z", 999, "2025-12-31T10:00:00Z")]));
  const u = await withEnv({ CLAUDE_CONFIG_DIR: dir }, () => usageScan({ window: WIN, agents: [{ name: "claude", label: "Claude Code" }], prices: PRICES }));
  assert.equal(u.total.calls, 3);
  assert.equal(u.total.output, 50 + 20 + 30);
  assert.equal(u.total.cacheRead, 3000);
  assert.equal(u.total.tokens, 3 * (10 + 1000 + 100) + 100);
  assert.equal(u.agents[0].label, "Claude Code");
  assert.ok(u.total.cost > 0);
  assert.equal(u.priciestDay.day, "2026-03-01");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("Codex: per-response records, or running totals in older files; cached input is inside input", async () => {
  const dir = tmp();
  const day = path.join(dir, "sessions", "2026", "05", "01");
  fs.mkdirSync(day, { recursive: true });
  const usage = (input, cached, output) => ({ input_tokens: input, cached_input_tokens: cached, cache_write_input_tokens: 0, output_tokens: output, reasoning_output_tokens: 0, total_tokens: input + output });
  fs.writeFileSync(path.join(day, "rollout-new.jsonl"), jsonl([
    { timestamp: "2026-05-01T10:00:00Z", type: "session_meta", payload: { id: "t1" } },
    { timestamp: "2026-05-01T10:00:00Z", type: "turn_context", payload: { model: "gpt-6-astra" } },
    { timestamp: "2026-05-01T10:00:01Z", type: "token_usage_record", payload: { response_id: "r1", model: "gpt-6-astra", usage: usage(1000, 800, 10) } },
    { timestamp: "2026-05-01T10:00:02Z", type: "token_usage_record", payload: { response_id: "r2", model: "gpt-6-astra", usage: usage(1200, 1000, 20) } },
    // token_count lines in a file with records are not counted again
    { timestamp: "2026-05-01T10:00:02Z", type: "event_msg", payload: { type: "token_count", info: { total_token_usage: usage(2200, 1800, 30), last_token_usage: usage(1200, 1000, 20) } } },
  ]));
  fs.writeFileSync(path.join(day, "rollout-old.jsonl"), jsonl([
    { timestamp: "2026-05-01T11:00:00Z", type: "session_meta", payload: { id: "t2" } },
    { timestamp: "2026-05-01T11:00:00Z", type: "turn_context", payload: { model: "gpt-6-astra" } },
    { timestamp: "2026-05-01T11:00:01Z", type: "event_msg", payload: { type: "token_count", info: { total_token_usage: usage(500, 0, 5), last_token_usage: usage(500, 0, 5) } } },
    { timestamp: "2026-05-01T11:00:01Z", type: "event_msg", payload: { type: "token_count", info: { total_token_usage: usage(500, 0, 5), last_token_usage: usage(500, 0, 5) } } },
    { timestamp: "2026-05-01T11:00:02Z", type: "event_msg", payload: { type: "token_count", info: { total_token_usage: usage(1100, 400, 12), last_token_usage: usage(600, 400, 7) } } },
  ]));
  const u = await withEnv({ CODEX_HOME: dir }, () => usageScan({ window: WIN, agents: [{ name: "codex", label: "Codex" }], prices: PRICES }));
  assert.equal(u.total.calls, 4);
  assert.equal(u.total.cacheRead, 800 + 1000 + 0 + 400);
  assert.equal(u.total.input, 200 + 200 + 500 + 200);
  assert.equal(u.total.output, 10 + 20 + 5 + 7);
  assert.equal(u.agents[0].sessions, 2);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("Cursor is left out, with the reason, until an API key is set", async () => {
  const u = await withEnv({ CURSOR_API_KEY: "" }, () => usageScan({ window: WIN, agents: [{ name: "cursor", label: "Cursor" }], prices: PRICES }));
  assert.equal(u.total.calls, 0);
  assert.match(u.notSet[0].why, /CURSOR_API_KEY/);
});

test("protobuf fields: varints, nested messages, skipped fixed-width fields", () => {
  // field 1 varint 150, field 2 fixed64, field 3 bytes "hi"
  const b = Uint8Array.from([0x08, 0x96, 0x01, 0x11, 1, 2, 3, 4, 5, 6, 7, 8, 0x1a, 0x02, 0x68, 0x69]);
  const f = pbFields(b);
  assert.equal(f.get(1)[0], 150);
  assert.equal(f.has(2), false);
  assert.equal(Buffer.from(f.get(3)[0]).toString(), "hi");
});

test("cost is card 1 and tokens card 3; both are left out without usage", () => {
  const stats = {
    window: { title: "2026", label: "2026" }, totals: { prompts: 10, hours: 2, activeDays: 3, agentRunHours: 1 },
    agents: [{ name: "codex", label: "Codex", prompts: 10, hours: 2, sessions: 1 }], models: [],
    time: { hours: Array(24).fill(1), grid: Array.from({ length: 7 }, () => Array(24).fill(0)), peakHour: 0, nightShare: 0.5, chronotype: "Night owl", favoriteDay: "Monday", streak: { n: 2 } },
    marathon: { longestRun: null, parallel: { n: 1 } }, phrasing: { catchphrases: [], nags: [], level: "Vibe Coder", craftScore: 20 },
    mood: { abuse: [], abuseTotal: 0, abusePrompts: 0, thanks: 0, petNames: [], kindness: 0, survival: 62 }, projects: [], shipped: { commits: 0 }, honeytrap: { score: 10, topics: [] },
  };
  assert.ok(!buildCards(stats).some((c) => c.id === "cost" || c.id === "tokens"));
  stats.usage = {
    pricing: "test", total: { tokens: 4_173_131_447, input: 19e6, cacheRead: 4.04e9, cacheWrite: 98e6, output: 18e6, calls: 18466, cost: 2234.14, savings: 15532, sessions: 318, activeDays: 115 },
    agents: [{ name: "claude", label: "Claude Code", cost: 1972, tokens: 3.68e9 }, { name: "codex", label: "Codex", cost: 261, tokens: 4.9e8 }],
    models: [{ id: "claude-opus-5-5", cost: 1031 }], priciestDay: { day: "2026-09-23", cost: 205.6, tokens: 4.5e8 }, biggestDay: { day: "2026-09-23", cost: 205.6, tokens: 4.5e8 }, notSet: [],
  };
  const cards = buildCards(stats);
  assert.equal(cards[0].id, "cost");
  assert.equal(cards[0].answer, "$2,234");
  assert.equal(cards[2].id, "tokens");
  assert.equal(cards[2].answer, "4.17B");
  assert.match(cards[2].body, /^WTF level/);
});

test("number formats for the cards", () => {
  assert.equal(compact(4_173_131_447), "4.17B");
  assert.equal(compact(18_370_921), "18.4M");
  assert.equal(compact(782_422), "782K");
  assert.equal(compact(10e9), "10B");
  assert.equal(money(2234.14, { cents: false }), "$2,234");
  assert.equal(money(0.61), "$0.61");
  assert.deepEqual([0, 9e6, 2e8, 4.2e9, 6e9, 2e10].map(burnTier), [0, 0, 2, 3, 4, 5]);
});
