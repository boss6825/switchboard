// Small helpers shared by every module. Zero dependencies.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { bold, dim } from "./ui.mjs";

export class SbError extends Error {}
// Wrong command line (unknown option, missing value): exits 2 and points at --help.
export class UsageError extends SbError {}

// Throw a user-facing error; the CLI entry point prints it without a stack.
export function die(msg) {
  throw new SbError(msg);
}

export function usage(msg) {
  throw new UsageError(msg);
}

export function readJSON(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

export function writeJSON(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

export function exists(p) {
  try {
    fs.accessSync(p);
    return true;
  } catch {
    return false;
  }
}

export function isDir(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

export function home(...parts) {
  return path.join(process.env.SWITCHBOARD_USER_HOME || os.homedir(), ...parts);
}

export function tilde(p) {
  const h = process.env.SWITCHBOARD_USER_HOME || os.homedir();
  // Only the home folder itself or something inside it: /Users/ann2 is not under /Users/ann.
  return p && p.startsWith(h) && (p.length === h.length || /[\\/]/.test(p[h.length]) || /[\\/]$/.test(h)) ? `~${p.slice(h.length)}` : p;
}

// Common install locations that are often missing from a non-login PATH
// (agents run tool commands in shells that may not source the user's rc files).
const EXTRA_BIN_DIRS = [".local/bin", ".opencode/bin", ".bun/bin", ".npm-global/bin", ".cursor/bin"];

const WIN = process.platform === "win32";

// On Windows a command runs through one of the PATHEXT extensions (claude.cmd,
// agy.exe); a file without one, such as the sh script npm also writes next to
// claude.cmd, cannot be started. A name that already has an extension is used as is.
function exeNames(bin) {
  if (!WIN || path.extname(bin)) return [bin];
  const exts = (process.env.PATHEXT || ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean);
  return exts.map((e) => bin + e.toLowerCase());
}

const isFile = (p) => {
  try {
    fs.accessSync(p, fs.constants.X_OK);
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};

export function which(bin) {
  if (!bin) return null;
  if (bin.includes("/") || (WIN && (bin.includes("\\") || path.isAbsolute(bin)))) return exeNames(bin).find(isFile) || null;
  const dirs = (process.env.PATH || "").split(path.delimiter).filter(Boolean);
  if (!process.env.SWITCHBOARD_STRICT_PATH) {
    dirs.push(...EXTRA_BIN_DIRS.map((d) => home(d)), "/opt/homebrew/bin", "/usr/local/bin");
  }
  for (const dir of dirs) {
    for (const name of exeNames(bin)) {
      const p = path.join(dir, name);
      if (isFile(p)) return p;
    }
  }
  return null;
}

// What to actually start for a CLI path. Elsewhere that is the path itself. On
// Windows, Node refuses to start a .cmd/.bat without a shell (EINVAL), and a
// shell would re-parse the arguments, which include the task text for some
// agents. So read the launcher script npm (or a user) wrote, find the program it
// runs, and start that directly: an .exe as is, a .js file with this Node.
export function launcher(bin, args = []) {
  if (!WIN) return { cmd: bin, args };
  const ext = path.extname(bin).toLowerCase();
  if ([".js", ".mjs", ".cjs"].includes(ext)) return { cmd: process.execPath, args: [bin, ...args] };
  if (ext !== ".cmd" && ext !== ".bat") return { cmd: bin, args };
  const target = cmdTarget(bin);
  if (!target)
    die(`cannot start ${bin} safely: it is a ${ext} script that does not name the program it runs. Point Switchboard at that program (an .exe or .js file): ${CLI} policy set <agent> bin <path>`);
  return launcher(target, args);
}

// The program a .cmd launcher runs: the last quoted "%dp0%\..." (or "%~dp0\...")
// path to an .exe or .js file, skipping a bundled node.exe. npm's cmd-shim writes
// that form, e.g.  "%dp0%\node_modules\@openai\codex\bin\codex.js" %*
export function cmdTarget(file) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
  const quoted = [...text.matchAll(/"((?:%~dp0|%dp0%)[^"]*?\.(?:exe|js|mjs|cjs))"/gi)].map((m) => m[1]);
  const prog = quoted.filter((q) => !/[\\/]node\.exe$/i.test(q)).pop();
  if (!prog) return null;
  // The script writes Windows separators; split on both so this also works where `\` is not one.
  const p = path.join(path.dirname(file), ...prog.replace(/^(?:%~dp0|%dp0%)[\\/]?/i, "").split(/[\\/]/));
  // Exists is enough: a .js file is run by node and needs no execute bit.
  try {
    return fs.statSync(p).isFile() ? p : null;
  } catch {
    return null;
  }
}

// Environment for a child agent process. When Switchboard itself runs inside a
// Claude Code session, that session exports variables meant only for its own
// tools (CLAUDECODE, CLAUDE_CODE_SIMPLE=1 "bare mode", ANTHROPIC_BASE_URL, ...).
// A child `claude` that inherits them ignores its saved login and reports
// "Not logged in". A sub-agent is a fresh session, so drop them.
const KEEP_CLAUDE_VARS = /^CLAUDE_CODE_(OAUTH_TOKEN|USE_BEDROCK|USE_VERTEX|USE_FOUNDRY|SKIP_.*_AUTH|MAX_OUTPUT_TOKENS|GIT_BASH_PATH)$/;

// Each vendor's own credentials. A sub-agent from one vendor never receives
// another vendor's keys (a shell command it runs could print them into a
// transcript that goes to its provider). OpenCode is multi-provider and reads
// provider keys from the environment by design, so it keeps the API keys.
const VENDOR_KEYS = {
  claude: /^(ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN|CLAUDE_CODE_OAUTH_TOKEN)$/,
  codex: /^(OPENAI_API_KEY|CODEX_API_KEY)$/,
  cursor: /^CURSOR_API_KEY$/,
  opencode: /^OPENCODE_API_KEY$/,
  antigravity: /^GEMINI_API_KEY$/,
};
const PROVIDER_KEYS = /^(ANTHROPIC_API_KEY|OPENAI_API_KEY|GEMINI_API_KEY)$/;

export function childEnv(extra = {}, forAgent = null) {
  const env = { ...process.env };
  if (forAgent) {
    for (const k of Object.keys(env)) {
      const owner = Object.keys(VENDOR_KEYS).find((v) => VENDOR_KEYS[v].test(k));
      if (!owner || owner === forAgent) continue;
      if (forAgent === "opencode" && PROVIDER_KEYS.test(k)) continue;
      delete env[k];
    }
  }
  if (env.CLAUDECODE || env.CLAUDE_CODE_ENTRYPOINT) {
    for (const k of Object.keys(env)) {
      if (k === "CLAUDECODE" || k === "CLAUDE_PID" || k === "CLAUDE_EFFORT") delete env[k];
      else if (/^CLAUDE_CODE_/.test(k) && !KEEP_CLAUDE_VARS.test(k)) delete env[k];
      else if (/^(CLAUDE_AGENT_SDK_|CLAUDE_PLUGIN_|CODEX_COMPANION_)/.test(k)) delete env[k];
    }
    if (/^https:\/\/api\.anthropic\.com\/?$/.test(env.ANTHROPIC_BASE_URL || "")) delete env.ANTHROPIC_BASE_URL;
  }
  return { ...env, ...extra };
}

// spawnSync with sane defaults; never throws, returns { ok, code, out, err }.
export function run(bin, args, opts = {}) {
  let l;
  try {
    l = launcher(bin, args);
  } catch (e) {
    return { ok: false, code: null, out: "", err: e.message };
  }
  const r = spawnSync(l.cmd, l.args, {
    encoding: "utf8",
    timeout: opts.timeout ?? 30000,
    maxBuffer: 64 * 1024 * 1024,
    input: opts.input,
    cwd: opts.cwd,
    env: opts.env || childEnv(),
    windowsHide: true, // no console window when the caller has none (the job supervisor)
  });
  return {
    ok: r.status === 0,
    code: r.status,
    out: r.stdout || "",
    err: r.stderr || (r.error ? r.error.message : ""),
  };
}

// Stop a process and everything it started. Elsewhere the process is a group
// leader (spawned detached), so signal the group. Windows has no process groups:
// taskkill /T walks the tree, and /F because Windows has no SIGTERM to ask nicely
// with (process.kill there ends a process at once anyway). Throws if nothing was stopped.
export function killTree(pid, sig = "SIGTERM") {
  if (!pid) throw new Error("no pid");
  // Tests only: simulate kills that do not fully work. "noop": reports success but
  // stops nothing (an ignored signal, a denied taskkill). "root": stops the process
  // but none of its children. "first": only the first kill in this process works,
  // and only on its root (the agent dies, what it started cannot be stopped).
  const fake = process.env.SWITCHBOARD_TEST_KILL;
  if (fake === "noop" || (fake === "first" && killTree.used)) return;
  if (fake === "root" || fake === "first") {
    killTree.used = true;
    return process.kill(pid, "SIGKILL");
  }
  if (process.platform !== "win32") return process.kill(-pid, sig);
  const r = spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  if (r.status !== 0) throw new Error(`taskkill exited ${r.status}`);
}

// A process and everything it started, as pids, so a caller can check later that
// all of them are gone. Windows only (elsewhere the process group stands for the
// tree): there a child keeps its parent's pid after the parent exits, so the tree
// can still be found once the root is dead. A pid counts as a descendant only if
// it started after its parent, which rules out a reused parent pid. Returns [pid]
// if the process table cannot be read.
export function processTree(pid) {
  if (!pid || process.platform !== "win32") return pid ? [pid] : [];
  // By full path: PowerShell's folder is not always on PATH (the supervisor may run
  // with a minimal one), and Windows only searches System32 itself on its own.
  const powershell = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const r = spawnSync(
    powershell,
    ["-NoProfile", "-NonInteractive", "-Command", "Get-CimInstance Win32_Process | ForEach-Object { \"$($_.ProcessId) $($_.ParentProcessId) $($_.CreationDate.ToFileTimeUtc())\" }"],
    { encoding: "utf8", windowsHide: true, timeout: 20000 },
  );
  if (r.status !== 0 || !r.stdout) return [pid];
  const born = new Map();
  const kids = new Map();
  for (const line of r.stdout.split(/\r?\n/)) {
    const [p, pp, t] = line.trim().split(" ").map(Number);
    if (!p) continue;
    born.set(p, t);
    if (!kids.has(pp)) kids.set(pp, []);
    kids.get(pp).push(p);
  }
  const out = [pid];
  for (let i = 0; i < out.length; i++) {
    const parent = out[i];
    for (const k of kids.get(parent) || []) {
      if (k === parent || out.includes(k)) continue;
      if (born.has(parent) && born.get(k) < born.get(parent)) continue; // older than its "parent": pid was reused
      out.push(k);
    }
  }
  return out;
}


export function pidAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}

// On Windows the JS realpath leaves 8.3 short names alone (C:\Users\RUNNER~1\...),
// while git and most tools report the long name (C:\Users\runneradmin\...), so two
// paths to one folder compared unequal. The native one expands them (and fixes the
// drive-letter case). Everywhere else the two behave the same.
const resolveReal = process.platform === "win32" ? fs.realpathSync.native : fs.realpathSync;

export function realPath(p) {
  try {
    return resolveReal(p);
  } catch {
    return p;
  }
}

// realpath that also works for paths that no longer exist (resolves the
// nearest existing parent), so /var/x and /private/var/x compare equal on macOS.
const canonCache = new Map();
export function canon(p) {
  if (!p) return p;
  if (canonCache.has(p)) return canonCache.get(p);
  let out;
  try {
    out = resolveReal(p);
  } catch {
    const parent = path.dirname(p);
    out = parent === p ? p : path.join(canon(parent), path.basename(p));
  }
  canonCache.set(p, out);
  return out;
}

export function isTrue(v) {
  return v === true || ["true", "1", "yes", "on"].includes(String(v).toLowerCase());
}

export function fmtDuration(ms) {
  if (ms == null || Number.isNaN(ms)) return "-";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m${String(s % 60).padStart(2, "0")}s`;
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}m`;
}

export function clock(ts) {
  return new Date(ts).toISOString().slice(11, 19);
}

// "2026-10-29 17:43" in UTC; compact enough for tables.
export function stamp(ts) {
  if (!ts) return "-";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toISOString().slice(0, 16).replace("T", " ");
}

export function ago(ts, now = Date.now()) {
  if (!ts) return "-";
  const s = Math.max(0, Math.round((now - new Date(ts).getTime()) / 1000));
  if (s < 90) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 90) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 36) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

export function oneLine(s, n = 120) {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

// Keep the start and end of a long text; the middle is usually the least useful.
export function clip(s, n) {
  const t = String(s ?? "");
  if (!n || t.length <= n) return t;
  const head = Math.ceil(n * 0.6);
  const tail = n - head;
  return `${t.slice(0, head)}\n[… ${t.length - n} characters cut …]\n${t.slice(t.length - tail)}`;
}

export function stripAnsi(s) {
  return String(s ?? "").replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");
}

export function toMs(v) {
  if (v == null || v === "") return null;
  if (typeof v === "number") return v < 1e12 ? v * 1000 : v; // seconds or ms
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
}

// Glob with * and ?, case-insensitive, matched against the whole string.
export function globRe(pattern) {
  const src = String(pattern)
    .split("")
    .map((c) => (c === "*" ? ".*" : c === "?" ? "." : c.replace(/[.+^${}()|[\]\\]/g, "\\$&")))
    .join("");
  return new RegExp(`^${src}$`, "i");
}

export function matchesAny(value, patterns) {
  if (!value) return false;
  return (patterns || []).some((p) => globRe(p).test(value));
}

export function cmpVersion(a, b) {
  const x = String(a).split(".").map(Number);
  const y = String(b).split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d;
  }
  return 0;
}

// Minimal flag parser: --flag value, --flag=value, boolean flags, positionals.
// spec: { name: "bool" | "value" | "list" | "optional" }, aliases: { "-n": "lines" }
export function parseArgs(argv, spec, aliases = {}) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    let a = argv[i];
    if (aliases[a]) a = `--${aliases[a]}`;
    if (a === "--") {
      out._.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith("--")) {
      let [key, val] = a.slice(2).split(/=(.*)/s, 2);
      const kind = spec[key];
      if (!kind) usage(`unknown option --${key}`);
      if (kind === "bool") out[key] = true;
      else if (kind === "optional") out[key] = val ?? true;
      else {
        if (val === undefined) {
          val = argv[++i];
          if (val === undefined) usage(`--${key} needs a value`);
        }
        if (kind === "list") (out[key] ||= []).push(val);
        else out[key] = val;
      }
    } else out._.push(a);
  }
  return out;
}

export function readStdin() {
  if (process.stdin.isTTY) return "";
  try {
    return fs.readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

// Read a text file that may be zstd-compressed (Codex archives old sessions as .jsonl.zst).
export function readText(file) {
  if (!file.endsWith(".zst")) return fs.readFileSync(file, "utf8");
  const buf = fs.readFileSync(file);
  if (typeof zlib.zstdDecompressSync === "function") return zlib.zstdDecompressSync(buf).toString("utf8");
  const r = spawnSync("zstd", ["-dc"], { input: buf, maxBuffer: 512 * 1024 * 1024, windowsHide: true });
  if (r.status === 0) return r.stdout.toString("utf8");
  die(`cannot read ${file}: needs Node 22.15+ or the zstd command`);
}

// Optional system files such as desktop settings and word lists may be absent or unreadable.
export function readOptionalText(file) {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

// Read only the first `bytes` of a file (for cheap header scans of big transcripts).
export function readHead(file, bytes = 262144) {
  if (file.endsWith(".zst")) return readText(file).slice(0, bytes);
  const fd = fs.openSync(file, "r");
  try {
    const buf = Buffer.alloc(bytes);
    const n = fs.readSync(fd, buf, 0, bytes, 0);
    return buf.subarray(0, n).toString("utf8");
  } finally {
    fs.closeSync(fd);
  }
}

// Parse JSONL text; skips blank and malformed lines (a transcript being written
// right now can end in a half line).
export function parseJsonl(text) {
  const out = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line));
    } catch {}
  }
  return out;
}

export function walk(dir, { match, maxDepth = 8 } = {}) {
  const out = [];
  const go = (d, depth) => {
    let entries;
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        if (depth < maxDepth) go(p, depth + 1);
      } else if (!match || match(p, e.name)) out.push(p);
    }
  };
  go(dir, 0);
  return out;
}

export function mtime(p) {
  try {
    return fs.statSync(p).mtimeMs;
  } catch {
    return null;
  }
}

// paint(paddedCell, column) styles body cells after padding, so colors never
// throw the columns off. Headers are bold and the rule dim, on a terminal only.
export function table(rows, headers, { paint } = {}) {
  const all = [headers, ...rows].map((r) => r.map((c) => String(c ?? "")));
  const widths = headers.map((_, i) => Math.max(...all.map((r) => [...r[i]].length)));
  return all
    .map((r, ri) => {
      const cells = r.map((c, i) => (i === r.length - 1 ? c : c + " ".repeat(widths[i] - [...c].length)));
      if (ri === 0) return `${bold(cells.join("  "))}\n${dim(widths.map((w) => "-".repeat(w)).join("  "))}`;
      return (paint ? cells.map((c, i) => paint(c, i)) : cells).join("  ");
    })
    .join("\n");
}

// The command to show in hints and help: "sw" when that is how we were run, or
// when `sw` on PATH is this same script (fewer tokens for agents reading the
// output); otherwise "switchboard". CLI_ON_PATH: whether CLI runs this script.
const self = realPath(process.argv[1] || "");
const runs = (bin) => {
  const p = which(bin);
  if (!p) return false;
  if (realPath(p) === self) return true;
  // Windows: npm's sw.cmd (npm install -g) is a launcher; compare the script it runs.
  return process.platform === "win32" && /\.(cmd|bat)$/i.test(p) && realPath(cmdTarget(p) || "") === self;
};
// On Windows the sw.cmd / switchboard.cmd launcher runs `node switchboard.mjs`, so
// argv[1] no longer shows which name was typed; the launcher says so in
// SWITCHBOARD_COMMAND (and that name is on PATH, since it was just run).
const viaLauncher = ["sw", "switchboard"].includes(process.env.SWITCHBOARD_COMMAND) ? process.env.SWITCHBOARD_COMMAND : null;
export const CLI = viaLauncher || (path.basename(process.argv[1] || "") === "sw" || runs("sw") ? "sw" : "switchboard");
export const CLI_ON_PATH = !!viaLauncher || path.basename(process.argv[1] || "") === CLI || runs(CLI);
