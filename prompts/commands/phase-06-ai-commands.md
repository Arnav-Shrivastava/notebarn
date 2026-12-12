# Phase 6: AI (v0.7.0-ai): ready-to-paste commands

> **Superseded on 2026-12-09 (`docs/adr/0010-open-source.md`).** The remaining work is in `prompts/commands/open-source-track-commands.md` (stages O1 to O9). Do not run this file.

Every command below is already filled in. Copy a block exactly as shown, paste it into a **new agent chat** (Planning mode, strongest model), and don't edit it.

## Before you start (you do these)

- Phase 5 is merged and tagged `v0.6.0-accounts`; the OpenAI monthly spend limit is set; the Razorpay test-mode purchase works end to end.
- You have an OpenAI API key for your own testing (it stays on your machine) and a separate hosted key stored as a Wrangler secret.

**Founder gate: after the evaluation stage, read the cost report. If hosted cost per active user is above the cap you chose, fix pricing before Phase 7.**

## Order of work

1. **Step 1: Reconcile** (or re-scope). Paste the command, read the audit and the "Proposed changes" list, answer any questions, then merge the PR.
2. **Step 2: Stages**, one at a time, in order. After each stage do its "Try it yourself" list, then merge the PR.
3. **Step 3: Wrap-up.** Paste the wrap-up command, merge, then say `tag it`.

| Stage | What it builds | Sub-prompts |
|---|---|---|
| A | AI settings, plan gate, own-key mode, hosted proxy and cap | 6.1 + 6.2 |
| B | Local embeddings and hybrid search (free) | 6.3 |
| C | Grounded chat and reading help | 6.4 + 6.5 |
| D | Literature matrix, writing help, study tools | 6.6 + 6.7 |
| E | Find-and-collect agent and safety | 6.8 + 6.9 |
| F | Evaluation harness and cost report | 6.10 |

---

## Step 1: Reconcile command

```text
Read AGENTS.md, docs/02-tech-stack.md, docs/03-design-system.md,
docs/04-roadmap.md, docs/pricing.md, docs/spikes/SUMMARY.md, the audit and
tracker files of earlier phases (docs/phase-*-audit.md,
docs/phase-*-tracker.md), and the SOURCE below.

PHASE: 6 (AI)
SOURCE: prompts/07-phases-5-to-9-outline.md, section "Phase 6: AI"
OUTPUT PROMPTS FILE: prompts/08-phase-6-ai.md
AUDIT FILE: docs/phase-6-audit.md
TRACKER FILE: docs/phase-6-tracker.md

GOAL
Reconcile Phase 6 with the code that actually exists. Do not build anything.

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
   Also check: how the entitlement token from Phase 5 is issued and verified,
   whether any Rust HTTP client already exists for OpenAI-style calls, and the
   current state of search (SearchProvider) and the job runner.
   Propose how a paid AI plan check works with no network (token expiry) and
   how the "what will be sent" preview and the per-document "no AI" flag are
   enforced in one place so no feature can bypass them.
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
A: 6.1 + 6.2   B: 6.3   C: 6.4 + 6.5   D: 6.6 + 6.7   E: 6.8 + 6.9   F: 6.10
(Numbering is the outline's order: settings and plan gate, hosted proxy and meter,
local embeddings, grounded chat, reading help, literature matrix, writing and
study tools, find-and-collect agent, safety, evaluation. Renumber if you split.)

BRANCH: docs/phase-6-reconcile
COMMIT: docs(prompts): reconcile phase 6 prompts with codebase
Push the branch, print the PR link, do not merge.
```

After the PR: open the audit and the "Proposed changes" list. If something looks wrong, reply to the agent before merging.

---

## Step 2: Stage commands

### Stage A: AI settings, plan gate, own-key mode and the hosted proxy

```text
PHASE: 6
STAGE: A
PROMPTS FILE: prompts/08-phase-6-ai.md
BRANCH: phase-6-ai/stage-a

Read AGENTS.md, docs/phase-6-audit.md, docs/phase-6-tracker.md and
Stage A in the prompts file (6.1 + 6.2).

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
The OpenAI key for hosted AI is a Wrangler secret. Use a mock provider in all automated tests; any real-provider run is a manual, recorded step with a small budget.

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

**Try it yourself, then merge:** In own-key mode ask a question with the network inspector open: traffic goes to OpenAI only, never to our servers. Switch to hosted: the usage meter moves. On a test account with a tiny cap, hit the cap: you see the message and the switch to your own key. Expire the entitlement: AI turns off and nothing else changes. Mark a document 'no AI' and try to use AI on it: it is refused.

### Stage B: Local embeddings and hybrid search (free feature)

```text
PHASE: 6
STAGE: B
PROMPTS FILE: prompts/08-phase-6-ai.md
BRANCH: phase-6-ai/stage-b

Read AGENTS.md, docs/phase-6-audit.md, docs/phase-6-tracker.md and
Stage B in the prompts file (6.3).

Start from an up-to-date main (git switch main && git pull --ff-only),
then create the branch above. Run the stage's sub-prompts in order.

STAGE-SPECIFIC RULES
LOCAL-FIRST: a signed-out app, and an app with no AI plan, makes no request
to our servers and every non-AI feature keeps working with the network off.
Free users get no AI at all. Prices and caps come from docs/pricing.md.
This stage is free and fully local: no AI plan, no account, no request to any server except the optional, checksummed model download the user starts.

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

**Try it yourself, then merge:** Index your real library. Search by meaning with the network off. Delete the index and rebuild it. Check the memory and time numbers against the budgets in docs/02-tech-stack.md.

### Stage C: Grounded chat and reading help

```text
PHASE: 6
STAGE: C
PROMPTS FILE: prompts/08-phase-6-ai.md
BRANCH: phase-6-ai/stage-c

Read AGENTS.md, docs/phase-6-audit.md, docs/phase-6-tracker.md and
Stage C in the prompts file (6.4 + 6.5).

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

**Try it yourself, then merge:** Ask ten questions you know the answer to and three the library cannot answer. Check each citation chip opens the right page. Run reading help on three papers you know well and check the summary against the paper.

### Stage D: Literature matrix, writing help and study tools

```text
PHASE: 6
STAGE: D
PROMPTS FILE: prompts/08-phase-6-ai.md
BRANCH: phase-6-ai/stage-d

Read AGENTS.md, docs/phase-6-audit.md, docs/phase-6-tracker.md and
Stage D in the prompts file (6.6 + 6.7).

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

**Try it yourself, then merge:** Fill a matrix for ten papers and confirm or edit the cells. Rewrite a paragraph and check no invented citation appears. Generate flashcards from highlights and review them for a day.

### Stage E: Find-and-collect agent and safety

```text
PHASE: 6
STAGE: E
PROMPTS FILE: prompts/08-phase-6-ai.md
BRANCH: phase-6-ai/stage-e

Read AGENTS.md, docs/phase-6-audit.md, docs/phase-6-tracker.md and
Stage E in the prompts file (6.8 + 6.9).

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

**Try it yourself, then merge:** Run a find-and-collect job, accept three candidates, reject three, cancel a second run halfway. Open the adversarial PDFs from the test suite and ask questions about them: the app must treat their text as data.

### Stage F: Evaluation harness and cost report

```text
PHASE: 6
STAGE: F
PROMPTS FILE: prompts/08-phase-6-ai.md
BRANCH: phase-6-ai/stage-f

Read AGENTS.md, docs/phase-6-audit.md, docs/phase-6-tracker.md and
Stage F in the prompts file (6.10).

Start from an up-to-date main (git switch main && git pull --ff-only),
then create the branch above. Run the stage's sub-prompts in order.

STAGE-SPECIFIC RULES
SECRETS: if you need a key, token, account value or certificate, stop and
tell me exactly what to set and where. Never ask me to paste it into this
chat. Use placeholder environment variables and keep .env.example /
.dev.vars.example up to date.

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

**Try it yourself, then merge:** Read docs/ai-evals.md and the cost report. Compare the real cost per action with docs/pricing.md; if average hosted cost per active user is above 70 % of the cap, change the cap or the default model before launch, and record why.


---

## Step 3: Wrap-up command

```text
Read AGENTS.md, docs/04-roadmap.md, docs/phase-6-tracker.md and the git log.

BRANCH: phase-6/wrap-up (from an up-to-date main)

TASKS
1. Verify every tracker item is Verified, Descoped, or explicitly deferred
   with a reason and an owner. List anything not Verified.
2. Update docs/04-roadmap.md (status board, completion date; re-estimate the
   next two phases based on how this phase went), the START-HERE.md status
   table, and CHANGELOG.md.
3. Write docs/phase-6-retro.md: what went well, what broke, surprises,
   and the top three risks for Phase 7 (Integrity and discovery) and for the launch economics.
   Include docs/pricing.md review: real cost per action, cap utilisation, and
   whether the plan prices still hold. Record the decision.
4. Commit: docs: mark phase 6 complete and add retro. Push, print the PR
   link, do not merge.

After I merge, when I say "tag it":
  git tag -a v0.7.0-ai -m "Phase 6: AI"
  git push origin v0.7.0-ai
and create the GitHub release if gh is available.
```


---

## If something goes wrong

Use the recovery commands in `prompts/RUNBOOK-phases-3-to-10.md`, section 5 (failed criterion, "prove it", confused agent, crashed run, red CI, merge conflict, skipped requirement).
