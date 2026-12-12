// Tokens and what they would cost at API prices, for the Wrapped cost and
// tokens cards. Read from the same local chat stores the rest of Wrapped uses:
// every agent writes the token counts of each model call next to the reply.
//
//   Claude Code  ~/.claude/projects/**/*.jsonl          message.usage per reply
//   Codex        ~/.codex/sessions/**/rollout-*.jsonl   token_usage_record, or token_count deltas
//   OpenCode     ~/.local/share/opencode/opencode.db    tokens and cost per assistant message
//   Cursor, Antigravity: see their readers below.
//
// Cost is an API estimate: tokens times the public per-token prices in
// LiteLLM's price list (fetched once a day, cached in ~/.switchboard), the same
// way usage dashboards price subscription plans. It is what the tokens would
// have cost on the API, not what the person paid for a plan.
//
// Token words, as dashboards use them:
//   input        uncached input (fresh prompt tokens)
//   cacheRead    input served from the prompt cache
//   cacheWrite   input written to the prompt cache
//   output       tokens the model wrote, reasoning included
//   processed    all four added up

import fs from "node:fs";
import path from "node:path";
import { SB_HOME } from "./config.mjs";
import { home, exists, walk, readJSON, writeJSON, readText } from "./util.mjs";
import { query } from "./sqlite.mjs";

const DAY = 24 * 3600 * 1000;
const PRICES_URL = "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json";
const PRICES_CACHE = () => path.join(SB_HOME, "model-prices-v1.json");

// ------------------------------------------------------------------ prices

// Used when the price list cannot be fetched and nothing is cached: dollars per
// million tokens, [input, output, cacheRead, cacheWrite]. Families only; the
// fetched list is exact per model.
const FALLBACK = [
  [/fable/, [10, 50, 1, 12.5]],
  [/opus/, [5, 25, 0.5, 6.25]],
  [/sonnet/, [3, 15, 0.3, 3.75]],
  [/haiku/, [1, 5, 0.1, 1.25]],
  [/gpt-6.*astra|gpt-5(?:\.\d+)?(?:-codex)?(?:-max)?$|gpt-5\.\d/, [1.25, 10, 0.125, 0]],
  [/mini|luna|flash|lite/, [0.25, 2, 0.025, 0]],
  [/gpt|codex|^o\d/, [1.25, 10, 0.125, 0]],
  [/gemini.*pro/, [2, 12, 0.2, 0]],
  [/grok/, [3, 15, 0.75, 0]],
];

export async function loadPrices({ fetchPrices = true } = {}) {
  const cached = readJSON(PRICES_CACHE(), null);
  if (cached?.models && Date.now() - (cached.fetchedAt || 0) < DAY) return { models: cached.models, source: `LiteLLM price list, ${cached.day}` };
  if (fetchPrices && !/^(1|true)$/i.test(process.env.SWITCHBOARD_OFFLINE || "")) {
    try {
      const r = await fetch(PRICES_URL, { signal: AbortSignal.timeout(15000) });
      if (r.ok) {
        const all = await r.json();
        // Keep only what pricing needs: the full file is several megabytes.
        const models = {};
        for (const [k, v] of Object.entries(all)) {
          if (!v || typeof v !== "object" || v.input_cost_per_token == null) continue;
          models[k] = {
            in: v.input_cost_per_token, out: v.output_cost_per_token ?? 0,
            cr: v.cache_read_input_token_cost ?? null, cw: v.cache_creation_input_token_cost ?? null,
            cw1h: v.cache_creation_input_token_cost_above_1hr ?? null,
            in200: v.input_cost_per_token_above_200k_tokens ?? null, out200: v.output_cost_per_token_above_200k_tokens ?? null,
            cr200: v.cache_read_input_token_cost_above_200k_tokens ?? null, cw200: v.cache_creation_input_token_cost_above_200k_tokens ?? null,
            fast: v.provider_specific_entry?.fast ?? null,
            inPri: v.input_cost_per_token_priority ?? null, outPri: v.output_cost_per_token_priority ?? null, crPri: v.cache_read_input_token_cost_priority ?? null,
          };
        }
        const day = new Date().toISOString().slice(0, 10);
        fs.mkdirSync(SB_HOME, { recursive: true });
        writeJSON(PRICES_CACHE(), { fetchedAt: Date.now(), day, models });
        return { models, source: `LiteLLM price list, ${day}` };
      }
    } catch {}
  }
  if (cached?.models) return { models: cached.models, source: `LiteLLM price list, ${cached.day} (cached)` };
  return { models: {}, source: "built-in family prices (offline)" };
}

// "claude-opus-5-5-20261101" and "anthropic/claude-opus-5-5[1m]" -> the list's
// "claude-opus-5-5"; "gpt-6.3-astra-xhigh" -> "gpt-6.3-astra"; "grok-4.7-high"
// -> "xai/grok-4.7". Returns [key, price] or null.
const SUFFIX = /-(?:xhigh|high|medium|low|minimal|max|fast|thinking|reasoning|non-reasoning|latest|preview|default)$/;
export function priceFor(prices, model) {
  if (!model) return null;
  const memo = (prices.memo ||= new Map());
  if (memo.has(model)) return memo.get(model);
  const base = String(model).toLowerCase().replace(/\[.*?\]/g, "").replace(/^(?:models\/|[\w-]+\/)/, "").replace(/^cursor-/, "").replace(/[@-]\d{8}$/, "").trim();
  const names = [];
  const add = (x) => x && !names.includes(x) && names.push(x);
  let x = base;
  add(x);
  while (SUFFIX.test(x)) add((x = x.replace(SUFFIX, "")));
  for (const y of [...names]) {
    add(y.replace(/^claude-(\d+)(?:[-.](\d+))?-(fable|opus|sonnet|haiku)/, (_, a, b, f) => `claude-${f}-${a}${b ? `-${b}` : ""}`));
    if (/^(?:fable|opus|sonnet|haiku)-/.test(y)) add(`claude-${y}`);
    add(y.replace(/(\d+)\.(\d+)/, "$1-$2")); // claude-opus-5.5 -> claude-opus-5-5
    add(y.replace(/(\d+)-(\d+)(?=$|-)/, "$1.$2")); // grok-4-7 -> grok-4.7
    add(y.replace(/^(gpt-\d+)\.\d+/, "$1")); // gpt-6.3-astra -> gpt-6-astra (a newer point release, same tier)
  }
  let hit = null;
  for (const nm of names) {
    for (const pre of ["", "anthropic/", "openai/", "xai/", "gemini/", "deepseek/", "mistral/", "moonshot/", "openrouter/"]) {
      const p = prices.models[pre + nm];
      if (p) {
        hit = [pre + nm, p];
        break;
      }
    }
    if (hit) break;
  }
  if (!hit) {
    const fb = FALLBACK.find(([re]) => re.test(base));
    if (fb) {
      const [i, o, cr, cw] = fb[1].map((v) => v / 1e6);
      hit = [`${base} (family estimate)`, { in: i, out: o, cr, cw: cw || i * 1.25, estimate: true }];
    }
  }
  memo.set(model, hit);
  return hit;
}

// Dollars for one model call, split by kind. Long prompts (over 200k input
// tokens) use the long-context price when the list has one; fast mode
// multiplies the price.
export function costOf(price, u) {
  if (!price) return null;
  const p = price;
  const ctx = u.input + u.cacheRead + u.cacheWrite;
  const long = ctx > 200000;
  // Fast mode: a multiplier (Anthropic) or separate priority rates (OpenAI).
  const pri = u.speed === "fast" && !p.fast && p.inPri;
  const pin = pri ? p.inPri : long && p.in200 ? p.in200 : p.in;
  const pout = pri ? p.outPri ?? p.out : long && p.out200 ? p.out200 : p.out;
  const pcr = pri && p.crPri ? p.crPri : (long && p.cr200) || (p.cr ?? p.in);
  const pcw = (long && p.cw200) || (p.cw ?? p.in);
  const pcw1h = p.cw1h ?? pcw;
  const mult = u.speed === "fast" && p.fast ? p.fast : 1;
  const w1h = Math.min(u.cacheWrite, u.cacheWrite1h || 0);
  const parts = {
    input: u.input * pin * mult,
    cacheRead: u.cacheRead * pcr * mult,
    cacheWrite: ((u.cacheWrite - w1h) * pcw + w1h * pcw1h) * mult,
    output: u.output * pout * mult,
  };
  // What the cache saved: cached input at the cache price instead of full price.
  const savings = Math.max(0, u.cacheRead * (pin - pcr) * mult);
  const total = parts.input + parts.cacheRead + parts.cacheWrite + parts.output;
  // The fast-mode premium: this call's cost minus the same call at standard speed.
  const premium = u.speed === "fast" && (mult > 1 || pri) ? total - costOf(p, { ...u, speed: "standard" }).total : 0;
  return { ...parts, total, savings, premium };
}

// ----------------------------------------------------------------- readers

const num = (v) => (Number.isFinite(+v) ? +v : 0);
const ms = (v) => {
  if (v == null) return null;
  if (typeof v === "number") return v < 1e12 ? v * 1000 : v;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
};
// Codex compresses most rollouts as .jsonl.zst; readText decompresses them.
function linesOf(file) {
  try {
    return (readText(file) || "").split("\n");
  } catch {
    return [];
  }
}
const fresh = (file, since) => {
  try {
    return fs.statSync(file).mtimeMs >= since;
  } catch {
    return false;
  }
};

// Copies of one model call (streamed lines, resumed or forked chats) are merged
// by keeping the largest count of each kind: a streamed line can carry a
// partial output count.
const CHANNELS = ["input", "cacheRead", "cacheWrite", "cacheWrite1h", "output"];
function mergeInto(map, key, r) {
  const prev = map.get(key);
  if (!prev) return map.set(key, r);
  for (const k of CHANNELS) prev[k] = Math.max(prev[k] || 0, r[k] || 0);
  if (r.given != null) prev.given = Math.max(prev.given || 0, r.given);
}

// Claude Code: one record per API reply. A reply streams as several lines with
// the same message id and request id, and a resumed chat copies earlier lines
// into the new file, so a reply is counted once by message id + request id
// across every file. Sub-agent transcripts (<chat>/subagents/*.jsonl) are model
// calls too, and so are advisor calls (usage.iterations of type
// advisor_message), which run on their own model.
function* claudeRecords({ since }) {
  const root = path.join(process.env.CLAUDE_CONFIG_DIR || home(".claude"), "projects");
  const calls = new Map();
  let anon = 0;
  for (const f of walk(root, { match: (_, n) => n.endsWith(".jsonl"), maxDepth: 4 })) {
    if (!fresh(f, since)) continue;
    for (const line of linesOf(f)) {
      if (!line.includes('"usage"') || !line.includes('"assistant"')) continue;
      let o;
      try {
        o = JSON.parse(line);
      } catch {
        continue;
      }
      const m = o.message;
      const u = m?.usage;
      if (o.type !== "assistant" || !u || !m.model || m.model === "<synthetic>") continue;
      const key = m.id || o.requestId ? `${m.id || ""}:${o.requestId || ""}` : `anon:${anon++}`;
      const base = { agent: "claude", ts: ms(o.timestamp), session: o.sessionId, speed: u.speed === "fast" ? "fast" : "standard" };
      mergeInto(calls, key, {
        ...base, model: m.model,
        input: num(u.input_tokens), cacheRead: num(u.cache_read_input_tokens), cacheWrite: num(u.cache_creation_input_tokens),
        cacheWrite1h: num(u.cache_creation?.ephemeral_1h_input_tokens), output: num(u.output_tokens),
        given: typeof o.costUSD === "number" && o.costUSD > 0 ? o.costUSD : null,
      });
      (Array.isArray(u.iterations) ? u.iterations : []).forEach((it, i) => {
        if (it?.type !== "advisor_message" || !it.model) return;
        mergeInto(calls, `${key}:advisor:${i}`, {
          ...base, model: it.model,
          input: num(it.input_tokens), cacheRead: num(it.cache_read_input_tokens), cacheWrite: num(it.cache_creation_input_tokens),
          cacheWrite1h: num(it.cache_creation?.ephemeral_1h_input_tokens), output: num(it.output_tokens), given: null,
        });
      });
    }
  }
  yield* calls.values();
}

// Codex: newer CLIs write a token_usage_record per model response (with the
// model and a response id). Older ones only write event_msg token_count with a
// running total; the change in that total is the call's usage. OpenAI counts
// cached tokens inside input_tokens, so uncached = input - cached.
function* codexRecords({ since }) {
  const root = process.env.CODEX_HOME || home(".codex");
  const files = [
    ...walk(path.join(root, "sessions"), { match: (_, n) => /^rollout-.*\.jsonl(?:\.zst)?$/.test(n) }),
    ...walk(path.join(root, "archived_sessions"), { match: (_, n) => /^rollout-.*\.jsonl(?:\.zst)?$/.test(n), maxDepth: 3 }),
  ];
  const seen = new Set();
  const rec = (u, extra) => {
    const cached = num(u.cached_input_tokens);
    const write = num(u.cache_write_input_tokens);
    return { agent: "codex", ...extra, input: Math.max(0, num(u.input_tokens) - cached - write), cacheRead: cached, cacheWrite: write, cacheWrite1h: 0, output: num(u.output_tokens), speed: "standard" };
  };
  for (const f of files) {
    if (!fresh(f, since)) continue;
    const lines = linesOf(f);
    const hasRecords = lines.some((l) => l.includes('"token_usage_record"'));
    let model = null;
    let session = null;
    let prev = null;
    let speed = "standard";
    for (const line of lines) {
      if (!line.includes("token") && !line.includes("turn_context") && !line.includes("session_meta") && !line.includes("service_tier")) continue;
      let o;
      try {
        o = JSON.parse(line);
      } catch {
        continue;
      }
      const p = o.payload || {};
      if (o.type === "session_meta") session = p.id || p.session_id || session;
      else if (o.type === "turn_context" && p.model) model = p.model;
      // Priority processing ("fast" in the app) is billed at a higher rate.
      else if (o.type === "event_msg" && p.type === "thread_settings_applied") speed = /^(?:priority|fast|ultrafast)$/.test(p.thread_settings?.service_tier || "") ? "fast" : "standard";
      else if (hasRecords && o.type === "token_usage_record" && p.usage) {
        const key = p.response_id || `${p.turn_id}:${o.timestamp}`;
        if (seen.has(key)) continue;
        seen.add(key);
        yield { ...rec(p.usage, { ts: ms(o.timestamp), model: p.model || model, session: p.session_id || session }), speed };
      } else if (!hasRecords && o.type === "event_msg" && p.type === "token_count" && p.info) {
        const tot = p.info.total_token_usage;
        const last = p.info.last_token_usage;
        if (!tot) continue;
        // The same total twice is the same call reported twice.
        if (prev && tot.total_tokens === prev.total_tokens) continue;
        let u = last;
        if (prev && tot.total_tokens > prev.total_tokens && !last) u = Object.fromEntries(Object.keys(tot).map((k) => [k, num(tot[k]) - num(prev[k])]));
        prev = tot;
        if (!u) continue;
        const key = `${session}:${tot.total_tokens}`;
        if (seen.has(key)) continue; // a forked thread repeats its parent's lines
        seen.add(key);
        if (num(u.input_tokens) + num(u.output_tokens) === 0) continue;
        yield { ...rec(u, { ts: ms(o.timestamp), model, session }), speed };
      }
    }
  }
}

// OpenCode: assistant messages carry tokens {input, output, reasoning, cache:
// {read, write}} and the cost OpenCode itself worked out. 2.x keeps them in
// session_message, 1.x in message, older builds in JSON files.
async function* opencodeRecords({ since }) {
  const data = process.env.SWITCHBOARD_OPENCODE_DATA || path.join(process.env.XDG_DATA_HOME || home(".local", "share"), "opencode");
  const db = process.env.OPENCODE_DB || path.join(data, "opencode.db");
  const out = (d, session) => {
    const t = d.tokens;
    if (!t) return null;
    const model = d.model?.id || d.modelID;
    if (!model) return null;
    if (d.id) {
      if (seen.has(d.id)) return null;
      seen.add(d.id);
    }
    const provider = d.model?.providerID || d.providerID || "";
    // OpenCode's own gateway gives "-free" models away: its zero is real.
    const free = /-free$/.test(model) && /^opencode/.test(provider);
    // OpenCode's output does not include reasoning; for pricing both are output.
    return {
      agent: "opencode", ts: ms(d.time?.created), model, provider, session,
      input: num(t.input), cacheRead: num(t.cache?.read), cacheWrite: num(t.cache?.write), cacheWrite1h: 0,
      output: num(t.output) + num(t.reasoning), speed: "standard", given: d.cost > 0 ? d.cost : free ? 0 : null,
    };
  };
  const seen = new Set();
  if (exists(db)) {
    for (const [table, sql] of [
      ["session_message", "SELECT session_id AS s, data FROM session_message WHERE time_created >= ? AND data LIKE '%\"tokens\"%'"],
      ["message", "SELECT session_id AS s, data FROM message WHERE time_created >= ? AND data LIKE '%\"tokens\"%'"],
    ]) {
      let rows = [];
      try {
        rows = await query(db, sql, [since]);
      } catch {
        continue;
      }
      for (const r of rows) {
        try {
          const rec = out(JSON.parse(r.data), r.s);
          if (rec) yield rec;
        } catch {}
      }
      if (rows.length) return;
    }
  }
  for (const f of walk(path.join(data, "storage", "message"), { match: (_, n) => n.endsWith(".json"), maxDepth: 3 })) {
    if (!fresh(f, since)) continue;
    const d = readJSON(f, null);
    if (d?.role === "assistant") {
      const rec = out(d, d.sessionID);
      if (rec) yield rec;
    }
  }
}

// Cursor keeps no token counts on disk: they live in the account's usage
// history, which Cursor's dashboard API serves. Like t3code, this reads it only
// with a Cursor API key the person made themselves (CURSOR_API_KEY, from the
// Cursor dashboard). The editor's own sign-in is never read or reused. Each
// event has Cursor's own price (totalCents), which is used as the cost.
const CURSOR_API = "https://api2.cursor.sh";
async function* cursorRecords({ since, until = Date.now() }) {
  const key = process.env.CURSOR_API_KEY;
  if (!key) throw new NotSet("set CURSOR_API_KEY (Cursor dashboard, API keys) to count Cursor");
  if (/^(1|true)$/i.test(process.env.SWITCHBOARD_OFFLINE || "")) throw new NotSet("SWITCHBOARD_OFFLINE is set");
  const post = async (url, token, body = {}) => {
    const r = await fetch(url, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "connect-protocol-version": "1" },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error(`Cursor API answered ${r.status}`);
    return r.json();
  };
  const { accessToken } = await post(`${CURSOR_API}/auth/exchange_user_api_key`, key);
  if (!accessToken) throw new Error("Cursor did not accept the API key");
  const rpc = (m, body) => post(`${CURSOR_API}/aiserver.v1.DashboardService/${m}`, accessToken, body);
  const scopes = [{}];
  try {
    const [{ teams = [] }, me] = await Promise.all([rpc("GetTeams"), rpc("GetMe")]);
    for (const t of teams) if (t?.id != null && me?.userId != null) scopes.push({ teamId: t.id, userId: me.userId });
  } catch {}
  const seen = new Map();
  for (const scope of scopes) {
    let prevPage = new Set();
    for (let page = 1; page <= 500; page++) {
      const body = await rpc("GetFilteredUsageEvents", { page, pageSize: 1000, startDate: String(Math.floor(since)), endDate: String(Math.ceil(until)), ...scope });
      const events = Array.isArray(body?.usageEventsDisplay) ? body.usageEventsDisplay : [];
      const thisPage = new Set();
      for (const ev of events) {
        const u = ev?.tokenUsage;
        const ts = Number(ev?.timestamp);
        if (!u || !ev.model || !Number.isFinite(ts)) continue;
        const r = {
          agent: "cursor", ts, model: ev.model, session: ev.conversationId || null,
          input: num(u.inputTokens), cacheRead: num(u.cacheReadTokens), cacheWrite: num(u.cacheWriteTokens), cacheWrite1h: 0, output: num(u.outputTokens),
          speed: "standard", given: typeof u.totalCents === "number" ? u.totalCents / 100 : null,
        };
        // Events have no id. The same event on two pages (the list moved while
        // paging) or in personal and team history is one event; identical
        // events on one page are separate calls.
        const id = JSON.stringify([ts, ev.model, r.session, r.input, r.cacheRead, r.cacheWrite, r.output, r.given]);
        thisPage.add(id);
        const n = (seen.get(id) || 0) + 1;
        seen.set(id, n);
        if (n > 1 && (prevPage.has(id) || scope.teamId != null)) continue;
        yield r;
      }
      prevPage = thisPage;
      if (events.length < 1000) break;
    }
  }
}

// Antigravity keeps each chat in its own SQLite file, with the token counts of
// every model call in protobuf blobs: gen_metadata.data (generations) and
// steps.metadata (steps). Field numbers follow t3code's reader, which was
// checked against ccusage's. In the usage message: 1 model id, 2 uncached input,
// 3 output, 4 cache write, 5 cache read, 9 and 10 thinking; 11, 12 and 7 are ids
// that name the same call when it appears in both tables.
const AGY_MODELS = {
  246: "gemini-2.5-pro", 312: "gemini-2.5-flash", 313: "gemini-2.5-flash", 329: "gemini-2.5-flash", 330: "gemini-2.5-flash-lite",
  281: "claude-sonnet-4", 282: "claude-sonnet-4", 290: "claude-opus-4", 291: "claude-opus-4", 333: "claude-sonnet-4-5", 334: "claude-sonnet-4-5",
  340: "claude-haiku-4-5", 341: "claude-haiku-4-5", 342: "gpt-oss-120b", 1026: "claude-opus-4-6", 1035: "claude-sonnet-4-6",
  1016: "gemini-3.1-pro", 1036: "gemini-3.1-pro", 1037: "gemini-3.1-pro", 1018: "gemini-3-flash-preview", 1084: "gemini-3-flash-preview", 1047: "gemini-3-flash-preview",
  1020: "gemini-3.5-flash", 1021: "gemini-3.1-flash-image", 1050: "gemini-3.1-flash-lite", 1071: "gemini-3.6-flash", 1072: "gemini-3.6-flash", 1073: "gemini-3.6-flash",
  1132: "gemini-3.5-flash", 1133: "gemini-3.5-flash", 1187: "gemini-3.5-flash", 1196: "gemini-3.6-flash", 1266: "gemini-3.6-flash",
  1298: "gemini-3.7-flash", 1299: "gemini-3.7-flash", 1300: "gemini-3.7-flash", 1301: "gemini-3.7-flash", 1318: "gemini-3.8-flash", 1319: "gemini-3.8-flash", 1320: "gemini-3.8-flash", 1322: "gemini-3.8-flash",
  1402: "claude-opus-5-5", 1417: "gemini-4-argon", 1418: "gemini-4-argon", 1419: "gemini-4-argon", 1427: "gemini-4-carbon", 1437: "gemini-4-carbon",
  1525: "gemini-4-hydrogen", 1526: "gemini-4-hydrogen", 1527: "gemini-4-hydrogen", 1532: "gemini-4-neon", 1533: "gemini-4-neon",
  1537: "gemini-4-neon", 1667: "gemini-4-carbon", 1669: "gemini-4-hydrogen", 1681: "gemini-4-argon",
};

// A protobuf message as Map<field, values[]>: varints as numbers, length-
// delimited fields as byte arrays. Fixed-width fields are skipped.
export function pbFields(bytes) {
  const out = new Map();
  let i = 0;
  const varint = () => {
    let v = 0;
    let mul = 1;
    for (let k = 0; k < 10; k++) {
      const b = bytes[i++];
      if (b === undefined) throw new Error("truncated varint");
      v += (b & 127) * mul;
      if (b < 128) return v;
      mul *= 128;
    }
    throw new Error("bad varint");
  };
  while (i < bytes.length) {
    const tag = varint();
    const field = Math.floor(tag / 8);
    const wire = tag % 8;
    if (!field) throw new Error("bad field");
    let val;
    if (wire === 0) val = varint();
    else if (wire === 1 || wire === 5) {
      i += wire === 1 ? 8 : 4;
      continue;
    } else if (wire === 2) {
      const len = varint();
      if (len > bytes.length - i) throw new Error("truncated field");
      val = bytes.subarray(i, i + len);
      i += len;
    } else throw new Error("unsupported wire type");
    (out.get(field) || out.set(field, []).get(field)).push(val);
  }
  return out;
}
const pbNum = (f, k) => (typeof f.get(k)?.[0] === "number" ? f.get(k)[0] : 0);
const pbBytes = (f, k) => (f.get(k)?.[0] instanceof Uint8Array ? f.get(k)[0] : null);
const pbMsg = (f, k) => {
  const b = pbBytes(f, k);
  return b ? pbFields(b) : new Map();
};
const pbText = (f, k) => {
  const b = pbBytes(f, k);
  return b ? Buffer.from(b).toString("utf8").trim() : "";
};
const pbTime = (f) => (pbNum(f, 1) > 0 ? pbNum(f, 1) * 1000 + Math.floor(pbNum(f, 2) / 1e6) : null);

// "Claude Opus 4.6 (Thinking)" -> "claude-opus-4-6-thinking"
function agyModelName(name) {
  if (!name) return "";
  const s = name.toLowerCase().replace(/\s*\(([^)]*)\)\s*$/, "-$1").replace(/\s+/g, "-");
  return s.startsWith("claude-") ? s.replace(/^claude-(\d+(?:\.\d+)?)-(sonnet|opus|haiku)/, "claude-$2-$1").replaceAll(".", "-") : s;
}
const concrete = (m) => /^(?:gemini-\d|claude-(?:sonnet|opus|haiku)-\d|gpt-)/.test(m);

function agyMeta(bytes, step) {
  const root = pbFields(bytes);
  const data = step ? root : pbMsg(root, 1);
  const model = step ? pbMsg(data, 24) : data;
  const usages = [];
  const main = pbBytes(data, step ? 9 : 4);
  if (main) usages.push(pbFields(main));
  for (const retry of data.get(step ? 28 : 17) || []) {
    const u = retry instanceof Uint8Array ? pbBytes(pbFields(retry), 2) : null;
    if (u) usages.push(pbFields(u));
  }
  const names = [pbText(model, step ? 12 : 19), pbText(model, step ? 8 : 21)].map(agyModelName);
  return {
    model: names.find(concrete) || names.find((x) => x && !/^model[_-]/.test(x)) || "",
    modelId: pbNum(model, step ? 1 : 3) || (usages[0] ? pbNum(usages[0], 1) : 0),
    ts: step ? pbTime(pbMsg(data, 8)) ?? pbTime(pbMsg(data, 1)) : pbTime(pbMsg(pbMsg(data, 9), 4)),
    usages,
  };
}

async function* antigravityRecords({ since }) {
  const g = process.env.SWITCHBOARD_ANTIGRAVITY_HOME || home(".gemini");
  const roots = (process.env.ANTIGRAVITY_DATA_DIR ? process.env.ANTIGRAVITY_DATA_DIR.split(",") : ["antigravity", "antigravity-cli", "antigravity-ide", "antigravity-backup"].map((d) => path.join(g, d)));
  const calls = new Map();
  const names = new Map(); // model id -> name learned from the chats themselves
  for (const root of roots) {
    const dir = exists(path.join(root, "conversations")) ? path.join(root, "conversations") : root;
    for (const f of walk(dir, { match: (_, n) => n.endsWith(".db") && n !== "conversation_summaries.db", maxDepth: 3 })) {
      if (!fresh(f, since)) continue;
      const session = path.basename(f, ".db");
      let fallbackTs = null;
      try {
        fallbackTs = fs.statSync(f).mtimeMs;
      } catch {}
      let gens = [];
      let steps = [];
      try {
        gens = await query(f, "SELECT idx, data FROM gen_metadata ORDER BY idx");
      } catch {}
      try {
        steps = await query(f, "SELECT idx, metadata AS data FROM steps WHERE metadata IS NOT NULL ORDER BY idx");
      } catch {}
      const decode = (rows, step) => rows.flatMap((r) => {
        try {
          const b = r.data instanceof Uint8Array ? r.data : typeof r.data === "string" ? Buffer.from(r.data, "hex") : null;
          return b ? [{ idx: r.idx, m: agyMeta(b, step) }] : [];
        } catch {
          return [];
        }
      });
      const G = decode(gens, false);
      const S = decode(steps, true);
      for (const { m } of [...G, ...S]) if (m.modelId && concrete(m.model)) names.set(m.modelId, m.model);
      const byIdx = new Map(G.map(({ idx, m }) => [idx, m]));
      for (const [src, list] of [["step", S], ["gen", G]]) {
        list.forEach(({ idx, m }, n) => {
          m.usages.forEach((u, k) => {
            const output = Math.max(pbNum(u, 3), pbNum(u, 9) + pbNum(u, 10));
            const r = { agent: "antigravity", ts: m.ts ?? fallbackTs, session, input: pbNum(u, 2), cacheRead: pbNum(u, 5), cacheWrite: pbNum(u, 4), cacheWrite1h: 0, output, speed: "standard", given: null };
            if (!r.input && !r.cacheRead && !r.cacheWrite && !output) return;
            const id = pbNum(u, 1) || m.modelId;
            const gen = src === "step" ? byIdx.get(idx) : null;
            r.modelId = id;
            r.model = (!id || m.modelId === id) && m.model ? m.model : gen && (!id || gen.modelId === id) ? gen.model : "";
            const keys = [11, 12, 7].map((x) => pbText(u, x)).filter(Boolean);
            mergeInto(calls, keys[0] ? `agy:${keys[0]}` : `agy:${session}:${src}:${n}:${k}`, r);
          });
        });
      }
    }
  }
  for (const r of calls.values()) {
    r.model = (concrete(r.model) && r.model) || names.get(r.modelId) || AGY_MODELS[r.modelId] || r.model || `antigravity-model-${r.modelId || "unknown"}`;
    // Effort and routing variants share the base model's price.
    r.model = r.model.replace(/-(?:extra-low|low|medium|high|tiered|control|thinking|agent|orchestrator|trial|n|r)$/, "");
    yield r;
  }
}

// An agent whose usage cannot be read until the person sets something up.
export class NotSet extends Error {}

export const READERS = { claude: claudeRecords, codex: codexRecords, opencode: opencodeRecords, cursor: cursorRecords, antigravity: antigravityRecords };

// ----------------------------------------------------------------- the scan

const add = (a, b) => {
  for (const k of ["input", "cacheRead", "cacheWrite", "output", "calls"]) a[k] = (a[k] || 0) + (b[k] || 0);
  for (const k of ["cost", "costInput", "costCacheRead", "costCacheWrite", "costOutput", "costOther", "savings", "premium"]) a[k] = (a[k] || 0) + (b[k] || 0);
};
const blank = () => ({ input: 0, cacheRead: 0, cacheWrite: 0, output: 0, calls: 0, cost: 0, costInput: 0, costCacheRead: 0, costCacheWrite: 0, costOutput: 0, costOther: 0, savings: 0, premium: 0 });
const processed = (x) => x.input + x.cacheRead + x.cacheWrite + x.output;
const pad = (n) => String(n).padStart(2, "0");
const dayKey = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

// agents: the agent modules being counted (name, label). Returns the usage part
// of stats.json; money stays in dollars as numbers rounded to cents.
export async function usageScan({ window: win, agents, fetchPrices = true, readers = READERS, prices: given = null } = {}) {
  const prices = given || (await loadPrices({ fetchPrices }));
  const byAgent = new Map();
  const byModel = new Map();
  const byDay = new Map();
  const sessions = new Map();
  const total = blank();
  const unpriced = new Map();
  const estimated = new Set();
  const read = [];
  const missing = []; // could not be read: { agent, why }
  const notSet = []; // needs the person to set something up first
  for (const a of agents) {
    const reader = readers[a.name];
    if (!reader) {
      missing.push({ agent: a.label, why: "no usage reader for this agent yet" });
      continue;
    }
    let n = 0;
    try {
      for await (const r of reader({ since: win.since, until: Math.min(win.until, Date.now() + 60000) })) {
        if (r.ts == null || r.ts < win.since || r.ts >= win.until) continue;
        n++;
        const hit = priceFor(prices, r.model);
        const c = hit ? costOf(hit[1], r) : null;
        if (!hit && r.given == null) unpriced.set(r.model, (unpriced.get(r.model) || 0) + processed(r));
        else if (hit?.[1].estimate && r.given == null) estimated.add(r.model);
        const x = { ...r, calls: 1 };
        if (r.given != null && !c) {
          x.cost = r.given;
          x.costOther = r.given;
        } else if (c) {
          // An agent's own figure wins over our estimate when it has one (OpenCode).
          const scale = r.given != null && c.total > 0 ? r.given / c.total : 1;
          x.cost = r.given ?? c.total;
          x.costInput = c.input * scale;
          x.costCacheRead = c.cacheRead * scale;
          x.costCacheWrite = c.cacheWrite * scale;
          x.costOutput = c.output * scale;
          x.savings = c.savings * scale;
          x.premium = c.premium * scale;
        }
        add(total, x);
        const ag = byAgent.get(a.name) || { name: a.name, label: a.label, ...blank(), sessions: new Set() };
        add(ag, x);
        if (r.session) ag.sessions.add(r.session);
        byAgent.set(a.name, ag);
        const mk = `${a.name}\u0000${r.model}`;
        const md = byModel.get(mk) || { id: r.model, agent: a.label, ...blank() };
        add(md, x);
        byModel.set(mk, md);
        const dk = dayKey(r.ts);
        const dd = byDay.get(dk) || blank();
        add(dd, x);
        byDay.set(dk, dd);
        if (r.session) sessions.set(`${a.name}:${r.session}`, 1);
      }
      if (n) read.push(a.label);
    } catch (e) {
      (e instanceof NotSet ? notSet : missing).push({ agent: a.label, why: e.message });
    }
  }

  const money = (v) => Math.round(v * 100) / 100;
  const shape = (x) => ({
    tokens: processed(x), input: x.input, cacheRead: x.cacheRead, cacheWrite: x.cacheWrite, output: x.output, calls: x.calls,
    cost: money(x.cost), savings: money(x.savings),
  });
  const agentsOut = [...byAgent.values()]
    .map((a) => ({ name: a.name, label: a.label, sessions: a.sessions.size, ...shape(a) }))
    .sort((x, y) => y.cost - x.cost || y.tokens - x.tokens);
  const models = [...byModel.values()].map((m) => ({ id: m.id, agent: m.agent, ...shape(m) })).sort((x, y) => y.cost - x.cost || y.tokens - x.tokens);
  const days = [...byDay.entries()].sort();
  const pick = (score) => {
    const best = days.reduce((b, e) => (!b || score(e[1]) > score(b[1]) ? e : b), null);
    return best ? { day: best[0], cost: money(best[1].cost), tokens: processed(best[1]) } : null;
  };
  const priciest = pick((x) => x.cost);
  const biggest = pick(processed);
  const months = {};
  for (const [d, x] of days) {
    const m = d.slice(0, 7);
    months[m] ||= { cost: 0, tokens: 0 };
    months[m].cost = money(months[m].cost + x.cost);
    months[m].tokens += processed(x);
  }
  return {
    pricing: prices.source,
    note: "API estimate: tokens priced at public per-token API rates, not what a subscription plan charged.",
    total: {
      ...shape(total), sessions: sessions.size,
      byType: { input: money(total.costInput), cacheRead: money(total.costCacheRead), cacheWrite: money(total.costCacheWrite), output: money(total.costOutput), other: money(total.costOther) },
      premium: money(total.premium), activeDays: days.length,
    },
    agents: agentsOut,
    models: models.slice(0, 12),
    daily: Object.fromEntries(days.map(([d, x]) => [d, { cost: money(x.cost), tokens: processed(x) }])),
    months,
    priciestDay: priciest,
    biggestDay: biggest,
    unpriced: [...unpriced.entries()].sort((a, b) => b[1] - a[1]).map(([model, tokens]) => ({ model, tokens })),
    estimated: [...estimated],
    read,
    notSet,
    failed: missing,
  };
}
