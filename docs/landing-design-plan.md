# Landing page design plan

> **Updated 2026-12-09 (`docs/adr/0010-open-source.md`):** Notebarn is open source and nothing is paid. The page has no price, plan or account copy, and the free-versus-paid comparison that earlier versions of this plan described is now a "Free, offline, and open source" section with two cards (the app, and "AI is optional"). The copy in `apps/landing/index.html` is authoritative.

> **Scope update, 2026-11-23 (ADR 0009 and ADR 0010).** The page says: an offline app for macOS and Windows, no account needed, no cloud sync or storage, AI optional with your own OpenAI key, and no university pilot. Where this plan quotes "Appendix A of `prompts/00-phase-0-landing.md`", this plan and the page win; that appendix is Phase 0 history. The ASCII wireframes are illustrative and abbreviate long copy.

## 1. Subject, audience, and single job

### Subject
Notebarn is an offline-first desktop research workspace combining a reference library, PDF reader, notes, visual canvas, and citation verification.

### Audience
Academic researchers, primarily doctoral candidates, master's students, postdocs, principal investigators, and university lab members managing multi-year literature collections, reading workflows, synthesis, and thesis or paper drafting.

### Single job
Tell researchers clearly what Notebarn is, clarify that it is currently coming soon for macOS and Windows, and provide a direct contact channel (`mailto:hello@notebarn.in`) to request updates or ask questions. The page intentionally does not include a self-serve email-capture form, waitlist gate, or a download-now button in this phase.

---

## 2. Design tokens for the page

Derived directly from `docs/03-design-system.md`. All elements use semantic tokens mapped to CSS variables on `:root` and `@media (prefers-color-scheme: dark)` (with `data-theme` overrides). Raw hex values are never declared directly in components or utilities.

### Named color tokens (light and dark pairs)

| Token name | Light hex | Dark hex | Role and usage |
|---|---|---|---|
| `--bg-page` | `#ffffff` | `#191918` | Primary page canvas background |
| `--bg-sidebar` | `#f7f6f3` | `#202020` | Secondary surface, mockup sidebar, subtle container fills |
| `--bg-elevated` | `#ffffff` | `#252525` | Mockup window chrome, cards, popovers, elevated surfaces |
| `--text-primary` | `#2b2a27` | `#e8e6e1` | Headings, high-contrast body text, primary labels |
| `--text-secondary` | `#6b6a65` | `#a9a7a0` | Subcopy, descriptions, explanatory captions, metadata |
| `--border` | `rgba(43, 42, 39, 0.09)` (`#ebeae8` solid equivalent) | `rgba(255, 255, 255, 0.09)` (`#2f2f2e` solid equivalent) | Hairline 1 px borders, window chrome dividers, section separators |
| `--accent` | `#b4372e` | `#e06258` | Barn red accent: links, focus rings, active indicators, brand mark |

Auxiliary status tokens used inside mockup badges and highlight demonstrations:
- Yellow highlight: light bg `#fbf1c7`, light text `#8a6a05`; dark bg `#3d3416`, dark text `#e5c962`.
- Green status (`--success`): light `#2f7d4f`, dark `#5cc189`.
- Orange status (`--warning`): light `#a8620a`, dark `#e0a14b`.
- Red status (`--danger`): light `#b4372e`, dark `#e06258`.
- Blue status (`--info`): light `#2b6cb0`, dark `#6aa8e8`.

### Typography roles

- Base font family: Inter (variable font, self-hosted Latin `.woff2` files in `apps/landing/assets/fonts/`).
- OpenType features: `font-feature-settings: "cv11", "ss01"`.
- System fallback stack: `system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`.
- Monospace fallback (for code/identifiers): `ui-monospace, "SF Mono", Menlo, Consolas, monospace`.

| Role | Font size | Line height | Font weight | Application on landing page |
|---|---|---|---|---|
| `page-title` | 40 px (32 px on mobile) | 1.15 | 700 | Hero H1 headline |
| `h2` | 28 px (24 px on mobile) | 1.25 | 650 | Section headings |
| `h3` | 20 px | 1.35 | 600 | Step subheadings, feature row titles |
| `body` | 16 px | 1.6 | 400 | Primary paragraph text, descriptions |
| `ui` | 14 px | 1.45 | 450 | Navigation bar links, mockup labels, table cells |
| `small` | 13 px | 1.4 | 450 | Secondary notes, status rows, explanations |
| `caption` | 12 px | 1.35 | 450 | Badges, citation chips, metadata chips, table headers |

Reading measure: primary body text blocks are constrained to a maximum width of 720 px (under 80 characters per line) to maintain comfortable reading ergonomics.

### Spacing scale

- Base grid: 4 px.
- Scale values: `2px`, `4px`, `6px`, `8px`, `12px`, `16px`, `24px`, `32px`, `48px`, `64px`, `96px`.
- Section vertical rhythm: 96 px between major page sections on desktop; 64 px on mobile viewports.
- Page container: maximum width 1120 px with 24 px horizontal page padding on mobile (`< 700px`) and 48 px to 96 px on desktop (`>= 1024px`).
- Header height: 56 px fixed height with sticky positioning and backdrop blur.

### Radius scale

- `--r-sm`: 3 px (inline badges, tags, citation chips, table cell selection).
- `--r-md`: 6 px (buttons, form inputs, status chips, dropdown panels).
- `--r-lg`: 10 px (mockup window frames, popovers, modal containers).

### Shadow scale

- Popover and mockup window shadow:
  - Light: `0 0 0 1px rgba(15, 15, 15, 0.05), 0 3px 6px rgba(15, 15, 15, 0.10), 0 9px 24px rgba(15, 15, 15, 0.16)`
  - Dark: `0 0 0 1px rgba(0, 0, 0, 0.40), 0 3px 6px rgba(0, 0, 0, 0.40), 0 9px 24px rgba(0, 0, 0, 0.50)`
- In-page text elements, buttons, and step cards do not have drop shadows. Structural separation relies on hairline borders and quiet background contrast.

---

## 3. Layout concept and wireframes

### Layout concept in one sentence per section

- Header: A quiet 56 px sticky bar containing the brand mark and wordmark on the left, anchor navigation links centered on desktop, and a coming soon indicator with the theme switcher on the right.
- Hero: A left-aligned thesis statement, subcopy, and direct mail link stacked above a wide three-pane product mockup illustrating the unified workspace.
- Problem: An unadorned, left-aligned prose block set within a 720 px reading measure that outlines the context lost across fragmented research tools.
- Flow: An alternating sequence of left-aligned narrative steps and corresponding product mockups demonstrating the continuous journey from capture to citation.
- Offline: A left-aligned two-column section contrasting local-first principles (no cloud sync or storage) with a minimal diagram of laptop storage and optional, paid AI.
- Citations: A left-aligned explanation of verification integrity paired with an explicit reference check mockup showing categorized review flags.
- AI: A left-aligned description of grounded, page-attributed synthesis paired with an interactive-style Q&A mockup showing visible citation chips.
- Free and open source: A left-aligned statement that the app is free, offline and open source, with two cards: the app, and optional AI with your own OpenAI key.
- FAQ: A left-aligned single-column collection of keyboard-accessible accordion rows addressing practical launch, platform, and privacy details.
- Footer: A quiet left-aligned copyright notice and direct contact address bounded by a 1 px hairline top border.

### Alignment rules

All headings, introductory text, body copy, and lists are strictly left-aligned across both desktop and mobile layouts. Content is never center-aligned, preserving a stable left margin grid reminiscent of a research document.

### Desktop wireframe (1120 px container)

```text
+----------------------------------------------------------------------------------------------------+
| [Mark] Notebarn             How it works     Offline     Citations     FAQ     [Coming soon]  [Theme]|
+----------------------------------------------------------------------------------------------------+
|                                                                                                    |
| Read, think, and cite in one workspace.                                                            |
|                                                                                                    |
| Notebarn brings your reference library, PDF reader, notes, and visual canvas together.            |
| It is free, works offline on your computer, and checks your citations. AI is optional and paid.    |
|                                                                                                    |
| Coming soon for macOS and Windows. Free to use offline, with no account.                           |
| Want to hear when it's ready? Write to hello@notebarn.in.                                          |
|                                                                                                    |
| +------------------------------------------------------------------------------------------------+ |
| | Mock A: Hero window (.win, r:10px, hairline border, soft shadow)                                | |
| | +-------------------+ +----------------------------------+ +---------------------------------+ | |
| | | Sidebar (Thesis)  | | PDF reader                       | | Visual canvas                   | | |
| | |  Search           | |  ========== text line ========== | |  +----------------------------+ | | |
| | |  Library (128)    | |  == Soil carbon dynamics under ==| |  | Note card:                 | | |
| | |  Reading queue (6)| |  [== cover cropping ==] [p. 14]  | |  | "cover cropping increases..."| | |
| | |  Projects         | |  ========== text line ========== | |  | [Okafor et al., 2024]      | | |
| | |  - Lit review     | |  ========== text line ========== | |  +----------------------------+ | | |
| | |  - Methods notes  | |  ========== text line ========== | |          \  (connector line)    | | |
| | |  - Chapter 2 draft| |  ========== text line ========== | |  +----------------------------+ | | |
| | |                   | |                                  | |  | Synthesis note card        | | |
| | +-------------------+ +----------------------------------+ +---------------------------------+ | |
| +------------------------------------------------------------------------------------------------+ |
|                                                                                                    |
| -------------------------------------------------------------------------------------------------- |
|                                                                                                    |
| Research lives in too many places.                                                                 |
| (720 px measure)                                                                                   |
| You find a paper in one tool, store it in another, read it in a third, take notes in a fourth,     |
| and write in a fifth. Every hop loses context. Most people end up with a search engine, a          |
| reference manager, a PDF reader, a notes app, a whiteboard, an AI chat, and a word processor,      |
| and nothing connects them.                                                                         |
|                                                                                                    |
| -------------------------------------------------------------------------------------------------- |
|                                                                                                    |
| From paper to paragraph, without leaving.                                                          |
|                                                                                                    |
| [1 Collect]                                         +--------------------------------------------+ |
| Save papers from your browser or import your        | Mock B: Collect database table             | |
| Zotero library. Details fill in automatically.      | Title | Authors | Year | Status tags       | |
|                                                     +--------------------------------------------+ |
|                                                                                                    |
| +--------------------------------------------+      [2 Read]                                       |
| | Mock C: Read PDF with 3-color highlights   |      Highlight in the built-in reader. Every        |
| | and persistent page chips                  |      highlight remembers its page.                  |
| +--------------------------------------------+                                                     |
|                                                                                                    |
| [3 Think]                                           +--------------------------------------------+ |
| Turn highlights into cards. Arrange them on a       | Mock D: Think canvas                       | |
| canvas, link them to notes, and see how your        | 6 cards, 2 titled sections, curved links   | |
| ideas connect.                                      +--------------------------------------------+ |
|                                                                                                    |
| +--------------------------------------------+      [4 Write]                                      |
| | Mock E: Write editor                       |      Draft with citations that stay linked to the   |
| | Passage popover with linked excerpt        |      passage they came from.                        |
| +--------------------------------------------+                                                     |
|                                                                                                    |
| [5 Cite]                                                                                           |
| Export to Word, Google Docs, or LaTeX in the citation style your journal asks for.                 |
|                                                                                                    |
| -------------------------------------------------------------------------------------------------- |
|                                                                                                    |
| Your library lives on your computer.                +--------------------------------------------+ |
|                                                     | Minimal architecture diagram (CSS/SVG):    | |
| Notebarn works without an account or an internet    | +--------------------+                     | |
| connection. Your papers, notes, and highlights are  | | Local laptop       | - - - (optional) - -| |
| stored locally in open formats you can export at    | | [SQLite + files]   |   optional AI       | |
| any time. There is no cloud sync or storage:        | +--------------------+                     | |
| your library stays on your computer.                |                                            | |
|                                                     | +--------------------+                     | |
| - Works on a plane.                                 | | AI (key or hosted) |                     | |
| - No account to start.                              | +--------------------+                     | |
| - Export everything, any time.                      +--------------------------------------------+ |
|                                                                                                    |
| -------------------------------------------------------------------------------------------------- |
|                                                                                                    |
| Citations you can check.                            +--------------------------------------------+ |
|                                                     | Mock F: Citations verification table       | |
| Before you submit, Notebarn checks that each        | [ok] Found: Okafor 2024                    | |
| reference exists, that its details match, and that  | [warn] Details differ: Year 2021 vs 2022 | |
| the paper hasn't been retracted. It also points to  | [x]  Retracted: Smith 2019 flag            | |
| the passage a citation relies on, so you can        | [-]  Passage not found: Rao 2020 p.12      | |
| confirm it says what you claim.                     |                                            | |
|                                                     | Checks flag issues for you to review.      | |
| Checks flag issues for you to review. They don't    +--------------------------------------------+ |
| replace reading the paper.                                                                         |
|                                                                                                    |
| -------------------------------------------------------------------------------------------------- |
|                                                                                                    |
| AI that shows its sources.                          +--------------------------------------------+ |
|                                                     | Mock G: Grounded AI chat panel             | |
| Ask questions across a paper, a collection, or      | Q: What mechanisms drive soil carbon loss? | |
| your whole library. Every answer links to the page  | A: Root turnover decreases under tillage   | |
| it came from. AI is optional and uses your own      |    [Okafor 2024, p.14] [Rao 2023, p.31]    | |
| OpenAI key.                                         | Using your own OpenAI key                  | |
|                                                     +--------------------------------------------+ |
|                                                                                                    |
| -------------------------------------------------------------------------------------------------- |
|                                                                                                    |
| Free, offline, and open source.                                                                    |
|                                                                                                    |
| +---------------------------------------------+ +------------------------------------------------+ |
| | The app                                     | | AI is optional                                 | |
| | The desktop app, your library, reader,      | | AI with sources uses your own OpenAI           | |
| | notes, canvas, search, export. No account.  | | key, kept on your computer.                    | |
| +---------------------------------------------+ +------------------------------------------------+ |
|                                                                                                    |
| -------------------------------------------------------------------------------------------------- |
|                                                                                                    |
| Frequently asked questions                                                                         |
|                                                                                                    |
| > When will Notebarn be available?                                                                 |
| > Which computers does it run on?                                                                  |
| > Is it free?                                                                                      |
| > Can I bring my Zotero library?                                                                   |
| > Will you train AI on my notes or papers?                                                         |
| > Will it work with Word and Google Docs?                                                          |
| > Does it sync across computers?                                                                   |
| > How does AI work, and what will it cost?                                                         |
| > How do I hear about updates?                                                                     |
|                                                                                                    |
| -------------------------------------------------------------------------------------------------- |
| (c) 2026 Notebarn · hello@notebarn.in                                                              |
+----------------------------------------------------------------------------------------------------+
```

### Mobile wireframe (360 px viewport)

```text
+------------------------------------+
| [Mark] Notebarn      [Menu] [Theme]|
+------------------------------------+
|                                    |
| Read, think, and cite in one       |
| workspace.                         |
|                                    |
| Notebarn brings your reference     |
| library, PDF reader, notes, and    |
| visual canvas together. It works   |
| offline, is free, and checks your  |
| citations. AI is optional and      |
| paid.                              |
|                                    |
| Coming soon for macOS and Windows. |
| Free to use offline, no account.   |
|                                    |
| Want to hear when it's ready?      |
| Write to hello@notebarn.in.        |
|                                    |
| +--------------------------------+ |
| | Mock A (scaled down via CSS    | |
| | transform, preserving layout)  | |
| | [Sidebar | PDF | Canvas]       | |
| +--------------------------------+ |
|                                    |
| ---------------------------------- |
|                                    |
| Research lives in too many places. |
|                                    |
| You find a paper in one tool,      |
| store it in another, read it in a  |
| third, take notes in a fourth, and |
| write in a fifth. Every hop loses  |
| context. Most people end up with a |
| search engine, a reference         |
| manager, a PDF reader, a notes     |
| app, a whiteboard, an AI chat,     |
| and a word processor, and nothing  |
| connects them.                     |
|                                    |
| ---------------------------------- |
|                                    |
| From paper to paragraph, without   |
| leaving.                           |
|                                    |
| 1 Collect                          |
| Save papers from your browser or   |
| import your Zotero library.        |
| Details fill in automatically.     |
|                                    |
| +--------------------------------+ |
| | Mock B: Table view             | |
| +--------------------------------+ |
|                                    |
| 2 Read                             |
| Highlight in the built-in reader.  |
| Every highlight remembers its      |
| page.                              |
|                                    |
| +--------------------------------+ |
| | Mock C: Reader & highlights    | |
| +--------------------------------+ |
|                                    |
| 3 Think                            |
| Turn highlights into cards.        |
| Arrange them on a canvas, link     |
| them to notes, and see how your    |
| ideas connect.                     |
|                                    |
| +--------------------------------+ |
| | Mock D: Canvas view            | |
| +--------------------------------+ |
|                                    |
| 4 Write                            |
| Draft with citations that stay     |
| linked to the passage they came    |
| from.                              |
|                                    |
| +--------------------------------+ |
| | Mock E: Editor view            | |
| +--------------------------------+ |
|                                    |
| 5 Cite                             |
| Export to Word, Google Docs, or    |
| LaTeX in the citation style your   |
| journal asks for.                  |
|                                    |
| ---------------------------------- |
|                                    |
| Your library lives on your         |
| computer.                          |
|                                    |
| Notebarn works without an account  |
| or an internet connection. Your    |
| papers, notes, and highlights are  |
| stored locally in open formats you |
| can export at any time. There is   |
| no cloud sync or storage: your     |
| library stays on your computer.    |
|                                    |
| - Works on a plane.                |
| - No account to start.             |
| - Export everything, any time.     |
|                                    |
| +--------------------------------+ |
| | Offline storage diagram        | |
| +--------------------------------+ |
|                                    |
| ---------------------------------- |
|                                    |
| Citations you can check.           |
|                                    |
| Before you submit, Notebarn checks |
| that each reference exists, that   |
| its details match, and that the    |
| paper hasn't been retracted. It    |
| also points to the passage a       |
| citation relies on, so you can     |
| confirm it says what you claim.    |
|                                    |
| Checks flag issues for you to      |
| review. They don't replace         |
| reading the paper.                 |
|                                    |
| +--------------------------------+ |
| | Mock F: Verification checks    | |
| +--------------------------------+ |
|                                    |
| ---------------------------------- |
|                                    |
| AI that shows its sources.         |
|                                    |
| Ask questions across a paper, a    |
| collection, or your whole library. |
| Every answer links to the page it  |
| came from. AI is optional and      |
| uses your own OpenAI key.          |
|                                    |
|                                    |
| +--------------------------------+ |
| | Mock G: AI citations chat      | |
| +--------------------------------+ |
|                                    |
| ---------------------------------- |
|                                    |
| Free, offline, and open source.    |
|                                    |
|                                    |
| +--------------------------------+ |
| | The app                        | |
| | The desktop app, your library, | |
| | reader, notes, canvas, search, | |
| | export. No account.            | |
| +--------------------------------+ |
| +--------------------------------+ |
| | AI is optional                 | |
| | Uses your own OpenAI key,      | |
| | kept on your computer.         | |
| |                                | |
| +--------------------------------+ |
|                                    |
| ---------------------------------- |
|                                    |
| Frequently asked questions         |
|                                    |
| > When will Notebarn be          |
|   available?                       |
| > Which computers does it run    |
|   on?                              |
| > Is it free?                    |
| > Can I bring my Zotero library? |
| > Will you train AI on my notes  |
|   or papers?                       |
| > Will it work with Word and     |
|   Google Docs?                     |
| > Does it sync across computers? |
| > How does AI work, and what     |
|   will it cost?                    |
| > How do I hear about updates?   |
|                                    |
| ---------------------------------- |
| (c) 2026 Notebarn · hello@...     |
+------------------------------------+
```

---

## 4. Section list, copy, and product mockup inventory

Every section uses the exact copy from Appendix A of `prompts/00-phase-0-landing.md` verbatim. The mockups correspond directly to the technical specifications defined in Prompt 0.4.

### Section 0: Header navigation
- Component: Semantic `<header>` containing sticky navigation bar (56 px).
- Copy:
  - Brand: `Notebarn`
  - Links: `How it works`, `Offline`, `Citations`, `FAQ`
  - Badge: `Coming soon`
- Mockup: None. On desktop, links are horizontally centered; on mobile, links collapse into an accessible `<details>/<summary>` drawer.

### Section 1: Hero
- Component: Semantic `<section id="hero">`.
- Copy verbatim:
  - H1: `Read, think, and cite in one workspace.`
  - Sub: `Notebarn brings your reference library, PDF reader, notes, and visual canvas together. It is free, works offline on your computer, and checks your citations before you submit. AI features are optional and paid.`
  - Status line: `Coming soon for macOS and Windows. Free to use offline, with no account.`
  - Contact line: `Want to hear when it's ready? Write to hello@notebarn.in.` (with `mailto:hello@notebarn.in` anchor)
- Mockup: **Mock A (Hero window)**
  - Spec: Three-pane `.win` container with 10 px radius, hairline border, and soft popover shadow.
    - Left pane: Workspace sidebar named "Thesis" with navigation rows `Search`, `Library (128)`, `Reading queue (6)`, `Projects`, and a page tree containing `Literature review`, `Methods notes`, and `Chapter 2 draft`.
    - Middle pane: PDF reader showing realistic text bar placeholders and one highlighted sentence: "Soil carbon dynamics under cover cropping" with a small `p. 14` source chip.
    - Right pane: Canvas workspace displaying three note cards and two connector lines; the primary card quotes the highlighted sentence and displays a citation badge `Okafor et al., 2024`.

### Section 2: Problem
- Component: Semantic `<section id="problem">`.
- Copy verbatim:
  - H2: `Research lives in too many places.`
  - Body: `You find a paper in one tool, store it in another, read it in a third, take notes in a fourth, and write in a fifth. Every hop loses context. Most people end up with a search engine, a reference manager, a PDF reader, a notes app, a whiteboard, an AI chat, and a word processor, and nothing connects them.`
- Mockup: None. Left-aligned, quiet prose block constrained to 720 px width with generous top and bottom margins (96 px desktop, 64 px mobile).

### Section 3: Flow
- Component: Semantic `<section id="flow">`.
- Copy verbatim:
  - H2: `From paper to paragraph, without leaving.`
  - Step 1: `1 Collect — Save papers from your browser or import your Zotero library. Details fill in automatically.`
  - Step 2: `2 Read — Highlight in the built-in reader. Every highlight remembers its page.`
  - Step 3: `3 Think — Turn highlights into cards. Arrange them on a canvas, link them to notes, and see how your ideas connect.`
  - Step 4: `4 Write — Draft with citations that stay linked to the passage they came from.`
  - Step 5: `5 Cite — Export to Word, Google Docs, or LaTeX in the citation style your journal asks for.`
- Mockups:
  - Step 1 paired with **Mock B (Collect)**: Database table view displaying columns `Title`, `Authors`, `Year`, `Status` (using colored tag pills: `To read`, `Reading`, `Done`), 6 plausible paper rows, a column header row with icons, and a subtle row hover state.
  - Step 2 paired with **Mock C (Read)**: Split PDF reader showing a document page with 3 distinct highlight colors (yellow, green, blue) alongside a right-hand annotation panel tracking highlights with page number badges.
  - Step 3 paired with **Mock D (Think)**: Infinite canvas viewport containing 6 distinct cards (quote card, personal note card, paper card with citation badge), 2 titled groupings/sections, and subtle curved connector lines with relationship labels.
  - Step 4 paired with **Mock E (Write)**: Document editor displaying a section heading, drafted prose with two inline citation pills, and a lightweight popover inspecting an active citation: `"Linked passage — p. 31"` with an excerpt from the source PDF.
  - Step 5: Rendered as a focused typographic concluding step beneath Step 4 with visual tags representing export formats (`Word .docx`, `Google Docs`, `LaTeX .tex`, `BibTeX .bib`).

### Section 4: Offline
- Component: Semantic `<section id="offline">`.
- Copy verbatim:
  - H2: `Your library lives on your computer.`
  - Body: `Notebarn works without an account or an internet connection. Your papers, notes, and highlights are stored locally in open formats you can export at any time. There is no cloud sync or cloud storage: your library stays on your computer.`
  - Statements:
    - `Works on a plane.`
    - `No account to start.`
    - `Export everything, any time.`
- Visual: Minimal local-first architecture diagram built with pure CSS and hairline SVG borders. Displays a laptop container labeled "Local computer" connected via a dashed hairline labeled "Optional, your own key" to a dashed secondary box labeled "AI features": they use your own OpenAI key; you see what will be sent before anything leaves your computer.

### Section 5: Citations
- Component: Semantic `<section id="citations">`.
- Copy verbatim:
  - H2: `Citations you can check.`
  - Body: `Before you submit, Notebarn checks that each reference exists, that its details match, and that the paper hasn't been retracted. It also points to the passage a citation relies on, so you can confirm it says what you claim.`
  - Note: `Checks flag issues for you to review. They don't replace reading the paper.`
- Mockup: **Mock F (Citations check)**
  - Spec: Reference verification table listing 5 citations with non-color-dependent status badges (icon plus text label):
    - Row 1: `Found` (check icon + green badge)
    - Row 2: `Details differ` (alert icon + yellow badge) with note: `Published year differs from the source: 2021 vs 2022`
    - Row 3: `Retracted` (cross icon + red badge) with note: `Retraction notice issued March 2024`
    - Row 4: `Passage not found` (dash icon + neutral gray badge) with note: `Cited claim not located on specified page 14`
    - Row 5: `Found` (check icon + green badge)
  - Bottom caption note rendered in 13 px secondary text: `Checks flag issues for you to review.`

### Section 6: AI
- Component: Semantic `<section id="ai">`.
- Copy verbatim:
  - H2: `AI that shows its sources.`
  - Body: `Ask questions across a paper, a collection, or your whole library. Every answer links to the page it came from. AI is optional and uses your own OpenAI key, and you can turn AI off completely whenever you like.`
  - Second paragraph: `Without a key, AI is off and the rest of the app is unchanged.`
- Mockup: **Mock G (AI chat)**
  - Spec: Quiet chat container with user prompt bubble (`"What mechanisms drive soil carbon loss under tillage?"`), followed by a structured response paragraph containing two inline source pills (`Okafor 2024, p. 14` and `Rao 2023, p. 31`). Beneath the answer, a 12 px secondary status line displays: `Using your own OpenAI key`.

### Section 7: Free and open source
- Component: Semantic `<section id="free">`.
- Copy verbatim:
  - H2: `Free, offline, and open source.`
  - The app card: `The desktop app for macOS and Windows: your library, reader, notes, databases, canvas, search, citations, and export. Free, with nothing to buy. Works offline with no account.`
  - AI card, titled `AI is optional`: `AI features with page-level sources use your own OpenAI key, kept on your computer. You see what will be sent before anything leaves it, and you can turn AI off completely. Without a key, AI is off and the rest of the app is unchanged.`
- Visual: A calm two-card grid with hairline borders and no call-to-action buttons.

### Section 8: FAQ
- Component: Semantic `<section id="faq">`.
- Copy verbatim (rendered inside semantic `<details>` and `<summary>` elements):
  - Q: `When will Notebarn be available?`
    A: `We're building it now and don't have a release date yet. To hear when it's ready, write to hello@notebarn.in.`
  - Q: `Which computers does it run on?`
    A: `macOS and Windows.`
  - Q: `Is it free?`
    A: `Yes. The app is free to use offline, with no account. AI features are optional and paid, and free users get no AI. AI plans are coming.`
  - Q: `Can I bring my Zotero library?`
    A: `Yes. Zotero import is planned for the first release.`
  - Q: `Will you train AI on my notes or papers?`
    A: `Notebarn doesn't use your content to train models. Your library stays on your computer. If you use AI, the text you approve in the "what will be sent" preview is sent to OpenAI under its API terms, and Notebarn doesn't keep it.`
  - Q: `Will it work with Word and Google Docs?`
    A: `We want to build add-ins for both, but they depend on a technical check that isn't finished, so we can't promise them for the first release.`
  - Q: `Does it sync across computers?`
    A: `No. Notebarn has no cloud sync or cloud storage, and no account is needed to use it. Your library stays on your computer.`
  - Q: `How does AI work, and what will it cost?`
    A: `AI is optional and uses your own OpenAI key. You pay OpenAI directly for what you use. Without a key, AI is off and the rest of the app is unchanged.`
  - Q: `How do I hear about updates?`
    A: `Write to hello@notebarn.in.`

### Section 9: Footer
- Component: Semantic `<footer>`.
- Copy verbatim:
  - `© 2026 Notebarn · hello@notebarn.in`
- Hairline top border, 48 px vertical padding, left-aligned layout.

---

## 5. The one memorable moment: Orchestrated hero animation

The page deliberately uses a single, non-repeating orchestrated micro-demonstration inside Hero Mock A to illustrate the product's core value proposition: turning a passage you read into an active thought on your canvas.

### Orchestration sequence

1. Initial rest (0 ms to 100 ms):
   The hero window settles into view on page load. All mockup panes are visible at rest. The target sentence in the middle PDF pane has no background color.
2. The highlight sweep (100 ms to 500 ms, duration 400 ms):
   A warm yellow highlight (`#fbf1c7` light / `#3d3416` dark) sweeps smoothly from left to right across the sentence: `"Soil carbon dynamics under cover cropping"`.
   Technical implementation: CSS `clip-path: inset(0 100% 0 0)` animating to `clip-path: inset(0 0 0 0)` with timing curve `cubic-bezier(0.2, 0, 0, 1)`.
3. The canvas card slide (450 ms to 750 ms, duration 300 ms):
   Slightly overlapping the conclusion of the highlight sweep, a note card appears in the right canvas pane, sliding in 16 px from the left (`transform: translateX(-16px)` to `transform: translateX(0)`) while fading from `opacity: 0` to `opacity: 1`. The card quotes the highlighted sentence.
4. The citation chip resolve (750 ms to 1050 ms, duration 300 ms):
   The source badge `p. 14` in the PDF reader and the `Okafor et al., 2024` citation chip on the canvas card fade in (`opacity: 0` to `1`), visually establishing the persistent link between source page and research note.
5. Settled completion (1050 ms onwards):
   Total animation duration is 1050 ms (well within the 1.2 s budget). CSS `animation-fill-mode: both` (or `forwards`) locks the final state permanently into place. The animation never loops, does not restart on scroll, and does not attach continuous timers to the browser main thread.

### Accessibility and reduced motion rule

The entire animation sequence is declared strictly within:
```css
@media (prefers-reduced-motion: no-preference) {
  /* animation keyframes and transitions */
}
```
Under `@media (prefers-reduced-motion: reduce)`, no keyframes run. The highlight is rendered fully visible immediately on paint, the canvas card is fully positioned at `opacity: 1`, and all citation chips are displayed in their settled final states with zero delay or motion.

---

## 6. Defaults check: Eliminating generic AI landing page tropes

Generic landing pages generated by automated tools consistently suffer from predictable, homogenizing design patterns. The table below lists these defaults and details the deliberate design choices made for Notebarn instead.

| Generic landing page default | What Notebarn does instead | Why this change was made |
|---|---|---|
| Identical rounded card grids (3 or 4 cards in a row with icons, titles, and uniform padding for all features). | Asymmetric, document-style structural rhythm. Section 2 is an unboxed 720 px prose reading block; Section 3 uses alternating narrative rows; Section 4 uses a split diagram; Section 7 uses a calm comparison table without card containers. | Academic research is diverse and deep. Fitting every idea into identical squarish cards trivializes the workflow and feels like a generic marketing template. |
| Trendy gradient washes, blurred colored orbs (mesh gradients), and glowing border highlights. | Strict monochrome palette (`#ffffff` / `#191918`) with 1 px hairline borders (`rgba(43, 42, 39, 0.09)`) and a single physical brand accent (barn red `#b4372e`). | A research tool must project calm, clarity, and seriousness. Distracting decorative gradients cause visual fatigue and contradict Notion's quiet document-first aesthetic. |
| ALL-CAPS eyebrow labels above section headings (e.g., `FEATURES`, `HOW IT WORKS`, `PRIVACY FIRST`). | Clean typographic hierarchy using left-aligned sentence-case headings (`H2: Research lives in too many places.`, `H2: Citations you can check.`) with zero eyebrow chips or uppercase tags. | Eyebrow badges clutter the vertical flow and read like advertising boilerplate. Direct sentence-case titles are confident and respectful of the reader's time. |
| Numbered circular step markers (1, 2, 3...) applied arbitrarily to parallel features that are not a sequence. | Numbers are strictly reserved for the 5-step Flow section (`1 Collect`, `2 Read`, `3 Think`, `4 Write`, `5 Cite`) where research drafting is an actual sequential journey. Other sections use semantic headings and unnumbered statements. | Arbitrary numbers falsely imply a mandatory chronological sequence where none exists, confusing users about how features relate. |
| Scroll-triggered entrance animations (IntersectionObserver triggering `opacity: 0; translateY(30px)` fade-ups on every card, paragraph, and heading). | Zero scroll-triggered animations. All content is pre-rendered and readable in place immediately upon scrolling. The only non-user-triggered motion on the entire site is the single 1.1 s hero window demonstration. | Scroll-triggered fades introduce artificial friction, lag on lower-powered laptops, and distract readers attempting to skim or evaluate product information. |
| Decorative arrows ("→" or SVG chevrons) appended to every link, button, and teaser. | Standard semantic hyperlinks with subtle underlines on hover or plain inline email addresses (`hello@notebarn.in`), with no trailing directional arrows. | Notion and academic tools use clean text anchors. Trailing arrows add visual noise without providing navigational utility. |
| Centering everything (centered hero headlines, centered body copy, centered comparison cards, centered footers). | Strict left-aligned text layout across all sections on both desktop and mobile viewports. | Left-aligned text aligns with natural reading habits for academic prose, eliminates jagged reading edges, and creates a disciplined architectural margin. |
| Deceptive marketing calls-to-action (prominent "Get started" buttons that lead to an empty form or "under construction" wall). | Honest "Coming soon" status badge in the header and hero, paired with a transparent `mailto:hello@notebarn.in` invitation to talk directly to the builder. | Trust is the paramount requirement for a reference manager and citation tool. Starting with misleading hooks permanently degrades credibility. |

---

## 7. Open questions for the founder

1. Public data promise wording: In the FAQ, the line `Will you train AI on my notes or papers? — No. Your content is not used to train models. (Founder: confirm this promise before launch.)` contains an explicit prompt instruction requiring founder confirmation. Should this question be published on the live landing page during Phase 0 with the parenthetical note omitted, or should the question remain hidden until backend model agreements and legal terms are finalized?
2. Step 5 (Cite) visual presentation: Appendix A specifies 5 steps in the Flow section (`1 Collect`, `2 Read`, `3 Think`, `4 Write`, `5 Cite`), while Prompt 0.4 specifies mocks B, C, D, and E for steps 1 through 4, and Prompt 0.5 directs Step 5 to be rendered as "the export line as text only under step 5". Does the founder prefer Step 5 as a standalone horizontal callout row beneath Step 4, or should it feature small inline format badges (Word, Google Docs, LaTeX, BibTeX) to balance the layout?
3. Contact link mailto subject line: For `mailto:hello@notebarn.in`, should we append a convenient default subject parameter (for example, `mailto:hello@notebarn.in?subject=Notebarn%20updates`) to help organize incoming inquiries from researchers, or keep the link as a bare `mailto:hello@notebarn.in`?
4. Cloudflare DNS status: For Prompt 0.7 deployment, has the domain `notebarn.in` already been delegated to Cloudflare nameservers, or will DNS setup be completed during the Phase 0.7 runbook execution?
