# Secret scan report

Written 2026-12-09 for stage O0 (`docs/adr/0010-open-source.md`). Goal: find out whether the repository's history is safe to make public. **No secret value appears in this report.** Where a scanner hit had to be identified, only its first 4 characters are shown, with the file and commit. This report is about the private repository's history, which is not published; commits and pull requests it names cannot be opened from the public one. Emails are shown with only their first character.

## Verdict

- **No real secret was found anywhere in the history.** Both scanners, a set of 30 pattern searches written for this project, the 113 pull request texts and all commit messages found no live credential. Every scanner hit is a false positive (test keys, test-signed fixtures, citation keys, commit hashes).
- **The old history held non-secret personal and infrastructure data.** The details are in the private archive's copy. None of it is a credential, and none of it is in the files of this repository.
- **Decision (2026-12-09): the founder chose a fresh repository** (see `docs/adr/0010-open-source.md`, Decision 8). The rotation checklist is kept in the private archive and is still open (tracker row O9-GO-01).

## What was scanned

| Source | Coverage | Tool |
|---|---|---|
| Git history, every ref | 730 commits reachable from all 38 branches on GitHub, the 8 tags (6 annotated release tags, `archive/phase-5-stage-c` and `backup/before-reset`), and the head of archive pull request 15 (a closed Dependabot branch that was not in any local ref). Includes `backup/before-reset` and the tag `archive/phase-5-stage-c`. (The prompt calls it `phase-5/stage-c`; that branch was deleted on 2026-11-23 and exists only as this tag) | `gitleaks 8.30.1` (`git . --log-opts="--all" --redact`): 611 commits with a diff, about 20 MB. `trufflehog 3.100.1` (`git file://.`): 10,171 chunks, about 20 MB |
| Pull request refs | All 113 `refs/pull/*/head` commits were checked against the local objects. 112 were already in a scanned ref; the one missing was fetched and scanned | `git ls-remote` |
| Pull request text | Titles, bodies, comments and review text of all 113 pull requests (GitHub makes these public with the repository) | gitleaks and trufflehog on the exported text: 0 findings |
| Commit messages | All 730 commit messages and author lines | gitleaks: 6 hits, trufflehog: 15 hits, all false positives (below) |
| Working tree | `HEAD` of this branch, exported with `git archive` | gitleaks: 16 hits (the same false positives as the history); trufflehog: 0 |
| Pattern searches | Every added line of the whole history (`git log --all -p`, 177 distinct matches before triage) for 21 patterns: OpenAI, Razorpay, Cloudflare, Better Auth, Google OAuth, AWS, GitHub and Slack credentials, private key blocks, JWTs, D1 and account IDs, emails, Cloudflare Access, `workers.dev`, `r2.dev` and `pages.dev` hosts, `notebarn.in` hostnames, private IP addresses, and home-directory paths; plus 9 more for Indian business identifiers (GSTIN, PAN, phone numbers, UPI), Google OAuth client IDs, Sentry DSNs and 32-character hexadecimal IDs, with no real matches | Python script over `git log -p` (kept out of the repository) |
| Paths | Every file name ever committed, searched for `wrangler`, `.dev.vars`, `.env`, `accounts.json`, `sync-load`, key and certificate extensions, SQL and database dumps | `git log --all --name-only` |

**Limits.** `trufflehog` ran with `--no-verification`, so no candidate secret was sent to any provider to test it; there were no candidates to test anyway. `gitleaks` skips merge commits (115 of them have no diff of their own, their content is in the other commits). Binary files (PDF fixtures, the `pdf.worker` bundle, the embedding model is not committed) were scanned as text only. GitHub Actions logs, issues and wikis were not scanned: Actions never ran (billing blocked), there are no issues, and the wiki is not used.

## Stage O6 re-run (2026-12-11)

Windows 11, Claude Code session. `gitleaks 8.30.1` and `trufflehog 3.100.1` (`--no-verification`).

| What | gitleaks | trufflehog |
|---|---|---|
| History, every ref (698 commits with a diff) | 5, all false positives: a made-up key in `secrets.rs` tests, two made-up plan ids and a test-signed token fixture in the removed hosted API, and a sample citation key | 1, false positive: a made-up `user:…@example.com` address that a test expects to be refused |
| The files of this branch | 0 | 0 |

The false positives that are still in the tree are allowed by value in `.gitleaks.toml`, or marked on their line, so any other value in the same file is still reported.

**Founder's decision applied:** a fresh history in a new repository, keeping this one private as the archive ([ADR 0010](adr/0010-open-source.md), decision 8). `tools/export-public.mjs` makes the one-commit repository and scans it; [maintainers.md](maintainers.md) has the steps. This repository's history was not rewritten. Nothing found needs rotating; the rotation checklist below is still the founder's, for the services that were shut down.

**Found by this stage, and missed in December's first pass:** the Zotero import spike held real titles from the founder's own library (in its result file, its demo screen and two screenshots), and the sample PDF files, which ship inside the app, named the founder as an author. Both are removed or replaced with made-up text. They remain in the private history, which is one more reason not to publish it.

`pnpm check:public` now fails on a home folder, a personal mail address or a private host name in any tracked file.

## Scanner findings

### gitleaks (16, all `generic-api-key`, all false positives)

| # | File | Commit | Type | First 4 | Verdict |
|---|---|---|---|---|---|
| 1 | `apps/desktop/src-tauri/tests/ai_eval.rs` | an earlier commit (2026-12-03) | fake OpenAI key in a test | `sk-t` | **False positive.** Placeholder `sk-test-…` string passed to a mocked keychain |
| 2 | `apps/desktop/e2e/ai-collect.spec.ts` | an earlier commit | fake OpenAI key constant | `sk-t` | False positive (same placeholder) |
| 3 | `apps/desktop/e2e/study-ai.spec.ts` | an earlier commit | same | `sk-t` | False positive |
| 4 | `apps/desktop/e2e/ai-writing.spec.ts` | an earlier commit | same | `sk-t` | False positive |
| 5 | `apps/desktop/e2e/ai-matrix.spec.ts` | an earlier commit | same | `sk-t` | False positive |
| 6 | `apps/desktop/e2e/ai-reading.spec.ts` | an earlier commit | same | `sk-t` | False positive |
| 7 | `apps/desktop/e2e/ai-chat.spec.ts` | an earlier commit | same | `sk-t` | False positive |
| 8 | `apps/desktop/e2e/ai-meter.spec.ts` | an earlier commit | same | `sk-t` | False positive |
| 9 | `apps/desktop/e2e/ai-settings.spec.ts` | an earlier commit | same | `sk-t` | False positive |
| 10 | `packages/core/src/api/fixtures/entitlement-token-cases.json` | an earlier commit | signed token fixture | `eyJ2` | **False positive.** Signed with a test key derived from a public phrase (`tools/make-token-fixtures.mjs` says so); the desktop trusts that key only in debug and test builds, and the Worker never holds it. It signs nothing real |
| 11 | `apps/api/test/workers/billing-lifecycle.test.ts` | an earlier commit | test plan id | `plan` | False positive (`plan_AiKeyMonth01`, a made-up identifier) |
| 12 | `apps/api/test/workers/billing-webhook.test.ts` | an earlier commit | test plan id | `plan` | False positive |
| 13 | `apps/desktop/e2e/research.spec.ts` | `31526747` | citation key | `fowl` | False positive (a BibTeX-style key such as an author-year label) |
| 14 | `apps/desktop/src-tauri/src/citation_key.rs` | an earlier commit | citation key | `fowl` | False positive |
| 15 | `apps/desktop/src/lib/ipc.ts` | an earlier commit | citation key | `fowl` | False positive |
| 16 | `spikes/zotero-import/src/App.tsx` | an earlier commit | citation key | `fowl` | False positive |

The same 16 appear in the working tree. Stage O4 and O6 require "gitleaks clean on the working tree"; that needs a `.gitleaks.toml` allowlist (or `gitleaks:allow` comments) for these paths. It is not added here because this step changes no code or config. **Added in stage O4 (2026-12-10):** `.gitleaks.toml` allows the made-up test keys and sample citation keys by their exact values, and skips build output. 12 of the 16 were still in the tree; the other 4 left with the removed code.

### trufflehog (0 on history and working tree)

No results, verified or unverified, on the history, the working tree or the pull request text. On the exported commit messages it reported 15 `CloudflareApiToken` and `CloudflareGlobalApiKey` candidates (first 4 characters `0c9b`, `7283`, `61c9`): all are 40-character **commit hashes** on the `=== <hash>` lines of the export, next to the word "cloudflare" in a commit subject. False positives. gitleaks' 6 hits on the commit messages are English phrases ("Access team domain", "token yet", "secrets are set"). False positives.

## Targeted searches, rotation checklist and recommendation

These three sections were written for the founder and are kept only in the private archive's copy of this file. They listed which kinds of non-secret personal and infrastructure data the old history held, which local files and accounts belonged to the hosted service, and the order in which to retire them. They are left out here on purpose: a public list of what once existed, and where, helps nobody who contributes and tells an attacker where to look.

What this public copy keeps is the result: **no real secret was found**, every scanner hit is a false positive, and the decision that followed (a fresh history, [ADR 0010](adr/0010-open-source.md) decision 8). The checklist itself is tracked as row O9-GO-01 in [the tracker](open-source-tracker.md).

## Public repository check (stage O8b, 2026-12-12)

Windows 11, Claude Code session. gitleaks 8.30.1 and trufflehog 3.100.1 (`--no-verification`) on a bare clone of the public repository's `main` (4 commits) and gitleaks on the working tree. gitleaks found no leaks in the history or the tree. trufflehog found 0 verified and 0 unverified secrets in 2,552 chunks (21 MB). `pnpm check:public` and `pnpm check:addresses` pass. The file-by-file decisions are in [public-export-review.md](public-export-review.md).
