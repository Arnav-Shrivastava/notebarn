# Removal inventory (stage O1)

Written 2026-12-09 on branch `feat/oss-remove-paid`, **before** anything was deleted, from `main` at `archive@a6a546c` (tags `backup/before-remove-paid` and `archive/hosted-api` both point there). Decision: `docs/adr/0010-open-source.md`. Nothing is paid, Notebarn runs no server for the app, AI is bring-your-own-key (BYOK) only.

Every row is **Remove**, **Keep** (with the reason) or **Change** (with what changes). The status column is filled in as the work lands; the final state is checked by `tools/check-no-paid.mjs` (stage O1, requirement 7) and recorded in `docs/open-source-tracker.md`.

How the inventory was made: `git ls-files` for every tracked file, then a case-insensitive search of the whole tree (outside `node_modules`, `target`, `dist`) for `account`, `sign in`, `session`, `billing`, `razorpay`, `plan`, `entitlement`, `hosted`, `meter`, `quota`, `cap`, `kill switch`, `spend`, `admin`, `better auth`, `drizzle`, `d1`, `wrangler`, `worker`, `mail`. Every hit was read and classified. Hits that are ordinary English ("plan" in "matrix fill plan", "account" in "your OpenAlex account") are listed under Keep with that reason so nobody has to rediscover them.

## Summary of decisions

| Area | Decision |
|---|---|
| `apps/api` (the whole Cloudflare Worker: auth, billing, admin, AI proxy, mail, ops, account pages) | **Remove** |
| `packages/core/src/api` (request and response contracts for that Worker) and its `./api` export and `zod` dependency | **Remove** |
| Desktop Rust: `account/`, `entitlement/`, `api_client/`, hosted AI provider, hosted cost table, `Destination::Hosted`, plan checks in the AI gateway | **Remove** (the OS keychain wrapper `account::KeyringStore` is **Keep**, moved to `secrets`) |
| Desktop UI: Account tab, plan and meter UI, hosted mode, entitlement IPC and mocks | **Remove** |
| Desktop AI settings page | **Change** to one page, "Use my own OpenAI key" |
| Desktop database: no table exists only for accounts; `ai_workspace_setting.mode` and `ai_chat_message.mode` carry the values `own_key` and `hosted` | **Keep** unused (no migration), see requirement 5 |
| Old keychain entries and the `security/` folder written by sign-in | **Change**: removed at start-up (one-time clean-up of credentials for a service that no longer exists) |
| CI jobs, deploy scripts, wrangler config, Drizzle, D1 migrations, `.env.example` entries | **Remove** / **Change** |
| Docs about the hosted stack | **Remove** or move to `docs/archive/` |
| Landing `privacy.html`, `terms.html` | **Change** `privacy.html` (rewritten to match what the code does; the full legal pass is stage O8). **Remove** `terms.html` (it only described plans and payments; there are no terms of service) |

## 1. `apps/api` (Remove, every file)

The package is a single Cloudflare Worker (Hono, Better Auth, Drizzle on D1, Razorpay, Cloudflare Email, an OpenAI proxy). The desktop app does not import any of it. Counts are from `git ls-files apps/api` (184 files).

- `apps/api/` (11 files): `.dev.vars.example`, `.gitignore`, `.gitkeep`, `drizzle.config.ts`, `package.json`, `playwright.config.ts`, `tsconfig.json`, `vitest.config.ts`, `vitest.node.config.ts`, `vitest.workers.config.ts`, `wrangler.jsonc`
- `apps/api/drizzle/` (9 files): `0000_initial.sql`, `0001_auth.sql`, `0002_mail.sql`, `0003_account_data.sql`, `0004_ai_plans.sql`, `0005_billing_tables.sql`, `0006_subscription_change.sql`, `0007_ai_control.sql`, `0008_ai_proxy.sql`
- `apps/api/drizzle/meta/` (10 files): `0000_snapshot.json`, `0001_snapshot.json`, `0002_snapshot.json`, `0003_snapshot.json`, `0004_snapshot.json`, `0005_snapshot.json`, `0006_snapshot.json`, `0007_snapshot.json`, `0008_snapshot.json`, `_journal.json`
- `apps/api/e2e/` (5 files): `account-data.spec.ts`, `account.spec.ts`, `admin.spec.ts`, `billing.spec.ts`, `helpers.ts`
- `apps/api/scripts/` (6 files): `auth-cli.ts`, `check-drift.ts`, `create-razorpay-plans.ts`, `grant-entitlement.ts`, `list-legacy-plans.ts`, `restore-d1.ts`
- `apps/api/src/` (5 files): `app.ts`, `env.ts`, `errors.ts`, `index.ts`, `rate-limits.ts`
- `apps/api/src/account/` (6 files): `deletion.ts`, `export.ts`, `owner.ts`, `registry.ts`, `scheduled.ts`, `subscription.ts`
- `apps/api/src/admin/` (4 files): `access.ts`, `actions.ts`, `audit.ts`, `views.ts`
- `apps/api/src/ai/` (6 files): `control.ts`, `features.ts`, `openai.ts`, `period.ts`, `prices.ts`, `usage.ts`
- `apps/api/src/auth/` (3 files): `create-auth.ts`, `options.ts`, `session.ts`
- `apps/api/src/billing/` (17 files): `canceller.ts`, `checkout.ts`, `dates.ts`, `entitlement.ts`, `guard.ts`, `manage.ts`, `notices.ts`, `plans.ts`, `razorpay.ts`, `state.ts`, `student-domains.ts`, `student-sweep.ts`, `student-verify.ts`, `student.ts`, `sweeps.ts`, `token.ts`, `webhook.ts`
- `apps/api/src/db/` (2 files): `auth-schema.ts`, `schema.ts`
- `apps/api/src/lib/` (5 files): `client-ip.ts`, `crypto.ts`, `hash.ts`, `uuid.ts`, `validate.ts`
- `apps/api/src/mail/` (8 files): `cloudflare-mailer.ts`, `index.ts`, `local-mailer.ts`, `mailer.ts`, `queue.ts`, `reliable-mailer.ts`, `retry.ts`, `templates.ts`
- `apps/api/src/middleware/` (5 files): `cors.ts`, `logger.ts`, `rate-limit.ts`, `request-id.ts`, `same-origin.ts`
- `apps/api/src/ops/` (3 files): `backup.ts`, `retention.ts`, `spend-alarm.ts`
- `apps/api/src/routes/` (13 files): `account-deletion.ts`, `account-export.ts`, `account.ts`, `admin.ts`, `ai.ts`, `auth.ts`, `billing.ts`, `desktop.ts`, `entitlement.ts`, `health.ts`, `pages.ts`, `version.ts`, `webhooks.ts`
- `apps/api/test/node/` (16 files): `additive-migration.test.ts`, `admin-contracts.test.ts`, `ai-limits.test.ts`, `app-version.test.ts`, `auth-config.test.ts`, `backup-retention.test.ts`, `create-razorpay-plans.test.ts`, `grant-entitlement.test.ts`, `legacy-plans.test.ts`, `mail-import-guard.test.ts`, `no-gst-claims.test.ts`, `ops-drift.test.ts`, `plans.test.ts`, `restore-d1.test.ts`, `student-domains.test.ts`, `wrangler-config.test.ts`
- `apps/api/test/workers/` (41 files): `account-deletion.test.ts`, `account-export.test.ts`, `account-helpers.ts`, `account-registry.test.ts`, `admin-access.test.ts`, `admin-actions.test.ts`, `admin-helpers.ts`, `admin-views.test.ts`, `ai-concurrency.test.ts`, `ai-control.test.ts`, `ai-helpers.ts`, `ai-route.test.ts`, `app.test.ts`, `apply-migrations.ts`, `auth-desktop.test.ts`, `auth-flows.test.ts`, `auth-google.test.ts`, `auth-helpers.ts`, `billing-checkout.test.ts`, `billing-dates.test.ts`, `billing-helpers.ts`, `billing-lifecycle.test.ts`, `billing-student.test.ts`, `billing-token.test.ts`, `billing-webhook.test.ts`, `client-ip.test.ts`, `db.test.ts`, `desktop-helpers.ts`, `entitlement.test.ts`, `env.d.ts`, `fake-openai.ts`, `fake-razorpay.ts`, `mail-retry.test.ts`, `mail.test.ts`, `ops-backup.test.ts`, `ops-benchmarks.test.ts`, `ops-spend-alarm.test.ts`, `pages.test.ts`, `pipeline.test.ts`, `rate-limit.test.ts`, `razorpay-client.test.ts`
- `apps/api/web/` (4 files): `account.css`, `build.mjs`, `pages.mjs`, `tsconfig.json`
- `apps/api/web/src/` (5 files): `admin.ts`, `billing.ts`, `main.ts`, `messages.ts`, `ui.ts`

Routes served (all Remove): `/api/auth/*` (Better Auth: email code, Google, passkey), `/api/account` and `/api/account/devices`, `/api/account/export`, `/api/account/deletion`, `/api/billing/*` (checkout, manage, student verification), `/api/webhooks/razorpay`, `/api/entitlement`, `/api/ai/*` (hosted proxy, usage meter, control), `/admin/*` and `/api/admin/*` (behind Cloudflare Access), `/api/version`, `/api/health`, `/api/desktop/*` (sign-in hand-over) and the account pages (`pages.ts`, `web/`).

D1 tables (all Remove; names from `apps/api/drizzle/*.sql`): `user`, `session`, `account`, `verification`, `passkey`, `two_factor`, `device`, `desktop_login_code`, `workspace`, `mail_message`, `mail_suppression`, `account_deletion`, `account_export`, `subscription`, `entitlement`, `billing_profile`, `billing_event`, `payment`, `student_verification`, `ai_control`, `ai_reservation`, `ai_usage_ledger`, `ai_usage_period`, `audit_event`, `rate_limit`. None of them exists in the desktop database.

Dependencies that go with it (Remove from `apps/api/package.json`, and from the lockfile): `better-auth`, `@better-auth/drizzle-adapter`, `@better-auth/passkey`, `drizzle-orm`, `drizzle-kit`, `auth` (Better Auth CLI), `hono`, `wrangler`, `@cloudflare/vitest-plugin`, `@axe-core/playwright` (only the Worker's pages used it), `esbuild` (only `web/build.mjs`; the desktop app builds with Vite), and `zod` (also used by `packages/core/src/api`). `@playwright/test` and `vitest` stay in the workspace because the desktop app uses them.

Everything in `apps/api` that touches wrangler, Workers, D1, Drizzle, Better Auth, Razorpay, mail, admin and the AI meter is therefore covered by the single decision above.

## 2. Shared packages and tools

| Path | What it is | Decision |
|---|---|---|
| `packages/core/src/api/` (`account.ts`, `admin.ts`, `ai.ts`, `billing.ts`, `envelope.ts`, `version.ts`, `index.ts`, tests, `fixtures/*.json`) | Zod contracts for the Worker's API; the desktop imports its own types from `generated/types.ts`, not from `./api` | **Remove** (used only by `apps/api` and by Rust tests `api_client_tests.rs` and `entitlement_tests.rs`, which are removed too) |
| `packages/core/package.json` `exports["./api"]`, `zod` | Export and dependency for the above | **Remove** |
| `packages/core/src/generated/types.ts` | Types generated from Rust by `ts-rs` | **Change**: regenerated after the Rust removal (drops `AccountState`, `BillingInfo`, `EntitlementView`, `DeviceInfo`, `HostedUsage`, `OffReason`, `Destination`, `AccountStatus`, host switch `Account`) |
| `packages/core/src/index.ts` `IPC_COMMANDS` | Names of IPC commands | **Change**: drops `GET_ACCOUNT`, `START_SIGN_IN`, `CANCEL_SIGN_IN`, `SIGN_OUT`, `LIST_DEVICES`, `REVOKE_DEVICE`, `OPEN_ACCOUNT_PAGE`, `GET_ENTITLEMENT`, `REFRESH_ENTITLEMENT`, `CHECK_MY_PLAN`, `GET_AI_USAGE` |
| `packages/sync/` | Empty placeholder package (one exported constant and one test). Not used by `apps/api`; not used by any other package | **Keep** (out of scope: nothing here is paid and no account depends on it; listed in the report as an unrelated leftover) |
| `packages/ui`, `packages/citations` | Desktop and editor code | **Keep**. Their only hits are "account" or "plan" in ordinary English (`requiredFields.ts` "account", `tokens.css`, `README.md`) |
| `tools/make-entitlement-key.mjs`, `tools/make-token-fixtures.mjs` | Generate the entitlement signing key and token fixtures | **Remove** |
| `tools/phase5-exit-check.md` | Phase 5 (accounts, billing) exit script | **Remove** (recorded in `docs/archive/` form via the archive tag) |
| `tools/sync-load/` | Untracked build output of an earlier sync load test (`dist`, `node_modules`) | **Remove** if present on disk; it is not tracked |
| `tools/ai-eval/fetch-samples.mjs`, `tools/seed.ts`, `tools/bench-*.ts`, `tools/*-check.md`, `scripts/dev/add_test_retraction.py` | Desktop tools | **Keep** |
| `spikes/*` | Time-boxed experiments | **Keep** (no hits for the removed features outside `docs/spikes/*` prose, which says "account" in the ordinary sense) |
| `apps/extension` | Browser connector for the desktop app (talks to `127.0.0.1` only) | **Keep**. `SAFARI.md` mentions "developer account" for Apple, not a Notebarn account |
| `pnpm-workspace.yaml` | `allowBuilds.workerd: false`, overrides for `cross-spawn` and `ws` | **Change**: drop `workerd` and re-check the two overrides after the lockfile is regenerated |
| `pnpm-lock.yaml` | Lockfile | **Change**: regenerated without the Worker's dependencies |
| `turbo.json`, root `package.json` scripts, `vitest.workspace.ts` | Workspace wiring | **Change** only if they name `apps/api` (checked) |
| `biome.json` | Ignores `apps/api/**` | **Change**: the line goes |
| `.gitignore` | `.wrangler/`, `/apps/api/*.sql`, `/apps/api/deleted-since-backup.txt` | **Change**: the three lines go |
| `.env.example` | Documents Cloudflare, Better Auth, Razorpay, entitlement, mail, admin, OpenAI-proxy and `NOTEBARN_API_BASE_URL` variables | **Change**: only the variables that still exist stay (`NOTEBARN_AI_MOCK`, the evaluation variables) |
| `.github/dependabot.yml` | npm, cargo and Actions updates | **Keep** |

## 3. CI and deployment

| Where | What | Decision |
|---|---|---|
| `.github/workflows/ci.yml` job `api` ("API Checks": Worker tests, D1 migration checks, Drizzle schema drift, wrangler dry-run for staging and production) | Worker CI | **Remove** |
| `.github/workflows/ci.yml` jobs `quality`, `rust`, `rust-windows` | Desktop checks | **Keep** |
| `.github/workflows/ai-eval.yml` path filter `apps/api/src/ai/prices.ts` | Re-run the AI evaluation when the hosted price table changes | **Change**: path filter removed |
| `.github/workflows/release.yml`, `desktop-build.yml` | Desktop installers; signing secrets (`APPLE_*`, `WINDOWS_*`, `TAURI_SIGNING_*`) | **Keep** (release engineering is stage O7; none of them is an account or hosted secret) |
| `apps/api/wrangler.jsonc`, `.dev.vars.example`, `drizzle.config.ts`, `scripts/*` (deploy, restore, drift, create plans, grant entitlement) | Deploy and ops scripts | **Remove** with `apps/api` |
| `docs/deploy-landing.md` | How the static site is deployed (Cloudflare Pages) | **Keep**, **Change** only where it mentions the Worker |
| `.github/pull_request_template.md` | PR checklist | **Change** only if it mentions hosted checks (checked) |

## 4. Desktop app, Rust (`apps/desktop/src-tauri`)

| Path | What it does | Decision |
|---|---|---|
| `src/account/` (`commands.rs`, `identity.rs`, `mod.rs`, `service.rs`, `store.rs`) | Sign-in over a browser hand-over, session token in the keychain, devices, account page links, deep-link handling for sign-in | **Remove**, except `store.rs`'s `SecretStore`, `KeyringStore` and `MemoryStore`, which hold the OpenAI and OpenAlex keys: **Keep**, moved to `src/secrets.rs`, same keychain service name (so keys people already saved still work) |
| `src/entitlement/` (`commands.rs`, `keys.rs`, `mod.rs`, `service.rs`, `token.rs`) | Signed plan token, offline check, trusted public keys, daily refresh, clock guard | **Remove** |
| `src/api_client/mod.rs` | HTTP client for Notebarn's server, error envelope | **Remove** |
| `src/ai/provider/hosted.rs`, `src/ai/hosted_cost.rs` | The hosted `LlmProvider`, `HostedBackend`, usage meter reads, share-of-allowance estimate | **Remove** |
| `src/ai/mod.rs` | `Destination`, `AccessCheck`, `AiError::{PlanOff, HostedNotOnPlan, SignedOut, CapReached, NotAllowed, PlanRequired}`, `off_reason_text` | **Change**: no `Destination`, no plan or hosted errors; the other errors stay |
| `src/ai/gateway.rs` (+ `gateway/tests.rs`) | The one gateway to the provider: app switch, plan token, workspace switch, "No AI" flag, preview and consent, call | **Change**: the plan-token step and the hosted branch go; every other step, the preview and the consent rule stay in the same order |
| `src/ai/settings.rs` | App-wide switch, per-workspace settings (`mode`, `model`, `skip_preview_destination`) | **Change**: `mode` goes; "Don't ask again" becomes a yes/no for the own-key route; a stored `hosted` value is never treated as consent |
| `src/ai/models.rs` | Model list with a `hosted` flag | **Change**: the flag and `for_destination` go |
| `src/ai/commands.rs` | IPC for AI settings (returns the entitlement view and hosted models), `get_ai_usage`, `check_my_plan` | **Change**: entitlement, hosted models and `get_ai_usage` go |
| `src/ai/features.rs`, `keys.rs`, `limits.rs`, `host.rs`, `chat/`, `collect/`, `matrix/`, `reading/`, `study_cards/`, `writing/`, `exclusion.rs`, `retrieval.rs`, `safety.rs`, `safety/refusal.rs`, `sources.rs`, `testing.rs`, `transport.rs`, `prompts/`, `provider/{mod,openai,mock}.rs`, `adversarial/` | The AI features and their safety tests | **Keep**; **Change** only where they name `Destination`, `AccessCheck`, `MockHostedBackend` or `EntitlementService` (test rigs and result types) |
| `src/lib.rs` | Registers the modules, builds `AccountService`, `EntitlementService`, `ApiHostedBackend`, daily plan refresh, sign-in deep-link handling, 11 IPC commands | **Change**: all of it goes except the deep-link plugin for other links (the `notebarn://` links for the browser connector and quick capture stay) |
| `src/net_hosts.rs` | The list of every host the app can reach; has the `notebarn_api` host, the `Account` switch, the `localhost` "development build of Notebarn's own service" note | **Change**: both go |
| `src/resolvers/credentials.rs` | OpenAlex key in the keychain | **Change**: imports `secrets` instead of `account` |
| `src/cited/mod.rs`, `src/search/embedding/mod.rs`, `src/study/*`, `src/integrity/mod.rs`, `src/ai/retrieval.rs`, `src/retraction/download.rs` | Comments saying "no plan, no account" and a test string "Please sign in" | **Change** (comments reworded) / **Keep** (the retraction test string is a fake web page) |
| `src/models.rs`, generated `ts-rs` types | `AccountState`, `EntitlementView`, ... | **Change** (regenerated) |
| `Cargo.toml` `ed25519-dalek` | Verifies the entitlement token only | **Remove** |
| `Cargo.toml` `tiny_http`, `reqwest`, `keyring`, `base64`, `getrandom`, `sha2` | Still used by the browser connector, the scholarly lookups, the OpenAI key store, the embedding model check | **Keep** (each re-checked after the removal; any that has become unused is removed and listed in the PR) |
| `Cargo.toml` `license = "MIT"`, `repository` | Placeholder metadata | **Keep** (license fields are stage O6) |
| `tauri.conf.json` `plugins.updater.endpoints` (`https://releases.example/...`, `active: false`) | Update check host, switched off | **Keep** for now: stage O7 replaces it with an opt-in check against GitHub Releases or the static site. Listed in the report; it is inactive and makes no request |
| `tauri.conf.json` `plugins.deep-link` (`notebarn` scheme) | Links from the browser connector and quick capture | **Keep** |
| `tauri.conf.json` CSP `connect-src 'self' ipc: http://ipc.localhost` | The webview may reach only the app and IPC | **Keep** |
| `capabilities/default.json` | `deep-link:default` etc. | **Keep** |
| `migrations/0001`..`0025` | Desktop database migrations | **Keep, never edited.** `0017_ai_settings.sql` (`mode`, `skip_preview_destination` accept `own_key` and `hosted`), `0018_ai_chat.sql` (`mode` on messages), `0020_study.sql` and `0021_collect_run.sql` mention "account" or "hosted" only in comments |
| `tests/account_tests.rs`, `tests/api_client_tests.rs`, `tests/entitlement_tests.rs`, `tests/entitlement_benchmarks.rs` | Tests of the removed code | **Remove** |
| `tests/ai_structure_tests.rs` | Fails if an AI endpoint or provider call appears outside `src/ai` | **Change** (the hosted host list goes; the structural rule stays) |
| `tests/net_hosts_tests.rs` | Reads the source and fails when a host is named that the list does not know | **Keep**, extended by the network-capture test (`tests/network_capture_tests.rs`, new) |
| `tests/ai_eval.rs`, `tests/ai_eval/rig.rs`, `tests/export_types.rs`, `tests/integrity_job_tests.rs`, `tests/migration_tests.rs`, `tests/references_database_tests.rs`, `tests/semantic_search_tests.rs`, `tests/source_hints_live.rs`, `tests/fixtures/csl_50_items.json` | Mention `Destination`, an `entitlement` rig, or "account" in ordinary English | **Change** where they build the entitlement or `Destination`; **Keep** otherwise |

## 5. Desktop app, interface (`apps/desktop`)

| Path | What it does | Decision |
|---|---|---|
| `src/components/settings/AccountSettings.tsx`, `src/lib/accountMock.ts` | The Account tab and its browser-test mock (sign in, plan, devices, billing, data export, deletion) | **Remove** |
| `src/components/settings/SettingsModal.tsx` | The Account tab trigger and content | **Change**: tab removed |
| `src/components/ai/AiMeter.tsx` | The hosted usage meter | **Remove** |
| `src/components/ai/AiSettings.tsx` | AI settings (plan card, mode radio, meter, check my plan, hosts list with the hosted line) | **Change**: one page, "Use my own OpenAI key" |
| `src/components/ai/AiPreviewDialog.tsx` | "What will be sent" preview, with a hosted destination line and a share-of-allowance line | **Change**: destination line says it goes to OpenAI with your key; share line goes |
| `src/components/ai/chat/AskSourcesPanel.tsx`, `ChatMessageView.tsx`, `src/components/ai/reading/ReadingHelpPanel.tsx` | Meter and hosted wording | **Change** |
| `src/components/database/MatrixFill.tsx`, `src/components/study/*`, `src/lib/writingAvailability.ts` | Read the entitlement to say why AI is off | **Change**: the reason is only "add your key" or "switched off" |
| `src/components/onboarding/WelcomeDialog.tsx`, `src/lib/onboarding.ts` | "do not need an account" wording | **Keep** (accurate), reworded if it names plans |
| `src/components/integrity/OnlineLookupsSettings.tsx` | Lists every host; has a case for the `account` switch | **Change**: the case goes |
| `src/components/quickcapture/QuickCaptureWindow.tsx`, `src/lib/inbox.ts` | Quick capture; `inbox.ts` names the `notebarn.in` web address in a test string | **Keep** / **Change** (the address is checked in requirement 6) |
| `src/App.tsx` | Comment and handler for sign-in deep links | **Change** |
| `src/lib/ipc.ts` | `getAccount`, `startSignIn`, `cancelSignIn`, `signOut`, `listDevices`, `revokeDevice`, `getEntitlement`, `refreshEntitlement`, `checkMyPlan`, `getAiUsage`, `openAccountPage` and the `mockAccount` import | **Change**: all of them go |
| `src/lib/i18n.ts` | Strings under `account.*`, `settings.tab_account`, `ai.plan`, `ai.check_plan`, `ai.mode_hosted*`, `ai.meter_*`, `ai.hosts_hosted`, `ai.where_hosted`, `ai.preview_to_hosted`, `ai.preview_share`, `chat.where_hosted`, `writing.off_plan`, `online.where_account`, `net.host.notebarn_api.*`, `study.ai_off_hint` ("every plan") | **Change**: removed or reworded; words like "plan" and "pro" no longer appear in user-facing copy |
| `src/lib/aiMock.ts`, `aiChatMock.ts`, `aiCollectMock.ts`, `aiMatrixMock.ts`, `aiReadingMock.ts`, `aiStudyMock.ts`, `aiWritingMock.ts`, `integrityMock.ts` | Browser-test mocks of the IPC layer, with entitlement, destination and meter state | **Change** |
| `src/lib/canvasExport/drawScene.ts`, `components/reader/textLayer.css`, `public/pdf.worker.min.mjs` | The word "account" or "plan" inside code comments or minified third-party code | **Keep** (no relation; the vendored PDF.js worker is third-party) |
| `e2e/account.spec.ts`, `e2e/ai-meter.spec.ts`, `e2e/ai-plan.spec.ts` | Browser tests of the Account tab, the meter and the plan card | **Remove** |
| `e2e/ai-settings.spec.ts`, `ai-chat.spec.ts`, `ai-collect.spec.ts`, `ai-matrix.spec.ts`, `ai-reading.spec.ts`, `ai-writing.spec.ts`, `study-ai.spec.ts`, `study.spec.ts`, `retraction-notices.spec.ts`, `search-settings.spec.ts` | AI and settings tests that set an entitlement or a destination in the mock | **Change** |
| `e2e/no-network.spec.ts` | Webview tripwire: no request leaves the app origin | **Keep**, **Change**: also covers the AI settings page, and its comment no longer talks about accounts |
| `README.md` | Desktop README | **Change** if it names plans or sign-in |
| `package.json` | Scripts and dependencies | **Keep** (no dependency exists only for accounts; checked) |

## 6. Landing page (`apps/landing`)

| Path | Decision |
|---|---|
| `index.html`, `404.html`, `assets/css/site.css` | **Change**: the text O0 already rewrote is checked for the words "plan", "pro", "premium", "subscribe", "price", "upgrade" and for `$` or rupee amounts; `site.css` and `404.html` mention "account" only in class names or ordinary English (checked) |
| `privacy.html`, `terms.html` | **Done.** `privacy.html` was rewritten to say what is true now: no account, no server, AI only with your own key, the website on Cloudflare Pages, and the lookups the person starts. `terms.html` was deleted together with its footer links on every page and its sitemap entry, because every clause was about plans, payments or the monthly limit; stage O8 writes the short software notice that replaces it |
| `_headers`, `_redirects`, `sitemap.xml` | **Change** only if they name the account hostnames (checked) |
| `docs/design/og.html` | **Keep** (share image; checked for a price) |

## 7. Documentation

| Path | Decision |
|---|---|
| `docs/billing.md`, `docs/auth.md`, `docs/admin.md`, `docs/account-data.md`, `docs/api.md`, `docs/ops.md`, `docs/email-deliverability.md`, `docs/ai-cost-report.md` (its cost table is of hosted runs too) | **Done**: moved with `git mv` to `docs/archive/`, each with an ARCHIVED banner; links from the remaining docs point to the new path, so the decisions stay readable. They describe code that no longer exists |
| `docs/archive/pricing-hosted-ai.md` | **Keep** (the task requires it) |
| `docs/phase-5-tracker.md`, `docs/phase-5-audit.md`, `docs/phase-5-retro.md` | **Done**: moved to `docs/archive/` with a banner (history of work that has been removed); the tracker rows are Descoped in `docs/open-source-tracker.md` |
| `docs/phase-3-*`, `phase-4-*`, `phase-6-*`, `phase-7-*` trackers, audits and retros | **Keep** as the record of stages already built while the hosted service existed. Their rows for hosted AI are Descoped in the open-source tracker. `tools/check-no-paid.mjs` allows the words in `docs/phase-*` as one named exception (about 210 lines); the live Phase 7 rows are rewritten in stage O2 |
| `docs/decisions/0009-*.md`, `0010-free-offline-app-ai-only-paid.md`, `docs/adr/0010-open-source.md` | **Keep** (ADRs; superseded banners already added in O0) |
| `docs/ai.md`, `docs/ai-safety.md`, `docs/ai-evals.md`, `docs/ai-sample-papers.md` | **Change**: hosted mode, plan gate, meter and caps removed; own-key behaviour, consent, "No AI" and evaluation stay |
| `docs/db-schema.md`, `docs/library-database.md`, `docs/canvas-model.md`, `docs/integrity.md`, `docs/alpha-guide.md`, `docs/landing-design-plan.md`, `docs/deploy-landing.md`, `docs/ci-and-launch.md`, `docs/release-signing.md`, `docs/02-tech-stack.md`, `docs/01-product-context.md`, `docs/03-design-system.md`, `docs/04-roadmap.md`, `docs/05-git-workflow.md`, `docs/user-tests/phase3.md`, `docs/spikes/*` | **Change** where they describe the Worker, accounts, plans or prices; **Keep** where the hit is ordinary English |
| `docs/license-audit.md`, `docs/secret-scan-report.md` | **Keep** (they name the removed dependencies and the Cloudflare identifiers on purpose). **Done**: the license audit now records the measured result, 209 npm packages and 6 Rust crates removed, none added |
| `docs/open-source-tracker.md` | **Change** (evidence, Descoped rows) |
| `README.md`, `START-HERE.md`, `CHANGELOG.md`, `THIRD_PARTY_NOTICES.md`, `AGENTS.md` | README and START-HERE: **Done** (the `apps/api` line, the pricing wording and the Phase 5 and 6 rows). `CHANGELOG.md`: **Keep** (history), with an "Unreleased" entry for O1. `THIRD_PARTY_NOTICES.md`: **Keep** unchanged: it lists only what the app bundles and never listed the Worker's dependencies. `AGENTS.md`: **Keep** (its rules say what is forbidden) |
| `prompts/*` | **Keep** (instructions that built the earlier stages; each is bannered as superseded in O0 or archived in the wrap-up step) |
| `docs/removal-inventory.md` (this file), `docs/infra-teardown.md` (new) | **New** |

## 8. Settings, strings and keychain

| Item | Decision |
|---|---|
| Keychain service `in.notebarn.account` | **Keep** the name: it holds the OpenAI key (`openai_api_key`) and the optional OpenAlex key (`openalex_api_key`); renaming it would lose saved keys. Documented in `src/secrets.rs` |
| Keychain entries for sign-in: `session_token`, `device_id`, `deletion_scheduled_for`, `pending_revocation`, `entitlement_token`, `newest_time_seen`, `entitlement_last_attempt` | **Remove** at first start after the update (delete only these seven names; never `openai_api_key` or `openalex_api_key`) |
| App data folder `security/` (clock guard and token cache) | **Remove** at first start after the update |
| App setting `ai_app_enabled` ("Use AI in Notebarn") | **Keep** |
| Workspace AI switch, per-document "No AI" flag, "what will be sent" preview, "Don't ask again" | **Keep** |
| Environment variables `NOTEBARN_API_BASE_URL`, `NOTEBARN_ENTITLEMENT_PUBLIC_KEYS` (build time) | **Remove** |
| Environment variable `NOTEBARN_AI_MOCK` (debug builds only) | **Keep** (answers every AI request with a built-in mock after all checks; no key, no money) |
| Deep link `notebarn://auth...` | **Remove**; other `notebarn://` links **Keep** |
| Strings | Everything under "Desktop app, interface" above |

## 9. Words that stay on purpose (so a search is not misread)

These hits are **Keep**. They are not about money or accounts.

- "plan" as a plan of work: `FillPlan` and the matrix fill "plan" step, `VerificationPlan`, `LinkPlan`, `DoajDownloadPlan`, `RetractionDownloadPlan`, `planMembership` and `planAddAll` on the canvas, the collect step `Plan`, `integrity/plan.rs`. User-facing copy for these is reworded where it says only "plan" so a person never reads a pricing word (for example "plan" becomes "what will be filled" or "steps").
- "account" in "your OpenAI account", "your OpenAlex account", "an Apple developer account", "no account".
- "hosted" in "self-hosted fonts" if present, and "pro" inside other words ("process", "provider", "property").
- "subscribe" and "subscription" in React and RSS code (`useSyncExternalStore` subscribe functions, `katexRender.ts`, `researchIndex.ts`).
- "price" and "cost" in the AI cost estimate shown in the "what will be sent" preview when it is the user's own OpenAI usage: the preview shows estimated tokens only, never money.

## 10. Verification of this inventory

After the deletion, `tools/check-no-paid.mjs` (`pnpm check:no-paid`, run first by `pnpm check` and by the CI quality job) searches every tracked file for the patterns in the script and fails if a file outside its allowed list matches. The task text names three allowed places: the archive docs, the changelog and the ADRs. The script allows those, and the extra entries below, each with its reason written next to it in the script. The founder is asked to confirm them in the O1 report.

- Records of work and plans: `docs/removal-inventory.md`, `docs/infra-teardown.md`, `docs/open-source-tracker.md`, `docs/license-audit.md`, `docs/secret-scan-report.md`, `AGENTS.md`, `prompts/` (the instructions that built earlier stages, bannered as superseded) and `docs/phase-*` (audits, retros and trackers of stages built while the hosted service existed, about 210 lines).
- Code and tests that must name the old things to remove or reject them: the start-up clean-up of old keychain entries, the legacy `hosted` value in two settings columns, the test of a library made while hosted AI existed, the Settings test that asserts the words are absent, and the network audit that names the forbidden servers.
- Words that mean something else: macOS app-sandbox entitlements (Safari extension, signing), signing in to Apple's pages, GitHub's own billing of Actions minutes, deploying the static site with Cloudflare Pages and Wrangler, a publisher page behind a login, evaluation questions and model token prices, and real titles in test data.

Each exception was tested by removing it: seven entries that were no longer needed were deleted, and the script fails if one is added back wrongly or a forbidden word is added to a file outside the list (shown in the tracker's O1-ACC-03 row).
