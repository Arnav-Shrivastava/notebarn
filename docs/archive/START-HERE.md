# Notebarn Build Pack — Start Here

> **Archived 2026-12-11.** This is the original build plan, kept as a record. To build or contribute, start with the README and `CONTRIBUTING.md` at the root of the repository.

> **Since 2026-12-09 (`docs/adr/0010-open-source.md`):** Notebarn is open source and nothing is paid. The plan for everything that is left is `prompts/commands/open-source-track-commands.md` (stages O0 to O9), tracked in `docs/open-source-tracker.md`. Where this file says otherwise, that wins.

This pack is everything you (and your coding agent in Google Antigravity) need to build Notebarn in phases, starting with the landing page. Every prompt ends with Git commits and a push, so your GitHub history is your progress log.

## What is in the pack

| File | Purpose |
|---|---|
| `AGENTS.md` | Project rules. Copy to the repo root. Antigravity reads it automatically in recent versions. |
| `.agents/workflows/ship.md` | A saved "commit and push" workflow. If your Antigravity version uses `.agent/` (singular), rename the folder. |
| `docs/01-product-context.md` | What Notebarn is, who it's for, scope, principles. |
| `docs/02-tech-stack.md` | Every technology choice, why, and the architecture. |
| `docs/03-design-system.md` | Notion-style look and feel: tokens, components, motion. |
| `docs/04-roadmap.md` | Phases 0–9 with deliverables, exit criteria, risks, rough durations, the founder-side tracks and the "Not planned" list. |
| `docs/archive/pricing-hosted-ai.md` | Archived. The old paid-AI plan and cost model; not used, because nothing is paid. |
| `docs/decisions/`, `docs/adr/` | Architecture decision records. ADR 0009 (no online sync) stands; `docs/adr/0010-open-source.md` (open source, nothing is paid) supersedes `docs/decisions/0010-free-offline-app-ai-only-paid.md`. |
| `docs/05-git-workflow.md` | Branches, Conventional Commits, tags, what the agent may and may not do. |
| `prompts/00-phase-0-landing.md` | Repo bootstrap + landing page prompts (start here). |
| `prompts/01-phase-1-foundation.md` | Monorepo, desktop shell, design system, SQLite core, de-risking spikes. |
| `prompts/02-phase-2-library-reader.md` | Library, import, PDF reader, search, browser connector. |
| `prompts/03-phase-3-editor-databases.md` | Block editor, backlinks, Notion-style databases and views. |
| `prompts/04-phases-4-to-10.md` | Phase 4 (canvas) is still valid. **Superseded from Phase 5 onward** by `prompts/07-phases-5-to-9-outline.md` and then by the open-source track (no sync, no teams, nothing paid). |
| `prompts/07-phases-5-to-9-outline.md` | Superseded outline for Phases 5–9 (banner at its top). Kept as a record. |
| `prompts/commands/open-source-track-commands.md` | The current plan: stages O0 to O9 to a public, open-source v1.0.0. |
| `prompts/commands/README.md` | The command files to paste, in order, for each phase (starts with the scope update). |

## How to start (15 minutes)

1. Create an **empty private GitHub repository** named `notebarn` (no README, no .gitignore, no license).
2. On your computer, create a folder `notebarn` and copy the **contents of this pack** into it (so `AGENTS.md`, `docs/`, `prompts/`, `.agents/` sit at the root). Keep `START-HERE.md` too, or delete it after.
3. Install: Git, Node.js (current LTS), pnpm. Later phases also need Rust (via rustup). Optional but helpful: GitHub CLI (`gh auth login`).
4. Open the folder in Antigravity. Use Planning mode for multi-file prompts. Use your strongest available model for big prompts and a faster one for small edits.
5. Open `prompts/00-phase-0-landing.md`. Replace the placeholders in Prompt 0.1 (`GITHUB_REPO_URL`, `GIT_NAME`, `GIT_EMAIL`) and paste it into the agent.
6. Work through the prompts **in order**. After each one, review the diff and the running result before moving on.

## Rules of engagement

- **One prompt at a time.** Do not paste several prompts together.
- **Review before you merge.** The agent pushes a branch; you merge. Early on, read every diff.
- **Never paste secrets into a prompt.** API keys go in `.dev.vars` / `.env` files that Git ignores.
- **Prompts for later phases are expected to be regenerated.** Phases 5–9 depend on the real codebase that exists by then. Use the reconcile command for the phase in `prompts/commands/`; it compares `prompts/07-phases-5-to-9-outline.md` with the repo and writes the detailed prompts before anything is built.
- **If a prompt fails acceptance criteria, fix it in the same branch** before opening a PR. Don't stack broken work.

## After each prompt: 60-second review

1. `git status` is clean and the commits read well (`git log --oneline`).
2. The app/page runs. Lint and tests pass.
3. Nothing in the diff you don't recognize: new dependencies, network calls, analytics, telemetry.
4. Update the status table in `docs/04-roadmap.md` if a phase item is complete.

## Phase status

| Phase | Name | Status |
|---|---|---|
| 0 | Repo + landing page | Complete (`v0.1.0-landing`) |
| 1 | Foundation | Complete (`v0.2.0-foundation`, 2026-11-14) |
| 2 | Library + reader | Complete (`v0.3.0-library`, 2026-11-16) |
| 3 | Editor + databases | Complete with deferrals (2026-11-20): 93 of 107 tracker items verified, 14 deferred with owners. **Gate not evaluated** (0 of 15 interviews). `v0.4.0-editor` is tagged after merge. See `docs/phase-3-retro.md` |
| 4 | Canvas | Complete with deferrals (2026-11-22): 123 of 138 tracker rows verified, the rest open with owners. **Not verified:** macOS (so 60 fps at 5,000 cards is Windows-only), the one-action highlight drag in the desktop app, saving exports in the real app. `v0.5.0-canvas` is tagged after merge. See `docs/phase-4-retro.md` |
| 5 | Accounts and the hosted service | **Descoped 2026-12-09, removed in O1: nothing is paid and Notebarn runs no server for the app.** It was complete with deferrals on 2026-11-30. The code is recoverable from the tag `archive/hosted-api`. See `docs/archive/phase-5-retro.md` |
| 6 | AI | **Own-key AI stays; the hosted parts were removed in O1.** Complete with deferrals (2026-12-03): 139 of 152 tracker rows verified, 13 open or not started, each with an owner. AI uses the person's own OpenAI key only. Windows only: **not verified** on macOS. Open: the founder's own groundedness verdicts, the real cost of writing, study and a full find-and-collect run, the 1,000-PDF run, an own-key capture on the final build; **not done:** the exit-check document. Versions are 0.7.0; audits run (0 Rust vulnerabilities; the critical and high npm findings, both in development tools, are fixed). `v0.7.0-ai` is tagged after merge. See `docs/phase-6-retro.md` |
| 7 | Integrity + discovery | Stages A and B merged; the rest is O2 (`v0.8.0-integrity`). Passage-support check and systematic review are Descoped |
| 8 | Writing + citations | "Phase 8 lite" (O3, `v0.9.0-writing`): citations, manuscript mode, DOCX, PDF and Markdown, reference-list checker. LaTeX, Git sync and the add-ins are Descoped |
| 9 | Launch | Stages O4 to O9 (`v1.0.0`): security, quality, open-source readiness, release engineering, privacy page, release-candidate soak, then public |

Not planned: online sync, cloud storage, teams, real-time collaboration, publish to web, public API or MCP server, SSO, encrypted workspaces, and anything paid. See `docs/adr/0010-open-source.md`.
