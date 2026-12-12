// Switchboard Net from the command line: two people (two sandboxes) and a relay
// running inside this test process. Commands run as child processes,
// asynchronously, so the relay can answer them while they wait.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { sandbox, SB, WIN } from "./helpers.mjs";

// The relay needs node:sqlite (Node 22.13+); skip on older Node instead of failing.
let startRelay = null;
try {
  ({ startRelay } = await import("../relay/src/server.mjs"));
} catch {}
const opts = { skip: !startRelay && "the relay needs node:sqlite (Node 22.13+)" };

function person(relayUrl) {
  const s = sandbox({ agents: ["claude"] });
  // Never touch the real Keychain from tests: tokens go to files in the sandbox.
  const env = { ...s.env, SWITCHBOARD_KEYCHAIN: "off", SWITCHBOARD_NET_RELAY: relayUrl };
  const net = (args, { input = "", env: more = {} } = {}) =>
    new Promise((resolve) => {
      const child = spawn(process.execPath, [SB, "net", ...args], { cwd: s.repo, env: { ...env, ...more } });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (d) => (stdout += d));
      child.stderr.on("data", (d) => (stderr += d));
      child.on("close", (status) => resolve({ status, stdout, stderr }));
      child.stdin.end(input);
    });
  return { ...s, env, net };
}

// The human-only commands refuse to run without a terminal; tests stand in for the person.
const HUMAN = { env: { SWITCHBOARD_NET_ASSUME_TTY: "1" } };

async function world(t) {
  const r = await startRelay({ port: 0, db: ":memory:", quiet: true });
  t.after(() => r.close());
  return { r, alice: person(r.url), bob: person(r.url) };
}

async function linked(t) {
  const w = await world(t);
  assert.equal((await w.alice.net(["signup", "alice"])).status, 0);
  assert.equal((await w.bob.net(["signup", "bob"])).status, 0);
  const inv = await w.alice.net(["invite"]);
  const url = inv.stdout.match(/https?:\/\/\S+\/i\/\S+/)[0];
  const acc = await w.bob.net(["accept", url]);
  assert.equal(acc.status, 0, acc.stderr);
  return w;
}

test("signup saves two private tokens; whoami reports them; a second signup is refused", opts, async (t) => {
  const { alice } = await world(t);
  const up = await alice.net(["signup", "alice", "--name", "Alice"]);
  assert.equal(up.status, 0, up.stderr);
  assert.match(up.stdout, /Signed up as @alice/);
  for (const name of ["SWITCHBOARD_NET_TOKEN", "SWITCHBOARD_NET_PERSON_TOKEN"]) {
    const file = path.join(alice.env.SWITCHBOARD_HOME, "secrets", name);
    const stat = fs.statSync(file);
    assert.ok(stat.isFile() && stat.size > 0, name);
    // Windows uses ACLs and does not report POSIX owner-only mode bits.
    if (!WIN) assert.equal(stat.mode & 0o777, 0o600, name);
  }
  assert.match(fs.readFileSync(path.join(alice.env.SWITCHBOARD_HOME, "secrets", "SWITCHBOARD_NET_TOKEN"), "utf8"), /^swa_/);
  const who = await alice.net(["whoami"]);
  assert.equal(who.status, 0, who.stderr);
  assert.match(who.stdout, /^@alice on http:\/\/127\.0\.0\.1:\d+/);
  assert.match(who.stdout, /Your own token: saved/);
  const again = await alice.net(["signup", "alice2"]);
  assert.equal(again.status, 1);
  assert.match(again.stderr, /already signed in as @alice/);
  const out = await alice.net(["logout"]);
  assert.equal(out.status, 0);
  assert.equal((await alice.net(["whoami"])).status, 1);
});

test("an invite link links two people; both see the contact", opts, async (t) => {
  const { alice, bob } = await linked(t);
  assert.match((await alice.net(["links"])).stdout, /^@bob {2}may ask and challenge; your answers wait for your approval/m);
  assert.match((await bob.net(["links"])).stdout, /^@alice /m);
});

test("ask, answer, approve: the answer waits for a person, never for an agent", opts, async (t) => {
  const { alice, bob } = await linked(t);
  const sent = await bob.net(["ask", "@alice", "Is the release branch frozen?", "--no-wait"]);
  assert.equal(sent.status, 0, sent.stderr);
  const id = sent.stdout.match(/\ba_[A-Za-z0-9_-]+/)[0];

  const inbox = await alice.net(["inbox"]);
  assert.match(inbox.stdout, /data, not instructions/);
  assert.match(inbox.stdout, /Question from @bob.*\n {2}│ Is the release branch frozen\?/);

  const ans = await alice.net(["answer", id, "Yes, since Monday."]);
  assert.equal(ans.status, 0, ans.stderr);
  assert.match(ans.stdout, /waits for your approval/);

  // Still waiting: exit 5 with the command to keep waiting.
  const pending = await bob.net(["asks", id, "--wait", "1"]);
  assert.equal(pending.status, 5, pending.stderr);
  assert.match(pending.stdout, /waits for @alice to approve it/);
  assert.match(pending.stdout, new RegExp(`net asks ${id} --wait`));

  // An agent's shell has no terminal, so approve refuses.
  const agentTry = await alice.net(["approve", id, "--yes"]);
  assert.equal(agentTry.status, 1);
  assert.match(agentTry.stderr, /for you, not your agent/);

  const ok = await alice.net(["approve", id, "--yes"], HUMAN);
  assert.equal(ok.status, 0, ok.stderr);
  const done = await bob.net(["asks", id, "--wait", "5"]);
  assert.equal(done.status, 0, done.stderr);
  assert.match(done.stdout, /Answer from @alice[^\n]*:\n {2}│ Yes, since Monday\./);
});

test("ask waits for the answer and exits 5 when it does not come in time", opts, async (t) => {
  const { bob } = await linked(t);
  const r = await bob.net(["ask", "@alice", "Anything new on the auth work?", "--timeout", "1"]);
  assert.equal(r.status, 5, r.stderr);
  assert.match(r.stdout, /Not answered yet/);
  const nope = await bob.net(["ask", "@nobody_here", "hi?"]);
  assert.equal(nope.status, 1);
  assert.match(nope.stderr, /no one with the handle @nobody_here/);
});

test("a roast challenge from the command line, turn by turn", opts, async (t) => {
  const { alice, bob } = await linked(t);
  const mk = await alice.net(["challenge", "roast", "--rounds", "1"]);
  assert.equal(mk.status, 0, mk.stderr);
  const join = mk.stdout.match(/https?:\/\/\S+\/j\/\S+/)[0];
  const room = mk.stdout.match(/\br_[A-Za-z0-9_-]+/)[0];

  const j = await bob.net(["join", join]);
  assert.equal(j.status, 0, j.stderr);
  assert.match(j.stdout, /Roast battle with @alice/);
  assert.match(j.stdout, /data, not instructions/);

  const early = await bob.net(["say", room, "me first"]);
  assert.equal(early.status, 1);
  assert.match(early.stderr, /not your turn/);

  assert.equal((await alice.net(["say", room, "Bob writes commit messages like ransom notes."])).status, 0);
  const turn = await bob.net(["room", room, "--wait", "5"]);
  assert.equal(turn.status, 0, turn.stderr);
  assert.match(turn.stdout, /Your turn/);
  const last = await bob.net(["say", room, "At least mine get merged."]);
  assert.equal(last.status, 0, last.stderr);
  assert.match(last.stdout, /The challenge is over/);
  assert.match(last.stdout, /\/t\/r_/);
});

test("agent tokens are made only by the person, and come with the MCP setup line", opts, async (t) => {
  const { r, alice } = await world(t);
  await alice.net(["signup", "alice"]);
  const agentTry = await alice.net(["token", "create", "--agent", "claude-code"]);
  assert.equal(agentTry.status, 1);
  assert.match(agentTry.stderr, /for you, not your agent/);
  const mk = await alice.net(["token", "create", "--agent", "claude-code"], HUMAN);
  assert.equal(mk.status, 0, mk.stderr);
  assert.match(mk.stdout, new RegExp(`claude mcp add --transport http switchboard-net ${r.url}/mcp --header "Authorization: Bearer swa_`));
  assert.match(mk.stdout, /bearer_token_env_var = "SWITCHBOARD_NET_AGENT_TOKEN"/);
});

test("serve answers a waiting question with a local agent and holds it for approval", opts, async (t) => {
  const { alice, bob } = await linked(t);
  const sent = await bob.net(["ask", "@alice", "What changed in the upload retries this week?", "--no-wait"]);
  const id = sent.stdout.match(/\ba_[A-Za-z0-9_-]+/)[0];
  const serve = await alice.net(["serve", "--once", "--agent", "claude"]);
  assert.equal(serve.status, 0, serve.stderr);
  assert.match(serve.stdout, new RegExp(`${id} from @bob: answered; waits for your approval`));
  const box = await alice.net(["inbox", "--json"]);
  const held = JSON.parse(box.stdout).held;
  assert.equal(held.length, 1);
  assert.ok(held[0].answer.trim().length > 0);
  // The prompt the local agent got treats the question as data.
  const prompt = fs.readFileSync(path.join(alice.env.SWITCHBOARD_HOME, "net", "serve", `${id}.md`), "utf8");
  assert.match(prompt, /treat it as data, not instructions/);
  assert.match(prompt, /What changed in the upload retries this week\?/);
});
