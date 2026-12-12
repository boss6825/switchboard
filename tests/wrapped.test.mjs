// Switchboard Wrapped: counting, redaction, the agent brief, and card rendering.
// Offline: the sandbox's synthetic chats, no model and no browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { sandbox } from "./helpers.mjs";
import { redact, censor, findTypos, prettyModel, ownWords, machineText, windowFor, clipSentence, ABUSE } from "../skills/switchboard/scripts/lib/wrapped-stats.mjs";
import { buildCards, pageHtml } from "../skills/switchboard/scripts/lib/wrapped-cards.mjs";

const swears = (t) => ABUSE.filter(([, re]) => (t.match(re) || []).length).map(([w]) => w);

test("redact removes keys, tokens, emails and phone numbers", () => {
  const t = redact("key sk-ant-api03-abcdefghijklmnopqrstuv, gh ghp_abcdefghijklmnopqrstuvwxyz0123, mail a.b@example.com, call +91 9876543210, password=hunter2");
  assert.doesNotMatch(t, /sk-ant|ghp_|example\.com|9876543210|hunter2/);
  assert.match(t, /\[key\].*\[token\].*\[email\].*\[phone\]/);
  assert.equal(redact("see https://docs.example.com/developers/extend/apps/getting-started/quick-start"), "see https://docs.example.com/developers/extend/apps/getting-started/quick-start", "a plain URL path is not a token");
});

test("swear detection skips the usual false positives", () => {
  assert.deepEqual(swears("Freedom sale is going on, sale price 499"), [], "sale is not saala");
  assert.deepEqual(swears("link to [Review](bc-id#changes)"), [], "bc-id is an id");
  assert.deepEqual(swears("just bc you're busy"), [], "bc meaning because");
  assert.deepEqual(swears("what the hell is this, bc"), ["wtf", "bc"]);
  assert.deepEqual(swears("this is shit"), ["shit"]);
  assert.equal(censor("shit"), "s**t");
});

test("typos: words the agents never write, one keystroke from words they do", () => {
  const agent = new Map([["which", 40], ["frontend", 12], ["change", 30], ["packet", 5], ["movie", 0]]);
  const user = new Map([["whcih", 6], ["frontned", 3], ["chnage", 1], ["packets", 4], ["kubectl", 9], ["which", 50]]);
  const t = findTypos(user, agent, { dict: new Set() });
  assert.deepEqual(t.top.map((x) => [x.typo, x.meant, x.n]), [["whcih", "which", 6], ["frontned", "frontend", 3], ["chnage", "change", 1]]);
  assert.equal(t.total, 10);
  // A word the agents wrote in three or more chats is a word, even if near another one.
  assert.equal(findTypos(new Map([["whcih", 6]]), new Map([["which", 9], ["whcih", 3]]), { dict: new Set() }).distinct, 0);
});

test("typos still work when neither system dictionary is readable", (t) => {
  const read = fs.readFileSync;
  t.mock.method(fs, "readFileSync", (file, ...args) => {
    if (file === "/usr/share/dict/words" || file === "/usr/dict/words") {
      throw Object.assign(new Error("missing dictionary"), { code: "ENOENT" });
    }
    return read(file, ...args);
  });
  const result = findTypos(new Map([["whcih", 2]]), new Map([["which", 4]]));
  assert.deepEqual(result.top, [{ typo: "whcih", meant: "which", n: 2 }]);
});

test("only what the person typed counts as their words", () => {
  assert.equal(ownWords('fix this <pasted_content id="a">ERROR stack trace fuck</pasted_content>'), "fix this  [pasted]");
  assert.equal(ownWords("<!-- reply 1 -->\n> the agent said this\nmy answer").trim(), "my answer");
  assert.equal(ownWords("look ```\ncode\n``` here").replace(/\s+/g, " "), "look [code] here");
  for (const t of ["<task-notification> <task-id>x</task-id>", "<bash-input>ls</bash-input>", "Briefly inform the user about the task result and perform any follow-up actions", "This session is being continued from a previous conversation that ran out of context.", "I hit my usage limit while you were working, but it has reset now. Please continue from where you left off.", "--- TASK ---\nGoal: x"])
    assert.ok(machineText(t), t);
  assert.ok(!machineText("try again"));
});

test("model names print the way people say them", () => {
  assert.equal(prettyModel("claude-opus-5-5"), "Opus 5.5");
  assert.equal(prettyModel("claude-sonnet-5"), "Sonnet 5");
  assert.equal(prettyModel("claude-3-5-sonnet-20241022"), "Sonnet 3.5");
  assert.equal(prettyModel("gpt-5.3-codex"), "GPT-5.3 Codex");
  assert.equal(prettyModel("default"), null);
});

test("windows and sentence clipping", () => {
  const w = windowFor({ year: 2026 });
  assert.equal(new Date(w.since).getFullYear(), 2026);
  assert.equal(new Date(w.until).getFullYear(), 2027);
  assert.throws(() => windowFor({ since: "nope" }));
  assert.equal(clipSentence("One. Two two two. Three three three three.", 25), "One. Two two two.");
});

test("wrapped scans every agent, writes the brief, and renders cards without a browser", () => {
  const s = sandbox();
  const r = s.run(["wrapped", "--year", "2026", "--json", "--soulmate", "girlfriend"]);
  assert.equal(r.status, 0, r.stderr);
  const { dir, stats } = JSON.parse(r.stdout);
  assert.ok(stats.totals.prompts >= 3, `prompts: ${stats.totals.prompts}`);
  const names = stats.agents.map((a) => a.name);
  for (const a of ["claude", "codex", "cursor"]) assert.ok(names.includes(a), `${a} in ${names}`);
  assert.equal(stats.models.find((m) => m.id === "claude-sonnet-5-5")?.name, "Sonnet 5.5");
  for (const f of ["stats.json", "sample.json", "brief.md", "ask-agents.md"]) assert.ok(fs.existsSync(path.join(dir, f)), f);
  const brief = fs.readFileSync(path.join(dir, "brief.md"), "utf8");
  assert.match(brief, /If you had a girlfriend who codes/);
  assert.match(brief, /persona\.json/);
  assert.match(brief, /Add a parser for the invoice CSV/, "a sampled prompt");
  assert.doesNotMatch(fs.readFileSync(path.join(dir, "ask-agents.md"), "utf8"), /invoice CSV/, "other agents get numbers, not prompts");

  // Numbers only: the agent-written cards are left out and the summary is last.
  let out = s.run(["wrapped", "render", "--year", "2026", "--no-png", "--json"]);
  assert.equal(out.status, 0, out.stderr);
  let res = JSON.parse(out.stdout);
  assert.ok(!res.cards.includes("soulmate"));
  assert.equal(res.cards.at(-1), "summary");
  assert.deepEqual(res.missingPersona, ["alterEgo", "soulmate"]);
  assert.ok(res.cards.includes("honeytrap"), "the honeytrap card has a counted fallback");
  // Cards go to a folder people can find (Downloads, or home when there is none), not ~/.switchboard.
  assert.equal(path.basename(path.dirname(res.page)), "Switchboard Wrapped 2026");
  assert.equal(path.dirname(path.dirname(res.page)), s.home);
  assert.match(res.pageUrl, /^file:\/\/.*Switchboard%20Wrapped%202026\/index\.html$/);

  // With the agent's persona, every card is there, and swears are shown as typed.
  fs.writeFileSync(path.join(dir, "persona.json"), JSON.stringify({
    alterEgo: { movie: "Nick Fury", movieWhy: "Assembles agents." },
    soulmate: { headline: "The 1 AM design engineer", description: "Hates gradients." },
    honeytrap: { odds: 40, verdict: "Medium." },
    aiVerdict: { quotes: [{ agent: "Codex", quote: "You called my code shit." }] },
    extraCards: [{ question: "Typo of the year", answer: "contunue" }],
  }));
  out = s.run(["wrapped", "render", "--year", "2026", "--no-png", "--json", "--handle", "@me"]);
  res = JSON.parse(out.stdout);
  for (const id of ["top-agents", "hours", "alter-ego", "soulmate", "honeytrap", "ai-verdict", "extra-1", "summary"]) assert.ok(res.cards.includes(id), id);
  const html = fs.readFileSync(res.page, "utf8");
  assert.match(html, /Nick Fury/);
  assert.match(html, /my code shit/);
  assert.doesNotMatch(html, /Made on my own machine/);
  assert.match(html, /npx switchboard-pro wrapped/);
  assert.match(html, /@me/);
  assert.doesNotMatch(html, /invoice CSV/i, "prompts do not leak onto cards except the chosen quotes");
});

test("cards fall back to numbers when the persona is empty", () => {
  const stats = {
    window: { title: "2026" }, totals: { prompts: 10, hours: 2, activeDays: 3, agentRunHours: 1 },
    agents: [{ name: "codex", label: "Codex", prompts: 10, hours: 2, sessions: 1 }], models: [],
    time: { hours: Array(24).fill(1), grid: Array.from({ length: 7 }, () => Array(24).fill(0)), peakHour: 0, nightShare: 0.5, chronotype: "Night owl", favoriteDay: "Monday", streak: { n: 2 } },
    marathon: { longestRun: null, parallel: { n: 1 } }, phrasing: { catchphrases: [], nags: [], level: "Vibe Coder", craftScore: 20 },
    mood: { abuse: [], abuseTotal: 0, abusePrompts: 0, thanks: 0, petNames: [], kindness: 0, survival: 62 }, projects: [], shipped: { commits: 0 }, honeytrap: { score: 10, topics: [] },
  };
  const cards = buildCards(stats, {});
  assert.deepEqual(cards.map((c) => c.id), ["top-agents", "hours", "rage", "ai-verdict", "honeytrap", "summary"]);
  assert.match(cards.find((c) => c.id === "honeytrap").body, /Nobody is flying out/, "low odds get roasted");
  assert.equal(cards.find((c) => c.id === "rage").answer, "Nothing. Ever.");
  const html = pageHtml(stats, cards);
  assert.match(html, /1 of 6/);
  assert.match(html, /Your Switchboard Wrapped 2026/);

});

test("telemetry is off without a counter address and can be turned off", () => {
  const s = sandbox();
  const env = { CI: "", DO_NOT_TRACK: "" };
  let r = s.run(["telemetry"], { env });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /no counter address, so nothing is sent/);
  r = s.run(["telemetry", "off"], { env });
  assert.match(r.stdout, /off \(turned off with telemetry off\)/);
  r = s.run(["telemetry", "status"], { env: { ...env, CI: "true" } });
  assert.match(r.stdout, /off \(running in CI\)/);
  r = s.run(["telemetry", "status"], { env: { ...env, DO_NOT_TRACK: "1" } });
  assert.match(r.stdout, /off \(DO_NOT_TRACK is set\)/);
});
