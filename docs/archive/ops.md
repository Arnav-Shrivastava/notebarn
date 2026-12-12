> **ARCHIVED, NOT USED (2026-12-09).** Notebarn is open source and **nothing is paid** (`docs/adr/0010-open-source.md`). It runs no server for the app and has no accounts, plans or hosted AI. This document describes operating the hosted service: environments, secrets, backups, queues and alarms. That code was removed in stage O1 and is recoverable from the tag `archive/hosted-api`. Kept as a record of the decisions; do not follow it as instructions. Moved from `docs/ops.md`.

# Operations runbook (prompt 5.14)

> **Descoped on 2026-12-09 (`docs/adr/0010-open-source.md`):** nothing is paid, so this hosted part of Notebarn (accounts, billing, hosted AI, the admin panel or the API) is removed in stage O1 (see `docs/open-source-tracker.md`). Kept only as a historical record; do not build from it.

How to run, watch and recover the Notebarn Worker. It covers the environments and their secrets, backups and the restore drill, uptime, the hosted-AI spend alarm, deploys and rollback, migrations, incidents and costs. Nothing in this file is a secret: names, ids and procedures only.

The free app works with no server at all. If the Worker is down, sign-in, checkout, plan refresh and hosted AI stop; reading, editing, search, export and everything else in the desktop app carry on.

## Environments

Three environments, each with its own Worker, D1 database, R2 bucket, rate-limit counters and secrets. Staging and production share nothing. The table below is checked: `pnpm --filter @notebarn/api ops:drift` compares it with `wrangler.jsonc` (a test runs the same comparison on every change), and `pnpm --filter @notebarn/api ops:drift --live staging` (or `production`) compares it with what is deployed. `—` means the environment does not have it; `yes` means it has it. Secrets are listed by name only.

<!-- bindings:start -->
| Item | Kind | local | staging | production |
|---|---|---|---|---|
| `DB` | d1 | notebarn-local | notebarn-staging | notebarn-prod |
| `BACKUPS` | r2 | notebarn-backups-local | notebarn-backups-staging | notebarn-backups-production |
| `RL_PUBLIC` | ratelimit | 1001 | 2001 | 3001 |
| `RL_AUTH` | ratelimit | 1002 | 2002 | 3002 |
| `RL_ACCOUNT` | ratelimit | 1003 | 2003 | 3003 |
| `RL_AI` | ratelimit | 1004 | 2004 | 3004 |
| `EMAIL` | send_email | — | yes | yes |
| `MAIL_RETRY` | queue | notebarn-mail-retry-local | notebarn-mail-retry-staging | notebarn-mail-retry-production |
| `mail-retry` | queue_consumer | notebarn-mail-retry-local | notebarn-mail-retry-staging | notebarn-mail-retry-production |
| `mail-events` | queue_consumer | notebarn-mail-events-local | notebarn-mail-events-staging | notebarn-mail-events-production |
| `ASSETS` | assets | yes | yes | yes |
| `route` | route | — | account-staging.example | account.example |
| `cron` | cron | — | 17 3 * * * | 17 3 * * * |
| `ENVIRONMENT` | var | yes | yes | yes |
| `BUILD_COMMIT` | var | yes | yes | yes |
| `CORS_ALLOWED_ORIGINS` | var | yes | yes | yes |
| `AUTH_BASE_URL` | var | yes | yes | yes |
| `PASSKEY_RP_ID` | var | yes | yes | yes |
| `PASSKEY_RP_NAME` | var | yes | yes | yes |
| `RAZORPAY_PLAN_IDS` | var | yes | yes | yes |
| `ENTITLEMENT_KID` | var | yes | yes | yes |
| `ACCESS_TEAM_DOMAIN` | var | yes | yes | yes |
| `D1_DATABASE_ID` | var | yes | yes | yes |
| `AI_MONTHLY_SPEND_LIMIT_MICRO_USD` | var | yes | yes | yes |
| `MAIL_FROM` | var | — | yes | yes |
| `LOG_HASH_SALT` | secret | yes | yes | yes |
| `BETTER_AUTH_SECRET` | secret | yes | yes | yes |
| `GOOGLE_CLIENT_ID` | secret | yes | yes | yes |
| `GOOGLE_CLIENT_SECRET` | secret | yes | yes | yes |
| `RAZORPAY_KEY_ID` | secret | yes | yes | — |
| `RAZORPAY_KEY_SECRET` | secret | yes | yes | — |
| `RAZORPAY_WEBHOOK_SECRET` | secret | yes | yes | — |
| `ENTITLEMENT_SIGNING_KEY` | secret | yes | yes | — |
| `ADMIN_ACCESS_AUD` | secret | yes | yes | yes |
| `CF_ACCOUNT_ID` | secret | yes | yes | yes |
| `BACKUP_API_TOKEN` | secret | yes | yes | yes |
| `ALERT_EMAIL` | secret | yes | yes | yes |
| `OPENAI_API_KEY` | secret | — | yes | — |
<!-- bindings:end -->

Notes on the table:

- **Local** keeps its secrets in `apps/api/.dev.vars` (gitignored; `apps/api/.dev.vars.example` lists the names). Local has no cron: run the daily job with `wrangler dev --test-scheduled` and `curl "http://localhost:8787/__scheduled"`.
- **Production** has no Razorpay or entitlement-signing secrets and an empty `RAZORPAY_PLAN_IDS` on purpose: billing is off in production until live billing is approved (Phase 9). The Worker also refuses any Razorpay key that does not start `rzp_test_`.
- **`OPENAI_API_KEY`** (hosted AI, Phase 6) is a Wrangler secret: set on **staging** (2026-11-30), **not set on production until the Phase 9 go-live**. Without it the AI route answers `ai_unavailable` and reserves nothing. The agent never sees it. Set it only with `wrangler secret put`, per environment.
- **One host per environment** (`account-staging.` and `account.`, F-4). The `api.`, `admin.` and `releases.` hosts are not used. The admin page is the path `/admin` on the account host, behind Cloudflare Access (`docs/admin.md`).
- A new binding, variable, secret, bucket or cron is not finished until it is in this table: the offline check fails on a binding that is in `wrangler.jsonc` and not here, or here and not there.

## Secrets

Every secret is set per environment, never in a file in the repository and never in a chat:

```powershell
pnpm --filter @notebarn/api exec wrangler secret put <NAME> --env staging
pnpm --filter @notebarn/api exec wrangler secret put <NAME> --env production
```

Wrangler asks for the value at a prompt; it is not shown again. List what is set (names only) with `wrangler secret list --env <env>`.

| Secret | What it is | Rotate by | Effect of rotating |
|---|---|---|---|
| `BETTER_AUTH_SECRET` | signs sessions and one-time links | `secret put`, redeploy | **Everyone is signed out** and every unused sign-in or reset link stops working. Passkeys and passwords are unaffected |
| `LOG_HASH_SALT` | salts the ids in logs, the rate-limit keys and the address hashes the mail and deletion tables use | do not rotate casually | Old `mail_message` and `mail_suppression` rows stop matching their people, so a later account deletion or export will not find them and the once-only email guarantee resets. Rotate only with a plan to rebuild those rows |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in | new client secret in Google Cloud, then `secret put` | Google sign-in fails between the two steps; password and passkey sign-in carry on |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Razorpay **test** API access | regenerate in the Razorpay dashboard (test mode), `secret put` both | Checkout and cancel calls fail between the steps. Existing plans are unaffected |
| `RAZORPAY_WEBHOOK_SECRET` | verifies Razorpay's webhooks | change it in Razorpay's webhook settings and `secret put` at the same time | Webhooks fail the signature check between the two steps; Razorpay retries them, so a short gap is recovered |
| `ENTITLEMENT_SIGNING_KEY` | signs the plan token the desktop verifies offline | `node tools/make-entitlement-key.mjs <new id> <file outside the repo>`, ship a desktop build that trusts the new public key **first**, then `secret put` and set `ENTITLEMENT_KID` | Rotating before desktops trust the new key makes every token invalid and turns AI off for every paying person. Keep the old public key in the desktop build until old tokens have expired (30 days) |
| `ADMIN_ACCESS_AUD` | audience tag of the Access application for `/admin` | new tag from Cloudflare Access, `secret put` | The admin page refuses everyone until it matches |
| `CF_ACCOUNT_ID` | the Cloudflare account id, for the backup request | `secret put` | Backups report `not_configured` until it is set |
| `BACKUP_API_TOKEN` | a Cloudflare API token that can export this one D1 database | create a new token, `secret put`, delete the old token | Backups fail (and email you) between the steps |
| `ALERT_EMAIL` | where backup and spend alarms go | `secret put` | Alarms go to the new address from the next run |
| `OPENAI_API_KEY` | hosted AI calls to OpenAI (staging now; production at the Phase 9 go-live) | create a new key in the OpenAI dashboard, `secret put`, delete the old key there | Hosted calls fail with `ai_provider_unavailable` between the steps (nothing is charged). Own-key mode is unaffected: it never uses this key |

## Backups

A daily job (the same Cron Trigger as account deletions, 03:17 UTC) asks Cloudflare to export the D1 database to SQL, stores the file in the private R2 bucket as `backups/d1/<environment>/<YYYY-MM-DD>.sql`, and removes what retention no longer needs. It runs **last**, after the deletions, billing and spend jobs, because Cloudflare says the database cannot answer queries while an export runs. A failure of any kind emails `ALERT_EMAIL` once a day and never stops the other jobs; a missing setting counts as a failure.

- **Retention:** 30 daily copies (today and the 29 days before) and 12 monthly copies (the backup of the 1st of each of the last twelve months). `src/ops/retention.ts` is the rule and a test holds it. Files that do not look like backups are never touched.
- **What is in a backup:** every table, so it holds account, billing and student-check data. The bucket is private: no public access, no custom domain, no signed links handed out. Deleted accounts leave backups after at most 12 months (`docs/account-data.md`, P-16).
- **Size limit:** the job holds the file in memory, so it refuses an export over 100 MB and emails you. D1 itself allows 10 GB per database (Cloudflare's limits page, read 2026-11-29). Streaming the file is the change to make before the database nears 100 MB.
- **D1 Time Travel** (Cloudflare's separate point-in-time recovery, read 2026-11-29 from `developers.cloudflare.com/d1/reference/time-travel/`, page last changed 2026-11-20): always on, 30 days on the Workers Paid plan and 7 days on Free. `wrangler d1 time-travel restore <database> --timestamp=<unix seconds>` restores **in place and destroys newer data**; each restore returns a bookmark to undo it. Use Time Travel for "undo the last hour"; use these exports for "the database is gone" and for long retention.

### Founder setup for backups (once per environment)

1. Create the bucket (private by default): `pnpm --filter @notebarn/api exec wrangler r2 bucket create notebarn-backups-staging` (and `notebarn-backups-production`). Do not enable public access.
2. Create an API token in the Cloudflare dashboard (My Profile, API Tokens, Create Token, custom) with only the permission to edit D1 on this account, restricted to this account. The export endpoint's exact permission name is not stated in Cloudflare's export page: pick the D1 permission (Edit) and confirm the first backup works. Do not give it more.
3. Set the three secrets: `CF_ACCOUNT_ID`, `BACKUP_API_TOKEN`, `ALERT_EMAIL` (`secret put ... --env <env>`).
4. Deploy, then run a backup now (below) and check the object appears.

### Run a backup now (staging)

Attach a temporary every-two-minutes trigger, watch the log, then put the daily one back:

```powershell
pnpm --filter @notebarn/api exec wrangler tail --env staging          # in a second window
pnpm --filter @notebarn/api exec wrangler deploy --env staging --triggers "*/2 * * * *"
# look for scheduled_backup and backup_ok, then restore the schedule:
pnpm --filter @notebarn/api exec wrangler deploy --env staging
# check today's file exists by downloading it (or look in the dashboard: R2, the bucket, Objects):
pnpm --filter @notebarn/api exec wrangler r2 object get notebarn-backups-staging/backups/d1/staging/<today as YYYY-MM-DD>.sql --file check.sql --remote
```

(Add `--var BILLING_GRACE_SECONDS:300` to both deploys if staging runs with the short billing grace.)

### Restore drill

Prove a backup can be restored, and time it. The restore never touches staging or production: it creates a new database named `notebarn-restore-<label>` and loads the export into that.

```powershell
pnpm --filter @notebarn/api exec wrangler r2 object get notebarn-backups-staging/backups/d1/staging/2026-11-29.sql --file export.sql --remote
pnpm --filter @notebarn/api restore:d1 --file export.sql --label drill1 --live notebarn-staging
```

It prints how long the load took, the rows per table (compare them with `wrangler d1 execute notebarn-staging --remote --command "SELECT COUNT(*) FROM user"` and the other tables), and, with `--live`, two lists of ids (never emails):

- **Deleted since the backup.** People in the backup who are not in the live database were deleted after it. Restoring brings their data back, so **each deletion must be applied again** in the restored database before it is used (run the account deletion for each id). The script never replays deletions for you. The ids are in `deleted-since-backup.txt`: delete that file after use.
- **Created since the backup.** People who exist now but are not in the backup; switching to the restored copy would lose them.

Delete the scratch database after the drill (`wrangler d1 delete notebarn-restore-drill1`).

D1's export lists each table followed by its rows, so a table can get rows before the table it points to exists, or before the row it points to. The script therefore reorders the export (every `CREATE TABLE` first, then the rows of each table after those of the tables it points to) into a temporary copy, loaded and then removed. The first drill on 2026-11-29 found this twice: the unordered file failed with `no such table: main.user`, and with the tables first it failed with `FOREIGN KEY constraint failed`. If a drill stops part way, the scratch database already exists: delete it with the command above before running again with the same label.

| Date | Environment | Backup used | Rows match | Restore time | Who |
|---|---|---|---|---|---|
| 2026-11-29 | staging | `backups/d1/staging/2026-11-29.sql` (43,541 bytes, 24 tables) | Yes: 4 users, 5 accounts, 8 payments, 19 billing events, 9 audit events and the rest as in the export; 0 accounts deleted and 0 created since | **9.1 seconds** (loading, from a Windows 11 computer in India) | founder |
| 2026-11-30 | production | `backups/d1/production/2026-11-30.sql` (12,452 bytes, 24 tables; taken before the first sign-up, so it holds almost no rows) | Yes: all 24 tables loaded; 0 accounts deleted and 1 created since (the founder's own account) | **9.7 seconds** (loading, from a Windows 11 computer in India) | agent, with the founder's approval; the scratch database `notebarn-restore-prod1` was deleted afterwards |

### Restoring for real

1. Stop the problem first (if it is bad data, switch the AI kill switch and consider taking the Worker offline).
2. Decide: Time Travel (recent, in place) or an export (older, or the database is gone).
3. For an export: create a new database, load it with `restore:d1`, apply the deletions listed, point the Worker's `DB` binding at it (a reviewed change to `wrangler.jsonc`, with the new `database_id` and `D1_DATABASE_ID`), deploy, and keep the old database until you are sure.
4. Re-send anything the gap lost: Razorpay replays webhooks from its dashboard (below), and people created since the backup sign up again.

## Mail queues

Two queues per environment, both read by this Worker's `queue()` handler (`src/mail/queue.ts`, entry in `src/mail/index.ts`). They are in the table above (`MAIL_RETRY`, `mail-retry`, `mail-events`) and in `wrangler.jsonc`.

| Queue | Filled by | What the Worker does with it |
|---|---|---|
| `notebarn-mail-retry-<environment>` | The Worker itself, when a notice still fails with a temporary error after the three quick tries | Sends it again after 1 minute, 5 minutes, 30 minutes and 2 hours (`RETRY_DELAYS_SECONDS`), then drops it. It uses the notice's idempotency key, so a notice that did go out is never sent twice. |
| `notebarn-mail-events-<environment>` | Cloudflare Email Service (an event subscription, below) | A permanent bounce or a spam complaint puts the address on the suppression list. Everything else is ignored. |

**What goes on the retry queue.** Only the notices named in `RETRYABLE_TEMPLATES` (`src/mail/retry.ts`): receipts, payment failed, cancelled and lapsed, the student decision, renewal and expiry, "your account was deleted", and the founder's backup, spend and price-table alerts. Never a notice with a one-time link or code (verify, reset, two-factor, new sign-in, device, deletion requested and cancelled, the export link) and never the student code. The queue holds the notice and the recipient's address for at most about two and a half hours; see `docs/account-data.md`. A queue that cannot be reached loses nothing more than before: the notice is still recorded as `failed` and the log says `mail_retry_not_queued` (template only, never the address).

**What the logs say.** `mail_queue` lines carry the queue, the template, the outcome (`sent`, `retry`, `gave_up`, `suppressed`, `ignored`, `invalid`, `dropped`) and the attempt number. Never an address, a message or a link.

### Founder setup for the mail queues (once per environment)

Create the queues **before** deploying: a deploy that names a queue that does not exist is refused.

```powershell
pnpm --filter @notebarn/api exec wrangler queues create notebarn-mail-retry-staging
pnpm --filter @notebarn/api exec wrangler queues create notebarn-mail-events-staging
```

For production, the same two with `-production`. Created on 2026-11-30 (`notebarn-mail-retry-production` and `notebarn-mail-events-production`).

Then tell Cloudflare to send this environment's bounces and complaints to the events queue. **Use the dashboard**: Queues, the events queue, the **Subscriptions** tab, **Subscribe to events**, source Email Sending, the sending domain (`mail.example`), and the events **message.bounced** and **message.complained**. On 2026-11-29 `wrangler queues subscription create ... --source email.sending --events message.bounced,... --zone-id <id> --domain mail.example` was refused with "Unrecognized event types for source type" (with or without the `cf.email.sending.` prefix), while the dashboard accepted the same event names; the cause was not found, so do not rely on the command line for this. `wrangler queues subscription list notebarn-mail-events-staging` shows what exists (names only).

**One subscription per sending domain.** Cloudflare refuses a second subscription on the same resource ("We currently do not support multiple subscriptions on the same resource"), and staging and production both send from `mail.example`. So there is one subscription, and it points at one queue. On 2026-11-30 it was moved from `notebarn-mail-events-staging` to `notebarn-mail-events-production` (subscription `notebarn-mail-events-production`, `message.bounced` and `message.complained`), so staging no longer receives bounce events and a bounce from a staging test message lands in production's suppression list (a hashed address, harmless for a made-up test address). Giving staging its own sending domain would separate them again.

The first time, also tick **message.delivered**, so a test can prove events arrive for ordinary addresses (below); later edit the subscription (or delete it and create it again) without `delivered`. The Worker ignores `delivered` events, and each one costs about three queue operations.

**Settled on staging (2026-11-30 India time).** Cloudflare's event page says Email Service publishes sending events "for messages sent from an enabled sending domain to verified destination addresses". Events did arrive for ordinary customer addresses: a delivery for a `+` Gmail address, and a hard bounce for a Gmail address that does not exist. If a future check shows no events for ordinary addresses, bounce intake does nothing for customers; the retry queue does not depend on it. The results are in `docs/email-deliverability.md`.

**Cost.** Queues are on the Workers Free plan (10,000 operations a day, messages kept 24 hours) and included on Workers Paid (1 million a month, then $0.40 per million). Each notice or event uses about three operations. Sending itself is billed by Email Service, not by the queue.

**The drift check.** `ops:drift` compares the queue producer and both consumers with `wrangler.jsonc`. `ops:drift --live` checks the producer binding on the deployed Worker; it cannot see the consumers (the read-only token reads Worker settings, not queues), so look at `wrangler queues info <name>` or the Queues page after a deploy.

## Uptime

`GET /health` on `account-staging.example` and `account.example` answers `{"status":"ok"}` without touching the database. An outside check should call it at least every five minutes and email `ALERT_EMAIL`'s owner when it fails twice in a row. The tool is a founder choice (F-13): Cloudflare's own Health Checks need a Pro plan or higher on the zone (Cloudflare's page, read 2026-11-29; it does not say which notification channels exist), so a free outside service is the likely choice. It is a third party, but it receives no user data: it only requests `/health`.

**What "down" means for users:** the free app is unaffected. Sign-in, account pages, checkout, plan refresh and hosted AI do not work. A signed-in desktop keeps its plan: the entitlement token is checked on the computer and lasts up to 30 days.

| Date | Check | Environment | Test alert received |
|---|---|---|---|
| 2026-11-29 | `/health`, every 5 minutes, email alert (UptimeRobot, free plan) | staging | Yes: the monitor on the bad path `/health-test` (answers 404) alerted by email on 2026-11-29 at 2:44 pm India time; that test monitor was then deleted. The `/health` monitor shows Up |
| 2026-11-30 | `/health`, every 5 minutes, email alert (UptimeRobot, free plan) | production | Yes: the founder added the monitor on `https://account.example/health` and reported on 2026-11-30 that the alert email arrived (time not stated) |

Point the check at a bad path once (`/health-test`, which answers 404) and record that an alert arrived. The service is UptimeRobot's free plan (5-minute checks, 50 monitors); by its own pricing page (read by the founder 2026-11-29) it is free for commercial use, needs no card, and is subject to its Fair Use Policy. Both `GET` and `HEAD` on `/health` answer 200.

## Hosted-AI spend alarm

A daily job adds up the cost of hosted AI calls this calendar month (UTC) from `ai_usage_ledger` and compares it with two ceilings:

1. **A monthly limit** you set: `AI_MONTHLY_SPEND_LIMIT_MICRO_USD` in `wrangler.jsonc` (micro-dollars; `10000000` is $10). Empty means no limit alarm.
2. **The net revenue of the hosted plans that are paying now:** for each active AI Plus or AI Plus Student subscription, its latest captured payment (a yearly payment counts one twelfth, refunds taken off), less Razorpay's 3.53 % fee and ₹6 infrastructure per person (`docs/pricing.md`), converted at ₹95 per dollar. With nobody paying, any spend is over 100 %.

It emails `ALERT_EMAIL` when spend passes **70 %** and again at **100 %**, once per level, per ceiling, per month (a replayed run sends nothing; the next month starts again). It also emails once a month when the price table's review date is more than 30 days old. The date is `PRICE_TABLE_REVIEWED_ON` in `apps/api/src/ai/prices.ts` (there is no environment variable): read OpenAI's pricing page, update the table and the date together, and `docs/pricing.md` and `docs/ai.md` in the same commit. The ledger is written by the hosted route (6.2), so the alarm now adds up real spend.

**Order of the limits, lowest first:** the per-person monthly cap (`docs/pricing.md`), then our alarm limit (`AI_MONTHLY_SPEND_LIMIT_MICRO_USD`), then the OpenAI dashboard limit (a hard stop). Keep the alarm below the OpenAI limit.

**Keep the alarm limit below the OpenAI limit** (the warning before the brake). Raising both: raise OpenAI first, then `AI_MONTHLY_SPEND_LIMIT_MICRO_USD`, then deploy. Lowering both: the alarm first, then OpenAI.

**Founder step before Phase 6 starts (F-19):** set a **monthly spend limit in the OpenAI dashboard** as a second line of defence, so a bug in our metering cannot make an unbounded bill. The agent never sees the OpenAI key.

| Item | Value | Date set |
|---|---|---|
| OpenAI monthly spend limit (F-19) | $5 a month, a hard limit in the OpenAI dashboard | 2026-11-29 |
| `AI_MONTHLY_SPEND_LIMIT_MICRO_USD` | staging: `4000000` ($4, alarm at $2.80 and $4; it was $20 for the 2026-11-29 alarm test); production: not set yet | 2026-11-29 (staging) |

Tested on staging 2026-11-29: a synthetic $16 row against the then $20 limit sent one email at 70 % of the limit and one at 100 % of net revenue (nobody was paying); a repeat run sends nothing because the mail key is unique per month, level and ceiling. The alarm emails for November are therefore already used on staging.

## Hosted AI (Phase 6)

Hosted AI runs on **staging** until the Phase 9 go-live. The rules, the order of checks and the money logic are in `docs/ai.md`; this is what to do with it.

- **Production stays off (F-28).** The production `ai_control` global row was seeded enabled by `0007`. The founder switched it off on the production admin page on 2026-11-30 (read back: `enabled = 0`, reason "Working on phase 6"), and production has no `OPENAI_API_KEY`, so the route would answer `ai_unavailable` anyway. Do not switch it on or set the key until the go-live checklist says so.
- **Deploying this to staging** is a founder step (it needs the Cloudflare login the agent does not have): take a backup first (see Database migrations below), apply the additive D1 migration `0008_ai_proxy`, then deploy.

```powershell
pnpm --filter @notebarn/api exec wrangler d1 migrations apply DB --env staging --remote
pnpm --filter @notebarn/api exec wrangler secret list --env staging   # OPENAI_API_KEY must be listed
pnpm --filter @notebarn/api build:web
pnpm --filter @notebarn/api exec wrangler deploy --env staging
```

- **Lowering a test account's cap** on staging: on the admin page, adjust that person's spent amount to just under their cap (the admin page changes `spent` only). The next call that does not fit is refused with `ai_cap_reached`; set it back afterwards.
- **A reservation that stays `reserved`** after 15 minutes is a call whose outcome was never learned. The next request from that person, or the daily job, charges it at the reserved worst case. To look: `SELECT state, COUNT(*) FROM ai_reservation GROUP BY state;`.
- **The kill switch** (`docs/admin.md`) stops the next hosted call and is audited. It does not reach own-key mode.

## Deploy and roll back

Deploys are manual and run from `apps/api` (no CI deploy exists until F-15, so there are no GitHub Environments or reviewers to configure; the commands below are the process):

```powershell
pnpm --filter @notebarn/api build                       # builds the pages and checks the bundle
pnpm --filter @notebarn/api exec wrangler deploy --env staging
# check staging (below), then, with the founder's approval:
pnpm --filter @notebarn/api exec wrangler deploy --env production
```

After a deploy: open `/health`, sign in on the account page, and watch `wrangler tail --env <env>` for `unhandled_error` lines. Run `pnpm --filter @notebarn/api ops:drift --live <env>` to confirm nothing drifted.

The live check needs a **read-only** token in your own shell (`CLOUDFLARE_API_TOKEN`: Account, Workers Scripts, Read, and `CLOUDFLARE_ACCOUNT_ID`). Clear both with `Remove-Item Env:CLOUDFLARE_API_TOKEN, Env:CLOUDFLARE_ACCOUNT_ID` straight after: while they are set, `wrangler deploy` and `wrangler secret put` use that token instead of your login and fail with "No access to the specified resource". A variable added with `--var` (for example `BILLING_GRACE_SECONDS` for the grace-period tests) shows up as drift until the next plain deploy. First live pass on staging: 2026-11-29.

**Roll back** to the previous version: `wrangler deployments list --env <env>` shows versions, and `wrangler rollback --env <env>` returns to the previous one (or name a version id). A rollback does not undo a database migration: migrations are additive so the old code still runs against the new schema.

## First production deploy

Production is test-mode only: no Razorpay or signing secrets, `RAZORPAY_PLAN_IDS` empty, so the plans page offers nothing to buy. Do these in order, from `main`, in `apps/api`. Secret values go only at the wrangler prompt.

**Done on 2026-11-30** (from `main` at `archive@a2d2b67`, version `fcce06ed` after the first backup test): steps 1 to 9 and a real sign-up. `wrangler secret put` on a Worker that does not exist yet asks whether to create it, and reads the answer from the same input, so type the first secret by hand and pipe the generated ones (`node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))" | wrangler secret put <NAME> --env production`). The first backup was run with the temporary every-two-minutes trigger described above; `backup_ok`, 12,452 bytes, 25 tables. Checked afterwards (founder, 2026-11-30): the live drift pass printed "The deployed Worker matches docs/ops.md", the uptime alert arrived, `/admin` loaded behind Access, and the account data download works.

1. **Queues** (before any deploy, which is refused if a queue is missing): `wrangler queues create notebarn-mail-retry-production` and `wrangler queues create notebarn-mail-events-production`.
2. **Backups bucket** (private): `wrangler r2 bucket create notebarn-backups-production`.
3. **Google client:** in Google Cloud, a web client with the redirect `https://account.example/api/auth/callback/google`.
4. **Secrets** (`wrangler secret put <NAME> --env production`): `BETTER_AUTH_SECRET`, `LOG_HASH_SALT`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `CF_ACCOUNT_ID`, `BACKUP_API_TOKEN` (a token that can export only the production database), `ALERT_EMAIL`. `ADMIN_ACCESS_AUD` waits for step 8.
5. **Migrations:** `wrangler d1 migrations apply DB --remote --env production`.
6. **Deploy:** `pnpm --filter @notebarn/api build` then `wrangler deploy --env production`.
7. **Check:** `https://account.example/health`, then `pnpm --filter @notebarn/api ops:drift --live production` (the read-only token above).
8. **Admin:** add `account.example` with path `admin*` to the Access application, then `secret put ADMIN_ACCESS_AUD --env production` (docs/admin.md).
9. **Mail events:** subscribe `notebarn-mail-events-production` to `message.bounced` and `message.complained` only (dashboard, as for staging).
10. **Uptime:** a `/health` monitor for `account.example` with one test alert, then record it above.
11. **Prove it:** sign up with a real address, check the email and its headers, run a backup now (as for staging) and see the object in the bucket.

## Database migrations

Additive only: a new table, a new column with a default, a new index. Never drop or rename in the same release that stops using it; the "contract" step that removes an old column is a later, separate release with the founder's approval and an export first. For each migration:

1. Generate it (`pnpm --filter @notebarn/api db:generate`) and **read the SQL**.
2. Take a backup: run the backup job (or `wrangler d1 export notebarn-staging --remote --output before.sql`) and note the date.
3. Apply to **staging** (`wrangler d1 migrations apply DB --remote --env staging`) and run the checks.
4. With the founder's approval, apply to **production** (`--env production`), then deploy the Worker that uses it.

## Incidents

Start every incident by reading the log with the request id the person gave you: `wrangler tail --env <env>` (or Workers Logs in the dashboard) and search for the id. Logs hold hashed ids and error names, never content.

| Incident | First steps |
|---|---|
| **Sign-in or account pages down** | `/health`, then the Worker's status in the dashboard, then `wrangler tail` for `unhandled_error`. A bad deploy: roll back. If `BETTER_AUTH_SECRET` changed, everyone was signed out on purpose |
| **Webhook failures** (plans not switching on, no receipts) | `wrangler tail` for `webhook_event` lines and their outcomes. Razorpay (test mode) dashboard, Settings, Webhooks, the endpoint's delivery log: resend a failed delivery; replays are safe (event ids are stored once). A signature failure means the secret differs between Razorpay and `RAZORPAY_WEBHOOK_SECRET` |
| **Emails not arriving or bouncing** | `wrangler tail` for `mail` lines (`sent`, `failed`, `suppressed`), the Cloudflare Email Service dashboard, and `mail_suppression` for a bounced address. Sender: `MAIL_FROM` on the onboarded domain |
| **Runaway hosted-AI spend** | **Use the kill switch first** (`docs/admin.md`: AI controls, switch hosted AI off, with a reason). Then the OpenAI usage page, then the ledger by person (`ai_usage_ledger`; `ai_reservation` shows calls still held), then block the person if it is one account. Rotate `OPENAI_API_KEY` if it may have leaked. The OpenAI spend limit is the backstop. The switch takes effect on the next call; own-key use is not touched |
| **A backup failed** | The alert says the stage. Check `wrangler tail` for `backup_failed`, the token and account id secrets, and that the bucket exists. Run a backup by hand (above). Earlier backups are untouched |
| **Bad data or a bad migration** | Stop writing if you can. Time Travel to a time before it (in place) or restore from an export (above) |
| **Suspected leaked secret** | Rotate it now (the Secrets table), starting with `BETTER_AUTH_SECRET` or the Razorpay keys if those are involved. Never paste a secret into a chat or an issue |

## Reading cost

- **Cloudflare:** the dashboard's Billing and usage pages show Workers requests and CPU, D1 rows read and written and storage, R2 storage and operations, and Email Service sends. Check once a month.
- **OpenAI** (from Phase 6): the usage page, against the spend limit above.
- **Razorpay:** fees appear in the dashboard's settlement reports.
- The fixed costs and break-even are in `docs/pricing.md`.

## Contacts and accounts

Cloudflare (account owner: founder), Razorpay (test mode only for now), Google Cloud (OAuth client), the outside uptime service (when chosen, F-13), OpenAI (from Phase 6). Logins and keys are not written here.
