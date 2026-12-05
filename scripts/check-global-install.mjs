#!/usr/bin/env node
// Checks the documented setup path end to end, the way a user does it:
//
//   npm install -g switchboard-pro
//   sw install
//
// It packs this checkout, installs the package globally into a throwaway npm
// prefix, puts that prefix on PATH, and runs the commands npm wrote for it
// (sw.cmd on Windows, a symlink elsewhere). It uses a throwaway home folder with
// no ~/.local/bin, the case where install makes no launchers of its own, and
// checks that `sw` still works there and that install recommends it.
//
// Run: node scripts/check-global-install.mjs   (CI runs it on Linux and Windows)

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIN = process.platform === "win32";
const work = fs.mkdtempSync(path.join(os.tmpdir(), "switchboard-global-"));
const prefix = path.join(work, "npm-prefix");
const binDir = WIN ? prefix : path.join(prefix, "bin"); // where npm puts command shims
const home = path.join(work, "home");
fs.mkdirSync(path.join(home, ".claude"), { recursive: true }); // one agent "installed", so install has a target

let failed = 0;
const check = (ok, what, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) {
    failed++;
    if (detail) console.log(detail.replace(/^/gm, "     "));
  }
};
// Constant arguments only, so a shell is safe here (Windows needs one for npm.cmd and sw.cmd).
const sh = (cmd, env = process.env) => spawnSync(cmd, { cwd: work, env, encoding: "utf8", shell: true, timeout: 180000 });

const pack = sh(`npm pack "${repo}" --pack-destination "${work}" --silent`);
const tgz = pack.stdout.trim().split(/\r?\n/).pop();
check(pack.status === 0 && fs.existsSync(path.join(work, tgz || "-")), "npm pack", pack.stderr);

const inst = sh(`npm install -g --prefix "${prefix}" "${path.join(work, tgz)}" --offline --no-audit --no-fund --silent`);
check(inst.status === 0, "npm install -g (throwaway prefix)", inst.stderr);
check(fs.existsSync(path.join(binDir, WIN ? "sw.cmd" : "sw")), `npm wrote the sw command (${WIN ? "sw.cmd" : "sw"})`);

// A user's shell after `npm install -g`: npm's folder on PATH, nothing else of ours.
const env = { ...process.env, PATH: `${binDir}${path.delimiter}${process.env.PATH}`, SWITCHBOARD_USER_HOME: home, SWITCHBOARD_HOME: path.join(home, ".switchboard"), XDG_CONFIG_HOME: path.join(home, ".config"), XDG_DATA_HOME: path.join(home, ".local", "share") };
for (const k of ["CLAUDE_CONFIG_DIR", "CODEX_HOME", "SWITCHBOARD_STRICT_PATH", "SWITCHBOARD_COMMAND"]) delete env[k];

const version = sh("sw --version", env);
const pkgVersion = JSON.parse(fs.readFileSync(path.join(repo, "package.json"), "utf8")).version;
check(version.status === 0 && version.stdout.trim() === pkgVersion, `sw --version prints ${pkgVersion}`, version.stdout + version.stderr);

const help = sh("sw --help", env);
check(help.status === 0 && /Usage: sw <command>/.test(help.stdout), "sw --help names itself sw", help.stdout.split("\n")[0] + help.stderr);

const install = sh("sw install --spend included", env);
check(install.status === 0, "sw install", install.stdout + install.stderr);
check(!fs.existsSync(path.join(home, ".local", "bin")), "install made no launchers of its own (no ~/.local/bin)");
check(/- Next: sw doctor/.test(install.stdout), "install recommends sw (npm's sw is on PATH)", install.stdout);
check(!/will work in a new terminal yet/.test(install.stdout), "install does not warn that sw will not work", install.stdout);
check(fs.existsSync(path.join(home, ".claude", "skills", "switchboard", "SKILL.md")), "the skill was installed for Claude Code");

const doctor = sh("sw doctor --no-auth", env);
check(/Switchboard \d+\.\d+\.\d+/.test(doctor.stdout), "sw doctor runs", doctor.stdout + doctor.stderr);

fs.rmSync(work, { recursive: true, force: true });
console.log(failed ? `\n${failed} check(s) failed` : "\nglobal install path works");
process.exit(failed ? 1 : 0);
