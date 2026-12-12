// sw wrapped: a year-in-review of how someone works with coding agents, like
// Spotify Wrapped, made on their own machine.
//
//   scan (default)  read every chat, count everything (no model is called), and
//                   write stats.json, a brief for the agent, and a small
//                   redacted sample of prompts for its creative read.
//   render          stats.json + persona.json (written by the agent) -> share
//                   cards: one HTML page, and PNGs when Chrome is installed.
//   open            open the cards page.
//
// The split keeps token use small: the agent reads a few thousand words of
// sample and numbers, never the year's chats.

import fs from "node:fs";
import { pathToFileURL } from "node:url";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { SB_HOME } from "./config.mjs";
import { agent as getAgent, allAgents, agentNames } from "./agents/index.mjs";
import { die, usage, parseArgs, readJSON, writeJSON, readOptionalText, tilde, which, exists, home, CLI } from "./util.mjs";
import { bold, dim, cyan } from "./ui.mjs";
import { scan, sample, windowFor, prettyModel } from "./wrapped-stats.mjs";
import { buildCards, pageHtml, duration, money, compact } from "./wrapped-cards.mjs";
import { usageScan } from "./wrapped-usage.mjs";
import { ping } from "./telemetry.mjs";

const SPEC = {
  year: "value", since: "value", until: "value", "all-time": "bool", agent: "value", out: "value",
  sample: "value", reshuffle: "bool", soulmate: "value", json: "bool", handle: "value", "no-png": "bool", open: "bool", quiet: "bool", "no-usage": "bool",
};

const SOULMATE = {
  girlfriend: "If you had a girlfriend who codes, who would she be?",
  boyfriend: "If you had a boyfriend who codes, who would he be?",
  partner: "If you dated someone who codes, who would it be?",
};

// Working files (stats, brief, sample, persona) stay in ~/.switchboard; the
// cards go where people look for things they just made: Downloads.
function dirFor(o, win) {
  return path.join(SB_HOME, "wrapped", win.label);
}

export function downloadsDir() {
  if (process.platform === "linux") {
    // XDG_DOWNLOAD_DIR="$HOME/Downloads" in ~/.config/user-dirs.dirs, if the desktop set one.
    const m = /^XDG_DOWNLOAD_DIR="?([^"\n]+)"?/m.exec(readOptionalText(home(".config", "user-dirs.dirs")));
    if (m) {
      const p = m[1].replace(/^\$HOME/, home());
      if (exists(p)) return p;
    }
  }
  const d = home("Downloads");
  return exists(d) ? d : home();
}

export function cardsDirFor(o, win) {
  return path.resolve(o.out || path.join(downloadsDir(), `Switchboard Wrapped ${win.label === "all-time" ? "all time" : win.label}`));
}

const fileUrl = (p) => pathToFileURL(p).href;
// A terminal hyperlink (OSC 8): clickable in iTerm2, Terminal, VS Code, Windows Terminal, most Linux terminals.
const link = (url, text) => (process.stdout.isTTY ? `\x1b]8;;${url}\x1b\\${text}\x1b]8;;\x1b\\` : url);

const hourName = (h) => (h === 0 ? "midnight" : h === 12 ? "noon" : h < 12 ? `${h} AM` : `${h - 12} PM`);
const pct = (x) => `${Math.round((x || 0) * 100)}%`;
const n = (x) => Number(x || 0).toLocaleString("en-US");

// The numbers as plain text, for the agent's brief and for asking other agents.
// quotes: false leaves out every line of the person's own prompts, for briefs
// that go to other agents' servers.
export function digest(stats, { quotes = true } = {}) {
  const T = stats.totals;
  const tm = stats.time;
  const ph = stats.phrasing;
  const md = stats.mood;
  const mr = stats.marathon;
  const L = [];
  L.push(`Period: ${stats.window.title} (time zone ${stats.timeZone}).`);
  L.push(`Chats: ${n(T.sessions)} (${n(T.automatedSessions)} automated). Prompts typed: ${n(T.prompts)}. Active days: ${T.activeDays}. Hours with an agent: ${n(T.hours)}; hours agents worked between prompts: ${n(T.agentRunHours)}.`);
  const U = stats.usage;
  if (U?.total?.tokens) {
    L.push(`Tokens processed (input, cache reads, cache writes and output): ${compact(U.total.tokens)} across ${n(U.total.calls)} model calls; ${compact(U.total.cacheRead)} read from cache, ${compact(U.total.output)} written by the models. At API prices that is ${money(U.total.cost)} (an estimate, not what plans charged); caching saved ${money(U.total.savings)}. By agent: ${U.agents.map((a) => `${a.label} ${money(a.cost)} / ${compact(a.tokens)}`).join("; ")}. Priciest day: ${U.priciestDay ? `${money(U.priciestDay.cost)} on ${U.priciestDay.day}` : "-"}. Top model by cost: ${U.models[0] ? `${prettyModel(U.models[0].id) || U.models[0].id} ${money(U.models[0].cost)}` : "-"}.${U.notSet?.length ? ` Not counted: ${U.notSet.map((x) => x.agent).join(", ")}.` : ""}`);
  }
  L.push(`Agents by prompts: ${stats.agents.map((a) => `${a.label} ${n(a.prompts)} prompts / ${a.hours} h / ${a.sessions} chats`).join("; ")}.`);
  if (stats.models.length) L.push(`Models by prompts: ${stats.models.map((m) => `${m.name} ${pct(m.share)}`).join(", ")}.`);
  L.push(`Peak hour ${hourName(tm.peakHour)}; ${pct(tm.nightShare)} of prompts between 10 PM and 5 AM, ${pct(tm.earlyShare)} between 5 and 9 AM (${tm.chronotype}). Favorite day ${tm.favoriteDay}. Longest streak ${tm.streak?.n || 0} days. Busiest day ${tm.busiestDay ? `${tm.busiestDay.day} with ${tm.busiestDay.prompts} prompts` : "-"}.`);
  if (mr.longestRun) L.push(`Longest agent run: ${duration(mr.longestRun.ms)} by ${mr.longestRun.agent}${mr.longestRun.project ? ` on ${mr.longestRun.project}` : ""} (${mr.longestRun.day}, ${mr.longestRun.tools} tool calls)${quotes ? `, started by: "${mr.longestRun.prompt}"` : ""}.`);
  if (mr.longestSession) L.push(`Longest chat: ${duration(mr.longestSession.ms)} active${quotes ? `, "${mr.longestSession.title}"` : ""} (${mr.longestSession.agent}, ${mr.longestSession.day}).`);
  if (mr.parallel?.n) L.push(`Most agents running at once: ${mr.parallel.n} (${mr.parallel.day}, around ${hourName(mr.parallel.hour)}).`);
  L.push(`Prompt style: median ${ph.medianWords} words; ${pct(ph.longPromptShare)} are 40+ words; ${pct(ph.anchoredShare)} name files, code or errors. Plan steps used: ${T.planSteps}. Sub-agents started: ${T.subagents}. Times they stopped an agent mid-task: ${T.interrupts}. Prompt craft score (counted): ${ph.craftScore}/100, which maps to "${ph.level}".`);
  if (ph.catchphrases.length) L.push(`Most repeated short prompts: ${ph.catchphrases.slice(0, 8).map((c) => `"${c.text}" ×${c.n}`).join(", ")}.`);
  if (ph.nags.length) L.push(`Nagging phrases (prompts containing): ${ph.nags.map((x) => `"${x.label}" ×${x.n}`).join(", ")}. ${pct(ph.nagShare)} of prompts nag.`);
  if (ph.slashCommands.length) L.push(`Slash commands: ${ph.slashCommands.map((x) => `${x.cmd} ×${x.n}`).join(", ")}.`);
  L.push(`Swearing: ${n(md.abuseTotal)} swears in ${n(md.abusePrompts)} prompts (${pct(md.abuseShare)}); top: ${md.abuse.map((a) => `${a.word} ×${a.n}`).join(", ") || "none"}. ALL-CAPS prompts: ${md.capsPrompts}.`);
  L.push(`Politeness: ${n(md.polite)} polite prompts (${pct(md.kindness)}), "thanks" ${md.thanks} times. Pet names for the agent: ${md.petNames.map((p) => `${p.name} ×${p.n}`).join(", ") || "none"}. Counted survival odds: ${md.survival}%.`);
  if (md.crashOut && quotes) L.push(`Biggest crash-out (${md.crashOut.day}, ${md.crashOut.agent}): "${md.crashOut.text}"`);
  L.push(`Tools: ${n(T.toolCalls)} tool calls, ${n(T.shellCommands)} shell commands (top: ${stats.craft.topShell.map((x) => x.cmd).join(", ")}), ${n(T.edits)} edits to ${n(T.filesEdited)} files${stats.craft.mostEditedFile ? ` (most edited: ${stats.craft.mostEditedFile.file}, ${stats.craft.mostEditedFile.n} times)` : ""}, ${n(T.webLookups)} web lookups. Errors: ${T.errors}; usage limits hit: ${T.rateLimits}.`);
  if (stats.craft.languages.length) L.push(`Languages edited: ${stats.craft.languages.map((x) => x.lang).join(", ")}.`);
  if (stats.craft.mcp.length) L.push(`Connectors used most: ${stats.craft.mcp.map((x) => x.server).join(", ")}.`);
  L.push(`Shipped (their own git commits in the period, in the top projects): ${n(stats.shipped.commits)} commits, +${n(stats.shipped.added)} / -${n(stats.shipped.removed)} lines.`);
  if (stats.typos?.top?.length) L.push(`Typos (words their agents almost never write, one keystroke from one they do): ${n(stats.typos.total)} in all; top: ${stats.typos.top.map((t) => `"${t.typo}" for "${t.meant}" ×${t.n}`).join(", ")}.`);
  const cr = stats.craft;
  if (cr.skills?.length || cr.plugins?.length) L.push(`Skills used most: ${(cr.skills || []).map((x) => `${x.skill} ×${x.n}`).join(", ") || "none"}. Plugins: ${(cr.plugins || []).map((x) => `${x.plugin} ×${x.n}`).join(", ") || "none"}.`);
  L.push(`Topics that would interest a spy (prompts mentioning): ${stats.honeytrap.topics.map((t) => `${t.topic} ×${t.n}`).join(", ") || "none"}. Counted honeytrap score: ${stats.honeytrap.score}/100.`);
  if (tm.first && quotes) L.push(`First prompt of the period (${tm.first.day}, ${tm.first.agent}): "${tm.first.text}"`);
  return L.join("\n");
}

function projectsText(stats) {
  return stats.projects
    .map((p) => `- ${p.name}: ${p.hours} h, ${p.prompts} prompts, ${p.sessions} chats, agents ${p.agents.join(", ")}${p.git ? `, ${p.git.commits} commits +${n(p.git.added)} lines` : ""}, ${p.first || "?"} to ${p.last || "?"}${p.about ? `. About: ${p.about}` : ""}`)
    .join("\n");
}

function sampleText(s) {
  const line = (p) => `- [${p.agent}, ${p.day || "?"}${p.hour != null ? ` ${String(p.hour).padStart(2, "0")}h` : ""}${p.project ? `, ${p.project}` : ""}, ${p.words} words] ${p.text}`;
  return [
    `### Random prompts (${s.random.length}, spread across agents)`,
    ...s.random.map(line),
    `\n### Angriest prompts`,
    ...(s.angriest.length ? s.angriest.map(line) : ["(none)"]),
    `\n### Kindest prompts`,
    ...(s.kindest.length ? s.kindest.map(line) : ["(none)"]),
  ].join("\n");
}

export const PERSONA_SHAPE = `{
  "archetype":   { "title": "≤ 26 chars, e.g. The 2 AM Architect", "line": "one sentence on how they work" },
  "level":       { "title": "beginner to expert, judged from how detailed and precise their prompts are", "line": "why" },
  "alterEgo":    { "movie": "a well-known film or TV character", "movieWhy": "≤ 150 chars", "cartoon": "a cartoon or anime character, ≤ 18 chars", "cartoonWhy": "≤ 70 chars", "myth": "a figure from any mythology (Zeus, Thor, Arjuna, Indra...), ≤ 14 chars", "mythWhy": "≤ 70 chars", "animal": "their spirit animal, ≤ 14 chars", "animalWhy": "≤ 70 chars" },
  "bestProject": { "repo": "exact name from the projects list", "title": "≤ 22 chars display name", "why": "≤ 140 chars" },
  "specialMention": { "repo": "the runner-up, exact name from the projects list", "title": "≤ 22 chars", "why": "≤ 80 chars" },
  "soulmate":    { "question": "keep the question given below", "headline": "≤ 24 chars, a fictional archetype, never a real person", "description": "≤ 160 chars", "company": "kind of company or a real well-known company", "stack": "...", "greenFlag": "...", "redFlag": "...", "meetCute": "how they would meet" },
  "honeytrap":   { "odds": 0, "verdict": "≤ 160 chars: hype if odds ≥ 60, roast if < 40", "roast": "≤ 110 chars, always: a developer joke that cuts them down to size whatever the odds, e.g. 'Calm down, junior. You are not Jensen Huang.'", "secrets": "what a spy agency would be after, ≤ 60 chars", "weakSpot": "their exploitable habit, ≤ 60 chars" },
  "aiVerdict":   { "survival": 0, "headline": "≤ 150 chars: will the machines spare them", "quotes": [ { "agent": "Codex", "quote": "≤ 160 chars, that agent's own words if you asked it" } ] },
  "rage":        { "comment": "≤ 150 chars about how they swear and crash out" },
  "catchphrase": { "comment": "≤ 150 chars" },
  "captions":    { "cost": "≤ 150 chars, a flex about what their tokens would have cost at API prices", "tokens": "≤ 150 chars, a flex about how many tokens they burned", "topAgents": "≤ 150 chars", "hours": "≤ 150 chars", "longestRun": "≤ 150 chars", "typos": "≤ 150 chars, about the ranked typos" },
  "coach":       { "strengths": ["3 items"], "weaknesses": ["3 items, honest"], "tips": ["3 concrete habits to try"] },
  "extraCards":  [ { "question": "...", "answer": "≤ 24 chars", "body": "≤ 160 chars", "facts": { "label": "value" } } ]
}`;

function brief({ stats, smp, dir, cardsDir, soulmateQ, askable }) {
  const persona = path.join(dir, "persona.json");
  const page = path.join(cardsDir, "index.html");
  const ask = path.join(dir, "ask-agents.md");
  return `# Switchboard Wrapped ${stats.window.title}: the agent's part

You are writing the creative half of this person's Switchboard Wrapped: share cards like Spotify
Wrapped, about how they work with coding agents. Switchboard has already counted everything on this
machine (below). Read the numbers, the projects and the prompt sample, then:

1. Write ${persona} as JSON in the shape at the end. Every field is optional; a card whose fields are
   missing falls back to plain numbers or is left out.
2. Optional, and it spends a little of each agent's usage: ask the other coding agents what they
   think of this person. ${askable.length ? `Their CLIs here: ${askable.join(", ")}. For each (at most three), run
   \`${CLI} run <agent> --mode ask --wait --name wrapped-verdict --prompt-file ${ask}\` and put
   each reply, shortened to 160 characters if needed, in aiVerdict.quotes with that agent's name.
   You are an agent too: add your own quote.` : "No other agent CLI was found, so write only your own quote."}
3. Run \`${CLI} wrapped render\`, then look at the PNGs in ${cardsDir} and fix any card that reads
   badly (too long, flat, or wrong) by editing persona.json and rendering again.
4. Give the person clickable links, exactly like this, so they never hunt for the files:
   [Open your cards](${fileUrl(page)}) and [the folder with the PNGs](${fileUrl(cardsDir)}).
   Tell them to read each card before posting, and offer
   more cards (see extraCards) such as: their coding villain origin story, their tech-stack zodiac
   sign, the HR complaint their agent would file, their year as a film trailer, their red flags as a
   coworker. Then give the coach notes in a few lines.

## How to write it

- Funny and specific, an affectionate roast. Every line must come from something in the numbers or
  the prompts below. No line that would fit anyone.
- Short. People read these on a phone. Respect the character limits in the shape.
- Never put secrets, other people's names, client or customer names, emails, or private company
  details on a card. Project names are fine. The sample is already redacted; keep it that way.
- No slurs, nothing about looks, body, ethnicity, religion or caste. Keep the dating and spy cards
  playful and safe for work.
- The soulmate is a fictional archetype, never a real person. The honeytrap card asks "Will you end
  up like Jensen Huang?": the joke is whether their work looks valuable enough for a spy agency to
  send someone charming. Hype them when the odds are 60 or more (their work is worth stealing),
  roast them under 40 (nobody is flying out for this). Say nothing about Jensen Huang himself, name
  no country, and accuse no real person.
- Swears are shown as typed, not starred out. Still no slurs.
- Level: judge from the prompts. Short, vague prompts with lots of "fix it" point to a beginner;
  detailed prompts with files, constraints and acceptance checks point to an expert. Use the
  counted craft score as a starting point.
- Read nothing else from their chats. This file is enough, and it keeps the cost low.
- Use plain words for a global reader.

The soulmate question to keep: "${soulmateQ}"

## The numbers

${digest(stats)}

## Projects (most time first)

${projectsText(stats) || "(none found)"}

## Prompt sample (redacted, clipped; seed ${smp.seed})

${sampleText(smp)}

## persona.json shape

${PERSONA_SHAPE}
`;
}

function askBrief(stats) {
  return `You have worked with this person as one of their coding agents this year. Below are
numbers about how they work with coding agents, counted on their machine. Based on these numbers and
your own experience of people like this, say in one or two sentences what you honestly think of
working with them, in the first person, as yourself. Be funny, specific and fair; roast them a little
if the numbers earn it (swearing, nagging, 2 AM prompts), and credit what is good. Under 160
characters. Reply with only the sentence: no preamble, no quotes around it, no files, no tools.

${digest(stats, { quotes: false })}
`;
}

function terminalSummary(stats, ms) {
  const T = stats.totals;
  const tm = stats.time;
  const a = stats.agents[0];
  const sw = stats.mood.abuse[0];
  const U = stats.usage;
  const rows = [
    ...(U?.total?.tokens ? [["API cost", `${money(U.total.cost)} at API prices (${U.pricing})`], ["Tokens", `${compact(U.total.tokens)} burned, ${compact(U.total.output)} written by the models`]] : []),
    ["Top agent", a ? `${a.label} (${pct(a.prompts / Math.max(1, T.prompts))} of ${n(T.prompts)} prompts)` : "-"],
    ["Hours", `${n(Math.round(T.hours))} on the line, peak hour ${hourName(tm.peakHour)} (${tm.chronotype.toLowerCase()})`],
    ["Longest run", stats.marathon.longestRun ? `${duration(stats.marathon.longestRun.ms)} (${stats.marathon.longestRun.agent}${stats.marathon.longestRun.project ? `, ${stats.marathon.longestRun.project}` : ""})` : "-"],
    ["Catchphrase", stats.phrasing.catchphrases[0] ? `"${stats.phrasing.catchphrases[0].text}" ×${stats.phrasing.catchphrases[0].n}` : "-"],
    ["Swears", sw ? `${n(stats.mood.abuseTotal)} (top: ${sw.shown})` : "none"],
    ["Survival odds", `${stats.mood.survival}% in the AI uprising`],
    ["Shipped", `${n(stats.shipped.commits)} commits, +${n(stats.shipped.added)} lines`],
  ];
  return `${bold(`Switchboard Wrapped ${stats.window.title}`)} ${dim(`(${n(T.sessions)} chats from ${stats.agents.length} agents, ${(ms / 1000).toFixed(1)}s, no model calls)`)}\n\n${rows.map(([k, v]) => `  ${k.padEnd(14)} ${v}`).join("\n")}`;
}

// ------------------------------------------------------------------ scan

async function cmdScan(o) {
  let win;
  try {
    win = windowFor({ year: o.year, since: o.since, until: o.until, allTime: o["all-time"] });
  } catch (e) {
    usage(e.message);
  }
  const agents = o.agent ? o.agent.split(",").map((x) => getAgent(x.trim()) || die(`unknown agent "${x}"; one of: ${agentNames().join(", ")}`)) : allAgents();
  const dir = dirFor(o, win);
  const soulmate = o.soulmate || "partner";
  if (!SOULMATE[soulmate]) usage(`--soulmate is one of: ${Object.keys(SOULMATE).join(", ")}`);
  const t0 = Date.now();
  const tty = process.stderr.isTTY && !o.json && !o.quiet;
  const { stats, prompts, skipped } = await scan({ window: win, agents, onProgress: (l) => tty && process.stderr.write(`\r${dim(`reading ${l} chats…`)}\x1b[K`) });
  // Tokens and their API cost, for the cost and tokens cards. Fetches the public
  // price list once a day; nothing about the person is sent.
  if (!o["no-usage"]) {
    if (tty) process.stderr.write(`\r${dim("counting tokens…")}\x1b[K`);
    try {
      stats.usage = await usageScan({ window: win, agents });
    } catch (e) {
      skipped.push(`token usage: ${e.message}`);
    }
  }
  if (tty) process.stderr.write("\r\x1b[K");
  if (!stats.totals.prompts) die(`no prompts found for ${win.title}. Run ${CLI} doctor to see which agents and chat stores were found${o.year ? "" : ", or try --all-time"}.`);

  fs.mkdirSync(dir, { recursive: true });
  const prev = readJSON(path.join(dir, "sample.json"));
  const seed = !o.reshuffle && prev?.seed ? prev.seed : Date.now() % 2147483647;
  const smp = sample(prompts, { n: Number(o.sample || 120), seed });
  const askable = agents.filter((a) => a.name !== "claude" || !process.env.CLAUDECODE).filter((a) => stats.agents.some((x) => x.name === a.name) && a.bin()).map((a) => a.name);
  writeJSON(path.join(dir, "stats.json"), stats);
  writeJSON(path.join(dir, "sample.json"), smp);
  fs.writeFileSync(path.join(dir, "brief.md"), brief({ stats, smp, dir, cardsDir: cardsDirFor(o, win), soulmateQ: SOULMATE[soulmate], askable }));
  fs.writeFileSync(path.join(dir, "ask-agents.md"), askBrief(stats));

  if (o.json) return console.log(JSON.stringify({ dir, stats, skipped }, null, 2));
  if (!o.quiet) {
    console.log(terminalSummary(stats, Date.now() - t0));
    for (const s of skipped) console.log(dim(`(could not read ${s})`));
    for (const x of stats.usage?.notSet || []) console.log(dim(`(tokens and cost: ${x.agent} not counted; ${x.why})`));
    for (const x of stats.usage?.failed || []) console.log(dim(`(tokens and cost: could not read ${x.agent}: ${x.why})`));
    console.log(`\nNumbers and the brief: ${cyan(tilde(dir))}\nCards will go to: ${cyan(link(fileUrl(cardsDirFor(o, win)), cardsDirFor(o, win)))}`);
    console.log(`\nNext, for the fun cards (alter ego, coding soulmate, honeytrap odds, what your agents think):
  ${bold("Inside a coding agent:")} it reads ${tilde(path.join(dir, "brief.md"))}, writes persona.json, then runs ${CLI} wrapped render.
  ${bold("From this terminal:")} ask any agent "make my switchboard wrapped", or run ${CLI} wrapped render for the number cards only.`);
  }
  return dir;
}

// ---------------------------------------------------------------- render

export function findChrome() {
  if (process.env.SWITCHBOARD_CHROME) return process.env.SWITCHBOARD_CHROME;
  if (process.platform === "darwin") {
    for (const app of ["Google Chrome", "Chromium", "Microsoft Edge", "Brave Browser", "Google Chrome Canary"])
      for (const root of ["/Applications", home("Applications")]) {
        const p = path.join(root, `${app}.app`, "Contents", "MacOS", app);
        if (exists(p)) return p;
      }
  }
  if (process.platform === "win32") {
    for (const base of [process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA].filter(Boolean))
      for (const rel of ["Google\\Chrome\\Application\\chrome.exe", "Microsoft\\Edge\\Application\\msedge.exe"]) {
        const p = path.join(base, rel);
        if (exists(p)) return p;
      }
  }
  for (const b of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge"]) {
    const p = which(b);
    if (p) return p;
  }
  return null;
}

function screenshot(chrome, url, png) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "sw-wrapped-"));
  try {
    const r = spawnSync(
      chrome,
      ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--no-default-browser-check", "--mute-audio", `--user-data-dir=${profile}`,
        "--force-device-scale-factor=1", "--window-size=1080,1350", "--virtual-time-budget=6000", `--screenshot=${png}`, url],
      { encoding: "utf8", timeout: 60000 },
    );
    return r.status === 0 && exists(png);
  } finally {
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

async function cmdRender(o) {
  let win;
  try {
    win = windowFor({ year: o.year, since: o.since, until: o.until, allTime: o["all-time"] });
  } catch (e) {
    usage(e.message);
  }
  const dir = dirFor(o, win);
  const stats = readJSON(path.join(dir, "stats.json"));
  if (!stats) die(`no scan in ${tilde(dir)} yet. Run: ${CLI} wrapped`);
  const personaFile = path.join(dir, "persona.json");
  let persona = {};
  if (exists(personaFile)) {
    try {
      persona = JSON.parse(fs.readFileSync(personaFile, "utf8"));
    } catch (e) {
      die(`${tilde(personaFile)} is not valid JSON: ${e.message}`);
    }
  }
  const cards = buildCards(stats, persona);
  const out = cardsDirFor(o, win);
  fs.mkdirSync(out, { recursive: true });
  const page = path.join(out, "index.html");
  const handle = o.handle || persona.handle || "";
  fs.writeFileSync(page, pageHtml(stats, cards, persona, { handle }));

  const pngs = [];
  const chrome = o["no-png"] ? null : findChrome();
  if (chrome) {
    // Only our own numbered PNGs from an earlier render are removed.
    for (const f of fs.readdirSync(out)) if (/^\d\d-[a-z0-9-]+\.png$/.test(f)) fs.rmSync(path.join(out, f), { force: true });
    const url = fileUrl(page);
    const tty = process.stderr.isTTY && !o.quiet;
    for (let i = 0; i < cards.length; i++) {
      const name = `${String(i + 1).padStart(2, "0")}-${cards[i].id}.png`;
      if (tty) process.stderr.write(`\r${dim(`rendering card ${i + 1} of ${cards.length}…`)}\x1b[K`);
      if (screenshot(chrome, `${url}?only=${i + 1}`, path.join(out, name))) pngs.push(name);
    }
    if (tty) process.stderr.write("\r\x1b[K");
    fs.writeFileSync(page, pageHtml(stats, cards, persona, { handle, pngs }));
  }
  await ping("wrapped");

  const missing = ["alterEgo", "soulmate"].filter((k) => !persona[k]);
  if (o.json)
    return console.log(JSON.stringify({ folder: out, page, folderUrl: fileUrl(out), pageUrl: fileUrl(page), cards: cards.map((c) => c.id), pngs: pngs.map((p) => path.join(out, p)), missingPersona: missing }, null, 2));
  console.log(`${bold(`${cards.length} cards`)} for ${stats.window.title}, saved in your ${path.dirname(out) === downloadsDir() ? "Downloads folder" : "folder"}:`);
  console.log(`  Folder  ${cyan(link(fileUrl(out), out))}`);
  console.log(`  Page    ${cyan(link(fileUrl(page), fileUrl(page)))}`);
  if (!pngs.length && !o["no-png"]) console.log(dim("No Chrome, Edge or Chromium found, so no PNGs: open the page and screenshot the cards, or set SWITCHBOARD_CHROME to a Chromium-based browser."));
  if (missing.length) console.log(dim(`Left out until an agent writes persona.json: ${missing.join(", ")}. Ask your agent: "make my switchboard wrapped".`));
  console.log(dim("Read each card before you post it: quotes come from your own prompts."));
  // In a terminal, show the folder; an agent passes the links on instead.
  if (o.open || (process.stdout.isTTY && !o.quiet)) openFile(pngs.length ? out : page);
}

function openFile(p) {
  const opener = process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open";
  spawnSync(opener, [p], { stdio: "ignore" });
}

export async function cmdWrapped(argv) {
  const sub = ["scan", "render", "open", "path"].includes(argv[0]) ? argv[0] : "scan";
  const rest = sub === argv[0] ? argv.slice(1) : argv;
  const o = parseArgs(rest, SPEC);
  if (o._.length) usage(`unexpected "${o._.join(" ")}". Usage: ${CLI} wrapped [scan|render|open|path] [options]`);
  if (sub === "render") return cmdRender(o);
  const win = windowFor({ year: o.year, since: o.since, until: o.until, allTime: o["all-time"] });
  if (sub === "path") return console.log(cardsDirFor(o, win));
  if (sub === "open") {
    const page = path.join(cardsDirFor(o, win), "index.html");
    if (!exists(page)) die(`no cards yet. Run: ${CLI} wrapped, then ${CLI} wrapped render`);
    return openFile(page);
  }
  return cmdScan(o);
}

export { prettyModel };
