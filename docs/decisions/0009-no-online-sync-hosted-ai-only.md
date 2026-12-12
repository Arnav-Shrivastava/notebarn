# 0009 — No online sync; the paid tier is hosted AI only

> **Status:** accepted on 2026-11-23 by the founder. **Amended on 2026-12-09 by `docs/adr/0010-open-source.md`:** the no-sync decision stands; "the paid tier is hosted AI only" and the account and billing scope no longer apply, because nothing is paid. Supersedes the sync parts of ADR 0007 and the Phase 5 plan for prompts 5.4 to 5.7.

## Decision

Notebarn has **no online sync**. The app stays local-first and fully functional offline with no account. The paid tier is **hosted AI only**. Accounts (Better Auth sign-in, devices), billing and the AI proxy stay in scope. Sync rooms, blob sync, remote version history, real-time collaboration and teams are out.

## What was reset

`main` is returned to the content of commit `archive@51fc12c` (the merge of archive PR 62, `phase-5/stage-a`: accounts and email, no sync work), **without rewriting history**: the branch `chore/back-to-stage-a` merges `main` with the `ours` strategy, so the tree equals `archive@51fc12c` and every earlier commit stays reachable.

Dropped from the tree (17 commits, 151 files): the sync protocol and schema documents, migration 17 (stored clocks converted to the new format, field clocks, tombstones, op log), the hybrid logical clock module, change-capture triggers, the remote-op applier, the TypeScript merge code and shared test vectors, the performance work that offset the capture triggers, and a fix that stopped the app inventing a workspace id (`4350714`, a real local bug unrelated to sync; deliberately not carried over, so it is a known open issue).

## Where the work lives

- **Backup tag `backup/before-reset`**: `main` as it was before the reset (`archive@31720c4`).
- **Tag `archive/phase-5-stage-c`** (tip `archive@5189b7a`; the last commit with the working hub and client is `archive@d490416`): the sync hub (5.6) and desktop sync client (5.7), including staging load-test measurements. The branch `phase-5/stage-c` and its archive pull request 65 were closed and deleted on 2026-11-23; the work was never merged. To look at it: `git switch -c look archive/phase-5-stage-c`.

## Consequences

- A development library that already applied migration 17 (or 18 on the archived Stage C branch) is **newer than this app supports** and is refused at start-up; see the pull request for the test and the safe options.
- Prompts that depend on sync (5.8, 5.9, and the sync parts of 5.10, 5.11, 5.13, 5.15) need re-scoping by the founder.
