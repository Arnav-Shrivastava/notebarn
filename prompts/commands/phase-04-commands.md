# Phase 4 — Canvas: ready-to-paste commands

Every command below is already filled in. Copy a block exactly as shown, paste it into a **new agent chat** (Planning mode, strongest model), and don't edit it.

## Before you start (you do these)

- Phase 3 is merged and `v0.4.0-editor` is tagged.
- The canvas spike (S1) has a recorded decision in `docs/spikes/SUMMARY.md`.

## Order of work

1. **Step 1: Reconcile.** Paste the command, read the audit and the "Proposed changes" list, answer any questions, then merge the PR.
2. **Step 2: Stages A, B, C**, one at a time, in order. After each stage, do its "Try it yourself" list, then merge the PR.
3. **Step 3: Wrap-up.** Paste the wrap-up command, merge, then tag.

| Stage | What it builds | Sub-prompts |
|---|---|---|
| A | Canvas data model and rendering engine | items 1-2 of the Phase 4 outline |
| B | Interactions, and highlights/references/pages into the canvas | items 3-4 |
| C | Sections, auto-layout, multiple views, export and presentation mode | items 5-8 |

---

## Step 1 — Reconcile command

```text
Read AGENTS.md, docs/02-tech-stack.md, docs/03-design-system.md,
docs/04-roadmap.md, docs/spikes/SUMMARY.md, the audit and tracker files
of earlier phases (docs/phase-*-audit.md, docs/phase-*-tracker.md) if they
exist, and the SOURCE below.

PHASE: 4 (Canvas)
SOURCE: prompts/04-phases-4-to-10.md, the section titled "Phase 4 — Canvas"
OUTPUT PROMPTS FILE: prompts/05-phase-4-canvas.md (new file)
AUDIT FILE: docs/phase-4-audit.md
TRACKER FILE: docs/phase-4-tracker.md

GOAL
Reconcile Phase 4 with the code that actually exists. Do not build anything.

STEPS
1. Audit the repo and save docs/phase-4-audit.md: migrations and tables,
   IPC commands, components in packages/ui, features built in earlier
   phases, dependency list with licenses, CI workflows, open TODOs. Use the canvas approach chosen in docs/spikes/SUMMARY.md (spike S1). If the summary leaves it open, stop and ask me.
2. For every item in the SOURCE, list contradictions with the code (names,
   migration numbers, things that already exist, dependencies already
   present) and anything the item assumes that is missing.
3. List risks and founder-only prerequisites (accounts, keys,
   certificates, legal, test data) that must exist before each stage.
4. Write the OUTPUT PROMPTS FILE in the same format as
   prompts/03-phase-3-editor-databases.md (goal, branch, requirements,
   commits, acceptance), grouped into the stages listed below. Label each
   group with the heading "Stage A", "Stage B", and so on. Number the sub-prompts 4.1, 4.2, and so on.
   Correct every contradiction and keep every acceptance criterion. Add a
   "Pause and verify" checklist after each sub-prompt and a "Try it
   yourself" list after each stage.
5. Create the TRACKER FILE: a checklist of every requirement and
   acceptance criterion with status (Not started / In progress /
   Verified) and an evidence column.
6. Do not weaken any requirement. Anything you think should change goes
   under "Proposed changes for founder decision".

STAGES
A: items 1-2 of the Phase 4 outline   B: items 3-4   C: items 5-8

BRANCH: docs/phase-4-reconcile
COMMIT: docs(prompts): reconcile phase 4 prompts with codebase
Push the branch, print the PR link, do not merge.
```

After the PR: open `docs/phase-4-audit.md` and the "Proposed changes for founder decision" list. If something looks wrong, reply to the agent before merging.

---

## Step 2 — Stage commands

### Stage A — Canvas data model and rendering engine

```text
PHASE: 4
STAGE: A
PROMPTS FILE: prompts/05-phase-4-canvas.md
BRANCH: phase-4/stage-a

Read AGENTS.md, docs/phase-4-audit.md, docs/phase-4-tracker.md and
Stage A in the prompts file (items 1-2 of the Phase 4 outline).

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

**Try it yourself, then merge:** Generate 5,000 cards, pan and zoom, and watch the frame rate. Reload and check the layout is identical.

### Stage B — Interactions, and highlights/references/pages into the canvas

```text
PHASE: 4
STAGE: B
PROMPTS FILE: prompts/05-phase-4-canvas.md
BRANCH: phase-4/stage-b

Read AGENTS.md, docs/phase-4-audit.md, docs/phase-4-tracker.md and
Stage B in the prompts file (items 3-4).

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

**Try it yourself, then merge:** Drag a highlight from the reader onto a canvas: one action creates a linked card. Click the card: the PDF opens at that page. Delete the highlight: the card shows "source missing" and is not deleted.

### Stage C — Sections, auto-layout, multiple views, export and presentation mode

```text
PHASE: 4
STAGE: C
PROMPTS FILE: prompts/05-phase-4-canvas.md
BRANCH: phase-4/stage-c

Read AGENTS.md, docs/phase-4-audit.md, docs/phase-4-tracker.md and
Stage C in the prompts file (items 5-8).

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

**Try it yourself, then merge:** Export PNG and PDF. Make a canvas from a collection. Accept and reject an auto-layout suggestion.

---

## Step 3 — Wrap-up command

```text
Read AGENTS.md, docs/04-roadmap.md, docs/phase-4-tracker.md and the git log.

BRANCH: phase-4/wrap-up (from an up-to-date main)

TASKS
1. Verify every tracker item is Verified or explicitly deferred with a
   reason and an owner. List anything not Verified.
2. Update docs/04-roadmap.md (status board, completion date; re-estimate the next two phases based on how this phase went),
   the START-HERE.md status table, and CHANGELOG.md.
3. Write docs/phase-4-retro.md: what went well, what broke, surprises,
   and the top three risks for Phase 5 (Accounts and billing).
4. Commit: docs: mark phase 4 complete and add retro. Push, print the PR
   link, do not merge.

After I merge, when I say "tag it":
  git tag -a v0.5.0-canvas -m "Phase 4: canvas"
  git push origin v0.5.0-canvas
and create the GitHub release if gh is available.
```

When it says the PR is ready: merge it, then reply `tag it`.

---

## If something goes wrong

Use the recovery commands in `prompts/RUNBOOK-phases-3-to-10.md`, section 5 (failed criterion, "prove it", confused agent, crashed run, red CI, merge conflict, skipped requirement).
