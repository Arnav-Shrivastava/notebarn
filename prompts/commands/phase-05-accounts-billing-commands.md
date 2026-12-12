# Phase 5: Accounts and billing (remaining work): ready-to-paste commands

> **Superseded on 2026-12-09 (`docs/adr/0010-open-source.md`).** The remaining work is in `prompts/commands/open-source-track-commands.md` (stages O1 to O9). Do not run this file.

Every command below is already filled in. Copy a block exactly as shown, paste it into a **new agent chat** (Planning mode, strongest model), and don't edit it.

## Before you start (you do these)

- Stage A (5.1 to 5.3) is merged, and the reset to Stage A is merged (`backup/before-reset` exists).
- You have merged `docs/pricing.md` and `prompts/07-phases-5-to-9-outline.md` into your repo (copy them from this pack, commit on a branch, merge), and run the **scope-update command** in `prompts/commands/scope-update-command.md`.
- Razorpay account exists in **test mode**; Cloudflare Access team exists (needed for stage F); you have an OpenAI account (needed to set the spend limit).

**Founder gate: Before Phase 6 starts, set a monthly spend limit in the OpenAI dashboard and write it in the Phase 5 tracker.**

## Order of work

1. **Step 1: Reconcile** (or re-scope). Paste the command, read the audit and the "Proposed changes" list, answer any questions, then merge the PR.
2. **Step 2: Stages**, one at a time, in order. After each stage do its "Try it yourself" list, then merge the PR.
3. **Step 3: Wrap-up.** Paste the wrap-up command, merge, then say `tag it`.

| Stage | What it builds | Sub-prompts |
|---|---|---|
| D | Account deletion and server data export | 5.9 |
| E | Billing for the AI plans (test mode), signed entitlement token | 5.11 |
| F | Admin with AI kill switch, operations, AI spend alarm | 5.13 + 5.14 |

---

## Step 1: Re-scope command (instead of reconcile)

```text
Read AGENTS.md, docs/pricing.md, docs/decisions/ (the no-online-sync ADR),
docs/phase-5-audit.md, docs/phase-5-tracker.md,
prompts/06-phase-5-accounts-billing.md and
prompts/07-phases-5-to-9-outline.md, section "Phase 5: Accounts and billing
(remaining work)".

PHASE: 5 (Accounts and billing; was "Sync, accounts, billing")
GOAL
Re-scope the remaining Phase 5 prompts to the new scope. Do not build anything
and do not touch code.

SCOPE DECISIONS
- The app is free and works fully offline with no account. AI is the only
  paid feature. Free users get no AI at all (no hosted allowance, no own-key
  use). Paid plans: AI Key (own OpenAI key), AI Plus (own key or hosted, hard
  monthly cap), AI Plus Student. Numbers: docs/pricing.md.
- No online sync, blob sync, encrypted workspaces, teams or collaboration.
- Razorpay in TEST mode only until the legal pages exist (Phase 9). GST
  invoices later; prices are gross; keep a nullable GSTIN field for later.
- Both macOS and Windows at launch. No university pilot.

STEPS
1. git mv prompts/06-phase-5-sync-accounts-billing.md
   prompts/06-phase-5-accounts-billing.md and fix every reference.
2. Leave 5.1, 5.2, 5.3 (Stage A, done) and their tracker rows untouched.
3. Mark 5.4 to 5.7 (already Descoped), 5.8 and 5.10 as Descoped (ADR), and
   5.12 as "Moved to Phase 9 (prompt 9.4)". Keep the rows so history stays
   readable.
4. Rewrite 5.9, 5.11, 5.13, 5.14 and 5.15 exactly as the outline describes
   (account deletion and server data export; billing for the AI plans with a
   signed offline-verifiable entitlement token; admin with the AI kill
   switch; operations with the AI spend alarm; exit check). Remove every
   sync, Durable Object, snapshot, blob, history, storage-quota and
   sync_enabled item. Where the entitlement table has columns the new model
   does not need, propose an additive D1 migration plan (never destructive).
5. Group the rewritten prompts into stages: D = 5.9, E = 5.11, F = 5.13 + 5.14.
   5.15 is the wrap-up. Keep the format of the existing prompts (goal,
   branch, requirements R1.., commits, acceptance A1.., Pause and verify,
   Try it yourself) and the existing "Conventions for every prompt" section,
   updated for the new scope (including: free app never calls our servers;
   AI needs a paid plan).
6. Update the tracker: new rows for rewritten prompts, Descoped or Moved rows
   with the reason, the traceability tables, the founder prerequisites table
   (add F-19 OpenAI account and monthly spend limit, F-20 entitlement signing
   key; mark F-5 R2 and Durable Object parts as no longer needed; F-9 uses
   docs/pricing.md; F-11 legal moves to Phase 9) and the summary counts.
7. Append a short "Scope change" note to docs/phase-5-audit.md.
8. Do not weaken any requirement that stays. Put questions and anything you
   would change under "Proposed changes for founder decision".

BRANCH: docs/phase-5-rescope
COMMIT: docs(prompts): rescope phase 5 to accounts and ai billing
Push the branch, print the PR link, do not merge.
```

After the PR: read `docs/phase-5-tracker.md` and the "Proposed changes" list. Merge when it matches the scope decisions above.

---

## Step 2: Stage commands

### Stage D: Account deletion and server data export

```text
PHASE: 5
STAGE: D
PROMPTS FILE: prompts/06-phase-5-accounts-billing.md
BRANCH: phase-5/stage-d

Read AGENTS.md, docs/phase-5-audit.md, docs/phase-5-tracker.md and
Stage D in the prompts file (5.9).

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

**Try it yourself, then merge:** On a staging test account request a data export and open the archive. Start a deletion with a shortened grace period, cancel it from the email link, then run it for real and check that your local library is still on your computer. Sign in on the desktop after deletion: it should say the account is gone and the library is untouched.

### Stage E: Billing for the AI plans (Razorpay test mode)

```text
PHASE: 5
STAGE: E
PROMPTS FILE: prompts/06-phase-5-accounts-billing.md
BRANCH: phase-5/stage-e

Read AGENTS.md, docs/phase-5-audit.md, docs/phase-5-tracker.md and
Stage E in the prompts file (5.11).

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
Razorpay TEST keys only. Never ask for or use live keys in this stage.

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

**Try it yourself, then merge:** In Razorpay test mode subscribe to AI Plus from the account page and see the desktop show the plan. Fail a renewal with Razorpay's test tools and read the banner. Cancel, then resume. Resend a webhook three times from the Razorpay dashboard: nothing changes. Turn the network off: the desktop still shows the plan until the token's expiry date. Expire the token on purpose: the plan shows as lapsed and every local feature still works.

### Stage F: Admin basics and operations

```text
PHASE: 5
STAGE: F
PROMPTS FILE: prompts/06-phase-5-accounts-billing.md
BRANCH: phase-5/stage-f

Read AGENTS.md, docs/phase-5-audit.md, docs/phase-5-tracker.md and
Stage F in the prompts file (5.13 + 5.14).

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

**Try it yourself, then merge:** Open the admin page through Cloudflare Access, look up your test account, grant a plan, flip the AI kill switch and read the audit log. Trigger a D1 backup on staging and restore it into a scratch database; write down the time it took. Trigger the AI spend alarm with a test threshold and confirm the email arrives. In the OpenAI dashboard, set the monthly spend limit now.


---

## Step 3: Wrap-up command

```text
Read AGENTS.md, docs/04-roadmap.md, docs/phase-5-tracker.md and the git log.

BRANCH: phase-5/wrap-up (from an up-to-date main)

TASKS
1. Verify every tracker item is Verified, Descoped, or explicitly deferred
   with a reason and an owner. List anything not Verified.
2. Update docs/04-roadmap.md (status board, completion date; re-estimate the
   next two phases based on how this phase went), the START-HERE.md status
   table, and CHANGELOG.md.
3. Write docs/phase-5-retro.md: what went well, what broke, surprises,
   and the top three risks for Phase 6 (AI).
   Follow prompt 5.15 (rescoped): create tools/phase5-exit-check.md, re-run the
   Better Auth advisory review, bump the version to 0.6.0, and do not tag.
4. Commit: docs: mark phase 5 complete and add retro. Push, print the PR
   link, do not merge.

After I merge, when I say "tag it":
  git tag -a v0.6.0-accounts -m "Phase 5: accounts and AI billing"
  git push origin v0.6.0-accounts
and create the GitHub release if gh is available.
```


---

## If something goes wrong

Use the recovery commands in `prompts/RUNBOOK-phases-3-to-10.md`, section 5 (failed criterion, "prove it", confused agent, crashed run, red CI, merge conflict, skipped requirement).
