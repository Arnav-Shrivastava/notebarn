# Phase 0 — Repo and Landing Page (Antigravity prompts)

Run these **in order, one at a time**. Each prompt is self-contained: paste it whole. Each ends with commits and a push.

**Before you start:** the empty private GitHub repo exists, you have Git + Node installed, and the pack contents are in your local `notebarn/` folder (see `START-HERE.md`).

**Landing page decisions (already made):**
- Single static page in `apps/landing/`, plain HTML + CSS + a little JavaScript. Tailwind via the pinned CDN script (swapped for compiled CSS in a later phase).
- "Coming soon" state. No sign-up form and no "Start free" button. A `mailto:` contact link only. (Optional waitlist: Prompt 0.8.)
- Looks and feels like Notion: calm, white, hairline lines, product shown through built UI mockups. Original assets and copy.
- Hosted on Cloudflare Pages through GitHub integration, custom domain `notebarn.in`.

---

## Prompt 0.1 — Bootstrap the repository

```text
Read AGENTS.md and docs/05-git-workflow.md first.

GOAL
Turn this folder into a clean git repository and push the first commits to GitHub.

VALUES (use exactly these; if any still says PASTE, stop and ask me)
- GITHUB_REPO_URL: PASTE
- GIT_NAME: PASTE
- GIT_EMAIL: PASTE

STEPS
1. Check `git --version` and `node --version`. Check `gh --version` (optional; note if missing).
2. If there is no .git folder: `git init -b main`. Set user.name and user.email for THIS repo only (git config without --global) using the values above.
3. Create `.gitignore` per docs/05-git-workflow.md (node, Rust/Tauri, wrangler, env files except .env.example, OS and IDE junk, local databases, logs, coverage, dist).
4. Create `.editorconfig` (utf-8, lf, 2 spaces, final newline, trim trailing whitespace) and `.gitattributes` (`* text=auto eol=lf`, mark png/jpg/woff2/pdf/ico as binary).
5. Create `LICENSE` as a proprietary notice: "Copyright (c) 2026 Notebarn. All rights reserved." (No open-source license yet.)
6. Create the root `README.md`: project one-liner (from docs/01-product-context.md), status "Phase 0: landing page", a short "Repository layout" section, and pointers to docs/ and prompts/. Keep it under 60 lines.
7. Create folders with a `.gitkeep` where empty: apps/landing, apps/desktop, apps/api, packages/ui, packages/core.
8. Create `.github/pull_request_template.md` using the template in docs/05-git-workflow.md.
9. Make these commits (Conventional Commits):
   - `chore: initialize repository`  (gitignore, editorconfig, gitattributes, license, folders)
   - `docs: add product context, tech stack, design system, roadmap and git workflow`
   - `chore: add agent rules and ship workflow`  (AGENTS.md, .agents/)
   - `docs: add root readme and pull request template`
10. `git remote add origin <GITHUB_REPO_URL>` then `git push -u origin main`.
11. Verify: `git status` is clean, `git log --oneline` shows 4 commits, and the push succeeded.

CONSTRAINTS
- Commit directly to main for this prompt only.
- Do not create any other files. Do not commit secrets. Do not touch global git config.
- If push fails because of authentication, stop and tell me what to run (for example `gh auth login`); do not ask for tokens.

ACCEPTANCE
- GitHub shows the 4 commits and the folder structure.
- Working tree clean. No file contains secrets.

REPORT
List commits, the remote URL, and anything that needs my action.
```

---

## Prompt 0.2 — Landing page design plan (no code yet)

```text
Read AGENTS.md, docs/01-product-context.md, and docs/03-design-system.md.

GOAL
Before writing any page code, produce a short design plan for the Notebarn landing page and review it against generic "AI-made landing page" defaults.

BRANCH
git switch -c phase-0/landing-plan

DELIVERABLE
Create `docs/landing-design-plan.md` containing:
1. Subject, audience, and the page's single job (tell researchers what Notebarn is and that it's coming; give a way to write to us).
2. Design tokens for the page, derived from docs/03-design-system.md: 4–6 named colors with hex values (light and dark), type roles (Inter UI font, self-hosted), spacing scale, radius, shadow.
3. Layout concept in one sentence per section plus an ASCII wireframe for desktop and one for mobile. State alignment per section (left-aligned text; do not center everything).
4. The section list and, for each section, which product mockup it uses (see Appendix A below for the copy and Prompt 0.4 for mockup specs).
5. The ONE memorable moment: a single orchestrated hero animation (a highlight sweeps across a sentence in a PDF mock, then a card slides into the canvas mock). It plays once on load, never loops, and is disabled under prefers-reduced-motion.
6. A "defaults check": list any part of the plan that resembles the generic default for landing pages (identical rounded cards in a row, gradient washes, ALL-CAPS eyebrow labels above headings, numbered markers where the content is not a sequence, scroll-triggered fade-ups on every section, "→" appended to links) and say what you changed instead.
7. Open questions for me.

COPY
Use the copy in Appendix A of prompts/00-phase-0-landing.md verbatim. If a line breaks the layout, propose an edit in the plan; don't silently rewrite.

CONSTRAINTS
- No page code in this prompt.
- Sentence case. No exclamation marks. No emoji.

COMMIT AND PUSH
- `docs(landing): add landing page design plan`
- `git push -u origin phase-0/landing-plan`
- Do not merge. Print the PR/compare link.

ACCEPTANCE
- The plan is specific enough that a different engineer could build the page from it.
- Section 6 lists real changes, not "none".
```

After you review and approve the plan, merge the PR (or tell the agent "merge it").

---

## Prompt 0.3 — Page foundation and hero

```text
Read AGENTS.md, docs/03-design-system.md, and docs/landing-design-plan.md.

GOAL
Create the landing page foundation and the hero section (without the animation; that comes in 0.5).

BRANCH
git switch main && git pull --ff-only && git switch -c phase-0/landing-foundation

FILES to create under apps/landing/
- index.html
- assets/fonts/ (self-hosted Inter variable woff2, latin subset; get it from the @fontsource-variable/inter npm package in a temp folder, copy only the woff2 file(s) and its OFL license text, then delete the temp folder)
- assets/css/tokens.css (the CSS variables from docs/03-design-system.md: light, dark via prefers-color-scheme, and [data-theme] overrides)
- assets/css/site.css (small custom CSS that Tailwind utilities don't cover: mock windows, focus rings, prose width)
- assets/js/theme.js (theme toggle: light / dark / system, persists in localStorage inside try/catch; sets data-theme on <html>; runs an inline early script in <head> to avoid a flash)
- favicon.svg (our barn-from-a-page mark, single color, works at 16 px)

HEAD
- lang="en", UTF-8, viewport meta with viewport-fit=cover, title "Notebarn — read, think, and cite in one workspace", meta description from Appendix A, theme-color for light and dark.
- Tailwind via ONE script tag: https://cdn.tailwindcss.com/3.4.17 (pinned exactly). Configure Tailwind inline (tailwind.config) to map colors, radii, and font family to the CSS variables so utilities use tokens, not raw hex.
- Preload the Inter woff2 and declare @font-face with font-display: swap and a real fallback stack.
- No other third-party requests.

BODY (this prompt)
- Skip link to main content.
- Header (sticky, 56 px, hairline bottom border, blurred page background): mark + wordmark "Notebarn" on the left; anchor links (How it works, Offline, Citations, FAQ) in the center on desktop; on the right a "Coming soon" status badge and the theme toggle. On mobile the anchor links collapse into a simple menu button (details/summary is fine; no heavy JS).
- Hero: left-aligned H1, sub copy, the status line, and the contact line, all from Appendix A. Under it on desktop (right on wide screens), reserve the area for the product window mock (an empty framed container with the correct aspect ratio and a skeleton; the mock is built in 0.4).
- Page max width 1120 px, generous vertical rhythm (96 px between major sections on desktop, 64 px on mobile).

QUALITY
- Semantic landmarks (header, main, footer, nav). One H1. Visible focus ring using --focus-ring. Color contrast 4.5:1.
- No horizontal scroll at 360 px.

COMMIT AND PUSH
- `feat(landing): add page scaffold, tokens, self-hosted font and theme toggle`
- `feat(landing): add header and hero section`
- `git push -u origin phase-0/landing-foundation` ; print the PR/compare link. Do not merge.

VERIFY (use the browser)
- Open the page at 360, 768, 1280 px in light and dark. Take a screenshot of each and tell me what you see and what you fixed.
- DevTools Network tab: confirm the only external request is the Tailwind CDN script.

ACCEPTANCE
- Header and hero match the design plan. Theme toggle works and persists; no flash on reload.
- Keyboard: Tab reaches skip link, nav, toggle in order.
```

---

## Prompt 0.4 — Product mockups (built in HTML/CSS)

```text
Read AGENTS.md, docs/03-design-system.md, docs/landing-design-plan.md, and the current apps/landing files.

GOAL
Build the product mockups the page uses to show Notebarn. They are decorative illustrations made from HTML and CSS (no images, no screenshots, no real brand names, logos, or real papers).

BRANCH
git switch main && git pull --ff-only && git switch -c phase-0/landing-mockups

GENERAL RULES FOR ALL MOCKS
- Each mock is a reusable `.win` component: rounded window (radius 10 px), hairline border, soft popover shadow, tiny window chrome (three neutral dots are fine), content using the real design tokens (so it follows light/dark automatically).
- Mark each mock `aria-hidden="true"` and `role="presentation"`; the surrounding text carries the meaning.
- Use fictional content only: invent papers like "Soil carbon dynamics under cover cropping" by "Okafor, Lindqvist, Rao" (2024). Make content plausible and varied, not lorem ipsum.
- Mock text uses the real UI scale (14 px UI text, 12 px captions). Do not use tiny unreadable text; if a mock needs to be smaller on mobile, scale the whole mock with CSS transform from a fixed design width instead of reflowing it.
- Everything non-interactive: no hover states, no cursors.

MOCKS TO BUILD (each as an HTML snippet plus CSS in assets/css/site.css or assets/css/mocks.css)
A. Hero window: three panes. Left: sidebar with workspace name "Thesis", rows Search, Library (128), Reading queue (6), Projects, then a small page tree (Literature review, Methods notes, Chapter 2 draft). Middle: a PDF page with 10–12 lines of text bars and one real-looking sentence highlighted yellow with a small "p. 14" chip. Right: a canvas pane with three note cards and two connector lines; one card quotes the highlighted sentence and shows a citation chip "Okafor et al., 2024".
B. Collect: a database table view with columns Title, Authors, Year, Status (tags: To read, Reading, Done in different block colors), 6 rows, a header row with column icons, and a row hover state shown on one row.
C. Read: PDF page with highlights in 3 colors, and a right annotations list with page chips.
D. Think: canvas with 6 cards (quote card, note card, paper card with citation chip), 2 sections with titles, and curved connectors with labels.
E. Write: an editor page with a heading, a paragraph containing two citation chips, and a small popover showing "Linked passage — p. 31" with a short quoted line.
F. Citations check: a list of 5 references with status badges: Found (green), Details differ (yellow), Retracted (red), Passage not found (gray). Each row has a short explanation line ("Published year differs from the source: 2021 vs 2022"). Include an icon plus text on every badge (never color alone). Add a caption under the mock: "Checks flag issues for you to review."
G. AI chat: a question bubble, an answer paragraph with two source chips ("Okafor 2024, p. 14", "Rao 2023, p. 31"), and a "Using your own API key" small line.

DO NOT
- Reuse the same card/box style for everything. Vary scale and structure between mocks.
- Add animation here.

COMMIT AND PUSH (one commit per mock group)
- `feat(landing): add hero window mock`
- `feat(landing): add library and reader mocks`
- `feat(landing): add canvas and editor mocks`
- `feat(landing): add citation check and ai chat mocks`
- Push the branch, print the PR/compare link. Do not merge.

VERIFY
- Create a temporary page `apps/landing/mocks-preview.html` showing all mocks in light and dark. Screenshot both. Then delete the file before the last commit.

ACCEPTANCE
- All seven mocks render correctly in both themes with real tokens, contain varied believable content, and have no console errors.
```

---

## Prompt 0.5 — Compose the page, animation, FAQ, footer

```text
Read AGENTS.md, docs/landing-design-plan.md, and apps/landing.

GOAL
Assemble the full page from the plan and the mockups, add the single hero animation, the FAQ, and the footer.

BRANCH
git switch main && git pull --ff-only && git switch -c phase-0/landing-compose

SECTIONS (copy from Appendix A, in this order)
1. Hero with mock A
2. Problem ("Research lives in too many places") — text only, left-aligned, generous whitespace
3. Flow ("From paper to paragraph, without leaving") — five steps Collect, Read, Think, Write, Cite. These ARE a sequence, so numbering is appropriate. Alternate layout: text left/mock right, then reversed. Mocks: B, C, D, E, then the export line as text only under step 5.
4. Offline ("Your library lives on your computer") — text with three short statements, and a plain visual (a simple diagram: laptop box with a library inside, a dashed line to an optional "cloud sync" box). Built with CSS/inline SVG.
5. Citations ("Citations you can check") — text + mock F
6. AI ("AI that shows its sources") — text + mock G
7. Pricing stance ("Free to use offline. Pay for sync and AI.") — a calm two-column comparison of what's free vs paid, no prices, no buttons
8. FAQ — use <details>/<summary> (no JS), keyboard accessible
9. Footer — © 2026 Notebarn, contact email, theme toggle repeated is unnecessary

ANIMATION (the only non-user-triggered motion on the page)
- In hero mock A: after first paint, a yellow highlight wipes across one sentence (400 ms), then a card slides into the canvas pane from the left (300 ms), then the "p. 14" chip fades in. Total under 1.2 s. Runs once. Use CSS animations with animation-fill-mode: both. Wrap in @media (prefers-reduced-motion: no-preference); under reduce, show the final state immediately.
- No other entrance animations. Hover and focus transitions at 100–150 ms are fine.

LAYOUT DISCIPLINE
- Don't turn sections into identical card rows. Vary rhythm: long text blocks, split layouts, one full-width statement.
- Headings in sentence case; no eyebrow labels above headings; no ALL CAPS labels; no middle-dot joined meta strings; no appended arrows on links.

COMMIT AND PUSH
- `feat(landing): add problem, flow and offline sections`
- `feat(landing): add citations, ai and pricing sections`
- `feat(landing): add faq and footer`
- `feat(landing): add hero highlight animation with reduced-motion support`
- Push, print link, do not merge.

VERIFY
- Screenshots at 360, 768, 1280, 1920 px in light and dark. Describe any issue and fix it.
- Record whether the animation plays once and whether reduced-motion shows the final state (emulate in DevTools).

ACCEPTANCE
- Full page matches the plan and the copy. No console errors. No horizontal scroll at 360 px. Animation behaves as specified.
```

---

## Prompt 0.6 — Quality pass: accessibility, SEO, performance, security headers

```text
Read AGENTS.md and apps/landing.

GOAL
Bring the page to production quality.

BRANCH
git switch main && git pull --ff-only && git switch -c phase-0/landing-quality

TASKS
1. Accessibility: audit with the browser (Lighthouse + manual keyboard pass). Fix heading order, landmarks, link text, focus order, contrast (both themes), tap targets (min 44 px on mobile), alt/aria usage, language attribute. Verify <details> FAQ works with keyboard and screen-reader semantics.
2. SEO and sharing: title, meta description, canonical URL (https://notebarn.in/), Open Graph and Twitter card tags, `theme-color`, JSON-LD (Organization + SoftwareApplication with applicationCategory "ReferenceApplication" or closest valid value, operatingSystem "macOS, Windows", and offers omitted since pricing isn't public).
3. Social image: create `apps/landing/og.html` (1200×630, our mark, wordmark, headline, light theme). Use the browser to screenshot it to `apps/landing/assets/img/og.png` (under 300 KB). Keep og.html out of the deployed set by moving it to `docs/design/og.html`.
4. Favicons: `favicon.svg`, `favicon.ico` (32), `apple-touch-icon.png` (180), `site.webmanifest`.
5. `robots.txt` (allow all, link to sitemap), `sitemap.xml` (home only), `404.html` styled like the site with a link home.
6. Cloudflare Pages files:
   - `_headers`: `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`; long immutable cache for /assets/*; short cache for HTML. Do NOT add a strict Content-Security-Policy yet (the Tailwind CDN script needs inline config); add a TODO note in docs/deploy-landing.md that CSP arrives when Tailwind is compiled in a later phase.
   - `_redirects`: redirect `/index.html` to `/` (301).
7. Performance: no layout shift, preload only the font, no blocking resources besides the Tailwind script, defer other JS, images (if any) with width/height. Target Lighthouse mobile ≥ 95 for Performance, Accessibility, Best Practices, SEO. If the CDN Tailwind script makes Performance miss the target, report the score and what a compiled-CSS build would gain; do not switch approach without asking me.
8. Remove any unused CSS/JS. Validate HTML (e.g., with the W3C validator or an html-validate run) and fix errors.

COMMIT AND PUSH (separate commits)
- `fix(landing): improve accessibility and keyboard behavior`
- `feat(landing): add seo metadata, structured data and social image`
- `feat(landing): add favicons, robots, sitemap and 404`
- `build(landing): add cloudflare pages headers and redirects`
- `perf(landing): tune loading and remove unused assets`
- Push, print link, do not merge.

ACCEPTANCE
- Lighthouse scores reported for mobile and desktop. Zero accessibility errors in automated checks. HTML validates. Only external request: the pinned Tailwind script.
```

---

## Prompt 0.7 — Deploy on Cloudflare Pages and set up the domain

This prompt produces the deployment runbook. **You** perform the dashboard steps; the agent writes the doc and verifies the result.

```text
Read AGENTS.md and apps/landing.

GOAL
Write the deployment runbook for the landing page and verify the live site once I've deployed it.

BRANCH
git switch main && git pull --ff-only && git switch -c phase-0/landing-deploy

DELIVERABLE
Create `docs/deploy-landing.md` with these exact steps for me to follow in the Cloudflare dashboard, each with what I should see afterward:
1. Cloudflare dashboard → Workers & Pages → Create → Pages → Connect to Git → choose the notebarn repo.
2. Project name `notebarn-landing`. Production branch `main`. Framework preset: None. Build command: (empty). Build output directory: `apps/landing`. Enable preview deployments for all branches.
3. After the first deploy, open the *.pages.dev URL and run the verification checklist below.
4. Custom domain: add `notebarn.in` (zone must use Cloudflare DNS; if the domain is registered elsewhere, change nameservers first). Add `www.notebarn.in` and redirect it to the apex with a Redirect Rule (301). Confirm HTTPS works and "Always use HTTPS" is on.
5. Email: Email → Email Routing → add `hello@notebarn.in` forwarding to my personal inbox; verify the destination address; send a test mail.
6. Analytics (optional, privacy-friendly): enable Cloudflare Web Analytics (no cookies). Skip if I decide on no analytics.
7. Alternative manual deploy (fallback): `npx wrangler pages deploy apps/landing --project-name notebarn-landing`.
8. A "Known follow-ups" list: CSP after Tailwind is compiled; replace the Tailwind CDN script; add privacy policy page before any data collection.

VERIFICATION CHECKLIST (put in the doc)
- Home loads over HTTPS on notebarn.in and www redirects to it.
- Response headers contain the security headers from `_headers`.
- 404 page shows for a random path.
- robots.txt and sitemap.xml resolve.
- Social preview works (paste the URL into a link-preview tool).
- Lighthouse mobile scores match Prompt 0.6.
- Email to hello@notebarn.in arrives.

When I tell you the live URL, run the checks you can run from the terminal (curl -I for headers, robots, sitemap, 404) and report results.

COMMIT AND PUSH
- `docs(landing): add cloudflare pages deployment runbook`
- Push, print link, do not merge.
```

After merging, every push to `main` redeploys the site, and each branch gets a preview URL you can use to review future changes.

---

## Prompt 0.8 — (Optional) Waitlist with Pages Functions + D1

Do this **only if you decide to collect emails**. The current design deliberately has no sign-up form. Without it, the page captures no interest data.

```text
Read AGENTS.md and apps/landing.

GOAL
Add an email waitlist that stores addresses in Cloudflare D1 using a Pages Function. Privacy-first and abuse-resistant.

BRANCH
git switch main && git pull --ff-only && git switch -c phase-0/waitlist

REQUIREMENTS
- Form in the hero (one email input + "Notify me" button) and the footer. Works without JavaScript (plain POST with redirect to a thank-you state) and is enhanced with fetch.
- `apps/landing/functions/api/waitlist.ts`: POST only. Validate email (length, format), normalize (trim, lowercase), reject disposable-looking junk minimally, honeypot field, per-IP rate limit (use a simple D1 or KV counter), Cloudflare Turnstile verification (secret in env var TURNSTILE_SECRET, site key in a public env var).
- D1 table `waitlist(id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL, source TEXT, consent INTEGER NOT NULL)`; migration file in `apps/landing/migrations/0001_waitlist.sql`.
- Store only what is needed. Show a clear one-line consent notice under the form ("We'll email you once when Notebarn opens. No spam."). Add a plain privacy page `privacy.html` describing exactly what is stored and how to be removed (email hello@notebarn.in).
- Responses: 200 for success AND duplicates (don't reveal whether an email exists), 400 for invalid input, 429 for rate limit. Never log email addresses.
- `.dev.vars.example` listing needed variables. Update `docs/deploy-landing.md` with steps to create the D1 database, bind it as `DB`, set secrets, and run the migration.
- Tests for the validation function (Vitest).

COMMIT AND PUSH
- `feat(landing): add waitlist form with progressive enhancement`
- `feat(landing): add waitlist pages function with d1 storage and turnstile`
- `docs(landing): document waitlist setup and add privacy page`
- Push, print link, do not merge.

ACCEPTANCE
- Submitting a valid email stores one row; duplicates don't create rows; invalid and rate-limited requests behave as specified; works with JS disabled; no email addresses in logs.
```

---

## Prompt 0.9 — Wrap up Phase 0

```text
Read AGENTS.md, docs/04-roadmap.md, and the git log.

GOAL
Close Phase 0 cleanly.

BRANCH
git switch main && git pull --ff-only && git switch -c phase-0/wrap-up

TASKS
1. Update root README.md: live URL, repository layout as it exists now, how to preview the landing page locally (`npx serve apps/landing` or equivalent), and how deployment works.
2. Update docs/04-roadmap.md status board and START-HERE.md status table: Phase 0 → Complete (include the date and the live URL).
3. Create `CHANGELOG.md` with a Keep a Changelog style entry for 0.1.0 (landing page).
4. Confirm `git status` is clean and CI-less checks pass (HTML validation).
5. After I merge the PR, create an annotated tag and release when I say "tag it":
   - `git tag -a v0.1.0-landing -m "Phase 0: repository and landing page live"`
   - `git push origin v0.1.0-landing`
   - `gh release create v0.1.0-landing --title "v0.1.0 — Landing page" --notes-file <short notes>` if gh is available.

COMMIT AND PUSH
- `docs: mark phase 0 complete and add changelog`
- Push, print link, do not merge.

REPORT
Summarize what exists, what remains manual for me (domain, email routing), and the first three items of Phase 1.
```

---

## Appendix A — Landing page copy (source of truth)

Sentence case throughout. No exclamation marks. Edits need my approval.

**Meta description:** Notebarn brings your reference library, PDF reader, notes, and visual canvas together. It works offline and checks your citations before you submit. Coming soon for macOS and Windows.

**Header:** Notebarn · links: How it works, Offline, Citations, FAQ · badge: Coming soon

**Hero**
- H1: Read, think, and cite in one workspace.
- Sub: Notebarn brings your reference library, PDF reader, notes, and visual canvas together. It works offline on your computer, and it checks your citations before you submit.
- Status line: Coming soon for macOS and Windows.
- Contact line: Want to hear when it's ready? Write to hello@notebarn.in. (mailto link)

**Problem**
- H2: Research lives in too many places.
- Body: You find a paper in one tool, store it in another, read it in a third, take notes in a fourth, and write in a fifth. Every hop loses context. Most people end up with a search engine, a reference manager, a PDF reader, a notes app, a whiteboard, an AI chat, and a word processor, and nothing connects them.

**Flow**
- H2: From paper to paragraph, without leaving.
- 1 Collect — Save papers from your browser or import your Zotero library. Details fill in automatically.
- 2 Read — Highlight in the built-in reader. Every highlight remembers its page.
- 3 Think — Turn highlights into cards. Arrange them on a canvas, link them to notes, and see how your ideas connect.
- 4 Write — Draft with citations that stay linked to the passage they came from.
- 5 Cite — Export to Word, Google Docs, or LaTeX in the citation style your journal asks for.

**Offline**
- H2: Your library lives on your computer.
- Body: Notebarn works without an account or an internet connection. Your papers, notes, and highlights are stored locally in open formats you can export at any time. Turn on sync when you want your library on more than one device.
- Statements: Works on a plane. No account to start. Export everything, any time.

**Citations**
- H2: Citations you can check.
- Body: Before you submit, Notebarn checks that each reference exists, that its details match, and that the paper hasn't been retracted. It also points to the passage a citation relies on, so you can confirm it says what you claim.
- Note: Checks flag issues for you to review. They don't replace reading the paper.

**AI**
- H2: AI that shows its sources.
- Body: Ask questions across a paper, a collection, or your whole library. Every answer links to the page it came from. Use our credits or your own API key, and turn AI off completely whenever you like.

**Pricing stance**
- H2: Free to use offline. Pay for sync and AI.
- Free column: The desktop app, your library, reader, notes, canvas, search, and export.
- Paid column: Cloud sync and storage, AI features, and shared workspaces for labs.

**FAQ**
- When will Notebarn be available? — We're building it now. We plan to open it to a first group of university users before a public release.
- Which computers does it run on? — macOS and Windows.
- Is it free? — The offline app is free. Sync, storage, AI, and team features are paid.
- Can I bring my Zotero library? — Yes. Zotero import is planned for the first release.
- Will you train AI on my notes or papers? — No. Your content is not used to train models. *(Founder: confirm this promise before launch.)*
- Will it work with Word and Google Docs? — Add-ins for both are planned.
- How do I hear about updates? — Write to hello@notebarn.in.

**Footer:** © 2026 Notebarn · hello@notebarn.in
