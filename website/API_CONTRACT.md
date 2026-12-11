# Switchboard website: API contract

What the website (frontend) needs from the backend. The frontend side is built and runs today against a mock of
this contract (`NEXT_PUBLIC_API_MODE=mock`). The backend only has to answer these endpoints as described, and the
site works with it once `NEXT_PUBLIC_API_MODE=live`.

The source of truth for shapes is `lib/api/contract.ts` (zod schemas). The frontend validates every response
against them and treats anything that does not match as an error, so extra fields are fine but missing or
mistyped ones are not.

## The deployment shape this depends on

The site and the API must share a parent domain, for example:

| | Example |
|---|---|
| Website (Vercel) | `https://switchboard.dev` |
| API | `https://api.switchboard.dev` |

Why: the dashboard is protected on the website's own server (a Next.js proxy and a server-side `GET /me`), so the
website's server must receive the session cookie. A cookie set by `api.switchboard.dev` with
`Domain=switchboard.dev` is sent to both. An API on an unrelated domain would not work without changing the auth
design.

## Cookies the backend sets

On a successful `POST /auth/google`, set both. On `POST /auth/logout`, clear both (same attributes, `Max-Age=0`).

| Cookie | Value | Attributes | Why |
|---|---|---|---|
| `sb_session` | opaque session id (not a JWT the browser can read) | `HttpOnly; Secure; SameSite=Lax; Path=/; Domain=<parent domain>; Max-Age=<session length>` | The session. Never readable by JavaScript. |
| `sb_signed_in` | `1` | `Secure; SameSite=Lax; Path=/; Domain=<parent domain>; Max-Age=<same>` (**not** HttpOnly) | A hint only. The static landing page reads it to decide whether to call `GET /me` at all, so anonymous visitors cost the API nothing. It grants nothing: every real check uses `sb_session`. |

The browser never stores a token: no localStorage, no sessionStorage, nothing in URLs.

## CORS

Every request from the browser is made with `credentials: "include"`. The API must answer:

- `Access-Control-Allow-Origin: <the website origin exactly>`, for example `https://switchboard.dev`. Never `*`
  (browsers reject `*` with credentials). For Vercel preview deployments, allow-list each preview origin you use, or
  match `https://<project>-<hash>-<team>.vercel.app` against a strict pattern.
- `Access-Control-Allow-Credentials: true`
- `Access-Control-Allow-Methods: GET, POST, OPTIONS`
- `Access-Control-Allow-Headers: Content-Type, Accept`
- `Vary: Origin`
- Answer `OPTIONS` preflights with `204`.

CSRF: the session cookie is `SameSite=Lax`, and state-changing endpoints are `POST` with `Content-Type:
application/json`, which forces a preflight from other origins. Also check the `Origin` header on every `POST`
against the allow-list and refuse anything else with `403`.

## Errors

Any non-2xx response should have this body (the frontend shows `message` in a few places, and logs `code`):

```json
{ "error": { "code": "unauthenticated", "message": "Sign in to continue." } }
```

The frontend retries `GET` requests (twice, after 300 ms and 600 ms) on network errors, timeouts (8 s), and
`408, 429, 500, 502, 503, 504`. It never retries `POST`.

## Endpoints

All responses are JSON with `Cache-Control: no-store`. Times are ISO 8601 with a time zone (`2026-12-11T09:30:00Z`).

### `POST /auth/google`

Exchanges a Google ID token for a session.

- Auth: none.
- Request: `{ "credential": "<Google ID token (JWT) from Google Identity Services>" }`
- The backend must verify the token with Google's libraries: signature, `aud` equals our Google client ID,
  `iss` is `accounts.google.com` or `https://accounts.google.com`, `exp` not passed, `email_verified` is true.
- `200`: `{ "user": User }`, plus the two cookies above.
- `400 bad_request`: missing credential. `401 invalid_credential`: verification failed.

### `POST /auth/logout`

- Auth: session cookie (if missing, still succeed).
- Request: no body.
- `204`, with both cookies cleared.

### `GET /me`

- Auth: session cookie. Called from the browser, and from the website's server with the visitor's `Cookie`
  header forwarded.
- `200`: `{ "user": User }`
- `401 unauthenticated`: no or expired session. The frontend treats this as "signed out", not as an error.

### `GET /agents`

The visitor's coding agents and their state.

- Auth: session cookie. `401` if missing.
- `200`: `{ "agents": AgentStatus[] }`. An empty list is fine (the dashboard shows "no agents yet").

### `GET /usage`

Usage against each agent's limit.

- Auth: session cookie. `401` if missing.
- `200`: `{ "items": UsageItem[] }`. An empty list is fine.

## Types

```ts
type User = {
  id: string;                  // non-empty
  email: string;               // valid email
  name: string;                // 1-200 characters
  avatarUrl: string | null;    // https only (Google's lh3.googleusercontent.com is allowed by the site's CSP)
};

type AgentId = "claude" | "codex" | "cursor" | "opencode" | "antigravity" | "grok";

type AgentStatus = {
  id: AgentId;
  name: string;                // 1-100 characters, shown as text
  status: "connected" | "limit_reached" | "signed_out" | "not_installed";
  version: string | null;      // up to 50 characters
  lastSeenAt: string | null;   // ISO 8601 with time zone
};

type UsageItem = {
  agentId: AgentId;
  used: number;                // integer >= 0
  limit: number | null;        // integer > 0, or null when the limit is unknown
  unit: "messages" | "requests" | "tokens";
  resetsAt: string | null;     // ISO 8601 with time zone
};
```

All strings are rendered as text, never as HTML.

Open question for the backend: where `/agents` and `/usage` get their data. The CLI runs on the user's computer,
so it would have to report to the API (for example after `sw doctor` and after each job). The frontend does not
depend on how.

## What the backend owner sets on Vercel

Project → Settings → Environment Variables (all are public and end up in the browser; none are secrets):

| Variable | Production | Preview |
|---|---|---|
| `NEXT_PUBLIC_SITE_URL` | `https://switchboard.dev` | the preview URL, or leave the production one |
| `NEXT_PUBLIC_API_MODE` | `live` (the build refuses `mock` in production) | `mock` or `live` |
| `NEXT_PUBLIC_API_BASE_URL` | `https://api.switchboard.dev` | the staging API |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | the OAuth "Web application" client ID | same, with the preview origin added to its Authorized JavaScript origins |

The Google client's "Authorized JavaScript origins" must list every site origin that shows the sign-in button.
