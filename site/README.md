# Switchboard site

The sign-up site at https://switchboard.scafffold.com: Google and email sign-in, the Wrapped
install prompt, the account page (agents, history, export, delete), privacy and terms.

Plain HTML, CSS and one script (`assets/app.js`), no build step. Vercel serves this folder
(project root `site/`) with `cleanUrls`, so `account.html` is `/account`.

The script calls the relay at `https://api.switchboard.scafffold.com`, or `http://localhost:8787`
when the page is on localhost. The relay sets an HttpOnly session cookie; the script never reads it.

## Run locally

```bash
# terminal 1: a relay with an in-memory database that prints sign-in links instead of emailing
cd relay && SITE_URL=http://localhost:3000 RELAY_DEV_MAIL=log node src/server.mjs

# terminal 2: this folder on port 3000
npx serve site -l 3000
```

Google sign-in works locally only if `GOOGLE_CLIENT_ID` is set for the relay; `http://localhost`
and `http://localhost:3000` are allowed origins on the Google client.

## Deploy

Every push to `main` that touches `site/` deploys to production through
`.github/workflows/site.yml`. See `docs/deploy-aws.md` for the whole setup.
