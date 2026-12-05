// Model policy and the installer.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sandbox, jobId, WIN, shimName } from "./helpers.mjs";

// Run an installed `sw` / `switchboard` the way a user would: directly (a symlink), or on Windows through cmd.exe (a .cmd).
const runShim = (shim, args, opts) => {
  const { spawnSync } = process.getBuiltinModule("node:child_process");
  return WIN ? spawnSync("cmd.exe", ["/d", "/c", shim, ...args], opts) : spawnSync(shim, args, opts);
};

const testsDir = path.dirname(fileURLToPath(import.meta.url));

const startedModel = (out) => (out.match(/model=([^,)]+)/) || [])[1];

test("cursor grok:latest resolves to the newest non-fast Grok at the chosen effort", () => {
  const s = sandbox();
  s.run(["policy", "set", "cursor", "model", "grok:latest"]);
  const r = s.run(["run", "cursor", "--effort", "low", "--wait", "--wait-timeout", "60", "SCENARIO:ok"]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(startedModel(r.stdout), "grok-4.7-low");
  const newer = s.run(["run", "cursor", "--effort", "high", "SCENARIO:ok"], { env: { FAKE_MODELS: "grok-4.7-high,grok-4.8-high,grok-4.8-high-fast", SWITCHBOARD_MODELS_TTL: "0" } });
  assert.equal(startedModel(newer.stdout), "grok-4.8-high");
  assert.match(newer.stdout, /grok 4\.8 is now the newest grok/);
});

test("lock: chooseModel=false refuses --model but allows effort; chooseEffort=false refuses effort", () => {
  const s = sandbox();
  s.run(["policy", "set", "cursor", "model", "grok:latest"]);
  s.run(["policy", "set", "cursor", "chooseModel", "false"]);
  const bad = s.run(["run", "cursor", "--model", "gpt-5.2", "SCENARIO:ok"]);
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /locked .*do not pass --model/);
  assert.equal(s.run(["run", "cursor", "--effort", "xhigh", "--wait", "--wait-timeout", "60", "SCENARIO:ok"]).status, 0);
  s.run(["policy", "set", "cursor", "chooseEffort", "false"]);
  s.run(["policy", "set", "cursor", "effort", "medium"]);
  const eff = s.run(["run", "cursor", "--effort", "xhigh", "SCENARIO:ok"]);
  assert.match(eff.stderr, /locked .*effort/);
});

test("deny patterns block fast variants; allow lists restrict Claude to cheaper models", () => {
  const s = sandbox();
  s.run(["policy", "set", "cursor", "deny", "*-fast"]);
  const fast = s.run(["run", "cursor", "--model", "grok-4.7-high-fast", "SCENARIO:ok"]);
  assert.match(fast.stderr, /deny list/);
  s.run(["policy", "set", "claude", "allow", "sonnet", "haiku"]);
  const opus = s.run(["run", "claude", "--model", "opus", "SCENARIO:ok"]);
  assert.match(opus.stderr, /not in the user's allow list/);
  const ok = s.run(["run", "claude", "--model", "haiku", "--wait", "--wait-timeout", "60", "SCENARIO:ok"]);
  assert.equal(ok.status, 0, ok.stderr);
});

test("Claude's alias is checked again against the model it actually ran", () => {
  const s = sandbox();
  s.run(["policy", "set", "claude", "deny", "opus*"]);
  const r = s.run(["run", "claude", "--wait", "--wait-timeout", "60", "SCENARIO:slow"], { env: { FAKE_CLAUDE_MODEL: "claude-opus-5-5" } });
  const res = s.run(["result", jobId(r.stdout)]).stdout;
  assert.match(res, /FAILED/);
  assert.match(res, /policy: .*deny list/);
});

test("Codex family aliases and per-model effort checks", () => {
  const s = sandbox();
  const r = s.run(["run", "codex", "--model", "luna:latest", "--effort", "high", "--wait", "--wait-timeout", "60", "SCENARIO:ok"]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(startedModel(r.stdout), "gpt-6-luna");
  const bad = s.run(["run", "codex", "--model", "gpt-5.6-luna", "--effort", "medium", "SCENARIO:ok"]);
  assert.match(bad.stderr, /does not offer effort "medium"/);
});

test("with no model named, the effort is checked against Codex's own default model", () => {
  const s = sandbox();
  fs.writeFileSync(path.join(s.home, ".codex", "config.toml"), 'model = "gpt-5.6-luna"\nmodel_reasoning_effort = "high"\n\n[profiles.x]\nmodel = "gpt-6-luna"\n');
  assert.match(s.run(["run", "codex", "--effort", "medium", "SCENARIO:ok"]).stderr, /gpt-5\.6-luna does not offer effort "medium"/);
  assert.equal(s.run(["run", "codex", "--effort", "high", "--wait", "--wait-timeout", "60", "SCENARIO:ok"]).status, 0);
});

test("enabled=false keeps an agent off the team", () => {
  const s = sandbox();
  s.run(["policy", "set", "opencode", "enabled", "false"]);
  assert.match(s.run(["run", "opencode", "SCENARIO:ok"]).stderr, /turned off as a sub-agent/);
});

test("an existing cursor-bridge policy is imported once", () => {
  const s = sandbox({ spend: null });
  fs.mkdirSync(path.join(s.home, ".cursor-bridge"), { recursive: true });
  fs.writeFileSync(path.join(s.home, ".cursor-bridge", "config.json"), JSON.stringify({ model: "grok:latest", effort: "xhigh", lockModel: "true", allowFast: "false" }));
  const r = s.run(["policy"]);
  assert.match(r.stderr, /imported your Cursor model policy/);
  assert.match(r.stdout, /Cursor .*model=grok:latest .*effort=xhigh .*picks model: no .*deny=\*-fast/);
});

test("doctor reports installed CLIs, logins, chat stores, and missing agents", () => {
  const s = sandbox({ agents: ["claude", "codex", "cursor"] });
  const d = JSON.parse(s.run(["doctor", "--json"]).stdout);
  const by = Object.fromEntries(d.agents.map((a) => [a.agent, a]));
  assert.equal(by.codex.login.ok, true);
  assert.equal(by.cursor.login.ok, true);
  assert.equal(by.opencode.bin, null);
  const text = s.run(["doctor"]).stdout;
  assert.match(text, /OpenCode\s+not installed/);
  assert.match(text, /Switchboard skill not installed/);
});

test("install puts one self-contained copy where each agent looks, then uninstall removes only its own", () => {
  const s = sandbox();
  const dry = s.run(["install", "--dry-run"]);
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /\.claude[\\/]skills[\\/]switchboard .*Claude Code/);
  assert.match(dry.stdout, /\.agents[\\/]skills[\\/]switchboard .*Codex/);
  assert.match(dry.stdout, /dry run/);
  assert.ok(!fs.existsSync(path.join(s.home, ".claude", "skills", "switchboard")));

  fs.mkdirSync(path.join(s.home, ".local", "bin"), { recursive: true });
  const r = s.run(["install"]);
  assert.equal(r.status, 0, r.stderr);
  for (const d of [".claude/skills/switchboard", ".agents/skills/switchboard", ".switchboard/app"]) {
    assert.ok(fs.existsSync(path.join(s.home, d, "SKILL.md")), `${d}/SKILL.md`);
    assert.ok(fs.existsSync(path.join(s.home, d, "scripts", "switchboard.mjs")), `${d} has the CLI`);
  }
  assert.ok(!fs.existsSync(path.join(s.home, ".cursor", "skills", "switchboard")), "Cursor reads ~/.claude/skills; no extra copy");
  const shim = path.join(s.home, ".local", "bin", shimName("switchboard"));
  const short = path.join(s.home, ".local", "bin", shimName("sw"));
  if (WIN) {
    // Windows cannot run a symlink to a .mjs file: install writes launchers.
    for (const f of [shim, short]) assert.match(fs.readFileSync(f, "utf8"), /REM switchboard-shim[\s\S]*node ".*switchboard\.mjs" %\*/, f);
  } else {
    assert.ok(fs.lstatSync(shim).isSymbolicLink());
    assert.ok(fs.lstatSync(short).isSymbolicLink(), "the short sw command is linked too");
  }

  // The installed copy runs on its own.
  const installed = path.join(s.home, ".claude", "skills", "switchboard", "scripts", "switchboard.mjs");
  const v = s.run(["--version"]);
  assert.equal(v.stdout.trim(), JSON.parse(fs.readFileSync(path.join(s.home, ".claude", "skills", "switchboard", ".switchboard-install.json"))).version);
  assert.ok(WIN || fs.statSync(installed).mode & 0o100, "executable bit (Windows has none)");

  const doc = JSON.parse(s.run(["doctor", "--json", "--no-auth"]).stdout);
  assert.ok(doc.agents.every((a) => a.skill.length), "every agent now sees the skill");

  // A folder of the same name that Switchboard did not create is left alone.
  fs.rmSync(path.join(s.home, ".agents", "skills", "switchboard"), { recursive: true });
  fs.mkdirSync(path.join(s.home, ".agents", "skills", "switchboard"));
  assert.match(s.run(["install"]).stderr, /not created by Switchboard/);

  const u = s.run(["uninstall"]);
  assert.equal(u.status, 0, u.stderr);
  assert.ok(!fs.existsSync(path.join(s.home, ".claude", "skills", "switchboard")));
  assert.ok(fs.existsSync(path.join(s.home, ".agents", "skills", "switchboard")), "foreign folder kept");
  assert.ok(!fs.existsSync(shim));
  assert.ok(!fs.existsSync(short));
});

test("install works when run from inside node_modules (npx)", () => {
  const s = sandbox({ agents: ["codex"] });
  const pkg = path.join(s.root, "npx-cache", "node_modules", "switchboard-agents");
  fs.mkdirSync(pkg, { recursive: true });
  fs.cpSync(path.resolve(testsDir, "..", "skills"), path.join(pkg, "skills"), { recursive: true });
  const { spawnSync } = process.getBuiltinModule("node:child_process");
  const r = spawnSync(process.execPath, [path.join(pkg, "skills", "switchboard", "scripts", "switchboard.mjs"), "install"], { cwd: s.repo, env: s.env, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(s.home, ".agents", "skills", "switchboard", "scripts", "lib", "jobs.mjs")));
});

test("a dry run writes nothing, not even Switchboard's own state; a real install records where it came from", () => {
  const s = sandbox({ agents: ["claude"], spend: null });
  fs.mkdirSync(path.join(s.home, ".cursor-bridge"), { recursive: true });
  fs.writeFileSync(path.join(s.home, ".cursor-bridge", "config.json"), JSON.stringify({ model: "grok:latest" }));
  const dry = s.run(["install", "--dry-run"]);
  assert.equal(dry.status, 0, dry.stderr);
  assert.ok(!fs.existsSync(path.join(s.home, ".switchboard")), "dry run created ~/.switchboard");
  assert.equal(s.run(["install"]).status, 0);
  const marker = JSON.parse(fs.readFileSync(path.join(s.home, ".claude", "skills", "switchboard", ".switchboard-install.json")));
  assert.equal(marker.source, path.resolve(testsDir, "..", "skills", "switchboard"));
});

test("install only for named agents", () => {
  const s = sandbox();
  const r = s.run(["install", "--agents", "codex", "--dry-run"]);
  assert.match(r.stdout, /\.agents[\\/]skills[\\/]switchboard/);
  assert.doesNotMatch(r.stdout, /\.claude\/skills/);
});

test("Claude's allow list is checked against the model it actually ran, not the alias", () => {
  const s = sandbox();
  s.run(["policy", "set", "claude", "allow", "sonnet", "haiku"]);
  const r = s.run(["run", "claude", "--model", "sonnet", "--wait", "--wait-timeout", "60", "SCENARIO:slow"], { env: { FAKE_CLAUDE_MODEL: "claude-opus-5-5" } });
  const res = s.run(["result", jobId(r.stdout)]).stdout;
  assert.match(res, /FAILED/);
  assert.match(res, /not in the user's allow list/);
});

test("a deny list needs a named model where the agent's default can't be checked; Cursor auto is refused", () => {
  const s = sandbox();
  s.run(["policy", "set", "cursor", "deny", "*-fast"]);
  assert.match(s.run(["run", "cursor", "SCENARIO:ok"]).stderr, /deny list but no default model/);
  assert.match(s.run(["run", "cursor", "--model", "auto", "SCENARIO:ok"]).stderr, /picks a model by itself/);
  s.run(["policy", "set", "cursor", "model", "grok:latest"]);
  assert.equal(s.run(["run", "cursor", "--wait", "--wait-timeout", "60", "SCENARIO:ok"]).status, 0);
});

test("reinstalling from an installed copy works, and a foreign shim is left alone", () => {
  const s = sandbox({ agents: ["claude"] });
  fs.mkdirSync(path.join(s.home, ".local", "bin"), { recursive: true });
  const foreign = WIN ? "@echo old\r\n" : "#!/bin/sh\necho old\n";
  fs.writeFileSync(path.join(s.home, ".local", "bin", shimName("switchboard")), foreign);
  assert.equal(s.run(["install"]).status, 0);
  const installed = path.join(s.home, ".claude", "skills", "switchboard", "scripts", "switchboard.mjs");
  const { spawnSync } = process.getBuiltinModule("node:child_process");
  const r = spawnSync(process.execPath, [installed, "install"], { cwd: s.repo, env: s.env, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /left it alone/);
  assert.ok(fs.existsSync(installed), "the copy it ran from is still there");
  assert.equal(fs.readFileSync(path.join(s.home, ".local", "bin", shimName("switchboard")), "utf8"), foreign);
});

test("spend=included: OpenCode runs free models only and picks one when none is named", () => {
  const s = sandbox({ spend: "included" });
  const paid = s.run(["run", "opencode", "--model", "anthropic/claude-sonnet-5-5", "SCENARIO:ok"]);
  assert.notEqual(paid.status, 0);
  assert.match(paid.stderr, /not one of OpenCode's free models.*spend=included.*policy spend any/s);
  const r = s.run(["run", "opencode", "--wait", "--wait-timeout", "60", "SCENARIO:ok"]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /using free model opencode\/zen-small-free/);
  assert.ok(s.lastRun("opencode").args.includes("opencode/zen-small-free"));
});

test("spend=included: Cursor runs Grok without -fast, defaulting to the newest Grok", () => {
  const s = sandbox({ spend: "included" });
  for (const [model, why] of [["gpt-5.2", /not a Grok model/], ["grok-4.7-high-fast", /-fast variant/]]) {
    const r = s.run(["run", "cursor", "--model", model, "SCENARIO:ok"]);
    assert.notEqual(r.status, 0, model);
    assert.match(r.stderr, why);
  }
  const r = s.run(["run", "cursor", "--effort", "low", "--wait", "--wait-timeout", "60", "SCENARIO:ok"]);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(s.lastRun("cursor").args.includes("grok-4.7-low"), JSON.stringify(s.lastRun("cursor").args));
});

test("spend=included pins Codex to standard speed; spend=any leaves its speed alone", () => {
  for (const [spend, pinned] of [["included", true], ["any", false]]) {
    const s = sandbox({ spend });
    s.run(["run", "codex", "--wait", "--wait-timeout", "60", "SCENARIO:ok"]);
    assert.equal(s.lastRun("codex").args.includes('service_tier="default"'), pinned, spend);
  }
});

test("install asks nothing without a terminal: it keeps --spend, else defaults to included and says how to change it", () => {
  const s = sandbox({ agents: ["claude"], spend: null });
  const r = s.run(["install"]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /free and plan-included models only/);
  assert.match(r.stdout, /No terminal to ask in.*policy spend any/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(s.home, ".switchboard", "config.json"))).spend, "included");
  assert.match(s.run(["install", "--spend", "any"]).stdout, /any model, including ones billed at API prices/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(s.home, ".switchboard", "config.json"))).spend, "any");
  assert.doesNotMatch(s.run(["install"]).stdout, /No terminal to ask in/, "an earlier choice is kept, not re-asked");
  assert.match(s.run(["policy", "spend", "included"]).stdout, /Cursor .*spend=included/);
  assert.notEqual(s.run(["install", "--spend", "cheap"]).status, 0);
});

test("install leaves sw out when another sw command is on PATH; hints use sw once it is ours", () => {
  const s = sandbox({ agents: ["claude"] });
  fs.mkdirSync(path.join(s.home, ".local", "bin"), { recursive: true });
  const other = path.join(path.dirname(s.home), "other-bin");
  fs.mkdirSync(other);
  if (WIN) fs.writeFileSync(path.join(other, "sw.cmd"), "@echo other\r\n");
  else fs.writeFileSync(path.join(other, "sw"), "#!/bin/sh\necho other\n", { mode: 0o755 });
  const r = s.run(["install"], { env: { PATH: `${other}${path.delimiter}${s.env.PATH}` } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /another sw command is on your PATH/);
  assert.ok(!fs.existsSync(path.join(s.home, ".local", "bin", shimName("sw"))));

  const t = sandbox({ agents: ["claude"] });
  fs.mkdirSync(path.join(t.home, ".local", "bin"), { recursive: true });
  assert.equal(t.run(["install"]).status, 0);
  const viaSw = runShim(path.join(t.home, ".local", "bin", shimName("sw")), ["--help"], { cwd: t.repo, env: t.env, encoding: "utf8" });
  assert.equal(viaSw.status, 0, viaSw.stderr);
  assert.match(viaSw.stdout, /Usage: sw <command>/);
  // The launcher names the command it was run as, so `switchboard` still says switchboard.
  const viaLong = runShim(path.join(t.home, ".local", "bin", shimName("switchboard")), ["--help"], { cwd: t.repo, env: t.env, encoding: "utf8" });
  assert.match(viaLong.stdout, /Usage: switchboard <command>/);
});

test("install re-run replaces its own sw and does not count it as another sw command", () => {
  const s = sandbox({ agents: ["claude"] });
  const bin = path.join(s.home, ".local", "bin");
  fs.mkdirSync(bin, { recursive: true });
  assert.equal(s.run(["install"]).status, 0);
  // Now our own sw is on PATH. Installing again must not call it "another sw command".
  const again = s.run(["install"], { env: { PATH: `${bin}${path.delimiter}${s.env.PATH}` } });
  assert.equal(again.status, 0, again.stderr);
  assert.doesNotMatch(again.stdout, /another sw command is on your PATH/);
  assert.ok(fs.existsSync(path.join(bin, shimName("sw"))));
});

test("npx: a temporary Switchboard copy on PATH does not stop the links", () => {
  const s = sandbox({ agents: ["claude"] });
  fs.mkdirSync(path.join(s.home, ".local", "bin"), { recursive: true });
  // What npx does: its own copy of the package, with both commands, ahead on PATH.
  const npxBin = path.join(path.dirname(s.home), "npx-bin");
  const pkg = path.join(path.dirname(s.home), "npx-pkg");
  fs.mkdirSync(npxBin);
  fs.cpSync(path.resolve(testsDir, "..", "skills"), path.join(pkg, "skills"), { recursive: true });
  const mjs = path.join(pkg, "skills", "switchboard", "scripts", "switchboard.mjs");
  for (const n of ["sw", "switchboard"]) {
    // npm's own shape on Windows: a .cmd naming the .mjs next to it (a symlink elsewhere).
    if (WIN) fs.writeFileSync(path.join(npxBin, `${n}.cmd`), `@ECHO off\r\n"%dp0%\\..\\npx-pkg\\skills\\switchboard\\scripts\\switchboard.mjs" %*\r\n`);
    else fs.symlinkSync(mjs, path.join(npxBin, n));
  }
  const r = s.run(["install"], { env: { PATH: `${npxBin}${path.delimiter}${s.env.PATH}` } });
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /another .* command is on your PATH/);
  for (const n of ["sw", "switchboard"]) {
    const f = path.join(s.home, ".local", "bin", shimName(n));
    assert.ok(WIN ? fs.readFileSync(f, "utf8").includes("REM switchboard-shim") : fs.lstatSync(f).isSymbolicLink(), n);
  }
});

test("policy set refuses values it would silently misread", () => {
  const s = sandbox();
  const cfg = path.join(s.home, ".switchboard", "config.json");
  for (const [key, value, msg] of [
    ["spend", "anyy", /spend must be one of: included, any/],
    ["enabled", "flase", /enabled must be true or false/],
    ["chooseModel", "nope", /chooseModel must be true or false/],
    ["timeout", "abc", /timeout must be a positive number/],
    ["timeout", "0", /timeout must be a positive number/],
    ["timeout", "-5", /timeout must be a positive number/],
  ]) {
    const r = s.run(["policy", "set", "codex", key, value]);
    assert.equal(r.status, 1, `${key}=${value}: ${r.stdout}`);
    assert.match(r.stderr, msg);
  }
  assert.ok(!fs.existsSync(cfg) || !JSON.parse(fs.readFileSync(cfg, "utf8")).agents?.codex, "nothing was saved");
  for (const [key, value] of [["spend", "any"], ["enabled", "false"], ["timeout", "600"], ["chooseModel", "FALSE"], ["chooseEffort", "Yes"]]) {
    assert.equal(s.run(["policy", "set", "codex", key, value]).status, 0, `${key}=${value}`);
  }
  const saved = JSON.parse(fs.readFileSync(cfg, "utf8")).agents.codex;
  assert.deepEqual(saved, { spend: "any", enabled: false, timeout: 600, chooseModel: false, chooseEffort: true }, "FALSE and Yes are read as written");
});

test("install without a usable shim folder says sw will not work and gives a command that does", () => {
  const s = sandbox({ agents: ["claude"] });
  const bin = path.join(s.home, ".local", "bin");
  assert.ok(!fs.existsSync(bin), "fresh machine: no ~/.local/bin");
  const r = s.run(["install"]);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!fs.existsSync(bin), "nothing linked");
  assert.match(r.stdout, /No sw or switchboard command will work in a new terminal yet \(.*does not exist\)/);
  const next = r.stdout.split("\n").find((l) => l.startsWith("- Next:"));
  assert.match(next, /^- Next: node ".*switchboard\.mjs" doctor/, "the next step is a command that works now");
  assert.doesNotMatch(r.stdout, /Next: (sw|switchboard) doctor/);
  // The command it prints really runs.
  const installed = path.join(s.home, ".switchboard", "app", "scripts", "switchboard.mjs");
  const { spawnSync } = process.getBuiltinModule("node:child_process");
  const v = spawnSync(process.execPath, [installed, "--version"], { cwd: s.repo, env: s.env, encoding: "utf8" });
  assert.equal(v.status, 0, v.stderr);

  // A folder that exists but is not on PATH is the same story.
  const t = sandbox({ agents: ["claude"] });
  fs.mkdirSync(path.join(t.home, ".local", "bin"), { recursive: true });
  const r2 = t.run(["install"]);
  assert.match(r2.stdout, /not on your PATH\)/);
  assert.match(r2.stdout, /- Next: node ".*switchboard\.mjs" doctor/);

  // With the folder on PATH, sw is recommended.
  const u = sandbox({ agents: ["claude"] });
  const ubin = path.join(u.home, ".local", "bin");
  fs.mkdirSync(ubin, { recursive: true });
  const r3 = u.run(["install"], { env: { PATH: `${ubin}${path.delimiter}${u.env.PATH}` } });
  assert.match(r3.stdout, /- Next: sw doctor/);
  assert.doesNotMatch(r3.stdout, /will work in a new terminal yet/);
});
