# Phase 5 — Accounts and billing (coding-agent prompts)

> **Descoped on 2026-12-09 (`docs/adr/0010-open-source.md`):** nothing is paid, so this hosted part of Notebarn (accounts, billing, hosted AI, the admin panel or the API) is removed in stage O1 (see `docs/open-source-tracker.md`). Kept only as a historical record; do not build from it.

> **Scope change of 2026-11-23 (ADR 0009 and ADR 0010).** This file was "Phase 5 — Sync, accounts, billing". The app is now **free and fully offline with no account**. **AI is the only paid feature**, and free users get no AI at all. There is **no online sync, blob sync, encrypted workspace, team or collaboration**. Prompts 5.1 to 5.3 (Stage A) are done and unchanged below. Prompts 5.4 to 5.8 and 5.10 are **Descoped**, 5.12 **moved to Phase 9 (prompt 9.4)**, and 5.9, 5.11, 5.13, 5.14 and 5.15 are **rewritten** for accounts, AI plans and operations. The outline is `prompts/07-phases-5-to-9-outline.md` (section "Phase 5: Accounts and billing (remaining work)"); plans and numbers are in `docs/pricing.md`.

**Goal:** a person can buy an AI plan, the server knows their plan, the desktop can prove it offline, and the founder can run and support the service safely. The free app keeps working fully offline with no account and never calls our servers.

**Source:** the Phase 5 section of `prompts/04-phases-4-to-10.md` as reconciled on 2026-11-22 (`docs/phase-5-audit.md`, contradiction IDs `C-n.m`), re-scoped on 2026-11-23 by the outline above. Founder prerequisites are `F-n` and proposals `P-n` in the audit and the tracker. Every requirement and acceptance criterion is tracked in `docs/phase-5-tracker.md` (IDs `5.N-REQ-nn`, `5.N-ACC-nn`). Requirements below are numbered **R1, R2, ...** and acceptance criteria **A1, A2, ...** in the same order as the tracker rows.

**Stages**

| Stage | Prompts | State |
|---|---|---|
| A | 5.1 API foundation, 5.2 accounts, 5.3 email | Done (merged; two rows still open in the tracker) |
| B, C | 5.4 to 5.7 (sync protocol, local foundation, hub, client) | **Descoped** (ADR 0009) |
| D | 5.9 Account deletion and server data export | Rewritten. 5.8 (blob sync) and 5.10 (encrypted workspaces) are **Descoped** (ADR 0010) |
| E | 5.11 Billing for the AI plans and the signed entitlement token | Rewritten. 5.12 (updater) **moved to Phase 9, prompt 9.4** |
| F | 5.13 Admin with the AI kill switch, 5.14 Operations with the AI spend alarm | Rewritten |
| Wrap-up | 5.15 Phase 5 exit check | Rewritten, not a stage |

**Before you start**

- **Stop and tell the founder** if any of these is not true: Stage A (5.1 to 5.3) and the reset to Stage A are merged; `docs/pricing.md`, `docs/decisions/0009-no-online-sync-hosted-ai-only.md`, `docs/decisions/0010-free-offline-app-ai-only-paid.md` and `prompts/07-phases-5-to-9-outline.md` are on `main`; AGENTS.md rules 7 and 8 are on `main`. For 5.11 also: a Razorpay account in **test mode** exists (F-10) and an entitlement signing key exists (F-20). For 5.13: a Cloudflare Access team exists (F-16).
- **Founder gate before Phase 6 starts:** a monthly spend limit is set in the OpenAI dashboard and written in the tracker (F-19).
- The Stage A prompts below are history: they describe what was built, and some of their wording (sync-enabled entitlements, "Sign in to sync" copy, Durable Object and R2 placeholders) predates the scope change. Do not re-run them. The rewritten prompts say what changes in the code.
- Decisions the founder may still change are listed under "Proposed changes for founder decision" at the end. Each prompt says which default it implements. If the founder changed one, apply the change and note it in the tracker.

**Conventions for every prompt**

- Start: `git switch main && git pull --ff-only && git switch -c <branch>`. Branch names are `phase-5/<topic>`. If plain `git pull` or `git push` fails with an SSL error, use `git -c http.sslBackend=schannel ...` and confirm with `gh`.
- Read `AGENTS.md`, `docs/02-tech-stack.md`, `docs/03-design-system.md`, `docs/pricing.md`, `docs/decisions/0009-no-online-sync-hosted-ai-only.md`, `docs/decisions/0010-free-offline-app-ai-only-paid.md`, `docs/api.md`, `docs/auth.md`, `docs/phase-5-audit.md` and `docs/phase-5-tracker.md`.
- Finish: small Conventional Commits, `git push -u origin <branch>`, print the PR link, **do not merge**. Never force-push. Never commit `.env`, `.dev.vars` or any key.
- **Refresh rule:** before running each prompt, ask the agent: "Read the current repo and tell me whether this prompt still matches the code. List corrections before you start." Apply corrections, then run.
- **Plan first** for any prompt that touches more than 2 files: write a short plan in the pull request description, then implement.
- **Tracker discipline:** update `docs/phase-5-tracker.md` in the same pull request. A row may say **Verified** only if the evidence column names a test that exists and passes, or a dated manual record with who ran it, on which OS and against which environment (local, staging, production). "Built" is not "Verified". Anything that needs a Mac, a real payment (test mode counts as a recorded staging run, not as live) or a deployed environment stays **In progress** until that run is recorded.
- Commit scopes allowed by `commitlint.config.mjs`: `api`, `auth`, `sync`, `billing`, `desktop`, `db`, `core`, `ui`, `docs`, `ci`, `deps`, `prompts`. Do not invent others (`ops`, `admin`, `updater`, `mail` are not allowed: use `api`, `ci` or `desktop`). Do not use `sync`: nothing in this phase syncs.
- **Local-first (AGENTS 1):** the free app works fully offline with no account. **The free app, and a signed-out app, never call our servers**: no sign-in check, no entitlement refresh, no update check, no ping. Only a signed-in person who asks (sign in, buy, manage billing, delete the account, refresh the plan) causes a request. Accounts and billing are additions; they never gate reading, editing, searching, exporting or backing up local data.
- **AI needs a paid plan (AGENTS 7 and 8):** no AI feature ships in this phase. The code in this phase only decides whether AI *may* run (the signed entitlement token, the kill switch) so Phase 6 can call it. Local embeddings and local semantic search are not AI for this rule. A lapsed, missing, expired or foreign-device token means AI is off and nothing else changes.
- **Money:** Razorpay in **test mode only** until the legal pages exist (Phase 9). Billing code refuses live keys (a `rzp_live_` key id fails at start-up with a clear error and a test proves it). **No GST invoicing yet**: prices in `docs/pricing.md` are what the user pays; keep a nullable GSTIN field for later and collect nothing.
- **Privacy (AGENTS 3):** no analytics, telemetry or trackers. Server logs carry request ids, route, status, timing and hashed ids, never content, email addresses, tokens or webhook bodies. Third-party scripts on web pages only as approved in P-9 (Razorpay Checkout on the checkout page only).
- **Network from the desktop goes through Rust** (`reqwest`, rustls). The webview CSP (`connect-src 'self' ipc: http://ipc.localhost`) is not loosened (C-0.6).
- **No data loss (AGENTS 2):** D1 migrations are a separate series in `apps/api/drizzle/` and are **additive only** (add tables and columns, never drop or rewrite a column in this phase). Desktop migrations (numbered from 17) are not expected in this phase; if one is needed, it backs up first. Never hard-delete user data without confirmation. Deleting a person's *account* never touches their local library.
- **Honesty in UI (AGENTS 6):** plan and billing states say exactly what is known ("Your AI Plus plan ends on 12 Dec", "Couldn't reach Notebarn. Your library is unaffected."), never a plan the server has not confirmed.
- Accessibility floor (AGENTS 5, `docs/03-design-system.md`) applies to the desktop UI and to the web pages opened in the system browser: keyboard path, visible 2 px focus, 4.5:1 text, 3:1 UI boundaries, `prefers-reduced-motion`, semantic HTML, sentence-case copy through the message catalog. Do not add another always-present `role="status"` region to the app shell (existing tests use `getByRole('status')` in strict mode).
- Run the browser tests with one worker: `pnpm --filter desktop exec playwright test --workers=1`. Discard regenerated `docs/screenshots/*`; in `packages/core/src/generated/types.ts` keep only the hunks for types you changed.
- Real-app runs use a throwaway library: set `NOTEBARN_DATA_DIR` to an empty folder first. Server runs use the **staging** environment and Razorpay **test mode**, never production data.
- Dependencies: state why, licence, maintenance status, and pin the exact version. Do not add `razorpay` (use `fetch` and Web Crypto) or `k6` (AGPL).
- Secrets: Wrangler secrets per environment and `.dev.vars` locally; keep `.env.example` current with every new variable name. If a value the prompt needs is missing (F-n), stop and ask; do not invent it.
- **Sync-ready columns stay** (UUIDv7 ids, `workspace_id`, `hlc`, `deleted_at`) on every new desktop table in later phases. Do not add a sync feature, a Durable Object, an R2 blob or snapshot store, or a `sync_enabled` flag to anything new.

---

# Stage A — API, accounts and email

Items 1 to 3 of the outline. Stage A ends with a Worker running locally and on staging, a user who can create an account, verify it, sign in from the desktop through the system browser, see their devices and revoke one, and email that goes out through an interface.

## Prompt 5.1 — API foundation on Workers

> **Superseded in part (2026-11-23, ADR 0009 and 0010).** Entitlements are no longer "sync is paid" (`sync_enabled`, storage and history limits); the only paid feature is AI, handled in 5.11. The R2 and Durable Object bindings it mentions are not needed for sync. The `workspace` table stays until a Phase 9 contract migration (P-21). This prompt is history: do not re-run it.

Branch: `phase-5/api-foundation`

```text
GOAL
Create `apps/api`: a Hono and Zod API on Cloudflare Workers with local, staging and production environments, a D1 schema with drizzle-kit migrations, structured logging, one error envelope, rate limiting and request ids, built so later prompts only add routes.

CONTEXT FROM THE AUDIT
- `apps/api/` holds only `.gitkeep`; `pnpm-workspace.yaml` already includes `apps/*`. (C-1.1)
- drizzle-kit generates SQL; Wrangler applies it per environment. (C-1.2)
- Staging is needed in Stage C, before outline item 13 in Stage E. (C-0.9)
- Sync is paid but billing comes later: an entitlement record is granted by hand until 5.11. (C-0.8)
- `@cloudflare/vitest-pool-workers` 0.23.0 peers on vitest ^4.1; the repo uses vitest 5.1.0. (C-1.4, R-3)
- Nothing in CI builds `apps/api`. (C-0.10)

REQUIREMENTS
R1  Package `apps/api` (`@notebarn/api`, private, ESM, TypeScript strict) with exact pinned versions: `hono` (MIT), `zod` (MIT), `drizzle-orm` (Apache-2.0), dev `drizzle-kit` (MIT) and `wrangler` (MIT OR Apache-2.0). Record licence and maintenance for each in the pull request and in `docs/api.md`. Scripts: `dev`, `build`, `typecheck`, `lint`, `test`, `db:generate`, `db:migrate:local`. Turbo picks it up.
R2  `wrangler.jsonc` with a top-level local config and `env.staging` and `env.production`: D1 binding `DB` (`notebarn-staging`, `notebarn-prod`), placeholders for R2 and Durable Object bindings added by later prompts, `compatibility_date` pinned, `observability` (Workers Logs) on, custom domains from F-4 left as commented placeholders until the founder confirms them. Local dev uses Wrangler's local D1. No account id or token in the file.
R3  D1 schema in `apps/api/src/db/schema.ts` (Drizzle) and migrations generated into `apps/api/drizzle/` (numbered `0000_...`). This prompt creates `workspace` (id, owner user id, name, created_at, deleted_at), `device` (id, user id, name, platform, created_at, last_seen_at, revoked_at), `entitlement` (user id, plan, sync_enabled, storage_limit_bytes, history_days, ai_credits, source `manual | razorpay`, updated_at) and `audit_event` (id, actor, action, target, at, request_id, details JSON without user content). Better Auth's own tables arrive in 5.2. Every table has created_at and an explicit primary key. A script grants a manual entitlement on local and staging only and refuses on production.
R4  Request pipeline (Hono middleware, in this order): request id (accept a valid incoming `x-request-id`, else generate UUIDv7, echo it in the response); structured JSON log line per request (time, request id, route pattern, method, status, duration, hashed user and workspace id when known; never body, query values, headers with tokens, or user content); CORS allow-list from environment (the `account.` host only; the desktop calls from Rust and needs no CORS); body size limit; Zod validation with a shared helper.
R5  One error envelope for every non-2xx: `{ "error": { "code": "snake_case_code", "message": "Plain sentence saying what happened and what to do next.", "requestId": "..." } }`. Codes are a closed list in `apps/api/src/errors.ts`. Unhandled errors log the stack with the request id and return `internal_error` without internals. The same type is exported to `packages/core` for the desktop.
R6  Rate limiting on every public route through the Workers rate-limiting binding, keyed by route group and by hashed client IP (IPv6 by /64 prefix) or user id when signed in; limits in one config file; 429 uses the envelope and `Retry-After`. Document how limits differ per environment.
R7  Health and version: `GET /health` (no database call, for uptime checks) and `GET /v1/version` (build commit, schema migration id, environment). No secrets, no user data.
R8  Shared contract in `packages/core/src/api/`: Zod schemas and TypeScript types for the envelope, version and every route added later, so the Worker, the account pages and the desktop (through generated or hand-written Rust structs with a contract test) agree. The Rust side gets an `api_client` module skeleton (base URL per environment from build config, timeouts, request id, envelope parsing) with no route yet.
R9  Tests: Worker tests that run the real Worker locally (prefer `@cloudflare/vitest-pool-workers`; if its vitest peer range cannot be met, run `wrangler dev` with `unstable_dev` or Miniflare from a separate vitest 4 project inside `apps/api`, and explain the choice), covering request id, envelope, validation, rate limit, CORS, health and a D1 migration round-trip; a Rust contract test that parses envelope fixtures.
R10 CI: add a Linux job to `ci.yml` for `apps/api` (install, typecheck, lint, test, `drizzle-kit check`). No deploy job yet; deploys stay manual and are documented. If the founder has created the GitHub Environment and API token (F-15), add a manual `workflow_dispatch` deploy to staging with required reviewers; otherwise leave a documented manual command.
R11 Docs: `docs/api.md` (layout, environments, how to run locally, how to add a route, error codes, logging rules, rate limits, migration workflow, deploy steps per environment); update `.env.example` with every variable name this prompt adds; update `docs/02-tech-stack.md` only where a decision changed.

COMMITS
- `feat(api): scaffold workers api with hono, zod and wrangler environments`
- `feat(api): add d1 schema and drizzle migrations for workspaces, devices and entitlements`
- `feat(api): add request ids, structured logs, error envelope and rate limits`
- `feat(core): add shared api contract types`
- `feat(desktop): add rust api client skeleton with envelope parsing`
- `test(api): add worker pipeline and migration tests`
- `ci(api): build and test the api on pull requests`
- `docs(api): document the api foundation`

ACCEPTANCE
A1  `pnpm --filter @notebarn/api dev` serves `/health` and `/v1/version` locally; the same build deploys to staging and answers there (founder-run deploy or CI deploy, recorded with the URL and date).   [outline item 1]
A2  Local, staging and production are separate Wrangler environments with separate D1 databases; migrations apply to local and staging from the same files.
A3  Every error response, including 404, 429 and an unhandled throw, uses the envelope and carries the request id that also appears in the log line.
A4  A log line never contains a request body, a token or user content (a test sends a body with a marker string and asserts it is absent from logs).
A5  Rate limits return 429 with `Retry-After` and are covered by tests.
A6  The app with no account makes zero requests to the API (a desktop test with the network observed shows none).
```

### Pause and verify (Prompt 5.1)
- [ ] `pnpm --filter @notebarn/api typecheck && pnpm --filter @notebarn/api test`.
- [ ] `pnpm --filter @notebarn/api dev`, then `curl -i localhost:8787/health` and a bad request: check the envelope and `x-request-id`.
- [ ] Read one log line from a request with a body: no body content.
- [ ] `pnpm format:check && pnpm lint && pnpm typecheck` and `cargo clippy -- -D warnings`.
- [ ] Staging deploy (founder or CI with F-14/F-15): `curl https://<staging host>/v1/version`.

---

## Prompt 5.2 — Accounts with Better Auth and desktop sign-in

> **Superseded in part (2026-11-23, ADR 0009 and 0010).** The Account screen text "Sign in to sync between your devices" is wrong now; 5.11 R10 replaces it with "Sign in to buy or manage an AI plan. Notebarn works fully without an account." This prompt is history: do not re-run it.

Branch: `phase-5/auth`

```text
GOAL
Let a person create an account, verify it, sign in with email and password, Google or a passkey, protect it with TOTP 2FA, and sign the desktop app in through the system browser, with the token in the OS keychain and a device list they can revoke.

CONTEXT FROM THE AUDIT
- Better Auth latest is 1.7.27 (2026-11-20). Two critical advisories were fixed in 1.7.7 on 2026-10-27. Audit section 7 lists every advisory reviewed and the plugin allow and deny lists. (C-2.1)
- The tech stack requires one auth instance per request on Workers and the Drizzle adapter for D1. (C-2.2)
- The token handoff from browser to app is not specified; a bare code in a `notebarn://` URL can be read by another app that registers the scheme. Default P-4: PKCE-style exchange. (C-2.3)
- On Windows the single-instance plugin is registered after deep-link and without its `deep-link` feature, so a link may start a second process and be lost; both handlers log full URLs. (C-2.4, C-2.5)
- Better Auth lists sessions, not devices. (C-2.6)
- The webview cannot call the network; Rust does. (C-0.6)

REQUIREMENTS
R1  Before installing: re-run the advisory review (GitHub advisory database for `better-auth` and every `@better-auth/*` package used) and record the date and result in `docs/auth.md`. Pin `better-auth`, `@better-auth/passkey` and the Drizzle adapter to the same exact version, 1.7.27 or later in 1.7.x (not the 1.8 beta). State licence (MIT) and maintenance.
R2  Enabled features only: email and password with required email verification and password reset; Google social sign-in (scopes `openid email profile`); `twoFactor` (TOTP with backup codes); `passkey` (relying-party id `notebarn.in`, distinct rp names for staging and production); `bearer` for the desktop. Explicitly not enabled: `oauthProxy`, `magicLink`, `emailOTP`, `oidcProvider` and `@better-auth/oauth-provider`, `mcp`, `deviceAuthorization`, `organization`, `sso`, `apiKey`, `admin`, `anonymous`, `multiSession`. `session.cookieCache` off. Account linking requires a verified email on both sides. A test reads the configured plugin ids and fails if the list changes without updating `docs/auth.md`.
R3  Auth instance created per request in the Worker with the Drizzle D1 adapter; Better Auth tables added through a new drizzle migration; secrets from Wrangler (`BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`); `trustedOrigins` is the exact `account.` host per environment; cookies `Secure`, `HttpOnly`, `SameSite=Lax`; rate limiting from 5.1 in front of every auth route plus Better Auth's limiter.
R4  Account web pages on the `account.` host (served by the Worker's static assets or Pages; no framework required): sign up, sign in, verify email, forgot and reset password, 2FA setup and challenge, passkey add and sign in, signed-in account page (email, sign-in methods, 2FA, passkeys, devices, sign out everywhere). Built with the design tokens and self-hosted Inter, light and dark, keyboard complete, axe clean, sentence-case copy. No third-party scripts; Turnstile only if the founder approves P-9 (F-8), else Workers rate limits and a disposable-domain list. Error messages never reveal whether an email has an account.
R5  Desktop handoff (P-4 default): Rust makes a random verifier and its SHA-256 challenge, opens the system browser at `https://account.../desktop/sign-in?challenge=...&device=...&state=...`; after sign-in the page creates a one-time code bound to the challenge (stored hashed, expires in 3 minutes, one use) and redirects to `notebarn://auth/callback?code=...&state=...`; Rust checks state, posts code and verifier over HTTPS, and receives a bearer session bound to the device id. If `oneTimeToken` can be bound to a verifier, it may be used instead; document the decision.
R6  Deep links on Windows: register `tauri-plugin-single-instance` first with its `deep-link` feature so a URL reaching a running app is forwarded; the existing `item` and `attachment` deep links keep working. Remove full-URL logging in `lib.rs` and `App.tsx`; log only the link type. `notebarn://auth/*` is handled in Rust and never reaches the webview with the code.
R7  Token storage: the bearer token is stored in the OS keychain through `keyring` (as `connector/token.rs` does), never in SQLite, settings, logs or the webview. Sign-out deletes it and revokes the server session; if the server is unreachable, the local token is deleted anyway and revocation is retried. A device id (random UUIDv7, created once, stored in the keychain and in local settings) is sent with every request; 5.5 reuses it as the HLC node id.
R8  Devices: the `device` table (5.1) is filled at token exchange; the account page and the desktop settings list devices (name, platform, last seen, this device) with Revoke; revoking deletes that device's sessions; the revoked desktop shows "This device was signed out from another device." and keeps its local library. Sign out everywhere exists.
R9  Desktop UI: Settings, Account (signed out: "Sign in to sync between your devices. Notebarn works fully without an account." and a Sign in button; signed in: email, plan from the entitlement, devices, Sign out). A sign-in in progress can be cancelled. No other screen changes, and no feature is hidden for signed-out users.
R10 IPC: `start_sign_in`, `cancel_sign_in`, `get_account`, `sign_out`, `list_devices`, `revoke_device`, each with typed wrapper and browser mock (the mock signs in a fake user without network).
R11 Tests: Worker tests for each sign-in method's server flow (Google with a mocked provider), verification required, reset, 2FA required after enabling, passkey registration and assertion with a test authenticator (`@simplewebauthn/server` test helpers or Better Auth's own), the one-time code (expiry, single use, wrong verifier, wrong state), device revoke, account linking refusal for unverified email, and the plugin allow-list test; Rust tests for the handoff, keychain storage (with a mock store) and URL redaction; Playwright for the desktop account screens with the mock; axe on every web page.
R12 Docs: `docs/auth.md` (version, advisory review log, plugins and why, flows with sequence diagrams in text, token storage, device model, what is logged); `.env.example` updated.

COMMITS
- `feat(auth): add better auth with email, google, totp, passkeys and bearer sessions`
- `feat(auth): add account web pages`
- `feat(auth): add desktop sign-in code exchange and device sessions`
- `fix(desktop): forward deep links to the running app and stop logging link urls`
- `feat(desktop): store the session in the os keychain and add the account settings`
- `test(auth): add sign-in, 2fa, passkey, handoff and revoke tests`
- `docs(auth): document accounts, plugins and the advisory review`

ACCEPTANCE
A1  Email and password sign-up requires verification; Google, passkey and TOTP 2FA each work end to end on staging in a real browser (founder or agent run recorded with date and browser).   [outline item 2]
A2  The desktop signs in through the system browser with a `notebarn://auth` deep link on Windows and macOS (real app, recorded), stores the token only in the OS keychain, and a captured callback URL alone cannot be redeemed (test).   [outline item 2]
A3  Device list shows each signed-in desktop; revoking one signs it out within one request cycle and leaves its local library untouched.
A4  Only the allow-listed plugins are enabled (test), the pinned version has no open advisory on the review date (recorded), and the review is repeated at the end of Stage A.
A5  Signing out, or never signing in, leaves every local feature working; the signed-out app makes no request to our servers.
A6  Every web page and the desktop account screen pass axe and are keyboard complete.
```

### Pause and verify (Prompt 5.2)
- [ ] `pnpm --filter @notebarn/api test` (auth flows) and `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml` (handoff, keychain, redaction).
- [ ] `pnpm --filter desktop exec playwright test account --workers=1`.
- [ ] Locally: sign up, read the verification email from the local mailer folder (5.3) or the log stub, sign in, add TOTP, add a passkey in Chrome's virtual authenticator.
- [ ] Real desktop app (Windows): sign in while the app is open and while it is closed; both must finish. Mac: founder.
- [ ] Check the app log and the browser console: no `notebarn://auth` URL with a code appears.

---

## Prompt 5.3 — Email behind a `Mailer` interface

> **Superseded in part (2026-11-23, ADR 0009 and 0010).** Nothing here is about sync. The receipts and billing notices it lists are now built in 5.11 through `Mailer`, and the Durable Object retry option is not assumed (Queue or scheduled retry). This prompt is history: do not re-run it.

Branch: `phase-5/mailer`

```text
GOAL
Send account and billing email through one `Mailer` interface, with Cloudflare Email Service as the first implementation, a local implementation for development, our own templates, and a written deliverability plan.

CONTEXT FROM THE AUDIT
- Email sending has been in public beta since 2026-04-16 and needs Workers Paid; GA status not verified. (C-3.1)
- `hello@notebarn.in` uses Email Routing; sending uses its own sending domain (default `mail.example`). (C-3.2, F-7)
- Receipts may also come from Razorpay (P-8). (C-3.3)

REQUIREMENTS
R1  `Mailer` interface in `apps/api/src/mail/`: `send({ to, template, data, idempotencyKey })` returning a message id or a typed error; implementations `CloudflareEmailMailer` (Workers `send_email` binding per environment) and `LocalMailer` (writes `.eml` files to a folder under `.wrangler/` locally and records sends in memory for tests). Selection by environment; production refuses `LocalMailer`.
R2  Templates (own wording, sentence case, plain-text and HTML parts, no remote images, no tracking pixels, no link rewriting): verify email, reset password, 2FA enabled, new sign-in on a device, device revoked, account deletion requested and completed, payment receipt, payment failed, subscription cancelled and lapsed. Each lists what happened, what to do next, and how to get help. Templates are pure functions with snapshot tests.
R3  Sending is idempotent per `idempotencyKey` (stored in D1 with status) so a retried request never sends twice; failures are retried with backoff through a Queue or a Durable Object alarm; bounces and complaints, if the service reports them (Queues event subscription), mark the address and stop sending except security notices.
R4  Better Auth's verification, reset and 2FA hooks call `Mailer`; no other code sends email directly (a test fails on another import of the binding).
R5  Logs record template id, message id, status and hashed recipient; never the address or the body.
R6  Deliverability plan in `docs/email-deliverability.md`: sending domain, SPF, DKIM and DMARC records as Email Service lists them (founder creates, F-7), DMARC rollout (`p=none` with reports, then `quarantine`), seed tests to at least Gmail and Outlook with the headers checked (SPF, DKIM, DMARC pass), how to read suppression lists, how to swap the provider behind `Mailer`.
R7  Tests: interface contract test run against both implementations (local always; Cloudflare with a mocked binding), idempotency, retry, suppression, the import guard, template snapshots.

COMMITS
- `feat(api): add mailer interface with cloudflare and local implementations`
- `feat(api): add account and billing email templates`
- `feat(auth): send verification, reset and security email through the mailer`
- `test(api): add mailer contract, idempotency and template tests`
- `docs(api): add the email deliverability plan`

ACCEPTANCE
A1  Verification and reset email arrive from staging at a real Gmail and Outlook inbox with SPF, DKIM and DMARC passing in the headers (founder-run seed test, recorded with dates).   [outline item 3: deliverability plan]
A2  Templates exist for verification, password reset and receipts (plus the security and billing notices in R2) and render in plain text and HTML.   [outline item 3]
A3  Swapping the implementation needs no change outside `apps/api/src/mail/` (the contract test runs against both).
A4  A retried request never sends the same email twice (test).
```

### Pause and verify (Prompt 5.3)
- [ ] `pnpm --filter @notebarn/api test` (mailer).
- [ ] Locally, trigger a reset and open the `.eml` file: plain text and HTML, no remote image.
- [ ] Founder: create the sending DNS records (F-7), send to Gmail and Outlook from staging, paste the authentication results into the tracker.

---

### Try it yourself (Stage A)
1. `pnpm --filter @notebarn/api dev` and open `http://localhost:8787/health`.
2. Open the local account page, sign up, open the verification email from the local mail folder, verify.
3. Turn on 2FA with an authenticator app, sign out, sign in again with the code.
4. Start the desktop app with a throwaway `NOTEBARN_DATA_DIR`, open Settings, Account, Sign in: the browser opens, you sign in, the app shows your email.
5. On the account page, look at Devices; revoke the desktop: the app says it was signed out and your library is still there.
6. Turn off the network and use the app: everything local still works.

---

# Stages B and C — Sync protocol, local sync foundation, hub and client (Descoped)

**Descoped on 2026-11-23 (ADR 0009: no online sync; ADR 0010: free offline app, AI is the only paid feature).** Prompts 5.4, 5.5, 5.6 and 5.7 are not run and not rewritten. The full original text is in the git history of this file (`prompts/06-phase-5-sync-accounts-billing.md` before the rename) and the work that was built lives on the tag `archive/phase-5-stage-c`. Their tracker rows stay, marked Descoped, so the history stays readable.

| Prompt | Was | Why it is gone |
|---|---|---|
| 5.4 | Sync protocol document (founder review) | No sync to specify |
| 5.5 | Local sync foundation: hybrid clock, field clocks, op capture | The desktop write model stays as it is; the sync-ready columns stay unused |
| 5.6 | Durable Object sync hub | No server copy of the library |
| 5.7 | Desktop sync client | No server copy of the library |

---

# Stage D — Account data: deletion and server data export

Item 1 of the outline's build order. Stage D ends with a person able to delete their account and download everything the server holds about them, from the account page and from the desktop settings, without ever touching their local library.

**Descoped in this stage (ADR 0010): 5.8 Blob sync** (no files go to our servers) **and 5.10 End-to-end encrypted workspaces** (no workspace is stored on our servers). Their text is in the git history; their tracker rows are marked Descoped.

## Prompt 5.9 — Account deletion and server data export

Branch: `phase-5/account-data`

```text
GOAL
Let a person delete their Notebarn account and download a copy of everything the server holds about them. The server holds account, sign-in, device, plan, billing and AI-usage data only (never library content), and deleting an account never touches the local library.

CONTEXT
- The server never holds library content, so there is nothing to restore from the server and nothing to delete beyond account data. Remove every history, snapshot, blob, R2 and Durable Object item from the old prompt.
- Tables that exist today (migrations 0000 to 0002): Better Auth's `user`, `session`, `account`, `verification`, `two_factor`, `passkey` and `rate_limit`; Notebarn's `device`, `entitlement`, `workspace` (an unused placeholder for the dropped hub), `audit_event`, `desktop_login_code`, `mail_message` and `mail_suppression` (both keyed by a hash of the address). Prompt 5.11 adds subscription, payment, webhook-event, student-verification and AI-usage tables, so this prompt builds a registry that later prompts extend, not a fixed list.
- Stage A built the email templates for "account deletion requested" and "account deletion completed" (5.3 R2). Check them against the wording below and add "deletion cancelled" and "export ready" if they are missing.
- Retention after deletion is a legal question (F-11, which moves to Phase 9). This prompt implements the defaults in "Proposed changes" (P-16, P-17) and says so in `docs/account-data.md`; it does not decide the law.
- Deleting an account must cancel any subscription first. Billing arrives in 5.11, so this prompt defines the hook and 5.11 fills it.

REQUIREMENTS
R1  A data registry in `apps/api/src/account/registry.ts`: one entry per D1 table that can hold anything about a person, giving the table, how rows are found for a user (user id, device id, or hash of the address), a `delete` step, an `export` step (what fields, never a secret) and a retention class: `delete`, `anonymise` (keep the row, remove the person) or `keep` (with the reason). Tables with no person in them (`rate_limit`, which is keyed by a hashed network address that expires) are listed as exempt with the reason. A test lists every table from the live schema (`sqlite_master`) and fails if one is missing from the registry, so a table added by a later prompt cannot ship without a deletion and export rule.
R2  Account deletion request: from the account page and from the desktop (the desktop button opens the account page in the system browser; no deletion logic runs in the app). It needs a fresh sign-in within the last 5 minutes, the second factor if the account has one, and the person typing their email address. The page says plainly what is deleted (account, sign-in methods, devices, plan, billing profile and AI usage, except what the law requires us to keep, listed by name) and what is not (the library on each computer, any file the person exported, anything at OpenAI under their own key). It schedules deletion after a **7-day grace period** and sends the "deletion requested" email with a one-use cancel link. A table `account_deletion` holds the user id, the request time, the execute-after time, the hashed cancel token and the state (`scheduled | cancelled | running | failed`). During the grace period the account works normally and shows a banner with the date and a Cancel button.
R3  Cancel: the emailed link and the account-page button both cancel a scheduled deletion; the link works once, expires at the execute-after time, and a cancelled request sends the "deletion cancelled" email.
R4  Execution: a daily Cron Trigger (`scheduled` handler in the Worker, declared per environment in `wrangler.jsonc`) finds due requests and runs the registry's delete steps in one D1 batch per table group, idempotently and resumably (a crash half-way leaves the request `running`, and the next run finishes without error and without touching anyone else). Order: cancel the subscription through a `SubscriptionCanceller` interface (this prompt ships a no-op that 5.11 replaces; if cancelling fails the deletion is postponed and retried, never skipped), revoke sessions and devices, delete rows, then `user` last. It writes one `audit_event` (`account_deleted`, an opaque id, no email, no name) and sends the "deletion completed" email to the address saved before the user row is removed (held in memory for that step only, never stored).
R5  Server data export: `POST /v1/account/export` (signed in, fresh sign-in not required, 3 per day) emails a link that expires in **7 days** to the verified address. The link opens the account page, which still requires a signed-in session, and then downloads one JSON file named `notebarn-account-<date>.json`. The archive is built when it is downloaded from D1 (nothing is stored in R2), so it is always current, and the token is stored hashed with its expiry in `account_export`. Contents: account (email, name, created, verified, sign-in method names, whether 2FA is on, passkey names), devices, plan and entitlement, subscription and billing history, AI usage totals by month, security audit events about the user, and a list of emails sent (template and time). Never: password hashes, 2FA secrets or backup codes, passkey keys, session tokens, signing keys or other people's data. Each registry entry's `export` step supplies its part.
R6  Desktop (`Settings, Account`): two buttons, "Download my account data" and "Delete my account", each opens the account page in the system browser (Rust opens the URL; nothing else is sent). Beside them the screen keeps pointing to the app's existing local workspace export and says that it covers the library, which the account data does not. While a deletion is scheduled the screen shows "Your account will be deleted on <date>" with a Cancel link that opens the account page. When the server later reports the account gone (the next request after execution returns the sign-in error), the app signs out, deletes the local token and shows "Your account was deleted. Your library is still on this computer." A signed-out or never-signed-in app shows none of this and sends no request.
R7  IPC and mocks: extend `get_account` with the deletion state (`none | scheduled`, date) and add `open_account_page(target)` with typed wrappers and browser-mock states for none, scheduled and deleted.
R8  Tests: the registry completeness test; two users A and B with devices, sessions, mail rows and audit events: deleting A removes every row for A and none for B (the test enumerates tables and asserts counts before and after); a crash injected after each table group and a re-run finishes cleanly; fresh sign-in, 2FA and typed-email checks refuse a wrong or stale request; cancel by link (once only, expired) and by button; the cron does not run a cancelled or not-yet-due request; export contains an entry for every registry table that is not exempt, contains no secret field (a test scans the JSON for the field names of every secret column), expires after 7 days, needs a session, and is rate-limited; the desktop mock states in Playwright with axe on the new account-page sections; a test that a signed-out app opening Settings makes no request.
R9  Docs: `docs/account-data.md` (what is stored where, retention class per table and why, deletion steps and timings, export contents, what stays after deletion and how long); `docs/api.md` routes and cron; `.env.example`; the legal review stays open until Phase 9 records it (F-11).

COMMITS
- `feat(api): add the account data registry with a completeness test`
- `feat(api): add account deletion with a grace period, cancel link and daily cron`
- `feat(api): add account data export with an expiring link`
- `feat(desktop): add account deletion and export entry points and the scheduled-deletion banner`
- `test(api): add deletion, crash-resume, isolation and export tests`
- `docs(api): document account data, retention, deletion and export`

ACCEPTANCE
A1  Deleting an account removes every row for that user in every table and none for anyone else, after the 7-day grace period; a test enumerates the D1 tables and fails on one that is not in the registry; the local library is untouched.   [outline: account deletion]
A2  A scheduled deletion can be cancelled from the emailed link (once) and from the account page; nothing is deleted before the grace period ends.
A3  The export contains everything the server holds for the user, as a JSON archive from an emailed link that expires in 7 days, and contains no secret (test).   [outline: data export]
A4  A crashed or repeated deletion run finishes without error and without touching another user (test).
A5  Deleting the account while signed in on the desktop leaves the app signed out with the library intact and the message above; a never-signed-in app makes no request (test).
A6  `docs/account-data.md` states what is kept after deletion, why and for how long, and the legal row stays open until Phase 9 records the review (F-11).
```

### Pause and verify (Prompt 5.9)
- [ ] `pnpm --filter @notebarn/api test` (registry, deletion, export) and `pnpm --filter @notebarn/api exec drizzle-kit check`.
- [ ] `pnpm --filter desktop exec playwright test account --workers=1`.
- [ ] Staging with a throwaway account: request deletion, read the email, cancel by link, request again with the grace period shortened by a staging-only config value, wait, then check D1 by script for any row left.
- [ ] Staging: request an export, open the link in a signed-out browser (it must ask you to sign in), download, search the file for your password, a token or a key: none.
- [ ] On the desktop, delete the account from the browser and watch the app say the library is still here.

### Try it yourself (Stage D)
1. Sign in on the desktop with a staging test account. Open Settings, Account, Delete my account: the browser opens the account page.
2. Delete with the email typed and your 2FA code; read the email; cancel with the link; the banner disappears in the app.
3. Request an export; open the emailed link; read the JSON.
4. Delete again and (on staging) let it run: the app signs out, says the library is still here, and your notes and papers are all there.

---

# Stage E — Billing for the AI plans and the signed entitlement token

Item 2 of the outline's build order. Stage E ends with a person able to buy an AI plan in Razorpay **test mode**, the server knowing their plan, and the desktop proving the plan offline with a signed token.

**Moved to Phase 9 (prompt 9.4): 5.12 Updater service.** It needs signing certificates and a release process, which Phase 9 owns. Its tracker rows are marked Moved.

## Prompt 5.11 — Billing for the AI plans and the entitlement token

Branch: `phase-5/billing`

```text
GOAL
Sell the AI plans from docs/pricing.md through Razorpay Subscriptions in test mode with verified, idempotent webhooks, keep one entitlement per user, and issue a signed entitlement token that the desktop verifies offline. A lapsed plan switches AI off and nothing else.

CONTEXT
- Plans (docs/pricing.md): Free (no AI at all), AI Key (own OpenAI key, Rs 149 a month, Rs 1,490 a year), AI Plus (own key or Notebarn's hosted AI up to a hard monthly cap, Rs 449, Rs 4,490), AI Plus Student (Rs 299, Rs 2,990, lower cap). Hosted caps are Rs 180 (AI Plus) and Rs 120 (Student) of provider cost, converted at a fixed Rs 95 per dollar and rounded down: 1,894,736 and 1,263,157 micro-dollars. Free has no entitlement row.
- The entitlement table built in 5.1 was shaped for sync and storage (`plan` free|pro|team, `sync_enabled`, `storage_limit_bytes`, `history_days`, `ai_credits`). The new model needs only plan, hosted yes or no, the monthly hosted cap in micro-dollars, the period start and end, and the source. The migration is additive (see R2).
- Razorpay is in **test mode only** until the legal pages exist (Phase 9). Prices are gross: no GST invoices, no GSTIN collected, a nullable GSTIN column for later.
- Do not add the Node `razorpay` SDK; use `fetch` and Web Crypto. Razorpay Checkout is a third-party script on one page (P-9).
- "No double charge" for Notebarn means no duplicate subscription, no double entitlement and no double receipt.
- Workers' Web Crypto supports Ed25519. The desktop verifies the token in Rust.
- AI itself is Phase 6. This prompt decides only whether AI may run.

REQUIREMENTS
R1  Plans in a typed config (`apps/api/src/billing/plans.ts`): `free`, `ai_key`, `ai_plus`, `ai_plus_student`, each monthly and annual, with price in paise from docs/pricing.md (14900, 44900, 29900 a month; 149000, 449000, 299000 a year), Razorpay plan ids per environment (test-mode ids only), a `hosted` flag (AI Plus and Student), the hosted cap in micro-dollars (config reads rupees and the fixed rate), and the visible name. A test fails if a price or cap differs from docs/pricing.md. No other plan names exist; `pro` and `team` are removed from the type.
R2  Entitlement model, additive only. Migration `0003_ai_plans.sql` generated by drizzle-kit: `ALTER TABLE entitlement ADD COLUMN` for `hosted_ai` (integer, not null, default 0), `hosted_cap_micro_usd` (integer, not null, default 0), `period_start` and `period_end` (integer, nullable), `billing_interval` (`month | year`, nullable). The old columns `sync_enabled`, `storage_limit_bytes`, `history_days` and `ai_credits` stay in the table (SQLite cannot cheaply drop a NOT NULL column and dropping is destructive); the Drizzle schema marks them default 0 so inserts need not name them, and no code reads them. The `plan` column is plain text, so `ai_key`, `ai_plus` and `ai_plus_student` need no table rebuild; `source` stays `manual | razorpay`. A reader treats a stored `pro`, `team` or unknown plan as `free` and logs it once. A staging script lists rows with a legacy plan so the founder can re-grant them; nothing is rewritten automatically. A contract migration that drops the four old columns and the unused `workspace` table is **not** part of this phase: it belongs to Phase 9, needs the founder's approval and a D1 export first. Test: apply `0003` to a copy of a database seeded with `0000` to `0002` rows; every row survives, every old value is unchanged, defaults are right.
R3  New tables, additive (same migration series): `subscription` (id, user id, Razorpay subscription id unique, plan, interval, status `created | active | pending | halted | cancelled | completed`, current period start and end, cancel at period end, halted at, grace ends at, created and updated), `billing_event` (Razorpay event id primary key, type, Razorpay event time, received at, processed at, outcome; the body is not stored, only ids and a hash), `payment` (id, user id, subscription id, Razorpay payment id unique, amount in paise, currency, status, paid at, refunded in paise, receipt sent at), `student_verification` (id, user id, email domain, status `code_sent | pending_review | approved | rejected | expired`, hashed code, attempts, expires at, valid until, reviewed by, reviewed at, reason), `billing_profile` (user id, `gstin` nullable, updated at; nothing writes the GSTIN yet), and **schema only, written in Phase 6**: `ai_usage_period` (user id, period start, cap and spent and reserved in micro-dollars) and `ai_usage_ledger` (id, user id, feature, model, input and output tokens, cost in micro-dollars, at; never a prompt or an answer). Every new table has a registry entry from 5.9 (`delete`, `export` and a retention class: payment rows are `anonymise` per P-16, the rest `delete`), and the 5.9 completeness test must pass.
R4  Checkout: the account page offers the plans and starts a Razorpay subscription **server-side** (`fetch` to the Razorpay API, test keys from Wrangler secrets), with an idempotency key per user, plan and interval so a retried click returns the same pending subscription; the checkout page loads Razorpay Checkout (the only third-party script, and the CSP allows it on that route only); the server verifies the payment signature before showing success. The Worker refuses to start billing routes if the Razorpay key id begins `rzp_live_` (in any environment), with a clear error; a test proves it. Prices are shown only here, never on the public site until billing is live.
R5  Webhooks at `/webhooks/razorpay`: verify HMAC-SHA256 of the raw body with the webhook secret using a constant-time compare, refuse unsigned or stale; insert the event id into `billing_event` first (unique), then update subscription, payment and entitlement in one D1 batch; resolve out-of-order events by Razorpay's event time and the subscription's status, never by arrival order; reply 2xx quickly. Each outcome (`applied | duplicate | stale | ignored`) is stored and logged without the body.
R6  Lifecycle: activated, charged (renewal), pending, halted (failed payment: a **7-day grace period** with an email and an in-app banner, then the plan lapses), cancelled (at period end by default), resumed, plan change using the update rule Razorpay supports for subscriptions (document the exact rule and the `schedule_change_at` value used, and what the person is told they will pay), and refunds recorded. Our own receipt, payment-failed, cancelled and lapsed emails go through the 5.3 `Mailer` with idempotency keys built from the event id, so a replay sends nothing twice. No tax invoice is produced.
R7  Student verification (P-10 default): an academic email domain list in `apps/api/src/billing/student-domains.ts`; an emailed code (hashed, 10 minutes, 5 attempts); a domain not on the list goes to a manual review queue (`pending_review`, handled in 5.13); approval lasts one year and the person is emailed 30 days before it ends to verify again; the Student plan can be bought only with an approved, unexpired verification; if it expires unrenewed the subscription is set to cancel at period end and the person is offered AI Plus (P-20). No document upload.
R8  Signed entitlement token. `POST /v1/entitlement/token` (signed in, device id, not revoked) returns a compact token `base64url(payload).base64url(signature)` signed with **Ed25519** (Web Crypto). Payload: version, key id (`kid`), opaque user id, plan, `hosted` flag, device id, issued at, expires at. The private key is the Wrangler secret `ENTITLEMENT_SIGNING_KEY` (F-20; the agent tells the founder how to generate it with a short script in `tools/` and never sees the private key). **Expiry is the earlier of 30 days after issue and the end of the paid period plus the 7-day grace**, so a lapse reaches an offline computer at the period end without a refresh (P-14). The desktop embeds the public keys (a small array keyed by `kid`) so a key can be rotated by shipping a new one before the old one is retired; the rotation steps are in `docs/billing.md`. A person with no paid plan gets an explicit `free` answer (no token).
R9  Desktop verification in Rust (`apps/desktop/src-tauri/src/entitlement/`): verify the signature with `ed25519-dalek` (state licence, maintenance and exact version in the pull request), the `kid`, that the device id equals this computer's device id, and that the token has not expired. A clock set backwards is refused: store the newest time seen and treat a token as expired if the system clock is more than a day earlier than that. Store the token next to the session in the OS keychain. Expose one function, `ai_access() -> Off(reason) | OwnKey | Hosted`, that Phase 6 must call before any AI action, and nothing in this phase calls an AI provider. Refresh: when signed in and online, on launch and then daily, request a new token if the current one expires within 7 days; a failure is silent and never blocks anything. A signed-out or never-signed-in app never refreshes and never makes a request.
R10 Desktop UI (`Settings, Account`): replace the signed-out text "Sign in to sync between your devices. Notebarn works fully without an account." with "Sign in to buy or manage an AI plan. Notebarn works fully without an account." (a code change; the old text survives from 5.2 and no longer matches the product, P-18). Signed in: plan name, status, renewal or end date, "Choose a plan" and "Manage billing" (each opens the account page in the system browser), and a line "AI is off on the Free plan" when there is no valid token. Show no usage numbers yet (usage arrives with Phase 6). Typed wrappers and browser-mock states for free, each paid plan, grace period, lapsed, expired token and offline. IPC: `get_entitlement`, `refresh_entitlement`.
R11 Replace the 5.9 no-op `SubscriptionCanceller` with the Razorpay implementation (cancel immediately, record it, never refund automatically) and rewrite `apps/api/scripts/grant-entitlement.ts` for the new plans: it still refuses production, grants through the same model, and the old `pro` and `team` names and the sync and storage limits are gone.
R12 Tests: signature verification (valid, tampered, missing, wrong secret, stale); replay of every event type 3 times and delivery out of order leave one subscription, one entitlement, one payment and one receipt email; a retried checkout creates one subscription; a live key is refused; halted, grace, lapse, cancel at period end, resume, plan change and refund; student flow (listed domain, unlisted domain to review, wrong code five times, expiry); token cases (valid, tampered, wrong key id, wrong device, expired, free person gets no token, expiry equals the earlier-of rule, clock rolled back) in Worker and Rust tests against shared fixtures; the additive migration test; the registry completeness test; a desktop Playwright suite with the mock in lapsed, expired-token and never-signed-in states proving that reading, editing, search, export and backup still work and that no request is made when signed out; axe on the checkout and plan pages.
R13 Docs: `docs/billing.md` (plans, states, webhook handling, idempotency, the plan-change rule, grace, student flow, token format and expiry rule, key rotation, lapse behaviour, the test-mode runbook, what changes at go-live); update `docs/auth.md`, `docs/api.md`, `.env.example` and `apps/api/.dev.vars.example` (names only); state in `docs/billing.md` that GST invoicing is not built.

COMMITS
- `feat(billing): add the ai plans and an additive entitlement migration`
- `feat(billing): add subscription, payment, student and usage tables`
- `feat(billing): add subscription checkout with idempotent creation and a live-key guard`
- `feat(billing): add verified, idempotent razorpay webhooks`
- `feat(billing): add grace period, cancel, resume, plan change and refunds`
- `feat(billing): add student verification with a review queue`
- `feat(billing): issue ed25519 signed entitlement tokens`
- `feat(desktop): verify the entitlement token offline and show the plan`
- `feat(billing): cancel subscriptions on account deletion and update the grant script`
- `test(billing): add webhook replay, ordering, token and lapse tests`
- `docs(billing): document billing, the token and the test-mode runbook`

ACCEPTANCE
A1  Webhook replays and retries (each event type three times, and out of order) leave one subscription, one entitlement, one payment and one receipt email (automated).   [outline acceptance]
A2  A lapsed, expired or missing plan leaves every local feature working: reading, editing, search, export and backup all work with the token expired, with the plan lapsed and with no account, and the Account screen says AI is off (automated, plus a staging run).   [outline acceptance]
A3  A captured entitlement token cannot be used on another device or after expiry (test), and expiry never extends past the paid period plus grace.   [outline acceptance]
A4  Every plan, monthly and annual, checks out in Razorpay test mode on staging, renews, fails a payment into the grace period, cancels, resumes and changes plan, and a student is verified, each recorded with dates; a live key is refused (test).   [outline: billing for the AI plans]
A5  Webhook signatures are verified on the raw body and failures are refused (test).
A6  The entitlement migration is additive: nothing is dropped, every existing row keeps its values, and the registry completeness test passes with the new tables.
A7  Deleting an account cancels its subscription first (test with a fake Razorpay), and the signed-out app still makes no request (test).
A8  `docs/pricing.md`, `plans.ts` and the checkout page show the same prices and caps (test), and no page claims GST invoicing.
```

### Pause and verify (Prompt 5.11)
- [ ] `pnpm --filter @notebarn/api test` (billing, token), `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml` (entitlement), `pnpm --filter desktop exec playwright test account --workers=1`.
- [ ] Staging with Razorpay **test mode**: subscribe to each plan with a test card, renew with Razorpay's test tools, fail a payment, let the grace period run (shortened by a staging-only value), cancel, resume, change plan.
- [ ] Resend one webhook three times from the Razorpay dashboard: one receipt, one entitlement.
- [ ] Desktop: sign in, see the plan; set the computer clock forward past the token's expiry (throwaway machine or VM): AI is off, everything else works; set it backwards: refused.
- [ ] Copy the token to a second throwaway data folder with a different device id: refused.
- [ ] Try a live-looking key id in a local `.dev.vars`: the Worker refuses to start billing.

### Try it yourself (Stage E)
1. On staging, in Razorpay test mode, buy AI Key from the desktop's "Choose a plan" button; the Account screen shows the plan and its end date.
2. Use Razorpay's test tools to fail the next renewal: a banner appears; after the grace period the plan lapses; use the app for ten minutes: read, edit, search, export.
3. Resend a webhook three times: nothing changes.
4. Request the student plan with your own academic address and with an unlisted one.
5. Delete the test account (5.9): the subscription is cancelled first.

---

# Stage F — Admin and operations

Items 3 and 4 of the outline's build order. Stage F ends with an admin page behind Cloudflare Access, an AI kill switch the future AI proxy must honour, and a runbook with a tested backup restore and a spend alarm.

## Prompt 5.13 — Admin basics with the AI kill switch

Branch: `phase-5/admin`

```text
GOAL
An internal admin page behind Cloudflare Access to look up an account, its plan and its hosted-AI usage totals, and to take a small set of audited support actions, plus a global AI kill switch and a per-user AI block that the AI proxy (Phase 6) must check on every call.

CONTEXT
- "Separate auth" is not Better Auth's `admin` plugin; the default is Cloudflare Access plus a JWT check in the Worker (F-16). (C-12.1)
- The server holds no library content, so admin screens show account, billing and usage totals only. Remove every sync, storage, snapshot and rollout item from the old prompt (rollout and rollback controls move with the updater to Phase 9, prompt 9.4).
- `audit_event` exists from 5.1 and is append-only by convention; this prompt makes it a tested rule.

REQUIREMENTS
R1  An `admin.` route group served by the API Worker and reachable only through Cloudflare Access; every request verifies the Access JWT (audience `ADMIN_ACCESS_AUD`, issuer, signature from the team's keys, expiry) and refuses otherwise, including on staging. No Better Auth session is accepted on admin routes and no admin credential works on user routes. If F-4's single-host layout stays (`account.` only), the group lives under a path that Access protects and the test proves nothing else is reachable.
R2  Pages: search by email or user id; account view (created, verified, sign-in methods without secrets, devices, plan, entitlement and period, subscription state and payment history, scheduled deletion, hosted-AI usage this period as totals against the cap, never content); the student review queue (5.11); an audit log viewer with filters.
R3  Actions, each with a confirmation, a required reason and exactly one `audit_event` (admin identity, action, target, reason, request id, before and after values without personal content): grant or extend a plan (support, `source = manual`), reset or adjust hosted usage for the period, revoke all of a user's sessions, resend verification, cancel a scheduled account deletion, approve or reject a student request, and the two AI controls in R4.
R4  AI kill switch: a table `ai_control` holding one global row (`enabled`) and per-user blocks (user id, reason, set by, set at), and one exported function `aiAllowed(userId)` in `apps/api/src/ai/control.ts` that returns allowed or the reason (`global_off`, `user_blocked`). The AI proxy built in Phase 6 must call it before every hosted request; this prompt adds a contract test that the function is the only reader of the table and a note in `docs/billing.md` and the Phase 6 outline. Turning the switch on or off, and blocking or unblocking a user, are audited actions. Own-key mode is unaffected by the switch because it never reaches our servers (say so in the admin UI).
R5  The audit log is append-only from the application (no update or delete route and no code path; a test asserts it) and exportable as CSV for a date range, with the export itself audited.
R6  Accessibility and copy as everywhere; no third-party scripts; strict CSP as the account pages.
R7  Tests: Access JWT verification (valid, expired, wrong audience, wrong issuer, missing, tampered); route isolation both ways; every action writes exactly one audit event with a reason; the kill switch and the user block change `aiAllowed`; append-only; responses contain only allow-listed fields (a test fails on a field not on the list, such as a token, a hash or a secret); axe on the pages.
R8  Docs: `docs/admin.md` (how to reach it, Access policy, actions, the audit log, the kill switch and how to use it in an incident); `.env.example` names.

COMMITS
- `feat(api): add the admin route group behind cloudflare access`
- `feat(api): add account lookup, usage totals and audit log views`
- `feat(api): add audited support actions`
- `feat(api): add the ai kill switch and per-user block`
- `test(api): add admin auth, isolation, audit and kill switch tests`
- `docs(api): document the admin page and the kill switch`

ACCEPTANCE
A1  The admin page uses separate authentication (Cloudflare Access with a verified JWT) and lets the founder look up an account, its plan, subscription state and hosted-AI usage this period.   [outline: admin basics]
A2  Every admin action writes exactly one audit event with who, what, target and reason, and the log cannot be changed from the application (test).   [outline acceptance]
A3  The global kill switch and the per-user block change what `aiAllowed` returns and are audited (test); the Phase 6 proxy has one function to call.   [outline: AI kill switch]
A4  No admin response contains anything outside the field allow-list (test).
```

### Pause and verify (Prompt 5.13)
- [ ] `pnpm --filter @notebarn/api test` (admin).
- [ ] Staging behind Access: look up a test account, grant a plan, read the audit entry, turn the kill switch off and on.
- [ ] Call an admin route with a user bearer token and a user route with an admin header: both refused.

---

## Prompt 5.14 — Operations with the AI spend alarm

Branch: `phase-5/ops`

```text
GOAL
Run staging and production safely: documented environments and secrets, scheduled D1 backups to R2 with a timed restore drill, uptime checks, a daily AI spend alarm and `docs/ops.md` as the runbook.

CONTEXT
- Staging and production exist since 5.1; this finishes them. (C-13.1)
- D1 Time Travel exists; scheduled exports to R2 are still required; read and record the current retention (dated). (C-13.2)
- Uptime tool is a founder choice (F-13). (C-13.3) One host per environment (`account.`, F-4); `api.`, `admin.` and `releases.` hosts are not used yet.
- Remove every sync, Durable Object, snapshot and blob item from the old prompt. The only R2 bucket needed here is the backups bucket; the releases bucket arrives with the updater in Phase 9.
- The ledger tables exist from 5.11 and are written from Phase 6, so the spend alarm is built and tested now with synthetic rows and starts to matter when Phase 6 ships.

REQUIREMENTS
R1  Environments: a table in `docs/ops.md` of every binding, secret name, hostname, R2 bucket, D1 database, Queue and Cron Trigger per environment; a script that compares the deployed Worker's bindings with the table and fails on drift.
R2  Secrets: every secret set with `wrangler secret put` per environment, listed by name only (Better Auth secret, Google, Razorpay test key id, key secret and webhook secret, `ENTITLEMENT_SIGNING_KEY`, `ADMIN_ACCESS_AUD`, the backup token, and the hosted-AI key reserved for Phase 6); rotation steps for each, with the effect stated (the Better Auth secret signs everyone out; rotating the entitlement key needs a desktop release first); `.env.example` matches.
R3  D1 backups: a Cron Trigger exports each D1 database to R2 (`backups/d1/<env>/<date>.sql`) daily, keeps 30 daily and 12 monthly copies, and emails the founder on failure; a restore script loads a chosen export into a fresh D1 database; a restore drill on staging is run and **timed**, and the time is written in `docs/ops.md`. Backups contain account and billing data, so the bucket is private, the retention is stated in `docs/account-data.md` (deleted accounts leave backups after at most 12 months, P-16), and the restore script never restores a deletion's rows silently (it lists deletions made since the backup so they can be re-applied).
R4  Uptime checks on `/health` for the `account.` host in both environments (F-13 tool), alerting the founder's email; a status note in `docs/ops.md` on what "down" means for users (the free app is unaffected; sign-in, checkout and hosted AI are).
R5  **AI spend alarm:** a daily Cron Trigger sums hosted cost from `ai_usage_ledger` for the current period, compares it with (a) a configured monthly limit in micro-dollars and (b) the net revenue of active hosted subscriptions (from `payment`, after the Razorpay fee and the per-user infrastructure estimate in docs/pricing.md), and emails the founder when spend passes 70 % of either, and again at 100 %, once per level per period (idempotent). It also alerts when the price table in the AI proxy config (Phase 6) is older than 30 days (stub the check now with a config date). Tests use synthetic ledger rows (below, at, above each level, the empty ledger, a replayed run).
R6  Founder step recorded in the tracker and `docs/ops.md`: a **monthly spend limit set in the OpenAI dashboard** (F-19), with the amount and date, before Phase 6 starts; the agent never sees the OpenAI key.
R7  `docs/ops.md`: deploy and rollback steps for the Worker (versions and gradual deployments if used), the D1 migration procedure (review the SQL, export first, apply to staging, then production with approval; additive only, per docs/pricing.md and this phase's rules), an incident checklist (auth outage, webhook failures and how to replay from the Razorpay dashboard, email bounces, a runaway AI spend with the kill switch from 5.13), log reading (Workers Logs with the request id), a cost watch (where to see Workers, D1, R2 and Email usage; the OpenAI usage page), contacts and accounts without secrets.
R8  CI: manual deploy workflows for staging and production with GitHub Environments and required reviewers, if F-15 exists; otherwise the manual commands in `docs/ops.md`.

COMMITS
- `feat(api): add scheduled d1 backups to r2 with a restore script`
- `feat(api): add the daily ai spend alarm`
- `ci(api): add approved deploys for staging and production`
- `docs: add the operations runbook`

ACCEPTANCE
A1  Staging and production run with separate secrets, databases and buckets, and the drift check passes on both.   [outline: operations]
A2  A scheduled D1 export reaches R2 and a restore drill on staging succeeds, with the time recorded.   [outline acceptance]
A3  Uptime checks run against both environments and alert (one test alert recorded).
A4  The spend alarm fires once at 70 % and once at 100 % of each limit and not on replay (test with synthetic rows); the OpenAI spend limit (F-19) is recorded with a date, or the row stays open.   [outline: AI spend alarm]
A5  `docs/ops.md` covers deploy, rollback, migrations, secrets rotation, backups, incidents, the kill switch and costs.
```

### Pause and verify (Prompt 5.14)
- [ ] Run the drift check against staging and production.
- [ ] Trigger the backup Cron on staging, restore the export into a scratch D1, compare row counts, note the time.
- [ ] Point the uptime check at a bad path: an alert arrives.
- [ ] Insert synthetic ledger rows on staging: the alarm email arrives once.

### Try it yourself (Stage F)
1. Open the admin page through Cloudflare Access, look up your test account, grant AI Plus, read the audit log.
2. Turn the AI kill switch off and read the audit entry; turn it on again.
3. Trigger a D1 backup on staging and restore it into a scratch database.
4. Add synthetic usage rows and watch the alarm email.
5. Set the monthly spend limit in the OpenAI dashboard and write the amount in the tracker.

---

## Prompt 5.15 — Phase 5 exit check

Branch: `phase-5/wrap-up`

```text
GOAL
Prove or disprove the Phase 5 acceptance with evidence, re-check auth advisories, update the docs, and prepare version 0.6.0 without tagging it.

REQUIREMENTS
R1  `tools/phase5-exit-check.md` in the style of `tools/phase4-exit-check.md`: test totals (core, api, Rust, Playwright with one worker); each acceptance criterion of 5.9, 5.11, 5.13 and 5.14 with its test and result; the Razorpay test-mode record; the email deliverability record (Gmail and Outlook); the backup restore drill with its time; a check that a signed-out app, and a free signed-in app, make no request to our servers (a network capture of the real app on Windows and, if a Mac is available, macOS). Anything not run says **not verified**.
R2  Re-run the Better Auth advisory review and `pnpm audit` / `cargo audit` (if installed) for the dependencies added since Stage A (including `ed25519-dalek`); record the date and any finding with its handling.
R3  `docs/phase-5-tracker.md` to its final state; each Verified row names a passing test or a dated manual record; rows that need a Mac, a real payment or a deployed environment stay open with an owner.
R4  Docs: `docs/04-roadmap.md` (Phase 5 status), `START-HERE.md`, `CHANGELOG.md` (0.6.0, unreleased until tagged), `docs/alpha-guide.md` (an account is only for AI plans; what the free app does without one; how to delete an account), `docs/02-tech-stack.md` and `docs/db-schema.md` only where this phase changed them.
R5  Version bump to 0.6.0 in `tauri.conf.json`, `Cargo.toml` and every `package.json` (including `apps/api`).
R6  `docs/phase-5-retro.md`: what went well, what broke, surprises, the real hosted-AI cost model compared with docs/pricing.md, and the **three largest risks for Phase 6** (AI).
R7  Do not tag. The founder says "tag it" after merge; then `v0.6.0-accounts` is pushed. (The tags `v0.6.0-sync` and `v0.10.0-teams` are not used.)

COMMITS
- `docs: add phase 5 exit check and update the tracker`
- `docs: update roadmap, changelog and alpha guide for accounts and billing`
- `chore(desktop): bump version to 0.6.0`
- `docs: add phase 5 retro`

ACCEPTANCE
A1  Each outline acceptance criterion (webhook replays leave one subscription, one entitlement and one receipt; a lapsed plan leaves every local feature working; a captured entitlement token cannot be used on another device or after expiry; account deletion removes every row for that user and none for anyone else; admin actions each write exactly one audit event; the restore drill succeeds and is timed) is Verified with evidence or listed as open with an owner and a reason.
A2  The signed-out and free apps are shown to make no request to our servers, with the method and its limits stated.
A3  Zero known data-loss bugs, stated with the evidence and its limits.
A4  The auth advisory review is current at the wrap-up date.
A5  The version is 0.6.0 and the tag step is left for the founder.
```

### Pause and verify (Prompt 5.15)
- [ ] `pnpm format:check && pnpm lint && pnpm typecheck`, `cargo fmt --check`, `cargo clippy -- -D warnings`.
- [ ] `pnpm --filter @notebarn/core test && pnpm --filter @notebarn/api test`.
- [ ] `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml`.
- [ ] `pnpm --filter desktop exec playwright test --workers=1`.
- [ ] Read every Verified row in the tracker and open its evidence.

---

## Proposed changes for founder decision

**Decided by the founder on 2026-11-23:** P-14 to P-21 are approved as written (the default in each is what the prompts implement). P-22 is changed: add a one-line "superseded" note to prompts 5.1 to 5.3 (done above). P-16 stays open for the lawyer or accountant in Phase 9, who must confirm how long payment records are kept. Also approved on 2026-11-23: **P-8** (Notebarn sends its own receipt email through `Mailer`; a lapse switches AI off and nothing else), **P-9** (Razorpay Checkout on the checkout page only; Turnstile stays off, Workers rate limits and email verification instead; switching Turnstile on later needs a new approval) and **P-10** (academic email domain list with an emailed code and a manual review queue; no documents).

The list below is kept as written for the record. Where it says "not applied", read it as "decided on 2026-11-23, applied by the prompts as noted".

These are not applied. Each prompt implements the default shown. P-1 to P-13 come from the audit (`docs/phase-5-audit.md` section 13); P-14 onward are new with the scope change.

**Status of the old proposals after the scope change**

| ID | Topic | Now |
|---|---|---|
| P-1, P-2, P-3, P-5, P-12, P-13 | Sync protocol timing, join flow, op capture, Yjs hub, clock format, skew limit | Obsolete (ADR 0009) |
| P-4 | Desktop token handoff | Done in Stage A (PKCE-style own endpoint) |
| P-6 | Update checks off until turned on | Moved to Phase 9, prompt 9.4 (default kept) |
| P-7 | Team plan | Obsolete (ADR 0010): no team plan exists |
| P-8 | After a lapse: how long server data stays downloadable; who sends receipts | Reworked: there is no synced data; after a lapse only AI switches off. Receipts: our own email through `Mailer` (5.11) |
| P-9 | Third-party scripts | Razorpay Checkout on the checkout page only; Turnstile still off until approved |
| P-10 | Student verification | Kept: academic domain list, emailed code, manual review, no documents (5.11 R7) |
| P-11 | Encrypted workspaces | Obsolete (ADR 0010) |

**New proposals**

14. **P-14 Token expiry.** The outline says a 30-day expiry. 5.11 uses the earlier of 30 days and the end of the paid period plus the 7-day grace, so a lapsed plan stops AI on an offline computer without waiting a month. Cost: a monthly subscriber who is offline across a renewal has AI off until the app next reaches the server. Default: the earlier-of rule. Alternative: a flat 30 days.
15. **P-15 Export without R2.** The outline's export is a JSON archive behind an emailed link. 5.9 builds it from D1 when the link is opened, so no R2 bucket is needed for exports and F-5's R2 buckets are needed only for backups (5.14). Default: on demand. Alternative: store the archive in R2 for 7 days.
16. **P-16 What stays after deletion (needs the lawyer in Phase 9).** Default: payment rows needed for accounting stay with the person removed (user id replaced by an opaque value, no name or email) for the period the law requires, which the founder must confirm; D1 backups age out within 12 months; everything else is deleted.
17. **P-17 Audit events after deletion.** Audit rows are append-only and hold an opaque user id and no email or name; they stay, and the id no longer points at anyone once the user row is gone. Alternative: delete audit rows for the user, which weakens the audit log.
18. **P-18 Desktop Account copy.** The built text "Sign in to sync between your devices..." is now wrong. 5.11 R10 changes it. This is a code change in a future prompt; this re-scope changes no code. Same for `docs/auth.md` where it quotes the text (updated in 5.11 R13).
19. **P-19 Usage tables early.** 5.11 creates the AI usage tables (schema only) so deletion, export, admin and the spend alarm can use them before Phase 6 writes to them. Alternative: create them in Phase 6 and test the alarm later.
20. **P-20 Student expiry.** If a student does not re-verify within the year, the subscription is set to cancel at period end and the person is offered AI Plus (no automatic price change). Alternative: switch them to AI Plus pricing at renewal automatically.
21. **P-21 Legacy entitlement columns.** `sync_enabled`, `storage_limit_bytes`, `history_days`, `ai_credits` and the `workspace` table stay in D1 until a Phase 9 contract migration (with a D1 export first). Staging rows with `pro` or `team` plans are listed, not rewritten.
22. **P-22 Stage A text.** Prompts 5.1 to 5.3 are left unchanged, so they still mention `sync_enabled`, Durable Object and R2 placeholders and "Sign in to sync". Alternative: add a one-line "superseded" note to each. Default was to leave them; the founder chose the superseded note on 2026-11-23, now added.
