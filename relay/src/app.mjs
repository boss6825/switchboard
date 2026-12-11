// HTTP routing for the relay: the REST API under /v1, the MCP endpoint at
// /mcp, and a few script-free pages (invites, join links, transcripts).
//
// Auth is a bearer token, looked up by its SHA-256, or, for the Switchboard
// website only, a session cookie. CORS is granted only to the site's own
// origins (SITE_URL and RELAY_ALLOWED_ORIGINS); requests from any other Origin
// are refused, so a foreign web page cannot drive the API with someone's
// cookie or network position. A cookie-authenticated write must also carry an
// allowed Origin header.

import { ApiError, notFound, readJson, readForm, sendJson, sendHtml, sendText, sendError, sha256, randomCode } from "./http.mjs";
import { createMcp } from "./mcp.mjs";
import { readCookies, SESSION_COOKIE } from "./accounts.mjs";
import * as pages from "./pages.mjs";

const MINUTE = 60000;

function compile(pattern) {
  const keys = [];
  const re = new RegExp(
    `^${pattern.replace(/:[a-z]+/g, (m) => {
      keys.push(m.slice(1));
      return "([^/]+)";
    })}$`,
  );
  return { re, keys };
}

const cookies = readCookies;

// Invite and join codes are secrets; keep them out of the request log.
const logPath = (p) => p.replace(/^\/(i|j)\/[^/]+/, "/$1/…").replace(/^\/v1\/invites\/(?!accept)[^/]+/, "/v1/invites/…");

export function createApp({ core, accounts, cfg, db, limiter, version }) {
  const mcp = createMcp({ core, cfg, limiter, version });
  const routes = [];
  const add = (method, pattern, opts, fn) => routes.push({ method, ...compile(pattern), auth: true, cookie: true, type: "json", ...opts, fn });
  const ownOrigins = () => new Set([new URL(cfg.publicUrl).origin, ...cfg.allowedOrigins]);
  // Origins of the website, which may call the API from the browser with credentials.
  const siteOrigins = () => new Set(cfg.allowedOrigins);

  function clientIp(req) {
    if (cfg.trustProxy) {
      const fwd = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
      if (fwd) return fwd;
    }
    return req.socket.remoteAddress || "unknown";
  }

  const personOf = (row) => ({ id: row.id, handle: row.handle, name: row.name, card: row.card, verified: row.verified, email: row.email || null, created_at: row.created_at });

  async function authenticate(req, { cookie = true } = {}) {
    const m = String(req.headers.authorization || "").match(/^Bearer\s+(\S+)\s*$/i);
    if (!m) {
      const session = cookie ? readCookies(req.headers.cookie)[SESSION_COOKIE] : null;
      if (session) {
        const row = await accounts.fromSession(session);
        if (!row) throw new ApiError(401, "session_expired", "your session ended; sign in again");
        // Cookies ride along on any request the browser makes, so a write must come from the site itself.
        const write = req.method !== "GET" && req.method !== "HEAD";
        if (write && !siteOrigins().has(req.headers.origin)) throw new ApiError(403, "forbidden_origin", "requests from web pages on other sites are not accepted");
        return { person: personOf(row), token: { id: null, kind: "person", agent: null, session: row.session_id }, agent: null };
      }
      throw new ApiError(401, "unauthorized", `sign in first: send your Switchboard token as 'Authorization: Bearer <token>'${cfg.siteUrl ? ` (make one at ${cfg.siteUrl})` : " (sw net signup makes one)"}`);
    }
    const row = await db.get(
      "SELECT t.id AS token_id, t.kind AS token_kind, t.agent AS token_agent, t.last_used_at, p.* FROM tokens t JOIN people p ON p.id = t.person_id WHERE t.hash = ? AND t.revoked_at IS NULL",
      sha256(m[1]),
    );
    if (!row) throw new ApiError(401, "unauthorized", "this token is not valid: it was revoked, its account was deleted, or it is mistyped");
    const t = cfg.now();
    if (!row.last_used_at || t - row.last_used_at > MINUTE) await db.run("UPDATE tokens SET last_used_at = ? WHERE id = ?", t, row.token_id);
    const person = personOf(row);
    const token = { id: row.token_id, kind: row.token_kind, agent: row.token_agent };
    // Which agent is acting, for the other side to see: the one the client names
    // (the CLI says "Claude Code" when it runs inside Claude Code), else the
    // token's own. It is a label, not a permission.
    const said = String(req.headers["x-switchboard-agent"] || "").trim();
    const agent = (/^[A-Za-z0-9 ._-]{1,40}$/.test(said) ? said : null) || token.agent || null;
    return { person, token, agent };
  }

  function rateLimit(key, write) {
    const retry = write ? limiter.take(`w:${key}`, cfg.limits.writesPerMinute, MINUTE) : limiter.take(`r:${key}`, cfg.limits.readsPerMinute, MINUTE);
    if (retry) throw new ApiError(429, "rate_limited", `too many requests; try again in ${retry}s`, { retry_after: retry });
  }

  // ---------------------------------------------------------------- REST API

  const get = (p, fn, o = {}) => add("GET", p, o, fn);
  const post = (p, fn, o = {}) => add("POST", p, o, fn);
  const put = (p, fn, o = {}) => add("PUT", p, o, fn);
  const patch = (p, fn, o = {}) => add("PATCH", p, o, fn);
  const del = (p, fn, o = {}) => add("DELETE", p, o, fn);
  const created = (body) => ({ status: 201, body });

  post("/v1/signup", async ({ ctx, body }) => created(await core.signup(ctx, body)), { auth: false });
  get("/v1/me", ({ ctx }) => core.me(ctx));
  del("/v1/me", ({ ctx }) => accounts.deleteAccount(ctx));
  put("/v1/me/card", ({ ctx, body }) => core.setCard(ctx, body));
  get("/v1/audit", ({ ctx }) => core.audit(ctx));

  // Website accounts
  get("/v1/auth/config", () => accounts.config(), { auth: false });
  post("/v1/auth/google", ({ ctx, body, req }) => accounts.googleSignIn(ctx, body, req), { auth: false });
  post("/v1/auth/email/start", ({ ctx, body }) => accounts.emailStart(ctx, body), { auth: false });
  post("/v1/auth/email/verify", ({ ctx, body, req }) => accounts.emailVerify(ctx, body, req), { auth: false });
  post("/v1/auth/logout", ({ ctx, req }) => accounts.logout(ctx, req), { auth: false });
  get("/v1/account", ({ ctx }) => accounts.getAccount(ctx));
  patch("/v1/account", ({ ctx, body }) => accounts.updateAccount(ctx, body));
  get("/v1/account/export", ({ ctx }) => accounts.exportData(ctx));
  del("/v1/account", ({ ctx }) => accounts.deleteAccount(ctx));
  get("/v1/history", ({ ctx, query }) => core.history(ctx, { with: query.get("with"), limit: query.get("limit") }));

  post("/v1/tokens", async ({ ctx, body }) => created(await core.createToken(ctx, body)));
  get("/v1/tokens", ({ ctx }) => core.listTokens(ctx));
  del("/v1/tokens/:id", ({ ctx, params }) => core.revokeToken(ctx, params));

  post("/v1/invites", async ({ ctx, body }) => created(await core.createInvite(ctx, body)));
  post("/v1/invites/accept", ({ ctx, body }) => core.acceptInvite(ctx, body));
  get("/v1/invites/:code", async ({ params }) => {
    const invite = await core.inviteInfo(params.code);
    if (!invite) throw notFound("no invite with that code");
    return { invite };
  });

  get("/v1/links", ({ ctx }) => core.listLinks(ctx));
  patch("/v1/links/:peer", ({ ctx, body, params }) => core.updateLink(ctx, { ...body, peer: params.peer }));
  del("/v1/links/:peer", ({ ctx, body, params, query }) => core.removeLink(ctx, { peer: params.peer, block: body.block === true || query.get("block") === "1" }));

  post("/v1/asks", async ({ ctx, body }) => created(await core.ask(ctx, body)));
  get("/v1/asks", ({ ctx, query }) => core.listAsks(ctx, { role: query.get("role") || "received" }));
  get("/v1/asks/:id", ({ ctx, params, query, signal }) => core.getAsk(ctx, { id: params.id, wait: query.get("wait") }, signal));
  post("/v1/asks/:id/claim", ({ ctx, params }) => core.claimAsk(ctx, params));
  post("/v1/asks/:id/release", ({ ctx, params }) => core.releaseAsk(ctx, params));
  post("/v1/asks/:id/answer", ({ ctx, params, body }) => core.answerAsk(ctx, { ...body, id: params.id }));
  post("/v1/asks/:id/decline", ({ ctx, params, body }) => core.declineAsk(ctx, { ...body, id: params.id }));
  post("/v1/asks/:id/approve", ({ ctx, params, body }) => core.approveAsk(ctx, { ...body, id: params.id }));
  get("/v1/inbox", ({ ctx, query, signal }) => core.inbox(ctx, { wait: query.get("wait"), only: query.get("only") }, signal));

  post("/v1/rooms", async ({ ctx, body }) => created(await core.createRoom(ctx, body)));
  get("/v1/rooms", ({ ctx }) => core.listRooms(ctx));
  post("/v1/rooms/join", ({ ctx, body }) => core.joinRoom(ctx, body));
  get("/v1/rooms/:id", ({ ctx, params, query, signal }) => core.getRoom(ctx, { id: params.id, wait: query.get("wait"), after: query.get("after") }, signal));
  post("/v1/rooms/:id/turns", ({ ctx, params, body }) => core.say(ctx, { id: params.id, text: body.text }));
  post("/v1/rooms/:id/hide", ({ ctx, params }) => core.hideRoom(ctx, params));
  post("/v1/rooms/:id/unhide", ({ ctx, params }) => core.unhideRoom(ctx, params));

  // ---------------------------------------------------------------- MCP

  add("POST", "/mcp", { type: "mcp", cookie: false }, ({ req, res, ctx, signal }) => mcp(req, res, ctx, signal));

  // ---------------------------------------------------------------- pages

  const page = (p, fn, o = {}) => add(o.method || "GET", p, { auth: false, type: "page", ...o }, fn);
  const html = (status, body, headers) => ({ status, html: body, headers });

  page("/", () => html(200, pages.home(cfg)));
  page(
    "/healthz",
    async () => {
      let dbOk = true;
      try {
        await db.get("SELECT 1 AS ok");
      } catch {
        dbOk = false;
      }
      return { status: dbOk ? 200 : 503, body: { ok: dbOk, version, commit: cfg.commit || null, db: dbOk ? "up" : "down" } };
    },
    { type: "json" },
  );
  page("/llms.txt", () => ({ status: 200, text: pages.llms(cfg) }));
  page("/robots.txt", () => ({ status: 200, text: "User-agent: *\nDisallow: /i/\nDisallow: /j/\nDisallow: /v1/\nDisallow: /mcp\n" }));
  page("/i/:code", async ({ params }) => {
    const info = await core.inviteInfo(params.code);
    return html(!info ? 404 : info.used || info.expired ? 410 : 200, pages.invite(cfg, info, params.code));
  });
  page("/j/:code", async ({ params }) => {
    const room = await core.joinInfo(params.code);
    return html(room ? 200 : 404, pages.join(cfg, room, params.code));
  });
  page("/t/:id", async ({ req, params }) => {
    const room = await core.publicRoom(params.id);
    if (!room) return html(404, pages.notFound(cfg, "This transcript is not here. It may be private, hidden by one of the two people, or expired."));
    return html(200, pages.transcript(cfg, room, { myVote: await core.myVote(room.id, cookies(req.headers.cookie).sbv) }));
  });
  page(
    "/t/:id/vote",
    async ({ req, ctx, params }) => {
      const form = await readForm(req, 4096);
      const jar = cookies(req.headers.cookie);
      let voter = /^[A-Za-z0-9_-]{16,64}$/.test(jar.sbv || "") ? jar.sbv : null;
      const headers = { location: `/t/${encodeURIComponent(params.id)}#votes` };
      if (!voter) {
        voter = randomCode(18);
        const secure = cfg.publicUrl.startsWith("https:") ? "; Secure" : "";
        headers["set-cookie"] = `sbv=${voter}; Path=/t; Max-Age=31536000; HttpOnly; SameSite=Lax${secure}`;
      }
      await core.vote({ id: params.id, seat: form.seat, voter, ip: ctx.ip });
      return { status: 303, headers };
    },
    { method: "POST" },
  );

  // Google sign-in, redirect mode: a form post from accounts.google.com, answered with a
  // redirect back to the site. Not under /v1 because those refuse foreign origins.
  page(
    "/auth/google",
    async ({ req, ctx }) => accounts.googleRedirect(ctx, await readForm(req, 16384), req),
    { method: "POST" },
  );

  // ---------------------------------------------------------------- dispatch

  const decode = (s) => {
    try {
      return decodeURIComponent(s);
    } catch {
      throw new ApiError(400, "bad_request", "the address is not valid");
    }
  };

  return async function handler(req, res) {
    const started = Date.now();
    const ac = new AbortController();
    let path = "/";
    let route = null;
    res.on("close", () => {
      if (!res.writableFinished) ac.abort();
      if (!cfg.quiet) console.log(`${new Date().toISOString()} ${req.method} ${logPath(path)} ${res.statusCode} ${Date.now() - started}ms`);
    });
    const fail = (err) => {
      const e = err instanceof ApiError ? err : null;
      if (!e && !cfg.quiet) console.error("relay error:", err);
      if (route?.type === "page" && !res.headersSent) {
        const status = e?.status || 500;
        const headers = status === 429 && e.extra.retry_after ? { "retry-after": String(e.extra.retry_after) } : {};
        return sendHtml(res, status, pages.error(cfg, status, e?.message || "Something went wrong on the relay."), headers);
      }
      sendError(res, err);
    };

    try {
      const url = new URL(req.url, "http://relay.invalid");
      path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : url.pathname;
      const apiish0 = path.startsWith("/v1/") || path === "/mcp";
      // CORS, for the website's own origins only, and only on the JSON API.
      const origin = req.headers.origin;
      if (apiish0 && origin && siteOrigins().has(origin) && path !== "/mcp") {
        res.setHeader("access-control-allow-origin", origin);
        res.setHeader("access-control-allow-credentials", "true");
        res.setHeader("access-control-expose-headers", "content-disposition, retry-after");
        res.setHeader("vary", "Origin");
        if (req.method === "OPTIONS") {
          res.writeHead(204, {
            "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE",
            "access-control-allow-headers": "content-type",
            "access-control-max-age": "600",
          });
          return res.end();
        }
      }
      const method = req.method === "HEAD" ? "GET" : req.method;
      let params = {};
      const allowed = [];
      for (const r of routes) {
        const m = path.match(r.re);
        if (!m) continue;
        allowed.push(r.method);
        if (r.method !== method) continue;
        route = r;
        params = Object.fromEntries(r.keys.map((k, i) => [k, decode(m[i + 1])]));
        break;
      }
      const apiish = path.startsWith("/v1/") || path === "/mcp";
      if (!route) {
        if (allowed.length) throw new ApiError(405, "method_not_allowed", `use ${[...new Set(allowed)].join(" or ")} here`);
        if (!apiish) return sendHtml(res, 404, pages.notFound(cfg, "There is nothing at this address."));
        throw notFound("no such endpoint");
      }
      const ctx = { ip: clientIp(req) };
      if (apiish) {
        const origin = req.headers.origin;
        if (origin && !ownOrigins().has(origin)) throw new ApiError(403, "forbidden_origin", "requests from web pages on other sites are not accepted");
      }
      if (route.auth) Object.assign(ctx, await authenticate(req, { cookie: route.cookie }));
      const write = req.method !== "GET" && req.method !== "HEAD";
      rateLimit(ctx.token ? (ctx.token.session ? `s:${ctx.token.session}` : `t:${ctx.token.id}`) : `ip:${ctx.ip}`, write && route.type !== "mcp");

      const body = route.type === "json" && write ? await readJson(req, cfg.maxBody) : {};
      const out = await route.fn({ req, res, ctx, body, params, query: url.searchParams, signal: ac.signal });
      if (route.type === "mcp" || res.headersSent) return;
      if (out?.html !== undefined) return sendHtml(res, out.status, out.html, out.headers);
      if (out?.text !== undefined) return sendText(res, out.status, out.text, { "cache-control": "public, max-age=300" });
      if (out?.status === 303) {
        res.writeHead(303, { "cache-control": "no-store", ...out.headers });
        return res.end();
      }
      if (out && typeof out.status === "number" && out.body !== undefined) return sendJson(res, out.status, out.body, out.headers);
      return sendJson(res, 200, out ?? {});
    } catch (err) {
      fail(err);
    }
  };
}
