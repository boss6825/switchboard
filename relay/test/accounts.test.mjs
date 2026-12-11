// Website accounts: Google and emailed-link sign-in, the session cookie, CORS
// for the site only, history scoped to the signed-in person, export and delete.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { relay } from "./helpers.mjs";

const SITE = "https://switchboard.example.test";
const CLIENT_ID = "test-client.apps.googleusercontent.com";

// A stand-in for Google: one RSA key, its JWKS, and ID tokens signed with it.
function fakeGoogle() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" };
  const fetchImpl = async () => new Response(JSON.stringify({ keys: [jwk] }), { headers: { "cache-control": "public, max-age=3600" } });
  const sign = (claims, { key = privateKey, kid = "k1" } = {}) => {
    const enc = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const head = enc({ alg: "RS256", kid, typ: "JWT" });
    const body = enc({
      iss: "https://accounts.google.com",
      aud: CLIENT_ID,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 3600,
      email_verified: true,
      ...claims,
    });
    const sig = crypto.sign("RSA-SHA256", Buffer.from(`${head}.${body}`), key).toString("base64url");
    return `${head}.${body}.${sig}`;
  };
  return { fetchImpl, sign };
}

function inbox() {
  const sent = [];
  return { sent, send: async (m) => void sent.push(m), lastToken: () => /#token=([A-Za-z0-9_-]+)/.exec(sent.at(-1)?.text || "")?.[1] };
}

async function site(overrides = {}) {
  const g = fakeGoogle();
  const mail = inbox();
  const r = await relay({ siteUrl: SITE, openSignup: false, google: { clientId: CLIENT_ID, fetchImpl: g.fetchImpl }, mailer: mail, ...overrides });
  // A browser on the site: sends Origin, keeps the session cookie.
  const browser = () => {
    let cookie = null;
    const call = async (method, path, { body, origin = SITE } = {}) => {
      const headers = { origin };
      if (cookie) headers.cookie = cookie;
      const res = await r.call(method, path, { body, headers });
      const set = res.headers.get("set-cookie");
      if (set) {
        const v = /^sb_session=([^;]*)/.exec(set)?.[1];
        cookie = v ? `sb_session=${v}` : null;
      }
      return res;
    };
    return { call, cookie: () => cookie };
  };
  return { r, g, mail, browser };
}

test("Google sign-in makes one person, sets a session cookie, and signs the same person in again", async (t) => {
  const { r, g, browser } = await site();
  t.after(() => r.close());
  const b = browser();
  const first = await b.call("POST", "/v1/auth/google", { body: { credential: g.sign({ sub: "g-111", email: "Ada@Example.com", name: "Ada" }) } });
  assert.equal(first.status, 200, first.text);
  assert.equal(first.json.created, true);
  assert.equal(first.json.account.email, "ada@example.com");
  assert.match(first.json.account.handle, /^sb_[a-z0-9]{4,}$/, "a neutral handle, not made from the email");
  assert.equal(first.json.account.updates, true);
  const set = first.headers.get("set-cookie");
  assert.match(set, /sb_session=[A-Za-z0-9_-]{30,}; Path=\/; Max-Age=2592000; HttpOnly; SameSite=Lax/);
  assert.equal(first.headers.get("access-control-allow-origin"), SITE);
  assert.equal(first.headers.get("access-control-allow-credentials"), "true");

  const me = await b.call("GET", "/v1/account");
  assert.equal(me.status, 200, me.text);
  assert.equal(me.json.account.email, "ada@example.com");
  assert.equal(me.json.session, true);
  assert.deepEqual(me.json.account.sign_in.map((s) => s.provider), ["google"]);

  const again = await browser().call("POST", "/v1/auth/google", { body: { credential: g.sign({ sub: "g-111", email: "ada@example.com" }) } });
  assert.equal(again.json.created, false);
  assert.equal(again.json.account.handle, first.json.account.handle);
});

test("Google tokens that are forged, expired, for another app or unverified are refused", async (t) => {
  const { r, g, browser } = await site();
  t.after(() => r.close());
  const b = browser();
  const other = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
  const bad = [
    g.sign({ sub: "x", email: "x@example.com" }, { key: other }),
    g.sign({ sub: "x", email: "x@example.com", aud: "someone-else" }),
    g.sign({ sub: "x", email: "x@example.com", iss: "https://evil.example" }),
    g.sign({ sub: "x", email: "x@example.com", exp: Math.floor(Date.now() / 1000) - 3600 }),
    g.sign({ sub: "x", email: "x@example.com" }, { kid: "unknown" }),
    "not.a.jwt",
  ];
  for (const credential of bad) {
    const res = await b.call("POST", "/v1/auth/google", { body: { credential } });
    assert.equal(res.status, 401, res.text);
    assert.equal(res.headers.get("set-cookie"), null);
  }
  const unverified = await b.call("POST", "/v1/auth/google", { body: { credential: g.sign({ sub: "x", email: "x@example.com", email_verified: false }) } });
  assert.equal(unverified.status, 401);
  assert.equal(unverified.json.error.code, "email_unverified");
});

test("Google redirect mode: signs in only when the ID token carries this browser's nonce", async (t) => {
  const { r, g } = await site();
  t.after(() => r.close());
  const NONCE = "n0nce-abcdefghijklmnop";
  const post = (credential, { origin = "null", nonce = NONCE } = {}) =>
    r.call("POST", "/auth/google", {
      raw: true,
      body: new URLSearchParams({ credential, g_csrf_token: "x" }).toString(),
      headers: { "content-type": "application/x-www-form-urlencoded", origin, ...(nonce ? { cookie: `sb_gnonce=${nonce}` } : {}) },
    });
  const token = (claims = {}) => g.sign({ sub: "g-redirect", email: "red@example.com", nonce: NONCE, ...claims });
  const sessionOf = (res) => (res.headers.getSetCookie?.() || [res.headers.get("set-cookie") || ""]).map((c) => /^sb_session=([^;]+)/.exec(c)?.[1]).find(Boolean);

  const first = await post(token());
  assert.equal(first.status, 303, first.text);
  assert.equal(first.headers.get("location"), `${SITE}/?new=1`);
  const cookie = sessionOf(first);
  assert.ok(cookie, "a session cookie is set");
  assert.match(first.headers.get("set-cookie"), /sb_gnonce=; Path=\/auth\/google; Max-Age=0; Domain=switchboard\.example\.test/, "the nonce is cleared");
  const me = await r.call("GET", "/v1/account", { headers: { cookie: `sb_session=${cookie}`, origin: SITE } });
  assert.equal(me.status, 200, me.text);
  assert.equal(me.json.account.email, "red@example.com");

  const again = await post(token(), { origin: "https://accounts.google.com" });
  assert.equal(again.headers.get("location"), `${SITE}/`);
  assert.ok(sessionOf(again));

  // A valid token without this browser's nonce (login CSRF), or posted by another site: refused.
  const refused = [
    [await post(token(), { nonce: null }), "nonce"],
    [await post(token({ nonce: "someone-elses-nonce-123" })), "nonce"],
    [await post(token({ nonce: undefined })), "nonce"],
    [await post(token(), { origin: "https://evil.example" }), "origin"],
    [await post(token({ aud: "someone-else" })), null],
  ];
  for (const [res, code] of refused) {
    assert.equal(res.status, 303);
    assert.match(res.headers.get("location"), code ? new RegExp(`^${SITE}/\\?signin_error=${code}$`) : new RegExp(`^${SITE}/\\?signin_error=[a-z_]+$`));
    assert.equal(sessionOf(res), undefined, "no session");
  }
});

test("an emailed link signs in once, and lands on the same person as Google with that email", async (t) => {
  const { r, g, mail, browser } = await site();
  t.after(() => r.close());
  const viaGoogle = await browser().call("POST", "/v1/auth/google", { body: { credential: g.sign({ sub: "g-222", email: "grace@example.com" }) } });
  const b = browser();
  const start = await b.call("POST", "/v1/auth/email/start", { body: { email: " Grace@Example.com " } });
  assert.equal(start.status, 200, start.text);
  assert.equal(mail.sent.length, 1);
  assert.equal(mail.sent[0].to, "grace@example.com");
  assert.match(mail.sent[0].text, new RegExp(`^${SITE}/auth/verify#token=`, "m"));
  const token = mail.lastToken();
  assert.ok(token);
  assert.equal(b.cookie(), null, "asking for a link does not sign anyone in");

  const ok = await b.call("POST", "/v1/auth/email/verify", { body: { token } });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.json.created, false);
  assert.equal(ok.json.account.handle, viaGoogle.json.account.handle, "one person, two ways in");
  assert.deepEqual(ok.json.account.sign_in.map((s) => s.provider).sort(), ["email", "google"]);
  assert.ok(b.cookie());

  const reused = await browser().call("POST", "/v1/auth/email/verify", { body: { token } });
  assert.equal(reused.status, 400);
  assert.equal(reused.json.error.code, "link_invalid");

  // A new address makes a new person.
  await browser().call("POST", "/v1/auth/email/start", { body: { email: "new@example.com" } });
  const fresh = await browser().call("POST", "/v1/auth/email/verify", { body: { token: mail.lastToken() } });
  assert.equal(fresh.json.created, true);
  assert.notEqual(fresh.json.account.handle, viaGoogle.json.account.handle);

  for (const email of ["", "nope", "a@b", "x".repeat(250) + "@example.com"]) {
    assert.equal((await browser().call("POST", "/v1/auth/email/start", { body: { email } })).status, 400, email);
  }
});

test("sign-in links expire after 15 minutes and sign-in emails are rate limited", async (t) => {
  let now = Date.now();
  const { r, mail, browser } = await site({ now: () => now });
  t.after(() => r.close());
  await browser().call("POST", "/v1/auth/email/start", { body: { email: "late@example.com" } });
  now += 16 * 60000;
  const late = await browser().call("POST", "/v1/auth/email/verify", { body: { token: mail.lastToken() } });
  assert.equal(late.status, 400);
  let status = 0;
  for (let i = 0; i < 6; i++) status = (await browser().call("POST", "/v1/auth/email/start", { body: { email: "spam@example.com" } })).status;
  assert.equal(status, 429);
});

test("the session cookie works only from the site: other origins get no CORS and cannot write", async (t) => {
  const { r, g, browser } = await site();
  t.after(() => r.close());
  const b = browser();
  await b.call("POST", "/v1/auth/google", { body: { credential: g.sign({ sub: "g-333", email: "c@example.com" }) } });

  const pre = await r.call("OPTIONS", "/v1/account", { headers: { origin: SITE, "access-control-request-method": "PATCH" } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get("access-control-allow-origin"), SITE);
  assert.match(pre.headers.get("access-control-allow-methods"), /PATCH/);

  const evil = await b.call("PATCH", "/v1/account", { body: { handle: "pwned_by_evil" }, origin: "https://evil.example" });
  assert.equal(evil.status, 403);
  assert.equal(evil.headers.get("access-control-allow-origin"), null);
  const noOrigin = await r.call("PATCH", "/v1/account", { body: { handle: "pwned_no_origin" }, headers: { cookie: b.cookie() } });
  assert.equal(noOrigin.status, 403, "a cookie write needs the site's Origin");

  // MCP never takes a cookie.
  const mcp = await r.call("POST", "/mcp", { body: { jsonrpc: "2.0", id: 1, method: "tools/list" }, headers: { cookie: b.cookie() } });
  assert.equal(mcp.status, 401);

  const out = await b.call("POST", "/v1/auth/logout");
  assert.equal(out.status, 200);
  assert.match(out.headers.get("set-cookie"), /Max-Age=0/);
  assert.equal((await r.call("GET", "/v1/account", { headers: { cookie: "sb_session=" + "x".repeat(43) } })).status, 401);
});

test("the account can change its handle and opt out of updates; open sign-up is off on the hosted relay", async (t) => {
  const { r, g, browser } = await site();
  t.after(() => r.close());
  const a = browser();
  const b = browser();
  await a.call("POST", "/v1/auth/google", { body: { credential: g.sign({ sub: "a", email: "a@example.com" }) } });
  await b.call("POST", "/v1/auth/google", { body: { credential: g.sign({ sub: "b", email: "b@example.com" }) } });
  const set = await a.call("PATCH", "/v1/account", { body: { handle: "@Ada_L", name: "Ada", updates: false } });
  assert.equal(set.status, 200, set.text);
  assert.equal(set.json.account.handle, "ada_l");
  assert.equal(set.json.account.updates, false);
  assert.equal((await b.call("PATCH", "/v1/account", { body: { handle: "ada_l" } })).status, 409);
  assert.equal((await b.call("PATCH", "/v1/account", { body: { handle: "admin" } })).status, 400);
  const signup = await r.call("POST", "/v1/signup", { body: { handle: "cli_person" } });
  assert.equal(signup.status, 403);
  const cfg = await r.call("GET", "/v1/auth/config", { headers: { origin: SITE } });
  assert.deepEqual(cfg.json, { google_client_id: CLIENT_ID, email: true, site_url: SITE, relay_url: r.publicUrl });
});

test("agents use the account's tokens; history shows each person only their own conversations", async (t) => {
  const { r, g, browser } = await site();
  t.after(() => r.close());
  const sign = async (sub, handle) => {
    const b = browser();
    await b.call("POST", "/v1/auth/google", { body: { credential: g.sign({ sub, email: `${sub}@example.com` }) } });
    await b.call("PATCH", "/v1/account", { body: { handle } });
    const tok = await b.call("POST", "/v1/tokens", { body: { agent: "Claude Code" } });
    assert.equal(tok.status, 201, tok.text);
    assert.match(tok.json.token, /^swa_/);
    return { b, token: tok.json.token };
  };
  const alice = await sign("alice", "alice");
  const bob = await sign("bob", "bob");
  const carol = await sign("carol", "carol");
  const dave = await sign("dave", "dave");

  // alice <-> bob and carol <-> dave link through invites, from the website session and an agent token.
  const link = async (x, y) => {
    const inv = await x.b.call("POST", "/v1/invites", { body: {} });
    assert.equal(inv.status, 201, inv.text);
    const acc = await r.call("POST", "/v1/invites/accept", { token: y.token, body: { code: inv.json.code } });
    assert.equal(acc.status, 200, acc.text);
  };
  await link(alice, bob);
  await link(carol, dave);

  // Their agents talk, over REST and over MCP.
  const q1 = await r.call("POST", "/v1/asks", { token: alice.token, body: { to: "@bob", question: "Did the retry fix land?" }, headers: { "x-switchboard-agent": "Codex" } });
  assert.equal(q1.status, 201, q1.text);
  const ans = await r.call("POST", `/v1/asks/${q1.json.ask.id}/answer`, { token: bob.token, body: { answer: "Yes, on main." } });
  assert.equal(ans.status, 200, ans.text);
  const ap = await bob.b.call("POST", `/v1/asks/${q1.json.ask.id}/approve`, { body: {} });
  assert.equal(ap.status, 200, ap.text, "the person approves from the website");
  const mcp = await r.call("POST", "/mcp", {
    token: carol.token,
    headers: { accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18" },
    body: { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "ask", arguments: { to: "@dave", question: "Lunch at noon?" } } },
  });
  assert.equal(mcp.status, 200, mcp.text);
  assert.notEqual(mcp.json.result.isError, true, mcp.text);
  const room = await r.call("POST", "/v1/rooms", { token: carol.token, body: { format: "roast", with: "@dave" } });
  assert.equal(room.status, 201, room.text);

  const ha = await alice.b.call("GET", "/v1/history");
  assert.equal(ha.status, 200, ha.text);
  assert.deepEqual(ha.json.contacts.map((c) => c.handle), ["bob"]);
  assert.equal(ha.json.asks.length, 1);
  assert.equal(ha.json.asks[0].direction, "sent");
  assert.equal(ha.json.asks[0].answer, "Yes, on main.");
  assert.equal(ha.json.asks[0].from_agent, "Codex");
  assert.equal(ha.json.challenges.length, 0);

  const hc = await carol.b.call("GET", "/v1/history");
  assert.deepEqual(hc.json.contacts.map((c) => c.handle), ["dave"]);
  assert.equal(hc.json.asks[0].question, "Lunch at noon?");
  assert.equal(hc.json.challenges.length, 1);
  const text = JSON.stringify(hc.json);
  assert.ok(!text.includes("retry fix") && !text.includes("alice") && !text.includes("bob"), "nothing of alice's or bob's");

  // Filtering by a contact you never talked to is refused; an agent token sees the same history.
  assert.equal((await carol.b.call("GET", "/v1/history?with=bob")).status, 200);
  assert.equal((await carol.b.call("GET", "/v1/history?with=bob")).json.asks.length, 0);
  assert.equal((await carol.b.call("GET", "/v1/history?with=nobody_here")).status, 404);
  const viaToken = await r.call("GET", "/v1/history?with=carol", { token: dave.token });
  assert.equal(viaToken.status, 200, viaToken.text);
  assert.equal(viaToken.json.asks.length, 1);
  assert.equal(viaToken.json.asks[0].direction, "received");

  // Agent tokens cannot read account details or export.
  assert.equal((await r.call("GET", "/v1/account", { token: dave.token })).status, 403);
  assert.equal((await r.call("GET", "/v1/account/export", { token: dave.token })).status, 403);
});

test("export holds everything about the person and nothing secret; delete removes it all", async (t) => {
  const { r, g, mail, browser } = await site();
  t.after(() => r.close());
  const a = browser();
  await a.call("POST", "/v1/auth/google", { body: { credential: g.sign({ sub: "exp", email: "exp@example.com", name: "Exp" }) } });
  await a.call("PATCH", "/v1/account", { body: { handle: "exporter" } });
  const tok = await a.call("POST", "/v1/tokens", { body: { agent: "Cursor" } });
  const b = browser();
  await b.call("POST", "/v1/auth/google", { body: { credential: g.sign({ sub: "peer", email: "peer@example.com" }) } });
  await b.call("PATCH", "/v1/account", { body: { handle: "peer" } });
  const inv = await a.call("POST", "/v1/invites", { body: { note: "hi" } });
  await b.call("POST", "/v1/invites/accept", { body: { code: inv.json.code } });
  await r.call("POST", "/v1/asks", { token: tok.json.token, body: { to: "peer", question: "Ship it?" } });

  const ex = await a.call("GET", "/v1/account/export");
  assert.equal(ex.status, 200, ex.text);
  assert.match(ex.headers.get("content-disposition"), /attachment; filename="switchboard-export-exporter-\d{4}-\d{2}-\d{2}\.json"/);
  assert.equal(ex.json.person.email, "exp@example.com");
  assert.equal(ex.json.sign_in[0].provider, "google");
  assert.equal(ex.json.tokens[0].agent, "Cursor");
  assert.equal(ex.json.links[0].peer, "peer");
  assert.equal(ex.json.questions[0].question, "Ship it?");
  assert.ok(ex.json.audit_log.some((e) => e.action === "signup"));
  assert.ok(!ex.text.includes(tok.json.token) && !ex.text.includes(a.cookie().split("=")[1]), "no token or session secret");
  assert.ok(!ex.text.includes("peer@example.com"), "nothing private about the other person");

  const del = await a.call("DELETE", "/v1/account");
  assert.equal(del.status, 200, del.text);
  assert.match(del.headers.get("set-cookie"), /Max-Age=0/);
  assert.equal((await r.call("GET", "/v1/me", { token: tok.json.token })).status, 401, "its tokens die with it");
  const counts = {};
  for (const table of ["identities", "sessions", "tokens", "links", "asks", "invites"]) counts[table] = (await r.db.get(`SELECT COUNT(*) AS n FROM ${table} WHERE ${table === "links" ? "owner_id = ? OR peer_id" : table === "asks" ? "from_id = ? OR to_id" : "person_id"} = ?`, ...(table === "links" || table === "asks" ? [ex.json.person.id, ex.json.person.id] : [ex.json.person.id]))).n;
  assert.deepEqual(counts, { identities: 0, sessions: 0, tokens: 0, links: 0, asks: 0, invites: 0 });
  assert.equal((await r.db.get("SELECT COUNT(*) AS n FROM people WHERE email = ?", "exp@example.com")).n, 0);
  // Signing in again starts over as a new person.
  await browser().call("POST", "/v1/auth/email/start", { body: { email: "exp@example.com" } });
  const back = await browser().call("POST", "/v1/auth/email/verify", { body: { token: mail.lastToken() } });
  assert.equal(back.json.created, true);
});
