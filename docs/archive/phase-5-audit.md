> **ARCHIVED, NOT USED (2026-12-09).** Notebarn is open source and **nothing is paid** (`docs/adr/0010-open-source.md`). It runs no server for the app and has no accounts, plans or hosted AI. This document describes the Phase 5 audit of the accounts, billing and admin work, all of it removed. That code was removed in stage O1 and is recoverable from the tag `archive/hosted-api`. Kept as a record of the decisions; do not follow it as instructions. Moved from `docs/phase-5-audit.md`.

# Phase 5 audit: repository state, sync readiness and prompt reconciliation

> **Descoped on 2026-12-09 (`docs/adr/0010-open-source.md`):** nothing is paid, so this hosted part of Notebarn (accounts, billing, hosted AI, the admin panel or the API) is removed in stage O1 (see `docs/open-source-tracker.md`). Kept only as a historical record; do not build from it.

- **Audit date**: 2026-11-22
- **Branch**: `docs/phase-5-reconcile`
- **Scope**: reconcile Phase 5 (Sync, accounts, billing) in `prompts/04-phases-4-to-10.md` with the code that exists after Phases 0 to 4. Nothing was built.
- **Read first**: `AGENTS.md`, `docs/02-tech-stack.md`, `docs/03-design-system.md`, `docs/04-roadmap.md`, `docs/spikes/SUMMARY.md`, `docs/spikes/offline-merge.md`, `docs/decisions/0007-hybrid-offline-sync.md`, `docs/release-signing.md`, `docs/ci-and-launch.md`, `docs/db-schema.md`, `docs/phase-3-audit.md`, `docs/phase-3-tracker.md`, `docs/phase-3-retro.md`, `docs/phase-4-audit.md`, `docs/phase-4-tracker.md`, `docs/phase-4-retro.md`. There are no Phase 1 or 2 audit or tracker files.
- **Output**: `prompts/06-phase-5-accounts-billing.md` (the prompts; renamed from `06-phase-5-sync-accounts-billing.md` on 2026-11-23) and `docs/phase-5-tracker.md` (the tracker).

How to read this file: a statement with a path, a line or a command was checked in the repo on `main` at `archive@03426c5` (archive PR 60 merged). The full schema was rebuilt by applying migrations 1 to 16 to an in-memory SQLite database and reading `pragma table_info` for every table. Version and advisory data were read on 2026-11-22 with `npm view`, `cargo search` and the GitHub advisory database (`gh api /advisories`). A statement marked **not verified** was not run.

---

## 1. Executive summary

1. **There is no backend code.** `apps/api/` contains only `.gitkeep`. `packages/sync/` is a stub that exports a package name and a version string. Every outline item is a create, except the sync columns and the updater configuration, which exist but are not what the docs say.
2. **The clock is not the clock the design describes, and switching it will break ordering.** `generate_hlc` (`apps/desktop/src-tauri/src/models/hlc.rs:16`) returns `<RFC 3339 ms>-0000-<node_id>`, for example `2026-11-22T10:00:00.000Z-0000-node0`. ADR 0007, `docs/02-tech-stack.md` and the S5 spike use fixed-width hex `TTTTTTTTTTTT:CCCC:NODEID`. `docs/db-schema.md` line 11 documents the RFC 3339 form, so the docs disagree with each other. All 163 call sites pass `"node0"` (directly or through `NODE_ID` in `db/canvas.rs:33`), the counter is always `0000`, and nothing advances the clock on receive. **A hex HLC such as `019a…` sorts before every stored RFC 3339 value (`2026…`)**, so if the format changes without rewriting stored values, every new edit loses every last-writer-wins comparison against old data. This is the single most dangerous finding.
3. **`sync_op` exists and nothing writes it.** Migration 1 created `sync_op(entity_type, entity_id, op_type, payload, applied_locally, synced_to_cloud, …, hlc)` with an index on pending rows. The only reference in Rust is `tests/migration_tests.rs`. It has no device id, field name, batch id or schema version.
4. **`field_hlc` does not exist** in any migration or source file, although ADR 0007 and the tech stack rely on it. Canvas writes, undo, paste and restore overwrite whole rows (Phase 4 retro).
5. **Deletes are not all tombstones.** Most synced tables have `deleted_at` and `hlc`. But a Trash purge hard-deletes (`db/trash.rs` lines 204 to 254: page branches, references with their attachments, rows, canvases), so another device can never learn of a purge and would push the row back. Several tables have no `deleted_at` (section 3).
6. **Workspace identity is per device.** On first run `App.tsx:333` creates a workspace with a new UUIDv7. A second device has a different workspace id, so "sign in on a second device" needs a join flow the outline does not describe. Built-in databases are keyed by workspace id (`'db-references-builtin-' || w.id`, migration 13), which helps once both devices share one id.
7. **The desktop sign-in path has two defects today.** (a) `tauri-plugin-single-instance` is registered after `tauri-plugin-deep-link` and without its `deep-link` feature (`lib.rs:148` and `:150`; `Cargo.toml`). According to the Tauri deep-link documentation, on Windows a `notebarn://` link opened while the app runs then starts a second process, which only focuses the window, and the URL is lost. **Not verified in the real app.** (b) Both `lib.rs:228` (`log::info!("Deep link URL opened: {}", url)`) and `App.tsx` (`console.log('Opened via deep link:', urls)`) log the full URL, which would log a sign-in code.
8. **The updater is configured but not installed.** `tauri.conf.json` has `plugins.updater` with `"active": false` (a Tauri v1-style key) and the endpoint `https://releases.example/{{target}}/{{arch}}/{{current_version}}`, no `pubkey`, and `bundle.createUpdaterArtifacts: false`. Neither `tauri-plugin-updater` nor `@tauri-apps/plugin-updater` is a dependency, and no capability grants it. `release.yml` already passes `TAURI_SIGNING_PRIVATE_KEY` when the secret exists.
9. **The webview cannot reach the network.** The CSP is `connect-src 'self' ipc: http://ipc.localhost`. Either the Rust core makes every network call (it already has `reqwest` with rustls) or the CSP is widened. The prompts choose Rust (local-first, one place to enforce "no request without an account").
10. **Better Auth: pin 1.7.27 or later.** Latest is 1.7.27 (2026-11-20). Two critical advisories (GHSA-965c-763c-88jm, OAuth state usable as a magic link; GHSA-r4xp-prcw-77qf, OAuth Proxy sign-in as another user) were published 2026-10-27 and fixed in 1.7.7. 28 advisories in total since 2024, most in plugins Notebarn does not need (section 7).
11. **Phase 4 is not closed on record.** `v0.5.0-canvas` is not tagged (remote tags end at `v0.4.0-editor`), the app version is still `0.1.0` in all four manifests, 15 Phase 4 tracker rows are open, the decisions register P-1 to P-12 has no recorded answer, and no macOS run or two-device run has ever been made. The Phase 4 retro asks for a Mac, a second device and full CI before Phase 5 starts.
12. **Duration**: outline 8 to 10 weeks; roadmap (re-estimated after Phase 4) 5 to 7 weeks, of which about one week is fitting the sync design to the schema. The roadmap is newer and wins. The prompts do not depend on either number.

---

## 2. Sync readiness: what the S5 spike proved and what it did not

| Item | S5 spike (`docs/spikes/offline-merge.md`) | Repo today |
|---|---|---|
| Language | TypeScript on Node 22 with `node:sqlite` (`spikes/offline-merge/src/sync/*.ts`) | Desktop core is Rust. Outline item 7 asks for a **Rust** client. The spike code cannot be "promoted" to the client; it can seed `packages/sync` for the Worker side only |
| Clock | Kulkarni HLC, hex, fixed width, monotonic, node id per client | RFC 3339 wall clock, counter `0000`, node `node0` everywhere |
| Field merge | `field_hlc(entity_id, field_name) -> hlc` | No table |
| Tombstones | `deleted_at = deleteHlc`, resurrect if edit is later | `deleted_at` holds an RFC 3339 time in most modules (not an HLC); purge hard-deletes |
| Out-of-order repair | Stub row, keep higher-HLC fields on late insert | Not present; many tables have `NOT NULL` columns and foreign keys that a stub cannot satisfy (for example `annotation.attachment_id NOT NULL REFERENCES attachment`) |
| Idempotence | Server keeps applied op ids | Nothing |
| Schema | A small test schema | 52 tables after migration 16; the spike never saw migrations 7 to 16 |
| Scale | 16,000 ops, 100 % convergence, 27 drops healed | Phase 4's benchmark canvas alone is 8,500 rows; one drag of 5,000 cards is 5,000 row writes |
| Platforms | Windows only; macOS checklist never run | Same |

The spike's algorithm is the plan. Its evidence does not transfer to the real schema until the merge rules are re-run against it (prompt 5.5 and 5.7).

---

## 3. Database migrations and tables

Migrations 1 to 16 exist in `apps/desktop/src-tauri/migrations/` and are registered in `src/migrations/mod.rs`; versions are kept in `schema_migrations`; `migrations/backup.rs` backs up before any migration above version 1. **Next migration: 17.** The outline gives no numbers; D1 migrations in `apps/api` are a separate numbered series starting at `0000` (drizzle-kit naming).

### Every local table, by sync columns

`ws` = has `workspace_id`, `hlc`, `del` = has `deleted_at`. The proposed class is a starting point for prompt 5.4, which must confirm each one.

| Table | ws | hlc | del | Proposed class |
|---|:-:|:-:|:-:|---|
| `workspace` | – | y | y | Synced (identity; see C-0.7) |
| `page`, `database`, `property`, `row`, `view` | y | y | y | Synced, field-level |
| `reference`, `creator`, `collection`, `tag`, `reference_identifier`, `reference_note`, `reference_relation` | y | y | y | Synced, field-level |
| `collection_item`, `reference_tag`, `row_relation`, `link` | y | y | y | Synced, set membership (add or remove wins by HLC) |
| `attachment`, `annotation`, `highlight_card` | y | y | y | Synced, field-level; file content goes through blob sync |
| `blob` | y | y | y | Synced metadata; bytes through R2. `sha256 UNIQUE` is global, not per workspace |
| `canvas`, `canvas_item`, `canvas_connector` | y | y | y | Synced, field-level; `viewport`, `text_preview`, `source_snapshot` excluded (Phase 4 retro) |
| `page_yjs_snapshot`, `page_yjs_update`, `canvas_item_yjs_snapshot`, `canvas_item_yjs_update` | y | y | – | Synced as Yjs updates; deleted with their owner |
| `page_version` | y | y | – | Local history; server history is prompt 5.9 |
| `reference_custom_property` | y | y | – | Synced; needs a tombstone or a delete op |
| `property_relation_config`, `property_rollup_config` | – | y | – | Synced with their property; no workspace id |
| `settings` | y | y | y | Split: per-device keys local, workspace keys synced. **`db/settings.rs` reads a table named `setting`, which does not exist** (seen in the Phase 4 audit, still present) |
| `inbox_item` | y | y | y | Synced |
| `daily_note` | y | – | – | Synced; primary key `(workspace_id, note_date)` points at a `page_id`, so two devices create two pages for one day |
| `duplicate_dismissal`, `merge_log`, `source_record` | y | y | – | Decide in 5.4 (merge history matters if a merge is undone on another device) |
| `sample_record` | y | – | – | Decide in 5.4 |
| `background_job`, `metadata_queue`, `metadata_cache`, `recent_search`, `saved_search`, `unmatched_pdf`, `task_reminder_fired`, `rollup_cache`, `pdf_page_text` | some | – | – | Local or derived (rebuilt per device) |
| `*_fts` (5 FTS5 tables) | – | – | – | Derived |
| `sync_op` | y | y | y | The outbox; must be altered (C-4.2) |

### Uniqueness rules a merge can break

`workspace.slug UNIQUE`; `blob.sha256 UNIQUE` (global); `tag (workspace_id, name)`; `collection_item (collection_id, reference_id)`; `reference_tag (reference_id, tag_id)`; `reference_relation (source, target, type)`; `settings (workspace_id, key)`; `link` and `row_relation` unique while active; `property_*_config.property_id`; `daily_note (workspace_id, note_date)`; `source_record`; `duplicate_dismissal` pair. Phase 4 added rules that are enforced per device only: one level of section nesting, no canvas cycles. Each needs a written merge rule (S5 scenario 5 covered one natural key, tag names).

---

## 4. IPC commands

`lib.rs` registers **202** commands (173 at the Phase 4 audit; Phase 4 added 29 canvas, trash and image commands). Each has a typed wrapper and a browser mock in `apps/desktop/src/lib/ipc.ts`; types are generated by `ts-rs` into `packages/core/src/generated/types.ts`.

Relevant to Phase 5:

- **Workspaces**: `create_workspace`, `list_workspaces`, `get_workspace`, `update_workspace`, `delete_workspace`.
- **Backup and export** (lapse acceptance and account export): `export_library`, `create_full_backup`, `restore_full_backup`, `list_backups`, `restore_from_backup`, `run_integrity_check`.
- **Pages and versions**: `save_page_yjs_update`, `get_page_yjs_doc`, `compact_page_yjs_updates`, `create_page_version`, `list_page_versions`, `get_page_version`, `restore_page_version`.
- **Trash**: `list_trash`, `list_trash_contents`, `purge_trash_item`, `delete_page_permanent`, `get_trash_auto_purge_days`, `set_trash_auto_purge_days`. Purge hard-deletes.
- **Connector token** (pattern for keychain use): `generate_connector_token`, `revoke_connector_token` (`connector/token.rs` uses `keyring` 4.2.0).

**Sync, account, billing and updater commands: none.** Phase 5 needs: device identity; sign-in start, finish, sign-out, current account; session list and revoke; sync enable per workspace, status, sync now, pause; transfer queue status, pause and resume, bandwidth; server version list and restore; account export and deletion requests; plan and usage read; update check and install; encrypted-workspace setup and unlock (if 5.10 is built).

Command pattern (unchanged since Phase 4): `async fn` with `State<'_, Db>`, a function in `db/*.rs`, `UserSafeError` mapping, writes through `db.with_writer`, ids from `generate_uuidv7()`.

---

## 5. UI state and components

### `packages/ui`

Primitives: `Avatar`, `Badge`, `Button`, `Checkbox`, `ContextMenu`, `Dialog`, `Divider`, `DropdownMenu`, `EmptyState`, `IconButton`, `Input`, `Kbd`, `Popover`, `RadioGroup`, `Resizable`, `ScrollArea`, `Select`, `Sheet`, `Skeleton`, `Switch`, `Tabs`, `Textarea`, `Toast`/`Toaster`, `Tooltip`. Composed: `BrandMark`, `Breadcrumbs`, `CommandPalette`, `PropertyRow`, `SidebarItem`. Tokens in `tokens.css`, self-hosted fonts in `src/fonts`.

Missing for Phase 5: a sync status indicator, a progress bar for transfers, an account menu, a plan and usage meter, a banner (sync paused, clock out of sync, payment failed). The Phase 4 environment note applies: tests use `getByRole('status')` in strict mode, so a new always-present `role="status"` region in the app shell will break existing tests.

### Web pages (new)

Sign-in, sign-up, verification, password reset, 2FA, passkeys, checkout and account pages open in the **system browser**. Nothing exists. `apps/landing` is a static page on Cloudflare Pages and has no shared component code with the desktop app. The design system applies to these pages too (tokens, Inter self-hosted, no third-party fonts or scripts except where the founder approves: Razorpay Checkout and Turnstile are third-party scripts, see P-9).

### `apps/desktop/src`

- `App.tsx` creates the first workspace on start, handles `notebarn://item/...` and `notebarn://attachment/...` deep links, and logs every deep-link URL.
- `docs/alpha-guide.md` tells users "This alpha has no account, no sync and no cloud" (lines 7 and 60). Phase 5 changes that promise; the free path must stay exactly as described.
- `'default-ws'` still appears as a literal fallback workspace id in 43 places (`apps/desktop/src` and `connector/handlers.rs`). With sync, a write under the wrong workspace id would be pushed to the wrong place.

---

## 6. Features built in earlier phases (what Phase 5 builds on)

- **Phase 1**: Tauri v2 shell, SQLite with migrations and backups, CI matrix, spikes S1 to S5, ADRs 0001 to 0008. Deep-link, single-instance and window-state plugins.
- **Phase 2**: library, resolvers (the only network code: `reqwest` to Crossref, OpenAlex and others, user-triggered), imports and exports, PDF pipeline with a content-addressed blob store, reader, search, browser connector with a keychain token, duplicate merge.
- **Phase 3** (`v0.4.0-editor`): pages with Yjs persistence and local version history, databases and views, built-in References and workflow databases, Quick Capture, Trash with 30-day purge.
- **Phase 4** (merged, not tagged): canvas with one Yjs document per text card, connectors, sections, exports, presentation; migrations 15 and 16.
- **Known open items carried in**: page open 412 to 449 ms against 300 ms; nothing run on macOS; no two-device run; HTML5 drags never run in the real app; 58 fps canvas gate failing at 55 to 57 fps on later runs; `pnpm verify` runs Playwright with default workers (one worker is the supported way); `pnpm install --frozen-lockfile` fails on `main` (Phase 4 retro, **not re-run here**); the `setting` versus `settings` table bug.

---

## 7. Dependencies and licences

### Already present and useful

| Package | Version | Licence | Use in Phase 5 |
|---|---|---|---|
| `yjs` | 13.6.33 | MIT | Yjs updates; the Worker side needs the same major version |
| `keyring` (Rust) | 4.2.0 | MIT / Apache-2.0 | session token in the OS keychain (pattern: `connector/token.rs`) |
| `reqwest` (Rust) | 0.13.5, rustls, blocking | MIT / Apache-2.0 | API calls and blob transfers from Rust |
| `tokio` (Rust) | 1.54.1, features `sync time rt macros` | MIT | sync worker; needs `net` and probably `fs` added |
| `sha2`, `base64`, `uuid` v7, `chrono` (Rust) | | MIT / Apache-2.0 | hashes, ids, times |
| `tauri-plugin-deep-link` | 2 | MIT / Apache-2.0 | `notebarn://auth` |
| `tauri-plugin-single-instance` | 2 (no `deep-link` feature) | MIT / Apache-2.0 | must gain the `deep-link` feature (C-2.6) |
| `fflate` | 0.8.3 | MIT | export archives |
| `@axe-core/playwright` | 4.14.0 | MPL-2.0, dev | accessibility scans |

### Candidates for Phase 5 (checked 2026-11-22; pin exact versions at install time)

| Package | Latest | Licence | Maintenance | Why |
|---|---|---|---|---|
| `hono` | 4.13.20 | MIT | active | API router (tech stack) |
| `zod` | 4.6.7 | MIT | active (2026-10-12) | validation (tech stack) |
| `drizzle-orm` | 0.45.4 | Apache-2.0 | active | D1 access and Better Auth adapter |
| `drizzle-kit` | 0.31.11 | MIT | active (2026-11-20) | D1 migration generation; Better Auth peer requires `>=0.31.4` |
| `wrangler` | 4.166.0 | MIT OR Apache-2.0 | active | local dev, environments, deploys, D1 migrations |
| `better-auth`, `@better-auth/passkey`, `@better-auth/drizzle-adapter` | 1.7.27 | MIT | very active (1.7.27 on 2026-11-20; 1.8.0 in beta) | auth (tech stack) |
| `@cloudflare/vitest-pool-workers` | 0.23.0 | MIT | active | Worker tests. **Its peer range is `vitest ^4.1.0`; the repo uses vitest 5.1.0** (risk R-3) |
| `y-protocols` | 1.0.7 | MIT | maintained (2025-12-16) | Yjs sync messages, if the hub is written in-house |
| `y-partyserver` | 2.2.0 | ISC | last publish 2026-04-24 | candidate hub library; vet (tech stack) |
| `y-durableobjects` | 1.0.5 | MIT | last publish 2025-08-05 | candidate hub library; vet; slower maintenance |
| `tauri-plugin-updater` / `@tauri-apps/plugin-updater` | 2.x / 2.14.1 | MIT OR Apache-2.0 | active; crates.io also shows 3.0.0-alpha.3, do not use | updater |
| `tokio-tungstenite` (Rust) | 0.30.0 | MIT | active | WebSocket client in the Rust sync worker |
| `argon2`, `chacha20poly1305` (Rust) | 0.6.0, 0.11.0 | MIT / Apache-2.0 | RustCrypto, active | E2EE key derivation and encryption (5.10 only) |
| SQLCipher via `rusqlite` feature `bundled-sqlcipher` | | BSD-style, plus OpenSSL (Apache-2.0) when vendored | | E2EE at rest (5.10 only); changes how the whole local database is built |

**Do not add**: `razorpay` (npm 2.9.8, MIT) — it is a Node SDK; use `fetch` against the REST API from the Worker and verify signatures with Web Crypto. `k6` for the load test — AGPL-3.0; write the load generator in Node or Rust instead.

### Better Auth advisories and plugin choice

Reviewed: every GitHub advisory affecting `better-auth`, `@better-auth/passkey`, `@better-auth/drizzle-adapter`, `@better-auth/oauth-provider`, `@better-auth/sso`, `@better-auth/api-key` (2024-12-30 to 2026-10-27). All are fixed at or below 1.7.7. The most recent:

| Advisory | Severity | Fixed in | Affects |
|---|---|---|---|
| GHSA-965c-763c-88jm OAuth state usable as a magic link | critical | 1.7.7 | core OAuth |
| GHSA-r4xp-prcw-77qf OAuth Proxy sign-in as another user | high | 1.7.7 | `oauthProxy` plugin |
| GHSA-44jh-23m7-hpcf rate limits exceeded on PostgreSQL | low | 1.7.7 | drizzle adapter |
| GHSA-q84f-53jg-9ppm device login approval hides the client | high | 1.7.0-rc.3 | `deviceAuthorization` |
| GHSA-qq9h-g4jm-xgf3 pre-account hijacking (magic link, email OTP) | high | 1.6.22 | `magicLink`, `emailOTP` |
| GHSA-g38m-r43w-p2q7 OAuth auto-link to an unverified email | high | 1.6.11 | account linking |
| GHSA-2vg6-77g8-24mp stale sessions after user deletion | low | 1.6.11 | admin, anonymous, SCIM |
| GHSA-xg6x-h9c9-2m83 2FA bypass via session cookie cache | critical | 1.4.9 | `twoFactor` with `cookieCache` |
| GHSA-p6v2-xcpg-h6xw IPv6 rate-limit bypass | high | 1.4.17 | built-in rate limiter |
| GHSA-4vcf-q4xf-f48m passkey deletion IDOR | high | 1.4.0 | passkey |
| GHSA-99h5-pjcv-gr6v unauthenticated API key creation | high | 1.3.26 | `apiKey` (the 2025 CVE the tech stack mentions) |

**Plugins to enable** (outline item 2): email and password with verification (core), Google (core social provider), `twoFactor` (TOTP), `passkey` (`@better-auth/passkey`), `bearer` (desktop tokens). Sessions, list and revoke are core. For the browser-to-app handoff, either `oneTimeToken` or a small own endpoint (P-4).
**Do not enable**: `oauthProxy`, `magicLink`, `emailOTP`, `oidcProvider` / `@better-auth/oauth-provider`, `mcp`, `deviceAuthorization`, `organization`, `sso`, `apiKey`, `admin`, `anonymous`, `multiSession`. Keep `session.cookieCache` off while 2FA is on, and require a verified email before linking a Google account.

---

## 8. CI workflows

- `ci.yml`: pull requests and pushes to `main` (paths `docs/**`, `**/*.md`, `prompts/**` ignored): `pnpm install --frozen-lockfile`, format, lint, typecheck, core unit tests, Rust fmt and clippy. Playwright, `cargo test` and Windows Rust run only by hand (Actions minutes, `docs/ci-and-launch.md`).
- `desktop-build.yml`: manual Windows and macOS installers.
- `release.yml`: on `v*` tags; builds unsigned unless Apple, Windows and Tauri updater secrets exist; draft GitHub release; uploads no updater manifest and nothing to R2.
- Dependabot: version updates off (`open-pull-requests-limit: 0`); security updates are a repository setting.
- **Nothing builds, tests or deploys `apps/api`.** The tech stack says "Wrangler deploys for `apps/api`; D1 migrations via drizzle-kit, run in CI with approval". No workflow or GitHub Environment for Cloudflare exists.
- This branch only adds docs and prompts, so CI does not run for it.

---

## 9. Open TODOs and known defects

- No `TODO`, `FIXME` or `XXX` in `apps/` or `packages/` (`.ts`, `.tsx`, `.rs`, `.sql`).
- **Seen, not fixed (out of scope for this branch):**
  - `db/settings.rs` uses table `setting`; the schema has `settings`.
  - `'default-ws'` literal in 43 places.
  - `docs/db-schema.md` documents the RFC 3339 HLC; ADR 0007 and the tech stack document hex. One of them must change in 5.4.
  - Both the Rust and the TypeScript deep-link handlers log full URLs.
  - `tauri.conf.json` `plugins.updater.active` looks like a Tauri v1 key; check it against the pinned plugin's schema in 5.12.
  - `.env.example` lists `CLOUDFLARE_*`, `BETTER_AUTH_*`, `RAZORPAY_KEY_*` and two AI keys; it lacks Google OAuth, Turnstile, R2 S3 credentials, the Razorpay webhook secret, mail sender and updater variables.
  - `docs/alpha-guide.md` promises "no account, no sync and no cloud".
  - From the Phase 4 retro, not re-run here: `pnpm install --frozen-lockfile` fails on `main`; `pnpm verify` starts Playwright with default workers.

---

## 10. Contradictions and missing assumptions, per outline item

Source: `prompts/04-phases-4-to-10.md`, "Phase 5 — Sync, accounts, billing". IDs below (C-n.m) are used in the prompts and the tracker.

### Whole phase

- **C-0.1 Not closed: Phase 4.** `v0.5.0-canvas` is untagged, the version is 0.1.0, P-1 to P-12 of Phase 4 are unanswered, and the retro's "Before Phase 5 starts" list (Mac, second device, full CI, quiet-machine perf re-run) has no record. Stop condition before 5.1.
- **C-0.2 Duration.** Outline 8 to 10 weeks; roadmap 5 to 7. Roadmap wins.
- **C-0.3 The "sync-fit week".** The roadmap and retro put about one week at the **start** of Phase 5 to fit the design to the schema (classify tables, fix the clock, decide granularity). The requested stages put item 4 in Stage B after accounts. Nothing in Stage A depends on it, so the order holds, but Stage C must not start until 5.4 is approved and 5.5 is verified. P-1 proposes running 5.4 alongside Stage A.
- **C-0.4 Exit and tag.** The outline names `v0.6.0-sync` and has no wrap-up item. Prompt 5.15 (not an outline item) holds the exit check, docs, version bump and the founder-run tag. Release builds need secrets and certificates first (`docs/release-signing.md`).
- **C-0.5 Local-first and privacy.** Phase 5 adds the first network traffic to our own servers. Every request must follow an explicit user action (signing in, enabling sync, checking for updates if P-6 says so). A signed-out app makes no request to our servers; a test proves it. The free path in `docs/alpha-guide.md` stays true.
- **C-0.6 The webview has no network.** The CSP blocks `connect-src` to anything but IPC. Default: all traffic through Rust; the CSP is not loosened.
- **C-0.7 Workspace identity.** Each device makes its own workspace id. The outline assumes a workspace is shared. A join flow is required: the first device uploads; a second device with an empty library adopts the server workspace; a second device with its own data must choose (P-2). Rewriting `workspace_id` across a user's library is a data migration and needs a backup.
- **C-0.8 Paid before billing.** Sync is the paid tier, but billing (item 10) comes after sync (items 4 to 7). An `entitlement` record in D1 is created in 5.1 and granted by hand on staging until 5.11 writes it.
- **C-0.9 Staging before Stage E.** The Stage C acceptance (1,000 connections "on staging") needs a staging environment that item 13 creates in Stage E. 5.1 creates `staging` and `production` Wrangler environments; 5.14 finishes ops.
- **C-0.10 CI.** Nothing builds `apps/api`. Each prompt adds its checks to `ci.yml` (cheap Linux jobs). Deploys stay manual until the founder creates a Cloudflare API token and a GitHub Environment.
- **C-0.11 Accessibility and copy.** The outline has none. AGENTS 5 and the design system apply to the desktop UI **and** the web pages in the system browser (sign-in, checkout, account).

### Item 1: `apps/api`

- **C-1.1** `apps/api/` exists with only `.gitkeep`; no `package.json`. `pnpm-workspace.yaml` already includes `apps/*`.
- **C-1.2** "D1 schema and migrations with drizzle-kit" versus "migrations via Wrangler": drizzle-kit **generates** SQL into `apps/api/drizzle/`; `wrangler d1 migrations apply` **applies** it per environment. Both are used.
- **C-1.3** Rate limiting: Workers has a rate-limiting binding; Better Auth has its own limiter (advisory GHSA-p6v2-xcpg-h6xw fixed IPv6 keying in 1.4.17). Use the Workers binding for every public route and keep Better Auth's on for auth routes.
- **C-1.4** Worker test tooling: `@cloudflare/vitest-pool-workers` 0.23.0 wants vitest ^4.1; the root has vitest 5.1.0 (R-3).
- **C-1.5** `.env.example` is incomplete (section 9). `.dev.vars` is the Wrangler file; `.gitignore` already ignores `.env`, `.env.*`, `.dev.vars` and `.dev.vars.*` (keeping `.env.example`).
- **C-1.6** Hostnames are not decided. Defaults used in the prompts: `api.example` (API, auth, sync), `account.example` (web pages), `releases.example` (already in `tauri.conf.json`), `admin.example`; `-staging` variants. Founder confirms (F-4).

### Item 2: Auth

- **C-2.1** Version and plugins: section 7. "Review the library's security advisories before and during the build": the review is section 7; 5.2 repeats it at build time and 5.15 at the end.
- **C-2.2** "Create the auth instance per request on Workers" (tech stack) is not in the outline; it is a requirement.
- **C-2.3** "Bearer tokens for the desktop app" plus "sign-in through the system browser": the browser session is a cookie on `account.example`; the desktop needs its own session. The outline does not say how the token crosses from browser to app. Default: PKCE-style handoff (the app makes a verifier, the browser returns a one-time code in `notebarn://auth?code=…`, the app redeems code plus verifier over HTTPS for a bearer session). A code in the URL alone is not enough (any app can register `notebarn://` on Windows). P-4.
- **C-2.4** Deep link on Windows: single-instance plugin order and feature (summary item 7a). **Not verified in the real app.**
- **C-2.5** Logging of deep-link URLs (summary item 7b).
- **C-2.6** "Device list and revoke": Better Auth lists sessions, not devices. A desktop session carries the device id from 5.5's device identity (built in 5.2 if 5.5 is not done yet: a random id in the keychain).
- **C-2.7** Turnstile on sign-up is in the tech stack, not the outline. It loads a Cloudflare script in the browser page (P-9).
- **C-2.8** Passkeys need a relying-party id. Use `notebarn.in` so `account.` and `account-staging.` both work; staging and production must not share passkeys by accident (separate rp names).
- **C-2.9** Google sign-in needs a Google Cloud project, consent screen and OAuth client (F-6). Scopes: `openid email profile` only.
- **C-2.10** Signing out on the desktop must not touch local data: the library stays, sync stops.

### Item 3: Email

- **C-3.1** Cloudflare Email Service sending is in public beta since 2026-04-16 and needs Workers Paid; the newest changelog entry found is 2026-09-25 (automatic suppressions); GA status **not verified**. The `Mailer` interface is the hedge the tech stack asks for.
- **C-3.2** `hello@notebarn.in` already uses Email Routing (MX records). Sending should use its own sending domain or subdomain (default `mail.example`) so its SPF, DKIM and bounce records do not collide (F-7).
- **C-3.3** "Receipts": Razorpay can send its own receipts and invoices. Decide which one the user gets (P-8); the template is built either way.
- **C-3.4** A local implementation (writes `.eml` files) is needed for development and tests; no real email in CI.

### Item 4: Sync protocol

- **C-4.1** HLC format and generator (summary item 2). The protocol must fix the format, the node id per device, monotonicity, receive-advance, clock-skew clamping (S5 risk 1) and **the conversion of every stored `hlc` and `deleted_at` value**.
- **C-4.2** `sync_op` exists but needs device id, field-level payload, batch id, schema version and an acknowledged state; or it is replaced. Migration 17.
- **C-4.3** `field_hlc` does not exist. The protocol decides field-level or row-level per table (section 3) and whether to store per-field clocks in one table or in columns.
- **C-4.4** Capture: 163 write sites set an HLC. Op capture by hand in each module will miss some. Default: generated SQLite triggers per synced table that compare `OLD` and `NEW` per column and write field ops (P-3).
- **C-4.5** Purge is a hard delete (summary item 5); the protocol needs a purge op or a permanent tombstone, and the purge-versus-edit outcome (open since Phase 3).
- **C-4.6** Out-of-order repair by stub rows conflicts with `NOT NULL` and foreign keys in the real schema. Default: hold ops whose parent is missing in a pending queue until it arrives (no stub rows), with a limit and a visible error.
- **C-4.7** Uniqueness and shape rules (section 3) each need a merge rule.
- **C-4.8** Derived and local fields: `canvas.viewport` (synced by accident today), `text_preview`, `source_snapshot`, FTS, `pdf_page_text`, jobs.
- **C-4.9** Yjs: one document per page and one per text card (thousands per canvas). The outline's "Yjs room for each page/canvas document" becomes rooms keyed by page and by canvas (all card documents of a canvas batched), inside one Durable Object per workspace.
- **C-4.10** Merge logic in two languages: Rust (client) and TypeScript (hub). A shared set of JSON test vectors run by `cargo test` and vitest keeps them equal.
- **C-4.11** "Reviewed by me": 5.4 ends at a founder review; 5.5 does not start until it is approved.

### Item 5: Durable Object

- **C-5.1** Hub libraries: `y-partyserver` (ISC, 2026-04) and `y-durableobjects` (MIT, 2025-08) are candidates; the tech stack says vet before adopting. Default: in-house hub on `y-protocols` and `yjs` unless the vetting in 5.6 shows a library fits the batching and auth rules (P-5).
- **C-5.2** Every WebSocket message is a billed request; batching is required, and measured.
- **C-5.3** Durable Object storage and CPU limits and current pricing are **not verified** here; 5.6 reads the current Cloudflare limits page and records them with the date.
- **C-5.4** "Metrics": Workers Analytics Engine with counts only; no user content, no ids that identify a person beyond the workspace id hash.
- **C-5.5** Load test needs staging (C-0.9) and a load generator that is not AGPL.

### Item 6: Blob sync

- **C-6.1** Presigned R2 URLs need R2 S3 API credentials (an access key pair), which the founder creates (F-5). The Worker can also proxy multipart through the R2 binding; the prompt states the choice.
- **C-6.2** "Dedupe by hash" must be **per workspace**: cross-account dedupe tells a user that someone else has the same file (privacy). Locally `blob.sha256` is globally unique, which is fine on one device.
- **C-6.3** `pdf_page_text`, thumbnails and OCR output are derived; they are rebuilt, not uploaded.
- **C-6.4** "Quotas per plan": plans arrive in 5.11; 5.8 reads limits from the `entitlement` record with staging defaults.
- **C-6.5** A Rust transfer manager with pause, resume and bandwidth limit is new; `tokio` features grow.

### Item 7: Desktop sync client

- **C-7.1** No WebSocket client in Rust (`tokio-tungstenite`, MIT).
- **C-7.2** "Conflict policies from the S5 spike" were written for the spike schema; the real policies are the 5.4 table.
- **C-7.3** Sync status UI must not add another always-present `role="status"` region (Phase 4 test note); use one polite live region that exists only while announcing, or reuse the existing one.
- **C-7.4** The "two devices" acceptance must run two real SQLite libraries against a real hub (`wrangler dev`) in an automated test, plus a manual two-machine run.

### Item 8: Version history, deletion, export

- **C-8.1** Local `page_version` exists (Phase 3). Server history is built from R2 snapshots; restore writes a new version, never overwrites.
- **C-8.2** Account deletion must also revoke sessions (GHSA-2vg6-77g8-24mp context), delete D1 rows, R2 objects and Durable Object storage, and leave local data on the user's devices untouched. Retention after deletion is a legal question (F-11).
- **C-8.3** Data export: local export already exists (`export_library`, `create_full_backup`). The server export covers what the server holds (account, billing history, synced data) as a downloadable archive.

### Item 9: E2EE (optional)

- **C-9.1** `rusqlite` is built with `bundled`, not `bundled-sqlcipher`. SQLCipher encrypts a whole database file; the app keeps every workspace in one file. Per-workspace encryption therefore needs one file per encrypted workspace, which the app does not support today.
- **C-9.2** Encrypted blobs cannot be deduplicated by plaintext hash; encrypted Yjs updates cannot be compacted by the server (the client compacts).
- **C-9.3** The outline marks it optional; the prompt keeps it optional and builds it last in Stage D, like Phase 4's presentation mode.

### Item 10: Billing

- **C-10.1** Prices and plan limits are not decided (roadmap Business track, F-9).
- **C-10.2** "Team" plan: team features are Phase 9. Default: Team is a seat count on the subscription with no shared workspace until Phase 9; or leave Team out of checkout until then (P-7).
- **C-10.3** "GST invoices": depends on the founder's GST registration and on Razorpay's invoice settings for subscriptions; **not verified**. Student verification method is not defined (P-10).
- **C-10.4** Lapse: the desktop must never lock local data. Sync pauses; blobs stop uploading; downloads of the user's own data and the server export stay available for a stated period (P-8).
- **C-10.5** "Webhook replays don't double-charge": charging is Razorpay's; Notebarn must not double-grant (credits, storage, plan) or create a second subscription on a retried checkout.
- **C-10.6** AI credits are consumed in Phase 6; Phase 5 stores the grant only.

### Item 11: Updater

- **C-11.1** Plugin not installed; config has `active` and no `pubkey`; `createUpdaterArtifacts` is false (summary item 8).
- **C-11.2** Rollback: the Tauri updater does not downgrade by default; a version comparator in the Rust builder allows it.
- **C-11.3** Staged rollout needs a stable bucket per install. Default: a random 0 to 99 number made on the device and sent with the check, never an install id (privacy).
- **C-11.4** An update check is a network request from an app that may have no account (P-6).
- **C-11.5** Signing certificates (Apple, Windows) and the updater keypair are founder prerequisites (F-1, F-2, F-3).

### Item 12: Admin

- **C-12.1** "Separate auth": not Better Auth's `admin` plugin. Default: Cloudflare Access in front of `admin.example`, plus a check of the Access JWT in the Worker.
- **C-12.2** Admin sees account, plan, usage and audit; never synced content.

### Item 13: Ops

- **C-13.1** Staging and production environments start in 5.1 (C-0.9).
- **C-13.2** D1 has Time Travel (point-in-time restore); scheduled exports to R2 are still required by the outline. **Current retention not verified.**
- **C-13.3** Uptime checks need a tool (Cloudflare Health Checks or an outside service); an outside service is a third party (F-13).

---

## 11. Risks and founder-only prerequisites by stage

| Stage | Prompts | Founder-only prerequisites (IDs in section 12) | Key risks and mitigations |
|---|---|---|---|
| **Before A** | n/a | Close Phase 4 (C-0.1): tag or decide not to; answer Phase 4 P-1 to P-12 or "defaults accepted". F-4 hostnames. F-12 a Mac and a second Windows machine or VM. F-14 Workers Paid. Restore full CI or accept local `pnpm verify` as the gate. | **R-1** Nothing has run on macOS or on two machines; sync bugs lose data. |
| **A** | 5.1, 5.2, 5.3 | F-5 Cloudflare account access for the agent's `wrangler dev` only (no deploy token needed for local work); F-6 Google OAuth client; F-7 email sending domain and DNS; F-8 Turnstile (if P-9 says yes); F-15 GitHub Environment and Cloudflare API token if deploys run from CI. | **R-2** Auth security: pin 1.7.27+, minimal plugins, advisories re-checked at the end of each stage. **R-3** Worker test tooling peer conflict with vitest 5. **R-4** Deep-link handoff on Windows may drop the URL; PKCE so a stolen URL is useless. |
| **B** | 5.4, 5.5 | **Review and approve `docs/sync-protocol.md`** (outline item 4 says "reviewed by me"). Decide P-2 (join flow) and P-3 (op capture). | **R-5** Clock conversion: rewriting every stored HLC is a data migration over the whole library; backup, dry run on a copy, verify counts. **R-6** Missed write paths: triggers plus a test that fails if any synced table lacks one. |
| **C** | 5.6, 5.7 | Staging deployed (F-14, F-15). Two machines (F-12) for the manual two-device run. | **R-7** Merge in two languages diverges: shared vectors. **R-8** Volume: one gesture can be 5,000 ops; batching and a measured op and byte count. **R-9** Durable Object cost and limits: measured on staging before choosing room layout. |
| **D** | 5.8, 5.9, 5.10 | F-5 R2 S3 access keys; F-11 legal answer on retention after deletion; decision on 5.10 (build now or defer). | **R-10** Resumable uploads across restarts; quotas enforced server-side. **R-11** E2EE key loss is total data loss on the server copy: recovery key flow tested, UI says so plainly. |
| **E** | 5.11 to 5.15 | F-9 prices and limits; F-10 Razorpay account, KYC, GSTIN, Subscriptions, webhook secret, test and live keys; F-1, F-2 signing certificates; F-3 updater keypair; F-13 uptime tool; F-16 Cloudflare Access team for admin; say "tag it". | **R-12** Webhook ordering and replays; idempotency by event id with a unique constraint. **R-13** Updater can brick installs if a bad manifest ships; staged rollout, rollback test. **R-14** Unsigned builds: macOS Gatekeeper and Windows SmartScreen warnings until certificates exist. |

---

## 12. Founder-only list: accounts, keys and DNS records to create

Nothing here is created by the agent. Values go into Wrangler secrets or GitHub Environment secrets, never into the repo. `.env.example` lists the names only.

### Accounts and services

| ID | Account or service | Needed before |
|---|---|---|
| F-1 | Apple Developer Program membership; Developer ID Application certificate; app-specific password or notarization API key | 5.12 (signed update), release |
| F-2 | Windows code-signing certificate (OV/EV or a cloud signing service) | 5.12, release |
| F-3 | Tauri updater keypair (`pnpm tauri signer generate`), private key and password kept offline and in GitHub secrets | 5.12 |
| F-4 | Hostnames confirmed (defaults in C-1.6) | 5.1 |
| F-5 | Cloudflare: Workers Paid plan; D1, R2 and Durable Objects enabled; R2 buckets `notebarn-blobs`, `notebarn-snapshots`, `notebarn-releases`, `notebarn-backups` (and staging copies); an R2 S3 API token (access key id and secret) per environment | 5.1 (D1), 5.6 (DO, R2), 5.8 (S3 keys) |
| F-6 | Google Cloud project, OAuth consent screen (app name, support email, privacy policy URL), OAuth web client for staging and production | 5.2 |
| F-7 | Cloudflare Email Service sending enabled for the sending domain | 5.3 |
| F-8 | Cloudflare Turnstile widget (site key and secret) per environment, if P-9 is yes | 5.2 |
| F-9 | Prices, plan limits (storage, devices, history retention, AI credits), student discount, currencies | 5.11 |
| F-10 | Razorpay: business account with KYC, GSTIN in settings, Subscriptions enabled, test and live key pairs, plans created (or created by script with live keys), webhook endpoint and secret | 5.11 |
| F-11 | Lawyer review: terms, privacy policy, deletion and retention, refund policy, India DPDP obligations (roadmap Legal track) | 5.9, 5.11, release |
| F-12 | A Mac and a second Windows machine or VM for two-device and macOS runs | before A; used in C, D, E |
| F-13 | Uptime checker (Cloudflare Health Checks if the zone plan allows it, or an outside service you approve) | 5.14 |
| F-14 | Staging and production Workers created by the first deploy (`wrangler deploy --env staging`), D1 databases `notebarn-staging` and `notebarn-prod` | 5.1 |
| F-15 | GitHub Environment `cloudflare-staging` and `cloudflare-production` with a scoped Cloudflare API token (Workers, D1, R2 edit) and required reviewer, if deploys run from CI | 5.1 |
| F-16 | Cloudflare Zero Trust (Access) team with a policy allowing only the founder's identity for `admin.example` | 5.13 |

### Secrets (per environment unless noted)

`BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `TURNSTILE_SECRET_KEY` (and the public site key), `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `CLOUDFLARE_ACCOUNT_ID`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `MAIL_FROM` (not secret), `ADMIN_ACCESS_AUD` (Access application audience tag), `D1_EXPORT_API_TOKEN` (scoped token for scheduled D1 export, if the export uses the REST API), `CLOUDFLARE_API_TOKEN` (CI deploy, GitHub Environment only). GitHub release secrets already named in `docs/release-signing.md`: `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID`, `WINDOWS_CERTIFICATE`, `WINDOWS_CERTIFICATE_PASSWORD`, `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. The updater **public** key goes into `tauri.conf.json` (it is not a secret).

### DNS records in the `notebarn.in` zone

| Record | Purpose | Created by |
|---|---|---|
| `api.example`, `api-staging.example` | Worker custom domains: API, auth, sync WebSocket, webhooks | Worker custom domain (Cloudflare adds the record) |
| `account.example`, `account-staging.example` | Sign-in, account and checkout pages | Worker custom domain or Pages |
| `releases.example` | Updater manifest and binaries (already in `tauri.conf.json`) | Worker custom domain |
| `admin.example` | Admin page behind Cloudflare Access | Worker custom domain plus Access application |
| Sending domain records (SPF `TXT`, DKIM, bounce/return-path, as Cloudflare Email Service lists them) on the sending subdomain (default `mail.example`) | Deliverability | Email Service onboarding |
| `_dmarc.notebarn.in` `TXT` (start with `p=none` and a report address you control, then tighten) | DMARC | Founder |
| Existing MX and SPF for Email Routing (`hello@`) | Unchanged | Already present |
| Google OAuth redirect URIs (not DNS): `https://api.example/api/auth/callback/google` and the staging equivalent | Google sign-in | Google Cloud console |
| Razorpay webhook URL (not DNS): `https://api.example/webhooks/razorpay` | Billing | Razorpay dashboard |

---

## 13. Proposed changes for founder decision

None is applied. The prompts implement the default shown.

| ID | Proposal | Why | Default in the prompts |
|---|---|---|---|
| **P-1** | Run 5.4 (protocol document) in parallel with Stage A, so the "sync-fit week" is not on the critical path. | Roadmap and retro want it first; the requested stages put it second. | Stage order as requested; 5.4 may start any time after 5.1. |
| **P-2** | Join flow for a second device that already has a library: (a) keep both as separate synced workspaces (needs a workspace switcher), (b) merge the local library into the account's workspace (rewrites `workspace_id`; dedupe by DOI), or (c) refuse and ask the user to export first. | The outline assumes one shared workspace. | (a) for safety (no rewrite of user data); (b) later as an explicit import. |
| **P-3** | Capture ops with generated SQLite triggers per synced table instead of editing 163 write sites. | Hand edits will miss paths; triggers are one place and testable. | Triggers, plus a test that fails if a synced table has none. |
| **P-4** | Desktop handoff: PKCE-style code exchange (own endpoint) versus Better Auth `oneTimeToken`. | A code in a custom-scheme URL can be read by another app that registers the scheme. | PKCE-style own endpoint; `oneTimeToken` only if it supports binding to a verifier (check in 5.2). |
| **P-5** | In-house Yjs hub versus `y-partyserver` / `y-durableobjects`. | Tech stack says vet; batching by canvas and our auth may not fit. | In-house on `yjs` and `y-protocols`, unless the vetting note recommends a library. |
| **P-6** | Update checks: on by default with a setting, or off until the user turns them on. | First network request a signed-out app would make; AGENTS non-negotiable 3. | Off until turned on, with a one-time prompt on first launch after the update ships; signed-in users can turn it on in settings. |
| **P-7** | Team plan in Phase 5: seat-based billing with no team features, or left out of checkout until Phase 9. | Team features are Phase 9. | Defined in the plan table, hidden from checkout. |
| **P-8** | After a lapse: how long the server keeps synced data and allows download (for example 90 days), and whether Notebarn or Razorpay sends receipts. | Lapse acceptance; legal. | 90 days shown in the UI, founder to confirm; Razorpay invoice plus our receipt email. |
| **P-9** | Third-party scripts on web pages: Turnstile on sign-up, Razorpay Checkout on the checkout page. | AGENTS non-negotiable 3 needs explicit approval. | Razorpay Checkout allowed on the checkout page only (no alternative); Turnstile off until approved, Workers rate limits instead. |
| **P-10** | Student verification: academic email domain check, document upload, or a third-party service. | Not defined; document upload is sensitive data. | Academic email domain list (no documents), with a manual review queue in admin. |
| **P-11** | Build 5.10 (E2EE) in Phase 5 or move it to Phase 9/10. | It changes how the whole local database is built (SQLCipher, one file per workspace). | Optional, built last in Stage D only after 5.1 to 5.9 are verified; otherwise Not started (optional) with your agreement. |
| **P-12** | HLC format: adopt the hex format of ADR 0007 and convert every stored value, or keep RFC 3339 and fix only the counter and node id. | The docs disagree; hex is what the spike tested; RFC 3339 is what every row holds. | Hex, with a migration that converts every `hlc` value and a comparison test across old and new values. |
| **P-13** | Clock-skew limit: refuse ops more than 60 s ahead of server time (S5 risk 1) and show a banner. | Protects last-writer-wins. | 60 s, as the spike proposed. |

Nothing in the outline was weakened: every outline item and all five acceptance criteria, plus the four roadmap exit criteria, appear in the prompts and the tracker.

---

## 14. Scope change of 2026-11-23

This audit was written on 2026-11-22 for "Sync, accounts, billing". It is kept as written, as a record of the code at `archive@03426c5` and of what was found. **Do not use its sync sections to plan work.**

- **Decisions:** ADR 0009 (no online sync) and ADR 0010 (free offline app; AI is the only paid feature). Plans and numbers: `docs/pricing.md`. Outline: `prompts/07-phases-5-to-9-outline.md`.
- **No longer applies:** sections 2 and 3 (sync readiness, clock, field clocks, tombstones, uniqueness rules for merging), the sync parts of sections 4 to 6, items 4 to 9 of section 10 (sync protocol, Durable Object, blob sync, desktop sync client, history, E2EE) and the Stage B and C rows of section 11. The facts in them (the RFC 3339 clock, `sync_op` never written, purge hard-deletes) stay true and stay documented in `docs/db-schema.md`; nothing in Phase 5 acts on them.
- **Still applies:** the Better Auth advisory review and plugin choice (section 7), the deep-link findings (C-2.4 and C-2.5, fixed in Stage A), the webview-cannot-reach-the-network finding (C-0.6), items 1 to 3 of section 10 (done in Stage A), the Razorpay, email and admin findings (C-10.x, C-3.x, C-12.x, C-13.x), and the founder list in section 12 as amended in `docs/phase-5-tracker.md`.
- **Prompts:** 5.4 to 5.8 and 5.10 are Descoped, 5.12 moved to Phase 9 (prompt 9.4), and 5.9, 5.11, 5.13, 5.14 and 5.15 were rewritten. The new Stage D, E and F grouping is in `prompts/06-phase-5-accounts-billing.md`.
- **Proposals:** P-1 to P-3, P-5, P-7, P-11 to P-13 are obsolete; P-4 is done; P-6 moved to Phase 9; P-8 to P-10 were reworked or kept. New proposals P-14 to P-22 are at the end of the prompts file.
- **Founder items:** F-5 (Durable Objects, blob and snapshot buckets and S3 keys no longer needed; one backups bucket still is), F-9 (use `docs/pricing.md`), F-10 (test mode only), F-11 (legal moves to Phase 9), F-1 to F-3 (updater, Phase 9). New: F-19 (OpenAI account and monthly spend limit) and F-20 (entitlement signing key).
