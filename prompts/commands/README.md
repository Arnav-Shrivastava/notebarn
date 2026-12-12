# Commands: all filled in

> **Since 2026-12-09 (`docs/adr/0010-open-source.md`):** the remaining work is `open-source-track-commands.md` (stages O0 to O9). The phase 5 to 9 command files below are superseded and kept as a record.

Open the file for your current phase and paste the blocks in order. Nothing needs editing.

**Phases 5 to 9 were re-planned on 2026-11-23** (free offline app, AI is the only paid feature, no sync, no teams). The old `phase-05` to `phase-10` command files are obsolete; delete them from your repo.

| Order | Phase | File | Tag when done |
|---|---|---|---|
| 0 | Scope update (run once, first) | `scope-update-command.md` | none |
| 1 | 3: Editor and databases | `phase-03-commands.md` | `v0.4.0-editor` |
| 2 | 4: Canvas | `phase-04-commands.md` | `v0.5.0-canvas` |
| 3 | 5: Accounts and billing (remaining) | `phase-05-accounts-billing-commands.md` | `v0.6.0-accounts` |
| 4 | 6: AI | `phase-06-ai-commands.md` | `v0.7.0-ai` |
| 5 | 7: Integrity and discovery | `phase-07-integrity-commands.md` | `v0.8.0-integrity` |
| 6 | 8: Writing and citations | `phase-08-writing-commands.md` | `v0.9.0-writing` |
| 7 | 9: Launch | `phase-09-launch-commands.md` | `v1.0.0` |

Phase 5 starts with a **re-scope** command, not a normal reconcile, because Stage A is already built. The scope and numbers behind every phase are in `prompts/07-phases-5-to-9-outline.md` and `docs/pricing.md`.

## The loop for every phase

1. Reconcile (or re-scope) command, then read the audit, then merge.
2. Each stage command, one at a time. After each: try it yourself, then merge.
3. Wrap-up command, merge, reply `tag it`.

## Rules

- New agent chat for every command.
- Never paste secrets into the agent. Set them with `wrangler secret put` or in the GitHub, Cloudflare, OpenAI and Razorpay dashboards.
- Blocks marked **Backup first** need the app backup and a `pre-...` git tag before you paste the stage command.
- Don't merge a stage until you've tried what its list says.
- GitHub Actions minutes: CI may be blocked until your plan renews. Local test results go in the PR description until then.
