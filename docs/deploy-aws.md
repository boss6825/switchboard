# Switchboard online: how it is deployed

Date: 2026-12-11. Covers the sign-up site at https://switchboard.scafffold.com and the API (the
relay) at https://api.switchboard.scafffold.com. Every decision taken while setting this up is in
[Decisions](#decisions), with the reason.

## The shape of it

```
 browser ──HTTPS──> switchboard.scafffold.com   Vercel (Next.js app in website/)
    │
    └──HTTPS──> api.switchboard.scafffold.com   EC2 t4g.micro, Elastic IP, us-east-1a
                   Caddy :443 (Let's Encrypt)
                     └─> relay container 127.0.0.1:8787 (ghcr.io/boss6825/switchboard-relay:main)
                           └─TLS verify-full─> RDS Postgres 18, db.t4g.micro, private, same AZ

 agents ──MCP over HTTPS, Bearer token──> api.switchboard.scafffold.com/mcp

 GitHub Actions ──push image──> GHCR (public)  <──pull every minute── EC2 (systemd timer)
 GitHub Actions ──deploy hook──> Vercel
 relay ──HTTPS──> Resend (sign-in emails from login@mail.scafffold.com)
 relay ──HTTPS──> Google JWKS (checks Google ID tokens)
```

All AWS resources are in us-east-1 and tagged `project=switchboard`.

| Resource | Name | Notes |
|---|---|---|
| EC2 instance | `switchboard-api` | t4g.micro, Amazon Linux 2023 arm64, 16 GB gp3 encrypted, IMDSv2 only, termination protection, CPU credits "standard" |
| Elastic IP | `switchboard-api` | `api.switchboard` A record at Porkbun points here |
| Security group | `switchboard-api` | 80 and 443 from anywhere (IPv4 and IPv6); 22 from one admin address |
| RDS instance | `switchboard-db` | Postgres 18.7, db.t4g.micro, 20 GB gp3 (autoscaling to 50), encrypted, single-AZ, not public, 7-day backups, deletion protection |
| Security group | `switchboard-db` | 5432 only from the `switchboard-api` group |
| DB subnet group | `switchboard-db` | default VPC subnets |
| Secrets Manager | `rds!db-…` | the RDS master password, created and rotated by RDS |
| SSM parameter | `/switchboard/prod/relay.env` | SecureString: the relay's settings, including its secrets |
| Key pair | `switchboard-relay-admin` | ed25519; private key only on the admin laptop (`~/.ssh/switchboard_relay_ed25519`) |
| Budget | `switchboard-monthly` | USD 40, emails at 75% and 100% actual and 100% forecast |

Outside AWS: Vercel project `switchboard-site` (root `website/`), GCP project `switchboard-517400`
with OAuth client "Switchboard web", Resend domain `mail.scafffold.com`, DNS at Porkbun.

## Cost

Prices read from the AWS Price List API on 2026-12-11, us-east-1, on-demand, 730 hours a month.

| Item | Price | Per month (USD) |
|---|---|---|
| EC2 t4g.micro | 0.0084 an hour | 6.13 |
| EBS gp3, 16 GB | 0.08 per GB | 1.28 |
| Public IPv4 (the Elastic IP) | 0.005 an hour | 3.65 |
| RDS db.t4g.micro, Postgres, single-AZ | 0.016 an hour | 11.68 |
| RDS gp3 storage, 20 GB | 0.115 per GB | 2.30 |
| RDS backups (7 days) | free up to the DB size | 0 |
| Secrets Manager, 1 secret | 0.40 each | 0.40 |
| SSM standard parameter, AWS-managed key | free | 0 |
| Data out | first 100 GB a month free | 0 |
| **AWS total** | | **about 25.44** |
| Vercel Hobby, GHCR (public), GitHub Actions (public repo) | | 0 |
| Resend free plan | 3,000 emails a month, 100 a day | 0 |

CPU credits are "standard", so a busy t4g.micro slows down instead of billing surplus credits.
RDS storage autoscaling caps at 50 GB (5.75 a month). The budget alert covers the whole account.

Not yet done: the `project` cost-allocation tag only shows up in Billing a day or so after the first
tagged usage. Activate it then (Billing → Cost allocation tags → `project` → Activate) to see
Switchboard's share on its own.

## How a change reaches production

### API (relay)

1. A pull request touching `relay/` or `deploy/aws/` runs `.github/workflows/relay.yml`: the tests
   on PGlite and again on a real Postgres 18 service, and `bash -n` on the deploy scripts.
2. On `main`, the same workflow builds an arm64 image on `ubuntu-24.04-arm`, tags it
   `sha-<full commit>` and `main`, and pushes it to `ghcr.io/boss6825/switchboard-relay` with the
   job's own `GITHUB_TOKEN`. No cloud credentials are in GitHub.
3. On the host, `switchboard-deploy.timer` runs `/usr/local/bin/switchboard-deploy` every minute.
   It pulls the tag in `/etc/switchboard/channel` (normally `main`). If the image changed it stops
   the old container (kept as `relay-prev`), starts the new one, and waits up to 90 seconds for
   `/healthz`. If the new one does not come up, it puts `relay-prev` back and records the image as
   bad so it is not retried.
4. The workflow's last job polls `https://api.switchboard.scafffold.com/healthz` until `commit` is
   the pushed commit, and fails after 10 minutes.

Caddy holds requests for up to 15 seconds while the container restarts, so a deploy shows as a
short pause, not errors. Database migrations run at start-up, inside a transaction, under a Postgres
advisory lock, and only ever add.

### Site

Since 2026-12-12 the site is the Next.js app in `website/` (it replaced the hand-written `site/`).

1. A pull request touching `website/` runs `.github/workflows/website.yml`: lint, types,
   formatting, unit tests with coverage, a build, `pnpm audit`, and the end-to-end suite in Chromium
   and WebKit, all against the in-browser mock of the API.
2. On `main`, after all of that, the `deploy` job (GitHub environment `production`, which only
   `main` can use) calls a Vercel deploy hook. Vercel builds the tip of `main` with the project's
   own environment variables (`NEXT_PUBLIC_API_MODE=live`, the API at
   `https://api.switchboard.scafffold.com`); `/version.txt` is the commit it was built from.
3. The job polls `https://switchboard.scafffold.com/version.txt` until it shows the commit (or a
   later one), and fails after 10 minutes.

Vercel's own Git deploys are off (`git.deploymentEnabled: false` in `website/vercel.json`), so
nothing reaches production without passing the checks.

## Rolling back

**API, normal way.** Actions → "Relay rollback" → Run workflow → the full commit SHA to go back to.
It points the `main` tag at `sha-<commit>`; the host runs it within about a minute, and the
workflow waits for `/healthz` to report that commit. Every image pushed from `main` is kept:
https://github.com/boss6825/switchboard/pkgs/container/switchboard-relay. The next push to `main`
deploys the new code again, so revert the bad commit too.

**API, from the host.** If GitHub is down:

```bash
ssh switchboard-api
echo sha-<full commit> | sudo tee /etc/switchboard/channel
sudo switchboard-deploy
cat /var/lib/switchboard/history      # what ran when
echo main | sudo tee /etc/switchboard/channel    # when it is fixed
```

Pinning the channel also stops automatic deploys until it is set back to `main`.

**Site.** Vercel keeps every deployment. Promote the previous one in the Vercel dashboard
(project `switchboard-site` → Deployments → … → Instant Rollback), or
`vercel rollback --scope physicsmaterial12-gmailcoms-projects`. Then revert the commit on `main`,
because the next site deploy builds the tip of `main`.

**Database.** RDS keeps 7 days of point-in-time backups. A restore makes a new instance
(`aws rds restore-db-instance-to-point-in-time`); put its endpoint into `DATABASE_URL` (below) and
push. Migrations only add columns and tables, so an older relay image runs on a newer schema.

## Settings and secrets

The relay reads its settings from `/etc/switchboard/relay.env` on the host (mode 600, root). The
source of truth is the SSM SecureString `/switchboard/prod/relay.env`. Change it from a laptop
signed in to AWS (`aws sso login`) with SSH access to the host:

```bash
deploy/aws/env.sh names                                   # variable names, no values
printf %s "$VALUE" | deploy/aws/env.sh set NAME           # value on stdin, never in argv
deploy/aws/env.sh unset NAME
deploy/aws/env.sh push                                    # copy to the host and restart the relay
```

| Setting | What it is | Where the value came from |
|---|---|---|
| `DATABASE_URL` | the `relay` role on `switchboard`, `sslmode=verify-full` against the RDS CA bundle baked into the image | password generated on the laptop, piped into SSM |
| `RELAY_PUBLIC_URL`, `SITE_URL` | the two hostnames | |
| `RELAY_OPEN_SIGNUP=0` | the old `POST /v1/signup` is closed; accounts come from the website | |
| `RELAY_TRUST_PROXY=1` | trust Caddy's `X-Forwarded-For` for rate limits | |
| `MAIL_FROM` | `Switchboard <login@mail.scafffold.com>` | |
| `RESEND_API_KEY` | Resend key `switchboard-relay-prod`, sending only, `mail.scafffold.com` only | created with the Resend API and piped into SSM |
| `GOOGLE_CLIENT_ID` | the OAuth client ID (public by design) | GCP console |

Other secrets: the RDS master password is in Secrets Manager (RDS rotates it; only for admin
work). The GitHub secret `VERCEL_DEPLOY_HOOK` is an environment secret of `production`. There is no
Google client secret anywhere: Google Identity Services hands over an ID token, which the relay
checks against Google's public keys (signature, issuer, audience, expiry, verified email).

No secret is in git, in a workflow log, or was typed into a web form.

## Operating it

```bash
ssh switchboard-api
sudo journalctl -t relay -n 100 -f            # relay logs (method, path, status, ms; no IPs)
sudo journalctl -u switchboard-deploy -n 50   # deploys
docker ps                                     # relay and caddy
curl -s localhost:8787/healthz
```

To open psql as the admin user, read the master password from Secrets Manager into an environment
variable on the host and use the `postgres:18-alpine` image with `--network host`; don't put the
password on the command line.

The `relay` database role owns only schema `relay` and cannot create roles or databases; `public`
is closed to everyone.

## Decisions

- **EC2 + RDS, no load balancer, no NAT gateway.** As asked. A load balancer alone would cost more
  than the instance. The instance is in a public subnet with an Elastic IP and terminates TLS
  itself with Caddy; RDS sits in the same VPC with no public address.
- **No IAM role on the instance.** The account's SSO permission set (PowerUserAccess) cannot create
  IAM roles. So the host has no AWS credentials at all: it pulls a public image from GHCR, and its
  settings are pushed to it over SSH from the laptop (`env.sh push`). Consequences: no SSM Session
  Manager (SSH from one address instead), no CloudWatch agent. If an admin adds an instance role
  later, the host could read `/switchboard/prod/relay.env` itself.
- **Pull-based deploys from GHCR.** GitHub never holds AWS keys and never reaches into the server.
  The image is public, which is fine: the repository is public and the image holds no secrets.
- **t4g.micro, arm64.** Cheapest current instance that runs Docker, Caddy and Node comfortably (the
  relay uses about 20 MB, Caddy about 23 MB). 1 GB swap as a safety net. CPU credits "standard" so
  a spike cannot raise the bill. Upgrade path: stop, change to t4g.small (USD 12.26 a month), start.
- **RDS db.t4g.micro, single-AZ, gp3 20 GB.** Cheapest Postgres instance; single-AZ as asked.
  Postgres 18 because it is current; the code is tested against it in CI.
- **TLS to the database with verify-full.** The RDS CA bundle is downloaded into the image at build
  time; the relay refuses to start in production without a CA for `verify-full`.
- **Secrets the AWS CLI handles, not the MCP tool.** Creating the DB role, the Resend key and the
  SSM parameter were done with the local AWS CLI in pipes, so no secret value passed through a chat
  transcript. Everything else was done through the AWS MCP tools.
- **Neutral handles.** New accounts get a random handle (`sb_` and 7 characters) so neither email
  nor name is shown to other people; people can change it.
- **Launch email is on by default, with a toggle.** The sign-up box says we'll email once when
  Switchboard ships; the account page turns it off. Nothing else is sent.
- **Magic link token in the URL fragment.** `#token=…` is never sent to Vercel or logged; the
  verify page removes it from the address bar before calling the API. Links work once, for 15
  minutes. Rate limits: 5 emails an hour per address, 10 per IP.
- **Session cookie, not tokens, for the website.** `sb_session` is HttpOnly, Secure, SameSite=Lax,
  30 days sliding, set by the API host only. Site and API are same-site (scafffold.com), so it
  works without third-party cookies. Writes with the cookie must come from the site's origin, and
  `/mcp` never accepts the cookie (agents use Bearer tokens).
- **A plain static site first, then the designed one.** No frontend had landed on `main` when the
  API was ready, so `site/` was hand-written HTML, CSS and one script. On 2026-12-12 the Next.js
  app in `website/` replaced it, keeping every page and API call (`website/API_CONTRACT.md`) and
  the same URLs (`/account` now redirects to `/dashboard`).
- **Vercel deploy hook as the only CI secret.** A hook can only start a build of `main` for this one
  project, which is narrower than any Vercel token. It sits in a GitHub environment limited to
  `main`. It was created with the Vercel CLI and piped into `gh secret set`, so it was never shown.
- **Google sign-in setup.** External audience, published to production, scopes `openid`, `email`,
  `profile` only (no verification needed for these). Authorised domain `scafffold.com`; JavaScript
  origins `https://switchboard.scafffold.com`, `http://localhost:3000`, `http://localhost`;
  redirect URIs `https://api.switchboard.scafffold.com/auth/google` and
  `http://localhost:8787/auth/google`. No client secret in use.
- **Google sign-in by redirect, not popup.** The popup button goes through Chrome's FedCM dialog
  and popups, which fail in the in-app browsers of X and LinkedIn, where launch traffic comes from.
  In redirect mode the whole page goes to Google, and Google posts the ID token to the relay's
  `POST /auth/google` (outside `/v1`, because `/v1` refuses foreign origins). The relay sets the
  session cookie and sends the browser back to the site, or to `/?signin_error=<code>`.
- **A nonce, not the Origin header, guards that post.** Google's form arrives with `Origin: null`,
  which any page can send. Before going to Google the site sets a random nonce in a cookie
  (`sb_gnonce`, `Domain=switchboard.scafffold.com`, so the API subdomain receives it; 15 minutes)
  and asks Google to put the same nonce in the ID token. The relay signs in only when they match,
  so another site cannot post its own token and sign a visitor in to the wrong account.

## Known limits and follow-ups

- **Resend free plan: 100 emails a day.** In a launch spike, email sign-in stops for the day after
  100 links (Google sign-in is unaffected). Resend Pro is USD 20 a month, which would take the total
  past the USD 40 budget, so it was not bought.
- **One instance, one AZ.** If the instance or its AZ fails, the API is down until it is replaced.
  RDS backups cover the data.
- **No uptime alert.** The workflows check health after each deploy; nothing pages when the API
  goes down later. A free external monitor on `/healthz` would cover it.
- **SSH is open to one address.** Update or remove the rule in the `switchboard-api` security group
  when that address changes (EC2 → Security groups → `switchboard-api` → inbound rules).
- **The contact address on the privacy and terms pages is the Google account's Gmail**, the same
  address shown on the Google consent screen. Swap both for a scafffold.com address when one exists.
