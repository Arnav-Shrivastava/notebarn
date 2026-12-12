# Scope-update command (run once, before the Phase 5 re-scope)

> **Superseded on 2026-12-09 (`docs/adr/0010-open-source.md`):** this plan assumed paid AI plans and a hosted service. Kept as a record. The current plan is `prompts/commands/open-source-track-commands.md`.

This brings your repo's own docs in line with the new scope: free offline app, AI as the only paid feature, no sync, no teams, five remaining phases. Do it first so every later command reads the same story.

## Before you paste it (you do these)

1. In your repo, on a new branch `chore/add-scope-pack`, copy in from this pack: `docs/pricing.md`, `prompts/07-phases-5-to-9-outline.md`, and the whole `prompts/commands/` folder (delete the old `phase-05-commands.md` to `phase-10-commands.md` from your repo; they are replaced by the new files). Commit, push, merge.
2. Then paste the command below in a **new agent chat**.

```text
Read AGENTS.md, docs/01-product-context.md, docs/02-tech-stack.md,
docs/04-roadmap.md, docs/pricing.md, docs/decisions/ (all ADRs, especially
the no-online-sync one), prompts/07-phases-5-to-9-outline.md, START-HERE.md
and apps/landing.

GOAL
Update the docs and the landing page copy to the new scope. Do not change app
code, and do not touch the Phase 5 prompts or tracker (a separate command does
that).

NEW SCOPE
- Free offline app, fully usable with no account. AI is the only paid feature.
  Free users get no AI at all. Paid plans: AI Key (own OpenAI key), AI Plus
  (own key or hosted with a hard monthly cap), AI Plus Student. See
  docs/pricing.md.
- No online sync, cloud storage, teams, real-time collaboration, publish to
  web, public API or MCP server, SSO, or encrypted workspaces. These are "not
  planned".
- Phases: 5 Accounts and billing (v0.6.0-accounts), 6 AI (v0.7.0-ai),
  7 Integrity and discovery (v0.8.0-integrity), 8 Writing and citations
  (v0.9.0-writing), 9 Launch (v1.0.0). Old Phases 9 (Teams) and 10 are gone.
- macOS and Windows at launch. No university pilot; a release-candidate soak
  replaces it.

TASKS
1. docs/04-roadmap.md: rewrite phases 5 to 9 and the status board to match
   prompts/07-phases-5-to-9-outline.md; remove Teams and enterprise; keep
   completed phases untouched; keep the founder-track section but remove the
   university pilot and add the legal pages, Razorpay live switch, Apple and
   Windows signing as founder items.
2. docs/01-product-context.md: positioning, free versus paid, the plan table
   and pricing pointer (docs/pricing.md), the launch scope list with sync,
   teams and collaboration removed and "not planned" stated honestly, personas
   unchanged.
3. docs/02-tech-stack.md: mark sync, the Durable Object hub, Yjs sync rooms,
   blob sync and E2EE as not planned; state OpenAI as the AI provider behind
   an LlmProvider interface, the signed entitlement token, and the local-bridge
   idea for add-ins as a spike. Do not delete the sync-ready column rules.
4. START-HERE.md: the file index (add docs/pricing.md and
   prompts/07-phases-5-to-9-outline.md; mark prompts/04-phases-4-to-10.md as
   superseded for Phase 5 onward; point to prompts/commands/README.md) and the
   phase status table.
5. Add a superseded banner at the top of prompts/04-phases-4-to-10.md for
   Phase 5 onward (Phase 4 remains valid).
6. Add the next free ADR in docs/decisions/: "Free offline app; AI is the only
   paid feature", with the decision, the reasons, what was dropped, and what
   would make us revisit it.
7. Landing page copy (apps/landing): remove or rewrite any claim about sync,
   cloud storage, teams, collaboration or a university pilot. State plainly:
   free offline app for macOS and Windows; AI features are optional and paid;
   free users get no AI; AI Plus can use Notebarn's hosted AI or your own key.
   Do not show prices until billing is live (say "AI plans coming"). Keep the
   design system and accessibility tests green.
8. PROPOSE, do not apply, two additions to AGENTS.md under "Proposed changes
   for founder decision": (a) AI is paid-only and the free app contains no AI;
   (b) no content is sent to any AI provider without the "what will be sent"
   preview and the per-document "no AI" flag being honoured.

BRANCH: docs/scope-ai-only-paid
COMMIT: docs: set scope to free offline app with paid ai plans
Run the landing tests and the docs link check if they exist. Push the
branch, print the PR link, do not merge.
```

After the PR: read the "Proposed changes" and the landing page diff in a browser preview, then merge. Next: `phase-05-accounts-billing-commands.md`, Step 1.
