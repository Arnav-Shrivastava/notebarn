# Notebarn private alpha: guide for testers

> **Updated 2026-12-09 (`docs/adr/0010-open-source.md`):** Notebarn is open source and nothing is paid. There are no accounts. AI uses your own OpenAI key only. Parts that described the removed hosted service were deleted.

Thank you for trying Notebarn early. This guide tells you how to install it, how to keep your work safe, how to report a problem, and what does not work yet. Please read "Back up first" before you put anything you care about in it.

## What this is

Notebarn is a desktop app for students and researchers. It keeps your reading library, your notes and your tasks in one place, on your own computer. Notebarn needs no account and has no sync and no cloud: nothing leaves your computer unless you ask for something that needs the internet (looking up a DOI, for example). AI is optional and uses your own OpenAI key (see "AI with your own key" below).

## Install

Follow [INSTALL.md](../INSTALL.md). Release builds are not code-signed, so your computer will warn you; only run a file you got from the release page or directly from the maintainers, and check its SHA-256.

- Notebarn needs about 300 MB of disk space plus room for your library.

The first time you open it you are asked whether to try sample data or start empty. Sample data is a few example papers, notes and tasks; remove it with one click from the banner at the top or from Settings.

## Back up first

This is early software. Bugs are possible, and a bug could lose or damage your data.

1. **Do not use it as the only home of anything you cannot recreate.** Keep your own copies of papers, PDFs and notes elsewhere until you trust it.
2. **Use a spare workspace first.** Try imports on a copy of your notes, not your only copy.
3. **Make a backup before big changes.** Two ways:
   - In the Library, open **Export & Backup**, choose the **Backup** tab, type where the zip file should go (for example `C:\Backups
otebarn-backup.zip`) and create it. It includes your papers and their files.
   - Or close Notebarn and copy its data folder. Settings, **Library & Storage**, shows where it is. This also covers pages, tasks and everything else.

   Do this before importing a large library or vault, and again before moving to a new alpha build.
4. Notebarn also makes its own safety copy before an update that changes how data is stored, and before it removes old items from the Trash. Settings, **Backups**, lists them. Restoring one from inside the app is not available yet; if you need one, ask us.
5. Your data lives in one folder on your computer. Nothing is stored anywhere else.

## How to use it in your first ten minutes

- **Capture a thought from anywhere:** press Ctrl+Shift+Space (Cmd+Shift+Space on a Mac), type, press Enter. It goes to your Inbox.
- **Add papers:** Library, then Add. You can paste a DOI, import a BibTeX, RIS, CSL-JSON or Zotero file, or drop in a PDF.
- **Make a literature review table:** right-click a collection in the Library and choose the literature review option.
- **Take notes:** create a page and type `/` to add blocks. Type `@` to cite a paper, and `[[` to link another page.
- **Plan:** Tasks and Projects are in the sidebar. "Today's note" collects today's tasks and your reading list.
- **Bring your notes in:** Settings, Import and export has Notion and Obsidian importers. Both show a preview first and add everything under one new page you can delete.
- **Study cards:** open a paper, choose **Make a study card** on a highlight in the annotation list and type a question (the highlight is the answer), then open **Study** in the sidebar and press **Study**. Space shows the answer and 1 to 4 say how well you knew it (again, hard, good, easy). This works on every plan, with the network off and no account. With an AI plan, **Make cards with AI** on a deck writes cards from highlights or pages and shows what will be sent first; those cards wait under "Check before studying" until you accept them.
- **Take your notes out:** the same screen exports your whole workspace as Markdown or HTML.

## Reporting a problem

Please report what happened, not only that it broke. A good report has:

1. **What you did**, step by step.
2. **What you expected** and **what happened instead**. Copy any message exactly.
3. **Your system:** Windows or macOS and its version, and the Notebarn version (Settings, **About**).
4. **How often:** once, or every time.
5. **A screenshot** if it helps. Cover anything private before sending it.

Send it to the address you were given for the alpha. Do not send your library files unless we ask; describe the problem in words and, if you can, with a screenshot.

**If you think you lost data, stop and tell us before doing anything else.** Do not delete or move the Notebarn folder. Describe what you did last, and the time. Backups can usually bring it back.

## AI with your own key (optional)

- **You never need an account.** Notebarn has none. Everything works on your computer, with the network off: your library, the reader, notes, databases, the canvas, search and exports. The app sends nothing to any Notebarn server, because there is none.
- **AI is optional.** With no OpenAI key saved, AI is off and nothing else changes. With your key you get: **Ask your sources** (questions answered only from your own papers, each statement with a chip that opens the paper at the page), **reading help** (summary, key claims, methods and limitations, glossary, and Explain on a selection), **Fill with AI** in a literature-review table, **writing help** (rewrite, shorten, tone, outline, translate), **Make cards with AI**, and **find and collect** (describe what you need and it suggests papers from OpenAlex for you to accept). Settings, AI is where you add your key and see why AI is off if it is.
- **How it runs.** The request goes from your computer straight to OpenAI with your own key, and never through a Notebarn server. The key is kept in your operating system's keychain. OpenAI bills you directly for what you use; you can set a spending limit in your OpenAI account.
- **Nothing is sent until you have seen it.** Before each AI action a preview shows where the text goes, the model and the exact words. "Don't ask again" applies to one workspace. Two switches stop everything: "Use AI in Notebarn" in Settings, AI, and a switch for each workspace (a workspace starts off and the first AI action there offers to turn it on).
- **The "No AI" flag.** Mark a paper, page, database, canvas or collection "No AI" from its menu and it, and what is inside it, is never sent to AI. The item shows which flag covers it. It stays searchable on your computer. What you copied out of it into another page belongs to that page, and anything sent before you set the flag cannot be taken back.
- **Check the answers.** AI can be wrong. Open the chips to read the page. Things the AI wrote say "AI-generated, check source" until you confirm them, and when your sources do not support an answer the app says "Not supported by your sources" instead of guessing.
- **Needs no key, no account and no network:** search by meaning (it also finds passages that use other words), reading scanned PDFs on your computer (English only), study cards and their scheduler. **Needs the internet but no key:** "What this paper cites that I don't have", which asks OpenAlex for a paper's reference list by its DOI.

## What does not work yet

Some of this will surprise you, so here it is plainly.

- **No sync.** Your data is on one computer. There is no cloud copy.
- **No mobile app.** Windows and macOS only.
- **AI is new and has been tried on Windows only.** The first measurement of the answers (one model, six papers) found about three citations in four pointing at a page that holds the answer, and some questions that could be answered were declined. Treat every citation as something to check. With some PDFs, a quote in a literature-review cell cannot be marked on the page, and the link then opens the page without marking the words.
- **Reading a big library takes time.** The first search by meaning and the reading of scanned pages run in the background, slowly on purpose so the app stays responsive. Thousands of pages can take hours. Settings, Search shows progress and has a pause switch.
- **Imports are careful, not perfect.** Notion tables lose their column types in the export, so Notebarn guesses them from the values; the preview shows what it guessed. Notion relations, rollups, formulas and files in a table become text. Obsidian canvases and bases are not imported, and an embedded note (`![[Note]]`) becomes a link to it. Frontmatter becomes a table at the top of the page, because pages do not have typed properties yet. Images are copied into the page up to 5 MB each; larger files are listed in the preview and skipped.
- **A task or project links to one paper**, not several.
- **Linking databases to papers** is limited: the Library is not a normal database, so relations and rollups cannot use it yet.
- **Formulas** cannot read relations or rollups yet.
- **Citations** use four built-in styles (APA 7, IEEE, Chicago, Nature). Other styles come later.
- **Deleting a paper does not delete its PDF file from disk** even when you delete it for good from the Trash. Stored files are shared by content and are not cleaned up yet.
- **Keyboard shortcuts** are not customisable, and the quick-capture shortcut cannot be changed yet. If another program already uses it, Settings says so.
- **Not signed or notarised:** the installers show an unknown-publisher warning.

## What we would most like to know

- Where did you get stuck, or feel unsure what to press?
- Did any message fail to tell you what to do next?
- Did anything feel slow? Where?
- Did an import match what you expected? What was missing or wrong?
- Would you use this for real work? What would stop you?

Thank you. Your reports shape what we build next.
