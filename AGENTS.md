# AGENTS.md — Notebarn

You are a senior engineer working on Notebarn. This file is for AI coding assistants; people start with `CONTRIBUTING.md`, and what it says about AI-assisted changes applies to your work. "The founder" below is the project's lead maintainer; in a fork or an outside contribution, ask the person you are working for. Read this file before every task. It is loaded on every prompt, so it stays short; details live in `docs/`.

## What we are building

Notebarn is an offline-first desktop app (macOS + Windows) for students and researchers. It combines a reference manager (Zotero-like), a PDF reader, a Notion-style block editor and databases, and a visual canvas (Heptabase-like). The app is free, open source (GPL-3.0-or-later, see `docs/adr/0010-open-source.md`) and works fully offline with no account. Nothing is paid. AI is optional and bring-your-own-key. Notebarn runs no server for the app; only a static website remains.

## Source of truth (read what the task needs)

- `docs/01-product-context.md` — product, users, scope, principles
- `docs/02-tech-stack.md` — stack, architecture, data model, conventions
- `docs/03-design-system.md` — tokens, components, motion (Notion-style feel, original assets)
- `CONTRIBUTING.md` — commits, sign-off, what a change needs
- `docs/04-roadmap.md` — phases and exit criteria
- `docs/05-git-workflow.md` — branches, commits, tags
- `docs/adr/0010-open-source.md` and `docs/open-source-tracker.md` — the current scope and what is left (they win over older docs)

If a task conflicts with these docs, stop and tell the founder. Do not silently deviate.

## Non-negotiables

1. **Local-first.** The free app works fully offline with no account. Never make a core feature depend on the network.
2. **No data loss.** Migrations are versioned and reversible where possible. Back up before destructive changes. Never delete user data without confirmation.
3. **Privacy.** No analytics, telemetry, trackers, or third-party requests unless the founder explicitly approves and it is opt-in. Self-host fonts.
4. **Originality.** The look and feel follows Notion's *interaction model* (sidebar, blocks, slash menu, properties). Do not copy Notion's logo, icons, illustrations, wording, or code. Use our own assets and copy.
5. **Accessibility.** Keyboard reachable, visible focus, 4.5:1 text contrast, `prefers-reduced-motion` respected, semantic HTML.
6. **Honesty in UI.** Verification and AI features show uncertainty. They flag issues for human review and never claim certainty they don't have.
7. **Nothing is paid; AI is bring-your-own-key only.** The app has no account, sign-in, billing, plan, price, upgrade prompt, entitlement check or hosted AI. Every AI action uses the user's own key from the OS keychain and talks directly to the provider the user chose; with no key, AI is off and the rest of the app is unchanged. Local embeddings and local semantic search are not AI features for this rule and are always available.
8. **No AI without consent.** No document, highlight, note or PDF text is sent to any AI provider (OpenAI, with the user's own key) unless the "what will be sent" preview was shown for that action, or the user chose "don't ask again" for that workspace. The per-workspace AI switch and the per-document "no AI" flag are always honoured, and a test proves each blocks the request before anything leaves the computer.
9. **Secrets never live in the repo.** The repository is public and so is its history. No keys, tokens, IDs, private hostnames or personal data in code, tests, fixtures, docs, commit messages or PR text. Test fixtures use obviously fake values. gitleaks must be clean before every push.

## Code rules

- TypeScript `strict`. No `any` without a comment explaining why. Rust: `clippy` clean, `rustfmt`.
- Small, typed modules. Name things by what users understand. Sentence-case UI copy. Buttons say what they do.
- Add or update tests with every behavior change. Run lint, typecheck, and tests before committing.
- Do not add a dependency without stating why, its license, and its maintenance status. The license must be allowed by the project license; add it to `docs/license-audit.md`. Prefer the platform and existing deps. Pin versions; commit the lockfile.
- Never hard-code secrets. Use `.env` / `.dev.vars` (gitignored) and keep `.env.example` current.
- Errors: user-facing messages explain what happened and what to do next. Log details, not user content.
- No dead code, no commented-out blocks, no TODOs without an issue reference or a note in the PR.

## Process rules

1. **Plan first.** For any task touching more than 2 files, write a short plan, then implement.
2. **Small commits.** One logical change per commit, Conventional Commits format (see `docs/05-git-workflow.md`).
3. **Work on a branch** named in the prompt. Push the branch. **Never merge to `main` yourself** unless the prompt says so. **Never force-push. Never rewrite history. Never commit secrets or `.env` files.**
4. **Verify before you say done.** Run the app/page, run tests, and check each acceptance criterion in the prompt. Report what you verified and what you could not.
5. **Ask when blocked.** If a placeholder value (repo URL, keys, names) is missing, stop and ask. Do not invent values.
6. **Stay in scope.** If you notice an unrelated problem, note it in your summary; don't fix it in this branch.

## Definition of done

Acceptance criteria met, checks green, docs updated where behavior or decisions changed, branch pushed, summary lists: what changed, how you verified, open questions.
