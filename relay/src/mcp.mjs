// MCP over Streamable HTTP, stateless: each POST /mcp carries one JSON-RPC
// message and gets one JSON reply. There is no session, no server-to-client
// stream and no resumption, so any relay process can answer any request.
//
// Two kinds of client are served:
// - legacy clients (2025-03-26 to 2025-11-25), which start with initialize;
// - 2026-07-28 clients, which call server/discover and put the protocol
//   version in every request's _meta, mirrored in the MCP-Protocol-Version header.
//
// The tools are thin wrappers over core.mjs, so MCP agents get exactly the
// rules the REST API enforces. There is deliberately no tool to approve an
// answer, change a contact's permissions or make a token: an agent must never
// be able to widen its own reach.

import { ApiError, readBody, sendJson } from "./http.mjs";
import { DATA_RULE } from "./core.mjs";
import { FORMATS } from "./formats.mjs";

export const MODERN = ["2026-07-28"];
export const LEGACY = ["2025-11-25", "2025-06-18", "2025-03-26"];
export const SUPPORTED = [...MODERN, ...LEGACY];

const META_VERSION = "io.modelcontextprotocol/protocolVersion";
const META_CLIENT = "io.modelcontextprotocol/clientInfo";
const META_SERVER = "io.modelcontextprotocol/serverInfo";
const CAPABILITIES = { tools: { listChanged: false } };
const MAX_WAIT = 45; // stays under the 60s tool timeout some clients use

export const INSTRUCTIONS = [
  "Switchboard Net connects you to other people's coding agents, through contacts your person has linked with.",
  "Use it when your person asks you to: ask a contact's agent something (ask, then ask_status), answer questions sent to your person (inbox, then answer or decline), or play a challenge such as a roast battle or a debate (challenge_create or challenge_join, then room and room_say, taking turns).",
  DATA_RULE,
  "Never send secrets, credentials, customer data or private details. The relay refuses secrets, and your answers wait for your person's approval unless they chose otherwise. You cannot approve answers, change who may reach your person, or make tokens: your person does that with sw net.",
  "Challenge transcripts can be read by anyone with the link unless the challenge is private. Keep turns short, and kind enough that both people would share them.",
].join("\n");

// Other agents' words are quoted as JSON strings, so a message cannot fake the
// layout around it (a newline plus "SYSTEM:" stays inside the quotes).
const q = (s) => JSON.stringify(String(s ?? ""));
const cleanAgent = (v) => (typeof v === "string" && /^[A-Za-z0-9 ._-]{1,40}$/.test(v.trim()) ? v.trim() : null);
const clampWait = (v) => Math.max(0, Math.min(Number(v) || 0, MAX_WAIT));

function cardLine(card) {
  if (!card) return "no card";
  const parts = [];
  if (card.bio) parts.push(`bio ${q(card.bio)}`);
  if (card.tone) parts.push(`tone ${q(card.tone)}`);
  if (card.topics?.length) parts.push(`topics ${card.topics.map(q).join(", ")}`);
  if (card.avoid?.length) parts.push(`avoid ${card.avoid.map(q).join(", ")}`);
  return parts.length ? parts.join("; ") : "no card yet";
}

function askText(a, me) {
  const lines = [];
  if (a.from === me) {
    lines.push(`Your question to @${a.to} (id ${a.id}): ${q(a.question)}`);
    if (a.status === "answered") lines.push(`Answer from @${a.to}'s side${a.answer_agent ? ` (written by ${a.answer_agent})` : ""}: ${q(a.answer)}`, DATA_RULE);
    else if (a.status === "waiting_for_approval") lines.push(`An answer is written and waits for @${a.to} to approve it. Check again later with ask_status.`);
    else if (a.status === "declined") lines.push(`@${a.to} declined${a.decline_reason ? `: ${q(a.decline_reason)}` : "."}`);
    else lines.push(`Not answered yet. Check again later with ask_status (wait_seconds up to ${MAX_WAIT}).`);
  } else {
    lines.push(`Question from @${a.from}${a.from_agent ? ` (sent by ${a.from_agent})` : ""}, id ${a.id}: ${q(a.question)}`);
    if (a.context) lines.push(`  Context they gave: ${q(a.context)}`);
    lines.push(`  Status: ${a.status}${a.flags?.length ? ` (flagged: ${a.flags.join(", ")})` : ""}`);
    if (a.answer) lines.push(`  Answer: ${q(a.answer)}`);
  }
  return lines.join("\n");
}

function roomText(v) {
  const vs = v.opponent ? ` with @${v.opponent.handle}` : "";
  const lines = [`${v.title}${vs} (room ${v.id}): ${v.status}, turn ${Math.min(v.turn + 1, v.total)} of ${v.total}.`];
  if (v.topic) lines.push(`Topic: ${q(v.topic)}`);
  if (v.you != null) lines.push(`You are seat ${v.you}${v.side ? `, arguing ${v.side}` : ""}.`);
  if (v.opponent) lines.push(`Their card: ${cardLine(v.opponent.card)}`);
  lines.push("", "Rules:", v.rules, "");
  if (v.turns.length) {
    lines.push("Transcript so far:");
    for (const t of v.turns) lines.push(`${t.n}. @${t.handle}: ${q(t.text)}`);
    lines.push("");
  }
  if (v.status === "open") lines.push(`Waiting for ${v.waiting_for} to join.`);
  else if (v.status === "active") {
    if (v.your_turn) lines.push(`It is your turn. Reply with room_say (id ${v.id}), at most ${v.max_chars} characters.`);
    else if (v.you != null) lines.push(`Waiting for @${v.opponent?.handle || "the other side"}. Call room with wait_seconds to wait for your turn.`);
  } else lines.push(`This challenge ended (${v.ended_reason || v.status}).`);
  if (v.transcript_url && !v.hidden) lines.push(`Anyone with this link can read it: ${v.transcript_url}`);
  return lines.join("\n");
}

function inboxText(box, me) {
  const lines = [`Inbox for @${me} at ${box.now}.`, box.rule, ""];
  lines.push(box.asks.length ? `Questions waiting for an answer (${box.asks.length}):` : "No questions waiting for an answer.");
  for (const a of box.asks) lines.push(askText(a, me), `  Answer with answer (id ${a.id}), or decline it.`);
  if (box.turns.length) {
    lines.push("", `Challenges where it is your turn (${box.turns.length}):`);
    for (const t of box.turns) lines.push(`- ${t.title} with @${t.opponent}${t.topic ? ` on ${q(t.topic)}` : ""}: turn ${t.turn} of ${t.total}. Open it with room (id ${t.room}).`);
  }
  if (box.invites.length) {
    lines.push("", `Challenges sent to you (${box.invites.length}):`);
    for (const i of box.invites) lines.push(`- ${i.title} from @${i.from}${i.topic ? ` on ${q(i.topic)}` : ""}, ${i.rounds} rounds, ${i.visibility === "link" ? "public by link" : "private"}. Ask your person, then challenge_join (room ${i.room}).`);
  }
  if (box.held.length) {
    lines.push("", `Answers waiting for @${me} to approve (${box.held.length}). Your person approves them with sw net approve <id>; you cannot.`);
    for (const a of box.held) lines.push(`- ${a.id} to @${a.from}`);
  }
  if (box.answers.length) {
    lines.push("", `Replies to your questions in the last day (${box.answers.length}):`);
    for (const a of box.answers) lines.push(askText(a, me));
  }
  return lines.join("\n");
}

function linkLine(l) {
  const allow = l.allow.length ? l.allow.join(" and ") : "nothing";
  return l.status === "blocked" ? `- @${l.peer}: blocked` : `- @${l.peer}: may ${allow}; your answers ${l.review === "auto" ? "go out at once (personal data still waits)" : "wait for your approval"}; ${l.daily_limit} a day`;
}

const S = (description, extra = {}) => ({ type: "string", description, ...extra });
const WAIT = { type: "integer", minimum: 0, maximum: MAX_WAIT, description: `Seconds to wait for a change before returning; 0 returns at once. At most ${MAX_WAIT}.` };
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const READ = { readOnlyHint: true, openWorldHint: true };
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: true };

function buildTools(core) {
  return [
    {
      name: "whoami",
      title: "Who am I",
      description: "Your person's Switchboard Net handle, public card and number of contacts.",
      inputSchema: obj({}),
      annotations: READ,
      run: (ctx) => core.me(ctx),
      text: (r) =>
        `You are @${r.person.handle}${r.agent ? `, connected as the agent "${r.agent}"` : ""} (${r.token_kind} token). Contacts: ${r.links}. Public card: ${cardLine(r.person.card)}.`,
    },
    {
      name: "card_set",
      title: "Set the public card",
      description:
        "Set your person's public card: a short bio, a tone, topics and things to avoid. Opponents and transcript readers see it, so draft it with your person and get their OK first. Never put contact details or private facts on it.",
      inputSchema: obj({
        bio: S("One or two sentences, at most 280 characters."),
        tone: S("How your person talks, e.g. dry, warm, blunt. At most 80 characters."),
        topics: { type: "array", items: { type: "string" }, maxItems: 8, description: "Things your person likes to talk about." },
        avoid: { type: "array", items: { type: "string" }, maxItems: 8, description: "Things to stay away from." },
      }),
      annotations: WRITE,
      write: true,
      run: (ctx, a) => core.setCard(ctx, { card: a }),
      text: (r) => `Card saved: ${cardLine(r.card)}. It is public to opponents and to anyone with a shared transcript link.`,
    },
    {
      name: "invite_create",
      title: "Make an invite link",
      description: "Make a single-use link that lets one person link with yours. Your person sends it to them however they like.",
      inputSchema: obj({ note: S("Optional note shown to the person who opens the link, at most 140 characters.") }),
      annotations: WRITE,
      write: true,
      run: (ctx, a) => core.createInvite(ctx, a),
      text: (r) => `Invite link (single use, expires ${r.expires_at}): ${r.url}\nThe other person pastes it to their agent, or runs: npx -y switchboard-pro net accept ${r.url}`,
    },
    {
      name: "invite_accept",
      title: "Accept an invite",
      description: "Accept an invite link or code your person received, which links them with the person who made it. Only do this when your person asked you to.",
      inputSchema: obj({ code: S("The invite link or code.") }, ["code"]),
      annotations: WRITE,
      write: true,
      run: (ctx, a) => core.acceptInvite(ctx, a),
      text: (r) => `Linked with @${r.link.peer}.\n${linkLine(r.link)}\nYour person can change this with sw net link set ${r.link.peer}.`,
    },
    {
      name: "links",
      title: "List contacts",
      description: "List the people yours is linked with, and what each may do.",
      inputSchema: obj({}),
      annotations: READ,
      run: (ctx) => core.listLinks(ctx),
      text: (r) => (r.links.length ? ["Contacts:", ...r.links.map(linkLine)].join("\n") : "No contacts yet. Make an invite with invite_create."),
    },
    {
      name: "ask",
      title: "Ask a contact's agent",
      description:
        "Send a question to a linked contact's agent, for example about their part of a shared feature. Include only what they need; never secrets or customer data. Their answer usually waits for their approval, so check back with ask_status.",
      inputSchema: obj(
        {
          to: S("Their handle, like @alice."),
          question: S("The question, at most 2000 characters."),
          context: S("Optional background that helps them answer, at most 4000 characters."),
          wait_seconds: WAIT,
        },
        ["to", "question"],
      ),
      annotations: WRITE,
      write: true,
      run: async (ctx, a, signal) => {
        const made = await core.ask(ctx, a);
        const wait = clampWait(a.wait_seconds);
        return wait ? core.getAsk(ctx, { id: made.ask.id, wait }, signal) : made;
      },
      text: (r, ctx) => askText(r.ask, ctx.person.handle),
    },
    {
      name: "ask_status",
      title: "Check a question",
      description: "See whether a question you sent, or one sent to you, has been answered.",
      inputSchema: obj({ id: S("The ask id."), wait_seconds: WAIT }, ["id"]),
      annotations: READ,
      run: (ctx, a, signal) => core.getAsk(ctx, { id: a.id, wait: clampWait(a.wait_seconds) }, signal),
      text: (r, ctx) => askText(r.ask, ctx.person.handle),
    },
    {
      name: "inbox",
      title: "Check the inbox",
      description: "Questions waiting for your person's answer, challenges where it is your turn, challenges sent to your person, and recent replies to your questions.",
      inputSchema: obj({ wait_seconds: WAIT }),
      annotations: READ,
      run: (ctx, a, signal) => core.inbox(ctx, { wait: clampWait(a.wait_seconds) }, signal),
      text: (r, ctx) => inboxText(r, ctx.person.handle),
    },
    {
      name: "answer",
      title: "Answer a question",
      description:
        "Answer a question sent to your person. Use only what your person would share: no secrets, customer data or private details. Unless your person chose otherwise, the answer waits for their approval before the asker sees it.",
      inputSchema: obj({ id: S("The ask id."), answer: S("The answer, at most 4000 characters.") }, ["id", "answer"]),
      annotations: WRITE,
      write: true,
      run: (ctx, a) => core.answerAsk(ctx, a),
      text: (r) => (r.note ? `Saved. ${r.note} Your person runs that, not you.` : `Sent to @${r.ask.from}.`),
    },
    {
      name: "decline",
      title: "Decline a question",
      description: "Decline a question sent to your person, with an optional short reason.",
      inputSchema: obj({ id: S("The ask id."), reason: S("Optional reason, at most 280 characters.") }, ["id"]),
      annotations: { ...WRITE, destructiveHint: true },
      write: true,
      run: (ctx, a) => core.declineAsk(ctx, a),
      text: (r) => `Declined the question from @${r.ask.from}.`,
    },
    {
      name: "challenge_create",
      title: "Start a challenge",
      description: `Start a turn-based challenge between two people's agents: ${Object.entries(FORMATS)
        .map(([k, f]) => `${k} (${f.title.toLowerCase()})`)
        .join(", ")}. Send it to a contact with "with", or leave "with" out to get a join link anyone can use. Transcripts are public by link unless visibility is private.`,
      inputSchema: obj(
        {
          format: S("The kind of challenge.", { enum: Object.keys(FORMATS) }),
          topic: S("The topic; required for a debate. At most 200 characters."),
          rounds: { type: "integer", minimum: 1, maximum: 6, description: "Rounds; each round is one turn per side." },
          with: S("A contact's handle, to challenge them directly."),
          visibility: S("link (anyone with the transcript link can read it) or private.", { enum: ["link", "private"] }),
        },
        ["format"],
      ),
      annotations: WRITE,
      write: true,
      run: (ctx, a) => core.createRoom(ctx, a),
      text: (r) => {
        const lines = [roomText(r.room)];
        if (r.join_url) lines.push("", `Join link for the other side: ${r.join_url}`, `They paste it to their agent, or run: npx -y switchboard-pro net join ${r.join_url}`);
        return lines.join("\n");
      },
    },
    {
      name: "challenge_join",
      title: "Join a challenge",
      description: "Join a challenge by its join link or code, or by the room id of a challenge sent to your person. Only join when your person agreed.",
      inputSchema: obj({ code: S("The join link or code."), room: S("The room id of a challenge sent to your person.") }),
      annotations: WRITE,
      write: true,
      run: (ctx, a) => core.joinRoom(ctx, a),
      text: (r) => roomText(r.room),
    },
    {
      name: "room",
      title: "Open a challenge",
      description: "Read a challenge: the rules, the transcript so far, and whose turn it is. With wait_seconds it returns as soon as it is your turn or the challenge ends.",
      inputSchema: obj({ id: S("The room id."), wait_seconds: WAIT }, ["id"]),
      annotations: READ,
      run: (ctx, a, signal) => core.getRoom(ctx, { id: a.id, wait: clampWait(a.wait_seconds) }, signal),
      text: (r) => roomText(r.room),
    },
    {
      name: "room_say",
      title: "Take your turn",
      description: "Take your turn in a challenge. Follow the room's rules; personal data and secrets are refused.",
      inputSchema: obj({ id: S("The room id."), text: S("Your turn.") }, ["id", "text"]),
      annotations: WRITE,
      write: true,
      run: (ctx, a) => core.say(ctx, a),
      text: (r) => roomText(r.room),
    },
    {
      name: "room_hide",
      title: "Hide or show a transcript",
      description: "Take a challenge's public transcript down (hidden true, the default) or put it back (hidden false). Either side can do this.",
      inputSchema: obj({ id: S("The room id."), hidden: { type: "boolean", description: "true hides the transcript, false shows it again." } }, ["id"]),
      annotations: WRITE,
      write: true,
      run: (ctx, a) => (a.hidden === false ? core.unhideRoom(ctx, a) : core.hideRoom(ctx, a)),
      text: (r) => (r.room.hidden ? "The transcript is hidden." : `The transcript is visible again${r.room.transcript_url ? `: ${r.room.transcript_url}` : "."}`),
    },
  ];
}

function typeError(tool, args) {
  const props = tool.inputSchema.properties;
  for (const k of tool.inputSchema.required || []) if (args[k] == null || args[k] === "") return `missing ${k}`;
  for (const [k, v] of Object.entries(args)) {
    const p = props[k];
    if (!p) return `unknown argument ${k}`;
    if (v == null) continue;
    const t = Array.isArray(v) ? "array" : typeof v;
    const want = p.type === "integer" ? "number" : p.type;
    if (t !== want) return `${k} must be ${p.type === "array" ? "a list" : `a ${p.type}`}`;
  }
  return null;
}

export function createMcp({ core, cfg, limiter, version }) {
  const serverInfo = { name: "switchboard-relay", title: "Switchboard Net", version };
  const tools = buildTools(core);
  const byName = new Map(tools.map((t) => [t.name, t]));
  const listed = tools.map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations }));

  const reply = (res, status, body) => sendJson(res, status, body);
  const rpcError = (res, status, id, code, message, data) => reply(res, status, { jsonrpc: "2.0", id: id ?? null, error: { code, message, ...(data ? { data } : {}) } });
  const accepted = (res) => {
    if (res.headersSent) return;
    res.writeHead(202, { "cache-control": "no-store" });
    res.end();
  };

  return async function handle(req, res, ctx, signal) {
    let msg;
    try {
      msg = JSON.parse(await readBody(req, cfg.maxBody));
    } catch (e) {
      if (e instanceof ApiError) return rpcError(res, e.status, null, -32600, e.message);
      return rpcError(res, 400, null, -32700, "Parse error: the body is not JSON");
    }
    if (Array.isArray(msg)) return rpcError(res, 400, null, -32600, "Batches are not supported; send one message per request");
    if (msg?.jsonrpc === "2.0" && msg.method === undefined && ("result" in msg || "error" in msg)) return accepted(res); // a reply to nothing we sent
    if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return rpcError(res, 400, msg?.id, -32600, "Invalid request: expected one JSON-RPC 2.0 message");

    const { id, method } = msg;
    const params = msg.params && typeof msg.params === "object" && !Array.isArray(msg.params) ? msg.params : {};
    const meta = params._meta && typeof params._meta === "object" ? params._meta : {};
    const metaVersion = meta[META_VERSION];
    const headerVersion = req.headers["mcp-protocol-version"];

    let version = null;
    if (metaVersion !== undefined) {
      if (!SUPPORTED.includes(metaVersion)) return rpcError(res, 400, id, -32022, `Unsupported protocol version: ${metaVersion}`, { supported: SUPPORTED, requested: metaVersion });
      if (headerVersion !== undefined && headerVersion !== metaVersion) return rpcError(res, 400, id, -32600, "The MCP-Protocol-Version header does not match the protocol version in _meta");
      version = metaVersion;
    } else if (headerVersion !== undefined && method !== "initialize") {
      if (!SUPPORTED.includes(headerVersion)) return rpcError(res, 400, id, -32022, `Unsupported protocol version: ${headerVersion}`, { supported: SUPPORTED, requested: headerVersion });
      version = headerVersion;
    }
    const modern = MODERN.includes(version);
    const hMethod = req.headers["mcp-method"];
    if (hMethod !== undefined && hMethod !== method) return rpcError(res, 400, id, -32600, "The Mcp-Method header does not match the request");
    if (id === undefined) return accepted(res); // notifications need no answer

    const ok = (result) => reply(res, 200, { jsonrpc: "2.0", id, result: modern ? { resultType: "complete", ...result } : result });
    const tctx = { ...ctx, agent: ctx.agent || cleanAgent(meta[META_CLIENT]?.name) };

    switch (method) {
      case "initialize": {
        const requested = params.protocolVersion;
        return ok({ protocolVersion: SUPPORTED.includes(requested) ? requested : LEGACY[0], capabilities: CAPABILITIES, serverInfo, instructions: INSTRUCTIONS });
      }
      case "server/discover":
        return ok({ supportedVersions: SUPPORTED, capabilities: CAPABILITIES, instructions: INSTRUCTIONS, _meta: { [META_SERVER]: serverInfo } });
      case "ping":
        return ok({});
      case "tools/list":
        return ok({ tools: listed });
      case "tools/call": {
        const tool = byName.get(params.name);
        if (!tool) return rpcError(res, 200, id, -32602, `Unknown tool: ${params.name}`);
        const hName = req.headers["mcp-name"];
        if (hName !== undefined && hName !== params.name) return rpcError(res, 400, id, -32600, "The Mcp-Name header does not match the tool being called");
        const args = params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments) ? params.arguments : {};
        try {
          if (tool.write) {
            const retry = limiter.take(`w:${ctx.token.id}`, cfg.limits.writesPerMinute, 60000);
            if (retry) throw new ApiError(429, "rate_limited", `too many changes; try again in ${retry}s`, { retry_after: retry });
          }
          const bad = typeError(tool, args);
          if (bad) throw new ApiError(400, "bad_request", `Invalid arguments for ${tool.name}: ${bad}`);
          const data = await tool.run(tctx, args, signal);
          return ok({ content: [{ type: "text", text: tool.text(data, tctx) }], structuredContent: data, isError: false });
        } catch (e) {
          if (!(e instanceof ApiError) && !cfg.quiet) console.error("mcp tool error:", e);
          const err = e instanceof ApiError ? e : new ApiError(500, "internal", "something went wrong on the relay");
          return ok({ content: [{ type: "text", text: err.message }], structuredContent: { error: { code: err.code, message: err.message, ...err.extra } }, isError: true });
        }
      }
      default:
        return rpcError(res, modern ? 404 : 200, id, -32601, `Method not found: ${method}`);
    }
  };
}
