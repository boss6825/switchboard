# Switchboard website

The marketing site, Google sign-in and account dashboard for Switchboard. A self-contained Next.js app: it has its
own `package.json` and lockfile and does not affect the CLI in the rest of this repository (`npm pack` at the root
never includes it, and the root `node --test` never runs its tests).

- Next.js (App Router), React, TypeScript (strict), CSS Modules with design tokens in `app/globals.css`
- Landing and sign-in pages are static files on the CDN; only `/dashboard` runs on the server
- Backend calls go through a typed, validated API layer (`lib/api`) with a mock, so everything works without a backend

## Run it

Needs Node 20.9 or later and pnpm (`corepack enable` gives you the version in `package.json`).

```sh
cd website
pnpm install
cp .env.example .env.local   # mock mode, no backend needed
pnpm dev                     # http://localhost:3000
```

In mock mode, "Sign in" uses a fake account, so the dashboard is fully clickable. To see the dashboard's other
states, set a cookie in the browser console and reload: `document.cookie = "sb_mock_scenario=empty"` (or `error`,
`slow`; delete it to go back).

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
| `NEXT_PUBLIC_API_BASE_URL` | live | The backend's origin |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | live | Google OAuth client ID ("Web application") |

## Mock and live

`lib/api/index.ts` picks the implementation:

- `mock` (`lib/api/mock.ts`): no network. Sign-in sets a mock session cookie on this site, so the proxy and the
  dashboard's server-side check behave as they will in production.
- `live` (`lib/api/client.ts`): calls the backend with cookies, timeouts, retries on GET only, and zod validation of
  every response.

The backend's side of the deal (endpoints, cookies, CORS, errors) is in [API_CONTRACT.md](API_CONTRACT.md).

## How sign-in works

1. The sign-in page shows Google's own button (Google Identity Services, popup or FedCM).
2. Google returns an ID token to the page, which posts it once to the backend's `POST /auth/google`.
3. The backend verifies it and sets an httpOnly session cookie. The browser stores no token anywhere.
4. `/dashboard` is guarded twice: `proxy.ts` redirects to `/sign-in` when there is no session cookie, and the page
   asks the backend (`GET /me`) whether the session is real.

The flow lives behind `lib/auth`, so it can be replaced (for example with Auth.js) without touching pages. In
Instagram, X, LinkedIn and similar in-app browsers, where Google blocks sign-in, the page asks the visitor to open
it in their real browser instead.

## Where things are

```
app/                 routes: (marketing)/ landing, sign-in/, (app)/dashboard/, 404, error, sitemap, robots, OG image
components/hero/     the animated hero: HeroStage (cord, pulse, ASCII), AgentNode, Mascot, HeroCta
components/ui/       Nav, MobileMenu, Footer, Button, CopyCommand
components/dashboard/ panels with loading, empty and error states
content/site.ts      every word on the marketing pages
lib/hero/            the hero as data (agents, cord layouts per breakpoint, timing) plus pure geometry
lib/api/  lib/auth/  the API contract, client, mock, and auth adapter
lib/config.ts        env validation        lib/security.ts   security headers and CSP
tests/unit/  tests/e2e/
```

To move an agent or reshape the cord, edit `LAYOUTS` in `lib/hero/data.ts` (desktop, tablet and phone each have
their own). To change the loop's speed, edit `TIMING` there.

## Deploy on Vercel

1. Import the repository in Vercel and set **Root Directory** to `website`. Vercel detects Next.js and pnpm.
2. Add the environment variables above (Production: `NEXT_PUBLIC_API_MODE=live`).
3. Deploy. The landing and sign-in pages are served as static files from the CDN; only `/dashboard` and the proxy
   run per request.

Security headers (CSP, HSTS and others) are set in `next.config.ts` from `lib/security.ts`. The CSP allows
`'unsafe-inline'` scripts because static pages carry Next.js's inline data scripts and cannot use per-request
nonces; it does not allow `'unsafe-eval'` in production, and external scripts are limited to this origin and
Google Identity Services.

## CI

`.github/workflows/website.yml` runs only when `website/` changes: lint, types, formatting, unit tests with
coverage, build, `pnpm audit`, then the end-to-end suite in Chromium and WebKit.

## Assets

`mascot.png` is the source image; the app uses `app/_assets/mascot.png`. The agent logos in `public/agents/` come
from `@lobehub/icons-static-svg` and belong to their owners.
