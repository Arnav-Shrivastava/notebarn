# Public export review

What was checked before the code was treated as public, and what was decided for each thing that is not code. Written for stage O8b on 2026-12-12 (Windows 11, Claude Code session).

## How the public repository was made

The public repository was made in stage O8, before this review: one commit from the `main` tree (`tools/export-public.mjs`) with a GitHub noreply author, then three documentation commits and one merged pull request. It has **no tags and no other branches**, and nobody has forked it or starred it. The earlier private repository was renamed and stays private as the archive. Its history is not rewritten and is never published.

Two facts follow from that, and the review does not hide them:

- The repository has been public since it was created, so its four commits have been readable since then. This review checks that nothing in them should not be. It cannot un-publish them.
- It has four commits, not one. A single-commit history would need a force-push or a new repository. The project rules forbid rewriting published history, and the content of every commit was scanned (below), so the history is kept as it is.

## Scans

| Scan | Scope | Result |
|---|---|---|
| gitleaks 8.30.1 (`.gitleaks.toml`) | All commits reachable from `main` of the public repository | No leaks |
| gitleaks 8.30.1 | The working tree of this branch | No leaks |
| trufflehog 3.100.1 (`--no-verification`) | A bare clone of the public repository: 2,552 chunks, 21 MB | 0 verified, 0 unverified |
| `pnpm check:public` | 1,834 tracked files | No home folder, personal mail address, private host name or hosting account name |
| `pnpm check:addresses` | Every tracked file | Added by this stage; passes (see [the tracker](open-source-tracker.md), O8b) |
| Authors and committers | The 4 public commits | Every one uses a GitHub noreply address (the merge commit is committed by GitHub) |

trufflehog does not check whether a candidate secret is live, so it was run unverified on purpose: nothing was sent to a provider. Nothing was found to send.

## Decisions

"Keep" means it stays in the public repository as it is, "Rewrite" means it was changed in this stage, "Remove" means it was taken out of the tree (it stays in the private archive).

| What | Contains | Decision | Reason |
|---|---|---|---|
| `docs/secret-scan-report.md` | The result of the 2026-12-09 history scan, and in its full form the founder's rotation checklist, the kinds of personal and infrastructure data the old history held, and which local files existed | **Rewrite** | The public copy keeps the method, the verdict and the scanner findings. The three sections that listed what existed and where (targeted searches, rotation checklist, recommendation) are left to the private archive's copy, which the tracker row O9-GO-01 points to. |
| Pull request numbers and commit hashes of the earlier private repository, written as its name plus a number or a hash, in 24 documents (phase audits, retros, trackers, ADRs, a prompt) | Pull request numbers and commit hashes that cannot be opened from this repository | **Rewrite** | Removed or reworded so no sentence loses its meaning ("fixed afterwards", "the Stage C pull request"). `pnpm check:addresses` fails if one comes back. |
| The name of the private repository | Named in three documents | **Rewrite** | Reworded to "the earlier private repository". The check bans the name. |
| `prompts/` (the phase prompts and the stage command files) | How the project was planned and built with an AI assistant; decisions; instructions to the assistant | **Keep** | They are the record behind the trackers and `AGENTS.md`, and contributors who use an assistant benefit from them. They hold no secret, personal address or private host name (all scans clean). The working copy of `prompts/commands/open-source-track-commands.md` on the maintainer's machine is newer than the committed one and is not part of this change. |
| `docs/archive/` | Documents of the removed hosted service (billing, accounts, operations, pricing), each with a banner | **Keep** | A record of what was removed and why (ADR 0010). It uses made-up example hostnames and no identifiers. |
| `docs/infra-teardown.md`, `docs/removal-inventory.md` | The order in which the old hosted service was shut down, and what was deleted | **Keep** | No identifiers; the same list shows a successor that nothing paid is left running. |
| `docs/phase-*-audit.md`, `-retro.md`, `-tracker.md`, `docs/decisions/` | Earlier plans and evidence | **Keep** (references rewritten) | The decisions and numbers are the history of the project. |
| `docs/user-tests/phase3.md` | A user-test template | **Keep** | Holds no participant data (checked by search). |
| `@Arnav-Shrivastava` in `CODEOWNERS` and `GOVERNANCE.md` | The maintainer's public GitHub login | **Keep** | It is the owner of the repository, public by design. A successor changes it (see `docs/handoff.md`). |
| `hello@`, `security@` and `unpaywall@` at `notebarn.in` | Public contact addresses | **Keep** | They are meant to be public. They forward through Cloudflare Email Routing (inbound only), so no personal inbox is exposed. |
| Names under `notebarn.in` other than `www`, and `*.workers.dev`, `*.pages.dev`, `*.r2.dev`, `*.cloudflareaccess.com` | None found | n/a | `pnpm check:public` fails if one appears. `your-project.pages.dev` is a placeholder in `docs/deploy-landing.md`. |
| Cloudflare, Razorpay and OpenAI identifiers; 32-character hexadecimal strings | None found (the only matches are paper addresses in test fixtures) | n/a | gitleaks and trufflehog agree. |
| Untracked local files (`.env*`, database exports, key files) | Not in the repository; only `.env.example` is tracked | n/a | Checked with `git ls-files`. `.gitignore` covers them. |
| The update public key in `tauri.conf.json` | A public key | **Rewrite** | Replaced by a freshly generated one (requirement 4); nothing was ever released with the old one. |

## What this review cannot show

- Whether anyone read the repository between its creation and now. There are no forks or stars, but GitHub does not tell us who cloned it.
- That nothing is hidden in a binary the scanners do not read (the PDF test files, the screenshots and the model files). The PDF fixtures and sample files were checked for personal names in stage O6 (see the secret scan report).
