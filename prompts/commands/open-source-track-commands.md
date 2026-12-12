# Open-source track: everything that is left (ready-to-paste commands)

Phases 1 to 7 stage B are merged. This file replaces the remaining plan
(Phase 7 stages C to F, Phase 8, Phase 9) with a shorter path to a public,
open-source v1.0.0. Copy a block exactly as shown into a **new agent chat**
(Planning mode, strongest model). Don't edit it.

## What changed

- **Open source.** The code goes public. Anyone can download, build, modify and contribute.
- **Nothing is paid.** All money features are removed: accounts, sign-in, billing, plans, entitlement tokens, hosted AI, the admin panel, the AI spend meter and alarm, and the whole hosted API. AI stays, but only with the user's own OpenAI key (BYOK). Notebarn then runs no server for the app.
- **Cut:** systematic review mode, passage-support check, Word and Google Docs add-ins, LaTeX mode and Git/Overleaf sync, email digests, teams. They become `help wanted` GitHub issues (stage O9 creates them).
- **Kept:** reference verification and retraction monitoring (done), source-quality hints (done), discovery and in-app follows, citation engine, manuscript mode and exports, security, backups and export/import, quality pass, signing and updater, a short legal set, release-candidate soak.

## Before you start (you do these)

- Phase 7 stage B is merged to main. Tracker rows for stages A and B are Verified.
- You have decided you accept the public exposure of the whole git history. Stage O0 scans it. If it finds secrets you will rotate them.
- You will shut down the Razorpay, Worker, D1 and R2 setup yourself after stage O1 (it writes you a checklist). Keep the domain and the static site.
- GitHub Actions billing is blocked until 2026-12-11. Making the repo public later also gives you free standard runners.

## Order of work

| Step | What it does | Needs a founder decision |
|---|---|---|
| O0 | Docs only: ADR 0010, scope notes, tracker, license audit, secret scan report | **License choice** |
| O1 | Code: remove everything that asks for money (accounts, billing, hosted AI, hosted API). BYOK AI stays | |
| O2 | Finish Phase 7: discovery and in-app follows, small evaluation set | |
| O3 | Phase 8 lite: citation engine, manuscript mode and exports, reference-list checker | |
| O4 | Security and data safety of the desktop app, assuming the attacker has read all your source | |
| O5 | Quality: accessibility, performance, OS matrix | |
| O6 | Open-source readiness: license headers, third-party notices, community files, trademark, clean-clone build | |
| O7 | Release engineering: signing, notarisation, updater served from GitHub Releases | Signing route |
| O8 | Short privacy page, docs and landing page for open source | Self-review |
| O9 | Release-candidate soak, flip repo public, v1.0.0 | **Final go** |

Run them in order. After each stage: do its "Try it yourself" list, then merge the PR (regular merge commit, not squash).

---

## Step O0: scope update, license audit and secret scan (docs only)

Paste this first. It changes no product code.

```text
Read AGENTS.md, docs/pricing.md, prompts/07-phases-5-to-9-outline.md,
docs/phase-*-audit.md, docs/phase-*-tracker.md and docs/adr/.

GOAL
Record the decision to make Notebarn open source, update every document
that says otherwise, and produce two reports the founder needs before
choosing a license. Do not change product code in this step.

DECISIONS (already made by the founder)
1. The repository will be public and open source.
2. The free app stays fully offline and needs no account.
3. NOTHING IS PAID. Remove every feature that asks the user for money:
   accounts, sign-in, billing, plans, entitlement tokens, hosted AI, the
   admin panel, the AI meter, kill switches, the spend alarm and the whole
   hosted API (apps/api). AI stays, bring-your-own-key only. Notebarn runs
   no server for the app after this; only a static website remains.
4. Cut and descoped (become GitHub issues later): systematic review mode,
   passage-support check, Word and Google Docs add-ins and spike S6, LaTeX
   mode and Git/Overleaf sync, email digests.
5. Keep: discovery and in-app follows, citation engine, manuscript mode and
   exports, security, backups, export/import, quality, signing and updater,
   short legal set.

REQUIREMENTS
1. Create docs/adr/0010-open-source.md in the same format as the other
   ADRs: context, decision, consequences (including: nothing is paid, so
   accounts, billing and hosted AI are removed and Notebarn runs no server
   for the app; AI is BYOK only; secrets must never live in the repo; the
   brand name needs a trademark policy). Leave the
   LICENSE line as "To be decided, see docs/license-audit.md".
2. Create docs/license-audit.md:
   a. Every direct and transitive dependency of the desktop app, packages/*
      and apps/api (Rust crates via cargo, npm via pnpm), grouped by
      license. Use cargo-license or cargo-deny and a pnpm license tool.
   b. Flag anything AGPL, GPL, LGPL, SSPL, "source available", commercial
      or unknown. Name especially the PDF rendering, OCR, embedding and
      database libraries and any bundled fonts, icons and model files.
   c. State which licenses (MIT, Apache-2.0, MPL-2.0, GPL-3.0, AGPL-3.0)
      the dependency set would allow us to choose, and for each one list
      what it means for contributors, for forks, and for a company
      reselling the app. Recommend one and say why. Do not decide: the
      founder decides.
3. Create docs/secret-scan-report.md: run gitleaks and trufflehog over the
   WHOLE git history (all branches and tags, including
   backup/before-reset and phase-5/stage-c). List each finding as
   file, commit, type, and whether it is a real secret or a false
   positive. Also search history for: wrangler.toml with real IDs, .dev.vars,
   accounts.json, tools/sync-load output, private hostnames, personal
   emails, and API keys in test fixtures. NEVER print a secret value in the
   report or the chat: print only the first 4 characters and the location.
   End with a rotation checklist for the founder and a recommendation:
   publish the existing history, or publish a fresh squashed history.
4. Update documents so none contradicts the decisions: README.md,
   docs/pricing.md (move it to docs/archive/pricing-hosted-ai.md with a
   banner saying it is not used because nothing is paid), docs/04-roadmap.md,
   prompts/07-phases-5-to-9-outline.md (add a banner pointing to
   prompts/commands/open-source-track-commands.md and strike the cut
   items), the landing-page copy in apps/web or wherever it lives (list
   exact text changes), and AGENTS.md (propose changes as a diff in your
   report, do not apply them).
5. Create docs/open-source-tracker.md with one row per stage O1 to O9 and
   one row per requirement listed in prompts/commands/open-source-track-commands.md
   (read it). Statuses: Not started / In progress / Verified / Descoped.
   Mark the cut items Descoped with the reason.

BRANCH: docs/open-source-scope
COMMIT: docs: record open-source decision, license audit, secret scan
Push the branch, print the PR link, do not merge.
End your report with "DECISION NEEDED: choose the license" and list the
options with your recommendation, then wait.
```

**After the report:**
1. Read `docs/license-audit.md`. If a dependency forces a license, that decides it. Otherwise the choice is yours: MIT or Apache-2.0 allow anyone to fork it, including closed-source and commercial forks. GPL-3.0 or AGPL-3.0 require forks to stay open source.
2. Tell the agent in the same chat: `License: <your choice>. Record it in ADR 0010 and add it to the PR.` Then merge.
3. Read `docs/secret-scan-report.md`. **Rotate every real secret it lists** (Cloudflare tokens, Razorpay keys and webhook secret, OpenAI key, Better Auth secret, anything else) before going further, even if you plan a fresh history.

---

## Step 2: Stage commands

### Stage O1: remove everything that asks for money

```text
Read AGENTS.md, docs/adr/0010-open-source.md, docs/open-source-tracker.md
and prompts/07-phases-5-to-9-outline.md (the scope notes at the top win over
anything older).

Start from an up-to-date main (git switch main && git pull --ff-only), then
create the branch below.

RULES FOR EVERY STAGE
- OFFLINE-FIRST: the app needs no account and Notebarn runs no servers for
  it. Every non-AI feature keeps working with the network off.
- Notebarn is going public and open source. Write every line as if a
  stranger will read the whole repo and its full git history. No secrets,
  keys, private hostnames or personal data in code, tests, fixtures, docs or
  commit messages.
- NOTHING IS PAID. No accounts, no sign-in, no billing, no plans, no
  upgrade prompts, no hosted AI. AI is bring-your-own-key (BYOK) only: the
  user's own key, stored in the OS keychain, talking directly to the
  provider they chose.
- Follow the stage's requirements exactly. Do not weaken or silently drop
  any of them. Anything you think should change goes under "Proposed
  changes for founder decision" in your report.

After EACH numbered requirement:
- run lint, typecheck and the relevant tests,
- update docs/open-source-tracker.md with evidence (test output, measured
  numbers, or a dated manual record: who, which OS),
- commit with Conventional Commits.
A tracker row is Verified only if the evidence names a passing test or a
dated manual record.

If any acceptance criterion fails, STOP and report what failed and why. Do
not continue and do not mark it Verified.

At the end:
- run the full test suite and the benchmarks relevant to this stage and
  paste the numbers,
- list new dependencies (name, license, why) and any new network calls,
- push the branch, open ONE pull request with the tracker diff and the test
  results in the description (GitHub Actions billing is blocked until
  2026-12-11, so local results go in the PR description), print the PR link,
  do not merge,
- finish with the "Try it yourself" list for me.

TRACK: open source
STAGE: Stage O1: remove everything that asks for money
BRANCH: feat/oss-remove-paid

GOAL
Delete every feature that asks the user for money or needs a Notebarn
server: accounts, sign-in, plans, billing, entitlement tokens, hosted AI,
the admin panel, the AI meter, kill switches, the spend alarm, and the
hosted API. Keep the AI features themselves, bring-your-own-key only.
This is a deletion stage: be careful, prove nothing else broke.

REQUIREMENTS
1. Safety first: create the tag backup/before-remove-paid on main and the
   tag archive/hosted-api on the last commit that contains apps/api, so
   the old code can always be recovered. Do not rewrite history.
2. Inventory before deleting: write docs/removal-inventory.md listing every
   file, route, table, component, dependency, setting, string, test, CI
   job and doc that touches accounts, sessions, sign-in, billing,
   Razorpay, plans, entitlement tokens, hosted AI, the AI meter, caps,
   kill switches, spend alarms, admin, transactional email, Better Auth,
   Drizzle/D1 and Cloudflare Workers. Mark each Remove, Keep (with reason)
   or Change.
3. Desktop app: remove sign-in, account screens, plan and upgrade UI,
   entitlement code and keys, and the hosted AI path. The AI settings page
   becomes one page: "Use my own OpenAI key". Keep the key in the OS
   keychain, the "what will be sent" preview and the per-document "no AI"
   flag. Every AI feature keeps working with the user's own key and no
   account. No text anywhere may say "upgrade", "plan", "pro", "premium",
   "subscribe" or show a price.
4. Remove apps/api and any package used only by it from main, together with
   wrangler config, D1 migrations, Drizzle, Better Auth, Razorpay and email
   dependencies, Worker CI jobs and deploy scripts. Keep packages that the
   desktop app also uses.
5. Desktop database: do not edit old migrations. If tables or columns exist
   only for accounts or entitlements, either leave them harmlessly unused
   or add one append-only migration that drops them after a verified
   backup. Say which you chose and why. Keep the sync-ready columns
   (UUIDv7, workspace_id, hlc, deleted_at) on content tables.
6. Network audit: after this stage the app may contact only (a) the
   scholarly APIs, only when the user enabled them, (b) the AI provider the
   user chose, only when the user runs an AI feature with their own key,
   and (c) the update check, only if the user opted in (built in stage O7).
   Add an automated network-capture test that fails if anything else is
   contacted, and keep the Settings host list in sync.
7. Documentation: remove prices, plans and billing from README, landing
   copy and docs. Mark all Phase 5 account, billing and admin rows, and
   Phase 6 hosted-AI rows, Descoped in docs/open-source-tracker.md with the
   reason "removed: nothing is paid". Keep docs/archive/pricing-hosted-ai.md.
8. Write docs/infra-teardown.md, a checklist for the founder (do not run
   it yourself): cancel Razorpay subscriptions and close or disable the
   account, delete the production and staging Workers, D1 databases and R2
   buckets, delete the secrets, remove Cloudflare Access rules, remove the
   email send binding and Workers Paid plan if no longer needed, remove
   DNS records for account hostnames, keep the domain, the static site and
   Email Routing for a security contact address. Add the order to do it in
   and "do this only after the stage is merged and tagged".

ACCEPTANCE
- A signed-out, account-less app runs every feature, including AI with the user's own key, with no Notebarn server reachable.
- The network-capture test passes and fails correctly when a forbidden request is added.
- grep finds no Razorpay, Better Auth, entitlement, plan or price references outside the archive docs, the changelog and ADRs.
- Desktop and shared packages build, lint, typecheck and all tests pass. Existing libraries open and migrate with no data loss (test with a copy of a real library).
```

**Try it yourself, then merge:**
- Turn Wi-Fi off, add your own OpenAI key and use an AI feature.
- Search the running app for "upgrade", "plan", "sign in" and "price" and find nothing.
- Open your existing library and confirm nothing is missing.
- Then work through docs/infra-teardown.md yourself.

---

### Stage O2: finish Phase 7 (discovery and follows, small evaluation set)

```text
Read AGENTS.md, docs/adr/0010-open-source.md, docs/open-source-tracker.md
and prompts/07-phases-5-to-9-outline.md (the scope notes at the top win over
anything older).

Start from an up-to-date main (git switch main && git pull --ff-only), then
create the branch below.

RULES FOR EVERY STAGE
- OFFLINE-FIRST: the app needs no account and Notebarn runs no servers for
  it. Every non-AI feature keeps working with the network off.
- Notebarn is going public and open source. Write every line as if a
  stranger will read the whole repo and its full git history. No secrets,
  keys, private hostnames or personal data in code, tests, fixtures, docs or
  commit messages.
- NOTHING IS PAID. No accounts, no sign-in, no billing, no plans, no
  upgrade prompts, no hosted AI. AI is bring-your-own-key (BYOK) only: the
  user's own key, stored in the OS keychain, talking directly to the
  provider they chose.
- Follow the stage's requirements exactly. Do not weaken or silently drop
  any of them. Anything you think should change goes under "Proposed
  changes for founder decision" in your report.

After EACH numbered requirement:
- run lint, typecheck and the relevant tests,
- update docs/open-source-tracker.md with evidence (test output, measured
  numbers, or a dated manual record: who, which OS),
- commit with Conventional Commits.
A tracker row is Verified only if the evidence names a passing test or a
dated manual record.

If any acceptance criterion fails, STOP and report what failed and why. Do
not continue and do not mark it Verified.

At the end:
- run the full test suite and the benchmarks relevant to this stage and
  paste the numbers,
- list new dependencies (name, license, why) and any new network calls,
- push the branch, open ONE pull request with the tracker diff and the test
  results in the description (GitHub Actions billing is blocked until
  2026-12-11, so local results go in the PR description), print the PR link,
  do not merge,
- finish with the "Try it yourself" list for me.

TRACK: open source
STAGE: Stage O2: finish Phase 7 (discovery and follows, small evaluation set)
BRANCH: phase-7/stage-c

GOAL
Finish the integrity and discovery phase with only what a researcher
needs. Stages A and B (verification, retraction monitoring, source-quality
hints, pre-submission checklist) are already merged.

REQUIREMENTS
1. Run sub-prompts 7.5 and 7.6 from prompts/09-phase-7-integrity-discovery.md
   (discovery and in-app follows) exactly as written there, with these
   changes: in-app follows only, no email digests; every scholarly API
   request is opt-in, listed by host on the Settings page, and sends only
   what the docs say; no account needed; respect each API's rate limits and
   identify the app politely where the API asks for it.
2. Do NOT build sub-prompts 7.7 (passage-support check) or 7.8 (systematic
   review). In docs/open-source-tracker.md mark them Descoped with the
   reason "cut for open-source v1; contributor opportunity".
3. Run sub-prompt 7.9 in reduced form: a small labelled evaluation set for
   what actually ships (reference verification, retraction flags,
   source-quality hints): real, altered and invented citations that the
   founder provided or that you generate from public data, with documented
   precision and recall thresholds. Put the set under tests/eval with a
   README explaining how to run it and how contributors can add cases.
   Do not include copyrighted text; use bibliographic metadata only.
4. Create docs/contributing-ideas-phase7.md describing 7.7 and 7.8 well
   enough that a contributor could pick them up (goal, design notes, API
   constraints, what the eval needs).

ACCEPTANCE
- Discovery and follows work with the network on; with it off the rest of the app is unaffected.
- Every new network host appears on the Settings page and in docs.
- The evaluation set runs with one command and meets the documented thresholds, or the stage stops and reports the gap.
- Tracker rows for 7.7 and 7.8 are Descoped, not deleted.
```

**Try it yourself, then merge:**
- Search for a topic, add a result to the library, follow an author or topic, confirm the follow updates in-app and nothing is emailed.
- Run the evaluation command yourself and read the numbers.
- Check Settings lists every host the app can contact.

---

### Stage O3: Phase 8 lite (citations, manuscript mode, exports)

```text
Read AGENTS.md, docs/adr/0010-open-source.md, docs/open-source-tracker.md
and prompts/07-phases-5-to-9-outline.md (the scope notes at the top win over
anything older).

Start from an up-to-date main (git switch main && git pull --ff-only), then
create the branch below.

RULES FOR EVERY STAGE
- OFFLINE-FIRST: the app needs no account and Notebarn runs no servers for
  it. Every non-AI feature keeps working with the network off.
- Notebarn is going public and open source. Write every line as if a
  stranger will read the whole repo and its full git history. No secrets,
  keys, private hostnames or personal data in code, tests, fixtures, docs or
  commit messages.
- NOTHING IS PAID. No accounts, no sign-in, no billing, no plans, no
  upgrade prompts, no hosted AI. AI is bring-your-own-key (BYOK) only: the
  user's own key, stored in the OS keychain, talking directly to the
  provider they chose.
- Follow the stage's requirements exactly. Do not weaken or silently drop
  any of them. Anything you think should change goes under "Proposed
  changes for founder decision" in your report.

After EACH numbered requirement:
- run lint, typecheck and the relevant tests,
- update docs/open-source-tracker.md with evidence (test output, measured
  numbers, or a dated manual record: who, which OS),
- commit with Conventional Commits.
A tracker row is Verified only if the evidence names a passing test or a
dated manual record.

If any acceptance criterion fails, STOP and report what failed and why. Do
not continue and do not mark it Verified.

At the end:
- run the full test suite and the benchmarks relevant to this stage and
  paste the numbers,
- list new dependencies (name, license, why) and any new network calls,
- push the branch, open ONE pull request with the tracker diff and the test
  results in the description (GitHub Actions billing is blocked until
  2026-12-11, so local results go in the PR description), print the PR link,
  do not merge,
- finish with the "Try it yourself" list for me.

TRACK: open source
STAGE: Stage O3: Phase 8 lite (citations, manuscript mode, exports)
BRANCH: phase-8/lite

GOAL
Build the writing features that make Notebarn useful for a paper or
thesis, and nothing that needs external add-ins. Source: the Phase 8
section of prompts/07-phases-5-to-9-outline.md.

REQUIREMENTS
1. Citation engine (Phase 8 stage A): insert citations from the library
   into pages, citation styles via CSL with a bundled set of common styles
   (check each style file's license), bibliography generation, citekeys,
   duplicate handling, and works fully offline.
2. Manuscript mode and exports (Phase 8 stage B): compose a document from
   pages, sections and citations, and export to DOCX, PDF and Markdown with
   a correct bibliography. Exports must open cleanly in Word and a PDF
   viewer; test on both macOS and Windows and record who tested.
3. Reference-list checker (the non-AI part of Phase 8 stage F): flag
   citations missing from the bibliography, entries never cited, duplicate
   entries, and entries whose verification status (from stage 7A) is
   altered, retracted or not found.
4. Do NOT build: LaTeX mode, Git or Overleaf sync, spike S6, the Word
   add-in or Google Docs add-on. Mark them Descoped in the tracker and
   write docs/contributing-ideas-phase8.md describing each so a
   contributor can pick it up.
5. Add exit checks: a 60-page document with 150 citations exports in a
   reasonable time (record the number) and the editor stays responsive.

ACCEPTANCE
- A manuscript with 150 citations exports to DOCX and PDF with a correct bibliography in at least three styles.
- Citation insertion and export work with the network off.
- The reference-list checker finds all seeded problems in a test library.
- Performance numbers are in the PR description.
```

**Try it yourself, then merge:**
- Write a one-page paper with ten citations, export to DOCX, open in Word, and check the bibliography.
- Switch citation style and confirm everything updates.
- Break one reference on purpose and confirm the checker catches it.

---

### Stage O4: security and data safety (assume the attacker has read the source)

```text
Read AGENTS.md, docs/adr/0010-open-source.md, docs/open-source-tracker.md
and prompts/07-phases-5-to-9-outline.md (the scope notes at the top win over
anything older).

Start from an up-to-date main (git switch main && git pull --ff-only), then
create the branch below.

RULES FOR EVERY STAGE
- OFFLINE-FIRST: the app needs no account and Notebarn runs no servers for
  it. Every non-AI feature keeps working with the network off.
- Notebarn is going public and open source. Write every line as if a
  stranger will read the whole repo and its full git history. No secrets,
  keys, private hostnames or personal data in code, tests, fixtures, docs or
  commit messages.
- NOTHING IS PAID. No accounts, no sign-in, no billing, no plans, no
  upgrade prompts, no hosted AI. AI is bring-your-own-key (BYOK) only: the
  user's own key, stored in the OS keychain, talking directly to the
  provider they chose.
- Follow the stage's requirements exactly. Do not weaken or silently drop
  any of them. Anything you think should change goes under "Proposed
  changes for founder decision" in your report.

After EACH numbered requirement:
- run lint, typecheck and the relevant tests,
- update docs/open-source-tracker.md with evidence (test output, measured
  numbers, or a dated manual record: who, which OS),
- commit with Conventional Commits.
A tracker row is Verified only if the evidence names a passing test or a
dated manual record.

If any acceptance criterion fails, STOP and report what failed and why. Do
not continue and do not mark it Verified.

At the end:
- run the full test suite and the benchmarks relevant to this stage and
  paste the numbers,
- list new dependencies (name, license, why) and any new network calls,
- push the branch, open ONE pull request with the tracker diff and the test
  results in the description (GitHub Actions billing is blocked until
  2026-12-11, so local results go in the PR description), print the PR link,
  do not merge,
- finish with the "Try it yourself" list for me.

TRACK: open source
STAGE: Stage O4: security and data safety (assume the attacker has read the source)
BRANCH: phase-9/security-data

GOAL
Harden the desktop app for a public repository, and make sure
a user can never lose their library. Source: Phase 9 stage A of
prompts/07-phases-5-to-9-outline.md, plus the changes below.

REQUIREMENTS
1. Threat model (docs/threat-model.md): the attacker has the full source.
   There is no server, so focus on the user's machine: malicious PDFs,
   malicious imported libraries and links, a malicious update, theft of the
   stored API key, and data loss. List each threat with its mitigation.
2. Dependency and supply-chain review: cargo audit and pnpm audit with each
   finding fixed or documented, lockfiles committed, pinned build tooling,
   no install scripts that download unverified code, and a documented way
   to verify the published installers (checksums).
3. Desktop app review: Tauri capability and CSP configuration at the
   minimum needed, no arbitrary file or shell access from the webview,
   safe handling of untrusted PDFs, imported libraries (Zotero) and pasted
   HTML, key storage in the OS keychain, no secrets or document text in
   logs, updater signature verification design (implementation is stage O7).
4. Backups: automatic local backups of the library with retention, a
   one-click restore, and a verified backup before any migration.
5. Export and import: full library export to an open, documented format
   (SQLite plus files, or JSON plus files, documented in docs/export-format.md)
   and import of that export, tested round-trip with no loss on a large
   test library.
6. Add SECURITY.md (private reporting address and process, supported
   versions, response times you can really keep) and a docs/security.md
   describing the model for users (what is stored where, what the API key can do, what never leaves the machine).

ACCEPTANCE
- A red-team test list exists in docs/threat-model.md with each item marked passed or fixed.
- Export then import on a 20k-reference library loses nothing (automated comparison).
- Restore from a backup works on a deliberately corrupted library.
- No secret appears in the repo (gitleaks clean on the working tree).
- A malicious-PDF and malicious-import test set does not crash the app or touch files outside the library.
```

**Try it yourself, then merge:**
- Delete a note, restore from backup, confirm it returns.
- Export your own library, import it on another machine or a fresh install, compare.
- Open a deliberately malformed PDF and a broken import. The app must show an error, not crash.

---

### Stage O5: quality (accessibility, performance, OS matrix)

```text
Read AGENTS.md, docs/adr/0010-open-source.md, docs/open-source-tracker.md
and prompts/07-phases-5-to-9-outline.md (the scope notes at the top win over
anything older).

Start from an up-to-date main (git switch main && git pull --ff-only), then
create the branch below.

RULES FOR EVERY STAGE
- OFFLINE-FIRST: the app needs no account and Notebarn runs no servers for
  it. Every non-AI feature keeps working with the network off.
- Notebarn is going public and open source. Write every line as if a
  stranger will read the whole repo and its full git history. No secrets,
  keys, private hostnames or personal data in code, tests, fixtures, docs or
  commit messages.
- NOTHING IS PAID. No accounts, no sign-in, no billing, no plans, no
  upgrade prompts, no hosted AI. AI is bring-your-own-key (BYOK) only: the
  user's own key, stored in the OS keychain, talking directly to the
  provider they chose.
- Follow the stage's requirements exactly. Do not weaken or silently drop
  any of them. Anything you think should change goes under "Proposed
  changes for founder decision" in your report.

After EACH numbered requirement:
- run lint, typecheck and the relevant tests,
- update docs/open-source-tracker.md with evidence (test output, measured
  numbers, or a dated manual record: who, which OS),
- commit with Conventional Commits.
A tracker row is Verified only if the evidence names a passing test or a
dated manual record.

If any acceptance criterion fails, STOP and report what failed and why. Do
not continue and do not mark it Verified.

At the end:
- run the full test suite and the benchmarks relevant to this stage and
  paste the numbers,
- list new dependencies (name, license, why) and any new network calls,
- push the branch, open ONE pull request with the tracker diff and the test
  results in the description (GitHub Actions billing is blocked until
  2026-12-11, so local results go in the PR description), print the PR link,
  do not merge,
- finish with the "Try it yourself" list for me.

TRACK: open source
STAGE: Stage O5: quality (accessibility, performance, OS matrix)
BRANCH: phase-9/quality

GOAL
Make the app good enough that a stranger's first hour goes well. Source:
Phase 9 stage B of the outline.

REQUIREMENTS
1. Accessibility: full keyboard navigation of library, editor, canvas
   toolbar and settings, visible focus, screen-reader labels, colour
   contrast to WCAG 2.2 AA, reduced-motion support. Run an automated
   audit and a manual pass; record findings and fixes.
2. Performance: re-run and fix the previously failing gates (20k-reference
   library, 10k-word editor open) on an idle machine. Record numbers. If a
   gate still fails, fix the cause; do not relax the gate without founder
   approval.
3. OS matrix: macOS (current and previous major, Apple Silicon and Intel
   if you build for both) and Windows 10 and 11. Record a manual
   pass for install, first run, create library, import Zotero, read a PDF,
   write, export, backup, restore, update, uninstall.
4. First-run experience: a short onboarding that explains local storage,
   backups and the optional AI choice in plain words, plus a sample library
   a user can delete.
5. Localisation: do only English now, but extract all user-facing strings
   so contributors can add languages. Add docs/translating.md.

ACCEPTANCE
- Performance gates pass with numbers in the PR description.
- Manual pass table filled in for both operating systems.
- Automated accessibility audit has no serious issues left.
```

**Try it yourself, then merge:**
- Install on a clean Windows and a clean Mac profile and use the app for 30 minutes as a stranger would.
- Navigate the whole app with the keyboard only.

---

### Stage O6: open-source readiness

```text
Read AGENTS.md, docs/adr/0010-open-source.md, docs/open-source-tracker.md
and prompts/07-phases-5-to-9-outline.md (the scope notes at the top win over
anything older).

Start from an up-to-date main (git switch main && git pull --ff-only), then
create the branch below.

RULES FOR EVERY STAGE
- OFFLINE-FIRST: the app needs no account and Notebarn runs no servers for
  it. Every non-AI feature keeps working with the network off.
- Notebarn is going public and open source. Write every line as if a
  stranger will read the whole repo and its full git history. No secrets,
  keys, private hostnames or personal data in code, tests, fixtures, docs or
  commit messages.
- NOTHING IS PAID. No accounts, no sign-in, no billing, no plans, no
  upgrade prompts, no hosted AI. AI is bring-your-own-key (BYOK) only: the
  user's own key, stored in the OS keychain, talking directly to the
  provider they chose.
- Follow the stage's requirements exactly. Do not weaken or silently drop
  any of them. Anything you think should change goes under "Proposed
  changes for founder decision" in your report.

After EACH numbered requirement:
- run lint, typecheck and the relevant tests,
- update docs/open-source-tracker.md with evidence (test output, measured
  numbers, or a dated manual record: who, which OS),
- commit with Conventional Commits.
A tracker row is Verified only if the evidence names a passing test or a
dated manual record.

If any acceptance criterion fails, STOP and report what failed and why. Do
not continue and do not mark it Verified.

At the end:
- run the full test suite and the benchmarks relevant to this stage and
  paste the numbers,
- list new dependencies (name, license, why) and any new network calls,
- push the branch, open ONE pull request with the tracker diff and the test
  results in the description (GitHub Actions billing is blocked until
  2026-12-11, so local results go in the PR description), print the PR link,
  do not merge,
- finish with the "Try it yourself" list for me.

TRACK: open source
STAGE: Stage O6: open-source readiness
BRANCH: chore/oss-readiness

GOAL
Prepare the repository to be read, built and contributed to by strangers.
The license chosen in docs/adr/0010-open-source.md is final.

REQUIREMENTS
1. LICENSE file with the chosen license; license headers or SPDX
   identifiers in source files as the license requires (use a script and
   a CI check); license fields in Cargo.toml and package.json files.
2. Third-party notices: generate THIRD_PARTY_LICENSES from the license
   audit, include it in the installers and an "About, Licenses" screen in
   the app. Include bundled fonts, icons, CSL styles and any model files.
   Resolve every item flagged in docs/license-audit.md or document why it
   is fine.
3. Secrets and history: re-run gitleaks and trufflehog on the whole
   history. Apply the founder's decision from docs/secret-scan-report.md:
   either keep the history (all findings rotated and documented) or
   prepare a fresh-history export under a new repository, keeping a private
   archive. Never rewrite history on the existing repository without
   a backup tag.
4. Configuration: no key, ID, private hostname or personal address in the
   repo. The static website's deploy settings come from environment
   variables or CI secrets with .example files. The repo must build and run
   the desktop app and the site with no private values.
5. Community files: README.md (what it is, screenshots placeholders, how
   to build, how to run tests, status and honest limitations),
   CONTRIBUTING.md (setup, branch and commit conventions, tests required,
   how to claim an issue, review expectations), CODE_OF_CONDUCT.md
   (Contributor Covenant), SECURITY.md (from stage O4), GOVERNANCE.md (you
   decide, how maintainers are added), issue templates (bug, feature),
   PR template, CODEOWNERS, FUNDING.yml only if the founder wants it.
6. AI contribution policy in CONTRIBUTING.md: AI-assisted pull requests
   are allowed; the human submitter must understand, test and take
   responsibility for the change; no unreviewed bulk generated PRs. Make
   AGENTS.md safe to publish (no private details) and keep it useful.
7. Trademark and brand: TRADEMARK.md stating that the code is open source
   but the Notebarn name and logo are not licensed for forks to use as
   their own name, with allowed uses (accurate reference, "based on
   Notebarn"). Keep it short and plain.
8. Clean-clone test: in an empty directory on a machine with only the
   documented prerequisites, clone, install, build, run the desktop app in
   dev mode, run the tests, and build the site. Fix the docs until a
   stranger could do it. Record exactly the commands and the time taken.
9. Create 15 to 25 starter issues labelled "good first issue" and "help
   wanted": the descoped features (passage-support check, systematic
   review, LaTeX mode, Git/Overleaf, Word and Docs add-ins, email digests)
   as "help wanted" with the contributing-ideas docs linked, plus small
   well-described tasks (translations, importers, accessibility fixes,
   docs). Write them as files under .github/starter-issues/ so the founder
   can create them after the repo is public.
10. Branch protection recommendations in docs/maintainers.md: require PR,
    require passing checks, no force-push, Dependabot, secret scanning and
    push protection settings.

ACCEPTANCE
- gitleaks and trufflehog are clean on the working tree and on the history that will be published.
- The clean-clone test passes with the written instructions only.
- THIRD_PARTY_LICENSES covers every shipped dependency and the app shows it.
- A license-header CI check passes.
```

**Try it yourself, then merge:**
- Ask a friend to follow the README on their machine and report the first place they got stuck.
- Read README, CONTRIBUTING and TRADEMARK as a stranger would.

---

### Stage O7: release engineering (signing, notarisation, updater, GitHub Releases)

```text
Read AGENTS.md, docs/adr/0010-open-source.md, docs/open-source-tracker.md
and prompts/07-phases-5-to-9-outline.md (the scope notes at the top win over
anything older).

Start from an up-to-date main (git switch main && git pull --ff-only), then
create the branch below.

RULES FOR EVERY STAGE
- OFFLINE-FIRST: the app needs no account and Notebarn runs no servers for
  it. Every non-AI feature keeps working with the network off.
- Notebarn is going public and open source. Write every line as if a
  stranger will read the whole repo and its full git history. No secrets,
  keys, private hostnames or personal data in code, tests, fixtures, docs or
  commit messages.
- NOTHING IS PAID. No accounts, no sign-in, no billing, no plans, no
  upgrade prompts, no hosted AI. AI is bring-your-own-key (BYOK) only: the
  user's own key, stored in the OS keychain, talking directly to the
  provider they chose.
- Follow the stage's requirements exactly. Do not weaken or silently drop
  any of them. Anything you think should change goes under "Proposed
  changes for founder decision" in your report.

After EACH numbered requirement:
- run lint, typecheck and the relevant tests,
- update docs/open-source-tracker.md with evidence (test output, measured
  numbers, or a dated manual record: who, which OS),
- commit with Conventional Commits.
A tracker row is Verified only if the evidence names a passing test or a
dated manual record.

If any acceptance criterion fails, STOP and report what failed and why. Do
not continue and do not mark it Verified.

At the end:
- run the full test suite and the benchmarks relevant to this stage and
  paste the numbers,
- list new dependencies (name, license, why) and any new network calls,
- push the branch, open ONE pull request with the tracker diff and the test
  results in the description (GitHub Actions billing is blocked until
  2026-12-11, so local results go in the PR description), print the PR link,
  do not merge,
- finish with the "Try it yourself" list for me.

TRACK: open source
STAGE: Stage O7: release engineering (signing, notarisation, updater, GitHub Releases)
BRANCH: phase-9/release-eng

GOAL
Produce signed installers for macOS and Windows from a public repository,
with a safe automatic updater. Source: Phase 9 stage C of the outline.

REQUIREMENTS
1. Release workflow (GitHub Actions) that builds, signs and publishes
   installers to GitHub Releases from a version tag. Signing secrets live
   only in GitHub encrypted secrets and the workflow only runs for tags on
   the main repository (never for fork pull requests). Document how a
   maintainer cuts a release. If Actions billing is still blocked, also
   provide a documented local release script and say which parts could
   not be tested in CI.
2. macOS: Developer ID signing, hardened runtime, notarisation and
   stapling, universal or per-architecture builds as decided in the
   audit. Founder prerequisite: Apple Developer enrolment ($99 per year).
3. Windows: signing with the route the founder chose. Founder to confirm:
   SignPath Foundation (free for open source, check that an individual
   maintainer in India is eligible), or a commercial code-signing
   certificate. Record the decision in docs/adr/0011-signing.md. If
   signing is not ready, produce clear SmartScreen and Gatekeeper
   instructions for the download page and mark the row "Partially
   verified". Never disable signature checks to make tests pass.
4. Updater: signed update manifests, signature verification before install,
   a stable and a beta channel, rollback if the new version fails to start,
   no update during a migration, and update checks that are off by default
   until the user opts in during onboarding (the free app contacts no
   server without consent). Document exactly what an update check sends.
5. Migration safety: take a verified backup before applying any database
   migration on update, and refuse to open a library from a newer app
   version with a clear message.
6. No server: the update manifest and installers are served from GitHub
   Releases (or the static site). Document the hosting and what a maintainer
   must do if GitHub is unreachable. The static website deploys through a
   documented process with a staging preview.
7. Reproducibility notes: docs/releasing.md listing toolchain versions and
   how a third party can build from source and compare.

ACCEPTANCE
- A tagged release produces signed macOS and Windows installers that pass Gatekeeper and SmartScreen checks (or the documented partial state).
- An update from version N to N+1 works, and a deliberately broken update rolls back.
- A tampered update manifest is rejected.
- No signing secret is exposed to pull requests from forks.
```

**Try it yourself, then merge:**
- Install the release on a clean Mac and a clean Windows PC and watch for warnings.
- Install the previous version, update, then break the next update and see the rollback.

---

### Stage O8: privacy page, docs and landing page

```text
Read AGENTS.md, docs/adr/0010-open-source.md, docs/open-source-tracker.md
and prompts/07-phases-5-to-9-outline.md (the scope notes at the top win over
anything older).

Start from an up-to-date main (git switch main && git pull --ff-only), then
create the branch below.

RULES FOR EVERY STAGE
- OFFLINE-FIRST: the app needs no account and Notebarn runs no servers for
  it. Every non-AI feature keeps working with the network off.
- Notebarn is going public and open source. Write every line as if a
  stranger will read the whole repo and its full git history. No secrets,
  keys, private hostnames or personal data in code, tests, fixtures, docs or
  commit messages.
- NOTHING IS PAID. No accounts, no sign-in, no billing, no plans, no
  upgrade prompts, no hosted AI. AI is bring-your-own-key (BYOK) only: the
  user's own key, stored in the OS keychain, talking directly to the
  provider they chose.
- Follow the stage's requirements exactly. Do not weaken or silently drop
  any of them. Anything you think should change goes under "Proposed
  changes for founder decision" in your report.

After EACH numbered requirement:
- run lint, typecheck and the relevant tests,
- update docs/open-source-tracker.md with evidence (test output, measured
  numbers, or a dated manual record: who, which OS),
- commit with Conventional Commits.
A tracker row is Verified only if the evidence names a passing test or a
dated manual record.

If any acceptance criterion fails, STOP and report what failed and why. Do
not continue and do not mark it Verified.

At the end:
- run the full test suite and the benchmarks relevant to this stage and
  paste the numbers,
- list new dependencies (name, license, why) and any new network calls,
- push the branch, open ONE pull request with the tracker diff and the test
  results in the description (GitHub Actions billing is blocked until
  2026-12-11, so local results go in the PR description), print the PR link,
  do not merge,
- finish with the "Try it yourself" list for me.

TRACK: open source
STAGE: Stage O8: privacy page, docs and landing page
BRANCH: docs/privacy-and-site

GOAL
Publish the short privacy page and the docs a public free project needs.
There are no terms of service, billing or refund pages because nothing is
sold. The privacy page should still be read by a knowledgeable person
before launch. You draft, you do not give legal advice.

REQUIREMENTS
1. Privacy page that matches the code exactly: Notebarn collects nothing
   and has no servers for the app. List every optional network feature and
   host (scholarly APIs, update check, the user's chosen AI provider with
   their own key), what each sends, and that the user's key and library
   stay on their machine. Derive it from the Settings host list and the
   threat model, and map each claim to a code path in an internal checklist
   (docs/legal/privacy-claims.md).
2. Software notice: a short page stating the license, the "as is, no
   warranty" position the license already gives, the third-party notices
   and the trademark policy. Keep it plain; mark anything needing a lawyer
   as "REVIEW".
3. Docs: user guide (install, first library, import from Zotero, citations,
   backups, using your own AI key and what it sends), contributor guide
   link, and a short FAQ: "Is it free?" (yes, fully), "Where is my data?",
   "What does AI send?", "Do I need an account?" (no), "Can I use it
   offline?", "How do I get my data out?", "Can I fork it?".
4. Landing page: free, offline, open source, no account. Download buttons
   for macOS and Windows, GitHub link, the Zotero and citation story, a
   short "AI is optional and uses your own key" section. No prices, plans
   or sign-up forms. An optional "Support the project" link (GitHub
   Sponsors or similar) may sit on the website and in the README only,
   never inside the app, and only if the founder wants it.
5. Security contact: SECURITY.md and the site point to a security address
   handled by Cloudflare Email Routing (inbound only).

ACCEPTANCE
- Every claim on the privacy page maps to a code path or setting in the internal checklist.
- No placeholder text outside clearly marked REVIEW items.
- The site builds and deploys to a staging preview, and contains no price or sign-up form.
```

**Try it yourself, then merge:**
- Read the privacy page and ask "is this true?" for each sentence. Ask a knowledgeable friend to read it.

---

### Stage O9: release-candidate soak, go public, v1.0.0

First the soak (an agent command), then the manual go-public checklist (you).

```text
Read AGENTS.md, docs/adr/0010-open-source.md, docs/open-source-tracker.md
and prompts/07-phases-5-to-9-outline.md (the scope notes at the top win over
anything older).

Start from an up-to-date main (git switch main && git pull --ff-only), then
create the branch below.

RULES FOR EVERY STAGE
- OFFLINE-FIRST: the app needs no account and Notebarn runs no servers for
  it. Every non-AI feature keeps working with the network off.
- Notebarn is going public and open source. Write every line as if a
  stranger will read the whole repo and its full git history. No secrets,
  keys, private hostnames or personal data in code, tests, fixtures, docs or
  commit messages.
- NOTHING IS PAID. No accounts, no sign-in, no billing, no plans, no
  upgrade prompts, no hosted AI. AI is bring-your-own-key (BYOK) only: the
  user's own key, stored in the OS keychain, talking directly to the
  provider they chose.
- Follow the stage's requirements exactly. Do not weaken or silently drop
  any of them. Anything you think should change goes under "Proposed
  changes for founder decision" in your report.

After EACH numbered requirement:
- run lint, typecheck and the relevant tests,
- update docs/open-source-tracker.md with evidence (test output, measured
  numbers, or a dated manual record: who, which OS),
- commit with Conventional Commits.
A tracker row is Verified only if the evidence names a passing test or a
dated manual record.

If any acceptance criterion fails, STOP and report what failed and why. Do
not continue and do not mark it Verified.

At the end:
- run the full test suite and the benchmarks relevant to this stage and
  paste the numbers,
- list new dependencies (name, license, why) and any new network calls,
- push the branch, open ONE pull request with the tracker diff and the test
  results in the description (GitHub Actions billing is blocked until
  2026-12-11, so local results go in the PR description), print the PR link,
  do not merge,
- finish with the "Try it yourself" list for me.

TRACK: open source
STAGE: Stage O9 (soak and release candidate)
BRANCH: phase-9/release-candidate

GOAL
Prove the release candidate is safe to publish. Do not make the repository
public and do not tag v1.0.0 in this step.

REQUIREMENTS
1. Build release candidate v1.0.0-rc.1 locally (or in CI if available) from
   main and install it on a clean macOS and a clean Windows profile.
2. Run the full end-to-end script in docs/qa/rc-checklist.md (create it
   from the Phase 9 outline: install, onboarding, create library, import
   Zotero, import PDFs, read, highlight, write, cite, export, backup,
   restore, export/import round trip, verify references, discovery and
   follow, BYOK AI with the network on and off, update from rc to a test rc.2,
   uninstall).
   Record who ran each row, which OS, and the result.
3. Run the final gates: gitleaks (tree and the history to be published),
   cargo audit, pnpm audit, license check, clean-clone test, performance
   gates, accessibility audit. Paste outputs.
4. Write CHANGELOG.md for v1.0.0 and release notes with known limitations
   and the list of help-wanted features.
5. Write docs/launch-day.md: exact order of actions (flip repository public,
   create starter issues from .github/starter-issues/, publish the
   release, enable GitHub Discussions, enable Dependabot, secret scanning
   and push protection, deploy the site, announce), a rollback plan, and
   who monitors issues and security reports in the first 48 hours.
6. List every unresolved item as Blocker, Should fix, or Known limitation.
   Any Blocker means stop and report.

ACCEPTANCE
- Zero Blockers, or the stage reports them and stops.
- All rc-checklist rows are filled with real evidence.
- The final-gates outputs are in the PR description.
```

**Try it yourself, then merge:** run two rows of the checklist yourself on each OS and read the Blocker list. If any Blocker remains, fix it before going on.

**Go-public checklist (you, not the agent), in this order:**

1. Confirm every secret from `docs/secret-scan-report.md` is rotated.
2. Make the repository public (or push the fresh-history repository). Turn on Dependabot, secret scanning and push protection first thing.
3. Create the starter issues from `.github/starter-issues/`.
4. Tell the agent `tag it`, which creates `v1.0.0` and the GitHub Release with signed installers.
5. Deploy the site with the download button.
6. Announce: r/SideProject first, then r/PKMS and r/Zotero a few days apart, using the drafts from earlier. Lead with "free, offline, open source" and link the repo. Be online for the first few hours.
7. Complete `docs/infra-teardown.md` if you haven't, so nothing paid or unused keeps running.

---

## Step 3: Wrap-up command

```text
Read AGENTS.md, docs/open-source-tracker.md and docs/adr/0010-open-source.md.

GOAL
Close the open-source track. Do not build features.

REQUIREMENTS
1. Check every tracker row. Any row not Verified or Descoped is listed with
   what is missing.
2. Update README.md, docs/04-roadmap.md and docs/post-launch.md (LaTeX, add-ins, passage-support check, systematic review,
   email digests, translations) so they describe reality.
3. Archive the superseded prompt files with a banner, do not delete them.
4. Write docs/retrospective-open-source.md: what was verified, what was
   descoped and why, open risks, the first 30 days plan (issue triage,
   security inbox, release cadence).
5. Print the final checklist for tagging v1.0.0.

BRANCH: docs/open-source-wrap-up
COMMIT: docs: close open-source track
Push the branch, print the PR link, do not merge.
When I say "tag it", merge is already done: create the annotated tag
v1.0.0 on main and the GitHub Release from CHANGELOG.md, and print the
release URL.
```

## If something goes wrong

- **The agent finds a secret in history.** Rotate it first, then decide between publishing the history and a fresh history. Never print the secret in chat.
- **A dependency forces a license you don't like.** Ask the agent in the O0 chat to list replacements, or accept the license it forces.
- **A stage fails an acceptance criterion.** Stop. Paste the agent's failure report into a new chat with the stage command and ask for a fix on the same branch.
- **Signing isn't ready by launch.** Ship with clear SmartScreen and Gatekeeper instructions and say so honestly on the download page. Fix it in v1.0.1.
- **Time is short.** Cut in this order: O5 localisation extraction, O3 exports beyond DOCX and PDF, O2 follows. Never cut O4, O6 or the soak.
