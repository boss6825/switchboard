// Starting agent CLIs on Windows. npm installs each CLI as a .cmd launcher, which
// Node will not start without a shell; Switchboard reads the launcher and starts
// the program it names. These run on every platform (the parsing does not depend
// on the OS), so CI on Linux covers them too.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { cmdTarget, canon, realPath } from "../skills/switchboard/scripts/lib/util.mjs";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "switchboard-win-"));
const touch = (file) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "");
};

// The launchers npm (cmd-shim) wrote for real CLIs, November 2026.
const NATIVE_SHIM = `@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n"%dp0%\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"   %*\r\n`;
const NODE_SHIM = `@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n\r\nIF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n) ELSE (\r\n  SET "_prog=node"\r\n  SET PATHEXT=%PATHEXT:;.JS;=;%\r\n)\r\n\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n`;

test("cmdTarget finds the .exe an npm launcher runs", () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "claude.cmd"), NATIVE_SHIM);
  const exe = path.join(dir, "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe");
  touch(exe);
  assert.equal(path.normalize(cmdTarget(path.join(dir, "claude.cmd"))), path.normalize(exe));
});

test("cmdTarget finds the .js file a node launcher runs, not the bundled node.exe", () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "codex.cmd"), NODE_SHIM);
  const js = path.join(dir, "node_modules", "@openai", "codex", "bin", "codex.js");
  touch(js);
  touch(path.join(dir, "node.exe"));
  assert.equal(path.normalize(cmdTarget(path.join(dir, "codex.cmd"))), path.normalize(js));
});

test("cmdTarget refuses a launcher whose program is missing or not named", () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "gone.cmd"), NATIVE_SHIM); // claude.exe not installed next to it
  assert.equal(cmdTarget(path.join(dir, "gone.cmd")), null);
  fs.writeFileSync(path.join(dir, "custom.cmd"), "@echo off\r\nnode %~dp0\\tool.js %*\r\n"); // no quoted %dp0% path
  assert.equal(cmdTarget(path.join(dir, "custom.cmd")), null);
  assert.equal(cmdTarget(path.join(dir, "missing.cmd")), null);
});

// GitHub's Windows runners keep the temp folder under its 8.3 short name
// (C:\Users\RUNNER~1\...), while git reports the long one (C:\Users\runneradmin\...).
// A path compared as text then never matched, and `handoff` said a file it had just
// seen as untracked was committed.
test("canon and realPath expand Windows 8.3 short names, so both spellings of a folder compare equal", { skip: process.platform !== "win32" && "Windows only" }, (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "switchboard-a-long-folder-name-"));
  const ps = spawnSync("powershell.exe", ["-NoProfile", "-Command", "(New-Object -ComObject Scripting.FileSystemObject).GetFolder($env:SB_DIR).ShortPath"], {
    encoding: "utf8",
    env: { ...process.env, SB_DIR: dir },
    windowsHide: true,
  });
  const short = ps.stdout.trim();
  if (ps.status !== 0 || !short || short.toLowerCase() === dir.toLowerCase()) return t.skip("this drive has no 8.3 short names");
  assert.ok(/~\d/.test(short), `expected a short alias, got ${short}`);
  assert.equal(canon(short).toLowerCase(), canon(dir).toLowerCase());
  assert.equal(realPath(short).toLowerCase(), realPath(dir).toLowerCase());
  assert.ok(!/~\d/.test(canon(short)), `still the short name: ${canon(short)}`);
  // A file that does not exist yet resolves through its existing parent.
  assert.equal(canon(path.join(short, "new-file.txt")).toLowerCase(), path.join(canon(dir), "new-file.txt").toLowerCase());
});
