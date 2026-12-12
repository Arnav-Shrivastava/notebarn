# 0010 — Free offline app; AI is the only paid feature

> **Status: superseded on 2026-12-09 by `docs/adr/0010-open-source.md`** (nothing is paid; AI is bring-your-own-key only; accounts, billing and hosted AI are removed). The decisions about no sync and the free offline app stand. Originally accepted on 2026-11-23 by the founder. Builds on ADR 0009 (no online sync) and sets the product scope for Phases 5 to 9. Plans and numbers live in `docs/pricing.md`; the build outline is `prompts/07-phases-5-to-9-outline.md`.

## Decision

1. **The app is free and works fully offline with no account.** Library, reader, editor, databases, canvas, graph, local search, local semantic search, citations, exports, backups, and the integrity checks that need no AI are all free.
2. **AI is the only paid feature, and free users get no AI at all.** There is no hosted allowance and no use of their own key on the free plan.
3. **Paid plans:** AI Key (all AI features on your own OpenAI key), AI Plus (own key, or Notebarn's hosted AI up to a hard monthly cap), and AI Plus Student (AI Plus for verified students, with a lower cap). Monthly and annual. See `docs/pricing.md`.
4. **An account exists only for billing and hosted AI.** It is never required to use the app, and a signed-out app makes no request to our servers.
5. **A lapsed plan switches AI off and nothing else.** The library stays fully usable and exportable.
6. **OpenAI is the AI provider at launch**, behind an `LlmProvider` interface. The desktop proves the plan offline with a signed entitlement token.
7. **Launch is macOS and Windows together, with no university pilot.** A release-candidate soak on clean machines replaces the pilot.

## Reasons

- **The free core has to match Zotero's core value or nobody switches** (`docs/01-product-context.md`). Holding the library behind an account or a subscription would break the "your library is yours" and "no dark patterns" principles.
- **Charge where the cost is.** The only large variable cost is model usage (`docs/pricing.md`: a normal month on a full-size model costs ₹1,200 or more, on a small model ₹144). Storage and sync were never the expensive part, and a hard cap in provider cost keeps the hosted plan safe.
- **Sync was the riskiest and least reversible work.** Phase 5's hub and client were built, load-tested and then removed (ADR 0009). The Phase 4 retro found the app's clock and write model did not match the sync design, and a sync bug is a data-loss bug, which AGENTS.md rule 2 treats as unacceptable.
- **Privacy and a small legal surface.** With no cloud copy of the library, the server holds account, billing and usage data only, and the subprocessor list stays short (OpenAI, Cloudflare, Razorpay, Google sign-in).
- **A solo founder has a finite budget.** Cutting teams, enterprise, publishing, the public API and sync removes roughly the old Phase 9 and a large part of Phase 5 and Phase 10, so the remaining phases (about 35 to 46 weeks) can be finished and tested properly.

## What was dropped

Not "later"; **not planned**:

- Online sync, cloud storage, blob sync, server-side version history, and encrypted (E2EE) workspaces.
- Teams, roles, shared libraries, comments and real-time collaboration.
- Publish to web.
- Public API, webhooks and an MCP server.
- SAML SSO, SCIM, customer audit logs and data residency options.
- The university pilot, and old Phases 9 (Teams and enterprise) and 10 (hardening and launch, folded into the new Phase 9).
- The tags `v0.6.0-sync` and `v0.10.0-teams`.

What stays: the **sync-ready columns** (UUIDv7 ids, `workspace_id`, `hlc`, `deleted_at`) on every table, and the archived work on tag `archive/phase-5-stage-c`. They cost nothing and make a later sync an addition, not a rewrite.

Replacements for what sync used to give: the workspace export and import file and automatic local backups with one-click restore (Phase 9, prompt 9.2). We do **not** advise putting the live SQLite file in a synced folder.

## Risks we accept

- Researchers who want one library on two computers must move it by hand. This may cost us users.
- Own-key mode (AI Key) can feel like paying for nothing, because the same key works in free tools. The grounded, cited features have to be clearly better.
- Word and Google Docs add-ins depend on a feasibility spike (S6) because there is no cloud library to talk to. They may slip to v1.1.
- Lab managers and teams are not served at launch. The lab manager persona was removed from `docs/01-product-context.md` and the postdoc / PI persona no longer promises shared lab libraries.

## What would make us revisit

Any one of these is a reason to reopen the question, not an automatic reversal. The founder sets the numbers when the evidence arrives.

1. **Repeated, unprompted requests** for multi-device use or sharing from real users (interviews, support mail, alpha feedback), and the export and import file is judged not enough.
2. **Plan conversion stalls** and exit conversations name sync or collaboration, not price, as the reason.
3. **An institution** offers to pay for shared libraries or SSO under terms that cover the cost of building and supporting them.
4. **AI economics change**: hosted AI cost per active user stays above the cap, or the provider's prices move more than the review triggers in `docs/pricing.md`. This may change the plans, not the free app.
5. **A cheap, safe sync path appears** (for example, a user-owned storage target) that avoids holding the library on our servers.

Before reopening, read `docs/phase-4-retro.md` (clock and write-granularity findings) and ADR 0009, and check the archived branch work.

## Proposed changes for founder decision

**Approved by the founder on 2026-11-23 and applied** to `AGENTS.md` as non-negotiables 7 and 8, with "don't ask again" kept and local embeddings and semantic search counted as free search, not AI. The text below is what was applied.

**(a) AI is paid-only; the free app contains no AI.** Proposed addition to "Non-negotiables":

> 7. **AI is paid-only.** The free app contains no generative AI feature and makes no AI request. Every AI action first checks the signed entitlement token on the computer, and with no valid token AI is off and the rest of the app is unchanged. Local embeddings and local semantic search are not AI features for this rule and stay free.

Decided: local embeddings and local semantic search count as free search, as `docs/pricing.md` and the outline say.

**(b) No content goes to an AI provider without the preview and the flags being honoured.** Proposed addition to "Non-negotiables", next to rule 6 (Honesty in UI):

> 8. **No AI without consent.** No document, highlight, note or PDF text is sent to any AI provider (OpenAI, hosted or own-key) unless the "what will be sent" preview was shown for that action, or the user chose "don't ask again" for that workspace. The per-workspace AI switch and the per-document "no AI" flag are always honoured, and a test proves each blocks the request before anything leaves the computer.
