// Share cards for Switchboard Wrapped: one HTML page that is both the gallery
// (all cards, plus the private coach notes) and, with ?only=<n>, a single card
// at full size for a headless browser to screenshot.
//
// The look borrows from a telephone exchange, which is what a switchboard was:
// indicator lamps that light when a line is busy, and patch cords between jacks.


import { readFileSync } from "node:fs";
import { illustration } from "./wrapped/art.mjs";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const n = (x) => Number(x || 0).toLocaleString("en-US");
const pct = (x) => `${Math.round((x || 0) * 100)}%`;

const paper = "#FFF9E9";
const ink = "#171421";
export const THEMES = {
  blue: { bg: "#2944D9", fg: paper, accent: "#FFCB43" },
  bakelite: { bg: "#201B3D", fg: paper, accent: "#FFD454" },
  amber: { bg: "#FFD04B", fg: ink, accent: "#FE5739" },
  lilac: { bg: "#D4CAFF", fg: "#232187", accent: "#FF68A3" },
  red: { bg: "#FF573D", fg: ink, accent: "#FFD84F" },
  green: { bg: "#68E3B4", fg: "#0F2823", accent: "#3251E2" },
  pink: { bg: "#FF95C0", fg: "#41152D", accent: "#FA452E" },
  spy: { bg: "#201824", fg: paper, accent: "#FF654B" },
  night: { bg: "#14256D", fg: paper, accent: "#FFCF4D" },
  hero: { bg: "#2737AA", fg: paper, accent: "#FFCF4D", highlight: "#FFCF4D" },
  trophy: { bg: "#FFE7CB", fg: "#332068", accent: "#FF7845", highlight: "#AA3211" },
  lime: { bg: "#DAF578", fg: ink, accent: "#9274FF" },
};

const hourName = (h) => (h === 0 ? "midnight" : h === 12 ? "noon" : h < 12 ? `${h} AM` : `${h - 12} PM`);
export function duration(ms) {
  const m = Math.round((ms || 0) / 60000);
  const h = Math.floor(m / 60);
  return h ? `${h}h ${String(m % 60).padStart(2, "0")}m` : `${m}m`;
}

// --------------------------------------------------------------- pieces

function lamps(values, { lit = (v) => v > 0, glow = () => 1, label = () => "", size = 30 } = {}) {
  return `<div class="lamps">${values
    .map((v, i) => {
      const on = lit(v, i);
      const g = on ? Math.max(0.2, Math.min(1, Math.sqrt(glow(v, i)))) : 0;
      return `<span class="lamp${on ? " on" : ""}" style="--g:${g.toFixed(2)};--s:${size}px" title="${esc(label(v, i))}"></span>`;
    })
    .join("")}</div>`;
}

// The day as two rows of twelve lamps, AM over PM, each as bright as that hour was busy.
function clock(hours) {
  const max = Math.max(1, ...hours);
  const row = (from, name) =>
    `<div class="row"><span class="lbl">${name}</span>${lamps(hours.slice(from, from + 12), { glow: (v) => v / max, label: (v, i) => `${hourName(from + i)}: ${v} prompts`, size: 56 })}</div>`;
  const ticks = Array.from({ length: 12 }, (_, i) => `<span>${[0, 3, 6, 9, 11].includes(i) ? (i || 12) : ""}</span>`).join("");
  return `<div class="clock">${row(0, "AM")}${row(12, "PM")}<div class="row ticks"><span class="lbl"></span><div class="lamps">${ticks}</div></div></div>`;
}

function meter(value, total = 10) {
  const on = Math.round((value / 100) * total);
  return lamps(Array.from({ length: total }, (_, i) => i < on), { lit: (v) => v, size: 54 });
}

function cords(rows, { wide = false, tight = false } = {}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return `<ol class="cords${wide ? " wide" : ""}${tight ? " tight" : ""}">${rows
    .map(
      (r, i) => `<li><span class="rank">${i + 1}</span><span class="who">${esc(r.label)}</span><span class="cord"><i style="width:${Math.max(4, (r.value / max) * 100).toFixed(1)}%"></i></span><span class="val">${esc(r.shown)}</span></li>`,
    )
    .join("")}</ol>`;
}

function facts(rows, cls = "") {
  return `<dl class="facts${cls ? ` ${cls}` : ""}">${rows
    .filter(([, v]) => v != null && v !== "")
    .map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`)
    .join("")}</dl>`;
}

// One lamp per day of the period, a column per week, brighter on busier days.
function yearMap(stats) {
  const daily = stats.time.daily || {};
  const since = new Date(stats.window.since);
  const until = new Date(Math.min(Date.now(), new Date(stats.window.until).getTime()));
  const start = new Date(since.getFullYear(), since.getMonth(), since.getDate());
  start.setDate(start.getDate() - start.getDay());
  const max = Math.max(1, ...Object.values(daily));
  const cols = [];
  const labels = [];
  for (let d = new Date(start), w = 0; d < until && w < 60; w++) {
    const col = [];
    for (let i = 0; i < 7; i++, d.setDate(d.getDate() + 1)) {
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const v = d >= since && d < until ? daily[key] || 0 : -1;
      if (d.getDate() === 1 && v >= 0) labels.push([w, d.toLocaleString("en-US", { month: "short" })]);
      col.push(v < 0 ? `<i class="x"></i>` : `<i class="${v ? "on" : ""}" style="--g:${v ? Math.max(0.25, Math.sqrt(v / max)).toFixed(2) : 0}" title="${key}: ${v} prompts"></i>`);
    }
    cols.push(`<span>${col.join("")}</span>`);
  }
  const cap = stats.window.label === "all-time" ? "your coding journey" : `your coding journey in ${stats.window.title}`;
  return `<figure class="year"><figcaption>Heat map of ${esc(cap)}: one lamp per day, brighter on days with more prompts</figcaption><div class="weeks" style="--w:${cols.length}">${cols.join("")}</div><div class="months" style="--w:${cols.length}">${labels.map(([w, m]) => `<b style="grid-column:${w + 1}">${m}</b>`).join("")}</div></figure>`;
}

function card({ id, theme, question, answer, answerMax = 230, body, panel = "", note = "" }) {
  return { id, theme, question, answer, answerMax, body, panel, note };
}

// ---------------------------------------------------------------- cards

// persona: what the agent wrote (any field may be missing; each card falls back
// to plain numbers, and the cards that only an agent can write are left out).
export function buildCards(stats, persona = {}) {
  const P = persona || {};
  const T = stats.totals;
  const out = [];
  const agents = stats.agents.filter((a) => a.prompts > 0);

  // 1. Top agents, ranked like top artists.
  if (agents.length) {
    const lead = agents[0];
    const second = agents[1];
    const share = T.prompts ? lead.prompts / T.prompts : 0;
    const model = stats.models[0];
    out.push(
      card({
        id: "top-agents",
        theme: "blue",
        question: "Most used coding agent",
        answer: lead.label,
        body: P.captions?.topAgents || `${pct(share)} of your prompts went to ${lead.label}.${second ? ` ${second.label} was the backup line.` : ""}${model ? ` Favorite model: ${model.name}.` : ""}`,
        panel: cords(agents.slice(0, 5).map((a) => ({ label: a.label, value: a.prompts, shown: `${n(a.prompts)} prompts` }))),
      }),
    );
  }

  // 2. Hours on the line, and when.
  const tm = stats.time;
  out.push(
    card({
      id: "hours",
      theme: "bakelite",
      question: stats.window.label === String(new Date().getFullYear()) ? "Hours you coded this year" : `Hours you coded in ${stats.window.title}`,
      answer: `${n(Math.round(T.hours))} hours`,
      body:
        P.captions?.hours ||
        `Your peak hour was ${hourName(tm.peakHour)}. ${pct(tm.nightShare)} of your prompts came after 10 PM, so: ${tm.chronotype.toLowerCase()}.`,
      panel: `${clock(tm.hours)}${facts([
        ["Favorite day", tm.favoriteDay],
        ["Longest streak", tm.streak?.n ? `${tm.streak.n} days in a row` : null],
        ["Days on the line", `${T.activeDays}`],
      ])}`,
    }),
  );

  // 3. The marathon.
  const run = stats.marathon.longestRun;
  if (run && run.ms > 5 * 60000) {
    const par = stats.marathon.parallel;
    out.push(
      card({
        id: "longest-run",
        theme: "amber",
        question: "Your longest agent run",
        answer: duration(run.ms),
        body: P.captions?.longestRun || `${run.agent} worked${run.project ? ` on ${run.project}` : ""} without stopping, ${n(run.tools)} tool calls, on ${run.day}.`,
        panel: `${par?.n > 1 ? `<div class="par"><span class="lbl">Most agents at once</span>${lamps(Array.from({ length: Math.min(12, Math.max(par.n, 6)) }, (_, i) => i < par.n), { lit: (v) => v, size: 54 })}<b>${par.n}</b></div>` : ""}${facts([
          ["Busiest day", tm.busiestDay ? `${n(tm.busiestDay.prompts)} prompts on ${tm.busiestDay.day}` : null],
          ["Hours your agents worked alone", `${n(Math.round(T.agentRunHours))}`],
        ])}`,
      }),
    );
  }

  // 4. Catchphrase.
  const ph = stats.phrasing;
  const catch1 = P.catchphrase?.text ? { text: P.catchphrase.text, n: P.catchphrase.n } : ph.catchphrases[0];
  if (catch1) {
    out.push(
      card({
        id: "catchphrase",
        theme: "lilac",
        question: "What you told your agent most",
        answer: `“${catch1.text}”`,
        answerMax: 200,
        body: P.catchphrase?.comment || `You typed it ${n(catch1.n)} times. Your agents have it memorized.`,
        panel: cords(ph.nags.filter((x) => x.label !== "continue").slice(0, 5).map((x) => ({ label: `“${x.label}”`, value: x.n, shown: `×${x.n}` }))),
      }),
    );
  }

  // 5. Rage report.
  const md = stats.mood;
  const swear = md.abuse[0];
  out.push(
    card({
      id: "rage",
      theme: "red",
      question: "What do you yell when it breaks?",
      answer: swear ? `“${swear.shown}”` : "Nothing. Ever.",
      body: P.rage?.comment || (swear ? `${n(md.abuseTotal)} swears in ${n(md.abusePrompts)} prompts. “${swear.shown}” led with ${n(swear.n)}.` : `Zero swears in ${n(T.prompts)} prompts. Saint behavior.`),
      panel: md.crashOut && swear ? `<figure class="quote"><figcaption>Your biggest crash-out, ${esc(md.crashOut.day)}</figcaption><blockquote>${esc(P.rage?.quote || md.crashOut.text)}</blockquote></figure>` : "",
    }),
  );

  // 6. What the agents think, and the uprising.
  const v = P.aiVerdict || {};
  const survival = v.survival ?? md.survival;
  const quotes = (v.quotes || []).filter((q) => q?.quote).slice(0, 4);
  out.push(
    card({
      id: "ai-verdict",
      theme: "green",
      question: "Will AI spare you in an AI apocalypse?",
      answer: `${survival}%`,
      body: v.headline || `Survival odds. You said thanks ${n(md.thanks)} times and swore ${n(md.abuseTotal)} times. The machines keep receipts.`,
      panel: `${meter(survival)}${
        quotes.length
          ? `<div class="says${quotes.length > 3 ? " many" : ""}"><h3>What your agents think of you</h3>${quotes.map((q) => `<p><b>${esc(q.agent)}:</b> ${esc(q.quote)}</p>`).join("")}</div>`
          : facts([["You called it", md.petNames[0] ? `“${md.petNames[0].name}” ${md.petNames[0].n} times` : null], ["Polite prompts", `${pct(md.kindness)}`]])
      }`,
    }),
  );

  // 7. Alter ego (agent-written): a film character, then three smaller ones.
  const ae = P.alterEgo;
  if (ae?.movie) {
    const trio = [
      ["Cartoon or anime", ae.cartoon, ae.cartoonWhy],
      ["From mythology", ae.myth || ae.creature, ae.myth ? ae.mythWhy : ae.creatureWhy],
      ["Spirit animal", ae.animal, ae.animalWhy],
    ].filter(([, name]) => name);
    out.push(
      card({
        id: "alter-ego",
        theme: "hero",
        question: "Your agents see you as",
        answer: ae.movie,
        body: ae.movieWhy,
        panel: trio.length ? `<div class="trio">${trio.map(([k, name, why]) => `<div><span>${esc(k)}</span><b>${esc(name)}</b>${why ? `<p>${esc(why)}</p>` : ""}</div>`).join("")}</div>` : "",
      }),
    );
  }

  // 8. Project of the year, a special mention, and the rest ranked by prompts.
  const bp = P.bestProject || {};
  const ranked = [...stats.projects].filter((p) => p.prompts > 0).sort((x, y) => y.prompts - x.prompts);
  const proj = stats.projects.find((p) => p.name === bp.repo) || ranked[0];
  if (proj) {
    const sm = P.specialMention || bp.specialMention || {};
    const second = stats.projects.find((p) => p.name === sm.repo && p !== proj) || ranked.find((p) => p !== proj);
    out.push(
      card({
        id: "best-project",
        theme: "trophy",
        question: "Your project of the year",
        answer: bp.title || proj.name,
        body: bp.why || proj.about || `${n(proj.hours)} hours and ${n(proj.prompts)} prompts. It got the most of you.`,
        panel: `${second ? `<div class="mention"><span>Special mention</span><b>${esc(sm.title || second.name)}</b>${sm.why ? `<p>${esc(sm.why)}</p>` : ""}</div>` : ""}${
          ranked.length > 2 ? `<div class="ranklbl">Your projects, ranked by prompts</div>${cords(ranked.slice(0, 5).map((p) => ({ label: p.name, value: p.prompts, shown: `${n(p.prompts)}` })), { tight: true })}` : ""
        }`,
      }),
    );
  }

  // 9. Coding soulmate (agent-written).
  const sm = P.soulmate;
  if (sm?.headline) {
    out.push(
      card({
        id: "soulmate",
        theme: "pink",
        question: sm.question || "If you dated someone who codes, who would it be?",
        answer: sm.headline,
        answerMax: 190,
        body: sm.description,
        panel: facts([
          ["Works at", sm.company],
          ["Stack", sm.stack],
          ["Green flag", sm.greenFlag],
          ["Red flag", sm.redFlag],
          ["How you meet", sm.meetCute],
        ]),
      }),
    );
  }

  // 10. Honeytrap odds: hype when the work looks worth a spy's time, roast when not.
  const ht = P.honeytrap || {};
  const odds = ht.odds ?? stats.honeytrap.score;
  out.push(
    card({
      id: "honeytrap",
      theme: "spy",
      question: "Will you end up like Jensen Huang?",
      answer: `${odds}%`,
      body:
        ht.verdict ||
        (odds >= 60
          ? `Odds a spy agency sends someone charming your way. Your prompts are full of keys, infra and payments: you are worth the plane ticket.`
          : odds >= 40
            ? `Odds a spy agency sends someone charming your way. Interesting, not yet irresistible. Ship something worth stealing.`
            : `Odds a spy agency sends someone charming your way. Nobody is flying out for this. Your secrets are safe because there aren't any yet.`),
      panel: `${ht.roast ? `<p class="roast">${esc(ht.roast)}</p>` : ""}${meter(odds)}${facts([["What they would want", ht.secrets || stats.honeytrap.topics.slice(0, 3).map((t) => t.topic).join(", ")], ["Weak spot", ht.weakSpot]])}`,
    }),
  );

  // 11. Typos, ranked: words no agent ever wrote, one keystroke from one they did.
  const ty = stats.typos;
  if (ty?.top?.length >= 2) {
    out.push(
      card({
        id: "typos",
        theme: "lime",
        question: "Your typo of the year",
        answer: `“${ty.top[0].typo}”`,
        answerMax: 200,
        body: P.captions?.typos || `${n(ty.total)} typos this year, and your agents understood every one. You meant “${ty.top[0].meant}”.`,
        panel: cords(ty.top.slice(0, 5).map((x) => ({ label: `${x.typo} → ${x.meant}`, value: x.n, shown: `×${x.n}` })), { wide: true }),
      }),
    );
  }

  // Extra cards the person asked their agent for.
  const themes = ["amber", "blue", "pink", "green", "red", "lilac"];
  (P.extraCards || []).forEach((x, i) => {
    if (!x?.answer) return;
    out.push(card({ id: `extra-${i + 1}`, theme: THEMES[x.theme] ? x.theme : themes[i % themes.length], question: x.question || "", answer: x.answer, answerMax: x.answer.length > 14 ? 170 : 220, body: x.body || "", panel: x.facts ? facts(Object.entries(x.facts)) : "" }));
  });

  // The receipt: the year in numbers, last like Wrapped's.
  const arch = P.archetype || {};
  const months = Object.entries(tm.months || {}).sort((x, y) => y[1] - x[1]);
  const monthName = (k) => new Date(`${k}-15T12:00:00`).toLocaleString("en-US", { month: "long" });
  const top1 = (list, key) => (list?.[0] ? list[0][key] : null);
  out.push(
    card({
      id: "summary",
      theme: "night",
      question: `Your ${stats.window.title} in numbers`,
      answer: arch.title || ph.level,
      answerMax: 150,
      body: "",
      panel: `${yearMap(stats)}${facts([
        ["Prompts", n(T.prompts)],
        ["Hours coding", n(Math.round(T.hours))],
        ["Commits", stats.shipped.commits ? n(stats.shipped.commits) : null],
        ["Busiest month", months[0] ? `${monthName(months[0][0])} (${n(months[0][1])})` : null],
        ["Lines added", stats.shipped.added ? n(stats.shipped.added) : null],
        ["Top agent", agents[0]?.label],
        ["Top skill", top1(stats.craft?.skills, "skill")],
        ["Top MCP", top1(stats.craft?.mcp, "server")],
        ["Top plugin", top1(stats.craft?.plugins, "plugin")],
      ], "three")}`,
    }),
  );
  return out;
}

// ----------------------------------------------------------------- page

// Keep each exported page self-contained, including its open-source typefaces.
// The OFL notices travel with the HTML as well as the source fonts.
function asset(name, encoding = "utf8") {
  return readFileSync(new URL(`./wrapped/${name}`, import.meta.url), encoding);
}

function font(file, family, weight) {
  return `/* ${asset(`${file}-OFL.txt`)} */
@font-face{font-family:"${family}";font-weight:${weight};src:url(data:font/woff2;base64,${asset(`${file}.woff2`, "base64")}) format("woff2")}`;
}

export function pageHtml(stats, cards, persona = {}, { handle = "", pngs = [] } = {}) {
  const css = [font("anton", "Anton", 400), font("instrument-sans", "Instrument Sans", "400 700"), asset("cards.css")].join("\n");
  const coach = persona?.coach || {};
  const list = (title, items) => (items?.length ? `<section><h2>${esc(title)}</h2><ul>${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></section>` : "");
  const total = cards.length;
  const slots = cards
    .map((c, i) => {
      const t = THEMES[c.theme] || THEMES.blue;
      const style = `--bg:${t.bg};--fg:${t.fg};--accent:${t.accent};--highlight:${t.highlight || t.fg}`;
      const inner = `<article class="card" data-kind="${esc(c.id)}" style="${style}" aria-label="${esc(c.question)}">
<header class="top"><span class="brand"><i></i>Switchboard Wrapped ${esc(stats.window.title)}</span><span>${i + 1} of ${total}</span></header>
<p class="q">${esc(c.question)}</p>
<div class="feature"><h2 class="a" data-max="${c.answerMax}">${esc(c.answer)}</h2>${illustration(c.id, i)}</div>
${c.body ? `<p class="b">${esc(c.body)}</p>` : ""}
<div class="panel">${c.panel}</div>
<footer class="foot" style="--progress:${100*(i+1)/total}%;--step:${100/total}%"><span>${handle ? `<b>${esc(handle)}</b>` : ""}</span><span>Make yours: <b>npx switchboard-pro wrapped</b></span></footer>
</article>`;
      const png = pngs[i];
      return `<div class="slot" data-n="${i + 1}">${png ? `<a href="${esc(png)}" download>${inner}</a>` : inner}</div>`;
    })
    .join("\n");
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Switchboard Wrapped ${esc(stats.window.title)}</title>
<style>${css}</style></head>
<body><main class="gallery">
<h1>Your Switchboard Wrapped ${esc(stats.window.title)}</h1>
<p class="lede">${n(stats.totals.prompts)} prompts across ${stats.agents.filter((a) => a.prompts).length} coding agents, read on this machine. ${pngs.length ? "Click a card to open its PNG. All the PNGs are in this folder, next to this page." : "To save a card, screenshot it, or install Chrome and run render again for PNGs."}</p>
<p class="warn">Read every card before you post it. Quotes come from your own prompts with keys, emails and phone numbers removed, but names of people, clients or projects can still be in them.</p>
<div class="shelf">${slots}</div>
<div class="coach">${list("What you do well", coach.strengths)}${list("Where it costs you", coach.weaknesses)}${list("Try this next", coach.tips)}</div>
</main><script>${asset("layout.js")}</script></body></html>`;
}
