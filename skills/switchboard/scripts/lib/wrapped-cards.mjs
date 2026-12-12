// Share cards for Switchboard Wrapped: one HTML page that is both the gallery
// (all cards, plus the private coach notes) and, with ?only=<n>, a single card
// at full size for a headless browser to screenshot.
//
// The look borrows from a telephone exchange, which is what a switchboard was:
// indicator lamps that light when a line is busy, and patch cords between jacks.

import { prettyModel } from "./wrapped-stats.mjs";


const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const n = (x) => Number(x || 0).toLocaleString("en-US");
const pct = (x) => `${Math.round((x || 0) * 100)}%`;
// Dollars, as API prices are quoted: "$2,233.14"; whole dollars from $1,000 up.
export const money = (x, { cents } = {}) => {
  const v = Number(x || 0);
  const c = cents ?? v < 1000;
  return `$${v.toLocaleString("en-US", { minimumFractionDigits: c ? 2 : 0, maximumFractionDigits: c ? 2 : 0 })}`;
};
// 4173131447 -> "4.17B", 18370921 -> "18.4M", 782422 -> "782K".
export const compact = (x) => {
  const v = Number(x || 0);
  for (const [d, u] of [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]]) {
    if (v >= d) {
      const q = v / d;
      return `${q >= 100 ? Math.round(q) : q >= 10 ? q.toFixed(1).replace(/\.0$/, "") : q.toFixed(2).replace(/\.?0+$/, "")}${u}`;
    }
  }
  return String(Math.round(v));
};

// The tokens card's ladder: one rung per tier, so two people can compare at a glance.
export const BURN_TIERS = [
  [0, "Beginner"],
  [10e6, "Intermediate"],
  [100e6, "OG"],
  [1e9, "WTF"],
  [5e9, "Insane"],
  [20e9, "Lightspeed"],
];
export const burnTier = (tokens) => BURN_TIERS.reduce((t, x, i) => (tokens >= x[0] ? i : t), 0);

export const THEMES = {
  blue: { bg: "#2335E8", fg: "#ECE8FF", accent: "#FFC21A", lampOff: "rgba(236,232,255,.16)" },
  bakelite: { bg: "#24130B", fg: "#ECE8FF", accent: "#FFC21A", lampOff: "rgba(236,232,255,.12)" },
  amber: { bg: "#FFC21A", fg: "#24130B", accent: "#F0412B", lampOff: "rgba(36,19,11,.14)" },
  lilac: { bg: "#ECE8FF", fg: "#2335E8", accent: "#FF6FB5", lampOff: "rgba(35,53,232,.13)" },
  red: { bg: "#F0412B", fg: "#24130B", accent: "#FFC21A", lampOff: "rgba(36,19,11,.16)" },
  green: { bg: "#00C389", fg: "#24130B", accent: "#ECE8FF", lampOff: "rgba(36,19,11,.14)" },
  pink: { bg: "#FF6FB5", fg: "#24130B", accent: "#2335E8", lampOff: "rgba(36,19,11,.14)" },
  spy: { bg: "#24130B", fg: "#ECE8FF", accent: "#F0412B", lampOff: "rgba(236,232,255,.12)" },
  night: { bg: "#101C7A", fg: "#ECE8FF", accent: "#FFC21A", lampOff: "rgba(236,232,255,.12)" },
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

// Five lamps, lit up to the tier reached, each named under its lamp.
function ladder(tokens) {
  const at = burnTier(tokens);
  return `<div class="ladder">${BURN_TIERS.map(([min, name], i) => `<div class="${i <= at ? "on" : ""}${i === at ? " at" : ""}"><span class="lamp${i <= at ? " on" : ""}" style="--g:${i <= at ? 1 : 0};--s:46px"></span><b>${esc(name)}</b><small>${min ? `${compact(min)}+` : "start"}</small></div>`).join("")}</div>`;
}

// One bar split by kind of token (or dollar), with a legend under it.
function split(parts, fmt) {
  const total = parts.reduce((t, p) => t + p.value, 0) || 1;
  return `<div class="split"><div class="bar">${parts
    .filter((p) => p.value > 0)
    .map((p) => `<i class="${p.cls}" style="flex:${Math.max(p.value / total, 0.012).toFixed(4)}" title="${esc(p.label)}"></i>`)
    .join("")}</div><ul>${parts.map((p) => `<li><i class="${p.cls}"></i>${esc(p.label)} <b>${esc(fmt(p.value))}</b></li>`).join("")}</ul></div>`;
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

  const U = stats.usage;
  const thisYear = stats.window.label === String(new Date().getFullYear());
  const when = thisYear ? "this year" : stats.window.label === "all-time" ? "so far" : `in ${stats.window.title}`;
  const spenders = (U?.agents || []).filter((a) => a.cost > 0 || a.tokens > 0);

  // The flex cards: what the tokens would have cost at API prices (first), and
  // how many there were (third, after the top agents).
  if (U?.total?.cost > 0) {
    const perDay = U.total.cost / Math.max(1, U.total.activeDays);
    const top = U.models[0];
    out.push(
      card({
        id: "cost",
        theme: "amber",
        question: `Your agent bill ${when}, at API prices`,
        answer: money(U.total.cost, { cents: false }),
        body:
          P.captions?.cost ||
          `That is ${money(perDay)} for every day you coded, and the prompt cache saved you another ${money(U.total.savings, { cents: false })}.`,
        panel: `${cords(spenders.slice(0, 5).map((a) => ({ label: a.label, value: a.cost, shown: money(a.cost, { cents: a.cost < 10 }) })))}${facts([
          [`Priciest day, ${U.priciestDay?.day}`, U.priciestDay ? money(U.priciestDay.cost) : null],
          ["Costliest model", top ? `${prettyModel(top.id) || top.id}, ${money(top.cost, { cents: false })}` : null],
          ["Model calls", n(U.total.calls)],
        ])}`,
      }),
    );
  }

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

  if (U?.total?.tokens > 0) {
    const T2 = U.total;
    const tier = BURN_TIERS[burnTier(T2.tokens)][1];
    const hungriest = [...spenders].sort((x, y) => y.tokens - x.tokens)[0];
    out.push(
      card({
        id: "tokens",
        theme: "red",
        question: `Tokens you burned ${when}`,
        answer: compact(T2.tokens),
        body:
          P.captions?.tokens ||
          `${tier} level. ${pct(T2.cacheRead / T2.tokens)} of it your agents read back from the cache; they wrote ${compact(T2.output)} tokens of their own.`,
        panel: `${ladder(T2.tokens)}${split(
          [
            { label: "Cache read", value: T2.cacheRead, cls: "k1" },
            { label: "Cache write", value: T2.cacheWrite, cls: "k2" },
            { label: "Fresh input", value: T2.input, cls: "k3" },
            { label: "Output", value: T2.output, cls: "k4" },
          ],
          compact,
        )}${facts([
          [`Biggest day, ${U.biggestDay?.day}`, U.biggestDay ? `${compact(U.biggestDay.tokens)} tokens` : null],
          [`Hungriest agent, ${hungriest ? compact(hungriest.tokens) : ""}`, hungriest?.label],
          ["Chats", n(T2.sessions)],
        ])}`,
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
        theme: "blue",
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
        theme: "lilac",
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
        theme: "green",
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

const FONTS = "https://fonts.googleapis.com/css2?family=Big+Shoulders+Display:wght@800;900&family=Instrument+Sans:wght@400;500;600;700&display=block";

const CSS = `
*{box-sizing:border-box;margin:0;padding:0}
body{background:#1a1a1a;font-family:'Instrument Sans','Helvetica Neue',Arial,sans-serif;-webkit-font-smoothing:antialiased}
.card{width:1080px;height:1350px;position:relative;overflow:hidden;background:var(--bg);color:var(--fg);padding:68px 80px 60px;display:flex;flex-direction:column}
.top{display:flex;justify-content:space-between;align-items:center;font-size:27px;font-weight:600;letter-spacing:.005em}
.top .brand{display:flex;align-items:center;gap:14px}
.top .brand i{width:22px;height:22px;border-radius:50%;background:var(--accent);box-shadow:0 0 18px var(--accent)}
.q,.a,.b,.top,.foot{flex:none}
.q{font-size:46px;font-weight:500;line-height:1.14;margin-top:84px;max-width:880px}
.a{font-family:'Big Shoulders Display','Arial Narrow',Impact,sans-serif;font-weight:900;line-height:.9;letter-spacing:-.005em;margin-top:26px;width:100%;max-height:470px;overflow:hidden;overflow-wrap:normal}
.b{font-size:37px;line-height:1.3;margin-top:34px;max-width:900px;font-weight:500;max-height:300px;overflow:hidden}
.panel{margin-top:auto;padding-top:40px;flex:none}
.foot{display:flex;justify-content:space-between;align-items:baseline;font-size:25px;font-weight:500;margin-top:44px;padding-top:26px;border-top:3px solid color-mix(in srgb,var(--fg) 22%,transparent)}
.foot b{font-weight:700}
.lamps{display:flex;gap:10px;flex-wrap:nowrap}
.lamp{width:var(--s);height:var(--s);border-radius:50%;background:var(--lampOff);flex:none}
.lamp.on{background:color-mix(in srgb,var(--accent) calc(var(--g)*100%),var(--lampOff));box-shadow:0 0 calc(var(--g)*26px) color-mix(in srgb,var(--accent) calc(var(--g)*80%),transparent)}
.clock{display:flex;flex-direction:column;gap:16px}
.clock .row{display:flex;align-items:center;gap:20px}
.clock .lbl{width:64px;font-size:28px;font-weight:700;flex:none}
.clock .lamps{flex:1;justify-content:space-between}
.clock .ticks{font-size:22px;opacity:.75}
.clock .ticks .lamps span{width:56px;text-align:center}
.cords{list-style:none;display:flex;flex-direction:column;gap:22px}
.cords li{display:grid;grid-template-columns:48px 250px 1fr 190px;align-items:center;gap:18px;font-size:31px;font-weight:600}
.cords .rank{font-family:'Big Shoulders Display',Impact,sans-serif;font-size:44px;font-weight:900}
.cords .who{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cords .cord{height:16px;position:relative}
.cords .cord i{position:absolute;left:0;top:0;height:16px;border-radius:8px;background:var(--accent)}
.cords .cord i::after{content:"";position:absolute;right:-14px;top:-7px;width:30px;height:30px;border-radius:50%;background:var(--fg)}
.cords .val{text-align:right;font-weight:500;opacity:.85;font-size:28px}
.facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:26px 40px;margin-top:34px}
.facts div{border-top:3px solid color-mix(in srgb,var(--fg) 22%,transparent);padding-top:14px}
.facts dt{font-size:24px;opacity:.75;font-weight:500}
.facts dd{font-size:31px;font-weight:600;margin-top:6px;line-height:1.2}
.panel>.facts:first-child{margin-top:0}
.quote figcaption{font-size:24px;opacity:.8;font-weight:600}
.quote blockquote{font-size:36px;line-height:1.28;font-weight:600;margin-top:14px;padding-left:28px;border-left:8px solid var(--accent)}
.says{margin-top:34px;display:flex;flex-direction:column;gap:16px}
.says p{font-size:29px;line-height:1.3}
.also{border-top:3px solid color-mix(in srgb,var(--fg) 22%,transparent);padding-top:18px}
.also span{font-size:26px;opacity:.75;font-weight:500}
.also b{display:block;font-family:'Big Shoulders Display',Impact,sans-serif;font-weight:900;font-size:120px;line-height:.95;margin-top:8px;color:var(--accent)}
.also p{font-size:31px;line-height:1.3;font-weight:500;margin-top:14px;max-width:880px}
.says.many{gap:12px}.says.many p{font-size:25px}
.par{display:flex;align-items:center;gap:22px;font-size:28px;font-weight:600}
.par .lbl{width:170px;line-height:1.15;flex:none}
.par .lamps{flex:1;justify-content:space-between}
.par b{font-family:'Big Shoulders Display',Impact,sans-serif;font-size:80px;font-weight:900;margin-left:auto}
.grid7{display:flex;flex-direction:column;gap:8px}
.grid7 .row{display:flex;align-items:center;gap:16px}
.grid7 .lbl{width:22px;font-size:20px;font-weight:600;opacity:.7;flex:none}
.grid7 .lamps{flex:1;justify-content:space-between}
.facts.four{grid-template-columns:repeat(4,1fr)}
.facts.three{grid-template-columns:repeat(3,1fr);gap:22px 34px;margin-top:30px}
.facts.three dd{font-size:30px}
.cords.wide li{grid-template-columns:48px 380px 1fr 110px}
.cords.tight{gap:14px}.cords.tight li{font-size:27px;grid-template-columns:40px 300px 1fr 90px}.cords.tight .rank{font-size:36px}.cords.tight .val{font-size:25px}
.says h3{font-size:25px;font-weight:700;opacity:.8;margin-bottom:2px}
.trio{display:grid;grid-template-columns:repeat(3,1fr);gap:30px;border-top:3px solid color-mix(in srgb,var(--fg) 22%,transparent);padding-top:22px}
.trio span{font-size:23px;opacity:.75;font-weight:500}
.trio b{display:block;font-family:'Big Shoulders Display',Impact,sans-serif;font-weight:900;font-size:58px;line-height:.95;margin-top:8px;color:var(--accent)}
.trio p{font-size:23px;line-height:1.3;font-weight:500;margin-top:10px}
.mention{border-top:3px solid color-mix(in srgb,var(--fg) 22%,transparent);padding-top:16px;margin-bottom:30px}
.mention span{font-size:23px;opacity:.75;font-weight:500}
.mention b{display:block;font-family:'Big Shoulders Display',Impact,sans-serif;font-weight:900;font-size:64px;line-height:1;margin-top:6px;color:var(--accent)}
.mention p{font-size:25px;line-height:1.3;font-weight:500;margin-top:6px}
.ranklbl{font-size:23px;opacity:.75;font-weight:500;margin-bottom:14px}
.roast{font-size:32px;line-height:1.3;font-weight:600;padding-left:26px;border-left:8px solid var(--accent);margin-bottom:40px}
.year figcaption{font-size:24px;opacity:.8;font-weight:600;margin-bottom:16px}
.year .weeks{display:grid;grid-template-columns:repeat(var(--w),1fr);gap:3px}
.year .weeks span{display:grid;grid-template-rows:repeat(7,1fr);gap:3px}
.year i{display:block;aspect-ratio:1;border-radius:50%;background:var(--lampOff)}
.year i.x{background:none}
.year i.on{background:color-mix(in srgb,var(--accent) calc(var(--g)*100%),var(--lampOff));box-shadow:0 0 calc(var(--g)*12px) color-mix(in srgb,var(--accent) calc(var(--g)*80%),transparent)}
.year .months{display:grid;grid-template-columns:repeat(var(--w),1fr);font-size:20px;font-weight:600;opacity:.75;margin-top:8px;white-space:nowrap}
.year .months b{font-weight:600}
.ladder{display:flex;justify-content:space-between;gap:12px;margin-bottom:38px}
.ladder div{display:flex;flex-direction:column;align-items:flex-start;gap:10px;opacity:.55}
.ladder div.on{opacity:1}
.ladder b{font-family:'Big Shoulders Display',Impact,sans-serif;font-weight:900;font-size:40px;line-height:1}
.ladder .at b{color:var(--accent)}
.ladder small{font-size:21px;font-weight:600;opacity:.8}
.split .bar{display:flex;height:30px;border-radius:15px;overflow:hidden;gap:4px}
.split .bar i{display:block;height:100%}
.split ul{list-style:none;display:grid;grid-template-columns:repeat(2,1fr);gap:10px 30px;margin-top:18px}
.split li{font-size:26px;font-weight:500;display:flex;align-items:center;gap:12px}
.split li b{font-weight:700;margin-left:auto}
.split li i{width:20px;height:20px;border-radius:50%;flex:none}
.k1{background:var(--accent)}.k2{background:color-mix(in srgb,var(--accent) 55%,var(--fg))}.k3{background:var(--fg)}.k4{background:color-mix(in srgb,var(--fg) 45%,transparent)}
/* gallery */
.gallery{max-width:1500px;margin:0 auto;padding:56px 32px 96px;color:#ECE8FF}
.gallery h1{font-family:'Big Shoulders Display',Impact,sans-serif;font-weight:900;font-size:88px;line-height:.95}
.gallery .lede{font-size:20px;max-width:760px;line-height:1.5;margin-top:16px;opacity:.85}
.shelf{display:grid;grid-template-columns:repeat(auto-fill,minmax(432px,1fr));gap:28px;margin-top:40px}
.slot{width:432px;height:540px;overflow:hidden;border-radius:6px}
.slot .card{transform:scale(.4);transform-origin:0 0}
.slot a{display:block;color:inherit;text-decoration:none}
.coach{margin-top:72px;display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:36px}
.coach h2{font-size:26px;font-weight:700;margin-bottom:12px}
.coach li{font-size:18px;line-height:1.5;margin:0 0 10px 20px}
.warn{margin-top:28px;font-size:16px;opacity:.7;max-width:760px;line-height:1.5}
body.only{background:transparent}
body.only .gallery>*:not(.shelf),body.only .slot:not(.pick){display:none}
body.only .gallery{padding:0;max-width:none}
body.only .shelf{display:block;margin:0}
body.only .slot.pick{width:1080px;height:1350px;border-radius:0}
body.only .slot.pick .card{transform:none}
`;

// Shrink each answer until it fits its box: long names and short numbers get
// the biggest type that will fit without overflowing.
const FIT = `
function fit(el,max,min,h){let s=max;el.style.fontSize=s+'px';while((el.scrollWidth>el.clientWidth+1||el.scrollHeight>h)&&s>min){s-=4;el.style.fontSize=s+'px'}}
function over(c){return c.scrollHeight>c.clientHeight+1}
function go(){document.querySelectorAll('.card').forEach(c=>{const a=c.querySelector('.a'),b=c.querySelector('.b');if(a)fit(a,+a.dataset.max,72,460);if(b)fit(b,37,25,300);let s=a?parseFloat(a.style.fontSize):0;while(a&&over(c)&&s>72){s-=4;a.style.fontSize=s+'px'}let t=b?parseFloat(b.style.fontSize):0;while(b&&over(c)&&t>25){t-=1;b.style.fontSize=t+'px'}});document.body.dataset.ready=1}
const only=new URLSearchParams(location.search).get('only');
if(only){document.body.classList.add('only');document.querySelectorAll('.slot').forEach(s=>{if(s.dataset.n===only)s.classList.add('pick')})}
(document.fonts?document.fonts.ready:Promise.resolve()).then(go);
`;

export function pageHtml(stats, cards, persona = {}, { handle = "", pngs = [] } = {}) {
  const coach = persona?.coach || {};
  const list = (title, items) => (items?.length ? `<section><h2>${esc(title)}</h2><ul>${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></section>` : "");
  const total = cards.length;
  const slots = cards
    .map((c, i) => {
      const t = THEMES[c.theme] || THEMES.blue;
      const style = `--bg:${t.bg};--fg:${t.fg};--accent:${t.accent};--lampOff:${t.lampOff}`;
      const inner = `<article class="card" style="${style}" aria-label="${esc(c.question)}">
<header class="top"><span class="brand"><i></i>Switchboard Wrapped ${esc(stats.window.title)}</span><span>${i + 1} of ${total}</span></header>
<p class="q">${esc(c.question)}</p>
<h2 class="a" data-max="${c.answerMax}">${esc(c.answer)}</h2>
${c.body ? `<p class="b">${esc(c.body)}</p>` : ""}
<div class="panel">${c.panel}</div>
<footer class="foot"><span>${handle ? `<b>${esc(handle)}</b>` : ""}</span><span>Make yours: <b>npx switchboard-pro wrapped</b></span></footer>
</article>`;
      const png = pngs[i];
      return `<div class="slot" data-n="${i + 1}">${png ? `<a href="${esc(png)}" download>${inner}</a>` : inner}</div>`;
    })
    .join("\n");
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Switchboard Wrapped ${esc(stats.window.title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${FONTS}">
<style>${CSS}</style></head>
<body><main class="gallery">
<h1>Your Switchboard Wrapped ${esc(stats.window.title)}</h1>
<p class="lede">${n(stats.totals.prompts)} prompts across ${stats.agents.filter((a) => a.prompts).length} coding agents, read on this machine. ${pngs.length ? "Click a card to open its PNG. All the PNGs are in this folder, next to this page." : "To save a card, screenshot it, or install Chrome and run render again for PNGs."}</p>
${stats.usage?.total?.tokens ? `<p class="warn">Cost is an estimate: your tokens priced at public API rates (${esc(stats.usage.pricing)}), not what your plans charged.${stats.usage.notSet?.length ? ` Not counted: ${esc(stats.usage.notSet.map((x) => `${x.agent} (${x.why})`).join("; "))}.` : ""}</p>` : ""}
<p class="warn">Read every card before you post it. Quotes come from your own prompts with keys, emails and phone numbers removed, but names of people, clients or projects can still be in them.</p>
<div class="shelf">${slots}</div>
<div class="coach">${list("What you do well", coach.strengths)}${list("Where it costs you", coach.weaknesses)}${list("Try this next", coach.tips)}</div>
</main><script>${FIT}</script></body></html>`;
}
