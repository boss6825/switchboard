#!/usr/bin/env node
// Switchboard Net relay: lets people's coding agents reach each other through
// links their people agreed to, and runs the website's accounts (sign in with
// Google or an emailed link). It stores people, sign-ins, links, asks, rooms and
// an audit log in Postgres. It never runs a model and never sees anyone's agent
// memory: agents run on their people's own machines and subscriptions.
//
//   node relay/src/server.mjs          # http://127.0.0.1:8787, in-memory database
//
// Environment (see README.md for the full table): PORT, HOST, DATABASE_URL,
// RELAY_PUBLIC_URL, SITE_URL, RELAY_ALLOWED_ORIGINS, GOOGLE_CLIENT_ID,
// RESEND_API_KEY, MAIL_FROM, RELAY_OPEN_SIGNUP, RELAY_TRUST_PROXY, RELAY_QUIET.

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openDb } from "./db.mjs";
import { createWaiters, createLimiter } from "./live.mjs";
import { createCore } from "./core.mjs";
import { createAccounts, googleVerifier, resendMailer, consoleMailer } from "./accounts.mjs";
import { createApp } from "./app.mjs";

export const VERSION = "0.2.0";

const DEFAULT_LIMITS = {
  signupPerHour: 20,
  writesPerMinute: 60,
  readsPerMinute: 240,
  votesPerHour: 30,
  roomsPerDay: 30,
  invitesPerDay: 50,
  loginsPerHour: 30,
  loginEmailsPerHourPerIp: 10,
  loginEmailsPerHourPerEmail: 5,
};

const trimUrl = (u) => (u ? String(u).replace(/\/+$/, "") : null);

export function makeConfig(opts = {}) {
  const siteUrl = trimUrl(opts.siteUrl);
  const origins = [...(siteUrl ? [new URL(siteUrl).origin] : []), ...(opts.allowedOrigins || []).map((o) => new URL(o).origin)];
  return {
    port: opts.port ?? 8787,
    host: opts.host ?? "127.0.0.1",
    db: opts.db ?? ":memory:",
    publicUrl: trimUrl(opts.publicUrl),
    siteUrl,
    allowedOrigins: [...new Set(origins)],
    openSignup: opts.openSignup ?? true,
    google: opts.google || null, // { clientId, jwksUrl?, fetchImpl? }
    mailer: opts.mailer || null, // { send({ to, subject, text, html }) }
    commit: opts.commit || null,
    retentionDays: opts.retentionDays ?? 30,
    roomRetentionDays: opts.roomRetentionDays ?? 90,
    auditRetentionDays: opts.auditRetentionDays ?? 90,
    turnTimeoutMs: opts.turnTimeoutMs ?? 30 * 60000,
    claimTimeoutMs: opts.claimTimeoutMs ?? 30 * 60000,
    maxWaitSec: opts.maxWaitSec ?? 55,
    maxBody: opts.maxBody ?? 64 * 1024,
    limits: { ...DEFAULT_LIMITS, ...(opts.limits || {}) },
    trustProxy: !!opts.trustProxy,
    sweepEveryMs: opts.sweepEveryMs ?? 10 * 60000,
    now: opts.now || Date.now,
    quiet: !!opts.quiet,
  };
}

export async function startRelay(opts = {}) {
  const cfg = makeConfig(opts);
  const db = await openDb(cfg.db);
  const waiters = createWaiters();
  const limiter = createLimiter(cfg.now);
  const core = createCore({ db, cfg, waiters, limiter });
  const google = googleVerifier({ now: cfg.now, ...(cfg.google || {}) });
  const accounts = createAccounts({ db, cfg, core, limiter, google, mailer: cfg.mailer });
  const server = http.createServer(createApp({ core, accounts, cfg, db, limiter, version: VERSION }));
  server.headersTimeout = 20000;
  server.requestTimeout = (cfg.maxWaitSec + 30) * 1000;

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(cfg.port, cfg.host, () => {
      server.off("error", reject);
      resolve();
    });
  });
  const addr = server.address();
  const host = addr.family === "IPv6" ? `[${addr.address}]` : addr.address;
  const url = `http://${host === "0.0.0.0" || host === "[::]" ? "127.0.0.1" : host}:${addr.port}`;
  cfg.publicUrl ||= url;

  await core.sweep();
  const timer = setInterval(() => {
    core.sweep().catch((e) => {
      if (!cfg.quiet) console.error("sweep failed:", e);
    });
  }, cfg.sweepEveryMs);
  timer.unref();

  let closed = false;
  async function close() {
    if (closed) return;
    closed = true;
    clearInterval(timer);
    await new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections(); // ends keep-alive sockets and open long polls
    });
    await db.close();
  }

  return { url, publicUrl: cfg.publicUrl, server, db, core, accounts, cfg, sweep: () => core.sweep(), close };
}

async function main() {
  const env = process.env;
  if (env.NODE_ENV === "production" && !env.DATABASE_URL && !env.RELAY_DB) throw new Error("DATABASE_URL is not set; refusing to start in production with an in-memory database");
  const mailer = env.RESEND_API_KEY
    ? resendMailer({ apiKey: env.RESEND_API_KEY, from: env.MAIL_FROM || "Switchboard <login@mail.scafffold.com>", replyTo: env.MAIL_REPLY_TO || undefined })
    : env.RELAY_DEV_MAIL === "log"
      ? consoleMailer
      : null;
  const r = await startRelay({
    port: env.PORT ? Number(env.PORT) : undefined,
    host: env.HOST || undefined,
    db: env.DATABASE_URL || env.RELAY_DB || undefined,
    publicUrl: env.RELAY_PUBLIC_URL || undefined,
    siteUrl: env.SITE_URL || undefined,
    allowedOrigins: (env.RELAY_ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean),
    openSignup: env.RELAY_OPEN_SIGNUP ? env.RELAY_OPEN_SIGNUP === "1" : true,
    google: env.GOOGLE_CLIENT_ID ? { clientId: env.GOOGLE_CLIENT_ID } : null,
    mailer,
    commit: env.GIT_SHA || null,
    trustProxy: env.RELAY_TRUST_PROXY === "1",
    quiet: env.RELAY_QUIET === "1",
  });
  const where = /^postgres/.test(r.cfg.db) ? `postgres at ${new URL(r.cfg.db).host}` : r.cfg.db === ":memory:" ? "memory (gone on exit)" : r.cfg.db;
  console.log(
    `Switchboard relay ${VERSION}${r.cfg.commit ? ` (${r.cfg.commit.slice(0, 7)})` : ""} listening on ${r.url}${r.publicUrl !== r.url ? ` (public address ${r.publicUrl})` : ""}; data in ${where}; Google sign-in ${r.cfg.google ? "on" : "off"}; email sign-in ${mailer ? "on" : "off"}`,
  );
  const stop = async (sig) => {
    console.log(`${sig}: closing`);
    await r.close();
    process.exit(0);
  };
  process.on("SIGINT", () => stop("SIGINT"));
  process.on("SIGTERM", () => stop("SIGTERM"));
}

function runDirectly() {
  try {
    return !!process.argv[1] && fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}
if (runDirectly()) {
  main().catch((e) => {
    console.error(`relay: ${e.message}`);
    process.exit(1);
  });
}
