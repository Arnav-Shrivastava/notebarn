# Phase 6 audit: repository state and prompt reconciliation (AI)

> **Partly superseded on 2026-12-09 (`docs/adr/0010-open-source.md`):** hosted AI, plans, the entitlement token, caps, the meter and prices described here are removed in stage O1. AI is bring-your-own-key only. Parts about own-key AI, local embeddings, consent and safety still apply.

- **Audit date**: 2026-11-30
- **Branch**: `docs/phase-6-reconcile`
- **Scope**: reconcile Phase 6 (AI) in `prompts/07-phases-5-to-9-outline.md` (section "Phase 6: AI") with the code that exists after Phases 0 to 5. Nothing was built.
- **Read first**: `AGENTS.md`, `docs/02-tech-stack.md`, `docs/03-design-system.md`, `docs/04-roadmap.md`, `docs/pricing.md`, `docs/spikes/SUMMARY.md`, `docs/phase-3-audit.md`, `docs/phase-3-tracker.md`, `docs/phase-4-audit.md`, `docs/phase-4-tracker.md`, `docs/archive/phase-5-audit.md`, `docs/archive/phase-5-tracker.md`, `docs/archive/phase-5-retro.md`, `docs/archive/admin.md`, `docs/archive/billing.md`, `docs/archive/ops.md`, `docs/archive/account-data.md`, `tools/phase5-exit-check.md`, `apps/landing/privacy.html`. There are no Phase 1 or 2 audit or tracker files.
- **Output**: `prompts/08-phase-6-ai.md` (the prompts, with "Proposed changes for founder decision" at the end) and `docs/phase-6-tracker.md` (the tracker).

How to read this file: a statement with a path, a line or a command was checked in the repo on `main` at `2711356` (archive PR 88 merged; tag `v0.6.0-accounts` exists; every manifest says 0.6.0). Crate versions were read from crates.io on 2026-11-30 (`cargo search` and the crates.io API, package names only). Nothing was run against OpenAI, Cloudflare or any deployed environment. A statement marked **not verified** was not run.

IDs used below and in the prompts and tracker: contradictions `C-n.m` (n is the outline item, 0 for the whole phase), risks `R-n`, founder prerequisites `F-n` (numbering continues from Phase 5: F-21 onward are new), proposals `P-n` (new numbering for Phase 6, defined at the end of `prompts/08-phase-6-ai.md`).

---

## 1. Executive summary

1. **Phase 5 left Phase 6 three ready entry points, and none of them is called yet.** The desktop has `EntitlementService::ai_access() -> Off(reason) | OwnKey | Hosted` (`apps/desktop/src-tauri/src/entitlement/service.rs:166`), the Worker has `aiAllowed(db, userId)` (`apps/api/src/ai/control.ts:21`, fails closed) and `usagePeriodStart` (`apps/api/src/ai/period.ts`, calendar month in UTC), and D1 has `ai_usage_period` (cap, spent, reserved) and `ai_usage_ledger` (migration `0005_billing_tables.sql`). The spend alarm (`apps/api/src/ops/spend-alarm.ts`) already sums the ledger and has a stubbed price-table staleness check. Phase 6 calls these; it does not rebuild them.
2. **There is no AI code at all.** No `LlmProvider`, no OpenAI client, no AI route, no prompt files, no embeddings, no vectors, no `sqlite-vec`, no ONNX runtime (grep for `openai`, `LlmProvider`, `sqlite-vec`, `vec0`, `onnx`, `embedding` in `apps/` finds only comments). Every outline item is a create.
3. **The background job queue has never run in the app.** `background_job` (migration 6) and `queue/background.rs` exist, and PDFs are enqueued for `extract_text` (watcher, open-access download), but the only code that processes a job is the IPC command `process_next_pdf_job`, and **no code in `apps/desktop/src` calls it** (its wrapper in `lib/ipc.ts:3551` has no caller) and no Rust loop drives it. So `pdf_page_text`, which page-level retrieval needs, is filled only in tests. **Not verified in the running app**, found by reading the code. Outline item 3 (indexing) and item 8 ("long tasks run as local background jobs with progress and cancel") both need a real worker, so Stage B builds one (C-3.4, P-16). OCR also runs inside the writer lock (`queue/background.rs`, `db.with_writer(|conn| run_ocr_for_attachment(...))`), which would block every write for the length of an OCR run once the queue runs.
4. **The webview cannot reach the network** (CSP `connect-src 'self' ipc: http://ipc.localhost`, `tauri.conf.json:29`). Every AI request, own-key or hosted, goes from Rust. That is also what makes one enforcement point possible (section 12).
5. **The token refresh does not match the outline.** The outline says refresh "at most once a day ... sends only the token and the device id". The code (5.11) checks about ten seconds after launch and then every 24 hours (`entitlement/commands.rs`, `start_daily_refresh`, which asks only if the token is missing or ends within 7 days), and **every time the Account screen opens it forces a request** whatever the token's age (`AccountSettings.tsx:149` calls `refresh_entitlement`, which runs `refresh(.., true)`). It sends the session bearer with an empty body; the device comes from the session (`account/service.rs:361`, `routes/entitlement.ts`). A free signed-in person has no token, so the launch and daily checks send a request too (Phase 5 retro, "Surprises"). C-1.2, P-1, P-2.
6. **Production cannot run AI before Phase 9, by design.** Production has no `ENTITLEMENT_SIGNING_KEY` (no tokens), no `OPENAI_API_KEY` (`docs/archive/ops.md:57`), Razorpay is test mode only, and the production `ai_control` global row was seeded **enabled** (`0007_ai_control.sql`). Every Phase 6 live check runs on **staging**. The proxy must refuse when the OpenAI key is missing, and the founder should switch hosted AI off on production until Phase 9 (C-0.6, F-28, P-10).
7. **The OpenAI hard limit is $5 a month** (F-19, 2026-11-29), about 2.6 users at the AI Plus cap. It is enough to build against, and not enough for the evaluation runs, the staging concurrency check and the cost report together. It has to be raised (with the alarm limit kept below it) before Stage F (F-19 follow-up, P-21).
8. **The literature-review matrix already exists** (Phase 3: `db/literature_review.rs`, IPC `create_literature_review`) with the columns Reference, Research question, Methodology, Sample size (number), Key findings, Limitations, Relevance. Outline item 6 fills these columns; it does not create a matrix. Cells have no per-cell metadata today (`row.values_json`), so source links and the "AI-generated, check source" state need a new table (C-6.1, C-6.2).
9. **A public page already promises AI behaviour.** `apps/landing/privacy.html` and `index.html` say "you can turn AI off completely whenever you like" and "the text you approve in the 'what will be sent' preview is sent to OpenAI". The outline only has a per-workspace switch, and "don't ask again" means not every text is approved one by one. The prompts add an app-wide AI switch (C-0.11); the wording is a Phase 9 legal item (F-11, P-24).
10. **Two small defects in what exists affect Phase 6:** `db/settings.rs` reads and writes a table named `setting` that does not exist (the schema has `settings`; resolver settings silently fall back to defaults, seen in the Phase 4 and 5 audits and still present), so AI settings must not be built on it (C-1.5, P-17); and `.env.example` lists `ANTHROPIC_API_KEY` although OpenAI is the only provider (C-0.10).
11. **Embedding runtime choice.** `ort` has no stable 2.x (2.0.0-rc.15) and downloads native ONNX Runtime binaries at build time; `fastembed` 7.8.0 builds on `ort` and downloads models from Hugging Face; `tract-onnx` 0.23.11 (2026-11-27) is pure Rust; `tokenizers` 0.23.2 is the newest stable; `sqlite-vec` newest stable is 0.1.9 (2026-03-31, alpha 0.1.10-alpha.4 since). Default in the prompts: `tract-onnx` + `tokenizers` + `sqlite-vec` 0.1.9, each re-checked at install (P-12). Where the model is downloaded from is a privacy decision: our own host would break "a signed-out app makes no request to our servers", and Hugging Face is a third party (P-13, F-24).
12. **Duration.** The outline says 8 to 10 weeks; the roadmap re-estimated 5 to 7 weeks on 2026-11-30 (Phase 5 retro). The roadmap is newer and wins (C-0.1). The prompts do not depend on either number.

---

## 2. What Phase 5 built that Phase 6 uses

| Piece | Where | State | What Phase 6 does with it |
|---|---|---|---|
| Signed entitlement token, issue | `POST /v1/entitlement/token` in `apps/api/src/routes/entitlement.ts`; `billing/token.ts`, `billing/entitlement.ts` | Built, verified on staging (5.11) | Nothing changes server-side. Desktop refresh frequency changes (6.1 R8) |
| Token payload | `ver`, `kid`, `uid` (opaque user id), `plan`, `hosted`, `did` (device id), `iat`, `exp`; Ed25519 via Web Crypto; compact `base64url(payload).base64url(signature)` | Built | `hosted` decides whether hosted mode is offered; the cap is not in the token (the server checks it per call) |
| Token expiry | Earlier of 30 days after issue and the end of the paid period plus the 7-day grace (P-14 of Phase 5, approved) | Built | The offline plan check in section 12 relies on it |
| Token verify, desktop | `entitlement/token.rs` (`ed25519-dalek` =3.0.0), `entitlement/keys.rs` (public keys from `NOTEBARN_ENTITLEMENT_PUBLIC_KEYS` at build time), `entitlement/service.rs` (key id, device id, expiry, newest-time-seen clock guard with 24 h tolerance) | Built, verified by tests and a real desktop run (5.11) | `ai_access()` is the first check in the AI gateway |
| Token storage | OS keychain (`entitlement_token`), next to the session; `SecretStore` trait in `account/` | Built | The OpenAI key uses the same store under its own name |
| Kill switch | `ai_control` table (`0007_ai_control.sql`), `aiAllowed(db, userId)` returns allowed or `global_off` / `user_blocked`; missing row reads as off; admin actions audited | Built, verified on staging behind Access (5.13) | The proxy calls it before every hosted request; `docs/archive/admin.md:82` and `docs/archive/billing.md:123` already say so |
| Usage month | `usagePeriodStart(now)` = 00:00 UTC on the 1st (`ai/period.ts`) | Built | The meter's "resets 1 Dec" and the cap row use it |
| Usage tables | `ai_usage_period` (id, user_id, period_start, cap_micro_usd, spent_micro_usd, reserved_micro_usd; unique user + period), `ai_usage_ledger` (id, user_id, feature, model, input_tokens, output_tokens, cost_micro_usd, at) | Schema only, written by admin adjust only | The proxy writes both. No reservation record, request id or outcome column exists (C-2.2) |
| Admin usage view and adjust | `admin/views.ts:95`, `admin/actions.ts:150` | Built | Must coexist with in-flight reservations (C-2.7) |
| Spend alarm | `ops/spend-alarm.ts`: ledger sum this month against `AI_MONTHLY_SPEND_LIMIT_MICRO_USD` and net hosted revenue, 70 % and 100 %, once per level; price-table check reads `AI_PRICE_TABLE_REVIEWED_ON` | Built, tested with synthetic rows | Starts to matter when the ledger is written; the staleness check moves to the real price table (C-2.3) |
| Plans and caps | `billing/plans.ts`: AI Plus cap ₹180, Student ₹120 at ₹95/$ = 1,894,736 and 1,263,157 micro-dollars; `PLANS[id].hosted` | Built, tied to `docs/pricing.md` by a test | The proxy reads the cap from the entitlement when it creates the month's row |
| Account screen | `components/settings/AccountSettings.tsx`, strings `account.ai_*` in `lib/i18n.ts` (off reasons, own key, hosted) | Built | Reused by the AI settings tab; usage meter added (6.2) |
| Data registry | `apps/api/src/account/registry.ts` with a completeness test over `sqlite_master` | Built | Every new D1 table needs an entry or the test fails |

---

## 3. Database migrations and tables

### Desktop (SQLite, Rust owns it)

Migrations `0001` to `0016` in `apps/desktop/src-tauri/migrations/`, registered in `src/migrations/mod.rs`; `migrations/backup.rs` backs up before any migration above version 1. **Next desktop migration: 17.** The outline gives no numbers. The prompts assign them per prompt so two stages never take the same number:

| Number | Prompt | Tables (all with UUIDv7 id, `workspace_id`, `created_at`, `updated_at`, `deleted_at`, `hlc`) |
|---|---|---|
| 17 | 6.1 | `ai_workspace_setting`, `ai_exclusion` (the "no AI" flag) |
| none | 6.3 | Embeddings live in a separate derived file in the library folder by default (P-14), so the main database gets no migration. If the founder chooses vectors inside the main database, this becomes 18 and later numbers move up by one |
| 18 | 6.4 | `ai_thread`, `ai_message`, `ai_message_source` |
| 19 | 6.6 | `ai_cell_provenance` |
| 20 | 6.7 | `study_deck`, `study_card`, `study_review` |
| 21 | 6.8 | `collect_run` (run state for the agent; candidates live in an ordinary database) |

Tables that exist and matter for Phase 6: `reference`, `attachment` (`mime_type`, `path`), `annotation` (`attachment_id`, `page_number`, `text`, `comment`, `position_data`), `pdf_page_text` (`attachment_id`, `page_number`, `text`, `is_ocr`; unique per page), `pdf_page_fts`, `page` and `page_fts` (`title`, `body`, body kept current by `db/pages.rs:441`), `page_yjs_*`, `database`, `property`, `row` (`values_json`), `view`, `collection`, `collection_item`, `canvas`, `canvas_item` (`text_preview`), `highlight_card`, `background_job` (no `hlc` or `deleted_at`; derived, per device), `settings` (`workspace_id` nullable, `key`, `value_json`; used directly by `reader/ocr.rs:63`), `saved_search`, `recent_search`. Five FTS5 tables: `reference_fts`, `annotation_fts`, `pdf_page_fts`, `page_fts`, `note_fts`.

### Server (D1, `apps/api/drizzle/`)

`0000_initial` to `0007_ai_control` (journal in `drizzle/meta/_journal.json`). **Next D1 migration: `0008`**, used by 6.2 (`ai_reservation`, plus additive `request_id` and `outcome` columns on `ai_usage_ledger`). D1 migrations stay additive (Phase 5 rule).

---

## 4. IPC commands

`lib.rs` registers **212** commands (202 at the Phase 5 audit; Phase 5 added account and entitlement commands). Each has a typed wrapper and a browser mock in `apps/desktop/src/lib/ipc.ts`; types are generated by `ts-rs` into `packages/core/src/generated/types.ts`.

Relevant to Phase 6:

- **Plan**: `get_entitlement`, `refresh_entitlement`, `get_account`, `open_account_page`.
- **Search**: `search_unified`, `search_pdf_pages`, `check_search_integrity`, `rebuild_search_index`, saved and recent searches.
- **Jobs**: `enqueue_pdf_job`, `list_background_jobs`, `get_background_job`, `cancel_background_job`, `retry_background_job`, `process_next_pdf_job`, `resume_interrupted_jobs` (nothing in the UI calls the last two; section 1 item 3).
- **Literature review**: `create_literature_review`.
- **Backups**: `create_full_backup`, `restore_full_backup`, `export_library`, `run_integrity_check`.
- **Metadata**: `get_resolver_settings`, `save_resolver_settings` (affected by the `setting` table bug), resolver commands that reach Crossref, OpenAlex, Semantic Scholar and others on user action.

**AI commands: none.** Phase 6 needs AI settings, key save, delete and test, the "no AI" flag, preview confirm and cancel, chat threads, reading-help actions, matrix fill, writing actions, study decks and reviews, collect runs, semantic index status and model download.

---

## 5. API routes

`apps/api/src/app.ts` mounts: health, version, auth, desktop sign-in, account, account deletion, account export, billing, entitlement, webhooks, admin. Rate-limit bindings: `RL_PUBLIC`, `RL_AUTH`, `RL_ACCOUNT` (`env.ts`). **AI routes: none.** 6.2 adds `POST /v1/ai/complete` and `GET /v1/ai/usage`, a new `RL_AI` binding, and new error codes in the closed list (`apps/api/src/errors.ts`, mirrored in `packages/core/src/api/`).

---

## 6. UI state and components

### `packages/ui`

Primitives and composed parts: `Avatar`, `Badge`, `BrandMark`, `Breadcrumbs`, `Button`, `Checkbox`, `CommandPalette`, `ContextMenu`, `Dialog`, `Divider`, `DropdownMenu`, `EmptyState`, `IconButton`, `Input`, `Kbd`, `Popover`, `PropertyRow`, `RadioGroup`, `Resizable`, `ScrollArea`, `Select`, `Sheet`, `SidebarItem`, `Skeleton`, `Switch`, `Tabs`, `Textarea`, `Toast`/`Toaster`, `Tooltip`.

**Missing for Phase 6:** a usage meter (percentage bar with text), a source chip (item, page, optional highlight) that is a real button, a suggestion or diff view (accept and discard), a progress row for background jobs, a banner for inline notices. Build them in `packages/ui` with tests and stories. The Phase 4 environment note still applies: tests use `getByRole('status')` in strict mode, so do not add another always-present `role="status"` region to the app shell.

### `apps/desktop/src`

- Settings: `components/settings/SettingsModal.tsx` with `AccountSettings`, `ImportExportSettings`, `WorkflowSettings`. An AI tab is new.
- Reader: `PdfViewer.tsx`, `ReaderToolbar.tsx`, `ReaderAnnotationSidebar.tsx`, `anchorEngine.ts` (W3C TextQuote anchors from Spike S2). `App.tsx` opens a reader tab at a page with `initialPage` (used by search results, `App.tsx:847`), which source chips can reuse.
- Editor: `BlockEditor.tsx`, `menus/SlashMenu.tsx`, `menus/FloatingToolbar.tsx`, `research/CitationNode.tsx` (citations point to library items by id).
- Copy: every string goes through `lib/i18n.ts` (`messages`, `MessageKey`); AI plan strings already exist (`account.ai_*`).
- `AccountSettings.tsx` says no usage numbers until Phase 6.

---

## 7. Features built in earlier phases (what Phase 6 builds on)

- **Phase 1**: Tauri v2 shell, SQLite with migrations and backups, FTS5, typed IPC, ADRs 0001 to 0008.
- **Phase 2**: library, metadata resolvers (`resolvers/providers/`: arXiv, Crossref, Google Books, OpenAlex, Open Library, PubMed, Semantic Scholar, Unpaywall; resolve by identifier only, no search), imports and exports, PDF pipeline (extraction and OCR exist as code but the queue is not driven, section 1 item 3), reader with highlights, unified search behind `SearchProvider`, browser connector, duplicate merge, watched folder.
- **Phase 3**: pages and block editor with Yjs, research blocks (citation, bibliography, math, figures), databases and views, built-in References and workflow databases, literature-review matrix, Quick Capture, Trash.
- **Phase 4**: canvas with text cards (`canvas_item.text_preview`), connectors, sections, exports.
- **Phase 5**: accounts, billing in Razorpay test mode, entitlement token, admin with kill switch, operations with spend alarm (section 2).
- **Known open items carried in**: nothing has run on macOS (F-12); no real network capture of the app has been recorded; CI cannot start jobs until about 2026-12-11; Playwright and `cargo test` run in CI only on `workflow_dispatch`; page open 412 to 449 ms against 300 ms (Phase 3).

---

## 8. Dependencies and licences

### Already present and useful

| Package | Version | Licence | Use in Phase 6 |
|---|---|---|---|
| `reqwest` (Rust) | 0.13.5, rustls, json, blocking (no `stream`) | MIT / Apache-2.0 | OpenAI calls (own key) and hosted calls from Rust. Add the `stream` feature only if P-7 chooses streaming |
| `tokio` (Rust) | 1.54.1 (`sync time rt macros`) | MIT | job worker, timeouts |
| `keyring` (Rust) | 4.2.0 | MIT / Apache-2.0 | OpenAI key and Semantic Scholar key in the OS keychain |
| `ed25519-dalek` (Rust) | =3.0.0 | BSD-3-Clause | token verification (built) |
| `rusqlite` (Rust) | 0.43.0, `bundled`, `backup` | MIT | local tables; loading `sqlite-vec` |
| `lopdf` (Rust) | 0.47.0 | MIT | generating adversarial PDFs for the safety suite |
| `sha2`, `base64`, `uuid` v7, `chrono`, `serde_json`, `regex`, `url` (Rust) | | MIT / Apache-2.0 | checksums, ids, JSON schema handling |
| `hono`, `zod`, `drizzle-orm`, `wrangler`, `drizzle-kit` | 4.13.19, 4.6.7, 0.45.4, 4.166.0, 0.31.11 | MIT, MIT, Apache-2.0, MIT OR Apache-2.0, MIT | proxy route, validation, D1 |
| `@cloudflare/vitest-plugin` | 1.9.0 | MIT | Worker tests (concurrency test runs here) |
| `@tiptap/*`, `y-prosemirror`, `yjs` | 3.34.0, 1.3.7, 13.6.33 | MIT | writing help in the editor |
| `pdfjs-dist` | 6.5.438 | Apache-2.0 | reader selection for "explain" |
| `@axe-core/playwright` | 4.14.0 | MPL-2.0 (dev) | accessibility scans |

### Candidates for Phase 6 (checked 2026-11-30; pin exact versions at install time)

| Package | Newest stable (date) | Licence | Maintenance | Why, and the catch |
|---|---|---|---|---|
| `sqlite-vec` (Rust) | 0.1.9 (2026-03-31); 0.1.10-alpha.4 newer | MIT / Apache-2.0 | slow (last stable eight months ago) | vectors in SQLite (tech stack). Compatibility with `rusqlite` 0.43 `bundled` **not verified** |
| `tract-onnx` (Rust) | 0.23.11 (2026-11-27) | MIT OR Apache-2.0 | active | pure-Rust ONNX inference; no native runtime download at build |
| `tokenizers` (Rust) | 0.23.2 (2026-09-03); 1.0.0-rc.5 newer | Apache-2.0 | active | tokenizer for the embedding model. Build with default features off where possible (check that it pulls no network code) |
| `ort` (Rust) | no stable 2.x (2.0.0-rc.15, 2026-10-19) | MIT OR Apache-2.0 | active | **not recommended**: release candidate, downloads ONNX Runtime binaries at build time |
| `fastembed` (Rust) | 7.8.0 (2026-11-22) | Apache-2.0 | active | **do not add**: builds on `ort` and downloads models from Hugging Face by itself |
| `eventsource-stream` (Rust) | 0.2.3 | MIT OR Apache-2.0 | slow | only if streaming is chosen (P-7); a small hand-written parser is preferred |
| An embedding model (for example a small English sentence-embedding model of about 20 to 35 MB) | | must be Apache-2.0 or MIT, **checked by the founder** | | F-24, P-12, P-13 |

**Do not add:** the `openai` npm or Rust SDKs (one `fetch` in the Worker and `reqwest` in Rust cover the two endpoints, as Razorpay was done with `fetch`); LangChain or similar agent frameworks; any analytics or tracing SDK; `fastembed` (above).

---

## 9. CI workflows

- `ci.yml`: on pull requests and pushes to `main` (docs, `**/*.md` and `prompts/**` ignored): format, lint, typecheck, core unit tests; API tests, `db:check`, schema agreement and a bundle check per environment; Rust fmt and clippy. **Playwright, `cargo test` and the Windows Rust job run only on `workflow_dispatch`** (Actions minutes, `docs/ci-and-launch.md`).
- `desktop-build.yml`: manual Windows and macOS installers. `release.yml`: on `v*` tags, unsigned unless certificates exist.
- **GitHub Actions cannot start jobs until about 2026-12-11** (account billing; Phase 5 retro). Every check in Stages A and B will be run locally first.
- Nothing runs an AI evaluation. Outline item 10 asks for one on prompt or model changes (C-10.2).
- This branch adds only docs and prompts, so CI does not run for it.

---

## 10. Open TODOs and known defects

- No `TODO` or `FIXME` in `apps/` or `packages/` source (`.ts`, `.tsx`, `.rs`, `.sql`).
- **Seen, not fixed (out of scope for this branch):**
  - The background job queue is never driven (section 1 item 3). Phase 6 Stage B needs a worker, so the fix is inside 6.3 (P-16).
  - OCR runs inside the writer lock (`queue/background.rs`).
  - `db/settings.rs` uses table `setting`; the schema has `settings` (P-17).
  - `.env.example` lists `ANTHROPIC_API_KEY` (6.2 removes it).
  - The automatic entitlement refresh runs more often than once a day (6.1 R8).
  - The production `ai_control` global row was seeded enabled by `0007_ai_control.sql`, and nothing on record says it was switched off since (F-28).
  - `prompts/commands/` does not exist, although the outline says each phase has a reconcile command there; this prompt was run directly (C-0.3).

---

## 11. The four checks asked for

### How the entitlement token is issued and verified

1. **Issue.** `POST /v1/entitlement/token` requires a session (`requireSession`) with a device id (desktop sessions only; a browser session is refused with `forbidden`). It loads the entitlement for the user; a Free or lapsed plan gets `{ plan: 'free', token: null }`. Otherwise it signs `{ver, kid, uid, plan, hosted, did, iat, exp}` with the Ed25519 key from the Wrangler secret `ENTITLEMENT_SIGNING_KEY` (key id from `ENTITLEMENT_KID`), with `exp` the earlier of 30 days and the paid period's end plus 7 days. Missing key: `billing_unavailable` (production today).
2. **Verify.** The desktop keeps the token in the keychain. `evaluate()` reads it, refuses a clock more than a day earlier than the newest time it has seen (`ClockSetBack`), then checks the signature against the built-in keys for that `kid`, the device id against this computer's id, and the expiry. Any failure is an `OffReason` (`NoToken`, `Expired`, `ClockSetBack`, `Invalid`, `WrongDevice`). It sends nothing.
3. **Refresh.** `refresh(account, force)` sends a request only when signed in and, unless forced, only when the token is missing or ends within 7 days. It runs about 10 s after launch and then every 24 hours unforced, and **forced** each time the Account screen opens (`refresh_entitlement`). A server answer with no token removes the stored one. A debug build needs `NOTEBARN_API_BASE_URL` and `NOTEBARN_ENTITLEMENT_PUBLIC_KEYS` at build time, or a valid token is silently dropped (Phase 5 retro).

### Whether a Rust HTTP client for OpenAI-style calls exists

No. There are two HTTP clients, neither usable as is: `api_client::ApiClient` (only our API: base URL from build config, request id, envelope parsing, 10 s connect and **30 s request timeout**, too short for some model calls) and `resolvers::transport::ReqwestTransport` (GET only, rate limiter and backoff, a user agent carrying the contact email for polite pools). Phase 6 adds `ai::provider::openai` on the existing `reqwest`, with no new crate (C-1.3).

### The current state of search (`SearchProvider`)

`search/provider.rs` defines `trait SearchProvider { fn name(); fn search(conn, workspace_id, &ParsedSearchQuery, limit, offset) -> SearchResponse }` with one implementation, `SqliteFtsSearchProvider` ("sqlite_fts5"), which searches references, PDF pages, highlights, notes and pages with FTS5. `search/maintenance.rs` checks and rebuilds the FTS index; `saved_searches.rs` stores saved searches. There are no vectors. A hybrid provider can implement the same trait (C-3.5).

### The current state of the job runner

`background_job` (migration 6: `job_type` text, `entity_id`, priority, status `queued | running | completed | failed | cancelled`, progress, attempts, max attempts, error, payload JSON, timestamps; foreign key to `workspace`). `queue/background.rs` enqueues, lists, cancels, retries, resumes interrupted jobs and processes **one** job synchronously per call; the dispatch knows `extract_text`, `thumbnail` and `ocr` and fails any other type. Nothing calls it in the app (section 1 item 3). There is no worker thread, no throttling, no cancellation inside a running job and no progress beyond the stored number. The metadata queue (`queue/mod.rs`, `metadata_queue`) is a separate mechanism.

---

## 12. Proposals asked for

### A paid AI plan check that works with no network

The token already makes this possible; the prompts keep it and make it the only gate.

1. **Every AI action asks `ai_access()` first, offline.** The check reads the keychain and verifies the signature, key id, device and expiry against the computer's clock with the newest-time-seen guard. No network. `Off(reason)` stops the action before anything else happens, and the UI shows the reason with the strings that exist (`account.ai_*`).
2. **Expiry is the revocation.** Because `exp` is the earlier of 30 days and the paid period's end plus 7 days, a lapsed or cancelled plan reaches an offline computer by itself; nothing needs to be pushed. The cost (Phase 5 P-14, approved): an annual or monthly subscriber who stays offline across a renewal has AI off until the app next reaches the server. A refund or an admin grant changes the token only at the next refresh.
3. **Refresh stays rare and contentless.** At most one automatic attempt in 24 hours, only when signed in, persisted across restarts (6.1 R8); an explicit "Check my plan" button may force one. The request carries the session and an empty body.
4. **Own-key mode never needs our server after the token is issued.** An AI Key subscriber can work offline from us (but online to OpenAI) until the token expires. The kill switch cannot reach own-key mode, by design (`docs/archive/admin.md`).
5. **Hosted mode is checked again on the server on every call** (plan from D1, `aiAllowed`, cap), so the token's `hosted` flag only decides what the desktop offers; it never grants spending.
6. **Clock tampering** is handled by the existing guard; a clock set forward only shortens the token's life.

### One enforcement point for consent, the "no AI" flag and the switches

A single Rust module, `ai::gateway`, is the only code that can send anything to an AI provider. The prompts require all of the following, so that no feature can bypass it:

1. **Fixed order of checks**, each a separate tested step: app-wide AI switch, then `ai_access()`, then the workspace switch, then the "no AI" flag on every source, then consent, then the provider. A failed step returns before the next one runs.
2. **Features pass references, not text.** A feature hands the gateway typed `SourceRef`s (item, attachment and page range, annotation, page, canvas, database row) and the user's own words. The gateway loads the text itself, applies the flag (with the inheritance rules in P-5) and builds the payload. Retrieval for AI filters flagged content in SQL as well, so the check happens twice.
3. **Type-level guard.** Providers accept only a `ConsentedPayload`, whose fields are private to `ai::gateway`. Code outside the module cannot construct one, so it cannot call a provider without passing every check. The provider module is `pub(in crate::ai)`.
4. **What is previewed is what is sent.** The gateway builds the exact request bytes, returns a preview with an id, keeps the bytes and their SHA-256 for 10 minutes, and on confirmation sends those bytes after re-checking the hash, the flag and the switches. "Don't ask again" is stored per workspace and per destination (own key or hosted) and is checked in the same step.
5. **Structure tests.** A test scans `src/` and fails if `api.openai.com`, the hosted AI route, or a provider's call methods appear outside `src/ai/`; a table-driven test lists every AI command and proves each is stopped by each switch and by the flag with a recording transport that sees **zero** requests (AGENTS rule 8); a test fails when an AI command exists that is not in the table.
6. **The webview stays closed.** The CSP is not loosened, so the frontend cannot reach OpenAI or our AI route directly.
7. **The server cannot see the flag.** The per-document flag and consent are enforced on the computer by design (the server never holds library content); the server enforces plan, kill switch, cap and limits. `docs/ai.md` says so.

---

## 13. Contradictions and missing assumptions, per outline item

Source: `prompts/07-phases-5-to-9-outline.md`, "Phase 6: AI", items 1 to 10, the acceptance line and the risks line.

### Whole phase

- **C-0.1 Duration.** Outline 8 to 10 weeks; roadmap 5 to 7 weeks (re-estimated 2026-11-30). Roadmap wins.
- **C-0.2 Phase 5 is closed.** `v0.6.0-accounts` is tagged and every manifest is 0.6.0. Open Phase 5 rows that touch Phase 6: no real network capture, no Mac, CI blocked, the free signed-in request decision.
- **C-0.3 No reconcile command file.** The outline says each phase has a command in `prompts/commands/`; the folder does not exist. This reconcile was run from a pasted prompt.
- **C-0.4 The webview has no network.** All AI traffic goes from Rust; the CSP is not loosened.
- **C-0.5 Sync-ready columns** (UUIDv7 id, `workspace_id`, `hlc`, `deleted_at`) on every new desktop table (outline common rule).
- **C-0.6 Production cannot run AI before Phase 9** (section 1 item 6). Live checks run on staging; production stays off (F-28, P-10).
- **C-0.7 CI.** Actions blocked until about 2026-12-11; Rust and browser tests run in CI only by hand.
- **C-0.8 Commit scopes.** `commitlint.config.mjs` allows `ai`, `search`, `api`, `db`, `desktop`, `ui`, `reader`, `editor`, `library`, `canvas`, `docs`, `prompts`, `ci`, `deps` and others. Use `ai` for AI code, `search` for embeddings and hybrid search. Do not use `sync`.
- **C-0.9 No Mac** (F-12). Embedding speed and memory on macOS cannot be measured; those rows stay open with an owner.
- **C-0.10 `.env.example` lists `ANTHROPIC_API_KEY`**; OpenAI is the only provider at launch (tech stack). Removed in 6.2.
- **C-0.11 Public promises.** The landing and privacy pages promise "turn AI off completely whenever you like" (needs an app-wide switch, added in 6.1) and "the text you approve in the preview is sent" (with "don't ask again" the person approves once per workspace; wording goes to Phase 9 legal, P-24).
- **C-0.12 Safety comes last in the outline order** (item 9) but the first feature that sends retrieved PDF text (item 4) is already exposed to prompt injection. The baseline defences ship with 6.4 and 6.5; 6.9 adds the adversarial suite and proves them across features. The stage grouping is unchanged.
- **C-0.13 Copy.** Every new string goes through `lib/i18n.ts`; sentence case; AI output is always labelled as AI-generated with a way to check the source (AGENTS 6).

### Item 1: AI settings, plan gate and consent

- **C-1.1** `ai_access()` exists; 6.1 calls it and does not rebuild the token logic. The outline's "expiry 30 days" is the earlier-of rule in code (Phase 5 P-14).
- **C-1.2** Refresh frequency and payload differ from the outline (section 1 item 5). The prompt limits automatic refresh to once a day; the payload wording is P-1; the free signed-in request is P-2.
- **C-1.3** No `LlmProvider`, no OpenAI client. `ApiClient`'s 30 s timeout needs a per-request override for AI. Which OpenAI endpoint (Responses or Chat Completions) and how to turn off server-side storage of responses must be read from OpenAI's documentation on build day and recorded (**not verified** here); the request must ask OpenAI not to store the response where the API allows it.
- **C-1.4** The keychain store exists (`account::SecretStore`, `keyring` 4.2.0). The OpenAI key gets its own entry; it is never returned to the webview.
- **C-1.5** AI settings cannot use `db/settings.rs` (wrong table name, P-17). Migration 17 adds typed tables; the app-wide switch is a `settings` row with `workspace_id` NULL written by the AI module directly, as `reader/ocr.rs` reads that table.
- **C-1.6** "Per-document 'no AI' flag": there is no such column, and "document" is not defined. Notebarn has references (with attachments, PDF text, highlights and notes), pages (with sub-pages), databases (with rows), canvases (with cards) and collections. Default inheritance in P-5. Stored in one table (`ai_exclusion`) rather than a column on six tables.
- **C-1.7** "Model choice from a short list": `docs/pricing.md` names model *classes* and says listings disagree; real model ids and prices must be read on build day. The pricing conclusion limits hosted mode to the small class at launch (P-6).
- **C-1.8** "Key test": a request that sends only the key (for example listing models) is assumed to cost nothing; **not verified**.
- **C-1.9** The Account screen already shows the AI state; Settings has no AI tab.
- **C-1.10** "Don't ask again for this workspace" versus the privacy page's "text you approve" (C-0.11).
- **C-1.11** The kill switch does not reach own-key mode (by design; the admin page says so).

### Item 2: Hosted AI proxy and credit meter

- **C-2.1** `aiAllowed` and `usagePeriodStart` exist and must be used as `docs/archive/admin.md` says. The usage month is the calendar month in UTC, not the subscription period: a person who subscribes on the 25th gets a full cap for six days, and annual plans keep a monthly cap (P-11).
- **C-2.2** The usage tables have no reservation record, request id or outcome. Refunds, idempotent settlement and the sweep of stuck reservations need `ai_reservation` and two additive ledger columns (D1 `0008`), with registry entries.
- **C-2.3** The price table does not exist; the spend alarm reads only `AI_PRICE_TABLE_REVIEWED_ON`. 6.2 makes the table the source of the date and removes the variable (or keeps it only as an override, stated).
- **C-2.4** The spend alarm sums `ai_usage_ledger.at` within the month, so settlement must write `at` as the settle time in the same month as the reservation's period (edge: a call that straddles midnight on the 1st).
- **C-2.5** Rate limits: the Workers rate-limiting binding counts per 10 or 60 seconds only (verify on build day), so per-minute uses a new `RL_AI` binding and per-day counts reservations in D1.
- **C-2.6** `OPENAI_API_KEY` is set nowhere (F-21).
- **C-2.7** The admin page resets and adjusts `spent_micro_usd` (`admin/actions.ts`); in-flight reservations must survive an adjustment.
- **C-2.8** The OpenAI limit is $5 (F-19); the staging concurrency check with real calls must use a lowered staging cap, not real volume.
- **C-2.9** "Low reasoning effort" and the output-token parameter name depend on the endpoint and model (**not verified**).
- **C-2.10** Worst-case input tokens need a token count. The Worker has no tokenizer; a byte count is a safe upper bound (P-8).
- **C-2.11** "One-click switch to own-key mode" only works if a key is saved; otherwise the click opens the key field first. AI Plus includes own-key mode (`docs/pricing.md`).
- **C-2.12** Durable Object: only if the D1 test fails (tech stack). None exists.

### Item 3: Local embeddings and hybrid search

- **C-3.1** No `sqlite-vec`, no ONNX runtime, no embedding code (section 8 for candidates).
- **C-3.2** "Optional download with checksum": the host is not decided. Our own host breaks "a signed-out app makes no request to our servers"; Hugging Face is a third party needing approval (AGENTS 3); bundling grows the installer (P-13, F-24).
- **C-3.3** The model's licence and size are not chosen (F-24).
- **C-3.4** Page text comes from `pdf_page_text`, which only the never-driven job queue fills (section 1 item 3). Stage B builds the worker first.
- **C-3.5** `SearchProvider` has the right shape; hybrid is a second implementation with reciprocal rank fusion; unified search keeps working without the model.
- **C-3.6** "Index lives in the library folder and is included in backups or rebuilt on restore": the full backup zips the library folder (`exporters/backup.rs:86`), so a separate index file there is included automatically (P-14).
- **C-3.7** Embeddings are free (AGENTS 7): no entitlement check, no account, no network after the download.
- **C-3.8** Whether content flagged "no AI" is embedded at all (P-15).
- **C-3.9** Budgets: cold start under 2 s, typing under 16 ms, search 200 ms on 5,000 items (Phase 2). Indexing must not break them.

### Item 4: Grounded chat

- **C-4.1** Scope targets exist (reference, collection, canvas, page, workspace).
- **C-4.2** Source chips `{item, page, annotation?}` are new; the reader can already open at a page (`initialPage`), and TextQuote anchors can highlight the passage. They are not the editor's `CitationNode`.
- **C-4.3** "History stored locally only" needs tables (migration 18) and a rule for history that contains text from an item later flagged (P-23).
- **C-4.4** "Weak retrieval" has no threshold yet; it is set from the evaluation (6.10). Until then a conservative default is used and recorded.
- **C-4.5** Citing claims needs structured output with passage ids and validation of every id.

### Item 5: Reading help

- **C-5.1** "What this paper cites that I don't have" can be answered without AI from OpenAlex's reference list (resolver exists, by DOI), and it overlaps Phase 7 item 5 ("missing from my library", free). Under "AI is the only paid feature" the non-AI path must be free (P-18).
- **C-5.2** "Explain a selection" needs entry points in the reader (no selection menu yet beyond highlighting) and the editor (`FloatingToolbar`).
- **C-5.3** Long papers exceed the per-feature budget (`docs/pricing.md` assumes 15,000 input tokens per summary); splitting raises cost, which the preview must show.

### Item 6: Literature-review matrix

- **C-6.1** The matrix exists (section 1 item 8). The outline's "question, method, sample, findings, limitations" map to Research question, Methodology, Sample size, Key findings, Limitations.
- **C-6.2** No per-cell metadata; a provenance table is needed (migration 19).
- **C-6.3** Sample size is a number column; the model may find no number. The cell must stay empty with a note, never a guess.
- **C-6.4** A batch over many papers is many AI calls; rule 8 needs one preview that lists them, and the job worker (6.3) runs them.

### Item 7: Writing help and study tools

- **C-7.1** The editor has `FloatingToolbar` and `SlashMenu`; there is no suggestion or diff view.
- **C-7.2** "Never inserts a citation the library does not contain": citations in the editor are `CitationNode`s pointing at library ids; free text such as "(Smith, 2020)" or a DOI in the output is not a node and must be caught too.
- **C-7.3** "AI-free documents blocked" is the 6.1 flag on pages.
- **C-7.4** No flashcards, quizzes or scheduler exist. The scheduler is free, so hand-made cards must exist on the Free plan or the free scheduler has nothing to schedule. Algorithm choice P-19.

### Item 8: Find-and-collect agent

- **C-8.1** OpenAlex and Semantic Scholar providers resolve by identifier only; search endpoints are new. Semantic Scholar has low unauthenticated rate limits; an API key is optional (F-26). Terms of use for a commercial app are a founder check (F-26).
- **C-8.2** "Staging database": the existing database engine is used (as the literature review does), so candidates are an ordinary database the person can sort and filter; run state is a small table (migration 21).
- **C-8.3** "Local background jobs with progress and cancel": needs the 6.3 worker (C-3.4).
- **C-8.4** Search queries and the contact email (OpenAlex polite pool, from resolver settings) go to public services on user action; Phase 7's rule (hosts listed in Settings) is applied now.

### Item 9: Safety

- **C-9.1** Order (C-0.12).
- **C-9.2** Adversarial PDFs can be generated with `lopdf` (present).
- **C-9.3** The Worker logger already excludes bodies (5.1 test); desktop logs (`tauri-plugin-log`) have no content test yet.
- **C-9.4** "Abuse limits" for own-key mode protect the person's own bill; the server limits apply only to hosted.

### Item 10: Evaluation harness and cost report

- **C-10.1** `docs/ai-evals.md` does not exist; there are no sample libraries or labelled questions. PDFs must be openly licensed (F-23).
- **C-10.2** "CI runs it on prompt or model changes": Actions blocked until about 2026-12-11; a real-model run needs a GitHub secret and a budget (F-25), and the OpenAI limit is $5 (F-19).
- **C-10.3** The cost report needs real hosted calls on staging (the ledger) and own-key usage numbers.
- **C-10.4** "Recorded and reviewed": a dated founder review.

### Acceptance and risks lines

- Every acceptance item is kept and mapped in the tracker. "Own-key traffic never touches our servers (network inspection, recorded)" needs a recorded capture, which Phase 5 never ran (method: `tools/phase5-exit-check.md`); it is owned by 6.1 (key test) and the wrap-up (a real chat) (F-27).
- "Paid own-key mode feeling like paying for nothing" is a product risk (R-8); the evaluation and the reading-help outputs are the answer, and the pricing document keeps the decision.
- No wrap-up item exists in the outline; prompt 6.11 holds the exit check, version 0.7.0, retro and the founder-run tag, as 5.15 did.

---

## 14. Risks and founder-only prerequisites by stage

| Stage | Prompts | Founder-only prerequisites | Key risks and mitigations |
|---|---|---|---|
| **Before A** | n/a | Merge this reconcile; decide or accept defaults for P-1 to P-25; F-28 (switch hosted AI off on production) before any 6.2 deploy to production | **R-1** Content leaves the computer without consent: one gateway, type-level guard, zero-request tests per block |
| **A** | 6.1, 6.2 | F-21 `OPENAI_API_KEY` on staging; F-22 founder's own OpenAI key for own-key runs (typed into the app, never into chat); F-29 staging test accounts on AI Key and AI Plus (test-mode purchase or admin grant); F-19 confirmed ($5 is enough for Stage A) | **R-2** Overspend: atomic conditional reservation, settle, refund, sweep at worst case, concurrency test, OpenAI hard limit. **R-3** OpenAI API details (endpoint, storage flag, parameter names) differ from assumptions: read the docs on build day and record them |
| **B** | 6.3 | F-24 embedding model (licence, size) and download host approval; F-12 a Mac for measurements (open) | **R-4** Turning the job queue on for the first time runs every queued PDF job: throttle, pause setting, OCR outside the writer lock, measure cold start and typing with the worker running. **R-5** `sqlite-vec` with `rusqlite` 0.43 may not build: separate index file so the main database never depends on it |
| **C** | 6.4, 6.5 | F-23 a sample library of openly licensed papers for manual checks; staging hosted key working | **R-6** Hallucinated or wrong citations: id validation, weak-retrieval decline, page chips, evaluation in F. **R-7** Prompt injection through PDFs before 6.9: baseline defences ship here |
| **D** | 6.6, 6.7 | none new | **R-8** AI writing over the user's work: suggestions only, undo, never overwrite a user value without a choice. Citation guard |
| **E** | 6.8, 6.9 | F-26 Semantic Scholar key (optional) and the OpenAlex and Semantic Scholar terms read for commercial use | **R-9** Rate limits and terms of public services. **R-10** Agent loops and cost: step, query and token caps per run |
| **F** | 6.10 | F-23 founder review of labelled questions; F-25 eval budget and (optional) GitHub secret; F-19 raised above $5 with the alarm below it | **R-11** Evaluation without CI until about 2026-12-11 and with a small budget: mock eval locally, real eval on demand with a hard budget stop |
| **Wrap-up** | 6.11 | F-27 recorded network capture (own-key chat and hosted chat, Windows; macOS when a Mac exists); say "tag it" | **R-12** Exit criteria that need live runs, a Mac or CI stay open with owners, as in Phases 3 to 5 |

---

## 15. Founder-only list

Nothing here is created by the agent. Keys go into the OS keychain through the app or into Wrangler or GitHub secrets, never into the repo or the chat.

| ID | Item | Needed before | State at the audit |
|---|---|---|---|
| F-11 | Lawyer review, including the AI data-handling statement and the privacy page's consent wording (P-24) | Phase 9 | Open (Phase 5) |
| F-12 | A Mac (macOS measurements, embeddings, network capture) | B, wrap-up | Open (Phase 5) |
| F-19 | OpenAI account and dashboard spend limit | A; raise before F | Done at $5 (2026-11-29); raise before Stage F |
| F-20 | Entitlement signing key | A | Done on staging; production waits for Phase 9 |
| F-21 | `OPENAI_API_KEY` for hosted AI as a Wrangler secret on staging (production only at the Phase 9 go-live) | 6.2 live runs | Not set (`docs/archive/ops.md:57`) |
| F-22 | The founder's own OpenAI key for own-key runs, typed into the app on the founder's computer | 6.1 live runs | Not started |
| F-23 | Openly licensed sample papers (CC BY or CC0, licence recorded per file) and review of the labelled questions | C (manual), F (eval) | Not started |
| F-24 | Embedding model choice (licence, size) and approval of the download host (P-13) | B | Not started |
| F-25 | Evaluation budget per run and, optionally, an OpenAI key as a GitHub secret for an on-demand CI run | F | Not started |
| F-26 | Optional Semantic Scholar API key; read the OpenAlex and Semantic Scholar terms for a commercial app | E | Not started |
| F-27 | Recorded network capture: own-key and hosted AI on Windows (TCPView or Wireshark), macOS later | 6.1 (key test), wrap-up | Not started |
| F-28 | Switch hosted AI off on production (admin kill switch) until the Phase 9 go-live | before any 6.2 production deploy | Not started (the production row is enabled) |
| F-29 | Staging test accounts on AI Key and AI Plus (test-mode purchase or admin grant), signed in on the founder's desktop | A | Not started |

Secrets (names only): `OPENAI_API_KEY` (Wrangler, staging; production at Phase 9), optionally `OPENAI_EVAL_API_KEY` (GitHub secret, F-25). Desktop keychain entries: `openai_api_key`, `semantic_scholar_api_key`. No DNS record is needed unless P-13 chooses our own model host.

---

## 16. Proposed changes

Every proposal (P-1 to P-25) is in `prompts/08-phase-6-ai.md`, section "Proposed changes for founder decision", with the default each prompt implements. None is applied as a decision; the prompts build the stated default until the founder says otherwise.

Nothing in the outline was weakened: every outline item, the seven acceptance criteria of the outline and the six exit criteria of the roadmap appear in the prompts and the tracker.
