// The numbers behind Switchboard Wrapped, computed on this machine from the
// chats switchboard can already read. No model is called here: everything is
// counting, so a scan costs no tokens however many chats there are.
//
// Times are the machine's local time zone (a "2 AM" card means 2 AM where the
// person lives), and the zone is recorded in the stats.

import path from "node:path";
import { allAgents } from "./agents/index.mjs";
import { repoRoot, git } from "./git.mjs";
import { readText, exists, home } from "./util.mjs";

const MIN = 60 * 1000;
const IDLE = 15 * MIN; // a longer gap between two events is a break, not work
const RUN_GAP = 30 * MIN; // an agent run ends after this long with no event
const LIVE_GAP = 10 * MIN; // for counting agents that ran at the same time

// Chats nobody typed: headless/SDK runs, `codex exec`, and agents' own sub-agents.
const AUTOMATED = new Set(["headless", "sdk", "exec", "subagent"]);

// What the person typed: pasted blocks, fenced code and attached context are
// someone else's words (logs, docs, other people's messages), so they do not
// count toward phrasing, swearing or politeness.
export function ownWords(text) {
  return String(text || "")
    .replace(/<pasted_content\b[^>]*>[\s\S]*?(?:<\/pasted_content>|$)/g, " [pasted] ")
    .replace(/```[\s\S]*?(?:```|$)/g, " [code] ")
    .replace(/<(system-reminder|attachment|file|context|document|image|selection|terminal_output|launch-selected-element|ide_selection|ide_opened_file)\b[^>]*>[\s\S]*?(?:<\/\1>|$)/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/^[ \t]*>.*$/gm, " ") // lines quoted from the agent's reply
    .replace(/\[Image #\d+\]|\[external unsupported block: [^\]]*\]/g, " ")
    .trim();
}

// Messages that arrive as "user" turns but that no person typed: background
// task notifications, `!` shell commands, compaction summaries, and the
// follow-ups agents and orchestrators send each other.
const MACHINE = [
  /^<(?:task-notification|bash-input|bash-stdout|bash-stderr|local-command-std\w+|cursor_commands|user_info|system_notification)\b/,
  /^This session is being continued from a previous conversation/,
  /^Briefly inform the user about the task result/,
  /^Perform any necessary follow-up actions in response to/,
  /^You hit the job's time limit/,
  /^The model you were running on hit its usage limit/,
  /^A reviewer \(a fresh/,
  /^Follow-up from the lead agent/,
  /^<(?:timestamp|artifact-view-context)\b/,
  /^I hit my usage limit while you were working/,
  /^The app was quit while you were working/,
  /^The dev server failed to start with the following error/,
  /^(?:Issue reproduced, please proceed|The issue has been fixed\. Please clean up the instrumentation)/,
  /^Execute the selected [\w-]+ .*action\.$/,
  /^Caveat: The messages below were generated/,
  /--- TASK ---/,
  /^You are an adversarial code reviewer/,
  /^\[sub-agent/,
];
export const machineText = (t) => MACHINE.some((re) => re.test(String(t || "").trimStart()));
const delegated = machineText;
const interrupt = (t) => /^\[Request interrupted by user/.test(t);

// ------------------------------------------------------------ word lists

// Swears and insults, English and Hinglish. Each entry: [label shown, pattern].
// Slurs are deliberately left out: a card that prints one is not a card anyone shares.
export const ABUSE = [
  ["fuck", /\bf+u+c+k+(?:ing|ed|er|ers|in|s)?\b|\bfk\b|\bfkn\b|\bf\*+k\w*/gi],
  ["shit", /\bshit+(?:ty|s)?\b|\bbullshit\b/gi],
  ["wtf", /\bwtf+\b|\bwth\b|\bwhat the (?:fuck|hell|heck)\b/gi],
  ["damn", /\bdamn(?:it)?\b|\bdammit\b|\bgoddamn\w*\b/gi],
  ["ffs", /\bffs\b|\bfor fucks? sake\b/gi],
  ["stfu", /\bstfu\b|\bshut up\b/gi],
  ["crap", /\bcrap(?:py)?\b/gi],
  ["bloody", /\bbloody\b/gi],
  ["stupid", /\bstupid\b/gi],
  ["idiot", /\bidiot(?:ic|s)?\b/gi],
  ["dumb", /\bdumb(?:ass)?\b/gi],
  ["useless", /\buseless\b/gi],
  ["moron", /\bmoron(?:ic|s)?\b/gi],
  ["trash", /\b(?:trash|garbage|rubbish)\b/gi],
  // "bc" and "mc" only as interjections: not "bc-id", not "bc you're busy" (because).
  ["bc", /(?<![\w\-[(/#.@])bc(?![\w\-\])#/.@])(?!\s+(?:you|it|i|we|they|the|of|its|it's|he|she|this|that|there|my|your|our|their|a|an|is|was)\b)|\bbhen ?chod\w*\b|\bbehen ?chod\w*\b/gi],
  ["mc", /(?<![\w\-[(/#.@])mc(?![\w\-\])#/.@])(?!\s+(?:server|world|mod|you|it|the|of)\b)|\bmadar ?chod\w*\b/gi],
  ["bkl", /\bbkl\b|\bbhosdi\w*\b|\bbsdk\b/gi],
  ["chutiya", /\bchut(?:i|iy|y)(?:a|e|ye|ya|apa|yapa)\b/gi],
  ["gandu", /\bgandu\b/gi],
  ["saala", /\bsaa+l[aei]\b/gi],
  ["kamina", /\bkamin[ae]\b|\bharami\b/gi],
  ["bewakoof", /\bbew?a?koof\b|\bullu\b|\bgadh[ae]\b|\bpagal\b/gi],
];

const POLITE = /\b(?:please|pls|plz|thank(?:s| you| u)|thx|tysm|ty|appreciate(?:d)?|great (?:job|work)|good (?:job|work)|well done|nice (?:work|job|one)|awesome|amazing|brilliant|perfect|love (?:it|this|that)|you'?re (?:the best|awesome|amazing|a legend)|legend|good boy|shukriya|dhanyavaad)\b|🙏|❤️|😊|🥹|🫶/gi;
const THANKS = /\b(?:thank(?:s| you| u)|thx|tysm|ty|shukriya|dhanyavaad)\b|🙏/gi;

// What people call their agent.
export const PET_NAMES = [
  ["bro", /\bbro+\b|\bbruh\b/gi],
  ["bhai", /\bbhai\b|\bbhaiya\b/gi],
  ["dude", /\bdude\b/gi],
  ["buddy", /\bbuddy\b/gi],
  ["boss", /\bboss\b/gi],
  ["yaar", /\byaar\b|\byar\b/gi],
  ["mate", /\bmate\b/gi],
  ["sir", /\bsir\b/gi],
  ["champ", /\bchamp\b/gi],
];

// The things people say again and again when an agent is not getting it.
export const NAGS = [
  ["try again", /\btry (?:again|once more|harder|it again)\b/i],
  ["still broken", /\bstill (?:not|doesn'?t|isn'?t|broken|failing|the same|same|getting|showing|wrong|happening)\b/i],
  ["doesn't work", /\b(?:doesn'?t|does not|isn'?t|is not|not|didn'?t|did not) work(?:ing|ed)?\b/i],
  ["same error", /\bsame (?:error|issue|problem|bug|thing)\b/i],
  ["fix it", /\bfix (?:it|this|that|them)\b/i],
  ["think harder", /\bthink (?:harder|hard|deeper|properly|carefully|again)\b|\bultrathink\b|\bmegathink\b/i],
  ["don't make mistakes", /\b(?:don'?t|do not) make (?:any )?mistakes?\b|\bno mistakes\b|\bdon'?t mess (?:it )?up\b/i],
  ["are you sure", /\bare you sure\b|\bdouble.?check\b/i],
  ["I told you", /\bi (?:already |literally |just )?(?:told|said|asked)(?: you)?\b|\bhow many times\b/i],
  ["revert", /\b(?:revert|undo|roll ?back)\b/i],
  ["why did you", /\bwhy (?:did|would|are|do) you\b/i],
  ["continue", /^(?:continue|go on|go ahead|proceed|keep going|carry on|next|resume)\b/i],
];

const ANCHOR = /`[^`\n]+`|\b[\w./-]+\.(?:js|mjs|cjs|ts|tsx|jsx|py|go|rs|rb|php|java|kt|swift|c|cc|cpp|h|cs|json|md|css|scss|html|sql|ya?ml|toml|sh|vue|svelte|dart|prisma)\b|:\d{1,5}\b|\b(?:Error|Exception|Traceback|TypeError|undefined is not|stack trace)\b/;

const SECRET_TOPICS = [
  ["payments", /\b(?:payment|razorpay|stripe|upi|checkout|refund|payout|ledger|invoice|billing)\b/i],
  ["auth & keys", /\b(?:auth|oauth|jwt|token|api key|secret|password|credential|keychain|session cookie)\b/i],
  ["infra", /\b(?:aws|gcp|azure|kubernetes|k8s|terraform|docker|vercel|prod(?:uction)?|deploy|database|postgres|redis)\b/i],
  ["AI & models", /\b(?:llm|model|gpt|claude|gemini|embedding|fine.?tun|inference|agent|prompt)\b/i],
  ["security", /\b(?:vulnerab|exploit|pentest|cve|encrypt|decrypt|xss|csrf|injection|firewall)\b/i],
  ["customer data", /\b(?:customer|user data|pii|phone number|address|kyc|aadhaar|pan card|gst)\b/i],
];

const LANGS = {
  js: "JavaScript", mjs: "JavaScript", cjs: "JavaScript", jsx: "JavaScript", ts: "TypeScript", tsx: "TypeScript",
  py: "Python", go: "Go", rs: "Rust", rb: "Ruby", php: "PHP", java: "Java", kt: "Kotlin", swift: "Swift",
  c: "C", h: "C", cc: "C++", cpp: "C++", cs: "C#", dart: "Dart", vue: "Vue", svelte: "Svelte",
  css: "CSS", scss: "CSS", html: "HTML", sql: "SQL", sh: "Shell", md: "Markdown", mdx: "Markdown",
  json: "JSON", yml: "YAML", yaml: "YAML", toml: "TOML", prisma: "Prisma", tf: "Terraform", ipynb: "Notebooks",
};

// --------------------------------------------------------------- redaction

const HOME = home();
const REDACT = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, "[private key]"],
  [/\b(?:sk|pk|rk)[-_](?:live|test|proj|ant|or)?[-_]?[A-Za-z0-9_-]{16,}/g, "[key]"],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, "[token]"],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g, "[token]"],
  [/\bAKIA[0-9A-Z]{16}\b|\bAIza[0-9A-Za-z_-]{30,}\b|\brzp_(?:live|test)_[A-Za-z0-9]{8,}\b/g, "[key]"],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/g, "[jwt]"],
  [/\b(password|passwd|pwd|secret|token|api[_-]?key|apikey)(\s*[:=]\s*)["']?[^\s"']+/gi, "$1$2[redacted]"],
  [/https?:\/\/[^\s)>\]]*[?&](?:token|key|sig|signature|code|auth|access_token)=[^\s)>\]]+/gi, "[url]"],
  [/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "[email]"],
  [/(?<![\d.])(?:\+?91[\s-]?)?[6-9]\d{9}(?![\d.])/g, "[phone]"],
  [/(?<![\w/.-])[A-Za-z0-9+_=-]{40,}(?![\w/])/g, (m) => (/\d/.test(m) && /[A-Za-z]/.test(m) && !/^[a-z-]+$/.test(m) ? "[long token]" : m)],
];

export function redact(text) {
  let t = String(text ?? "");
  for (const [re, to] of REDACT) t = t.replace(re, to);
  if (HOME && HOME.length > 1) t = t.split(HOME).join("~");
  return t;
}

// Cut at the last sentence end that fits, so a quote does not stop mid-thought.
export function clipSentence(text, max) {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  if (end >= max * 0.45) return cut.slice(0, end + 1);
  return `${cut.slice(0, cut.lastIndexOf(" ") > 0 ? cut.lastIndexOf(" ") : max).replace(/[,;:]$/, "")}…`;
}

// "f*ck" for a card; stats keep the word itself.
export function censor(word) {
  const w = String(word);
  if (w.length <= 2) return w;
  if (w.length === 3) return `${w[0]}*${w[2]}`;
  return `${w[0]}${"*".repeat(w.length - 2)}${w[w.length - 1]}`;
}

// ------------------------------------------------------------------ models

// "claude-opus-4-7-20260101" -> "Opus 4.7"; "gpt-5.3-codex" -> "GPT-5.3 Codex".
export function prettyModel(id) {
  if (!id) return null;
  const s = String(id).toLowerCase().replace(/\[.*?\]/g, "").replace(/-\d{8}$/, "");
  let m = /(?:^|\/)(?:claude-)?(fable|opus|sonnet|haiku)-(\d+)(?:[-.](\d+))?/.exec(s);
  if (m) return `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ""}`;
  m = /(?:^|\/)claude-(\d+)(?:[-.](\d+))?-(fable|opus|sonnet|haiku)/.exec(s);
  if (m) return `${m[3][0].toUpperCase()}${m[3].slice(1)} ${m[1]}${m[2] ? `.${m[2]}` : ""}`;
  if (/^(?:openai\/)?gpt|^o\d/.test(s.replace(/^.*\//, "")))
    return s.replace(/^.*\//, "").replace(/^gpt/, "GPT").replace(/-codex/, " Codex").replace(/-(mini|max|high|low|medium|xhigh|fast)\b/g, (_, x) => ` ${x[0].toUpperCase()}${x.slice(1)}`);
  if (/gemini/.test(s)) return s.replace(/^.*\//, "").replace(/^gemini-/, "Gemini ").replace(/-/g, " ");
  if (/grok/.test(s)) return s.replace(/^.*\//, "").replace(/^grok-/, "Grok ").replace(/-/g, " ");
  if (s === "default" || s === "auto") return null;
  return String(id).replace(/^.*\//, "");
}

// -------------------------------------------------------------------- time

const pad = (n) => String(n).padStart(2, "0");
export const dayKey = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const monthKey = (t) => dayKey(t).slice(0, 7);
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function windowFor({ year, since, until, allTime } = {}) {
  if (allTime) return { since: 0, until: Date.now() + MIN, label: "all-time", title: "All time" };
  if (since || until) {
    const s = since ? new Date(`${since}T00:00:00`).getTime() : 0;
    const u = until ? new Date(`${until}T00:00:00`).getTime() + 24 * 60 * MIN : Date.now() + MIN;
    if (Number.isNaN(s) || Number.isNaN(u)) throw new Error("--since and --until take dates like 2026-01-31");
    return { since: s, until: u, label: `${since || "start"}_${until || "now"}`, title: `${since || "The start"} to ${until || "now"}` };
  }
  const y = Number(year || new Date().getFullYear());
  return { since: new Date(y, 0, 1).getTime(), until: new Date(y + 1, 0, 1).getTime(), label: String(y), title: String(y) };
}

// -------------------------------------------------------------- the scan

const inc = (m, k, n = 1) => m.set(k, (m.get(k) || 0) + n);
const top = (m, n = 10) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
const median = (xs) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const i = Math.floor(s.length / 2);
  return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2;
};
const words = (t) => (String(t).trim().match(/\S+/g) || []).length;

// Plain lowercase words, for spelling: no code, paths, handles or camelCase.
function spellWords(text) {
  const out = [];
  for (const m of String(text || "").matchAll(/(?<![\\\w./@#'{-])[A-Za-z][a-z]{3,}(?![\w./@'}-])/g)) out.push(m[0].toLowerCase());
  return out;
}

// Typos: words the person typed that their agents wrote in fewer than three
// chats (and that are not in the system word list), one edit (a swapped,
// missing, extra or wrong letter) from a word the agents use in three or more.
// Ranked by how often the person typed them.
// The system word list (macOS and most Linux) keeps real words that the agents
// happened never to write ("movie", "bottle") off the typo card.
let DICT;
function dictionary() {
  if (DICT !== undefined) return DICT;
  DICT = null;
  for (const f of ["/usr/share/dict/words", "/usr/dict/words"]) {
    let txt;
    try {
      txt = readText(f);
    } catch {
      // System dictionaries are optional. Try the next path, then use agent words alone.
      continue;
    }
    if (txt) {
      DICT = new Set(txt.toLowerCase().split(/\r?\n/));
      break;
    }
  }
  return DICT;
}

export function findTypos(userWords, agentWords, { limit = 8, dict = dictionary() } = {}) {
  const A = "abcdefghijklmnopqrstuvwxyz";
  const known = (w) => (agentWords.get(w) || 0) >= 3;
  const real = (w) => (agentWords.get(w) || 0) >= 3 || !!dict?.has(w);
  // "packets", "viewers", "tweeted": an ending on a real word is not a typo.
  const inflected = (w) =>
    [["ies", "y"], ["es", ""], ["s", ""], ["ed", ""], ["ed", "e"], ["d", ""], ["ing", ""], ["ing", "e"], ["ers", ""], ["er", ""], ["ly", ""]].some(
      ([end, put]) => w.endsWith(end) && w.length - end.length >= 3 && real(w.slice(0, -end.length) + put),
    );
  const out = [];
  for (const [w, n] of userWords) {
    if (w.length < 5 || real(w) || inflected(w)) continue;
    let best = null;
    const consider = (t) => {
      if (t !== w && known(t) && (!best || agentWords.get(t) > agentWords.get(best))) best = t;
    };
    for (let i = 0; i < w.length; i++) {
      consider(w.slice(0, i) + w.slice(i + 1)); // extra letter
      if (i < w.length - 1) consider(w.slice(0, i) + w[i + 1] + w[i] + w.slice(i + 2)); // swapped
      if (i > 0) for (const c of A) consider(w.slice(0, i) + c + w.slice(i + 1)); // wrong letter
    }
    for (let i = 1; i < w.length; i++) for (const c of A) consider(w.slice(0, i) + c + w.slice(i)); // missing letter
    if (best) out.push({ typo: w, meant: best, n });
  }
  out.sort((x, y) => y.n - x.n || x.typo.localeCompare(y.typo));
  return { total: out.reduce((t, x) => t + x.n, 0), distinct: out.length, top: out.slice(0, limit) };
}
const firstProgram = (cmd) => {
  const seg = String(cmd || "").split(/&&|\|\||;|\|/).map((x) => x.trim()).find((x) => x && !/^cd\s/.test(x)) || "";
  const tok = seg.split(/\s+/).filter((w) => !/^[A-Z_][A-Z0-9_]*=/.test(w));
  let p = tok[0] || "";
  if (["sudo", "npx", "bunx", "time", "env", "uv", "poetry", "pnpm", "yarn", "bun"].includes(p) && tok[1] && !tok[1].startsWith("-")) p = `${p} ${tok[1]}`;
  return path.basename(p.replace(/^["']|["']$/g, "")) || null;
};

function rageScore(text, abuseHits, nagHits) {
  const letters = (text.match(/[a-z]/gi) || []).length;
  const upper = (text.match(/[A-Z]/g) || []).length;
  const caps = letters >= 12 && upper / letters >= 0.6;
  const bangs = Math.min(5, (text.match(/!/g) || []).length);
  const qs = Math.min(3, (text.match(/\?{2,}/g) || []).length);
  return abuseHits * 3 + (caps ? 6 : 0) + bangs + qs * 2 + nagHits * 1.5;
}

// Every chat of every agent, digested into one stats object plus the prompts
// (kept in memory only, for sampling). onProgress(label) is called per agent.
export async function scan({ window: win, agents = allAgents(), onProgress = () => {} } = {}) {
  const inWin = (t) => t != null && t >= win.since && t < win.until;
  const S = {
    sessions: 0, humanSessions: 0, automatedSessions: 0,
    prompts: 0, interrupts: 0, slash: new Map(),
    agents: new Map(), // name -> { label, sessions, prompts, activeMs, surfaces: Map }
    models: new Map(), projects: new Map(),
    hours: Array(24).fill(0), weekdays: Array(7).fill(0), grid: Array.from({ length: 7 }, () => Array(24).fill(0)), days: new Map(), months: new Map(),
    activeMs: 0, agentRunMs: 0, longestRun: null, longestSession: null,
    tools: new Map(), shell: new Map(), edits: new Map(), langs: new Map(), webs: 0, mcp: new Map(), skills: new Map(), plugins: new Map(), subagents: 0, plans: 0,
    userWords: new Map(), agentWords: new Map(),
    errors: 0, rateLimits: 0,
    abuse: new Map(), abusePrompts: 0, polite: 0, thanks: 0, pets: new Map(), capsPrompts: 0, nags: new Map(), nagPrompts: 0,
    phrases: new Map(), wordCounts: [], anchored: 0, longPrompts: 0, secretTopics: new Map(),
    intervals: [], first: null, last: null, untimedPrompts: 0,
  };
  const prompts = []; // { agent, ts, project, text, words, rage, polite, abuse }
  const skipped = [];

  for (const a of agents) {
    onProgress(a.label);
    let list = [];
    try {
      list = await a.sessions.list({ includeSubagents: false });
    } catch (e) {
      skipped.push(`${a.label}: ${e.message}`);
      continue;
    }
    for (const meta of list) {
      // Cheap skip: a chat last touched before the window cannot have events in it.
      if (meta.updatedAt && meta.updatedAt < win.since) continue;
      let s;
      try {
        s = await a.sessions.load(meta, { preferDb: true });
      } catch {
        continue;
      }
      digestSession(S, prompts, a, s, inWin);
    }
  }
  return { stats: finish(S, prompts, win), prompts, skipped };
}

function projectOf(cache, cwd) {
  if (!cwd) return null;
  if (cache.has(cwd)) return cache.get(cwd);
  let root = exists(cwd) ? repoRoot(cwd) : null;
  root ||= cwd;
  const p = root === HOME || root === "/" || /^\/(?:private\/)?(?:tmp|var\/folders)\b/.test(root) ? null : root;
  cache.set(cwd, p);
  return p;
}
const ROOTS = new Map();

function digestSession(S, prompts, a, s, inWin) {
  const fallbackTs = s.createdAt || s.updatedAt || null;
  const evs = s.events || [];
  const timed = evs.filter((e) => inWin(e.ts));
  const human = !AUTOMATED.has(s.surface);
  const userEvents = evs.filter((e) => e.type === "user" && inWin(e.ts ?? fallbackTs));
  if (!timed.length && !userEvents.length) return;
  // What the agents wrote is the spelling reference for the typo card: a word
  // the person typed that no agent ever wrote, one keystroke from one they did.
  // Counted once per chat, so an agent quoting the person's typo back in one chat
  // does not make it a word.
  const said = new Set();
  for (const e of evs) if (e.type === "assistant") for (const w of spellWords(e.text)) said.add(w);
  for (const w of said) inc(S.agentWords, w);

  S.sessions++;
  human ? S.humanSessions++ : S.automatedSessions++;
  const ag = S.agents.get(a.name) || { label: a.label, sessions: 0, prompts: 0, activeMs: 0, surfaces: new Map() };
  S.agents.set(a.name, ag);
  ag.sessions++;
  inc(ag.surfaces, s.surface || "unknown");
  const root = projectOf(ROOTS, s.cwd);
  const proj = root ? S.projects.get(root) || { root, name: path.basename(root), sessions: 0, prompts: 0, activeMs: 0, agents: new Set(), first: null, last: null } : null;
  if (proj) {
    S.projects.set(root, proj);
    proj.sessions++;
    proj.agents.add(a.label);
  }

  // Active time: consecutive events closer than IDLE count as work.
  let active = 0;
  let iv = null;
  for (let i = 0; i < timed.length; i++) {
    const t = timed[i].ts;
    if (i && t - timed[i - 1].ts <= IDLE && t >= timed[i - 1].ts) active += t - timed[i - 1].ts;
    if (!iv || t - iv[1] > LIVE_GAP) {
      if (iv) S.intervals.push(iv);
      iv = [t, t, a.label];
    } else iv[1] = Math.max(iv[1], t);
  }
  if (iv) S.intervals.push(iv);
  S.activeMs += active;
  ag.activeMs += active;
  if (proj) {
    proj.activeMs += active;
    for (const t of [timed[0]?.ts, timed[timed.length - 1]?.ts].filter(Boolean)) {
      proj.first = Math.min(proj.first ?? t, t);
      proj.last = Math.max(proj.last ?? t, t);
    }
  }
  if (timed.length && (!S.longestSession || active > S.longestSession.ms))
    S.longestSession = { ms: active, agent: a.label, project: proj?.name || null, day: dayKey(timed[0].ts), title: redact(s.title || "").slice(0, 90), prompts: userEvents.length };

  // Agent runs: from a prompt to the agent's last event before the next prompt.
  let run = null;
  const close = () => {
    if (!run || run.last <= run.start) return;
    const ms = run.last - run.start;
    S.agentRunMs += ms;
    if (!S.longestRun || ms > S.longestRun.ms)
      S.longestRun = { ms, agent: a.label, project: proj?.name || null, day: dayKey(run.start), tools: run.tools, prompt: redact(run.prompt).replace(/\s+/g, " ").slice(0, 160) };
  };
  for (const e of evs) {
    if (!inWin(e.ts)) continue;
    if (e.type === "user" && !machineText(e.text)) {
      close();
      run = interrupt(e.text) ? null : { start: e.ts, last: e.ts, tools: 0, prompt: ownWords(e.text) || e.text };
      continue;
    }
    if (!run) continue;
    if (e.ts - run.last > RUN_GAP) {
      close();
      run = null;
      continue;
    }
    run.last = Math.max(run.last, e.ts);
    if (e.type === "tool") run.tools++;
  }
  close();

  // Model, weighted by the prompts typed in this chat.
  const model = /^(?:<synthetic>|default|auto)$/i.test(s.model || "") ? null : s.model;

  // Tools.
  for (const e of evs) {
    if (!inWin(e.ts ?? fallbackTs)) continue;
    if (e.type === "error") {
      S.errors++;
      if (/usage limit|rate.?limit|\b429\b|too many requests|quota/i.test(e.text || "")) S.rateLimits++;
      continue;
    }
    if (e.type !== "tool") continue;
    const t = e.tool || {};
    inc(S.tools, t.kind || "other");
    if (t.kind === "shell") {
      const p = firstProgram(t.command);
      if (p) inc(S.shell, p);
    } else if (t.kind === "edit") {
      for (const p of t.paths || []) {
        inc(S.edits, p);
        const ext = (/\.([a-z0-9]+)$/i.exec(p) || [])[1]?.toLowerCase();
        if (ext && LANGS[ext]) inc(S.langs, LANGS[ext]);
      }
    } else if (t.kind === "web") S.webs++;
    else if (t.kind === "mcp") {
      const server = String(t.name || "").replace(/^mcp__/, "").split(/__|\./)[0];
      // Connector ids (uuids) and generic wrappers say nothing about what was used.
      // The desktop app's own plumbing (ccd_*, Claude_*) is not a connector anyone chose.
      if (server && !/^[0-9a-f]{8}-|^(?:calldynamictool|mcp)$|^ccd_|^Claude_/i.test(server)) {
        inc(S.mcp, server.replace(/^plugin_[^_]+_/, ""));
        const plug = /^plugin_([^_]+)_/.exec(server);
        if (plug) inc(S.plugins, plug[1]);
      }
    } else if (/^skill$/i.test(t.name || "")) {
      const sk = /"(?:skill|name)"\s*:\s*"([^"]+)"/.exec(t.summary || "");
      if (sk) {
        inc(S.skills, sk[1].split(":").pop());
        if (sk[1].includes(":")) inc(S.plugins, sk[1].split(":")[0]);
      }
    }
    else if (t.kind === "agent") S.subagents++;
    else if (t.kind === "plan") S.plans++;
  }

  // Prompts: only chats a person typed in, and not delegated jobs.
  if (!human) return;
  for (const e of userEvents) {
    let text = String(e.text || "").trim();
    const cmd = /<command-name>\/?([^<]+)<\/command-name>/.exec(text);
    if (cmd) text = `/${cmd[1].trim()}`;
    if (!text || delegated(text)) continue;
    if (interrupt(text)) {
      S.interrupts++;
      continue;
    }
    const ts = e.ts ?? fallbackTs;
    if (!e.ts) S.untimedPrompts++;
    S.prompts++;
    ag.prompts++;
    if (proj) proj.prompts++;
    if (model) inc(S.models, model);
    if (ts) {
      const d = new Date(ts);
      if (e.ts) S.hours[d.getHours()]++;
      if (e.ts) S.weekdays[d.getDay()]++;
      if (e.ts) S.grid[d.getDay()][d.getHours()]++;
      inc(S.days, dayKey(ts));
      inc(S.months, monthKey(ts));
      if (!S.first || ts < S.first.ts) S.first = { ts, agent: a.label, text };
      if (!S.last || ts > S.last.ts) S.last = { ts, agent: a.label, text };
    }
    if (/^\/[a-z][\w:-]*(?:\s|$)/i.test(text)) {
      inc(S.slash, text.split(/\s/)[0].toLowerCase());
      continue; // a slash command is not a prompt for phrasing stats
    }

    const raw = text;
    text = ownWords(raw);
    if (!text || text === "[pasted]") continue;
    const w = words(text);
    S.wordCounts.push(w);
    for (const x of spellWords(text)) inc(S.userWords, x);
    if (w >= 40) S.longPrompts++;
    if (ANCHOR.test(text)) S.anchored++;

    let abuseHits = 0;
    for (const [label, re] of ABUSE) {
      const n = (text.match(re) || []).length;
      if (n) {
        inc(S.abuse, label, n);
        abuseHits += n;
      }
    }
    if (abuseHits) S.abusePrompts++;
    const polite = (text.match(POLITE) || []).length;
    if (polite) S.polite++;
    if (THANKS.test(text)) S.thanks++;
    THANKS.lastIndex = 0;
    for (const [label, re] of PET_NAMES) {
      const n = (text.match(re) || []).length;
      if (n) inc(S.pets, label, n);
    }
    const letters = (text.match(/[a-z]/gi) || []).length;
    const upper = (text.match(/[A-Z]/g) || []).length;
    if (letters >= 12 && upper / letters >= 0.6 && w >= 3) S.capsPrompts++;
    let nagHits = 0;
    for (const [label, re] of NAGS) {
      if (re.test(text)) {
        inc(S.nags, label);
        nagHits++;
      }
    }
    if (nagHits && !/^(?:continue|go on|go ahead|proceed|keep going|carry on|next|resume)\b/i.test(text)) S.nagPrompts++;
    for (const [label, re] of SECRET_TOPICS) if (re.test(text)) inc(S.secretTopics, label);

    // Short prompts, normalized, are catchphrase candidates.
    if (w <= 6) {
      const norm = text.toLowerCase().replace(/[^\p{L}\p{N}\s']/gu, " ").replace(/\s+/g, " ").trim();
      if (norm && norm.length <= 48) inc(S.phrases, norm);
    }
    prompts.push({ agent: a.label, ts, project: proj?.name || null, text, words: w, rage: rageScore(text, abuseHits, nagHits), polite, abuse: abuseHits });
  }
}

// Agents running at the same time: sweep over the active intervals of every chat.
function peakParallel(intervals) {
  const pts = [];
  for (const [s, e, label] of intervals) {
    pts.push([s, 1, label]);
    pts.push([e + 1, -1, label]);
  }
  pts.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  let cur = 0;
  let best = { n: 0, at: null, agents: [] };
  const live = new Map();
  for (const [t, d, label] of pts) {
    cur += d;
    live.set(label, (live.get(label) || 0) + d);
    if (cur > best.n) best = { n: cur, at: t, agents: [...live.entries()].filter(([, n]) => n > 0).map(([l, n]) => `${l} ×${n}`) };
  }
  return { n: best.n, day: best.at ? dayKey(best.at) : null, hour: best.at ? new Date(best.at).getHours() : null, agents: best.agents };
}

function streak(days) {
  const keys = [...days.keys()].sort();
  let best = { n: 0, from: null, to: null };
  let cur = { n: 0, from: null, to: null };
  let prev = null;
  for (const k of keys) {
    const t = new Date(`${k}T12:00:00`).getTime();
    if (prev != null && Math.round((t - prev) / (24 * 60 * MIN)) === 1) cur = { n: cur.n + 1, from: cur.from, to: k };
    else cur = { n: 1, from: k, to: k };
    if (cur.n > best.n) best = { ...cur };
    prev = t;
  }
  return best;
}

// Commits and lines by this person in a repo, inside the window. Lockfiles and
// build output are left out of line counts so one `npm install` is not a career.
function gitStats(root, win) {
  if (!exists(path.join(root, ".git")) && !repoRoot(root)) return null;
  const email = (git(root, ["config", "user.email"]) || "").trim();
  if (!email) return null;
  const since = new Date(win.since).toISOString();
  const until = new Date(Math.min(win.until, Date.now() + MIN)).toISOString();
  const out = git(root, ["log", "--all", "--no-merges", `--author=${email}`, `--since=${since}`, `--until=${until}`, "--numstat", "--pretty=format:@@%H"], { timeout: 20000 });
  if (out == null) return null;
  let commits = 0, added = 0, removed = 0;
  for (const line of out.split("\n")) {
    if (line.startsWith("@@")) {
      commits++;
      continue;
    }
    const m = /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(line);
    if (!m) continue;
    if (/(?:^|\/)(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|Cargo\.lock|poetry\.lock|go\.sum|composer\.lock|Gemfile\.lock)$|(?:^|\/)(?:dist|build|node_modules|vendor|\.next|coverage)\/|\.min\.(?:js|css)$|\.(?:png|jpe?g|gif|webp|ico|pdf|zip|woff2?)$/.test(m[3])) continue;
    if (m[1] !== "-") added += Number(m[1]);
    if (m[2] !== "-") removed += Number(m[2]);
  }
  return { commits, added, removed };
}

function describeRepo(root) {
  for (const f of ["package.json"]) {
    try {
      const d = JSON.parse(readText(path.join(root, f)));
      if (d.description) return String(d.description).slice(0, 200);
    } catch {}
  }
  for (const f of ["README.md", "readme.md", "README"]) {
    try {
      const lines = readText(path.join(root, f)).split("\n").map((l) => l.trim());
      const para = lines.find((l) => l && !/^(?:#|!\[|<|\[!|---|```|\|)/.test(l));
      if (para) return para.replace(/[*_`]/g, "").slice(0, 200);
    } catch {}
  }
  return null;
}

function finish(S, prompts, win) {
  const totalPrompts = S.prompts;
  const share = (n) => (totalPrompts ? n / totalPrompts : 0);
  const phrasing = S.wordCounts.length;
  const pshare = (n) => (phrasing ? n / phrasing : 0);

  const agents = [...S.agents.entries()]
    .map(([name, x]) => ({ name, label: x.label, sessions: x.sessions, prompts: x.prompts, hours: +(x.activeMs / 3600000).toFixed(1), surfaces: Object.fromEntries(x.surfaces) }))
    .filter((x) => x.sessions)
    .sort((x, y) => y.prompts - x.prompts || y.hours - x.hours);
  const totalHours = S.activeMs / 3600000;

  const models = top(S.models, 8).map(([id, n]) => ({ id, name: prettyModel(id) || id, prompts: n, share: +share(n).toFixed(3) }));
  // Merge models that print the same.
  const mergedModels = [];
  for (const m of models) {
    const hit = mergedModels.find((x) => x.name === m.name);
    if (hit) {
      hit.prompts += m.prompts;
      hit.share = +(hit.share + m.share).toFixed(3);
    } else mergedModels.push({ ...m });
  }

  const projects = [...S.projects.values()]
    .filter((p) => p.prompts || p.activeMs > 10 * MIN)
    .sort((x, y) => y.activeMs - x.activeMs || y.prompts - x.prompts)
    .slice(0, 12)
    .map((p) => ({
      name: p.name, root: p.root.replace(HOME, "~"), sessions: p.sessions, prompts: p.prompts, hours: +(p.activeMs / 3600000).toFixed(1),
      agents: [...p.agents], first: p.first ? dayKey(p.first) : null, last: p.last ? dayKey(p.last) : null,
    }));
  for (const p of projects.slice(0, 8)) {
    const root = p.root.replace(/^~/, HOME);
    p.git = exists(root) ? gitStats(root, win) : null;
    p.about = exists(root) ? describeRepo(root) : null;
  }
  const shipped = projects.reduce((m, p) => ({ commits: m.commits + (p.git?.commits || 0), added: m.added + (p.git?.added || 0), removed: m.removed + (p.git?.removed || 0) }), { commits: 0, added: 0, removed: 0 });

  const hours = S.hours;
  const peakHour = hours.indexOf(Math.max(...hours));
  const timedPrompts = hours.reduce((a, b) => a + b, 0);
  const night = [22, 23, 0, 1, 2, 3, 4].reduce((m, h) => m + hours[h], 0);
  const early = [5, 6, 7, 8].reduce((m, h) => m + hours[h], 0);
  const office = [9, 10, 11, 12, 13, 14, 15, 16, 17].reduce((m, h) => m + hours[h], 0);
  const nightShare = timedPrompts ? night / timedPrompts : 0;
  const earlyShare = timedPrompts ? early / timedPrompts : 0;
  const chronotype = nightShare >= 0.3 ? "Night owl" : earlyShare >= 0.2 ? "Early bird" : office / (timedPrompts || 1) >= 0.65 ? "Nine-to-fiver" : "All-day grinder";
  const busiest = top(S.days, 1)[0] || null;
  const favDay = S.weekdays.indexOf(Math.max(...S.weekdays));

  const abuseTotal = [...S.abuse.values()].reduce((a, b) => a + b, 0);
  const kindness = share(S.polite);
  const abuseShare = share(S.abusePrompts);
  const capsShare = share(S.capsPrompts);
  const survival = Math.max(1, Math.min(99, Math.round(62 + 140 * kindness - 260 * abuseShare - 60 * capsShare)));

  const med = median(S.wordCounts);
  const craft = Math.round(
    Math.min(1, med / 45) * 40 + Math.min(1, pshare(S.longPrompts) / 0.35) * 20 + Math.min(1, pshare(S.anchored) / 0.4) * 20 +
      Math.min(1, S.plans / Math.max(1, S.humanSessions) / 0.5) * 10 + (1 - Math.min(1, pshare(S.nagPrompts) / 0.25)) * 10,
  );
  const level = craft >= 85 ? "Principal Agent Whisperer" : craft >= 70 ? "Staff Prompt Engineer" : craft >= 50 ? "Senior Agent Wrangler" : craft >= 30 ? "Prompt Apprentice" : "Vibe Coder";

  const secretScore = Math.min(95, Math.round(
    8 + Math.min(30, (S.secretTopics.get("payments") || 0) / 3) + Math.min(20, (S.secretTopics.get("auth & keys") || 0) / 4) +
      Math.min(15, (S.secretTopics.get("infra") || 0) / 6) + Math.min(10, (S.secretTopics.get("security") || 0) / 2) +
      Math.min(10, (S.secretTopics.get("customer data") || 0) / 3) + Math.min(10, shipped.commits / 60) + nightShare * 10,
  ));

  const phrases = top(S.phrases, 15).filter(([, n]) => n >= 2).map(([text, n]) => ({ text, n }));
  const rageTop = [...prompts].filter((p) => p.words <= 450 && p.abuse).sort((x, y) => y.rage - x.rage)[0] || null;

  const parallel = peakParallel(S.intervals);
  const longest = [...prompts].sort((x, y) => y.words - x.words)[0] || null;
  const mostEdited = top(S.edits, 1)[0] || null;

  return {
    version: 1,
    window: { label: win.label, title: win.title, since: new Date(win.since).toISOString(), until: new Date(win.until).toISOString() },
    generatedAt: new Date().toISOString(),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    totals: {
      sessions: S.sessions, humanSessions: S.humanSessions, automatedSessions: S.automatedSessions, prompts: totalPrompts,
      hours: +totalHours.toFixed(1), agentRunHours: +(S.agentRunMs / 3600000).toFixed(1), activeDays: S.days.size,
      toolCalls: [...S.tools.values()].reduce((a, b) => a + b, 0), shellCommands: S.tools.get("shell") || 0, edits: S.tools.get("edit") || 0,
      filesEdited: S.edits.size, webLookups: S.webs, subagents: S.subagents, planSteps: S.plans, errors: S.errors, rateLimits: S.rateLimits,
      interrupts: S.interrupts, untimedPrompts: S.untimedPrompts,
    },
    agents,
    models: mergedModels,
    projects,
    shipped,
    time: {
      hours, grid: S.grid, peakHour, chronotype, nightShare: +nightShare.toFixed(3), earlyShare: +earlyShare.toFixed(3),
      weekdays: S.weekdays, favoriteDay: WEEKDAYS[favDay], busiestDay: busiest ? { day: busiest[0], prompts: busiest[1] } : null,
      months: Object.fromEntries([...S.months.entries()].sort()), streak: streak(S.days),
      daily: Object.fromEntries([...S.days.entries()].sort()),
      first: S.first ? { day: dayKey(S.first.ts), agent: S.first.agent, text: redact(S.first.text).replace(/\s+/g, " ").slice(0, 140) } : null,
    },
    marathon: { longestRun: S.longestRun, longestSession: S.longestSession, parallel },
    phrasing: {
      medianWords: med, longPromptShare: +pshare(S.longPrompts).toFixed(3), anchoredShare: +pshare(S.anchored).toFixed(3),
      longest: longest ? { words: longest.words, agent: longest.agent, day: longest.ts ? dayKey(longest.ts) : null } : null,
      catchphrases: phrases, nags: top(S.nags, 12).map(([label, n]) => ({ label, n })), nagShare: +pshare(S.nagPrompts).toFixed(3),
      slashCommands: top(S.slash, 6).map(([cmd, n]) => ({ cmd, n })),
      craftScore: craft, level,
    },
    mood: {
      abuse: top(S.abuse, 8).map(([word, n]) => ({ word, shown: word, n })), abuseTotal, abusePrompts: S.abusePrompts, abuseShare: +abuseShare.toFixed(3),
      capsPrompts: S.capsPrompts, polite: S.polite, thanks: S.thanks, kindness: +kindness.toFixed(3),
      petNames: top(S.pets, 5).map(([name, n]) => ({ name, n })), survival,
      crashOut: rageTop ? { text: clipSentence(redact(rageTop.text), 170), agent: rageTop.agent, day: rageTop.ts ? dayKey(rageTop.ts) : null } : null,
    },
    craft: {
      topShell: top(S.shell, 6).map(([cmd, n]) => ({ cmd, n })),
      languages: top(S.langs, 5).map(([lang, n]) => ({ lang, n })),
      mostEditedFile: mostEdited ? { file: path.basename(mostEdited[0]), n: mostEdited[1] } : null,
      mcp: top(S.mcp, 5).map(([server, n]) => ({ server, n })),
      skills: top(S.skills, 5).map(([skill, n]) => ({ skill, n })),
      plugins: top(S.plugins, 5).map(([plugin, n]) => ({ plugin, n })),
    },
    typos: findTypos(S.userWords, S.agentWords),
    honeytrap: { score: secretScore, topics: top(S.secretTopics, 6).map(([topic, n]) => ({ topic, n })) },
  };
}

// --------------------------------------------------------------- sampling

// Seeded so a re-render reads the same sample; --reshuffle picks a new seed.
function rng(seed) {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}

// A small slice of prompts for the agent's creative read: random ones spread
// across agents, plus the angriest, the kindest and the longest. Redacted and
// clipped, so a model reads a few thousand words, never the whole year.
export function sample(prompts, { n = 120, seed = Date.now() } = {}) {
  const rand = rng(seed);
  const pool = prompts.filter((p) => p.words >= 2 && !/^\/[a-z]/i.test(p.text));
  const byAgent = new Map();
  for (const p of pool) (byAgent.get(p.agent) || byAgent.set(p.agent, []).get(p.agent)).push(p);
  const picked = new Set();
  for (const [, list] of byAgent) {
    const want = Math.max(4, Math.round((n * list.length) / Math.max(1, pool.length)));
    const copy = [...list];
    for (let i = 0; i < want && copy.length; i++) picked.add(copy.splice(Math.floor(rand() * copy.length), 1)[0]);
  }
  const fmt = (p, len = 280) => ({
    agent: p.agent, day: p.ts ? dayKey(p.ts) : null, hour: p.ts ? new Date(p.ts).getHours() : null, project: p.project,
    words: p.words, text: redact(p.text).replace(/\s+/g, " ").trim().slice(0, len) + (p.text.length > len ? "…" : ""),
  });
  const sortT = (xs) => xs.sort((x, y) => (x.ts || 0) - (y.ts || 0));
  return {
    seed,
    random: sortT([...picked]).slice(0, n).map((p) => fmt(p)),
    angriest: [...pool].filter((p) => p.words <= 450 && (p.abuse || p.rage >= 6)).sort((x, y) => y.rage - x.rage).slice(0, 12).map((p) => fmt(p, 220)),
    kindest: [...pool].filter((p) => p.polite && p.words <= 120).sort((x, y) => y.polite / y.words - x.polite / x.words || rand() - 0.5).slice(0, 8).map((p) => fmt(p, 200)),
  };
}
