# Third-party notices

**The complete list, with every licence text, is [`THIRD_PARTY_LICENSES`](THIRD_PARTY_LICENSES).** It is generated, ships in the installers and is shown in the app under Settings, About. This page only adds background on the parts that need it: why they are there, where each licence statement was read and what is still open.

## Embedding model: BAAI bge-small-en-v1.5

Search by meaning runs this model on your computer. It is bundled in the installer, so the app never downloads it and never sends text anywhere to use it.

- **Model:** `BAAI/bge-small-en-v1.5`, by the Beijing Academy of Artificial Intelligence (BAAI).
- **Licence:** MIT. The model card on Hugging Face states `license: mit` and says the models "can be used for commercial purposes free of charge". Read on 2026-11-30. The repository carries no separate licence file at the pinned revision, so the model card is the source for this notice.
- **Revision:** `5c38ec7c405ec4b44b94cc5a9bb96e735b38267a`, files `onnx/model.onnx` (133,093,490 bytes) and `tokenizer.json` (711,396 bytes). Their SHA-256 values are pinned in `apps/desktop/src-tauri/model_pin.rs`, checked when the app is built and again when the app first uses them.
- **Changes:** none. The files are used as published.

To do before launch: the lawyer review of Phase 9 (F-11) should confirm this wording.

## Reading scanned pages: Tesseract, Leptonica and hayro

Scanned PDFs are read on your computer, with nothing sent anywhere. Three pieces of third-party software are compiled into the app for this.

- **Tesseract OCR** 5.5.5, the Tesseract OCR project (https://github.com/tesseract-ocr/tesseract). Licence: Apache-2.0. Used as published, compiled into the app by the `tesseract-rs` crate (MIT).
- **Leptonica** 1.87.0, Dan Bloomberg (https://github.com/DanBloomberg/leptonica). Licence: BSD-2-Clause (as stated in its `leptonica-license.txt`). Used as published.
- **English language data** `eng.traineddata` from `tessdata_fast`, the Tesseract OCR project (https://github.com/tesseract-ocr/tessdata_fast). Licence: Apache-2.0. Embedded in the program, unchanged.
- **hayro**, a PDF renderer written in Rust, Laurenz Stampfl and contributors (https://github.com/LaurenzV/hayro). Licence: MIT OR Apache-2.0. Used as published (version 0.9.0).

The licences of Tesseract, Leptonica (BSD-2-Clause, two-clause text), hayro and `tesseract-rs` were read in the sources the build downloaded, on 2026-12-02. No licence file comes with the downloaded `tessdata_fast` data; the `LICENSE` file of its repository was read on 2026-12-11 (Apache-2.0). To do before launch: the lawyer review of Phase 9 (F-11) should confirm the notice wording and whether the full licence texts must be shown inside the app.

## Retraction notices: the Retraction Watch list (downloaded by you, not bundled)

Notebarn does **not** include or redistribute this data. When you press "Download the retraction list" in Settings, Online lookups, your computer downloads one public file from `gitlab.com` and compares it with your library on your computer. Nothing about your library is sent.

- **Data:** the Retraction Watch database, in the public repository `gitlab.com/crossref/retraction-watch-data` (file `retraction_watch.csv`). Crossref says it acquired the database from the Center for Scientific Integrity in September 2023 and "made it publicly available", updated every working day.
- **Licence: none is stated.** Read on 2026-12-04: the repository has no licence file (`LICENSE` on the main branch answers 404), the README states no licence, and neither the README nor the Crossref page "Retraction Watch" (last updated 2025-01-19) states terms of use or asks for a citation or an attribution. The words in use are "publicly available". So the record is "no explicit licence; publicly available", not a licence. The founder chose on 2026-12-04 to build the feature on a download the person makes, never to bundle or pass the file on, and to ask a lawyer to confirm (F-11, Phase 9).
- **Credit, although none is asked:** the app names "the Retraction Watch database, made available by Crossref" next to the download button and suggests citing both if you publish work that uses it.
- **What the data is:** a list of notices with caveats the sources state. Expressions of concern and corrections are "not as comprehensive" as retractions. A DOI may be blank, `unavailable` or `Unavailable`, and a PubMed id may be blank or 0; Notebarn never matches on those values and never matches on titles. An alert means that the list has a notice for the paper. It does not say why, and it is not a finding that the paper is wrong.
- **Changes:** the file is read into a search index on your computer (`index/retractions.sqlite`). The text is not altered.

## Journal list: DOAJ, CC0 (downloaded by you, not bundled)

Notebarn does **not** include this data. When you press "Download the DOAJ journal list" in Settings, Online lookups, your computer downloads one public file from `doaj.org` (which redirects to DOAJ's file storage at `doaj-live-journal-csv.s3.amazonaws.com`) and compares it with your library on your computer. Nothing about your library is sent.

- **Data:** the journal CSV of the Directory of Open Access Journals, `https://doaj.org/csv`. On 2026-12-08 it was 26.1 MB, dated 2026-11-07, with 23,719 journals.
- **Licence: CC0** for journal metadata, including the journal CSV, as DOAJ's terms and conditions state (version 1.6 of 2025-12-08, read on 2026-12-08). No attribution is required; the app still shows "Journal list: DOAJ, CC0".
- **Name and look:** the same terms say that neither the name, the acronym nor the look and feel of the DOAJ website may be reproduced without prior written permission (helpdesk@doaj.org). Notebarn uses the name only to say where the data came from, and uses no DOAJ logo or styling. Whether to ask DOAJ is an open question for the founder.
- **No other journal list is included or fetched.** No licence was found for the lists of questionable or hijacked journals that were checked on 2026-12-04.

## Reading the retraction list: the `csv` crate

The list is read with the Rust `csv` crate, version 1.4.0, by Andrew Gallant (BurntSushi) (https://github.com/BurntSushi/rust-csv). Licence: Unlicense OR MIT, as its `Cargo.toml` states. It is maintained, and it is the standard CSV reader for Rust. It handles quoted fields with line breaks, which the list has. The same crate reads the DOAJ journal list and the lists you import.

## Citation styles and languages: the CSL project, CC BY-SA 3.0

The app includes 22 citation styles and 7 language files from the Citation Style Language project (https://github.com/citation-style-language/styles and https://github.com/citation-style-language/locales). Each file names its authors and contributors and states its licence, Creative Commons Attribution-ShareAlike 3.0 (https://creativecommons.org/licenses/by-sa/3.0/). They are shipped unchanged, as separate files in `resources/csl/`, with the source commits recorded in `resources/csl/NOTICE.txt`. A style you add yourself keeps its own licence and stays on your computer.

## Fonts used in exported PDF files

Source Serif 4 (Adobe, with Reserved Font Name "Source") and JetBrains Mono (The JetBrains Mono Project Authors), both under the SIL Open Font License 1.1. The licence texts are in `resources/fonts/`. An exported PDF embeds the letters it uses from these fonts, which the licence allows.

## Citation and PDF libraries

`hayagriva` and `citationberg` (the Typst project), `krilla` (Laurenz Stampfl), all MIT OR Apache-2.0, and `rustybuzz` (MIT). Used as published.
