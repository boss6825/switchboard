// Secrets for Switchboard Net tokens: an environment variable first, then the
// macOS Keychain, then a file only this user can read (Linux, Windows, tests).
//
// A "guarded" Keychain item trusts no application, so macOS asks the person
// before anything reads it, `security` included. Switchboard keeps the
// person's own token that way: approving answers and changing contacts then
// needs a click from a human, not just a command an agent can run.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { SB_HOME } from "./config.mjs";
import { die, which, tilde } from "./util.mjs";

const ACCOUNT = "switchboard";

export const keychainOn = () => process.platform === "darwin" && process.env.SWITCHBOARD_KEYCHAIN !== "off" && !!which("security");
const fileOf = (name) => path.join(SB_HOME, "secrets", name);

function keychainRead(name) {
  const r = spawnSync("security", ["find-generic-password", "-a", ACCOUNT, "-s", name, "-w"], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.replace(/\n$/, "") : null;
}

// The value goes in on stdin (security's interactive mode), never in argv,
// so it does not show up in the process list.
function keychainWrite(name, value, guarded) {
  const quote = (s) => `"${String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  const line = `add-generic-password -U -a ${quote(ACCOUNT)} -s ${quote(name)} -l ${quote(`Switchboard ${name}`)} -w ${quote(value)}${guarded ? ' -T ""' : ""}\n`;
  const r = spawnSync("security", ["-i"], { input: line, encoding: "utf8" });
  if (r.status !== 0 || /error/i.test(r.stderr || "")) die(`could not save ${name} to the Keychain${r.stderr ? `: ${r.stderr.trim().split("\n")[0]}` : ""}`);
  // Reading a guarded item back would ask the person, so only plain items are checked.
  if (!guarded && keychainRead(name) !== value) die(`saved ${name} to the Keychain but could not read it back`);
}

// { value, where } where `where` says where it came from, for messages.
export function getSecret(name) {
  if (process.env[name]) return { value: process.env[name], where: "environment" };
  if (keychainOn()) {
    const v = keychainRead(name);
    if (v) return { value: v, where: "macOS Keychain" };
  }
  try {
    const v = fs.readFileSync(fileOf(name), "utf8").trim();
    if (v) return { value: v, where: tilde(fileOf(name)) };
  } catch {}
  return { value: null, where: null };
}

// Whether a secret is stored, without reading it (so a guarded item does not ask).
export function hasSecret(name) {
  if (process.env[name]) return true;
  if (keychainOn() && spawnSync("security", ["find-generic-password", "-a", ACCOUNT, "-s", name], { encoding: "utf8" }).status === 0) return true;
  return fs.existsSync(fileOf(name));
}

// Returns where it was saved.
export function setSecret(name, value, { guarded = false } = {}) {
  if (keychainOn()) {
    keychainWrite(name, value, guarded);
    return "the macOS Keychain";
  }
  const file = fileOf(name);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, value + "\n", { mode: 0o600 });
  fs.renameSync(tmp, file);
  return tilde(file);
}

export function deleteSecret(name) {
  if (keychainOn()) spawnSync("security", ["delete-generic-password", "-a", ACCOUNT, "-s", name], { encoding: "utf8" });
  try {
    fs.unlinkSync(fileOf(name));
  } catch {}
}
