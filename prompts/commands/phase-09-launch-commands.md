# Phase 9: Launch (v1.0.0): ready-to-paste commands

> **Superseded on 2026-12-09 (`docs/adr/0010-open-source.md`).** The remaining work is in `prompts/commands/open-source-track-commands.md` (stages O1 to O9). Do not run this file.

Every command below is already filled in. Copy a block exactly as shown, paste it into a **new agent chat** (Planning mode, strongest model), and don't edit it.

## Before you start (you do these)

- Phase 8 is merged and tagged `v0.9.0-writing`.
- Apple Developer Program enrolment started (approval takes days). Windows certificate route decided (see `docs/pricing.md`: check whether the CA issues to individuals).
- Razorpay account KYC prepared (PAN, bank account); legal pages will come from stage D.

**Founder gate: do not tag `v1.0.0` until the release-candidate checklist is clean and the legal pages are live.**

## Order of work

1. **Step 1: Reconcile** (or re-scope). Paste the command, read the audit and the "Proposed changes" list, answer any questions, then merge the PR.
2. **Step 2: Stages**, one at a time, in order. After each stage do its "Try it yourself" list, then merge the PR.
3. **Step 3: Wrap-up.** Paste the wrap-up command, merge, then say `tag it`.

| Stage | What it builds | Sub-prompts |
|---|---|---|
| A | Security, backups, restore, export and import (backup first) | 9.1 + 9.2 |
| B | Accessibility, performance, OS matrix, localisation | 9.3 |
| C | Signing, notarisation, updater | 9.4 |
| D | Legal pages and product polish | 9.5 + 9.6 |
| E | Release-candidate soak and launch | 9.7 + 9.8 |

---

## Step 1: Reconcile command

```text
Read AGENTS.md, docs/02-tech-stack.md, docs/03-design-system.md,
docs/04-roadmap.md, docs/pricing.md, docs/spikes/SUMMARY.md, the audit and
tracker files of earlier phases (docs/phase-*-audit.md,
docs/phase-*-tracker.md), and the SOURCE below.

PHASE: 9 (Launch)
SOURCE: prompts/07-phases-5-to-9-outline.md, section "Phase 9: Launch"
OUTPUT PROMPTS FILE: prompts/11-phase-9-launch.md
AUDIT FILE: docs/phase-9-audit.md
TRACKER FILE: docs/phase-9-tracker.md

GOAL
Reconcile Phase 9 with the code that actually exists. Do not build anything.

STEPS
1. Audit the repo and save the AUDIT FILE: migrations and tables, IPC
   commands, API routes, components in packages/ui, features built in
   earlier phases, dependency list with licenses, CI workflows, open TODOs,
   and anything the outline assumes that does not exist.
2. For every item in the SOURCE, list contradictions with the code (names,
   migration numbers, things that already exist, dependencies already
   present) and anything it assumes that is missing.
3. List risks and founder-only prerequisites (accounts, keys,
   certificates, legal, test data) that must exist before each stage.
   Also list every place the app, the website and the emails make a network
   request, and every third party that receives user data (OpenAI, Cloudflare,
   Razorpay, Google sign-in): this feeds the privacy policy, the subprocessor
   list and the AI data-handling statement. Check docs/release-signing.md and
   the state of the updater plugin (it was never installed).
4. Write the OUTPUT PROMPTS FILE in the same format as
   prompts/06-phase-5-accounts-billing.md or
   prompts/03-phase-3-editor-databases.md (goal, branch, requirements,
   commits, acceptance), grouped into the stages listed below. Label each
   group "Stage A", "Stage B", and so on. Correct every contradiction and
   keep every acceptance criterion. Add a "Pause and verify" checklist after
   each sub-prompt and a "Try it yourself" list after each stage.
5. Create the TRACKER FILE: every requirement and acceptance criterion with
   status (Not started / In progress / Verified / Descoped) and an evidence
   column. A row is Verified only if the evidence names a passing test or a
   dated manual record (who, which OS, which environment).
6. Do not weaken any requirement. Anything you think should change goes
   under "Proposed changes for founder decision".

STAGES
A: 9.1 + 9.2 (backup first)   B: 9.3   C: 9.4 (release engineering; founder certificate gate)   D: 9.5 + 9.6 (legal and product)   E: 9.7 + 9.8 (release-candidate soak and launch)

BRANCH: docs/phase-9-reconcile
COMMIT: docs(prompts): reconcile phase 9 prompts with codebase
Push the branch, print the PR link, do not merge.
```

After the PR: open the audit and the "Proposed changes" list. If something looks wrong, reply to the agent before merging.

---

## Step 2: Stage commands

### Stage A: Security and data safety (backups, restore, export and import)

**Backup first.** Run the app's full library backup, then in a terminal:

```bash
git switch main && git pull --ff-only
git tag pre-phase-9-stage-a
git push origin pre-phase-9-stage-a
```

```text
PHASE: 9
STAGE: A
PROMPTS FILE: prompts/11-phase-9-launch.md
BRANCH: phase-9/stage-a

Read AGENTS.md, docs/phase-9-audit.md, docs/phase-9-tracker.md and
Stage A in the prompts file (9.1 + 9.2).

Start from an up-to-date main (git switch main && git pull --ff-only),
then create the branch above. Run the stage's sub-prompts in order.

STAGE-SPECIFIC RULES
SECRETS: if you need a key, token, account value or certificate, stop and
tell me exactly what to set and where. Never ask me to paste it into this
chat. Use placeholder environment variables and keep .env.example /
.dev.vars.example up to date.
This stage touches how data is saved and restored. Confirm the plan from the audit first, make no destructive change, and write tests that prove library data is identical before and after.

After EACH sub-prompt:
- run its "Pause and verify" checklist,
- run lint, typecheck and tests,
- update the tracker with evidence (test output, measured numbers),
- commit with Conventional Commits.
Only then continue to the next sub-prompt.

If any acceptance criterion fails, STOP and report what failed and why.
Do not continue and do not mark it Verified.

At the end:
- run the full test suite and the performance benchmarks relevant to this
  stage, and paste the numbers,
- list new dependencies (license, why) and any new network calls,
- push the branch, open ONE pull request with the tracker diff in the
  description, print the PR link, do not merge,
- finish with the "Try it yourself" list for me.
```

**Try it yourself, then merge:** Run the migration fuzz on a copy of your library. Turn on automatic backups, delete something, restore from the backup. Export a workspace file and import it on a second computer or a fresh folder.

### Stage B: Quality: accessibility, performance, OS matrix, localisation

```text
PHASE: 9
STAGE: B
PROMPTS FILE: prompts/11-phase-9-launch.md
BRANCH: phase-9/stage-b

Read AGENTS.md, docs/phase-9-audit.md, docs/phase-9-tracker.md and
Stage B in the prompts file (9.3).

Start from an up-to-date main (git switch main && git pull --ff-only),
then create the branch above. Run the stage's sub-prompts in order.

After EACH sub-prompt:
- run its "Pause and verify" checklist,
- run lint, typecheck and tests,
- update the tracker with evidence (test output, measured numbers),
- commit with Conventional Commits.
Only then continue to the next sub-prompt.

If any acceptance criterion fails, STOP and report what failed and why.
Do not continue and do not mark it Verified.

At the end:
- run the full test suite and the performance benchmarks relevant to this
  stage, and paste the numbers,
- list new dependencies (license, why) and any new network calls,
- push the branch, open ONE pull request with the tracker diff in the
  description, print the PR link, do not merge,
- finish with the "Try it yourself" list for me.
```

**Try it yourself, then merge:** Read the accessibility report and try the app with a screen reader and keyboard only. Run the performance suite and compare against the budgets.

### Stage C: Release engineering: signing, notarisation, updater

```text
PHASE: 9
STAGE: C
PROMPTS FILE: prompts/11-phase-9-launch.md
BRANCH: phase-9/stage-c

Read AGENTS.md, docs/phase-9-audit.md, docs/phase-9-tracker.md and
Stage C in the prompts file (9.4).

Start from an up-to-date main (git switch main && git pull --ff-only),
then create the branch above. Run the stage's sub-prompts in order.

STAGE-SPECIFIC RULES
SECRETS: if you need a key, token, account value or certificate, stop and
tell me exactly what to set and where. Never ask me to paste it into this
chat. Use placeholder environment variables and keep .env.example /
.dev.vars.example up to date.
Certificates and keys: stop and tell me what to create and where to store it. Never print or commit a private key. Unsigned builds never enter the update manifest.

After EACH sub-prompt:
- run its "Pause and verify" checklist,
- run lint, typecheck and tests,
- update the tracker with evidence (test output, measured numbers),
- commit with Conventional Commits.
Only then continue to the next sub-prompt.

If any acceptance criterion fails, STOP and report what failed and why.
Do not continue and do not mark it Verified.

At the end:
- run the full test suite and the performance benchmarks relevant to this
  stage, and paste the numbers,
- list new dependencies (license, why) and any new network calls,
- push the branch, open ONE pull request with the tracker diff in the
  description, print the PR link, do not merge,
- finish with the "Try it yourself" list for me.
```

**Try it yourself, then merge:** Install the signed build on a fresh Windows and a fresh Mac with no OS warnings. Publish a test update at 0 %, then 100 %, update, then roll back. Tamper with a signature and see the app refuse.

### Stage D: Legal and product

```text
PHASE: 9
STAGE: D
PROMPTS FILE: prompts/11-phase-9-launch.md
BRANCH: phase-9/stage-d

Read AGENTS.md, docs/phase-9-audit.md, docs/phase-9-tracker.md and
Stage D in the prompts file (9.5 + 9.6).

Start from an up-to-date main (git switch main && git pull --ff-only),
then create the branch above. Run the stage's sub-prompts in order.

STAGE-SPECIFIC RULES
SECRETS: if you need a key, token, account value or certificate, stop and
tell me exactly what to set and where. Never ask me to paste it into this
chat. Use placeholder environment variables and keep .env.example /
.dev.vars.example up to date.
You are drafting from the real behaviour of the code, not from templates. You are not a lawyer; mark every legal document DRAFT FOR LAWYER REVIEW in the file. Razorpay stays in test mode in this stage.

After EACH sub-prompt:
- run its "Pause and verify" checklist,
- run lint, typecheck and tests,
- update the tracker with evidence (test output, measured numbers),
- commit with Conventional Commits.
Only then continue to the next sub-prompt.

If any acceptance criterion fails, STOP and report what failed and why.
Do not continue and do not mark it Verified.

At the end:
- run the full test suite and the performance benchmarks relevant to this
  stage, and paste the numbers,
- list new dependencies (license, why) and any new network calls,
- push the branch, open ONE pull request with the tracker diff in the
  description, print the PR link, do not merge,
- finish with the "Try it yourself" list for me.
```

**Try it yourself, then merge:** Read the drafts of the terms, privacy policy and refund policy against what the app actually does. Send them to your lawyer. Go through onboarding as a new user and as a returning one. Do not switch Razorpay to live until the legal pages are live and reviewed.

### Stage E: Release-candidate soak and launch

```text
PHASE: 9
STAGE: E
PROMPTS FILE: prompts/11-phase-9-launch.md
BRANCH: phase-9/stage-e

Read AGENTS.md, docs/phase-9-audit.md, docs/phase-9-tracker.md and
Stage E in the prompts file (9.7 + 9.8).

Start from an up-to-date main (git switch main && git pull --ff-only),
then create the branch above. Run the stage's sub-prompts in order.

STAGE-SPECIFIC RULES
SECRETS: if you need a key, token, account value or certificate, stop and
tell me exactly what to set and where. Never ask me to paste it into this
chat. Use placeholder environment variables and keep .env.example /
.dev.vars.example up to date.
Switching Razorpay to live keys is a separate, reviewed change that I will ask for explicitly. Do not do it in this stage unless I say so.

After EACH sub-prompt:
- run its "Pause and verify" checklist,
- run lint, typecheck and tests,
- update the tracker with evidence (test output, measured numbers),
- commit with Conventional Commits.
Only then continue to the next sub-prompt.

If any acceptance criterion fails, STOP and report what failed and why.
Do not continue and do not mark it Verified.

At the end:
- run the full test suite and the performance benchmarks relevant to this
  stage, and paste the numbers,
- list new dependencies (license, why) and any new network calls,
- push the branch, open ONE pull request with the tracker diff in the
  description, print the PR link, do not merge,
- finish with the "Try it yourself" list for me.
```

**Try it yourself, then merge:** Install the release candidate on clean machines (Windows 10, Windows 11, Intel Mac or VM if you have one, Apple-silicon Mac) and run the manual checklist. Use it as your only tool for a week. When the checklist is clean, hold the go or no-go with yourself in writing, then say `tag it`.


---

## Step 3: Wrap-up command

```text
Read AGENTS.md, docs/04-roadmap.md, docs/phase-9-tracker.md and the git log.

BRANCH: phase-9/wrap-up (from an up-to-date main)

TASKS
1. Verify every tracker item is Verified, Descoped, or explicitly deferred
   with a reason and an owner. List anything not Verified.
2. Update docs/04-roadmap.md (status board, completion date; re-estimate the
   next two phases based on how this phase went), the START-HERE.md status
   table, and CHANGELOG.md.
3. Write docs/phase-9-retro.md: what went well, what broke, surprises,
   and the top three risks for the first three months after launch.
   Include the go or no-go record, the list of known issues shipped with 1.0,
   and the first-month checklist: pricing review against docs/pricing.md, cap
   utilisation, support inbox, crash reports from the diagnostics bundle.
4. Commit: docs: mark phase 9 complete and add retro. Push, print the PR
   link, do not merge.

After I merge, when I say "tag it":
  git tag -a v1.0.0 -m "Notebarn 1.0"
  git push origin v1.0.0
and create the GitHub release if gh is available.
```


---

## If something goes wrong

Use the recovery commands in `prompts/RUNBOOK-phases-3-to-10.md`, section 5 (failed criterion, "prove it", confused agent, crashed run, red CI, merge conflict, skipped requirement).
