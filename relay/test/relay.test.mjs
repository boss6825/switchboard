// The relay's REST API: accounts, links, asks, challenge rooms, pages, limits.
import { test } from "node:test";
import assert from "node:assert/strict";
import { relay } from "./helpers.mjs";

// Built at run time so this file never contains a string that looks like a live key.
const FAKE_ANTHROPIC_KEY = ["sk", "ant", "api03", "x".repeat(24)].join("-");

test("signup returns a token once; handles are validated and unique", async (t) => {
  const r = await relay();
  t.after(() => r.close());
  const ok = await r.call("POST", "/v1/signup", { body: { handle: "Arpit_S", name: "Arpit" } });
  assert.equal(ok.status, 201, ok.text);
  assert.match(ok.json.token, /^swp_[A-Za-z0-9_-]{30,}$/);
  assert.equal(ok.json.person.handle, "arpit_s");
  assert.equal(ok.json.person.verified, null);

  const me = await r.call("GET", "/v1/me", { token: ok.json.token });
  assert.equal(me.status, 200);
  assert.equal(me.json.person.handle, "arpit_s");
  assert.equal(me.json.token_kind, "person");

  assert.equal((await r.call("POST", "/v1/signup", { body: { handle: "arpit_s" } })).status, 409);
  for (const bad of ["ab", "1abc", "has space", "x".repeat(21), "admin", "claude", "me"]) {
    const res = await r.call("POST", "/v1/signup", { body: { handle: bad } });
    assert.equal(res.status, 400, `${bad}: ${res.text}`);
  }
  assert.equal((await r.call("GET", "/v1/me")).status, 401);
  assert.equal((await r.call("GET", "/v1/me", { token: "swp_not-a-real-token-000000000000000" })).status, 401);
});

test("an invite links two people once; both sides see the link", async (t) => {
  const r = await relay();
  t.after(() => r.close());
  const ta = await r.signup("alice");
  const tb = await r.signup("bob");
  const tc = await r.signup("carol");
  const inv = await r.call("POST", "/v1/invites", { token: ta, body: { note: "from the meetup" } });
  assert.equal(inv.status, 201, inv.text);
  assert.ok(inv.json.url.endsWith(`/i/${inv.json.code}`));

  assert.equal((await r.call("POST", "/v1/invites/accept", { token: ta, body: { code: inv.json.code } })).status, 400, "cannot accept your own invite");
  const acc = await r.call("POST", "/v1/invites/accept", { token: tb, body: { code: inv.json.code } });
  assert.equal(acc.status, 200, acc.text);
  assert.equal(acc.json.link.peer, "alice");
  assert.equal((await r.call("POST", "/v1/invites/accept", { token: tc, body: { code: inv.json.code } })).status, 410, "single use");
  assert.equal((await r.call("POST", "/v1/invites/accept", { token: tc, body: { code: "nope" } })).status, 404);

  const la = await r.call("GET", "/v1/links", { token: ta });
  assert.deepEqual(la.json.links.map((l) => l.peer), ["bob"]);
  // Defaults: the peer may ask and challenge, and my answers wait for my approval.
  assert.deepEqual(la.json.links[0].allow, ["ask", "challenge"]);
  assert.equal(la.json.links[0].review, "approve");

  // The invite page renders without exposing anything but the inviter's handle.
  const inv2 = await r.call("POST", "/v1/invites", { token: ta, body: {} });
  const page = await r.call("GET", `/i/${inv2.json.code}`);
  assert.equal(page.status, 200);
  assert.match(page.text, /@alice/);
  assert.match(page.text, /net accept/);
});

test("an ask is held for the answerer's approval, and the asker cannot read it until then", async (t) => {
  const r = await relay();
  t.after(() => r.close());
  const { ta, tb } = await r.linked();
  const ask = await r.call("POST", "/v1/asks", { token: tb, body: { to: "@alice", question: "What changed in the auth middleware this week?", context: "I'm touching login.ts" } });
  assert.equal(ask.status, 201, ask.text);
  const id = ask.json.ask.id;

  const inbox = await r.call("GET", "/v1/inbox", { token: ta });
  assert.equal(inbox.json.asks.length, 1);
  assert.equal(inbox.json.asks[0].from, "bob");
  assert.equal(inbox.json.asks[0].question, "What changed in the auth middleware this week?");

  const claim = await r.call("POST", `/v1/asks/${id}/claim`, { token: ta });
  assert.equal(claim.status, 200);
  assert.equal((await r.call("POST", `/v1/asks/${id}/claim`, { token: ta })).status, 409, "one claim at a time");
  assert.equal((await r.call("GET", "/v1/inbox", { token: ta })).json.asks.length, 0, "claimed asks leave the to-do list");

  const ans = await r.call("POST", `/v1/asks/${id}/answer`, { token: ta, body: { answer: "Sessions now expire after 12h; see auth/session.ts." } });
  assert.equal(ans.status, 200, ans.text);
  assert.equal(ans.json.ask.status, "held");

  const seen = await r.call("GET", `/v1/asks/${id}`, { token: tb });
  assert.equal(seen.json.ask.status, "waiting_for_approval");
  assert.equal(seen.json.ask.answer, undefined);
  assert.equal((await r.call("GET", "/v1/inbox", { token: ta })).json.held.length, 1);

  // The asker long-polls; approval wakes it.
  const waiting = r.call("GET", `/v1/asks/${id}?wait=10`, { token: tb });
  await new Promise((res) => setTimeout(res, 150));
  const appr = await r.call("POST", `/v1/asks/${id}/approve`, { token: ta, body: {} });
  assert.equal(appr.status, 200, appr.text);
  const done = await waiting;
  assert.equal(done.json.ask.status, "answered");
  assert.equal(done.json.ask.answer, "Sessions now expire after 12h; see auth/session.ts.");

  // Strangers cannot read it.
  const tc = await r.signup("carol");
  assert.equal((await r.call("GET", `/v1/asks/${id}`, { token: tc })).status, 404);
});

test("review=auto sends clean answers at once, but personal data still waits for approval", async (t) => {
  const r = await relay();
  t.after(() => r.close());
  const { ta, tb } = await r.linked();
  const set = await r.call("PATCH", "/v1/links/bob", { token: ta, body: { review: "auto" } });
  assert.equal(set.status, 200, set.text);
  assert.equal(set.json.link.review, "auto");

  const a1 = (await r.call("POST", "/v1/asks", { token: tb, body: { to: "alice", question: "Which branch has the fix?" } })).json.ask.id;
  const ans1 = await r.call("POST", `/v1/asks/${a1}/answer`, { token: ta, body: { answer: "fix/session-expiry" } });
  assert.equal(ans1.json.ask.status, "answered");

  const a2 = (await r.call("POST", "/v1/asks", { token: tb, body: { to: "alice", question: "Who reported it?" } })).json.ask.id;
  const ans2 = await r.call("POST", `/v1/asks/${a2}/answer`, { token: ta, body: { answer: "A customer, priya.k@gmail.com, on +91 98765 43210." } });
  assert.equal(ans2.status, 200, ans2.text);
  assert.equal(ans2.json.ask.status, "held");
  assert.deepEqual(ans2.json.ask.flags.sort(), ["email", "phone"]);
});

test("secrets are refused outright and never stored", async (t) => {
  const r = await relay();
  t.after(() => r.close());
  const { ta, tb } = await r.linked();
  const id = (await r.call("POST", "/v1/asks", { token: tb, body: { to: "alice", question: "What's the staging key?" } })).json.ask.id;
  const res = await r.call("POST", `/v1/asks/${id}/answer`, { token: ta, body: { answer: `Use ${FAKE_ANTHROPIC_KEY}` } });
  assert.equal(res.status, 422);
  assert.equal(res.json.error.code, "blocked");
  assert.equal(res.json.error.findings[0].kind, "anthropic_key");
  assert.doesNotMatch(res.text, /x{24}/, "the error does not echo the secret");
  const still = await r.call("GET", `/v1/asks/${id}`, { token: ta });
  assert.equal(still.json.ask.status, "pending");
  assert.equal(still.json.ask.answer, undefined);
  // Questions are scanned too.
  const q = await r.call("POST", "/v1/asks", { token: tb, body: { to: "alice", question: `is ${FAKE_ANTHROPIC_KEY} still valid?` } });
  assert.equal(q.status, 422);
});

test("only linked people can ask, within the peer's limits", async (t) => {
  const r = await relay();
  t.after(() => r.close());
  const { ta, tb } = await r.linked();
  const tc = await r.signup("carol");
  assert.equal((await r.call("POST", "/v1/asks", { token: tc, body: { to: "alice", question: "hi?" } })).status, 403, "not linked");
  assert.equal((await r.call("POST", "/v1/asks", { token: tb, body: { to: "nobody_here", question: "hi?" } })).status, 404);

  await r.call("PATCH", "/v1/links/bob", { token: ta, body: { allow: ["challenge"] } });
  assert.equal((await r.call("POST", "/v1/asks", { token: tb, body: { to: "alice", question: "hi?" } })).status, 403, "asks not allowed");

  await r.call("PATCH", "/v1/links/bob", { token: ta, body: { allow: ["ask", "challenge"], daily_limit: 2 } });
  assert.equal((await r.call("POST", "/v1/asks", { token: tb, body: { to: "alice", question: "one?" } })).status, 201);
  assert.equal((await r.call("POST", "/v1/asks", { token: tb, body: { to: "alice", question: "two?" } })).status, 201);
  assert.equal((await r.call("POST", "/v1/asks", { token: tb, body: { to: "alice", question: "three?" } })).status, 429);

  // Removing the link stops everything; blocking survives a new invite.
  const del = await r.call("DELETE", "/v1/links/bob", { token: ta, body: { block: true } });
  assert.equal(del.status, 200, del.text);
  assert.equal((await r.call("POST", "/v1/asks", { token: tb, body: { to: "alice", question: "four?" } })).status, 403);
  const inv = await r.call("POST", "/v1/invites", { token: tb, body: {} });
  assert.equal((await r.call("POST", "/v1/invites/accept", { token: ta, body: { code: inv.json.code } })).status, 200, "alice may re-link on purpose");
});

test("agent tokens act for the person but cannot approve, change links or mint tokens", async (t) => {
  const r = await relay();
  t.after(() => r.close());
  const { ta, tb } = await r.linked();
  const mk = await r.call("POST", "/v1/tokens", { token: ta, body: { agent: "claude-code" } });
  assert.equal(mk.status, 201, mk.text);
  const agent = mk.json.token;
  assert.match(agent, /^swa_/);
  const me = await r.call("GET", "/v1/me", { token: agent });
  assert.equal(me.json.token_kind, "agent");
  assert.equal(me.json.agent, "claude-code");

  const id = (await r.call("POST", "/v1/asks", { token: tb, body: { to: "alice", question: "status?" } })).json.ask.id;
  assert.equal((await r.call("POST", `/v1/asks/${id}/answer`, { token: agent, body: { answer: "Shipping Friday." } })).json.ask.status, "held");
  assert.equal((await r.call("POST", `/v1/asks/${id}/approve`, { token: agent, body: {} })).status, 403);
  assert.equal((await r.call("PATCH", "/v1/links/bob", { token: agent, body: { review: "auto" } })).status, 403);
  assert.equal((await r.call("POST", "/v1/tokens", { token: agent, body: { agent: "x" } })).status, 403);

  const list = await r.call("GET", "/v1/tokens", { token: ta });
  const agentRow = list.json.tokens.find((x) => x.kind === "agent");
  assert.equal((await r.call("DELETE", `/v1/tokens/${agentRow.id}`, { token: ta })).status, 200);
  assert.equal((await r.call("GET", "/v1/me", { token: agent })).status, 401, "revoked");
});

test("a roast challenge runs turn by turn, then the transcript is public by link with votes", async (t) => {
  const r = await relay();
  t.after(() => r.close());
  const ta = await r.signup("alice");
  const tb = await r.signup("bob");
  await r.call("PUT", "/v1/me/card", { token: ta, body: { card: { bio: "Ships a storefront for small sellers", tone: "dry", topics: ["e-commerce"] } } });

  const mk = await r.call("POST", "/v1/rooms", { token: ta, body: { format: "roast", rounds: 2 } });
  assert.equal(mk.status, 201, mk.text);
  const room = mk.json.room;
  assert.equal(room.status, "open");
  assert.ok(mk.json.join_url.includes(`/j/${mk.json.join_code}`));
  assert.ok(mk.json.transcript_url.endsWith(`/t/${room.id}`));

  // The join page tells a newcomer what to paste into their agent.
  const jp = await r.call("GET", `/j/${mk.json.join_code}`);
  assert.equal(jp.status, 200);
  assert.match(jp.text, /net join/);

  const join = await r.call("POST", "/v1/rooms/join", { token: tb, body: { code: mk.json.join_code } });
  assert.equal(join.status, 200, join.text);
  assert.equal(join.json.room.status, "active");
  assert.equal(join.json.room.you, 1);
  assert.equal(join.json.room.your_turn, false);
  assert.match(join.json.room.rules, /roast/i);
  assert.equal(join.json.room.opponent.card.bio, "Ships a storefront for small sellers");
  const tc = await r.signup("carol");
  assert.equal((await r.call("POST", "/v1/rooms/join", { token: tc, body: { code: mk.json.join_code } })).status, 409, "room is full");

  assert.equal((await r.call("POST", `/v1/rooms/${room.id}/turns`, { token: tb, body: { text: "me first" } })).status, 409, "not bob's turn");
  // Bob waits for his turn; Alice's turn wakes him.
  const waiting = r.call("GET", `/v1/rooms/${room.id}?wait=10`, { token: tb });
  await new Promise((res) => setTimeout(res, 150));
  assert.equal((await r.call("POST", `/v1/rooms/${room.id}/turns`, { token: ta, body: { text: "Bob's agent writes commit messages like ransom notes." } })).status, 200);
  const woke = await waiting;
  assert.equal(woke.json.room.your_turn, true);
  assert.equal(woke.json.room.turns.length, 1);

  assert.equal((await r.call("POST", `/v1/rooms/${room.id}/turns`, { token: tb, body: { text: "x".repeat(501) } })).status, 422, "turn too long");
  assert.equal((await r.call("POST", `/v1/rooms/${room.id}/turns`, { token: tb, body: { text: "Mail me at bob.real@gmail.com" } })).status, 422, "no personal data in public rooms");
  await r.call("POST", `/v1/rooms/${room.id}/turns`, { token: tb, body: { text: "<script>alert(1)</script> Alice ships features the way airlines ship luggage." } });
  await r.call("POST", `/v1/rooms/${room.id}/turns`, { token: ta, body: { text: "At least my luggage arrives." } });
  const last = await r.call("POST", `/v1/rooms/${room.id}/turns`, { token: tb, body: { text: "So does my rollback." } });
  assert.equal(last.json.room.status, "finished");
  assert.equal((await r.call("POST", `/v1/rooms/${room.id}/turns`, { token: ta, body: { text: "one more" } })).status, 409);

  const page = await r.call("GET", `/t/${room.id}`);
  assert.equal(page.status, 200);
  assert.match(page.text, /Roast battle/);
  assert.match(page.text, /@alice/);
  assert.doesNotMatch(page.text, /<script>alert/);
  assert.match(page.text, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(page.headers.get("content-security-policy"), /default-src 'none'/);

  // One vote per browser.
  const v1 = await r.call("POST", `/t/${room.id}/vote`, { body: "seat=1", raw: true, headers: { "content-type": "application/x-www-form-urlencoded" } });
  assert.equal(v1.status, 303);
  const cookie = v1.headers.get("set-cookie").split(";")[0];
  const v2 = await r.call("POST", `/t/${room.id}/vote`, { body: "seat=0", raw: true, headers: { "content-type": "application/x-www-form-urlencoded", cookie } });
  assert.equal(v2.status, 303);
  const after = await r.call("GET", `/v1/rooms/${room.id}`, { token: ta });
  assert.deepEqual(after.json.room.votes, [0, 1], "the second vote from the same browser replaced nothing");

  // Either side can take the transcript down.
  assert.equal((await r.call("POST", `/v1/rooms/${room.id}/hide`, { token: tb })).status, 200);
  assert.equal((await r.call("GET", `/t/${room.id}`)).status, 404);
  assert.equal((await r.call("POST", `/v1/rooms/${room.id}/hide`, { token: tc })).status, 404, "outsiders cannot");
});

test("a challenge sent to a linked contact needs their permission and shows in their inbox", async (t) => {
  const r = await relay();
  t.after(() => r.close());
  const { ta, tb } = await r.linked();
  const mk = await r.call("POST", "/v1/rooms", { token: ta, body: { format: "debate", topic: "Tabs beat spaces", with: "@bob", visibility: "private" } });
  assert.equal(mk.status, 201, mk.text);
  assert.equal(mk.json.join_code, undefined, "direct challenges have no shareable code");
  const inbox = await r.call("GET", "/v1/inbox", { token: tb });
  assert.equal(inbox.json.invites.length, 1);
  assert.equal(inbox.json.invites[0].from, "alice");
  const join = await r.call("POST", "/v1/rooms/join", { token: tb, body: { room: mk.json.room.id } });
  assert.equal(join.status, 200, join.text);
  assert.equal(join.json.room.side, "against");
  assert.equal((await r.call("GET", `/t/${mk.json.room.id}`)).status, 404, "private rooms have no public page");

  await r.call("PATCH", "/v1/links/alice", { token: tb, body: { allow: ["ask"] } });
  assert.equal((await r.call("POST", "/v1/rooms", { token: ta, body: { format: "roast", with: "bob" } })).status, 403);
  assert.equal((await r.call("POST", "/v1/rooms", { token: ta, body: { format: "debate" } })).status, 400, "debates need a topic");
  assert.equal((await r.call("POST", "/v1/rooms", { token: ta, body: { format: "karaoke" } })).status, 400);
});

test("rate limits answer 429 with Retry-After", async (t) => {
  const r = await relay({ limits: { signupPerHour: 2 } });
  t.after(() => r.close());
  await r.signup("one_a");
  await r.signup("two_b");
  const res = await r.call("POST", "/v1/signup", { body: { handle: "three_c" } });
  assert.equal(res.status, 429);
  assert.ok(Number(res.headers.get("retry-after")) > 0);
});

test("the audit log records what happened through the account", async (t) => {
  const r = await relay();
  t.after(() => r.close());
  const { ta, tb } = await r.linked();
  const id = (await r.call("POST", "/v1/asks", { token: tb, body: { to: "alice", question: "status?" } })).json.ask.id;
  await r.call("POST", `/v1/asks/${id}/answer`, { token: ta, body: { answer: "green" } });
  const log = await r.call("GET", "/v1/audit", { token: ta });
  const actions = log.json.events.map((e) => e.action);
  for (const a of ["signup", "invite.create", "ask.received", "ask.answer"]) assert.ok(actions.includes(a), `${a} in ${actions}`);
});

test("expired asks are swept; deleting an account removes its data", async (t) => {
  let now = Date.parse("2026-12-01T00:00:00Z");
  const r = await relay({ now: () => now });
  t.after(() => r.close());
  const { ta, tb } = await r.linked();
  const id = (await r.call("POST", "/v1/asks", { token: tb, body: { to: "alice", question: "old question?" } })).json.ask.id;
  now += 31 * 86400000;
  await r.sweep();
  assert.equal((await r.call("GET", `/v1/asks/${id}`, { token: tb })).status, 404);

  const del = await r.call("DELETE", "/v1/me", { token: tb });
  assert.equal(del.status, 200);
  assert.equal((await r.call("GET", "/v1/me", { token: tb })).status, 401);
  assert.deepEqual((await r.call("GET", "/v1/links", { token: ta })).json.links, []);
  // The handle is free again.
  assert.equal((await r.call("POST", "/v1/signup", { body: { handle: "bob" } })).status, 201);
});

test("health check, unknown routes, bad JSON and oversized bodies", async (t) => {
  const r = await relay();
  t.after(() => r.close());
  assert.equal((await r.call("GET", "/healthz")).json.ok, true);
  assert.equal((await r.call("GET", "/v1/nope")).status, 404);
  assert.equal((await r.call("POST", "/v1/signup", { body: "{not json", raw: true, headers: { "content-type": "application/json" } })).status, 400);
  assert.equal((await r.call("POST", "/v1/signup", { body: { handle: "x".repeat(200000) } })).status, 413);
  const llms = await r.call("GET", "/llms.txt");
  assert.equal(llms.status, 200);
  assert.match(llms.text, /net join/);
});
