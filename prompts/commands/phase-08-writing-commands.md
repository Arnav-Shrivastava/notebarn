# Phase 8: Writing and citations (v0.9.0-writing): ready-to-paste commands

> **Superseded on 2026-12-09 (`docs/adr/0010-open-source.md`).** The remaining work is in `prompts/commands/open-source-track-commands.md` (stages O1 to O9). Do not run this file.

Every command below is already filled in. Copy a block exactly as shown, paste it into a **new agent chat** (Planning mode, strongest model), and don't edit it.

## Before you start (you do these)

- Phase 7 is merged and tagged `v0.8.0-integrity`.
- You have a real 60-page document or thesis draft (or the agent generates a test one) for the export test.

**Founder gate: after stage D, read the spike report and decide in writing which add-ins to build. Start any marketplace paperwork the same week so reviews do not block launch.**

## Order of work

1. **Step 1: Reconcile** (or re-scope). Paste the command, read the audit and the "Proposed changes" list, answer any questions, then merge the PR.
2. **Step 2: Stages**, one at a time, in order. After each stage do its "Try it yourself" list, then merge the PR.
3. **Step 3: Wrap-up.** Paste the wrap-up command, merge, then say `tag it`.

| Stage | What it builds | Sub-prompts |
|---|---|---|
| A | Citation engine | 8.1 |
| B | Manuscript mode and exports | 8.2 + 8.3 |
| C | LaTeX mode, Git and Overleaf sync | 8.4 + 8.5 |
| D | Spike S6: add-in bridge feasibility | 8.6 |
| E | Word and Google Docs add-ins (conditional) | 8.7 + 8.8 |
| F | Reference-list checker, exit checks | 8.9 |

---

## Step 1: Reconcile command

```text
Read AGENTS.md, docs/02-tech-stack.md, docs/03-design-system.md,
docs/04-roadmap.md, docs/pricing.md, docs/spikes/SUMMARY.md, the audit and
tracker files of earlier phases (docs/phase-*-audit.md,
docs/phase-*-tracker.md), and the SOURCE below.

PHASE: 8 (Writing and citations)
SOURCE: prompts/07-phases-5-to-9-outline.md, section "Phase 8: Writing and citations"
OUTPUT PROMPTS FILE: prompts/10-phase-8-writing-citations.md
AUDIT FILE: docs/phase-8-audit.md
TRACKER FILE: docs/phase-8-tracker.md

GOAL
Reconcile Phase 8 with the code that actually exists. Do not build anything.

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
   Also read docs/spikes/ for the S4 (Tectonic) decision and list what the
   Phase 3 CitationFormatter is used by, so replacing it is a measured change.
   For stage D, write the spike plan as a numbered experiment list with a
   pass or fail condition for each, so the founder decision is evidence-based.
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
A: 8.1   B: 8.2 + 8.3   C: 8.4 + 8.5   D: 8.6 (spike S6, no product code)   E: 8.7 + 8.8 (only what S6 approves)   F: 8.9 + exit checks

BRANCH: docs/phase-8-reconcile
COMMIT: docs(prompts): reconcile phase 8 prompts with codebase
Push the branch, print the PR link, do not merge.
```

After the PR: open the audit and the "Proposed changes" list. If something looks wrong, reply to the agent before merging.

---

## Step 2: Stage commands

### Stage A: Citation engine

```text
PHASE: 8
STAGE: A
PROMPTS FILE: prompts/10-phase-8-writing-citations.md
BRANCH: phase-8/stage-a

Read AGENTS.md, docs/phase-8-audit.md, docs/phase-8-tracker.md and
Stage A in the prompts file (8.1).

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

**Try it yourself, then merge:** Switch a page with 30 citations between APA, MLA, Chicago, IEEE and Vancouver. Import a custom style. Compare five bibliographies against a trusted reference by hand.

### Stage B: Manuscript mode and exports

```text
PHASE: 8
STAGE: B
PROMPTS FILE: prompts/10-phase-8-writing-citations.md
BRANCH: phase-8/stage-b

Read AGENTS.md, docs/phase-8-audit.md, docs/phase-8-tracker.md and
Stage B in the prompts file (8.2 + 8.3).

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

**Try it yourself, then merge:** Write a short paper with figures and equations, export to Word, PDF, LaTeX, Markdown and HTML, open each. Then run the 60-page, 300-reference thesis test the stage defines.

### Stage C: LaTeX mode and Git or Overleaf sync

```text
PHASE: 8
STAGE: C
PROMPTS FILE: prompts/10-phase-8-writing-citations.md
BRANCH: phase-8/stage-c

Read AGENTS.md, docs/phase-8-audit.md, docs/phase-8-tracker.md and
Stage C in the prompts file (8.4 + 8.5).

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

**Try it yourself, then merge:** Compile a LaTeX project with the network off. Break a line on purpose and jump to it from the error panel. Push the project to a Git remote of yours and pull a change back.

### Stage D: Spike S6: add-in bridge feasibility (no product code)

```text
PHASE: 8
STAGE: D
PROMPTS FILE: prompts/10-phase-8-writing-citations.md
BRANCH: phase-8/stage-d

Read AGENTS.md, docs/phase-8-audit.md, docs/phase-8-tracker.md and
Stage D in the prompts file (8.6).

Start from an up-to-date main (git switch main && git pull --ff-only),
then create the branch above. Run the stage's sub-prompts in order.

STAGE-SPECIFIC RULES
This stage produces a spike report and throwaway code in spikes/ only. No product code, no new dependencies in apps/ or packages/. Do not start any store submission.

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

**Try it yourself, then merge:** Read docs/spikes/addin-bridge.md. For each of Word on Windows, Word on Mac, Word on the web and Google Docs it says go, no-go or partial-go with evidence. Then **decide** which of stage E's items to build now and tell the agent. Start any marketplace paperwork this week.

### Stage E: Word add-in and Google Docs add-on (only what S6 approved)

```text
PHASE: 8
STAGE: E
PROMPTS FILE: prompts/10-phase-8-writing-citations.md
BRANCH: phase-8/stage-e

Read AGENTS.md, docs/phase-8-audit.md, docs/phase-8-tracker.md and
Stage E in the prompts file (8.7 + 8.8).

Start from an up-to-date main (git switch main && git pull --ff-only),
then create the branch above. Run the stage's sub-prompts in order.

STAGE-SPECIFIC RULES
SECRETS: if you need a key, token, account value or certificate, stop and
tell me exactly what to set and where. Never ask me to paste it into this
chat. Use placeholder environment variables and keep .env.example /
.dev.vars.example up to date.
Build ONLY the items the founder approved after S6. State in the PR which items were built and which were not. Do not submit anything to a store without my written go-ahead.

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

**Try it yourself, then merge:** On a clean machine install the add-in the way a user would, insert citations, change style, refresh the bibliography, and close and reopen the document. Do the same in each approved host.

### Stage F: Reference-list checker and exit checks

```text
PHASE: 8
STAGE: F
PROMPTS FILE: prompts/10-phase-8-writing-citations.md
BRANCH: phase-8/stage-f

Read AGENTS.md, docs/phase-8-audit.md, docs/phase-8-tracker.md and
Stage F in the prompts file (8.9).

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

**Try it yourself, then merge:** Run the checker on a real draft. Re-run the thesis export test and compile test and read the numbers.


---

## Step 3: Wrap-up command

```text
Read AGENTS.md, docs/04-roadmap.md, docs/phase-8-tracker.md and the git log.

BRANCH: phase-8/wrap-up (from an up-to-date main)

TASKS
1. Verify every tracker item is Verified, Descoped, or explicitly deferred
   with a reason and an owner. List anything not Verified.
2. Update docs/04-roadmap.md (status board, completion date; re-estimate the
   next two phases based on how this phase went), the START-HERE.md status
   table, and CHANGELOG.md.
3. Write docs/phase-8-retro.md: what went well, what broke, surprises,
   and the top three risks for Phase 9 (Launch).
   Add a section listing every add-in item built or not built, with the reason,
   and the status of any marketplace submission.
4. Commit: docs: mark phase 8 complete and add retro. Push, print the PR
   link, do not merge.

After I merge, when I say "tag it":
  git tag -a v0.9.0-writing -m "Phase 8: writing and citations"
  git push origin v0.9.0-writing
and create the GitHub release if gh is available.
```


---

## If something goes wrong

Use the recovery commands in `prompts/RUNBOOK-phases-3-to-10.md`, section 5 (failed criterion, "prove it", confused agent, crashed run, red CI, merge conflict, skipped requirement).
