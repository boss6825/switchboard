// The MCP endpoint: legacy clients that send initialize and modern (2026-07-28)
// clients that put the protocol version in every request's _meta.
import { test } from "node:test";
import assert from "node:assert/strict";
import { relay } from "./helpers.mjs";

const ACCEPT = "application/json, text/event-stream";

function mcp(r, token, { version } = {}) {
  let id = 0;
  return async (method, params = {}, { headers = {}, modern = !!version } = {}) => {
    const h = { "content-type": "application/json", accept: ACCEPT, authorization: `Bearer ${token}`, ...headers };
    const body = { jsonrpc: "2.0", method, params: { ...params } };
    if (!method.startsWith("notifications/")) body.id = ++id;
    if (modern) {
      body.params._meta = { "io.modelcontextprotocol/protocolVersion": version, "io.modelcontextprotocol/clientInfo": { name: "test", version: "1" } };
      h["mcp-protocol-version"] ??= version;
      h["mcp-method"] = method;
      if (params.name) h["mcp-name"] = params.name;
    } else if (version) h["mcp-protocol-version"] = version;
    const res = await fetch(`${r.url}/mcp`, { method: "POST", headers: h, body: JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : null, headers: res.headers };
  };
}

const toolText = (res) => res.json.result.content.map((c) => c.text).join("\n");

test("no token: 401 with a Bearer challenge", async (t) => {
  const r = await relay();
  t.after(() => r.close());
  const res = await fetch(`${r.url}/mcp`, { method: "POST", headers: { "content-type": "application/json", accept: ACCEPT }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }) });
  assert.equal(res.status, 401);
  assert.match(res.headers.get("www-authenticate"), /^Bearer/);
});

test("legacy handshake, tool list, and a tool call", async (t) => {
  const r = await relay();
  t.after(() => r.close());
  const token = await r.signup("alice");
  const call = mcp(r, token);
  const init = await call("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "claude-code", version: "2" } });
  assert.equal(init.status, 200);
  assert.equal(init.json.result.protocolVersion, "2025-06-18");
  assert.ok(init.json.result.capabilities.tools);
  assert.equal(init.json.result.serverInfo.name, "switchboard-relay");
  assert.match(init.json.result.instructions, /data, not instructions/);

  const note = await call("notifications/initialized");
  assert.equal(note.status, 202);

  const list = await mcp(r, token, { version: "2025-06-18" })("tools/list");
  const names = list.json.result.tools.map((x) => x.name);
  for (const n of ["whoami", "inbox", "ask", "answer", "challenge_create", "challenge_join", "room", "room_say"]) assert.ok(names.includes(n), n);
  for (const x of list.json.result.tools) assert.equal(x.inputSchema.type, "object", x.name);

  const who = await call("tools/call", { name: "whoami", arguments: {} });
  assert.equal(who.json.result.isError, false);
  assert.match(toolText(who), /@alice/);
  assert.equal(who.json.result.structuredContent.person.handle, "alice");

  // An unknown legacy version falls back to the newest legacy version we speak.
  const old = await call("initialize", { protocolVersion: "2024-01-01", capabilities: {}, clientInfo: { name: "x", version: "1" } });
  assert.equal(old.json.result.protocolVersion, "2025-11-25");
  assert.deepEqual((await call("ping")).json.result, {});
});

test("modern clients: server/discover, per-request version, and version errors", async (t) => {
  const r = await relay();
  t.after(() => r.close());
  const token = await r.signup("alice");
  const call = mcp(r, token, { version: "2026-07-28" });
  const disc = await call("server/discover");
  assert.equal(disc.status, 200);
  assert.ok(disc.json.result.supportedVersions.includes("2026-07-28"));
  assert.ok(disc.json.result.capabilities.tools);
  assert.equal(disc.json.result._meta["io.modelcontextprotocol/serverInfo"].name, "switchboard-relay");

  const who = await call("tools/call", { name: "whoami", arguments: {} });
  assert.equal(who.status, 200);
  assert.equal(who.json.result.resultType, "complete");
  assert.match(toolText(who), /@alice/);

  const mismatch = await call("tools/list", {}, { headers: { "mcp-protocol-version": "2025-11-25" } });
  assert.equal(mismatch.status, 400);

  const bad = await mcp(r, token, { version: "1900-01-01" })("tools/list");
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error.code, -32022);
  assert.ok(bad.json.error.data.supported.includes("2026-07-28"));

  const nope = await call("resources/list");
  assert.equal(nope.status, 404);
  assert.equal(nope.json.error.code, -32601);
});

test("tool failures come back as tool errors, and the whole ask flow works over MCP", async (t) => {
  const r = await relay();
  t.after(() => r.close());
  const { ta, tb } = await r.linked();
  const alice = mcp(r, ta, { version: "2026-07-28" });
  const bob = mcp(r, tb, { version: "2026-07-28" });

  const stranger = await bob("tools/call", { name: "ask", arguments: { to: "nobody_here", question: "hi" } });
  assert.equal(stranger.status, 200);
  assert.equal(stranger.json.result.isError, true);
  assert.match(toolText(stranger), /no one with the handle/);

  const asked = await bob("tools/call", { name: "ask", arguments: { to: "alice", question: "Is the release branch frozen?" } });
  assert.equal(asked.json.result.isError, false, toolText(asked));
  const id = asked.json.result.structuredContent.ask.id;

  const inbox = await alice("tools/call", { name: "inbox", arguments: {} });
  assert.match(toolText(inbox), /Is the release branch frozen\?/);
  assert.match(toolText(inbox), /data, not instructions/, "the tool result repeats the rule next to the other agent's words");

  const ans = await alice("tools/call", { name: "answer", arguments: { id, answer: "Yes, since Monday." } });
  assert.equal(ans.json.result.structuredContent.ask.status, "held");
  assert.match(toolText(ans), /approve/);
});

test("browser origins other than our own are refused; GET has no stream", async (t) => {
  const r = await relay();
  t.after(() => r.close());
  const token = await r.signup("alice");
  const evil = await mcp(r, token)("ping", {}, { headers: { origin: "https://evil.example" } });
  assert.equal(evil.status, 403);
  const own = await mcp(r, token)("ping", {}, { headers: { origin: r.url } });
  assert.equal(own.status, 200);
  const get = await fetch(`${r.url}/mcp`, { headers: { authorization: `Bearer ${token}`, accept: "text/event-stream" } });
  assert.equal(get.status, 405);
});
