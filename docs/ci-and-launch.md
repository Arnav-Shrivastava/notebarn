# CI, local checks and launch

GitHub Actions minutes are limited on a private repository, and they are not all equal: a Windows run counts twice and a macOS run ten times. In November 2026 one push to `main` cost about 120 billed minutes, most of it the macOS desktop build. So the slow checks run on your machine, and CI is kept light until launch.

## Day to day

| Where | What runs | Time |
|---|---|---|
| Commit (husky) | Biome on staged files, commit message format | seconds |
| Push (husky) | `pnpm check` and the core unit tests | about 30 s |
| Pull request and push to `main` (CI) | formatting, lint, typecheck, core unit tests, Rust fmt and clippy | about 6 billed minutes (measured: 38 s frontend, 4 min 30 s Rust) |
| Before you merge | `pnpm verify` | several minutes (the browser tests alone take about 6) |

CI skips changes that only touch `docs/`, `prompts/` or Markdown files.

`pnpm verify` is the full gate: everything in `pnpm check`, the core unit tests, `cargo test` and the whole Playwright suite. Run it before merging anything that changes behaviour, and paste the result in the pull request. Do not bypass the hooks (`--no-verify`).

## What CI no longer does by itself

These run only when started by hand (GitHub, Actions, **CI**, Run workflow):

- the Playwright browser tests
- `cargo test`
- the Rust tests on Windows

One check runs on its own, but only for the pull requests that need it: **AI evaluation** (`.github/workflows/ai-eval.yml`) runs the mock evaluation when a pull request changes `src/ai/prompts/`, `src/ai/models.rs`, `apps/api/src/ai/prices.ts` or the evaluation itself. It needs no key and spends nothing. There is no real-model job and no API key among the repository's secrets (decision F-25): a real-model run is done on your computer, see `docs/ai-evals.md`.

**Desktop Build** (Windows and macOS installers) is also manual and no longer runs on pushes to `main`. Tagged releases are still built by **Release**.

Nothing now catches a macOS-only or Windows-only break until you run these, so the launch checklist below is not optional.

## When Actions minutes run out

In November 2026 the account used all its Actions minutes; they reset on 11 December. While the limit is hit, GitHub refuses to start jobs ("The job was not started because recent account payments have failed or your spending limit needs to be increased"). Nothing runs and nothing is billed. The red mark is the billing limit, not a problem in the code. Development carries on with your laptop as CI:

1. Work on a branch. The push hook runs `pnpm check` and the core unit tests.
2. Before merging anything that changes behaviour, run `pnpm verify`. Run the browser tests with one worker (`pnpm --filter desktop exec playwright test --workers=1`): `pnpm verify` starts 8, which starve the dev server and time out (12 of 164 passed at the Phase 3 wrap-up; one worker passes 164 of 164 in about 5 minutes).
3. Discard files the run regenerates before committing: `git checkout -- packages/core/src/generated/types.ts docs/screenshots`.
4. Open the pull request and say in its description what you ran locally and that CI could not start. If GitHub blocks the merge, check Settings, Branches: turn off "require status checks" on `main` until the minutes return.
5. Before a pull request that changes dependencies, run `pnpm install --frozen-lockfile` locally. It is the one clean-machine check CI does that the hook does not.

Do not push a version tag or start any workflow by hand while the limit is hit. Tags start the Release workflow, whose macOS build costs ten times its run time. A macOS build cannot be made on a Windows laptop; use a Mac or wait for the minutes.

When the minutes return:

1. Start **CI** by hand on `main` (Actions, CI, Run workflow) to catch anything the laptop missed, including the Windows Rust tests on a clean machine.
2. Bump the app version in `tauri.conf.json`, `Cargo.toml` and both `package.json` files before tagging. It was still 0.1.0 at the Phase 3 release, so the installers were named `Notebarn_0.1.0_...`.
3. Tag (`docs/releasing.md`). If Release reports "job was not started" again, the minutes ran out: release by hand with `tools/release.mjs`, which needs no Actions minutes (`docs/releasing.md`, "Without GitHub Actions").

## Launch checklist

Do all of this before tagging a release, and put CI back as in the last section.

1. `pnpm verify` is green on the release branch.
2. Start **CI** by hand on the release branch: browser tests, `cargo test`, and the Windows Rust tests must pass.
3. Start **Desktop Build** by hand: both the Windows and the macOS installer must build. Install each and check it opens a library.
4. Run the exit-check procedure for the phase (`tools/phaseN-exit-check.md`).
5. Tag, then confirm the **Release** run publishes the installers.

## Putting full CI back for launch

In `.github/workflows/`:

1. `ci.yml`: remove `if: github.event_name == 'workflow_dispatch'` from the Playwright and Cargo test steps, and change the `rust-windows` condition to `github.event_name == 'push' && github.ref == 'refs/heads/main'`.
2. `desktop-build.yml`: add `push` on `main` (and the path filter) next to `workflow_dispatch`.
3. Turn on branch protection for `main` and require the CI checks (see `docs/05-git-workflow.md`).

To limit cost then, keep the docs-only path filter. Dependabot version updates are switched off (`open-pull-requests-limit: 0` in `.github/dependabot.yml`, November 2026) because CI cannot validate their pull requests and major bumps break the build; security updates are a repository setting and stay on. At launch, do one deliberate update pass: run `pnpm update` and `cargo update` on a branch, then `pnpm verify` and a manual full CI run, and review major version bumps one at a time (Tailwind 3 to 4 needs its own migration).
