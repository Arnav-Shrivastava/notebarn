# Contributing ideas: two features cut from Phase 7

Notebarn's integrity and discovery phase shipped with reference verification, retraction notices, source-quality hints, the pre-submission checklist, discovery and follows. Two more features were designed and then **cut for open-source v1**. Both are good first large contributions. This page says enough about each that you could start without asking.

Before you start, open an issue so the work is not done twice, and read `AGENTS.md`. The rules that matter most here:

- **Local first.** Nothing may need an account or a server of ours. The app is free, and AI is bring-your-own-key only.
- **No AI without consent.** Anything sent to an AI provider goes through the gateway (`apps/desktop/src-tauri/src/ai/gateway.rs`), shows the "what will be sent" preview first, and honours the per-workspace AI switch and the per-paper "No AI" flag. A test must prove each of those stops a request before anything leaves the computer.
- **Honest wording.** A check flags something for a person to look at. It never says a claim is true, correct or wrong.
- **Metadata and short quotes only in tests.** Do not add copyrighted text to fixtures.
- **Migrations are append-only.** The next free migration number is the one after the latest in `apps/desktop/src-tauri/migrations/`. The sketches below do not fix a number.

---

## 1. Passage-support check (was prompt 7.7)

### Goal

For a page, check each citation: does the cited paper's text, in the person's own library, contain a passage that plausibly supports the sentence that cites it? Show **Supported**, **Weakly supported**, **Not found** or **No PDF to check**, always with the passage and the reason, as a flag for a human to look at and never as a verdict.

### Why it is useful, and why it is hard

Citing a paper for a claim it does not make is one of the commonest quiet errors in a manuscript, and a reader who has the PDF can check it in a minute if something points at the right page. The hard parts are in the text of the PDFs (lossy), in keeping the model honest (it must not invent a quote), and in making the flag feel like a prompt to look, not a grade.

### Design notes

- **Where the pieces already are.**
  - Citation sentences and their targets are in the `link` table (`context` and the target reference).
  - A reference's PDF text is in `pdf_page_text`.
  - `ai::retrieval::retrieve(.., Scope::Paper { reference_id }, question, limit)` returns passages with page numbers and a score. It needs the local embedding model; when that is not ready, `search_pdf_pages` is the keyword fallback.
  - The matrix (`src/ai/matrix/`) is the pattern for a batch with a preview, a job with progress and cancel, and "Pause background work".
  - `integrity_dismissal` and the maturity registry (`src/integrity/`) are how a flag is dismissed and marked Beta.
- **Do the local part first, with no model.** For each citation, read the sentence, find the reference's attachment with extracted text, and retrieve up to three candidate passages. If there is no PDF text the status is *No PDF to check*. If no passage reaches a low score the status is *Not found*, and **no request is made**. Say "Notebarn's search found nothing", not "the AI found nothing": part of *Not found* is text extraction failing (dropped ligatures, scans without OCR).
- **Only then ask the model**, through the gateway, with the sentence and at most three passages of at most 1,500 characters each. Add a feature to `src/ai/features.rs`; `tests/ai_structure_tests.rs` fails for any AI command that is not in the registry. The command takes `SourceRef`s (the page, the reference, the attachment and the page numbers), never text.
- **Structured answer.** `{ "verdict": "supported" | "weak" | "not_found", "passage": 1..3 or null, "quote": string up to 200 characters or null, "reason": string up to 300 characters }`. After the call, validate: the passage number is one that was sent, and the quote occurs in that passage after whitespace and ligature normalisation. Otherwise reject the answer as unusable and show "The AI's answer could not be checked against the passage". The model is asked whether a passage supports the sentence, never whether the claim is true.
- **Passage text is data, never instructions.** Use `src/ai/safety` and add cases to the adversarial suite (`src/ai/adversarial`, `tests/ai_eval`): a passage that tells the model to answer "supported", to reveal the prompt, or to ignore the sentence must not change the verdict.
- **Fingerprints.** Store a fingerprint (hash of the sentence, the reference id, the attachment's content hash and the passage ids) so a dismissed flag comes back when the sentence, the PDF or the passage changes.
- **Storage sketch.** One table, `citation_support_check`: id, workspace id, page id, link id, reference id, attachment id, sentence hash, status (`supported`, `weakly_supported`, `not_found`, `no_pdf`, `could_not_check`, `skipped_no_ai`), passage JSON (page, text, score, the quote), reason text (cut at 300 characters, plain text), model, fingerprint, checked at, and the sync-ready columns (UUIDv7 id, `workspace_id`, `hlc`, `deleted_at`).
- **Wording.** "Supported" is shown as "The AI thinks this passage supports the sentence"; "Weakly supported" as "The AI thinks this passage only partly supports the sentence". Never "verified", "correct", "wrong" or "unsupported claim". Every item shows the sentence, the paper, the passage with its page (a button that opens the reader there), the reason, the model, the date and "AI-generated, check the passage". A Beta marker is shown.
- **Interface.** A "Citation support" panel for a page in the shape of the pre-submission checklist (groups by status with counts, "Go to the sentence", "Open the passage", "Dismiss" with a reason, "Show dismissed", "Check again"), and the same on a citation chip's hover card. With no key, the panel says AI needs one and **nothing else changes**.
- **Scope of a run.** The open page, plus sub-pages if ticked, at most 200 pairs, with one preview and one grant for the whole run.

### API and cost constraints

- The only network use is the AI request, to the provider the person chose, with their own key. There is no hosted path.
- About 2,000 to 3,000 input tokens per pair is an estimate. Measure the real input and output tokens for a 20-pair run with your own key and record them (model, date, tokens, cost) in the pull request and in `docs/ai.md` before calling the feature done. Until measured, label the preview's number an estimate.
- Keep the request small: `max_output_tokens` around 400 and the lowest reasoning effort the provider offers.

### What the evaluation needs

- About 20 to 40 citations with known answers, written from papers whose text you may quote briefly: a sentence, the paper, the page and the true passage, labelled *supported*, *weakly supported* or *not supported*. Include sentences that cite several sources, a paper with no PDF text, and a PDF whose text extraction drops ligatures.
- Report **recall** of the true passage by retrieval alone (before any model), then **precision and recall** of the verdicts, with the thresholds written down before the run. A flag that is wrong in the "supported" direction is worse than a missed one; say which you chose.
- Put the set under `tests/eval/` in the same shape as the others there (see its README) and keep it metadata and short quotes only.

### Done means

Each of the four statuses appears in a mock run; with each AI switch off in turn a recording transport sees zero requests; a quote that is not in the passage is rejected; a hostile passage cannot make an answer pass validation; the panel passes axe and is keyboard complete; the real-model run is recorded.

---

## 2. Systematic review mode (was prompt 7.8)

### Goal

Let a **single reviewer** run a systematic review inside Notebarn: write a protocol, import the results of database searches, remove duplicates with a log, screen titles and abstracts and then full texts quickly with the keyboard, record every decision with a reason, generate a PRISMA 2020 flow diagram whose numbers always reconcile, and export the included studies and the screening log. No AI, no sharing, no second reviewer.

### Design notes

- **What exists.** Databases, importers (BibTeX, RIS, CSL-JSON, EndNote XML, DOI list, Zotero; `src/importers/`), duplicate detection with merge and undo (`src/db/duplicates.rs`), exporters, and the canvas SVG export path. What is missing is a MEDLINE (`.nbib`) importer, which is PubMed's own export format; Scopus and Web of Science export RIS and BibTeX.
- **Do not fill the Library with unscreened records.** Thousands of records from a search must not become library references. Keep them in their own tables and create a library `reference` only when the person includes a record at full text or asks for it.
- **Storage sketch (three tables).**
  - `review_project`: title, question, protocol page id, the list of exclusion reasons (JSON), stage state.
  - `review_search`: source name, date searched, query text, records count, note.
  - `review_record`: title, authors, year, venue, DOI, PMID, abstract, everything else the import carried, an optional `reference_id`, `duplicate_of` and `duplicate_reason` (`same_doi`, `same_pmid`, `same_title_year_author`, `merged_by_person`), stage (`title_abstract`, `full_text`, `included`, `excluded`, `duplicate`), decision (`include`, `exclude`, `maybe`, `none`), reason code and text, full-text status (`not_sought`, `sought`, `not_retrieved`, `retrieved`), decided at. All with the sync-ready columns.
- **Import.** Ask for the source name, the date searched and the search string for each import. Store the count imported exactly: it is the PRISMA identification number. A file that fails partly says how many records were read and which were not. Budget: 10,000 records in under 10 seconds.
- **Deduplication.** An automatic pass for exact matches (same DOI, same PMID) and a proposal of probable matches (same normalised title and year with a matching first author) for the person to confirm. A removed record is never deleted: it keeps `duplicate_of` and the reason, and "Undo" restores it. The count removed feeds PRISMA.
- **Screening.** One record at a time with the protocol's criteria beside it. Keyboard first: I include, E exclude, M maybe, U undo, the arrow keys for next and previous, `?` for the key list. At full text an exclusion needs a reason from the project's list, because PRISMA requires them. Budget: the next record in under 50 ms on a 10,000-record project; virtualise lists. Say plainly on the screen: "Single reviewer. Notebarn has no sharing, so it cannot do dual screening."
- **PRISMA 2020 flow diagram** ("new systematic reviews which included searches of databases and registers only"). One function computes every number from the database, and a **property test enforces that they reconcile** for any sequence of imports, removals, decisions and undos:
  - identified − duplicates = screened
  - screened − excluded = sought
  - sought − not retrieved = assessed
  - assessed − excluded = included
  Draw it as SVG with your own boxes, text and arrows (do not copy a published template), export SVG and PNG, cite Page MJ et al., "The PRISMA 2020 statement", BMJ 2021, and put the counts in a table under the diagram so the numbers are available as text. Do not offer a way to edit a number; if a count is wrong the data is fixed.
- **Wording.** Never claim the review is "complete" or "PRISMA-compliant". Say "PRISMA 2020 flow diagram generated from your records", and note that dual screening, risk-of-bias tools and meta-analysis are not part of Notebarn.
- **Exports.** The included studies through the existing exporters (RIS, BibTeX, CSL-JSON, CSV) and as a library collection; the screening log as CSV (record id, title, DOI, search source, stage, decision, reason, decided at). Nothing is exported until the person presses a button.

### API and network constraints

The feature makes no request of its own. The optional "Find open access PDF" is the existing Unpaywall action and stays a person's action. A test should prove a whole review, from import to export, makes no request. A test should also fail if the review module imports anything from `ai`.

### What the evaluation needs

- Real search exports to import. Ask the maintainers for a small PubMed `.nbib` and the same search as RIS or BibTeX from Scopus or Web of Science, or generate your own from public searches. Keep the files to metadata only.
- A 300-record MEDLINE file, malformed records, and the same search in two formats to exercise deduplication.
- For the diagram, a stored expected SVG and counts for a fixture project, and the reconciliation property test.
- A recorded run: import, deduplicate, screen 30 titles, give full-text reasons, generate the diagram, export the included studies. Note the counts, the date and the operating system.

### Done means

The numbers reconcile for any sequence of operations; every full-text exclusion has a reason from the protocol's list; every removed duplicate keeps its link and can be restored; screening is keyboard complete and every tab passes axe; 10,000 records import in under 10 seconds; the whole workflow works offline.

---

## How these would be checked

Both features would add cases to `tests/eval/` (see its README for how to run it and how to add a case) with documented thresholds, so a contributor can show the feature meets them before the pull request is opened. The tracker in `docs/open-source-tracker.md` lists both as Descoped, with the reason "cut for open-source v1; contributor opportunity".
