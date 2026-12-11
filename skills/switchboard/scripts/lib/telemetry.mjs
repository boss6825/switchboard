// Anonymous usage counter: how many machines installed Switchboard and how
// many Wrapped cards were made. One small POST per event with a random install
// id (made on first use, kept in ~/.switchboard/install-id), the version and the
// OS. Nothing about chats, folders, agents or the person is sent.
//
// Off with SWITCHBOARD_TELEMETRY=off, DO_NOT_TRACK=1, or `sw telemetry off`.
// It never blocks a command for more than ~2.5 seconds and never fails one.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { SB_HOME, VERSION, loadConfig, saveConfig } from "./config.mjs";
import { isTrue, usage } from "./util.mjs";

// Set once the counter is deployed; until then nothing is sent.
export const COUNTER_URL = process.env.SWITCHBOARD_COUNTER_URL || null;

const ID_FILE = () => path.join(SB_HOME, "install-id");

export function telemetryOff() {
  if (isTrue(process.env.DO_NOT_TRACK)) return "DO_NOT_TRACK is set";
  if (/^(0|off|false|no)$/i.test(process.env.SWITCHBOARD_TELEMETRY || "")) return "SWITCHBOARD_TELEMETRY is off";
  if (process.env.CI) return "running in CI";
  if (loadConfig().telemetry === false) return "turned off with telemetry off";
  return null;
}

export function installId({ create = true } = {}) {
  try {
    const id = fs.readFileSync(ID_FILE(), "utf8").trim();
    if (/^[0-9a-f-]{36}$/.test(id)) return id;
  } catch {}
  if (!create) return null;
  const id = crypto.randomUUID();
  try {
    fs.mkdirSync(SB_HOME, { recursive: true });
    fs.writeFileSync(ID_FILE(), id + "\n");
  } catch {}
  return id;
}

export async function ping(event) {
  if (!COUNTER_URL || telemetryOff()) return false;
  try {
    const r = await fetch(`${COUNTER_URL.replace(/\/$/, "")}/api/ping`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: installId(), event, version: VERSION, os: process.platform }),
      signal: AbortSignal.timeout(2500),
    });
    return r.ok;
  } catch {
    return false;
  }
}

export function cmdTelemetry([action]) {
  const cfg = loadConfig();
  if (action === "off" || action === "on") {
    cfg.telemetry = action === "on";
    saveConfig(cfg);
  } else if (action && action !== "status") usage("usage: telemetry [status|on|off]");
  const off = telemetryOff();
  console.log(
    off
      ? `Anonymous usage counting is off (${off}).`
      : `Anonymous usage counting is on: one ping on install and per Wrapped, with a random id (${installId({ create: false }) || "not made yet"}), the version and the OS. Turn it off: telemetry off`,
  );
  if (!COUNTER_URL) console.log("(This build has no counter address, so nothing is sent.)");
}
