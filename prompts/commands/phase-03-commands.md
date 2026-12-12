# Phase 3 — Editor and databases: ready-to-paste commands

Every command below is already filled in. Copy a block exactly as shown, paste it into a **new agent chat** (Planning mode, strongest model), and don't edit it.

## Before you start (you do these)

- Phase 2 is merged, `tools/phase2-exit-check.md` has real results (not blanks), and `v0.3.0-library` is tagged.
- Your Zotero import has been tested on a real library.
- The runbook file is merged into your repo.

**Founder gate after Phase 3: write down your interview results (see docs/04-roadmap.md) before starting Phase 4.**

## Order of work

1. **Step 1: Reconcile.** Paste the command, read the audit and the "Proposed changes" list, answer any questions, then merge the PR.
2. **Step 2: Stages A, B, C, D, E**, one at a time, in order. After each stage, do its "Try it yourself" list, then merge the PR.
3. **Step 3: Wrap-up.** Paste the wrap-up command, merge, then tag.

| Stage | What it builds | Sub-prompts |
|---|---|---|
| A | Page model and block editor core | 3.1 + 3.2 |
| B | Research blocks, links, backlinks and graph | 3.3 + 3.4 |
| C | Database engine and views | 3.5 + 3.6 |
| D | Library rebuilt on the database engine (backup first) | 3.7 |
| E | Workflow databases, templates, importers and exit checks | 3.8 + 3.9 |

---

## Step 1 — Reconcile command

```text
Read AGENTS.md, docs/02-tech-stack.md, docs/03-design-system.md,
docs/04-roadmap.md, docs/spikes/SUMMARY.md, the audit and tracker files
of earlier phases (docs/phase-*-audit.md, docs/phase-*-tracker.md) if they
exist, and the SOURCE below.

PHASE: 3 (Editor and databases)
SOURCE: prompts/03-phase-3-editor-databases.md (the existing Phase 3 prompts)
OUTPUT PROMPTS FILE: prompts/03-phase-3-editor-databases.md (rewrite in place)
AUDIT FILE: docs/phase-3-audit.md
TRACKER FILE: docs/phase-3-tracker.md

GOAL
Reconcile Phase 3 with the code that actually exists. Do not build anything.

STEPS
1. Audit the repo and save docs/phase-3-audit.md: migrations and tables,
   IPC commands, components in packages/ui, features built in earlier
   phases, dependency list with licenses, CI workflows, open TODOs. Also check how the Phase 2 library tables and saved views are stored today.
2. For every item in the SOURCE, list contradictions with the code (names,
   migration numbers, things that already exist, dependencies already
   present) and anything the item assumes that is missing.
3. List risks and founder-only prerequisites (accounts, keys,
   certificates, legal, test data) that must exist before each stage. Propose the migration plan for turning the Phase 2 library into a built-in database (prompt 3.7), keeping the reference tables as the source of truth, and list its risks.
4. Write the OUTPUT PROMPTS FILE in the same format as
   prompts/03-phase-3-editor-databases.md (goal, branch, requirements,
   commits, acceptance), grouped into the stages listed below. Label each
   group with the heading "Stage A", "Stage B", and so on.
   Correct every contradiction and keep every acceptance criterion. Add a
   "Pause and verify" checklist after each sub-prompt and a "Try it
   yourself" list after each stage.
5. Create the TRACKER FILE: a checklist of every requirement and
   acceptance criterion with status (Not started / In progress /
   Verified) and an evidence column.
6. Do not weaken any requirement. Anything you think should change goes
   under "Proposed changes for founder decision".

STAGES
A: 3.1 + 3.2   B: 3.3 + 3.4   C: 3.5 + 3.6   D: 3.7   E: 3.8 + 3.9

BRANCH: docs/phase-3-reconcile
COMMIT: docs(prompts): reconcile phase 3 prompts with codebase
Push the branch, print the PR link, do not merge.
```

After the PR: open `docs/phase-3-audit.md` and the "Proposed changes for founder decision" list. If something looks wrong, reply to the agent before merging.

---

## Step 2 — Stage commands

### Stage A — Page model and block editor core

```text
PHASE: 3
STAGE: A
PROMPTS FILE: prompts/03-phase-3-editor-databases.md
BRANCH: phase-3/stage-a

Read AGENTS.md, docs/phase-3-audit.md, docs/phase-3-tracker.md and
Stage A in the prompts file (3.1 + 3.2).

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

**Try it yourself, then merge:** Create a page, type about 2,000 words, force-close the app from Task Manager, reopen: at most 1 second lost. Build headings, a list, a table and a callout with the slash menu only. Do a full flow using only the keyboard.

### Stage B — Research blocks, links, backlinks and graph

```text
PHASE: 3
STAGE: B
PROMPTS FILE: prompts/03-phase-3-editor-databases.md
BRANCH: phase-3/stage-b

Read AGENTS.md, docs/phase-3-audit.md, docs/phase-3-tracker.md and
Stage B in the prompts file (3.3 + 3.4).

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

**Try it yourself, then merge:** Insert `@` citations from your Zotero import, change the citation style, delete a source item and check the "missing reference" state. Rename a page and check that links and backlinks update.

### Stage C — Database engine and views

```text
PHASE: 3
STAGE: C
PROMPTS FILE: prompts/03-phase-3-editor-databases.md
BRANCH: phase-3/stage-c

Read AGENTS.md, docs/phase-3-audit.md, docs/phase-3-tracker.md and
Stage C in the prompts file (3.5 + 3.6).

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

**Try it yourself, then merge:** Create an "Experiments" database with a relation to References and a rollup. Flip it through every view. Seed 10,000 rows and scroll.

### Stage D — Library rebuilt on the database engine

**Backup first.** Run the app's full library backup, then in a terminal:

```bash
git switch main && git pull --ff-only
git tag pre-phase-3-stage-d
git push origin pre-phase-3-stage-d
```

```text
PHASE: 3
STAGE: D
PROMPTS FILE: prompts/03-phase-3-editor-databases.md
BRANCH: phase-3/stage-d

Read AGENTS.md, docs/phase-3-audit.md, docs/phase-3-tracker.md and
Stage D in the prompts file (3.7).

Start from an up-to-date main (git switch main && git pull --ff-only),
then create the branch above. Run the stage's sub-prompts in order.

STAGE-SPECIFIC RULES
This stage changes how existing library data is read. Before writing code,
confirm the migration plan from the audit file. Make no destructive change
to the reference tables, and write a test that proves reference data is
identical before and after the change.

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

**Try it yourself, then merge:** Repeat your whole Phase 2 checklist. Add a custom property to References. Scroll 20,000 seeded rows. Run a full library backup and restore.

### Stage E — Workflow databases, templates, importers and exit checks

```text
PHASE: 3
STAGE: E
PROMPTS FILE: prompts/03-phase-3-editor-databases.md
BRANCH: phase-3/stage-e

Read AGENTS.md, docs/phase-3-audit.md, docs/phase-3-tracker.md and
Stage E in the prompts file (3.8 + 3.9).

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

**Try it yourself, then merge:** Go through onboarding as a new user. Import an Obsidian vault or Notion export if you have one. Fill `tools/phase3-exit-check.md`. Have two real students try the app.

---

## Step 3 — Wrap-up command

```text
Read AGENTS.md, docs/04-roadmap.md, docs/phase-3-tracker.md and the git log.

BRANCH: phase-3/wrap-up (from an up-to-date main)

TASKS
1. Verify every tracker item is Verified or explicitly deferred with a
   reason and an owner. List anything not Verified.
2. Update docs/04-roadmap.md (status board, completion date; re-estimate the next two phases based on how this phase went),
   the START-HERE.md status table, and CHANGELOG.md.
3. Write docs/phase-3-retro.md: what went well, what broke, surprises,
   and the top three risks for Phase 4 (Canvas) and Phase 5 (Accounts and billing).
4. Commit: docs: mark phase 3 complete and add retro. Push, print the PR
   link, do not merge.

After I merge, when I say "tag it":
  git tag -a v0.4.0-editor -m "Phase 3: editor and databases"
  git push origin v0.4.0-editor
and create the GitHub release if gh is available.
```

When it says the PR is ready: merge it, then reply `tag it`.

---

## If something goes wrong

Use the recovery commands in `prompts/RUNBOOK-phases-3-to-10.md`, section 5 (failed criterion, "prove it", confused agent, crashed run, red CI, merge conflict, skipped requirement).
