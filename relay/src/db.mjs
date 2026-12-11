// Postgres, through node-postgres (`pg`) in production and PGlite (Postgres
// compiled to WebAssembly, in memory) in tests and local runs, so the tests
// need no database server. Both speak the same SQL.
//
// RELAY_DB / DATABASE_URL picks the driver:
//   postgres://user:pass@host:5432/db?sslmode=...   a real server (pool of connections)
//   :memory: or pglite:memory                       an in-memory database, gone on exit
//   pglite:/path/to/dir                             a PGlite database kept in a folder
//
// Queries are written with `?` placeholders and numbered for Postgres here.
// Transactions follow the async call chain (AsyncLocalStorage), so code inside
// db.tx(async () => ...) can call any helper and every query lands in the same
// transaction.
//
// Every query that touches a person's data names that person in its WHERE
// clause; the relay never trusts an id from a request to belong to the caller.

import fs from "node:fs";
import { AsyncLocalStorage } from "node:async_hooks";

const MIGRATIONS = [
  // 1: the relay's model (people, tokens, links, asks, rooms, audit log)
  `
  CREATE TABLE people (
    id TEXT PRIMARY KEY,
    handle TEXT NOT NULL UNIQUE,
    name TEXT,
    card TEXT NOT NULL DEFAULT '{}',
    verified TEXT,
    created_at BIGINT NOT NULL
  );
  CREATE TABLE tokens (
    id TEXT PRIMARY KEY,
    person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    hash TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL CHECK (kind IN ('person', 'agent')),
    agent TEXT,
    created_at BIGINT NOT NULL,
    last_used_at BIGINT,
    revoked_at BIGINT
  );
  CREATE INDEX tokens_person ON tokens(person_id);
  CREATE TABLE invites (
    hash TEXT PRIMARY KEY,
    person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    note TEXT,
    created_at BIGINT NOT NULL,
    expires_at BIGINT NOT NULL,
    used_at BIGINT,
    used_by TEXT
  );
  CREATE INDEX invites_person ON invites(person_id);
  CREATE TABLE links (
    owner_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    peer_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    allow TEXT NOT NULL,
    review TEXT NOT NULL,
    daily_limit INTEGER NOT NULL,
    status TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    PRIMARY KEY (owner_id, peer_id)
  );
  CREATE INDEX links_peer ON links(peer_id);
  CREATE TABLE asks (
    id TEXT PRIMARY KEY,
    from_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    to_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    from_agent TEXT,
    question TEXT NOT NULL,
    context TEXT,
    status TEXT NOT NULL,
    claimed_at BIGINT,
    answer TEXT,
    answer_agent TEXT,
    flags TEXT,
    decline_reason TEXT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL,
    expires_at BIGINT NOT NULL
  );
  CREATE INDEX asks_to ON asks(to_id, status);
  CREATE INDEX asks_from ON asks(from_id, created_at);
  CREATE TABLE rooms (
    id TEXT PRIMARY KEY,
    format TEXT NOT NULL,
    topic TEXT,
    rounds INTEGER NOT NULL,
    visibility TEXT NOT NULL,
    status TEXT NOT NULL,
    ended_reason TEXT,
    creator_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    join_hash TEXT UNIQUE,
    invited_id TEXT REFERENCES people(id) ON DELETE CASCADE,
    hidden INTEGER NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL,
    expires_at BIGINT NOT NULL
  );
  CREATE INDEX rooms_invited ON rooms(invited_id, status);
  CREATE INDEX rooms_creator ON rooms(creator_id);
  CREATE TABLE seats (
    room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    seat INTEGER NOT NULL,
    person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    agent TEXT,
    joined_at BIGINT NOT NULL,
    PRIMARY KEY (room_id, seat)
  );
  CREATE INDEX seats_person ON seats(person_id);
  CREATE TABLE turns (
    room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    n INTEGER NOT NULL,
    seat INTEGER NOT NULL,
    text TEXT NOT NULL,
    agent TEXT,
    created_at BIGINT NOT NULL,
    PRIMARY KEY (room_id, n)
  );
  CREATE TABLE votes (
    room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    voter TEXT NOT NULL,
    seat INTEGER NOT NULL,
    created_at BIGINT NOT NULL,
    PRIMARY KEY (room_id, voter)
  );
  CREATE TABLE events (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    at BIGINT NOT NULL,
    person_id TEXT,
    token_id TEXT,
    action TEXT NOT NULL,
    target TEXT,
    detail TEXT
  );
  CREATE INDEX events_person ON events(person_id, at);
  `,
  // 2: website accounts. A person signs in with Google or an emailed link; both
  // land on the same person when the email matches. Sessions are browser
  // cookies; the relay keeps only their SHA-256, like tokens.
  `
  ALTER TABLE people ADD COLUMN email TEXT;
  ALTER TABLE people ADD COLUMN updates_opt_in BOOLEAN NOT NULL DEFAULT false;
  CREATE UNIQUE INDEX people_email ON people(email);
  CREATE TABLE identities (
    provider TEXT NOT NULL CHECK (provider IN ('google', 'email')),
    subject TEXT NOT NULL,
    person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    email TEXT,
    created_at BIGINT NOT NULL,
    last_login_at BIGINT,
    PRIMARY KEY (provider, subject)
  );
  CREATE INDEX identities_person ON identities(person_id);
  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    hash TEXT NOT NULL UNIQUE,
    provider TEXT,
    user_agent TEXT,
    created_at BIGINT NOT NULL,
    last_seen_at BIGINT,
    expires_at BIGINT NOT NULL
  );
  CREATE INDEX sessions_person ON sessions(person_id);
  CREATE TABLE login_links (
    hash TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    expires_at BIGINT NOT NULL,
    used_at BIGINT
  );
  CREATE INDEX login_links_email ON login_links(email, created_at);
  `,
];

// `?` -> `$1, $2, ...`, skipping quoted text.
export function numbered(sql) {
  let n = 0;
  let out = "";
  let quote = null;
  for (const ch of sql) {
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"') quote = ch;
    else if (ch === "?") {
      out += `$${++n}`;
      continue;
    }
    out += ch;
  }
  return out;
}

const isMemory = (url) => !url || url === ":memory:" || url === "pglite:memory" || url === "memory:";

async function pgliteDriver(url) {
  const { PGlite } = await import("@electric-sql/pglite");
  const dir = isMemory(url) ? undefined : url.replace(/^pglite:/, "");
  if (dir) fs.mkdirSync(dir, { recursive: true });
  const db = new PGlite(dir, { parsers: { 20: (v) => Number(v) } });
  await db.waitReady;
  return {
    kind: "pglite",
    query: async (client, sql, params) => {
      const r = await (client || db).query(sql, params);
      return { rows: r.rows, count: r.affectedRows ?? 0 };
    },
    exec: (client, sql) => (client || db).exec(sql),
    // PGlite runs one transaction at a time; queries outside it wait their turn.
    transaction: (fn) => db.transaction((tx) => fn(tx)),
    close: () => db.close(),
  };
}

async function pgDriver(url, { poolSize = 10 } = {}) {
  const { default: pg } = await import("pg");
  pg.types.setTypeParser(20, (v) => Number(v)); // BIGINT: millisecond times and counts fit in a double
  const ssl = sslFor(url);
  const pool = new pg.Pool({ connectionString: stripSslParams(url), ssl, max: poolSize, idleTimeoutMillis: 30000, connectionTimeoutMillis: 10000 });
  pool.on("error", (e) => console.error("postgres pool error:", e.message));
  return {
    kind: "pg",
    query: async (client, sql, params) => {
      const r = await (client || pool).query(sql, params);
      return { rows: r.rows, count: r.rowCount ?? 0 };
    },
    exec: (client, sql) => (client || pool).query(sql),
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const out = await fn(client);
        await client.query("COMMIT");
        return out;
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

// sslmode=verify-full with PGSSLROOTCERT (or RELAY_DB_CA) checks the server's
// certificate against that CA bundle; sslmode=require encrypts without checking;
// no sslmode means no TLS (a local server).
function sslFor(url) {
  const mode = new URL(url).searchParams.get("sslmode");
  if (!mode || mode === "disable") return false;
  const caFile = process.env.RELAY_DB_CA || process.env.PGSSLROOTCERT;
  if (mode === "verify-full" || mode === "verify-ca") {
    if (!caFile) throw new Error(`sslmode=${mode} needs RELAY_DB_CA (a CA bundle file)`);
    return { rejectUnauthorized: true, ca: fs.readFileSync(caFile, "utf8") };
  }
  return { rejectUnauthorized: false };
}
function stripSslParams(url) {
  const u = new URL(url);
  for (const k of ["sslmode", "sslrootcert", "sslcert", "sslkey"]) u.searchParams.delete(k);
  return u.toString();
}

export async function openDb(url, opts = {}) {
  const driver = isMemory(url) || String(url).startsWith("pglite:") ? await pgliteDriver(url) : await pgDriver(url, opts);
  const db = wrap(driver);
  await migrate(db, driver);
  return db;
}

async function migrate(db, driver) {
  await driver.exec(null, "CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
  await db.tx(async () => {
    // Two relays starting at once take turns here.
    await db.run("SELECT pg_advisory_xact_lock(87870001)");
    const current = Number((await db.get("SELECT value FROM meta WHERE key = 'schema'"))?.value || 0);
    for (let i = current; i < MIGRATIONS.length; i++) {
      for (const stmt of MIGRATIONS[i].split(/;\s*\n/).map((s) => s.trim()).filter(Boolean)) await db.run(stmt);
      await db.run("INSERT INTO meta (key, value) VALUES ('schema', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", String(i + 1));
    }
  });
}

export const SCHEMA_VERSION = MIGRATIONS.length;

function wrap(driver) {
  const als = new AsyncLocalStorage();
  const q = (sql, params) => driver.query(als.getStore() || null, numbered(sql), params);
  return {
    kind: driver.kind,
    get: async (sql, ...p) => (await q(sql, p)).rows[0],
    all: async (sql, ...p) => (await q(sql, p)).rows,
    run: async (sql, ...p) => ({ changes: (await q(sql, p)).count }),
    // Re-entrant: a tx inside a tx joins the outer one.
    tx(fn) {
      if (als.getStore()) return fn();
      return driver.transaction((client) => als.run(client, fn));
    },
    close: () => driver.close(),
  };
}
