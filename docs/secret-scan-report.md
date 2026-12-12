# Secret scan report

Written 2026-12-09 for stage O0 (`docs/adr/0010-open-source.md`). Goal: find out whether the repository's history is safe to make public. **No secret value appears in this report.** Where a scanner hit had to be identified, only its first 4 characters are shown, with the file and commit. This report is about the private repository's history, which is not published; commits and pull requests it names cannot be opened from the public one. Emails are shown with only their first character.

## Verdict

- **No real secret was found anywhere in the history.** Both scanners, a set of 30 pattern searches written for this project, the 113 pull request texts and all commit messages found no live credential. Every scanner hit is a false positive (test keys, test-signed fixtures, citation keys, commit hashes).
- **Four kinds of real but non-secret data are in the history** and matter for the publish decision: the founder's personal Gmail address in the metadata of 614 commits and 6 tags; two Cloudflare D1 database IDs; a Cloudflare Access team domain; and staging and production hostnames. None of them is a credential. Details below.
- **Decision (2026-12-09): the founder chose a fresh repository** (see `docs/adr/0010-open-source.md`, Decision 8). The rotation checklist below is still open.
- **Recommendation: publish a fresh history in a new repository** (section "Recommendation"), keeping the current repository private as the archive. Nothing in the scan forces this; the one thing that cannot be fixed in place is the personal address in commit metadata.

## What was scanned

| Source | Coverage | Tool |
|---|---|---|
| Git history, every ref | 730 commits reachable from all 38 branches on GitHub, the 8 tags (6 annotated release tags, `archive/phase-5-stage-c` and `backup/before-reset`), and the head of archive pull request 15 (a closed Dependabot branch that was not in any local ref). Includes `backup/before-reset` and the tag `archive/phase-5-stage-c`. (The prompt calls it `phase-5/stage-c`; that branch was deleted on 2026-11-23 and exists only as this tag) | `gitleaks 8.30.1` (`git . --log-opts="--all" --redact`): 611 commits with a diff, about 20 MB. `trufflehog 3.100.1` (`git file://.`): 10,171 chunks, about 20 MB |
| Pull request refs | All 113 `refs/pull/*/head` commits were checked against the local objects. 112 were already in a scanned ref; the one missing (archive PR 15) was fetched and scanned | `git ls-remote` |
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
| 1 | `apps/desktop/src-tauri/tests/ai_eval.rs` | `archive@f22574d6` (2026-12-03) | fake OpenAI key in a test | `sk-t` | **False positive.** Placeholder `sk-test-…` string passed to a mocked keychain |
| 2 | `apps/desktop/e2e/ai-collect.spec.ts` | `archive@d4a5f96e` | fake OpenAI key constant | `sk-t` | False positive (same placeholder) |
| 3 | `apps/desktop/e2e/study-ai.spec.ts` | `archive@3771e3f0` | same | `sk-t` | False positive |
| 4 | `apps/desktop/e2e/ai-writing.spec.ts` | `archive@dcdea027` | same | `sk-t` | False positive |
| 5 | `apps/desktop/e2e/ai-matrix.spec.ts` | `archive@4f23109c` | same | `sk-t` | False positive |
| 6 | `apps/desktop/e2e/ai-reading.spec.ts` | `archive@16933ccb` | same | `sk-t` | False positive |
| 7 | `apps/desktop/e2e/ai-chat.spec.ts` | `archive@51aeecf8` | same | `sk-t` | False positive |
| 8 | `apps/desktop/e2e/ai-meter.spec.ts` | `archive@8323c11f` | same | `sk-t` | False positive |
| 9 | `apps/desktop/e2e/ai-settings.spec.ts` | `archive@e4b8ffd1` | same | `sk-t` | False positive |
| 10 | `packages/core/src/api/fixtures/entitlement-token-cases.json` | `archive@25ba6491` | signed token fixture | `eyJ2` | **False positive.** Signed with a test key derived from a public phrase (`tools/make-token-fixtures.mjs` says so); the desktop trusts that key only in debug and test builds, and the Worker never holds it. It signs nothing real |
| 11 | `apps/api/test/workers/billing-lifecycle.test.ts` | `archive@b6382fae` | test plan id | `plan` | False positive (`plan_AiKeyMonth01`, a made-up identifier) |
| 12 | `apps/api/test/workers/billing-webhook.test.ts` | `archive@4cce57dc` | test plan id | `plan` | False positive |
| 13 | `apps/desktop/e2e/research.spec.ts` | `31526747` | citation key | `fowl` | False positive (a BibTeX-style key such as an author-year label) |
| 14 | `apps/desktop/src-tauri/src/citation_key.rs` | `archive@b20d69c2` | citation key | `fowl` | False positive |
| 15 | `apps/desktop/src/lib/ipc.ts` | `archive@858d293b` | citation key | `fowl` | False positive |
| 16 | `spikes/zotero-import/src/App.tsx` | `archive@4fc77e1d` | citation key | `fowl` | False positive |

The same 16 appear in the working tree. Stage O4 and O6 require "gitleaks clean on the working tree"; that needs a `.gitleaks.toml` allowlist (or `gitleaks:allow` comments) for these paths. It is not added here because this step changes no code or config. **Added in stage O4 (2026-12-10):** `.gitleaks.toml` allows the made-up test keys and sample citation keys by their exact values, and skips build output. 12 of the 16 were still in the tree; the other 4 left with the removed code.

### trufflehog (0 on history and working tree)

No results, verified or unverified, on the history, the working tree or the pull request text. On the exported commit messages it reported 15 `CloudflareApiToken` and `CloudflareGlobalApiKey` candidates (first 4 characters `0c9b`, `7283`, `61c9`): all are 40-character **commit hashes** on the `=== <hash>` lines of the export, next to the word "cloudflare" in a commit subject. False positives. gitleaks' 6 hits on the commit messages are English phrases ("Access team domain", "token yet", "secrets are set"). False positives.

## Targeted searches

| What was asked | Result | Real secret? |
|---|---|---|
| `wrangler.toml` with real IDs | There is no `wrangler.toml`; the config is `apps/api/wrangler.jsonc` (21 versions; still on `main`). It holds **two real D1 database IDs** (one for each environment; no part of either is repeated here), first committed in `archive@00d03bf9` and `archive@3549c270` on 2026-11-22. A third `database_id` is all zeros (local). The file comments say "An identifier, not a secret" and "No account id, token or secret belongs in this file". No `account_id`, API token or zone ID was ever committed | **Not a secret.** A database ID cannot be used without an API token. It identifies real infrastructure that the O1 teardown deletes |
| Cloudflare Access team domain | `ACCESS_TEAM_DOMAIN` in `wrangler.jsonc` since `archive@7b144e0a` (2026-11-30): a `*.cloudflareaccess.com` name. Test files use made-up names (`notebarn`, `notebarn-test`) | Not a secret. A private identifier for the admin panel; useless after the Access application is deleted |
| `.dev.vars` | Never committed. Only `apps/api/.dev.vars.example` exists in history, with variable names and placeholders (`ENTITLEMENT_KID=k1…`, `ENTITLEMENT_KEY_ID=k1…`) and no values. `.gitignore` covers `.dev.vars*` and `.env*`. A real local file `apps/api/.dev.vars` (990 bytes, 2026-11-22) exists on the founder's machine and was not read | No. Local only; see the checklist |
| `accounts.json` | Never committed. `tools/sync-load/accounts.json` is named in the code and docs of the sync load generator (`archive@d2be879`, tag `archive/phase-5-stage-c` only) as a gitignored output file; the path never appears in any commit's file list | No |
| `tools/sync-load` output | `tools/sync-load/sync-load-100.json`, `-1000.json`, `-1000b.json` were committed in `archive@d4904160` (2026-11-23), reachable **only** from the tag `archive/phase-5-stage-c`. They contain timings and the staging base URL (`account-staging.example`). No token, cookie, email or user id | No. A staging hostname only |
| Private hostnames | Public product hostnames in config and docs: `account.example`, `account-staging.example`, `api.example`, `api-staging.example`, `mail.example` (sending domain, DKIM and DMARC names appear in `docs/email-deliverability.md`), `releases.example`. Also `your-project.pages.dev` in `docs/deploy-landing.md`. Private IP addresses appear only as `192.168.x.x`, `10.0.0.4` and `172.16.3.1` in unit tests that check that private addresses are rejected (`apps/desktop/src-tauri/src/integrity/checklist/tests.rs`) | Not secrets. Hostnames of services that O1 shuts down; the landing hostname stays |
| Personal emails | **Commit metadata:** 614 commits and 6 annotated tags carry the founder's personal Gmail address (`a***@gmail.com`) as author, committer and tagger. 115 commits use a GitHub noreply address. **In files:** `hello@notebarn.in` (public contact, in the landing pages and docs), `noreply@mail.example` (sender), `helpdesk@doaj.org` (DOAJ's published contact, in `THIRD_PARTY_NOTICES.md`), and synthetic test addresses on `example.org`, `example.test`, `example.com`, `cs.iitb.ac.in`, `smallcollege.org`, `mit.edu`, `gmail.com` (`apps/api/test/workers/billing-student.test.ts`, `apps/api/e2e/*.spec.ts`: student-domain tests with made-up local parts). No real third-party person's address was identified | **Real and personal: the Gmail in commit metadata.** Everything else is public or synthetic |
| Home paths and the founder's name | The founder's Windows user name in a `C:\Users\<name>` path in `docs/spikes/zotero-import.md`, `spikes/zotero-import/benchmark-results.json`, `spikes/zotero-import/run-import.mjs`, `apps/desktop/src-tauri/tests/import_export_tests.rs`, and in a `/Users/<name>/` path in `docs/spikes/SUMMARY.md` and `tools/phase2-exit-check.md`. The founder's first or last name appears in 17 files at `HEAD` (landing privacy and terms pages, spikes, docs, a test, a story) | Personal data of low sensitivity. Fixable in the tree before publishing; not removable from history without a rewrite |
| API keys in test fixtures | 19 `sk-t…` OpenAI-shaped strings in Rust and Playwright tests (all fake, 27 to 34 characters; the real ones are 50+), Better Auth test secrets starting `test` or `e2e-` in `apps/api/vitest.workers.config.ts` and `apps/api/playwright.config.ts`, Razorpay `rzp_test_…` and a made-up `rzp_live_…` used by a test that checks that live keys are refused, a test webhook secret starting `test` | Not secrets. All fakes. No `rzp_live_` key of the real account, no real OpenAI key (`sk-` followed by a real key), no Google OAuth client secret (`GOCSPX-`), no Cloudflare token, no private key block, no AWS, GitHub or Slack token |
| Real user or library data | `apps/desktop/src-tauri/tests/fixtures/hub-snapshot.ndjson.gz` (sync snapshot, tag `archive/phase-5-stage-c` only) holds five synthetic rows (`Fixture paper`). `spikes/*/benchmark-results.json` are timings. The PDF fixtures are test documents. No D1 export is committed: `apps/api/before-0008.sql` exists **locally** (ignored by `.gitignore`, never in any commit) and holds real account data, see the checklist | Corrected by the O6 re-run above: the Zotero spike did hold real library titles |
| Large or binary files | The largest blobs are `pdf.worker.min.mjs` (1.3 MB, twice), `pnpm-lock.yaml` versions and test PDFs (about 0.5 MB). No archive, database or key file | No |

## Rotation checklist for the founder

The scan found no secret in git, so nothing in the repository is forcing a rotation. These are the credentials that belong to the stack being removed in stage O1. Treat the list as "make sure none of these survives", because a key you deleted cannot leak and one you forgot can. Tick each when done.

| # | Item | Where it lived | Why it is on the list |
|---|---|---|---|
| 1 | Local file `apps/api/.dev.vars` | Your machine, ignored by git, never committed | It holds development values for the API (the secret names are in `.dev.vars.example`). Check that none of its values was reused in staging or production, then delete the file after stage O1 |
| 2 | Local file `apps/api/before-0008.sql` and any other D1 export (for example `deleted-since-backup.txt`) | Your machine, ignored by git | Real account data. Delete securely. Never copy it into a new repository |
| 3 | Cloudflare API tokens and the Wrangler login | Cloudflare dashboard, your machine | Run `wrangler logout`, delete tokens you created, and revoke the OAuth grant. `docs/infra-teardown.md` (O1) covers the rest of Cloudflare |
| 4 | Cloudflare Worker secrets: Better Auth secret, the entitlement **signing private key**, mail and Razorpay secrets, OpenAI key | `wrangler secret` on staging and production | Deleted with the Workers in the teardown. The matching public key is in git and is harmless once the service is gone |
| 5 | Razorpay: test keys, the webhook secret, and the **live** account that was activated on 2026-11-30 | Razorpay dashboard | Regenerate or delete the API keys, remove the webhook endpoints, cancel any subscriptions, then close or disable the account (O1 step 8) |
| 6 | OpenAI keys used for development and for the 2026-12-03 evaluation run | OpenAI dashboard | Delete them. Remove the monthly spend limit setting if the project is deleted. Future AI use is the user's own key |
| 7 | Google OAuth client (sign-in) and its secret | Google Cloud console | Delete the OAuth client. The client ID is not in the repository; the secret never was |
| 8 | Cloudflare Access application and policies, and the team domain | Cloudflare Zero Trust | Delete. The team domain is in git history (see above) |
| 9 | Email sending: `mail.example` DKIM and DMARC DNS records, the send-email binding | Cloudflare DNS | Remove sending records. Keep Email Routing for the security address (O8) |
| 10 | GitHub: personal access tokens, `gh` login, repository and Actions secrets | github.com settings | Actions never ran, so nothing should be stored, but check Settings, Secrets and variables, and revoke tokens you no longer need |
| 11 | Anything pasted into a chat, an issue or a document outside this repository | Your own records | The scan cannot see it. If a key was ever pasted anywhere, rotate it |

## Recommendation

**Publish a fresh history in a new repository, and keep the current repository private as the archive.** Create it from the `main` tree after stage O6 (so the license, notices and secret clean-up are in it), as one commit authored with a GitHub noreply address. Do not rewrite history in the existing repository (AGENTS.md, and the O6 rule: never without a backup tag).

Why a fresh history:

1. **The personal Gmail address** is in the metadata of 614 commits and 6 tags. It cannot be removed from existing history without a rewrite, and anyone can then scrape it from a public repository. This is the only finding that is both real and permanent.
2. **Two real D1 IDs, a Cloudflare Access team domain and the staging and production hostnames** are in 18 versions of a config file, plus the sync load-test output. They are not credentials and die with the teardown, but they describe infrastructure that no longer exists and add nothing for contributors.
3. **Publishing the existing repository also publishes** its 113 pull requests (clean on scan), 38 branches, 113 `refs/pull/*` refs, the `backup/before-reset` and `archive/*` tags, and about 700 commits of a hosted product that was removed. You would have to prune and re-check all of it.
4. **Nothing is lost for contributors.** The decisions and evidence are in `docs/` (ADRs, audits, trackers), not only in commit messages.

What a fresh history costs: no `git blame` or bisect across the old work, and the docs that cite pull request numbers (`#82`, `#99`, and so on) and commit hashes will not resolve. Stage O6 must fix or remove those references. If you would rather keep the history, the scan supports that too: the only extra decision is to accept the Gmail address being public, and to push only `main` and the release tags, not every branch and the `archive/*` and `backup/*` tags.

Either way, before the repository is public:

- Work through the rotation checklist above (most of it is the O1 teardown).
- Add the gitleaks allowlist for the 16 false positives and re-run both scanners on the tree and on whatever history is published (stage O6, acceptance).
- Remove the Windows and macOS user paths from the 6 files listed above, and review the other 11 files that mention the founder's name.
- Turn on GitHub secret scanning and push protection the moment the repository is public (stage O9).
- Make the `hello@notebarn.in` and security addresses forward through Cloudflare Email Routing only, so no personal inbox is exposed.
