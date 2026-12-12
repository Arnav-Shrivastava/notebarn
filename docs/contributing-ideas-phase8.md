# Contributing ideas: writing features cut from Phase 8

Notebarn's writing phase shipped with citations from your library, CSL styles and bibliographies, a manuscript view, export to Word, PDF and Markdown, and a reference-list checker ([writing.md](writing.md), [integrity.md](integrity.md)). Five other pieces were planned and then **cut for open-source v1**: LaTeX mode, Git and Overleaf sync, the add-in feasibility spike, the Word add-in and the Google Docs add-on. This page says enough about each that you could start without asking.

Before you start, open an issue so the work is not done twice, and read `AGENTS.md`. The rules that matter most here:

- **Local first.** Writing, citing and exporting keep working with the network off. Nothing may need an account or a server of ours.
- **No data loss.** Never overwrite a person's file, branch or document without asking.
- **No secrets in the repository.** Tokens and passwords belong in the operating system's keychain (`apps/desktop/src-tauri/src/secrets.rs`), and tests use obviously fake values.
- **Check licenses first.** A new dependency, template, style or bundled file needs a license that GPL-3.0-or-later allows, and a row in `docs/license-audit.md`.

## What you can build on

| Piece | Where |
|---|---|
| Citation formatting from CSL styles, numbering, merged duplicates | `apps/desktop/src-tauri/src/cite/` (`render.rs`) |
| Stable citation keys | `cite/sources.rs` (`ensure_citation_keys`) |
| BibTeX and the other reference formats | `apps/desktop/src-tauri/src/exporters/` |
| A manuscript read into one format-neutral document | `src-tauri/src/manuscript/` (`build.rs`, `document.rs`) |
| One writer per file format | `manuscript/docx.rs`, `pdf.rs`, `markdown.rs` |
| A loopback HTTP bridge with a pairing token, used by the browser extension | `apps/desktop/src-tauri/src/connector/` |

---

## 1. LaTeX mode

### Goal

Export a manuscript as a LaTeX project with a `.bib` file, then edit and compile it inside Notebarn: split source and preview, templates, and an error panel that jumps to the line. Fully offline.

### Design notes

- **Do the export first.** It is useful on its own. Add a writer beside `markdown.rs` that turns the `Document` into `.tex`, writes citations as `\cite{key}` with the stable citation keys, and writes `references.bib` with the existing BibTeX exporter. Escape every piece of text; a title with `%`, `&` or `_` must not break the build. Math is already stored as LaTeX source.
- **Compiling.** Spike S4 ([spikes/tectonic.md](spikes/tectonic.md)) chose **Tectonic as a sidecar program** with a pre-packaged bundle (12.2 MB zipped, 46.9 MB unpacked), run with `--only-cached` and `--untrusted` and stopped after 30 seconds. On Windows it built an article in 954 ms and a multi-chapter thesis in 1,442 ms. **macOS has not been tried**; the spike lists what to check, including signing the sidecar. Biber was rejected because it needs Perl, so templates use BibTeX.
- **A `.tex` file is untrusted input** when it came from someone else. Keep `--untrusted`, never enable shell escape, and compile in a scratch folder.
- **Templates** are our own or under a license that allows redistribution. Do not copy a university's or a publisher's class file without checking it.

### Done means

A 60-page, 150-citation manuscript exports and compiles with the network off; the bibliography lists every cited work once; a broken source shows the error and its line; a hostile `.tex` cannot run a program or read outside its folder; the tester and operating systems are recorded.

---

## 2. Git and Overleaf sync

### Goal

Push and pull a writing project to a Git remote that the person owns, so they can work with a supervisor or in Overleaf.

### Design notes

- This is the one cut feature that uses the network. Nothing is sent until the person presses a button and has seen which remote and which files.
- Sync only an exported project folder, never the library database, PDFs or notes.
- Never force-push, never rewrite history, and never replace local changes without asking. On a conflict, show both versions and let the person choose.
- The token goes in the keychain. It must not appear in the remote URL, the project folder or a log.
- Candidate libraries are `gix` and `git2`. Compare their licenses, authentication support and size before choosing.
- **Overleaf:** read its current Git integration documentation first. Write down which accounts can use it and what it does not do, and show those limits to the person before they set it up.
- Depends on LaTeX export for the Overleaf use.

### Done means

Push, pull and a conflict are covered by tests against a local bare repository; no test needs the network; a recording shows nothing is sent before the person confirms.

---

## 3. Spike: can an add-in reach the desktop app?

### Why a spike comes first

Notebarn has no server and no cloud library, so a Word or Google Docs add-in has to get citations from the desktop app on the same computer. Whether it can is not known. Answer that before writing either add-in.

### Questions

1. Can an Office.js task pane reach an HTTPS endpoint served by the desktop app, in Word for Windows, Word for Mac and Word on the web?
2. Can a Google Docs sidebar reach the same endpoint from an ordinary browser? Browsers increasingly restrict requests from web pages to the local computer, so test the current versions.
3. What does the person have to install or approve, including any certificate?
4. What do the Microsoft and Google marketplaces require to list it, and how long do reviews take?

### Starting points

The connector is a loopback bridge with a pairing token. It speaks plain HTTP and serves the browser extension. An add-in needs HTTPS, and the bridge should allow exactly the add-in's own origin. Treat a change to the bridge as security work: it is the one door into the library from other programs.

### Done means

`docs/spikes/addin-bridge.md` says go, no-go or partial for each of the two add-ins on each platform, with what was tried, the versions and the date.

---

## 4. Word add-in

Only after the spike says go.

- Insert, edit and refresh citations and the bibliography from the desktop library.
- Keep the reference ids inside the document, for example in content controls, so a refresh or a change of style reformats everything. Check what the API supports on Windows, Mac and web.
- The desktop app does the formatting (`cite::render`), so Word and Notebarn never disagree.
- With the app closed, the document stays readable and unchanged, and the add-in says what to do.
- Today's `.docx` export writes citations and the bibliography as ordinary text; the add-in does not have to read old exports.

### Done means

Insert, edit, refresh and style change work on the Word versions the spike passed; a second refresh changes nothing; an unreachable app never removes or blanks a citation.

---

## 5. Google Docs add-on

Only after the spike says go.

- The same features as the Word add-in, through the same bridge.
- Ask for the narrowest scope that works: the current document only.
- Document text stays between the browser and the person's computer. The add-on's script must not send it anywhere else, and the description says so.
- Keep reference ids in the document, for example in named ranges, and check that they survive copying and editing.

### Done means

As for the Word add-in, in a normal browser, with the marketplace requirements written down.
