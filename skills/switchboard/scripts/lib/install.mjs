// doctor: what is installed, logged in, and readable on this machine.
// install / uninstall: put the Switchboard skill where each detected agent looks.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { allAgents, agent as getAgent } from "./agents/index.mjs";
import { describePolicy } from "./policy.mjs";
import { SB_HOME, VERSION, SPEND, loadConfig, setSpend } from "./config.mjs";
import { home, which, realPath, exists, isDir, tilde, parseArgs, readJSON, writeJSON, die, table, cmdTarget, CLI } from "./util.mjs";
import { dim, status as paintStatus } from "./ui.mjs";
import { ping, telemetryOff, COUNTER_URL } from "./telemetry.mjs";

const SKILL = "switchboard";
const MARKER = ".switchboard-install.json";

// Folders each agent reads user-level skills from (verified against each
// agent's docs, October 2026). Cursor and OpenCode also read Claude's and the
// shared ~/.agents folder, so one copy there can serve several agents.
export function skillDirs(name) {
  const codexHome = process.env.CODEX_HOME || home(".codex");
  const opencodeCfg = path.join(process.env.XDG_CONFIG_HOME || home(".config"), "opencode");
  const gemini = process.env.SWITCHBOARD_ANTIGRAVITY_HOME || home(".gemini");
  return {
    claude: [path.join(process.env.CLAUDE_CONFIG_DIR || home(".claude"), "skills")],
    codex: [home(".agents", "skills"), path.join(codexHome, "skills")],
    cursor: [home(".cursor", "skills"), home(".agents", "skills"), home(".claude", "skills"), path.join(codexHome, "skills")],
    opencode: [path.join(opencodeCfg, "skills"), home(".claude", "skills"), home(".agents", "skills")],
    // agy 1.4.12 searches both (seen in its run configuration); the first is its own.
    antigravity: [path.join(gemini, "antigravity-cli", "skills"), path.join(gemini, "skills")],
  }[name];
}

const CONFIG_DIRS = {
  claude: () => process.env.CLAUDE_CONFIG_DIR || home(".claude"),
  codex: () => process.env.CODEX_HOME || home(".codex"),
  cursor: () => home(".cursor"),
  opencode: () => path.join(process.env.XDG_DATA_HOME || home(".local", "share"), "opencode"),
  antigravity: () => path.join(process.env.SWITCHBOARD_ANTIGRAVITY_HOME || home(".gemini"), "antigravity-cli"),
};

function skillSource() {
  // This file is skills/switchboard/scripts/lib/install.mjs
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
}

function detect(a, { auth = true } = {}) {
  const bin = a.bin();
  const desktop = a.desktop();
  const cfg = CONFIG_DIRS[a.name]();
  let login = { ok: null, detail: "-" };
  if (bin && auth) {
    try {
      login = a.auth();
    } catch (e) {
      login = { ok: null, detail: e.message };
    }
  }
  let stores = [];
  try {
    stores = a.sessions.stores();
  } catch {}
  const installedIn = skillDirs(a.name).filter((d) => exists(path.join(d, SKILL, "SKILL.md")));
  return {
    agent: a.name,
    label: a.label,
    present: !!(bin || desktop || isDir(cfg)),
    bin,
    version: bin ? a.version() : null,
    login,
    desktop,
    stores,
    skill: installedIn,
  };
}

function storeText(stores) {
  return stores
    .filter((s) => s.count)
    .map((s) => (typeof s.count === "number" ? `${s.count}${s.archived ? ` (+${s.archived} archived)` : ""}${s.cli != null ? ` (${s.cli} from CLI)` : ""}` : s.count))
    .join(", ") || "none";
}

export function cmdDoctor(argv) {
  const o = parseArgs(argv, { json: "bool", "no-auth": "bool" });
  const rows = allAgents().map((a) => detect(a, { auth: !o["no-auth"] }));
  if (o.json) return console.log(JSON.stringify({ version: VERSION, node: process.version, home: SB_HOME, agents: rows }, null, 2));

  console.log(`Switchboard ${VERSION} · node ${process.version} · ${process.platform} · state in ${tilde(SB_HOME)}\n`);
  const mark = (v) => (v === true ? "yes" : v === false ? "NO" : "?");
  console.log(
    table(
      rows.map((r) => [
        r.label,
        r.bin ? `${path.basename(r.bin).replace(/\.(cmd|bat|exe|com)$/i, "")} ${r.version || ""}`.trim() : "not installed",
        r.bin ? `${mark(r.login.ok)}` : "-",
        r.desktop ? "yes" : "-",
        storeText(r.stores),
        r.skill.length ? r.skill.map(tilde).join(", ") : "-",
      ]),
      ["Agent", "CLI", "CLI login", "Desktop app", "Chats on disk", "Switchboard skill"],
      { paint: (c, i) => (i === 1 && c.startsWith("not installed") ? dim(c) : i === 2 || i === 3 ? paintStatus(c) : c) },
    ),
  );

  const todo = [];
  for (const r of rows) {
    const a = getAgent(r.agent);
    if (!r.present) continue;
    if (!r.bin) todo.push(`${r.label}: ${r.desktop ? "the desktop app is installed but the CLI is not. " : ""}Switchboard drives agents through their CLI. Install it: ${a.installHint}`);
    else if (r.login.ok === false) todo.push(`${r.label}: ${r.login.detail} Log in: ${a.loginHint}`);
    else if (r.login.ok === null && r.login.detail !== "-") todo.push(`${r.label}: login state unclear (${r.login.detail}).`);
    if (r.present && !r.skill.length) todo.push(`${r.label}: Switchboard skill not installed where ${r.label} looks. Run: ${CLI} install`);
  }
  const absent = rows.filter((r) => !r.present).map((r) => r.label);
  console.log("");
  if (todo.length) console.log(`To fix:\n${todo.map((t) => `- ${t}`).join("\n")}`);
  else console.log("Everything detected is ready.");
  if (absent.length) console.log(`Not found on this machine (optional): ${absent.join(", ")}.`);

  console.log(`\nWhere chats live (one store per agent, shared by its CLI and desktop app):`);
  for (const r of rows) for (const s of r.stores) if (s.count) console.log(`- ${r.label}: ${s.label} — ${tilde(s.path)}`);
  console.log(`\nSub-agent model policy (change with: ${CLI} policy set <agent> <key> <value>):`);
  for (const a of allAgents()) console.log(`- ${a.label}: ${describePolicy(a)}`);
  process.exitCode = rows.some((r) => r.present && (!r.bin || r.login.ok === false)) ? 1 : 0;
}

// Pick the fewest folders that reach every detected agent.
function plan(rows, only) {
  const want = rows.filter((r) => r.present && (!only || only.includes(r.agent)));
  const targets = new Map(); // dir -> [agents]
  const covered = new Set();
  const add = (dir, agents) => {
    targets.set(dir, [...(targets.get(dir) || []), ...agents]);
    agents.forEach((x) => covered.add(x));
  };
  const has = (n) => want.some((r) => r.agent === n);
  if (has("claude")) add(skillDirs("claude")[0], ["claude"]);
  if (has("codex")) add(skillDirs("codex")[0], ["codex"]);
  for (const r of want) {
    if (covered.has(r.agent)) continue;
    const reads = skillDirs(r.agent);
    const shared = reads.find((d) => targets.has(d));
    if (shared) {
      targets.get(shared).push(r.agent);
      covered.add(r.agent);
    } else add(reads[0], [r.agent]);
  }
  // Agents that read a chosen folder anyway (Cursor reads ~/.claude/skills, ...).
  for (const r of want) for (const d of skillDirs(r.agent)) if (targets.has(d) && !targets.get(d).includes(r.agent)) targets.get(d).push(r.agent);
  return { want, targets };
}

// `origin` is where the user installed from; `src` may be a staged temp copy of it.
function copySkill(src, dest, origin = src) {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  // Filter on the path inside the skill: run through npx, `src` itself is under node_modules.
  fs.cpSync(src, dest, { recursive: true, filter: (p) => !/(^|\/)(node_modules|\.DS_Store|\.switchboard-install\.json)$/.test(path.relative(src, p)) });
  fs.chmodSync(path.join(dest, "scripts", "switchboard.mjs"), 0o755);
  writeJSON(path.join(dest, MARKER), { version: VERSION, installedAt: new Date().toISOString(), source: origin });
}

function ownedOrAbsent(dest) {
  return !exists(dest) || exists(path.join(dest, MARKER));
}

function onPath(dir) {
  return (process.env.PATH || "").split(path.delimiter).some((d) => path.resolve(d) === path.resolve(dir));
}

function askSpend() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return null;
  process.stdout.write(
    "\nWhich models may sub-agents use?\n" +
      "  1) Free and plan-included only (recommended): OpenCode's free models, Cursor's Grok models\n" +
      "     without -fast, Codex at standard speed, Antigravity on plan quota (never AI credits).\n" +
      "     Nothing is billed beyond your plans.\n" +
      "  2) Any model, including ones billed at API prices (for example non-Grok models in Cursor).\n" +
      "Choose 1 or 2 [1]: ",
  );
  const buf = Buffer.alloc(16);
  let n = 0;
  try {
    n = fs.readSync(0, buf, 0, buf.length, null);
  } catch {
    return null;
  }
  return buf.toString("utf8", 0, n).trim() === "2" ? "any" : "included";
}

// Commands linked into ~/.local/bin: the full name and the short one.
const SHIMS = ["switchboard", "sw"];

const WIN = process.platform === "win32";
// Windows cannot run a symlink to a .mjs file, so the command is a small launcher
// script instead: sw.cmd / switchboard.cmd.
const shimFile = (name) => (WIN ? `${name}.cmd` : name);
const CMD_MARKER = "REM switchboard-shim";

// The launcher text. SWITCHBOARD_COMMAND lets help and hints say `sw` (or
// `switchboard`) as typed: through node the script no longer sees its own name.
const cmdShim = (name, target) => `@ECHO off\r\n${CMD_MARKER}\r\nSETLOCAL\r\nSET "SWITCHBOARD_COMMAND=${name}"\r\nnode "${target}" %*\r\nEXIT /B %ERRORLEVEL%\r\n`;

function isOurShim(p) {
  try {
    if (WIN) return fs.readFileSync(p, "utf8").includes(CMD_MARKER);
    return fs.lstatSync(p).isSymbolicLink() && fs.readlinkSync(p).includes(path.join(".switchboard", "app"));
  } catch {
    return false;
  }
}

// Is this command on PATH Switchboard itself (so it is not a clash)? Elsewhere:
// it resolves to switchboard.mjs. On Windows it is a .cmd, so look inside: our own
// launcher, or the one npm writes for the switchboard-pro package.
function isSwitchboard(found) {
  if (path.basename(realPath(found)) === "switchboard.mjs") return true;
  if (!WIN || !/\.(cmd|bat)$/i.test(found)) return false;
  return isOurShim(found) || path.basename(cmdTarget(found) || "") === "switchboard.mjs";
}

export async function cmdInstall(argv) {
  const o = parseArgs(argv, { agents: "value", "dry-run": "bool", force: "bool", "no-shim": "bool", spend: "value" });
  if (o.spend && !SPEND.includes(o.spend)) die(`--spend must be one of: ${SPEND.join(", ")}`);
  const only = o.agents ? o.agents.split(",").map((n) => (getAgent(n.trim()) || die(`unknown agent "${n}"`)).name) : null;
  const rows = allAgents().map((a) => detect(a, { auth: false }));
  const { want, targets } = plan(rows, only);
  if (!want.length) die("no coding agents found on this machine (looked for Claude Code, Codex, Cursor, OpenCode, Antigravity). Install one, then rerun.");
  const src = skillSource();
  const app = path.join(SB_HOME, "app");
  const shimDir = home(".local", "bin");
  const target = path.join(app, "scripts", "switchboard.mjs");

  console.log(`Found: ${want.map((r) => `${r.label}${r.bin ? "" : " (no CLI)"}`).join(", ")}`);
  console.log(`Installing the "${SKILL}" skill ${VERSION}:`);
  for (const [dir, agents] of targets) console.log(`- ${tilde(path.join(dir, SKILL))}  (read by ${[...new Set(agents)].map((n) => getAgent(n).label).join(", ")})`);
  console.log(`- ${tilde(app)}  (the command-line tool itself)`);
  const linkShim = !o["no-shim"] && (onPath(shimDir) || isDir(shimDir));
  if (linkShim) for (const name of SHIMS) console.log(`- ${tilde(path.join(shimDir, shimFile(name)))} -> ${tilde(target)}`);

  const blocked = [...targets.keys()].map((d) => path.join(d, SKILL)).filter((d) => !ownedOrAbsent(d));
  if (blocked.length && !o.force) die(`these folders exist and were not created by Switchboard; not touching them (use --force to replace):\n${blocked.map((b) => `  ${b}`).join("\n")}`);
  // Asked once: may sub-agents run paid models? An agent running this install
  // has no terminal, so it passes --spend after asking the user in chat.
  const prior = loadConfig().spend;
  const spend = o.spend || (SPEND.includes(prior) ? prior : askSpend()) || "included";
  const noSpendPrompt = !(o.spend || SPEND.includes(prior)) && !process.stdin.isTTY;
  if (o["dry-run"]) return console.log(`\nSub-agent spending: ${spend}\n(dry run: nothing written)`);

  // Stage a copy first: when this runs from an installed copy, `src` is one of
  // the folders about to be replaced.
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), "switchboard-install-"));
  const staged = path.join(stage, SKILL);
  fs.cpSync(src, staged, { recursive: true, filter: (p) => !/(^|\/)(node_modules|\.DS_Store|\.switchboard-install\.json)$/.test(path.relative(src, p)) });
  try {
    copySkill(staged, app, src);
    for (const dir of targets.keys()) copySkill(staged, path.join(dir, SKILL), src);
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
  const shimNotes = [];
  const shims = [];
  if (linkShim) {
    fs.mkdirSync(shimDir, { recursive: true });
    for (const name of SHIMS) {
      const shim = path.join(shimDir, shimFile(name));
      let cur = null;
      try {
        cur = fs.lstatSync(shim);
      } catch {}
      // Elsewhere `switchboard` replaces any old link (earlier installs made it); the
      // short `sw` is a common name, so it replaces only a link Switchboard made. A
      // Windows launcher is only ever replaced when it carries our marker.
      const ours = WIN ? cur && isOurShim(shim) : cur?.isSymbolicLink() && (name === "switchboard" || isOurShim(shim));
      // Only the short name can clash with someone else's tool. A Switchboard copy on
      // PATH (npx puts its own temporary one there while running this) is not a clash.
      const found = name === "sw" && !cur ? which(name) : null;
      const other = found && !isSwitchboard(found) ? found : null;
      if (cur && (ours || o.force)) fs.rmSync(shim);
      else if (cur) shimNotes.push(`${tilde(shim)} already exists and is not ${WIN ? "a launcher" : "a link"} Switchboard made; left it alone (--force replaces it).`);
      else if (other && !o.force) shimNotes.push(`another ${name} command is on your PATH (${tilde(other)}); did not add ${tilde(shim)} (--force adds it).`);
      if (!exists(shim) && !shimNotes.some((n) => n.includes(tilde(shim)))) {
        if (WIN) fs.writeFileSync(shim, cmdShim(name, target));
        else fs.symlinkSync(target, shim);
        shims.push(shim);
      }
    }
  }
  if (spend !== prior) setSpend(spend);
  writeJSON(path.join(SB_HOME, "install.json"), { version: VERSION, at: new Date().toISOString(), targets: [...targets.keys()].map((d) => path.join(d, SKILL)), shims });

  // Recommend `sw` only if it will work in a new terminal: a launcher we just made
  // in a folder on PATH, or a Switchboard command already on PATH (npm -g). npx's
  // own copy is on PATH only while npx runs, so it does not count.
  const lasting = (name) => {
    if (shims.some((s) => path.basename(s, path.extname(s)) === name) && onPath(shimDir)) return true;
    const found = which(name);
    return !!found && isSwitchboard(found) && !found.split(/[\\/]/).includes("_npx");
  };
  const ready = ["sw", "switchboard"].find(lasting);
  // Otherwise the full path: a quoted ~ is not expanded by every shell (PowerShell, cmd).
  const run = ready || `node "${target}"`;

  console.log("\nDone.");
  console.log(`- Sub-agent spending: ${spend === "included" ? "free and plan-included models only (OpenCode free models, Cursor Grok without -fast, Codex at standard speed, Antigravity without AI credits)" : "any model, including ones billed at API prices"}. Change: ${run} policy spend included|any`);
  if (noSpendPrompt) console.log(`- No terminal to ask in, so sub-agents use free and plan-included models only. To allow paid models: ${run} policy spend any`);
  for (const n of shimNotes) console.log(`- ${n}`);
  const missingCli = want.filter((r) => !r.bin);
  for (const r of missingCli) console.log(`- ${r.label}: no CLI found, so other agents cannot delegate to it or check its login. Install: ${getAgent(r.agent).installHint}`);
  if (!ready) {
    const why = o["no-shim"] ? "--no-shim was given" : !linkShim ? `${tilde(shimDir)} does not exist` : `${tilde(shimDir)} is not on your PATH`;
    console.log(`- No sw or switchboard command will work in a new terminal yet (${why}). Until then use: ${run}`);
    console.log(`  To add them: create ${tilde(shimDir)}, put it on your PATH, open a new terminal, and run install again.`);
    if (WIN) console.log(`  Or on Windows: npm install -g switchboard-pro (npm's folder is already on PATH), then sw install.`);
  }
  console.log(`- Restart open agent sessions so they load the new skill.`);
  console.log(`- Next: ${run} doctor   (checks each CLI's login and shows the model policy)`);
  console.log(`- New: ${run} wrapped   (your year with coding agents as share cards)`);
  if (COUNTER_URL && !telemetryOff()) console.log(`- Switchboard counts installs anonymously (a random id, the version and the OS; nothing else). Turn off: ${run} telemetry off`);
  await ping("install");
}

export function cmdUninstall(argv) {
  const o = parseArgs(argv, { purge: "bool" });
  const rec = readJSON(path.join(SB_HOME, "install.json"), { targets: [] });
  const candidates = new Set([...(rec.targets || []), ...allAgents().flatMap((a) => skillDirs(a.name).map((d) => path.join(d, SKILL)))]);
  let n = 0;
  for (const d of candidates) {
    if (exists(path.join(d, MARKER))) {
      fs.rmSync(d, { recursive: true, force: true });
      console.log(`removed ${tilde(d)}`);
      n++;
    }
  }
  // rec.shim: installs before the short `sw` command recorded a single link.
  const shims = new Set([...(rec.shims || []), ...(rec.shim ? [rec.shim] : []), ...SHIMS.map((n) => home(".local", "bin", shimFile(n)))]);
  for (const shim of shims) {
    if (isOurShim(shim)) {
      fs.rmSync(shim);
      console.log(`removed ${tilde(shim)}`);
    }
  }
  if (o.purge) {
    fs.rmSync(SB_HOME, { recursive: true, force: true });
    console.log(`removed ${tilde(SB_HOME)} (config, job records)`);
  } else {
    fs.rmSync(path.join(SB_HOME, "app"), { recursive: true, force: true });
    console.log(`kept ${tilde(SB_HOME)} (config and job records); --purge removes it`);
  }
  if (!n) console.log("No installed skill folders found.");
}

