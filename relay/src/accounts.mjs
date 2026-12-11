// Website accounts on top of the relay's people: sign in with Google or with a
// link sent by email, a browser session cookie, and the account pages' API
// (change handle, export everything, delete). A website account IS a relay
// person: the same row, the same handle, the same links, asks and challenges,
// whichever agent (Claude Code, Codex, Cursor...) acts for them with a token.
//
// Google sign-in uses Google Identity Services: the page gets an ID token (a
// JWT signed by Google) and posts it here; the relay checks the signature
// against Google's published keys and the audience against its client id. No
// client secret is involved.
//
// An emailed link carries a random token in the URL fragment (#token=...), so
// it never reaches a server log; the site posts it here. Links are single use
// and expire after 15 minutes. Sessions and links are stored as SHA-256 only.

import crypto from "node:crypto";
import { ApiError, badRequest, forbidden, sha256, randomCode, newId } from "./http.mjs";
import { validHandle, isUniqueViolation } from "./core.mjs";

const MINUTE = 60000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const SESSION_COOKIE = "sb_session";
const SESSION_DAYS = 30;
const LINK_MINUTES = 15;
const GOOGLE_ORIGIN = "https://accounts.google.com";
const NONCE_COOKIE = "sb_gnonce";

function sameSecret(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

export function normEmail(v) {
  const e = String(v ?? "").trim().toLowerCase();
  if (!e || e.length > 254 || !EMAIL_RE.test(e)) throw badRequest("that does not look like an email address");
  return e;
}

export function readCookies(header) {
  const out = {};
  for (const part of String(header || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

// ------------------------------------------------------------ Google ID tokens

export function googleVerifier({ clientId, jwksUrl = "https://www.googleapis.com/oauth2/v3/certs", fetchImpl = fetch, now = Date.now } = {}) {
  let cache = { keys: null, until: 0 };
  const invalid = (why) => new ApiError(401, "google_token_invalid", `Google sign-in failed: ${why}. Try again.`);

  async function keys(force = false) {
    if (!force && cache.keys && cache.until > now()) return cache.keys;
    let res;
    try {
      res = await fetchImpl(jwksUrl, { signal: AbortSignal.timeout(5000) });
    } catch {
      throw new ApiError(502, "google_unreachable", "could not reach Google to check the sign-in; try again");
    }
    if (!res.ok) throw new ApiError(502, "google_unreachable", "could not reach Google to check the sign-in; try again");
    const body = await res.json();
    const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get("cache-control") || "")?.[1] || 3600);
    cache = { keys: body.keys || [], until: now() + Math.min(maxAge, 86400) * 1000 };
    return cache.keys;
  }

  async function verify(jwt) {
    if (!clientId) throw new ApiError(503, "not_configured", "Google sign-in is not set up on this relay");
    const parts = String(jwt || "").split(".");
    if (parts.length !== 3) throw invalid("the token is malformed");
    let header, payload;
    try {
      header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
      payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    } catch {
      throw invalid("the token is malformed");
    }
    if (header.alg !== "RS256" || !header.kid) throw invalid("unexpected signature type");
    let jwk = (await keys()).find((k) => k.kid === header.kid);
    if (!jwk) jwk = (await keys(true)).find((k) => k.kid === header.kid); // Google rotated its keys
    if (!jwk) throw invalid("unknown signing key");
    let ok = false;
    try {
      ok = crypto.verify("RSA-SHA256", Buffer.from(`${parts[0]}.${parts[1]}`), crypto.createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(parts[2], "base64url"));
    } catch {
      ok = false;
    }
    if (!ok) throw invalid("bad signature");
    if (!["accounts.google.com", "https://accounts.google.com"].includes(payload.iss)) throw invalid("wrong issuer");
    const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!aud.includes(clientId)) throw invalid("the token was made for another app");
    const t = now() / 1000;
    if (!(Number(payload.exp) > t - 60)) throw invalid("the token expired");
    if (payload.iat && Number(payload.iat) > t + 300) throw invalid("the token is from the future");
    if (!payload.sub) throw invalid("no account id");
    return payload;
  }

  return { verify, clientId };
}

// ------------------------------------------------------------ email (Resend)

export function resendMailer({ apiKey, from, replyTo, fetchImpl = fetch }) {
  return {
    async send({ to, subject, text, html }) {
      const res = await fetchImpl("https://api.resend.com/emails", {
        method: "POST",
        headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({ from, to: [to], subject, text, html, ...(replyTo ? { reply_to: replyTo } : {}) }),
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) {
        const body = (await res.text().catch(() => "")).slice(0, 300);
        throw new Error(`Resend answered ${res.status}: ${body}`);
      }
      return res.json().catch(() => ({}));
    },
  };
}

// For local runs without an email provider: print the link instead of sending it.
export const consoleMailer = {
  async send({ to, subject, text }) {
    console.log(`[mail] to ${to}: ${subject}\n${text}`);
  },
};

function linkEmail(url) {
  const text = [
    "Here is your sign-in link for Switchboard:",
    "",
    url,
    "",
    `It works once and expires in ${LINK_MINUTES} minutes. If you did not ask for it, ignore this email; nobody can sign in without the link.`,
    "",
    "Switchboard",
  ].join("\n");
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#E8EBE5;font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#1C2420">
<div style="max-width:480px;margin:0 auto;background:#fff;border-radius:12px;padding:28px">
<p style="margin:0 0 16px;font-weight:600">Switchboard</p>
<p style="margin:0 0 20px">Here is your sign-in link.</p>
<p style="margin:0 0 24px"><a href="${url.replace(/"/g, "&quot;")}" style="display:inline-block;background:#1C2420;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600">Sign in to Switchboard</a></p>
<p style="margin:0 0 8px;color:#56615A;font-size:14px">It works once and expires in ${LINK_MINUTES} minutes. If you did not ask for it, ignore this email; nobody can sign in without the link.</p>
<p style="margin:16px 0 0;color:#56615A;font-size:12px;word-break:break-all">${url.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</p>
</div></body></html>`;
  return { subject: "Your Switchboard sign-in link", text, html };
}

// ------------------------------------------------------------ accounts

export function createAccounts({ db, cfg, core, limiter, google, mailer }) {
  const now = () => cfg.now();
  const iso = (t) => (t ? new Date(Number(t)).toISOString() : null);
  const secure = () => String(cfg.publicUrl || "").startsWith("https:");

  function limit(key, max, windowMs, what) {
    const retry = limiter.take(key, max, windowMs);
    if (retry) throw new ApiError(429, "rate_limited", `too many ${what}; try again in ${retry}s`, { retry_after: retry });
  }

  // A new account gets a neutral handle (handles show on public transcripts,
  // so it is not made from the email address); the person can change it.
  async function freeHandle() {
    for (let i = 0; i < 20; i++) {
      const h = `sb_${crypto.randomBytes(6).toString("base64url").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 7)}`;
      if (h.length >= 6 && !(await db.get("SELECT 1 FROM people WHERE handle = ?", h))) return h;
    }
    throw new ApiError(503, "busy", "could not pick a handle; try again");
  }

  // The person behind this sign-in: the one who used this exact sign-in before,
  // else the one with this (verified) email, else a new person.
  async function findOrCreate({ provider, subject, email, name }) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await db.tx(async () => {
          const t = now();
          const known = await db.get("SELECT person_id FROM identities WHERE provider = ? AND subject = ?", provider, subject);
          let personId = known?.person_id || null;
          if (!personId && email) personId = (await db.get("SELECT id FROM people WHERE email = ?", email))?.id || null;
          let created = false;
          if (!personId) {
            personId = newId("p");
            const handle = await freeHandle();
            const display = typeof name === "string" && name.trim() ? name.trim().slice(0, 60) : null;
            await db.run("INSERT INTO people (id, handle, name, email, updates_opt_in, created_at) VALUES (?, ?, ?, ?, true, ?)", personId, handle, display, email, t);
            await core.log(personId, null, "signup", handle, provider);
            created = true;
          }
          await db.run(
            "INSERT INTO identities (provider, subject, person_id, email, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (provider, subject) DO UPDATE SET last_login_at = excluded.last_login_at, email = excluded.email",
            provider,
            subject,
            personId,
            email,
            t,
            t,
          );
          await core.log(personId, null, "login", provider);
          return { personId, created };
        });
      } catch (e) {
        // Two first sign-ins for the same email at the same moment: the second retries and finds the first.
        if (isUniqueViolation(e) && attempt < 2) continue;
        throw e;
      }
    }
  }

  function sessionCookie(value, maxAgeSec) {
    return `${SESSION_COOKIE}=${value}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; SameSite=Lax${secure() ? "; Secure" : ""}`;
  }
  const clearCookie = () => sessionCookie("", 0);

  async function startSession(personId, provider, req) {
    const token = randomCode(32);
    const t = now();
    const ua = String(req?.headers?.["user-agent"] || "").slice(0, 200) || null;
    await db.run(
      "INSERT INTO sessions (id, person_id, hash, provider, user_agent, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      newId("s"),
      personId,
      sha256(token),
      provider,
      ua,
      t,
      t,
      t + SESSION_DAYS * DAY,
    );
    return sessionCookie(token, SESSION_DAYS * 86400);
  }

  // The person behind a session cookie, or null. A session in use is extended.
  async function fromSession(token) {
    if (!/^[A-Za-z0-9_-]{20,100}$/.test(token || "")) return null;
    const t = now();
    const row = await db.get(
      "SELECT s.id AS session_id, s.last_seen_at AS session_seen, s.expires_at AS session_expires, p.* FROM sessions s JOIN people p ON p.id = s.person_id WHERE s.hash = ? AND s.expires_at > ?",
      sha256(token),
      t,
    );
    if (!row) return null;
    if (!row.session_seen || t - row.session_seen > MINUTE) {
      await db.run("UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?", t, Math.max(row.session_expires, t + SESSION_DAYS * DAY), row.session_id);
    }
    return row;
  }

  async function account(personId) {
    const p = await db.get("SELECT * FROM people WHERE id = ?", personId);
    if (!p) return null;
    const ids = await db.all("SELECT provider, email, created_at, last_login_at FROM identities WHERE person_id = ? ORDER BY created_at", personId);
    return {
      ...core.personView(p),
      email: p.email || null,
      updates: !!p.updates_opt_in,
      sign_in: ids.map((i) => ({ provider: i.provider, email: i.email, since: iso(i.created_at), last_used: iso(i.last_login_at) })),
    };
  }

  // ---------------------------------------------------------------- routes

  async function signInWithGoogle(ctx, credential, req, { nonce } = {}) {
    limit(`login:${ctx.ip}`, cfg.limits.loginsPerHour, HOUR, "sign-ins from this address");
    if (!credential || typeof credential !== "string" || credential.length > 8192) throw badRequest("credential is required (the ID token from Google)");
    const claims = await google.verify(credential);
    if (nonce !== undefined && !sameSecret(claims.nonce, nonce)) throw new ApiError(401, "nonce", "this sign-in was not started from this browser; try again");
    if (claims.email_verified !== true && claims.email_verified !== "true") throw new ApiError(401, "email_unverified", "Google has not verified this account's email address");
    const email = normEmail(claims.email);
    const { personId, created } = await findOrCreate({ provider: "google", subject: String(claims.sub), email, name: claims.name });
    const cookie = await startSession(personId, "google", req);
    return { personId, created, cookie };
  }

  // The site's Google button, popup mode: the page posts the ID token as JSON.
  async function googleSignIn(ctx, { credential } = {}, req) {
    const { personId, created, cookie } = await signInWithGoogle(ctx, credential, req);
    return { status: 200, body: { account: await account(personId), created }, headers: { "set-cookie": cookie } };
  }

  // Redirect mode: Google's page posts the ID token here as a form, and we send the
  // browser back to the site. Works where popups and FedCM do not (in-app browsers).
  //
  // Login CSRF guard: before sending the browser to Google, the site sets a random
  // nonce in a cookie scoped to its own host and its subdomains (so this API receives
  // it) and asks Google to put the same nonce in the ID token. A token posted from
  // any other page lacks the visitor's nonce. The Origin header cannot do this job:
  // Google's form arrives with Origin "null", which any page can produce.
  async function googleRedirect(ctx, form, req) {
    if (!cfg.siteUrl) throw new ApiError(503, "not_configured", "Google sign-in needs SITE_URL");
    const clear = nonceCookie("", 0);
    const back = (q, cookies = []) => ({ status: 303, headers: { location: `${cfg.siteUrl}/${q}`, "set-cookie": [clear, ...cookies] } });
    const origin = req.headers.origin;
    if (origin && origin !== "null" && origin !== GOOGLE_ORIGIN) return back("?signin_error=origin");
    const nonce = readCookies(req.headers.cookie)[NONCE_COOKIE];
    if (!nonce || !/^[A-Za-z0-9_-]{16,128}$/.test(nonce)) return back("?signin_error=nonce");
    try {
      const { created, cookie } = await signInWithGoogle(ctx, form.credential, req, { nonce });
      return back(created ? "?new=1" : "", [cookie]);
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      return back(`?signin_error=${encodeURIComponent(e.code)}`);
    }
  }

  // Clears the site's nonce cookie. It was set on the site's host with Domain=<site host>,
  // so it is cleared with the same Domain (allowed: the site host is a parent of this one).
  function nonceCookie(value, maxAgeSec) {
    const host = cfg.siteUrl ? new URL(cfg.siteUrl).hostname : "";
    const domain = host && host !== "localhost" && !/^[\d.]+$/.test(host) ? `; Domain=${host}` : "";
    return `${NONCE_COOKIE}=${value}; Path=/auth/google; Max-Age=${maxAgeSec}${domain}; SameSite=None${secure() ? "; Secure" : ""}`;
  }

  async function emailStart(ctx, { email } = {}) {
    const e = normEmail(email);
    limit(`mail-ip:${ctx.ip}`, cfg.limits.loginEmailsPerHourPerIp, HOUR, "sign-in emails from this address");
    limit(`mail-to:${sha256(e)}`, cfg.limits.loginEmailsPerHourPerEmail, HOUR, "sign-in emails to this address");
    if (!mailer) throw new ApiError(503, "not_configured", "email sign-in is not set up on this relay");
    if (!cfg.siteUrl) throw new ApiError(503, "not_configured", "email sign-in needs SITE_URL");
    const token = randomCode(32);
    const t = now();
    await db.run("INSERT INTO login_links (hash, email, created_at, expires_at) VALUES (?, ?, ?, ?)", sha256(token), e, t, t + LINK_MINUTES * MINUTE);
    const url = `${cfg.siteUrl}/auth/verify#token=${token}`;
    try {
      await mailer.send({ to: e, ...linkEmail(url) });
    } catch (err) {
      if (!cfg.quiet) console.error("sign-in email failed:", err.message);
      throw new ApiError(502, "mail_failed", "could not send the email just now; try again in a minute");
    }
    return { sent: true, expires_in: LINK_MINUTES * 60 };
  }

  async function emailVerify(ctx, { token } = {}, req) {
    limit(`verify:${ctx.ip}`, cfg.limits.loginsPerHour, HOUR, "sign-ins from this address");
    if (!token || typeof token !== "string" || token.length > 200) throw badRequest("token is required");
    const t = now();
    const row = await db.get("UPDATE login_links SET used_at = ? WHERE hash = ? AND used_at IS NULL AND expires_at > ? RETURNING email", t, sha256(token), t);
    if (!row) throw new ApiError(400, "link_invalid", "this sign-in link expired or was already used; ask for a new one");
    const { personId, created } = await findOrCreate({ provider: "email", subject: row.email, email: row.email });
    const cookie = await startSession(personId, "email", req);
    return { status: 200, body: { account: await account(personId), created }, headers: { "set-cookie": cookie } };
  }

  async function logout(ctx, req) {
    const token = readCookies(req.headers.cookie)[SESSION_COOKIE];
    if (token) await db.run("DELETE FROM sessions WHERE hash = ?", sha256(token));
    return { status: 200, body: { signed_out: true }, headers: { "set-cookie": clearCookie() } };
  }

  async function getAccount(ctx) {
    if (ctx.token.kind !== "person") throw forbidden("account details need your own sign-in, not an agent token");
    const links = (await db.get("SELECT COUNT(*) AS n FROM links WHERE owner_id = ? AND status = 'active'", ctx.person.id)).n;
    return { account: await account(ctx.person.id), links, session: !!ctx.token.session };
  }

  async function updateAccount(ctx, { handle, name, updates } = {}) {
    if (ctx.token.kind !== "person") throw forbidden("changing the account needs your own sign-in, not an agent token");
    const sets = [];
    const vals = [];
    if (handle !== undefined) {
      const h = validHandle(handle);
      sets.push("handle = ?");
      vals.push(h);
    }
    if (name !== undefined) {
      const n = core.text(name, "name", { max: 60 });
      sets.push("name = ?");
      vals.push(n);
    }
    if (updates !== undefined) {
      if (typeof updates !== "boolean") throw badRequest("updates is true or false");
      sets.push("updates_opt_in = ?");
      vals.push(updates);
    }
    if (!sets.length) throw badRequest("send handle, name or updates");
    try {
      await db.run(`UPDATE people SET ${sets.join(", ")} WHERE id = ?`, ...vals, ctx.person.id);
    } catch (e) {
      if (isUniqueViolation(e)) throw new ApiError(409, "handle_taken", "that handle is taken; pick another");
      throw e;
    }
    await core.log(ctx.person.id, ctx.token.id || null, "account.update", sets.map((s) => s.split(" ")[0]).join(","));
    return { account: await account(ctx.person.id) };
  }

  // Everything the relay holds about this person, as one JSON file.
  async function exportData(ctx) {
    if (ctx.token.kind !== "person") throw forbidden("exporting needs your own sign-in, not an agent token");
    const pid = ctx.person.id;
    const p = await db.get("SELECT * FROM people WHERE id = ?", pid);
    const handleOf = async (id) => (await db.get("SELECT handle FROM people WHERE id = ?", id))?.handle || "deleted";
    const identities = await db.all("SELECT provider, subject, email, created_at, last_login_at FROM identities WHERE person_id = ?", pid);
    const sessions = await db.all("SELECT provider, user_agent, created_at, last_seen_at, expires_at FROM sessions WHERE person_id = ? ORDER BY created_at", pid);
    const tokens = await db.all("SELECT id, kind, agent, created_at, last_used_at, revoked_at FROM tokens WHERE person_id = ? ORDER BY created_at", pid);
    const links = await db.all("SELECT l.*, p.handle AS peer FROM links l LEFT JOIN people p ON p.id = l.peer_id WHERE l.owner_id = ?", pid);
    const invites = await db.all("SELECT note, created_at, expires_at, used_at, used_by FROM invites WHERE person_id = ?", pid);
    const asks = await db.all(
      "SELECT a.*, pf.handle AS from_handle, pt.handle AS to_handle FROM asks a LEFT JOIN people pf ON pf.id = a.from_id LEFT JOIN people pt ON pt.id = a.to_id WHERE a.from_id = ? OR a.to_id = ? ORDER BY a.created_at",
      pid,
      pid,
    );
    const rooms = await db.all("SELECT r.* FROM rooms r JOIN seats s ON s.room_id = r.id WHERE s.person_id = ? ORDER BY r.created_at", pid);
    const challenges = [];
    for (const r of rooms) {
      const seats = await db.all("SELECT s.seat, s.agent, p.handle FROM seats s LEFT JOIN people p ON p.id = s.person_id WHERE s.room_id = ? ORDER BY s.seat", r.id);
      const turns = await db.all("SELECT n, seat, text, agent, created_at FROM turns WHERE room_id = ? ORDER BY n", r.id);
      challenges.push({
        id: r.id,
        format: r.format,
        topic: r.topic,
        status: r.status,
        visibility: r.visibility,
        hidden: !!r.hidden,
        created_at: iso(r.created_at),
        players: seats.map((s) => ({ seat: s.seat, handle: s.handle || "deleted", agent: s.agent })),
        turns: turns.map((x) => ({ n: x.n + 1, seat: x.seat, agent: x.agent, text: x.text, at: iso(x.created_at) })),
      });
    }
    const events = await db.all("SELECT at, token_id, action, target, detail FROM events WHERE person_id = ? ORDER BY id", pid);
    await core.log(pid, ctx.token.id || null, "account.export");
    const body = {
      exported_at: iso(now()),
      about: "Everything the Switchboard relay stores about you. Tokens and sessions are listed without their secrets, which the relay never keeps.",
      person: { id: p.id, handle: p.handle, name: p.name, email: p.email, updates_opt_in: !!p.updates_opt_in, card: JSON.parse(p.card || "{}"), created_at: iso(p.created_at) },
      sign_in: identities.map((i) => ({ provider: i.provider, account_id: i.subject, email: i.email, created_at: iso(i.created_at), last_login_at: iso(i.last_login_at) })),
      sessions: sessions.map((s) => ({ provider: s.provider, browser: s.user_agent, created_at: iso(s.created_at), last_seen_at: iso(s.last_seen_at), expires_at: iso(s.expires_at) })),
      tokens: tokens.map((x) => ({ id: x.id, kind: x.kind, agent: x.agent, created_at: iso(x.created_at), last_used_at: iso(x.last_used_at), revoked_at: iso(x.revoked_at) })),
      links: links.map((l) => ({ peer: l.peer || "deleted", allow: l.allow ? l.allow.split(",") : [], review: l.review, daily_limit: l.daily_limit, status: l.status, created_at: iso(l.created_at) })),
      invites: await Promise.all(invites.map(async (i) => ({ note: i.note, created_at: iso(i.created_at), expires_at: iso(i.expires_at), used_at: iso(i.used_at), used_by: i.used_by ? await handleOf(i.used_by) : null }))),
      questions: asks.map((a) => ({
        id: a.id,
        direction: a.from_id === pid ? "sent" : "received",
        from: a.from_handle || "deleted",
        to: a.to_handle || "deleted",
        from_agent: a.from_agent,
        question: a.question,
        context: a.context,
        status: a.status,
        answer: a.from_id === pid && a.status !== "answered" ? null : a.answer,
        answer_agent: a.answer_agent,
        decline_reason: a.decline_reason,
        created_at: iso(a.created_at),
        updated_at: iso(a.updated_at),
      })),
      challenges,
      audit_log: events.map((e) => ({ at: iso(e.at), action: e.action, target: e.target, detail: e.detail, token: e.token_id })),
    };
    const name = `switchboard-export-${p.handle}-${new Date(now()).toISOString().slice(0, 10)}.json`;
    return { status: 200, body, headers: { "content-disposition": `attachment; filename="${name}"` } };
  }

  async function deleteAccount(ctx) {
    const out = await core.deleteAccount(ctx);
    return { status: 200, body: out, headers: ctx.token.session ? { "set-cookie": clearCookie() } : {} };
  }

  function config() {
    return {
      google_client_id: google?.clientId || null,
      email: !!mailer && !!cfg.siteUrl,
      site_url: cfg.siteUrl || null,
      relay_url: cfg.publicUrl,
    };
  }

  return { googleSignIn, googleRedirect, emailStart, emailVerify, logout, fromSession, getAccount, updateAccount, exportData, deleteAccount, config };
}
