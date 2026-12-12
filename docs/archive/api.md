> **ARCHIVED, NOT USED (2026-12-09).** Notebarn is open source and **nothing is paid** (`docs/adr/0010-open-source.md`). It runs no server for the app and has no accounts, plans or hosted AI. This document describes the hosted API (Cloudflare Worker, D1 database and routes). That code was removed in stage O1 and is recoverable from the tag `archive/hosted-api`. Kept as a record of the decisions; do not follow it as instructions. Moved from `docs/api.md`.

# API (`apps/api`)

> **Descoped on 2026-12-09 (`docs/adr/0010-open-source.md`):** nothing is paid, so this hosted part of Notebarn (accounts, billing, hosted AI, the admin panel or the API) is removed in stage O1 (see `docs/open-source-tracker.md`). Kept only as a historical record; do not build from it.

The Notebarn API runs on Cloudflare Workers with Hono, Zod and Drizzle (D1). It is the only server code the desktop app talks to, and it only exists for accounts, billing, the entitlement token and hosted AI (no sync or storage; ADR 0009 and ADR 0010). The free app never calls it: a signed-out app makes no request to our servers.

Status: Phase 5, prompt 5.1. This prompt builds the foundation (pipeline, schema, environments). Accounts (5.2) and email (5.3) are built; billing (5.11), admin (5.13) and the hosted AI proxy (Phase 6) add routes on top. The sync (5.6) and blob (5.8) routes were dropped.

## Layout

```text
apps/api/
  wrangler.jsonc          environments, bindings, rate limits (no secrets, no account id)
  drizzle.config.ts       drizzle-kit: generates SQL into ./drizzle
  drizzle/                migrations, numbered 0000_...; applied by Wrangler
  src/
    index.ts              exports the app and the daily scheduled job
    account/              data registry, account deletion, data export (docs/account-data.md)
    app.ts                createApp(): the middleware order and error handlers
    env.ts                Bindings and request variables
    errors.ts             ApiError and the closed list of error specs
    rate-limits.ts        rate-limit groups
    db/schema.ts          D1 schema (Drizzle)
    middleware/           request-id, logger, cors, rate-limit
    lib/                  hash, uuid, client-ip, validate
    routes/               health, version
  scripts/grant-entitlement.ts
  test/workers/           run in the Workers runtime (workerd) with real D1 and rate limiting
  test/node/              config and script checks, run in Node
packages/core/src/api/    the shared contract: Zod schemas, types, JSON fixtures
apps/desktop/src-tauri/src/api_client/   Rust client skeleton (no routes yet)
```

## Environments

| | local | staging | production |
|---|---|---|---|
| How | `pnpm --filter @notebarn/api dev` (port 8787) | `wrangler deploy --env staging` | `wrangler deploy --env production` |
| Worker name | `notebarn-api` | `notebarn-api-staging` | `notebarn-api-production` |
| D1 database | `notebarn-local` (Wrangler's local copy in `.wrangler/`) | `notebarn-staging` | `notebarn-prod` |
| Rate-limit namespaces | 1001 | 2001 | 3001 |
| Hostname | `localhost:8787` | `account-staging.example` | `account.example` |

Bindings are not inherited between environments, so `wrangler.jsonc` repeats each one. The staging and production D1 databases were created by the founder (F-14) and their ids are in the file (identifiers, not secrets).

One host per environment serves the account pages, `/api/auth` and the `/v1` routes, through a Worker custom domain (`routes` in `wrangler.jsonc`). It must equal `AUTH_BASE_URL`, and Google's redirect URI is `<AUTH_BASE_URL>/api/auth/callback/google`. The desktop app uses the same origin as its API address (`NOTEBARN_API_BASE_URL` at build time). The `notebarn.in` zone must be in the same Cloudflare account for the custom domain to be created.

### Variables and secrets

| Name | Kind | Where | Purpose |
|---|---|---|---|
| `ENVIRONMENT` | var | `wrangler.jsonc` | `local`, `staging` or `production` |
| `BUILD_COMMIT` | var | `wrangler.jsonc`, overridden at deploy | commit shown by `/v1/version` |
| `CORS_ALLOWED_ORIGINS` | var | `wrangler.jsonc` | exact browser origins allowed; empty means none |
| `LOG_HASH_SALT` | **secret** | `.dev.vars` locally, `wrangler secret put` elsewhere | salts the hashes in logs, rate-limit keys and the address labels in `mail_message` (do not change it once emails have been sent; see `docs/account-data.md`) |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | **secret** | `.dev.vars` locally, `wrangler secret put` elsewhere | Razorpay **test** keys and the webhook secret (5.11). Billing is switched off for any key id that does not start `rzp_test_`. See `docs/billing.md` |
| `ENTITLEMENT_SIGNING_KEY` | **secret** | same | Ed25519 private key that signs entitlement tokens (5.11). Made with `tools/make-entitlement-key.mjs`; the agent never sees it |
| `RAZORPAY_PLAN_IDS`, `ENTITLEMENT_KID` | var | `wrangler.jsonc` | the six Razorpay test plan ids as JSON, and the id of the signing key (5.11). Not secrets |
| `BILLING_GRACE_SECONDS` | var, optional | `--var` at deploy, `.dev.vars` locally | shortens the 7-day billing grace period in local and staging; production ignores it |
| `DELETION_GRACE_SECONDS` | var, optional | `--var` at deploy, `.dev.vars` locally | shortens the 7-day account-deletion grace period in local and staging; production ignores it |

Copy `apps/api/.dev.vars.example` to `apps/api/.dev.vars` for local work (gitignored). Set a secret in an environment with `pnpm --filter @notebarn/api exec wrangler secret put LOG_HASH_SALT --env staging`. Without `LOG_HASH_SALT`, logs carry no user or workspace ids and rate-limit keys use a fixed, non-secret salt.

## Run it locally

```sh
pnpm install
pnpm --filter @notebarn/api db:migrate:local   # applies drizzle/ to the local D1
pnpm --filter @notebarn/api dev                # http://localhost:8787
curl -i localhost:8787/health
curl -i localhost:8787/v1/version
```

Give a local test user a paid plan until billing exists:

```sh
pnpm --filter @notebarn/api grant:entitlement --env local --user <user id> --plan ai_plus --days 30
```

The script works on `local` and `staging` only and refuses `production` (exit code 2). Staging defaults are in the script and are replaced by the plan table in 5.11. The script's plan names and limits (`pro`, `team`, sync and storage fields) come from the old sync plan and do not match the AI plans in `docs/pricing.md`; 5.11 replaces them.

## Request pipeline

Order is fixed in `createApp()`:

1. **Request id.** Accepts a valid incoming `x-request-id` (8 to 64 characters of `A-Z a-z 0-9 . _ -`), otherwise generates a UUIDv7. Echoed in the response header and in every error body.
2. **Log line.** One JSON line per request, written after the response so it sees the final status.
3. **CORS.** Exact-origin allow-list from `CORS_ALLOWED_ORIGINS`. The desktop app calls from Rust and needs no CORS. A preflight is answered here and does not reach the rate limiter, which keeps a 429 readable by the account pages.
4. **Rate limit.** See below.
5. **Body size limit.** 1 MiB (`MAX_BODY_BYTES`). Files never go through the Worker.
6. **Routes.** Read JSON bodies with `parseJsonBody(c, schema)`.

### Error envelope

Every non-2xx response:

```json
{ "error": { "code": "snake_case_code", "message": "Plain sentence saying what happened and what to do next.", "requestId": "..." } }
```

The codes are a closed list. The list lives in `packages/core/src/api/envelope.ts` (so the desktop can share it); `src/errors.ts` must give each one a status and a message, and the compiler enforces it. Clients must treat a code they do not know as a generic failure.

| Code | Status | Used for |
|---|---|---|
| `bad_request` | 400 | body is not JSON, or HTTP-level 400 |
| `validation_failed` | 400 | JSON of the wrong shape; the message names fields, never values |
| `unauthorized` | 401 | not signed in (5.2) |
| `forbidden` | 403 | signed in but not allowed (5.2); a wrong second-factor code (5.9) |
| `fresh_sign_in_required` | 403 | the action needs a sign-in from the last 5 minutes (5.9: deleting an account) |
| `conflict` | 409 | the request clashes with what is on the account: a second plan while one is live, a plan change that cannot be made (5.11) |
| `not_found` | 404 | no such route, or no plan to change |
| `payload_too_large` | 413 | body over the limit |
| `rate_limited` | 429 | over the rate limit; carries `Retry-After` |
| `ai_plan_required` | 403 | hosted AI needs a hosted plan that is paid up or in its grace (6.2) |
| `ai_not_allowed` | 403 | the AI kill switch is off, this person is blocked, or the switch could not be read (6.2) |
| `ai_cap_reached` | 403 | this month's hosted allowance is used; the message names the reset day (6.2) |
| `ai_unavailable` | 503 | `OPENAI_API_KEY` is not set in this environment (6.2) |
| `ai_timeout` | 504 | OpenAI did not answer in time; nothing is charged (6.2) |
| `ai_rate_limited` | 429 | OpenAI asked us to slow down; nothing is charged; `Retry-After: 30` (6.2) |
| `ai_provider_unavailable` | 502 | OpenAI answered 4xx or 5xx or could not be reached; nothing is charged (6.2) |
| `billing_unavailable` | 503 | payments are off or Razorpay cannot be reached (5.11): no live key is ever used, and nothing else is affected |
| `internal_error` | 500 | anything unhandled; no internals in the reply |

To add a code, add it to `API_ERROR_CODES`, then add its entry to `ERROR_SPECS`, a fixture if its shape is new, and a row here.

### Logging rules

A log line holds: time, level, request id, environment, method, **route pattern** (for example `/v1/pages/:id`, never the real path), status, duration, and the **hashed** user and workspace ids when known. It never holds a request or response body, a query string, any header, a token, an email address or anything a user wrote. Unhandled errors log the error name and the stack frames, never the message (a message can echo input). A test sends markers in the body, query and `Authorization` header and fails if any appears in a log line.

### Rate limits

Every public route passes through the Workers rate-limiting binding. The key is the signed-in user when there is one, otherwise the client network: an IPv4 address, or the /64 prefix of an IPv6 address (one device or household owns a whole /64, so per-address limits could be dodged). Keys are SHA-256 hashed before they reach the limiter. A request with no readable address shares one bucket, so the limiter stays on rather than opening up.

- The limit and period are set per environment in `wrangler.jsonc` (`ratelimits`). Today: `RL_PUBLIC`, 100 requests per 60 seconds in all three environments.
- `period` in `src/rate-limits.ts` feeds `Retry-After`; a test checks it matches `wrangler.jsonc`.
- Each environment and group has its own namespace id, so counters never mix.
- Cloudflare counts per location and the figure is approximate by design. These limits stop abuse; they are not a billing meter.
- Better Auth's own limiter is switched on for auth routes in 5.2, in addition to this one.

To limit a new route group: add it to `RATE_LIMIT_GROUPS`, add the binding to all three environments in `wrangler.jsonc` with its own namespace ids, and mount `rateLimit('<group>')` on the group's routes.

### Health and version

- `GET /health` answers `{ "status": "ok" }` and touches no database. Use it for uptime checks.
- `GET /v1/version` answers `{ commit, schemaMigration, environment }`. `schemaMigration` is the newest entry in Wrangler's `d1_migrations` table, or `null` before the first migration. No secrets, no user data.

## Database

Schema: `src/db/schema.ts` (Drizzle). Tables in 5.1: `workspace`, `device`, `entitlement`, `audit_event`. Better Auth's tables arrived in 5.2, the mail tables in 5.3 and `account_deletion` and `account_export` in 5.9 (migration `0003_account_data.sql`, which only adds tables). Billing (5.11) adds `0004_ai_plans.sql` (new `entitlement` columns), `0005_billing_tables.sql` (`subscription`, `billing_event`, `payment`, `student_verification`, `billing_profile`, `ai_usage_period`, `ai_usage_ledger`) and `0006_subscription_change.sql`; all only add. The old `entitlement` sync and storage columns stay, unread (`docs/billing.md`). **Every new table needs an entry in the account data registry** (`src/account/registry.ts`): a test fails without one. Every table has an explicit primary key and `created_at`; times are Unix milliseconds.

Migration workflow (drizzle-kit **generates** SQL, Wrangler **applies** it):

1. Change `src/db/schema.ts`.
2. `pnpm --filter @notebarn/api db:generate` writes `drizzle/NNNN_name.sql` and updates `drizzle/meta/`. Read the SQL. Commit it with the schema change.
3. `pnpm --filter @notebarn/api db:migrate:local` applies it locally.
4. Staging, then production: `pnpm --filter @notebarn/api exec wrangler d1 migrations apply DB --remote --env staging`, check, then `--env production`. Production needs a backup first and the founder's approval (full procedure in `docs/ops.md`, written in 5.14).

Migrations only go forward. To undo one, write a new migration. CI runs `drizzle-kit check` and fails if `schema.ts` has a change with no migration.

## Account deletion, export and the daily job (5.9)

Routes (all JSON; the browser calls are same-origin only, and the rate limit is the `account` group, with the stricter `auth` group on the ones that take a code or send email):

| Route | Needs | Does |
|---|---|---|
| `GET /v1/account` | session | also reports `deletion`: `{ "state": "none" }` or `{ "state": "scheduled", "executeAfter": <ms> }` |
| `GET /v1/account/deletion` | session | the deletion state, whether the sign-in is fresh, and whether a second-factor code is needed |
| `POST /v1/account/deletion` | session from the last 5 minutes, the typed address, a 2FA code if 2FA is on | schedules deletion after the grace period and emails the cancel link |
| `POST /v1/account/deletion/cancel` | session | cancels a waiting deletion |
| `POST /v1/deletion/cancel` | the one-use token from the email | cancels a waiting deletion; no sign-in |
| `POST /v1/account/export` | session | emails a download link (7 days, three a day) |
| `POST /v1/account/export/download` | session of the account the link was made for, the token | returns `notebarn-account-<date>.json` |

The Worker's `scheduled` handler (`src/index.ts`) runs `runScheduled`: due deletions, then the removal of expired export links and of any mail row an interrupted deletion notice left. The Cron Trigger is declared in `wrangler.jsonc` for staging and production (`17 3 * * *`, 03:17 UTC), not for local. Everything about what is stored, deleted, kept and exported is in `docs/account-data.md`.

## Billing routes (5.11)

Details, states and the plan-change rule are in `docs/billing.md`. All `/v1/billing/*` and `/v1/entitlement/*` routes need a session and are limited per user; billing routes also need a Razorpay **test** key. POSTs refuse a request from another site.

| Route | Purpose |
|---|---|
| `GET /v1/billing/plans` | the plans with prices, what this person has, the student state, and whether each plan can be bought here |
| `POST /v1/billing/checkout` | starts (or returns) the pending subscription for a plan and interval |
| `POST /v1/billing/checkout/verify` | checks the payment signature before the page says it worked |
| `POST /v1/billing/cancel`, `/change-plan` | cancel at the end of the period (no undo), change plan at the next renewal |
| `GET /v1/billing/payment-method` | Razorpay's page for fixing a failed payment method |
| `POST /v1/billing/student/start`, `/confirm` | the student check |
| `POST /v1/entitlement/token` | a signed token for this computer, or `{ plan: "free", token: null }` |
| `POST /webhooks/razorpay` | Razorpay's events: raw-body HMAC, idempotent by event id |

Pages: `/plans` and `/checkout` (the only page that allows Razorpay's script).

## Hosted AI routes (6.2)

Both need a desktop session. The order of checks, the money rules and the errors are in `docs/ai.md`.

| Route | Purpose |
|---|---|
| `POST /v1/ai/complete` | one hosted AI call: `{ requestId, feature, model, messages, schema? }` in, `{ text, model, finishReason, inputTokens, outputTokens, usage }` out. Per minute through `RL_AI` (20), per day by counting reservations in D1 (300) |
| `GET /v1/ai/usage` | `{ percentUsed, resetsAt, plan }`: a whole percent and the day the month starts again, never money or tokens |

The shapes are in `packages/core/src/api/ai.ts`. The route never stores or logs a message or an answer.

## Admin routes (5.13)

Everything under `/admin` is behind Cloudflare Access and a token check in the Worker; with `ACCESS_TEAM_DOMAIN` or `ADMIN_ACCESS_AUD` unset it answers 404. Details, the founder setup and the list of actions are in `docs/admin.md`. The admin page is `/admin`, its script `/admin/assets/admin.js`, and its API `/admin/api/*` (session, search, accounts, students/queue, audit, ai, and the audited POST actions). Responses are strict: a field that is not on the list in `packages/core/src/api/admin.ts` is an error.

## Operations (5.14)

The daily Cron Trigger (03:17 UTC) also runs the hosted-AI spend alarm and then the D1 backup to R2 (`apps/api/src/ops/`). The environments table, secrets and their rotation, the backup and restore drill, uptime, deploys and incidents are in `docs/ops.md`. `pnpm --filter @notebarn/api ops:drift` checks that the table matches `wrangler.jsonc` (and, with `--live <env>`, what is deployed); `pnpm --filter @notebarn/api restore:d1` loads a backup into a new scratch database.

## Add a route

1. Put the request and response schemas in `packages/core/src/api/` and export them.
2. Write the route in `src/routes/<name>.ts` as a `new Hono<AppEnv>()` and mount it in `createApp()`.
3. Read bodies with `parseJsonBody`. Throw `ApiError` for failures.
4. Add worker tests in `test/workers/`. Add a fixture and a Rust test if the desktop reads it.
5. Mount the right `rateLimit(...)` group.

## Tests

`pnpm --filter @notebarn/api test` runs two Vitest projects:

- **workers**: the real Worker in the Workers runtime (workerd) through `@cloudflare/vitest-plugin`, with real D1 and the real rate-limit binding. Covers request ids, the envelope for 404, 413, 429 and an unhandled error, validation, CORS, log contents, the IPv6 /64 grouping, and a D1 migration round trip (the tables and columns in the database match `schema.ts`; applying twice changes nothing).
- **node**: `wrangler.jsonc` checks (three separate environments, no account id, no secret as a var, limits match the code) and the entitlement script.

The workers project runs its files one at a time (`fileParallelism: false`). Starting several workerd runtimes together sometimes exceeded vitest's fixed 90 second runner start timeout on the Windows development machine (`Timeout starting cloudflare-pool runner`, about 2 failures in 5 runs); one at a time gave 5 passes in 5 at 15 to 19 seconds.

The desktop contract test is in `apps/desktop/src-tauri/tests/api_client_tests.rs`. It reads the same JSON fixtures as `packages/core/src/api/api.test.ts`.

## Deploy

Deploys are manual until the founder creates a GitHub Environment and a scoped Cloudflare API token (F-15).

```sh
# once per environment (done for staging and production, F-14): create the database, copy its id into wrangler.jsonc
pnpm --filter @notebarn/api exec wrangler d1 create notebarn-staging
pnpm --filter @notebarn/api exec wrangler secret put LOG_HASH_SALT --env staging
pnpm --filter @notebarn/api exec wrangler d1 migrations apply DB --remote --env staging

# each deploy (the account pages must be built first)
pnpm --filter @notebarn/api build:web
pnpm --filter @notebarn/api exec wrangler deploy --env staging --var BUILD_COMMIT:$(git rev-parse HEAD)
curl https://<staging host>/v1/version
```

`wrangler deploy --dry-run --env <env>` builds without deploying; CI runs it for both environments.

## Dependencies

Checked on 2026-11-22. All exact pins, all committed in `pnpm-lock.yaml`.

| Package | Version | Licence | Maintenance | Why |
|---|---|---|---|---|
| `hono` | 4.13.19 | MIT | active | router and middleware. 4.13.20 was published hours before and is inside the repo's `minimumReleaseAge` window, so the previous release is pinned |
| `zod` | 4.6.7 | MIT | active | request validation and the shared contract |
| `drizzle-orm` | 0.45.4 | Apache-2.0 | active | D1 access |
| `drizzle-kit` (dev) | 0.31.11 | MIT | active | generates migrations |
| `wrangler` (dev) | 4.166.0 | MIT OR Apache-2.0 | active | local dev, D1 migrations, deploys |
| `@cloudflare/vitest-plugin` (dev) | 1.9.0 | MIT | active | runs tests in the Workers runtime; supports vitest 4 and 5 |

`@cloudflare/vitest-pool-workers` (the tool the Phase 5 audit named) is deprecated and renamed to `@cloudflare/vitest-plugin`, which supports the repo's vitest 5.1.0, so no second vitest is needed. Wrangler's `workerd` install script is not run (`workerd: false` in `pnpm-workspace.yaml`); Wrangler and the tests work without it.
