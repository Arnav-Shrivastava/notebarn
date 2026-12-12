# Phase 7: Integrity and discovery (v0.8.0-integrity): ready-to-paste commands

> **Superseded on 2026-12-09 (`docs/adr/0010-open-source.md`).** The remaining work is in `prompts/commands/open-source-track-commands.md` (stages O1 to O9). Do not run this file.

Every command below is already filled in. Copy a block exactly as shown, paste it into a **new agent chat** (Planning mode, strongest model), and don't edit it.

## Before you start (you do these)

- Phase 6 is merged and tagged `v0.7.0-ai`.
- You have made a small labelled set of real, altered and invented citations (the agent can help you build it in stage F, but the real examples should be yours).

## Order of work

1. **Step 1: Reconcile** (or re-scope). Paste the command, read the audit and the "Proposed changes" list, answer any questions, then merge the PR.
2. **Step 2: Stages**, one at a time, in the run order below (**A, B, C, D, F, E**). After each stage do its "Try it yourself" list, then merge the PR. Stage F runs before Stage E (founder decision, 2026-12-04): after F you say "build 7.8 now" or "move 7.8 to v1.1" (F-36).
3. **Step 3: Wrap-up.** Paste the wrap-up command, merge, then say `tag it`.

| Stage | What it builds | Sub-prompts |
|---|---|---|
| A | Reference verification, retraction monitoring | 7.1 + 7.2 |
| B | Source-quality hints, pre-submission checklist | 7.3 + 7.4 |
| C | Discovery and in-app follows | 7.5 + 7.6 |
| D | Passage-support check (AI plan) | 7.7 |
| F (run before E) | Evaluation set and thresholds | 7.9 |
| E (run after F; can slip to v1.1) | Systematic review mode | 7.8 |

---

## Step 1: Reconcile command

```text
Read AGENTS.md, docs/02-tech-stack.md, docs/03-design-system.md,
docs/04-roadmap.md, docs/pricing.md, docs/spikes/SUMMARY.md, the audit and
tracker files of earlier phases (docs/phase-*-audit.md,
docs/phase-*-tracker.md), and the SOURCE below.

PHASE: 7 (Integrity and discovery)
SOURCE: prompts/07-phases-5-to-9-outline.md, section "Phase 7: Integrity and discovery"
OUTPUT PROMPTS FILE: prompts/09-phase-7-integrity-discovery.md
AUDIT FILE: docs/phase-7-audit.md
TRACKER FILE: docs/phase-7-tracker.md

GOAL
Reconcile Phase 7 with the code that actually exists. Do not build anything.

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
   Also list every third-party scholarly API the phase would call (Crossref,
   OpenAlex, PubMed, arXiv): terms of use, rate limits, whether
   an email or key is required, and exactly what each request would send. The
   user-visible Settings page must list these hosts.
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
A: 7.1 + 7.2   B: 7.3 + 7.4   C: 7.5 + 7.6   D: 7.7   F: 7.9   E: 7.8   (run order A, B, C, D, F, E)

BRANCH: docs/phase-7-reconcile
COMMIT: docs(prompts): reconcile phase 7 prompts with codebase
Push the branch, print the PR link, do not merge.
```

After the PR: open the audit and the "Proposed changes" list. If something looks wrong, reply to the agent before merging.

---

## Step 2: Stage commands

### Stage A: Reference verification and retraction monitoring

```text
PHASE: 7
STAGE: A
PROMPTS FILE: prompts/09-phase-7-integrity-discovery.md
BRANCH: phase-7/stage-a

Read AGENTS.md, docs/phase-7-audit.md, docs/phase-7-tracker.md and
Stage A in the prompts file (7.1 + 7.2).

Start from an up-to-date main (git switch main && git pull --ff-only),
then create the branch above. Run the stage's sub-prompts in order.

STAGE-SPECIFIC RULES
LOCAL-FIRST: a signed-out app, and an app with no AI plan, makes no request
to our servers and every non-AI feature keeps working with the network off.
Free users get no AI at all. Prices and caps come from docs/pricing.md.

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

**Try it yourself, then merge:** Verify a library that contains a few references you altered and two you invented. Check the statuses and the field diffs. Confirm no request is made until you turn the setting on.

### Stage B: Source-quality hints and pre-submission checklist

```text
PHASE: 7
STAGE: B
PROMPTS FILE: prompts/09-phase-7-integrity-discovery.md
BRANCH: phase-7/stage-b

Read AGENTS.md, docs/phase-7-audit.md, docs/phase-7-tracker.md and
Stage B in the prompts file (7.3 + 7.4).

Start from an up-to-date main (git switch main && git pull --ff-only),
then create the branch above. Run the stage's sub-prompts in order.

STAGE-SPECIFIC RULES
LOCAL-FIRST: a signed-out app, and an app with no AI plan, makes no request
to our servers and every non-AI feature keeps working with the network off.
Free users get no AI at all. Prices and caps come from docs/pricing.md.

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

**Try it yourself, then merge:** Run the checklist on a real draft of yours. Confirm every flag explains why and dismisses in one click.

### Stage C: Discovery and follows (in-app only)

```text
PHASE: 7
STAGE: C
PROMPTS FILE: prompts/09-phase-7-integrity-discovery.md
BRANCH: phase-7/stage-c

Read AGENTS.md, docs/phase-7-audit.md, docs/phase-7-tracker.md and
Stage C in the prompts file (7.5 + 7.6).

Start from an up-to-date main (git switch main && git pull --ff-only),
then create the branch above. Run the stage's sub-prompts in order.

STAGE-SPECIFIC RULES
LOCAL-FIRST: a signed-out app, and an app with no AI plan, makes no request
to our servers and every non-AI feature keeps working with the network off.
Free users get no AI at all. Prices and caps come from docs/pricing.md.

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

**Try it yourself, then merge:** Open a paper you know, explore its citations and references, expand from a seed, and follow an author. Reopen the app next day and read the feed. Confirm there is no email digest and that the UI says why.

### Stage D: Passage-support check (AI plan)

```text
PHASE: 7
STAGE: D
PROMPTS FILE: prompts/09-phase-7-integrity-discovery.md
BRANCH: phase-7/stage-d

Read AGENTS.md, docs/phase-7-audit.md, docs/phase-7-tracker.md and
Stage D in the prompts file (7.7).

Start from an up-to-date main (git switch main && git pull --ff-only),
then create the branch above. Run the stage's sub-prompts in order.

STAGE-SPECIFIC RULES
SECRETS: if you need a key, token, account value or certificate, stop and
tell me exactly what to set and where. Never ask me to paste it into this
chat. Use placeholder environment variables and keep .env.example /
.dev.vars.example up to date.
LOCAL-FIRST: a signed-out app, and an app with no AI plan, makes no request
to our servers and every non-AI feature keeps working with the network off.
Free users get no AI at all. Prices and caps come from docs/pricing.md.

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

**Try it yourself, then merge:** Run it on a draft with five citations you know are good and three you know are weak. Free user with no plan: the feature is off with a clear reason and nothing else changes.

### Stage E: Systematic review mode (run after Stage F; only if you said "build 7.8")

```text
PHASE: 7
STAGE: E
PROMPTS FILE: prompts/09-phase-7-integrity-discovery.md
BRANCH: phase-7/stage-e

Read AGENTS.md, docs/phase-7-audit.md, docs/phase-7-tracker.md and
Stage E in the prompts file (7.8).

Start from an up-to-date main (git switch main && git pull --ff-only),
then create the branch above. Run the stage's sub-prompts in order.

STAGE-SPECIFIC RULES
LOCAL-FIRST: a signed-out app, and an app with no AI plan, makes no request
to our servers and every non-AI feature keeps working with the network off.
Free users get no AI at all. Prices and caps come from docs/pricing.md.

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

**Try it yourself, then merge:** Import a small set of search results, deduplicate, screen 30 titles, include and exclude with reasons, generate the PRISMA diagram and export the included studies. If time is short, say so; this stage may move to v1.1.

### Stage F: Evaluation set and thresholds

```text
PHASE: 7
STAGE: F
PROMPTS FILE: prompts/09-phase-7-integrity-discovery.md
BRANCH: phase-7/stage-f

Read AGENTS.md, docs/phase-7-audit.md, docs/phase-7-tracker.md and
Stage F in the prompts file (7.9).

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

**Try it yourself, then merge:** Read docs/integrity-evals.md. Check which checks ship as beta and that the UI labels them.


---

## Step 3: Wrap-up command

```text
Read AGENTS.md, docs/04-roadmap.md, docs/phase-7-tracker.md and the git log.

BRANCH: phase-7/wrap-up (from an up-to-date main)

TASKS
1. Verify every tracker item is Verified, Descoped, or explicitly deferred
   with a reason and an owner. List anything not Verified.
2. Update docs/04-roadmap.md (status board, completion date; re-estimate the
   next two phases based on how this phase went), the START-HERE.md status
   table, and CHANGELOG.md.
3. Write docs/phase-7-retro.md: what went well, what broke, surprises,
   and the top three risks for Phase 8 (Writing and citations).
4. Commit: docs: mark phase 7 complete and add retro. Push, print the PR
   link, do not merge.

After I merge, when I say "tag it":
  git tag -a v0.8.0-integrity -m "Phase 7: integrity and discovery"
  git push origin v0.8.0-integrity
and create the GitHub release if gh is available.
```


---

## If something goes wrong

Use the recovery commands in `prompts/RUNBOOK-phases-3-to-10.md`, section 5 (failed criterion, "prove it", confused agent, crashed run, red CI, merge conflict, skipped requirement).
