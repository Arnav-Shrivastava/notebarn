# 01 — Product Context

> **Scope since 2026-12-09 (`docs/adr/0010-open-source.md`):** Notebarn is open source and **nothing is paid**. Nothing needs an account, nothing asks for money, and Notebarn runs no server for the app. AI is bring-your-own-key only. Where an older line below says otherwise, this note wins; stage O1 removes the leftovers.

## One line

Notebarn is one workspace for everything a researcher reads, thinks, writes, and cites. It is a free app that works offline on your computer with no account, and it checks your citations before you submit. Nothing is paid. It is open source, and AI is optional and uses your own OpenAI key.

## The problem

Research happens across a stack of disconnected tools: search, a reference manager, a PDF reader, a notes app, a whiteboard, an AI chat, and a writing tool. Context is lost at every hop. Tools that try to cover it all tend to be cloud-first and AI-first, with weaker trust in the underlying library, while the trusted tools (Zotero) don't help you think across what you've collected.

Evidence gathered during research (mid-2026):

- Zotero is the default for capture and citations, but has no native AI, a dated UI, paid storage beyond 300 MB, and no thinking surface.
- Notion has no native PDF annotation and no real citation management; offline is limited.
- Heptabase has the best reading-to-canvas flow but has no free tier, lags on large boards, and every link is manual.
- Obsidian needs plugins for most research features.
- NotebookLM grounds answers in sources but is weak at reference management and can't export structured output well.
- All-in-one AI platforms (Paperguide, PapersFlow, Logically, Ponder, SciSpace) are the closest competitors; most are cloud-first.
- Citation reliability is a measured, growing problem: no hallucinated-citation checker is reliable enough to run unsupervised.

## Who it's for

| Persona | Need | Why they'd switch |
|---|---|---|
| **PhD student** (primary) | Years-long library, thesis writing, committee deadlines | One place from reading to thesis; offline; trustworthy citations |
| **Master's / final-year student** | Fast literature review for a thesis or project | Free offline app that is easier than Zotero + Notion |
| **Postdoc / PI** | Track a field and publish | Discovery and follows, citation checks, optional AI with sources across their own library |

**Not served at launch:** lab managers and teams who need a shared workspace, permissions or one shared library. There are no shared workspaces (see "Not planned" below). A lab member can still use Notebarn for their own library and share exports; we do not claim more.

## Positioning

> The free research workspace that works offline, feels like Notion, and checks your citations. Add AI with sources if you want it.

Against competitors:

| | Zotero | Notion | Heptabase | AI platforms | **Notebarn** |
|---|---|---|---|---|---|
| Reference manager | Best | Weak | Basic | Yes | Yes |
| PDF reading + highlights | Good | None | Strong | Yes | Strong |
| Notes + databases | Weak | Strong | Cards | Weak | Strong |
| Visual canvas | None | None | Strong | Rare | Strong |
| Works fully offline | Yes | Limited | Yes | Rarely | **Yes (free)** |
| Library-wide AI with page-level sources | Plugins | Generic | Yes | Yes | **Yes (your own key)** |
| Citation verification | Retraction warnings | None | None | Partial | **Core feature** |
| Cost to start | Free | Free tier | No free tier | Free tier | **Free, offline, open source** |

## Principles

1. **Your library is yours.** Local files and open formats. Everything exportable, always.
2. **Offline first.** No account needed, ever, to use the app. The network is needed only for lookups the user starts (for example checking a DOI), for the user's own AI provider when they run an AI feature, and for an update check if they opt in.
3. **Show your sources.** Every AI answer and every highlight points to a page.
4. **Flag, don't pretend.** Verification surfaces issues for human review. It never claims certainty.
5. **Calm, Notion-like interface.** Quiet, fast, keyboard-friendly, original in details.
6. **No dark patterns.** Nothing is paid, nothing expires, and the library stays fully usable and exportable.
7. **Privacy by default.** No trackers. User content is not used to train AI models. (Founder to confirm this promise before it appears on any public page.)

## Launch scope

Scope was set on 2026-11-23 (ADR 0009) and changed on 2026-12-09 (`docs/adr/0010-open-source.md`): a free, offline, open-source app, with nothing paid. Shipped publicly at v1.0.0 for macOS and Windows; there is no university pilot (a release-candidate soak on clean machines replaces it). The launch scope areas are:

1. Look and feel (Notion-style) and workspace organization
2. Block editor with research blocks
3. Databases and views (table, board, list, gallery, calendar, timeline, graph)
4. Library and capture (DOI/arXiv/PMID/ISBN/URL/PDF/BibTeX/RIS/CSL-JSON, browser connector, duplicate merge, watched folder)
5. Reader (PDF, EPUB, web snapshots, highlights, OCR, read-aloud)
6. Canvas (infinite, thousands of cards, sections, connectors)
7. Graph and linking (backlinks, wiki links)
8. Writing and citations (manuscript mode, CSL styles, export to DOCX, PDF and Markdown, reference-list checker; LaTeX mode, Git and Overleaf sync and the Word and Google Docs add-ins are cut and left to contributors)
9. Search (full-text and local semantic search, both free and offline)
10. **AI (optional, your own key):** grounded chat with page-level sources, extraction matrix, reading help, writing help, study tools, find-and-collect agent. Runs on the user's own OpenAI key, kept in the OS keychain; calls go from the computer to OpenAI
11. Integrity and verification (existence, metadata and retraction checks, source-quality hints, pre-submission checklist; the passage-support check is cut and left to contributors)
12. Discovery (related papers, in-app follows and feed; systematic-review mode is cut and left to contributors; no email digests)
13. Research workflow (projects, lab notebook templates, reading queue)
14. Import and export (Zotero, Mendeley, EndNote, Paperpile, Notion, Obsidian, Heptabase, Readwise)
15. ~~Accounts~~ Removed: nothing is paid, so there are no accounts
16. Platform quality (installers with published checksums, opt-in update checks, automatic local backups and restore, workspace export and import file, crash recovery, accessibility, localization-ready)

**Not planned.** These were in the earlier scope and are removed; they are not "coming later":

- Online sync and cloud storage
- Teams, roles, shared libraries and real-time collaboration
- Publish to web
- Public API, webhooks and an MCP server
- SAML SSO, SCIM, audit logs for customers and data residency options
- End-to-end encrypted workspaces (there is no cloud copy to encrypt)
- Anything that costs money or needs an account (removed on 2026-12-09)

The reasons, and what would make us reconsider, are in `docs/decisions/0010-free-offline-app-ai-only-paid.md`. People who need their library on two computers can use the workspace export and import file, or their own backups; we do not offer live sync.

Not in launch scope either: native mobile apps, a plugin marketplace, real-time voice and video.

## Free, and nothing is paid

The whole app is free, open source and complete without an account. **There is no paid tier.** AI is optional: the user adds their own OpenAI key (kept in the OS keychain), the key stays on their computer, and calls go from the computer to OpenAI, who bills the user directly. Without a key AI is off and everything else is unchanged. The earlier idea of paid AI is archived in `docs/archive/pricing-hosted-ai.md` and is not used.

## Sustainability notes

- There is no server, storage or sync to pay for. The costs are the founder's time, the domain and the static site. There is no budget for code signing, so releases are not code-signed (`docs/adr/0011-unsigned-releases.md`).
- Because nothing is sold, success is not measured by conversion. Quality, trust and contributions matter instead.

## Go-to-market

1. Private alpha with a handful of researchers while building (does not wait for full scope).
2. Release-candidate soak: the release installers on clean Windows and macOS machines, a week of daily use by the founder, zero known data-loss bugs. This replaces the earlier university pilot.
3. Public launch at v1.0.0. Channels: researcher communities, university libraries, lab word of mouth, comparison content (Zotero/Mendeley alternatives).

## Success metrics

- Activation: imported or added 20+ items and highlighted one PDF within the first week.
- Retention: weekly active researchers after 4 weeks.
- Trust: citation-check issues found per 100 references; user-reported false flags.
- Adoption signals that need no analytics: downloads of the release, GitHub stars and issues, contributor pull requests. The app has no analytics, so there is no in-app funnel.
- Data safety: zero reported data-loss incidents.

## Branding and naming

- Name: **Notebarn**. Domain: `notebarn.in` (planned); `notebarn.com` is listed for sale. No match found on the WIPO Global Brand Database at the time of check. Before launch, get a proper trademark search and filing for India (and later US/EU) from a professional.
- Voice: plain, specific, calm. Sentence case. Verbs over adjectives. No hype.

## Open decisions

- The license (`docs/license-audit.md`) and whether to publish the existing git history or a fresh one (`docs/secret-scan-report.md`).
- Public data-handling promise wording (training, retention, what is sent to OpenAI and when). The privacy page is stage O8.
- Legal: privacy page reviewed by a knowledgeable person, trademark search and filing, and compliance with India's data protection law. Verify current requirements with a lawyer. There are no terms of service or refund pages because nothing is sold.
