---
title: "Import PubMed .nbib (MEDLINE) files"
labels: ["good first issue", "help wanted"]
---

PubMed's own export format is MEDLINE (`.nbib`). Notebarn imports BibTeX, RIS, CSL-JSON, EndNote XML, DOI lists and Zotero, but not this one.

**Where to look:** `apps/desktop/src-tauri/src/importers/`. `ris.rs` is the closest in shape; register the new format in `mod.rs` and add it to the import dialog.

**Done when:** a file with several records imports with authors, title, journal, date, volume, issue, pages, DOI, PMID and abstract; the preview shows the count; a broken record is reported and does not stop the rest; tests use a small made-up file.
