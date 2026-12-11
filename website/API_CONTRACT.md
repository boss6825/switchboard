# Switchboard website: what it uses from the API

The website talks to the relay in `relay/` (production: `https://api.switchboard.scafffold.com`). This file lists
the parts of the relay's API the site depends on. The relay's code is the source of truth (`relay/src/app.mjs`
for routes, `relay/src/accounts.mjs` for sign-in and the account); the site's side is `lib/api/contract.ts`,
which validates every response with zod and treats a response that does not match as an error.

`NEXT_PUBLIC_API_MODE=mock` swaps the network for `lib/api/mock.ts`, an in-browser copy of the same endpoints, so
the site runs and its tests pass with no relay.

## The deployment shape this depends on

| | Production |
|---|---|
| Website (Vercel project `switchboard-site`, root `website/`) | `https://switchboard.scafffold.com` |
| API (relay) | `https://api.switchboard.scafffold.com` |

The relay's session cookie `sb_session` is `HttpOnly; Secure; SameSite=Lax`, with no `Domain`, so only the API
host ever receives it. The website's server never sees a session: every check of who is signed in runs in the
browser, with `fetch(..., { credentials: "include" })`. The two hosts are same-site (`scafffold.com`), so this
works without third-party cookies.

The relay answers CORS only for its `SITE_URL` and `RELAY_ALLOWED_ORIGINS`, and refuses cookie-authenticated
writes from any other `Origin`. A Vercel preview URL is not on that list, so sign-in can't be tested on a preview;
test it locally (see the README) or on production.

## Cookies

| Cookie | Set by | What it is |
|---|---|---|
| `sb_session` | relay, on the API host | The session. HttpOnly, 30 days, sliding. |
| `sb_signed_in` | this site, readable by script | A hint only: `1` after a sign-in, removed on sign-out. Pages ask the relay who is signed in only when it is set, so anonymous visitors cost the API nothing. It grants nothing. |
| `sb_gnonce` | this site, just before Google sign-in | A random nonce, `Path=/auth/google; Domain=switchboard.scafffold.com; SameSite=None; Secure`, 15 minutes. Google puts the same nonce in the ID token and the relay signs in only when they match. |

The browser stores no token. `localStorage` holds only where to go after a sign-in (`sb_after_sign_in`, a path on
this site, kept 20 minutes).

## Sign-in

**Google, by redirect.** `GET /v1/auth/config` gives `google_client_id`. The site renders Google's button with
`ux_mode: "redirect"` and `login_uri: <relay>/auth/google`. Google posts the ID token to the relay (not to
`/v1`), which sets the session and sends the browser to `<SITE_URL>/`, `/?new=1` for a new account, or
`/?signin_error=<code>` (`email_unverified`, `rate_limited`, `origin`, `nonce`, or another code). The landing page
(`components/auth/SignInReturn.tsx`) picks that up and moves on to the dashboard or back to `/sign-in?error=`.

**Email link.** `POST /v1/auth/email/start {email}` sends a link to `<SITE_URL>/auth/verify#token=…`. The token is
in the fragment, so it never reaches Vercel or any log. `/auth/verify` removes it from the address bar, then
`POST /v1/auth/email/verify {token}` returns `{account, created}` and sets the session.

**Sign out.** `POST /v1/auth/logout` returns `{signed_out: true}` and clears the session.

## Endpoints

All under the relay origin, JSON in and out, with the session cookie.

| Method and path | Used for | Returns |
|---|---|---|
| `GET /v1/auth/config` | the Google client ID | `{google_client_id, email, site_url, relay_url}` |
| `POST /v1/auth/email/start` | send a sign-in link | `{sent: true, expires_in}` |
| `POST /v1/auth/email/verify` | use the link | `{account, created}` |
| `POST /v1/auth/logout` | sign out | `{signed_out}` |
| `GET /v1/account` | who is signed in; `401` means nobody | `{account, links, session}` |
| `PATCH /v1/account` | change the handle or the launch email | `{account}` |
| `GET /v1/account/export` | download everything (a JSON file) | the file, with `Content-Disposition` |
| `DELETE /v1/account` | delete the account | `{deleted: true}` |
| `GET /v1/tokens` | the agent tokens | `{tokens}` |
| `POST /v1/tokens` | connect an agent; the token is shown once | `{id, token, kind, agent}` |
| `DELETE /v1/tokens/:id` | revoke a token | |
| `GET /v1/history?with=` | who this account talked to, and the questions and challenges with one handle | `{with, contacts, asks, challenges, retention}` |

`account` is `{handle, name, email, updates, since, sign_in}`. The exact shapes are the zod schemas in
`lib/api/contract.ts`.

## Errors

Any non-2xx response has this body:

```json
{ "error": { "code": "handle_taken", "message": "that handle is taken; pick another" } }
```

The site shows `message` (capitalised, with a full stop) and keeps `code` for its own checks. `401` on
`GET /v1/account` means signed out, not an error. GET requests are retried up to twice on network errors, timeouts and
busy-server answers; writes are never retried. Every request times out after 8 seconds.
