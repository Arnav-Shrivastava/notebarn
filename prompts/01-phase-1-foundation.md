# Phase 1 — Foundation (Antigravity prompts)

**Goal:** a monorepo with CI, a design system package, a Tauri desktop shell that looks like the product, a Rust core with SQLite, and five spikes that answer the riskiest questions with written go/no-go decisions.

**Before you start:** Phase 0 is merged and tagged. Install Rust (rustup, stable), pnpm, and the Tauri prerequisites for your OS (Windows: Microsoft C++ Build Tools and WebView2; macOS: Xcode command line tools). Check the current Tauri v2 prerequisites page before running 1.3 and tell the agent if anything differs.

**Conventions for every prompt below**
- Start with: `git switch main && git pull --ff-only && git switch -c <branch>`.
- End with: commits per step, `git push -u origin <branch>`, print the PR/compare link, do not merge.
- Read `AGENTS.md`, `docs/02-tech-stack.md`, and `docs/03-design-system.md` first.
- Report: what changed, how you verified, open questions.

---

## Prompt 1.1 — Monorepo scaffold, tooling, CI

Branch: `phase-1/monorepo`

```text
GOAL
Create the pnpm + Turborepo monorepo described in docs/02-tech-stack.md, with quality tooling and CI. Keep apps/landing untouched.

STEPS
1. Root: package.json (private, packageManager pinned), pnpm-workspace.yaml (apps/*, packages/*), turbo.json (build, dev, lint, typecheck, test pipelines with caching), tsconfig.base.json (strict, noUncheckedIndexedAccess, moduleResolution bundler, target ES2022), .nvmrc (current LTS).
2. Lint/format: choose ONE of {ESLint + Prettier, Biome}. State the choice and why in one paragraph in docs/decisions/0001-lint-format.md (create the folder). Configure it for TS/React and make `pnpm lint` and `pnpm format:check` work across the repo.
3. Packages: create empty-but-valid packages `packages/core`, `packages/ui`, `packages/sync`, `packages/citations` each with package.json (name @notebarn/<name>), tsconfig, src/index.ts, and a trivial Vitest test so `pnpm test` is green.
4. Commit hygiene: husky + lint-staged + commitlint with config-conventional and the scopes in docs/05-git-workflow.md. Verify a bad commit message is rejected.
5. Vitest configured at the root (workspace mode).
6. `.env.example` at root (empty header + comments), README section "Development" listing prerequisites and commands.
7. CI: `.github/workflows/ci.yml` running on pull_request and push to main: checkout, setup pnpm and Node (cache), install with frozen lockfile, lint, typecheck, test. Use pinned major versions of actions.
8. Dependabot config (`.github/dependabot.yml`) for npm, cargo (ready for later), and github-actions, weekly, grouped.

COMMITS
- `build: set up pnpm workspace and turborepo`
- `build: add typescript base config and shared package skeletons`
- `build: add lint, format and commit hooks`
- `ci: add pull request workflow`
- `chore(deps): add dependabot configuration`

ACCEPTANCE
- `pnpm install && pnpm lint && pnpm typecheck && pnpm test` passes locally and in GitHub Actions on the PR.
- A commit with message "bad message" is rejected by the hook.
```

---

## Prompt 1.2 — Design system package (`packages/ui`)

Branch: `phase-1/ui-system`

```text
GOAL
Implement docs/03-design-system.md as a reusable React package with a component gallery.

STEPS
1. Tokens: `packages/ui/src/tokens.css` with all CSS variables (light, system dark, [data-theme] overrides), block/highlight color pairs, spacing, radius, shadows, motion. Export a Tailwind preset (`packages/ui/tailwind-preset.ts`) mapping tokens to utilities.
2. Fonts: self-host Inter variable, Source Serif 4, JetBrains Mono (woff2 + OFL licenses) inside the package; no network font requests.
3. Primitives built on Radix UI: Button (primary/secondary/ghost/danger; sizes sm/md), IconButton, Input, Textarea, Select, Switch, Checkbox, Kbd, Badge/Tag (with the 9 block colors), Tooltip, Popover, DropdownMenu, ContextMenu, Dialog, Sheet (peek panel), Tabs, Toast, Skeleton, Avatar, Divider, ScrollArea, Resizable panels.
4. Composed: SidebarItem (indent, chevron, icon, hover actions), Breadcrumbs, PropertyRow, EmptyState, CommandPalette shell (cmdk or similar; justify the dependency), Menu item with shortcut display.
5. Icons: re-export a curated Lucide set (16/20 px, stroke 1.5–1.75) and create our own brand mark component.
6. Component gallery: use Ladle (or Storybook if you justify it) with stories for every component in light and dark, plus a keyboard-navigation checklist page.
7. Accessibility: every interactive component has visible focus (2 px ring), correct roles, and keyboard behavior; add automated axe checks to component tests (Vitest + testing-library).
8. Docs: `packages/ui/README.md` with usage and a short "adding a component" guide.

CONSTRAINTS
- Components use tokens only (no raw hex).
- No Notion assets or copied code. Our icons and our look.
- Each new dependency listed with license in the PR description.

COMMITS (one per group)
- `feat(ui): add design tokens, tailwind preset and fonts`
- `feat(ui): add form and button primitives`
- `feat(ui): add overlay primitives (popover, menu, dialog, toast)`
- `feat(ui): add layout and composed components`
- `docs(ui): add component gallery and readme`

ACCEPTANCE
- Gallery runs; every component renders correctly in light and dark; axe checks pass; screenshots of the gallery in both themes are attached to the PR (save under docs/screenshots/phase-1/).
```

---

## Prompt 1.3 — Tauri v2 desktop shell

Branch: `phase-1/tauri-shell`

```text
GOAL
Create apps/desktop: a Tauri v2 app with a React + TypeScript + Vite UI that opens on macOS and Windows with the Notebarn app shell.

STEPS
1. Scaffold apps/desktop with Tauri v2, React 19, TypeScript strict, Vite, Tailwind using the @notebarn/ui preset. Identifier `in.notebarn.app`, product name "Notebarn".
2. Window: 1280×800 default, 900×600 minimum, hidden title bar on macOS with traffic-light inset (overlay style), standard custom-draggable top bar on Windows. Remember window size and position.
3. Single-instance, deep-link scheme `notebarn://` registered (no handler logic yet beyond logging a parsed URL), native app menu (macOS) and basic menu (Windows) with standard items.
4. Dev scripts: `pnpm --filter desktop tauri dev` and `build`. Document them.
5. Security: configure Tauri capabilities/permissions with the minimum set; no wildcard filesystem access; CSP for the webview (no remote script sources); disable devtools in release builds.
6. App icon placeholders generated from our mark (all required sizes).
7. Verify a debug build starts on the OS you are on. Document anything that needs a manual step on the other OS.

COMMITS
- `feat(desktop): scaffold tauri v2 app with react and vite`
- `feat(desktop): configure window behavior, single instance and deep link`
- `build(desktop): add icons, capabilities and csp`
- `docs(desktop): document dev and build commands`

ACCEPTANCE
- `pnpm --filter desktop tauri dev` opens a window showing the Notebarn mark and "Hello" from the UI package.
- Window position/size persists across restarts.
- No unexpected network requests.
```

---

## Prompt 1.4 — Rust core: SQLite, migrations, typed IPC

Branch: `phase-1/rust-core`

```text
GOAL
Build the local database layer in Rust with migrations and typed IPC to the UI.

STEPS
1. In apps/desktop/src-tauri create modules: `db` (connection + pragmas), `migrations`, `models`, `commands`, `error`.
2. SQLite via rusqlite (bundled) with: WAL mode, foreign_keys ON, synchronous NORMAL, busy_timeout, a single writer + read pool. Database lives in the OS app-data directory under `Notebarn/`, with the library files folder next to it.
3. Migrations: versioned, forward-only SQL files embedded in the binary, applied in a transaction at startup, recorded in `schema_migrations`. Before applying any migration, copy the database to `backups/` with a timestamp (keep the last 5). Refuse to open a database newer than the app understands.
4. Schema v1 per docs/02-tech-stack.md data model principles: workspace, page, database, property, row, view, reference, creator, collection, collection_item, tag, reference_tag, attachment, annotation, link, canvas, canvas_item, sync_op, blob, settings. Every table: id (UUIDv7 text), workspace_id where applicable, created_at, updated_at, deleted_at, hlc. Add FTS5 virtual tables for reference metadata and annotation text. Add a `schema` diagram in docs/db-schema.md (Mermaid ER).
5. Error type with user-safe messages and internal details; never leak file paths or user content in errors shown in the UI.
6. IPC: expose a minimal set of commands (create/list/get/update/delete workspace; create/list pages; get_app_info; run_integrity_check). Generate TypeScript types from Rust (ts-rs or specta; justify the choice) into packages/core.
7. Rust tests for migrations (up from empty, idempotent, refuse newer DB), and CRUD. Add `cargo clippy -- -D warnings` and `cargo fmt --check` to CI.
8. Startup integrity check (`PRAGMA integrity_check` on demand and quick_check at startup); if it fails, surface a recoverable error with a restore-from-backup option (UI later).

CONSTRAINTS
- No ORM. Plain SQL in versioned files, parameterized always.
- No business logic in command handlers beyond validation; keep logic in modules.

COMMITS
- `feat(core): add sqlite connection, pragmas and migration runner`
- `feat(core): add schema v1 with fts5 tables`
- `feat(core): add typed ipc commands and generated types`
- `test(core): add migration and crud tests`
- `ci: run clippy, rustfmt and cargo test`
- `docs(db): add schema diagram`

ACCEPTANCE
- Fresh install creates the database and applies migration 1; a backup is created before later migrations; tests green in CI; UI can create a workspace and list it via typed IPC.
```

---

## Prompt 1.5 — App shell UI

Branch: `phase-1/app-shell`

```text
GOAL
Build the Notion-style application shell in apps/desktop using @notebarn/ui, wired to the Rust core.

STEPS
1. Layout per docs/03-design-system.md: resizable left sidebar (200–420 px, collapsible, remembers width), top bar with breadcrumbs and actions, central page area, optional right peek panel (toggle).
2. Sidebar: workspace switcher, Search, Library, Reading queue, Favorites, Pages tree (create, rename, nest by drag, reorder with fractional indexing, collapse state saved), Trash. Real data from SQLite through IPC.
3. Tabs above the top bar (open in new tab, close, reorder, middle-click) and back/forward navigation with an in-memory history stack.
4. Command palette (Cmd/Ctrl+K): search pages, run commands (New page, Toggle theme, Toggle sidebar, Open settings). Pluggable command registry for later features.
5. Keyboard shortcut framework: central registry, conflict detection, platform-aware labels (⌘ vs Ctrl), settings screen lists them.
6. Settings window/page: Appearance (theme light/dark/system, page font, text size), Library location (display only for now), About (version, schema version), Backups (list backups from 1.4, "Restore" disabled until later).
7. Page view: title, icon picker (emoji), cover placeholder, and an empty body ("Type / for blocks" placeholder text only; the editor arrives in Phase 3).
8. Empty states and loading skeletons for every screen. Toasts for create/rename/delete with Undo (soft delete to Trash).
9. Message catalog: all UI strings through a tiny `t()` helper (en only) to keep the app localization-ready.
10. Playwright (or tauri-driver) smoke tests: app opens, create page, rename, nest, delete, restore, toggle theme.

COMMITS
- `feat(desktop): add app layout with resizable sidebar and top bar`
- `feat(desktop): add page tree with drag, reorder and trash`
- `feat(desktop): add tabs and navigation history`
- `feat(desktop): add command palette and shortcut registry`
- `feat(desktop): add settings and appearance preferences`
- `test(desktop): add smoke tests for shell flows`

ACCEPTANCE
- Looks and behaves like the calm Notion-style shell in light and dark; everything reachable by keyboard; undo works for delete; smoke tests pass; screenshots saved under docs/screenshots/phase-1/.
```

---

## Prompt 1.6 — The five spikes (de-risking)

Run each spike as its own branch and PR. **Spikes are throwaway code**; the deliverable is the written result.

Common template for every spike:

```text
SPIKE RULES
- Time-box: stop at the time limit and write up what you have.
- Code goes in spikes/<name>/ and is NOT shipped. 
- Write docs/spikes/<name>.md containing: question, method, environment (OS, versions), measurements (tables), screenshots, findings, risks, and a clear GO / NO-GO / GO-WITH-CHANGES decision with reasoning.
- Run on BOTH macOS and Windows if I have both; if only one, mark the other "untested" and list what I must test.
- Commit: `docs(spikes): add <name> spike results`. Push. Do not merge until I review the decision.
```

**Spike S1 — Canvas at scale** (branch `spike/canvas-5000`, time-box 1 day)

```text
Question: can we pan/zoom smoothly with 5,000 rich cards?
Method: generate 5,000 cards (title, 40–120 words of text, a citation chip, some with an image). Implement three approaches behind a flag: (a) xyflow with viewport culling, (b) custom transform viewport with DOM cards virtualized by a spatial index + canvas/WebGL connectors, (c) tldraw (check its production license terms and record them). Measure: frames per second during pan and zoom (use the Performance panel or a rAF counter), time to first render, memory, drag-one-card latency, with 500 / 2,000 / 5,000 cards.
Decision rule: GO if ≥ 55 fps at 5,000 cards on both OS webviews for at least one approach and cards remain editable.
```

**Spike S2 — PDF highlights on both webviews** (branch `spike/pdf-highlights`, 1–2 days)

```text
Question: can pdf.js inside Tauri on macOS and Windows render, select text, and anchor highlights reliably?
Method: render a 300-page PDF, a scanned PDF, and a PDF with rotated pages and columns. Implement highlight creation from text selection storing {page, normalized rects, text anchor (quote + prefix/suffix)}; reload and re-render; test re-anchoring when zoom changes and when the text layer is rebuilt. Measure open time, page render time, memory, and highlight accuracy on 50 sample selections (count mismatches).
Decision rule: GO if ≥ 98% correct anchors, open under 1 s for the 300-page file, no WebView-specific blockers.
```

**Spike S3 — Zotero import fidelity** (branch `spike/zotero-import`, 1–2 days)

```text
Question: can we import a real Zotero library without loss?
Method: I will provide a Zotero data directory (zotero.sqlite + storage/) of ≥ 1,000 items (ask me for the path; never copy it into the repo). Read it read-only (copy to a temp file first because Zotero locks it). Map item types, creators, fields, collections (nested), tags, notes, attachments (linked vs stored files), and PDF annotations/highlights. Import into our schema v1 in a scratch database. Produce a fidelity report: counts in vs out per category, unmapped fields, annotation conversion rate, time taken.
Decision rule: GO if ≥ 99% items, 100% collections/tags, ≥ 95% annotations import correctly and every loss is listed.
```

**Spike S4 — LaTeX compile offline** (branch `spike/tectonic`, 1 day)

```text
Question: can we compile a real thesis offline with an embedded engine?
Method: evaluate Tectonic embedded as a sidecar or library. Compile (a) a plain article, (b) a thesis template with biblatex or natbib + BibTeX, (c) one with TikZ/pgfplots. Record: first-run behavior without internet (does it need to download packages? can we bundle a package bundle?), compile time, binary size, license, Windows/macOS support, error message quality.
Decision rule: GO if (a) and (b) compile offline with a bundled package set under an acceptable size; list limits for (c).
```

**Spike S5 — Offline merge** (branch `spike/offline-merge`, 2 days)

```text
Question: does our sync model merge two offline devices correctly?
Method: build a headless test harness with two simulated clients, each with local SQLite + Yjs documents and a fake server (in-memory). Scenarios: both edit the same note offline; both edit the same reference field; one deletes a row the other edits; reorder children concurrently; duplicate create with same natural key; interrupted sync mid-transfer. Implement row-level last-writer-wins by hybrid logical clock and Yjs for text. Property-test convergence (all replicas equal after sync) over thousands of random op sequences.
Decision rule: GO if convergence holds in all randomized runs and each conflict outcome is deterministic and explainable (document the user-visible behavior for each scenario).
```

---

## Prompt 1.7 — CI builds and release skeleton

Branch: `phase-1/ci-builds`

```text
GOAL
Build installable desktop artifacts in CI for macOS and Windows and prepare (but not activate) signing.

STEPS
1. `.github/workflows/desktop-build.yml`: on push to main and manual dispatch; matrix macOS (universal or both arm64 and x64 — decide and justify) and Windows; install Rust and Node with caching; build the Tauri app; upload unsigned installers as workflow artifacts (retention 14 days).
2. `.github/workflows/release.yml`: on tag `v*`; same build; creates a draft GitHub Release with artifacts. Signing steps are present but guarded by `if: secrets.<NAME> != ''` so they skip cleanly until certificates exist. Document required secrets in docs/release-signing.md (Apple Developer ID certificate and notarization credentials; Windows code-signing certificate or cloud signing service; Tauri updater signing key). Do NOT create or commit any keys.
3. Tauri updater: add the plugin configuration but keep it disabled until Phase 5 provides the manifest endpoint.
4. Test: open a PR that triggers the build and download the artifacts; report sizes and whether the Windows installer launches.

COMMITS
- `ci: add desktop build matrix`
- `ci: add release workflow with optional signing`
- `docs: add release and signing runbook`

ACCEPTANCE
- Green builds for both OSes; artifacts downloadable; no secrets in repo.
```

---

## Prompt 1.8 — Wrap up Phase 1

Branch: `phase-1/wrap-up`

```text
TASKS
1. Collect the five spike decisions into docs/spikes/SUMMARY.md with GO / NO-GO and the resulting stack changes (for example "canvas approach: custom virtualized", "PDF: pdf.js confirmed", "Electron fallback needed: yes/no").
2. Update docs/02-tech-stack.md with any decisions that changed; add ADRs under docs/decisions/ for each.
3. Update docs/04-roadmap.md: Phase 1 complete with date; re-estimate Phases 2–5 based on what the spikes showed.
4. Update START-HERE.md status table and CHANGELOG.md (0.2.0).
5. After I merge: `git tag -a v0.2.0-foundation -m "Phase 1: foundation"`, push the tag, create the release.

COMMIT: `docs: summarize phase 1 spikes and update roadmap`

REPORT
Top three risks going into Phase 2 and the first prompt you recommend I run next.
```
