# 05 — Git and GitHub Workflow

> Contributors start with [CONTRIBUTING.md](../CONTRIBUTING.md). This page describes the founder's own workflow with coding agents.

Goal: your GitHub history is a readable log of the product being built, safe to roll back, and impossible for an agent to damage.

## Setup (once)

1. Create an empty **private** repository `notebarn` on GitHub (no README, license, or .gitignore).
2. Authenticate on your machine with either:
   - GitHub CLI: `gh auth login` (choose HTTPS or SSH), or
   - an SSH key added to your GitHub account.
   Never paste tokens into prompts or files.
3. In the repo settings, enable: branch protection on `main` (require pull request, require status checks once CI exists, block force pushes), and "Automatically delete head branches" after merge.

## Branches

| Branch | Purpose |
|---|---|
| `main` | Always working. Only changed by merged pull requests (after Phase 0.1). |
| `phase-N/<topic>` | One branch per prompt or small group of prompts. Example: `phase-0/landing-hero`, `phase-1/tauri-shell`. |
| `fix/<topic>` | Bug fixes. |
| `spike/<topic>` | Throwaway experiments; results go to `docs/spikes/`. May never merge. |

The agent creates and pushes branches. **You review and merge.** Squash merge for tidy history, or merge commit if you want every commit preserved (recommended during the first phases so you can read the agent's steps).

## Commits (Conventional Commits)

Format: `type(scope): short summary` — imperative, lower case, no period, under 72 characters. Add a body when the *why* isn't obvious.

Types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`.

Scopes: `landing`, `desktop`, `core` (Rust), `ui`, `editor`, `db`, `reader`, `library`, `canvas`, `sync`, `ai`, `ext`, `addin`, `docs`, `ci`, `deps`.

Examples:

```
feat(landing): add hero section with product mock
fix(reader): anchor highlights correctly on rotated pages
chore(deps): add tiptap packages for editor
docs(roadmap): mark phase 1 spikes complete
```

Rules for the agent:

- One logical change per commit. Don't mix refactors with features.
- Commit often (at least at the end of each prompt step). Never leave a prompt's work uncommitted.
- Breaking changes: add `!` after the scope and a `BREAKING CHANGE:` footer.
- No commit may contain secrets, `.env`, `.dev.vars`, private keys, certificates, or user data. If one is committed by mistake, **stop, tell the founder, and rotate the secret**; do not try to hide it.

## What the agent must never do

- Force-push, rewrite history, `git reset --hard` on shared work, or delete remote branches it didn't create.
- Merge into `main` unless the prompt explicitly says to.
- Disable hooks (`--no-verify`) or CI checks to get a commit through.
- Commit large binaries (over 5 MB) without asking. Use Git LFS or release assets for installers and sample PDFs.
- Change global git configuration.

## Standard flow for each prompt

```bash
git switch main && git pull --ff-only
git switch -c phase-N/<topic>
# ... work; commit in small steps ...
git push -u origin phase-N/<topic>
gh pr create --fill   # if gh is installed; otherwise open the compare URL GitHub prints
```

Then you review the PR, run the app, merge, and delete the branch.

## Pull request template

Save as `.github/pull_request_template.md`:

```markdown
## What changed
<!-- 2–4 bullets -->

## Why
<!-- link to the roadmap item or prompt -->

## How I verified
- [ ] Ran the app/page and checked the acceptance criteria
- [ ] Lint, typecheck, tests pass
- [ ] Checked light and dark mode (UI changes)
- [ ] Checked keyboard navigation (UI changes)
- [ ] No secrets, no new trackers, no new third-party requests

## New dependencies
<!-- name, license, why; or "none" -->

## Screenshots / recordings
```

## Tags and releases

- Tag at the end of each phase: `v0.1.0-landing`, `v0.2.0-foundation`, … `v1.0.0` (see `docs/04-roadmap.md`).
- Annotated tags: `git tag -a v0.1.0-landing -m "Phase 0: landing page live"` then `git push origin v0.1.0-landing`.
- Create a GitHub Release per tag with a short changelog (`gh release create <tag> --notes "..."`).
- Installers go on GitHub Releases (or R2), never in the repo.

## Hooks and CI (added in Phase 1)

- `husky` + `commitlint` enforce commit message format.
- `lint-staged` runs formatters and linters on staged files.
- A push runs `pnpm check` and the core unit tests (husky `pre-push`). GitHub Actions runs formatting, lint, typecheck, core unit tests and Rust fmt and clippy on every PR and push to `main`. The slow checks (browser tests, Rust tests, Windows, the Tauri build matrix) are started by hand and run locally with `pnpm verify`, to save Actions minutes until launch. This was the founder's decision on 2026-11-20; see `docs/ci-and-launch.md` for the launch checklist and how to put full CI back.
- Dependabot or Renovate opens dependency PRs weekly; review each for license and maintenance.

## Recovering from mistakes

| Situation | What to do |
|---|---|
| Bad commit on a branch | `git revert <sha>` (don't rewrite pushed history) |
| Whole PR was wrong | Close it, delete the branch, start again from `main` |
| Merged something broken | `git revert -m 1 <merge-sha>` on a new branch, open a PR |
| Secret leaked | Rotate the secret immediately; then clean history with the founder's explicit approval |
| Lost local work | `git reflog` shows recent states |

## .gitignore essentials

`node_modules/`, `dist/`, `.turbo/`, `coverage/`, `target/` (Rust), `src-tauri/target/`, `.dev.vars`, `.env`, `.env.*` (except `.env.example`), `.DS_Store`, `Thumbs.db`, `*.log`, IDE folders other than shared settings, local databases (`*.sqlite`, `*.db`) and test PDFs larger than a few MB.
