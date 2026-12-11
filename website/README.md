# Switchboard website

https://switchboard.scafffold.com: the landing page, sign-in (Google or an email link), the Wrapped steps, the
account page (agents, history, export, delete), usage stats, privacy and terms. A self-contained Next.js app: it
has its own `package.json` and lockfile and does not affect the CLI in the rest of this repository (`npm pack` at
the root never includes it, and the root `node --test` never runs its tests).

- Next.js (App Router), React, TypeScript (strict), CSS Modules with design tokens in `app/globals.css`
- Every page is a static file on the CDN. The account page loads its data in the browser, straight from the API
  (`relay/`, at `https://api.switchboard.scafffold.com`); `/stats` is rebuilt at most once a minute.
- Backend calls go through a typed, validated API layer (`lib/api`) with a mock, so everything works without a backend

## Run it

Needs Node 20.9 or later and pnpm (`corepack enable` gives you the version in `package.json`).

```sh
cd website
pnpm install
cp .env.example .env.local   # mock mode, no backend needed
pnpm dev                     # http://localhost:3000
```

In mock mode, "Continue with Google (mock)" signs in to a fake account, and the email form shows the link it
would have sent, so the account page is fully clickable. To see its other states, set a cookie in the browser
console and reload: `document.cookie = "sb_mock_scenario=empty"` (or `error`, `slow`; delete it to go back).

To run against a real relay on your machine (an in-memory database; sign-in links are printed to its console):

```sh
cd relay && SITE_URL=http://localhost:3000 RELAY_DEV_MAIL=log PORT=8787 node src/server.mjs
cd website && NEXT_PUBLIC_SITE_URL=http://localhost:3000 NEXT_PUBLIC_API_MODE=live \
  NEXT_PUBLIC_API_BASE_URL=http://localhost:8787 pnpm dev
```

Add `GOOGLE_CLIENT_ID=<the web client ID>` to the relay's line to see the Google button; Google allows
`http://localhost:3000` as an origin.

## Scripts

| Script | What it does |
|---|---|
| `pnpm dev` / `build` / `start` | Develop, build for production, serve the build |
| `pnpm lint` | ESLint, zero warnings allowed |
| `pnpm typecheck` | TypeScript, strict |
| `pnpm format` / `format:check` | Prettier |
| `pnpm test` / `test:coverage` | Unit and component tests (Vitest); coverage must stay at 80% or more |
| `pnpm test:e2e` | Playwright on 9 device projects; builds and starts the site itself |
| `pnpm verify` | All of the above, in order. Run this before a pull request. |

The first end-to-end run needs the browsers: `pnpm exec playwright install chromium webkit`. Screenshots of every
page at every size are written to `test-results/screenshots/`.

Unit test files end in `.test.tsx` (even without JSX) and end-to-end files in `.spec.ts`: the repository root runs
`node --test`, which would otherwise pick up `*.test.ts` files.

## Environment variables

All of them are public (`NEXT_PUBLIC_*`): the frontend holds no secrets. They are validated when the build starts,
and a missing or invalid one stops the build with a message saying which and why. See `.env.example`.

| Variable | Required | Meaning |
|---|---|---|
| `NEXT_PUBLIC_SITE_URL` | always | The site's own URL (canonical links, sitemap, Open Graph) |
| `NEXT_PUBLIC_API_MODE` | always | `mock` or `live`. The build refuses `mock` on Vercel production. |
| `NEXT_PUBLIC_API_BASE_URL` | live | The relay's origin, `https://api.switchboard.scafffold.com` in production |

The Google client ID is not a setting here: the relay serves it from `GET /v1/auth/config`.

## Mock and live

`lib/api/index.ts` picks the implementation:

- `mock` (`lib/api/mock.ts`): no network. A copy of the relay's endpoints that keeps its data in
  `sessionStorage`, so sign-in, tokens, history, export and delete all behave as they will in production.
- `live` (`lib/api/client.ts`): calls the relay with cookies, timeouts, retries on GET only, and zod validation of
  every response.

What the site uses from the relay (endpoints, cookies, CORS, errors) is in [API_CONTRACT.md](API_CONTRACT.md).

## How sign-in works

1. **Google.** The sign-in page shows Google's own button in redirect mode. The whole page goes to Google, which
   posts the ID token to the relay's `POST /auth/google`. The relay sets its HttpOnly session cookie and sends the
   browser back to `/` (or `/?new=1`, or `/?signin_error=<code>`), and the landing page moves on to the account.
   A nonce cookie (`sb_gnonce`) ties the token to this browser.
2. **Email.** The relay emails a link to `/auth/verify#token=…`. That page removes the token from the address bar
   and posts it once to `POST /v1/auth/email/verify`, which sets the same session cookie.
3. The session cookie belongs to the API host only, so this site's server never sees it. `/dashboard` is a static
   page that asks the relay (`GET /v1/account`) in the browser and sends signed-out visitors to
   `/sign-in?next=%2Fdashboard`. The browser stores no token anywhere.

The flow lives behind `lib/auth`, so pages don't call the API for it directly. In Instagram, X, LinkedIn and
similar in-app browsers, where Google blocks sign-in, the page asks the visitor to open it in their real browser,
and the email link still works there.

## Where things are

```
app/                 routes: (marketing)/ landing, stats, privacy, terms; sign-in/, auth/verify/,
                     (app)/dashboard/, version.txt, 404, error, sitemap, robots, OG image
components/hero/     the animated hero: HeroStage (cord, pulse, ASCII), AgentNode, Mascot, HeroCta
components/ui/       Nav, MobileMenu, Footer, Button, CopyCommand
components/auth/     sign-in, the email-link page, and the landing page's return from Google
components/dashboard/ the account page's panels, with loading, empty and error states
components/wrapped/ components/stats/ components/legal/
content/site.ts      every word on the marketing pages
lib/hero/            the hero as data (agents, cord layouts per breakpoint, timing) plus pure geometry
lib/api/  lib/auth/  the API contract, client, mock, and auth adapter
lib/stats/           reads the install counter (https://switchboard-counter.vercel.app) for /stats
lib/config.ts        env validation        lib/security.ts   security headers and CSP
tests/unit/  tests/e2e/
```

To move an agent or reshape the cord, edit `LAYOUTS` in `lib/hero/data.ts` (desktop, tablet and phone each have
their own). To change the loop's speed, edit `TIMING` there.

## Deploy on Vercel

Vercel project `switchboard-site`, **Root Directory** `website`, framework Next.js. Its environment variables (Production
and Preview): `NEXT_PUBLIC_SITE_URL=https://switchboard.scafffold.com`, `NEXT_PUBLIC_API_MODE=live`,
`NEXT_PUBLIC_API_BASE_URL=https://api.switchboard.scafffold.com`.

Vercel's own Git deploys are off (`vercel.json`). A push to `main` that touches `website/` runs
`.github/workflows/website.yml`; when every check and the end-to-end suite pass, its last job calls a Vercel deploy
hook and waits until `https://switchboard.scafffold.com/version.txt` shows the commit. To roll back, promote an
earlier deployment in Vercel (Deployments → … → Promote), then revert the commit. See `docs/deploy-aws.md`.

Security headers (CSP, HSTS and others) are set in `next.config.ts` from `lib/security.ts`. The CSP allows
`'unsafe-inline'` scripts because static pages carry Next.js's inline data scripts and cannot use per-request
nonces; it does not allow `'unsafe-eval'` in production, and external scripts are limited to this origin and
Google Identity Services.

## CI

`.github/workflows/website.yml` runs only when `website/` changes: lint, types, formatting, unit tests with
coverage, build, `pnpm audit`, then the end-to-end suite in Chromium and WebKit, all in mock mode. On `main` it then
deploys (above).

## Assets

`mascot.png` is the source image; the app uses `app/_assets/mascot.png`. The agent logos in `public/agents/` come
from `@lobehub/icons-static-svg` and belong to their owners.
