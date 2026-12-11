# Switchboard counter

Counts the machines Switchboard is installed on, from the CLI's anonymous ping, and shows the
count on one page. Not part of the npm package.

- `POST /api/ping` `{ id, event, version, os }`: `id` is a random UUID v4 from the user's machine,
  `event` is `install` or `wrapped`. Rejected otherwise. At most 30 pings an hour per IP; the IP is
  only used as a salted hash in a rate-limit key that expires after an hour.
- `GET /api/stats`: unique machines, installs, Wrapped machines and runs, new machines per day for
  30 days, OS split, npm downloads for the last year. Cached for 60 seconds.
- `GET /go/<source>`: counts the source and the referring site, then redirects to the GitHub
  README (`?to=npm` for npm). Use it in posts: `…/go/linkedin`, `…/go/x-wrapped`. A bare
  `npx switchboard-pro install` cannot be traced; these links can.
- `index.html`: the counter page. It also counts its own visit (`?src=`/`utm_source` and the
  referrer) and shows where people come from.

Storage is Redis over Upstash's REST API, with no client library. With no Redis variables set
(running locally), it keeps counts in memory.

## Run locally

```bash
node dev.mjs        # http://localhost:3787, counts kept in memory
```

Point a CLI at it: `SWITCHBOARD_COUNTER_URL=http://localhost:3787 sw telemetry`.

## Deploy on Vercel

Live at https://switchboard-counter.vercel.app (project `switchboard-counter`). Until Redis is
connected (step 2) counts are kept in memory and reset.

From this folder:

1. `vercel link` and create a new project (no framework, root is this folder).
2. Add Redis: `vercel integration add upstash/upstash-kv`, or Storage → Upstash Redis in the
   dashboard, and connect it to the project. That sets `KV_REST_API_URL` and
   `KV_REST_API_TOKEN` (`UPSTASH_REDIS_REST_URL` / `_TOKEN` also work).
3. Optional: `vercel env add COUNTER_SALT` with a random string, for the rate-limit hash.
4. `vercel --prod`.
5. Put the production URL in `COUNTER_URL` in
   `skills/switchboard/scripts/lib/telemetry.mjs` and release the CLI. Until then the CLI sends
   nothing.

## Keys in Redis

| Key | Type | Holds |
|---|---|---|
| `sb:machines` | set | Every install id seen |
| `sb:installs` | set | Ids that sent `install` |
| `sb:wrapped:users` | set | Ids that sent `wrapped` |
| `sb:wrapped:runs` | counter | Every `wrapped` ping |
| `sb:machines:daily` | hash | New machines per day (UTC) |
| `sb:os` | hash | New machines per OS |
| `sb:install:versions`, `sb:wrapped:versions` | hash | First ping per id, per version |
| `sb:clicks:src`, `sb:visits:src` | hash | `/go/<source>` clicks and page visits by source |
| `sb:referrers` | hash | Referring sites |
| `sb:visits:daily` | hash | Clicks and visits per day |
| `sb:rl:<hash>:<hour>` | counter | Rate limit, expires in an hour |
