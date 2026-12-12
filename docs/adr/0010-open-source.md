# 0010 — Open source; nothing is paid

> **Status:** accepted on 2026-12-09 by the founder. Supersedes `docs/decisions/0010-free-offline-app-ai-only-paid.md` (the paid-AI scope) and the hosted-AI and account parts of `docs/decisions/0009-no-online-sync-hosted-ai-only.md`. The no-sync decision in ADR 0009 stands.
>
> **LICENSE:** GPL-3.0-or-later, chosen by the founder on 2026-12-09. The reasoning and the alternatives are in `docs/license-audit.md`. The `LICENSE` file, SPDX identifiers and the license fields in `Cargo.toml` and `package.json` are changed in stage O6; until then the repository is not yet licensed in files.
>
> **History:** a fresh repository, chosen by the founder on 2026-12-09 (see Decision 8).
>
> **Where this file lives:** the founder's step O0 prompt names `docs/adr/`, but the earlier ADRs are in `docs/decisions/` and that folder already holds an ADR numbered 0010. This file follows the prompt; whether to merge the two folders and renumber is an open question in the O0 report.

## Context

Until now the plan was a free, offline app with AI as the only paid feature (ADR 0010 in `docs/decisions/`). That plan needed a server: accounts, sign-in, billing through Razorpay, a signed entitlement token, a hosted AI proxy with a monthly cap and a meter, an admin panel behind Cloudflare Access, an AI kill switch, a spend alarm and transactional email. Phases 5 and 6 built all of it (about 235 and 152 tracker rows). It also meant a company, a payment account, legal pages for a paid service, a subprocessor list and an on-call duty for a solo founder.

The founder decided on 2026-12-09 to publish the code and give the app away completely. The founder's own reasons were not written down with the decision; they should add them here. What the repository shows is what the decision removes: a paid hosted service was the largest operational and legal burden in the plan, and the app's core promises (local data, no account, nothing switched off by a lapsed plan) do not depend on it.

## Decision

1. **The repository will be public and open source.** Anyone can download, build, modify and contribute. The license is **GPL-3.0-or-later** (founder's choice, 2026-12-09; see `docs/license-audit.md`). Contributions are accepted under the same license, with a Developer Certificate of Origin sign-off rather than a CLA, which means the license cannot be changed later without every contributor's consent. The Notebarn name and logo are covered separately by `TRADEMARK.md` (O6).
2. **The app stays fully offline and needs no account.** No change from before.
3. **Nothing is paid.** Remove every feature that asks the user for money: accounts, sign-in, billing, plans, entitlement tokens, hosted AI, the admin panel, the AI meter, kill switches, the spend alarm and the whole hosted API (`apps/api`). No text in the app, the site or the docs may offer a plan, show a price or say "upgrade".
4. **AI stays, bring-your-own-key only.** The user's own OpenAI key is stored in the OS keychain and used from the computer straight to the provider the user chose. The "what will be sent" preview, the per-workspace AI switch and the per-document "no AI" flag stay.
5. **Notebarn runs no server for the app.** Only a static website remains (landing page, docs, download links). The app contacts the network only for (a) scholarly lookups the user enabled, (b) the AI provider the user chose, when they run an AI feature, and (c) the update check, only if the user opts in.
6. **Cut and descoped.** These become `help wanted` GitHub issues (stage O9 creates them) and are not built by the founder for v1.0: systematic review mode (7.8), the passage-support check (7.7), the Word add-in and Google Docs add-on and spike S6, LaTeX mode, Git and Overleaf sync, and email digests. Teams were already out (ADR 0009).
7. **Kept:** discovery and in-app follows, the citation engine, manuscript mode and exports, security, backups, export and import, the quality pass, signing and the updater, and a short legal set (a privacy page and a software notice; no terms of service, billing or refund pages, because nothing is sold).

8. **The public repository starts from a fresh history** (founder's choice, 2026-12-09). A new repository is created from the `main` tree after stage O6 as one commit authored with a GitHub noreply address. The current repository stays private as the archive and its history is not rewritten. Reason: the founder's personal email address is in the metadata of 614 commits and 6 tags (`docs/secret-scan-report.md`). Stage O6 must remove or fix references to pull request numbers and commit hashes that will not exist in the new repository.

The work is split into stages O0 to O9. They are tracked in `docs/open-source-tracker.md` and written out in `prompts/commands/open-source-track-commands.md`.

## Consequences

**What goes away**

- Accounts, Better Auth, Google and passkey sign-in, devices, account deletion and server data export, Razorpay, plans, student verification, the signed entitlement token and its embedded public key, the hosted AI proxy and its cap and meter, the admin panel, kill switches, the spend alarm, transactional email, the Cloudflare Worker, D1, R2, Drizzle and the Worker CI jobs. `docs/pricing.md` moves to `docs/archive/pricing-hosted-ai.md` as a record only. Stage O1 deletes the code, after tagging `backup/before-remove-paid` and `archive/hosted-api`, and writes `docs/infra-teardown.md` for the founder to shut down the paid accounts.
- AGENTS.md non-negotiables 7 ("AI is paid-only") and the "Backend and hosting are on Cloudflare" line no longer match. The proposed replacement text is in the O0 report; the founder applies it.
- Phase 5 (accounts, billing, admin) and the hosted parts of Phase 6 are marked Descoped in the tracker with the reason "removed: nothing is paid". Their code stays reachable in git history and in the two archive tags.

**What nobody has to do any more**

- Run, monitor, back up or pay for a production service; hold other people's account, billing or usage data; answer billing disputes; draft terms of service, a refund policy or a subprocessor list.

**What becomes more important**

- **Secrets must never live in the repository.** The history is about to be public. Stage O0 scans every branch and tag (`docs/secret-scan-report.md`); every real secret is rotated before the repository is made public, and from now on no key, ID, private hostname or personal address may appear in code, tests, fixtures, docs or commit messages. Deploy settings for the static site come from environment variables or CI secrets, with `.example` files.
- **Security assumes the attacker has read the source.** There is no server to hide behind, so the threat model (O4) focuses on the user's machine: malicious PDFs and imports, a malicious update, theft of the stored API key, and data loss.
- **The Notebarn name needs a trademark policy.** The code is open; the name and logo are not licensed for forks to use as their own name. O6 writes `TRADEMARK.md` (accurate reference and "based on Notebarn" are allowed). A trademark search and filing is still a founder task.
- **Every dependency, font, icon and model file needs a license that allows redistribution under the chosen license.** `docs/license-audit.md` is the first pass; O6 turns it into `THIRD_PARTY_LICENSES` shipped in the installers and an About screen.
- **Strangers will read and contribute.** README, contributing guide, code of conduct, security policy, governance note, issue and pull request templates, an AI-contribution policy and a clean-clone build test (O6). AGENTS.md must be safe to publish.
- **Signing without a company.** Decided in O7: releases are not code-signed (`0011-unsigned-releases.md`).

**Risks we accept**

- A free, open app has no revenue. Support, maintenance and releases depend on the founder's time and on contributors.
- Forks, including commercial ones, are possible, but under GPL-3.0-or-later they must stay open source under the same license. Some companies cannot contribute to GPL projects, and the Apple App Store's standard terms conflict with the GPL, so Notebarn is distributed by direct download and GitHub Releases.
- BYOK AI means users pay OpenAI directly and carry their own rate limits. A user without a key has no AI at all. Cost per action is the user's, not ours.
- Making the existing history public exposes it all. The secret scan recommends a path; the founder chooses.

## What would make us revisit

Any one of these is a reason to reopen the question, not an automatic reversal.

1. The project cannot be maintained without income, and the founder wants a paid service again. The archived hosted code (`archive/hosted-api`, to be created in O1) and `docs/archive/pricing-hosted-ai.md` are the starting point.
2. A dependency or data source turns out to forbid redistribution under the chosen license, and no replacement exists.
3. A legal or trademark problem with the name.
