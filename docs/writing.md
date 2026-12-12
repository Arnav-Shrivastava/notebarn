# Writing with citations

Everything on this page works with no network and no account.

## Citing

Type `@` in a page and choose a reference. You can search by words from the reference or by the start of its citation key, and add a page after a comma: `@shannon, p. 14`. Hover a citation to see the reference, pin it to a page or a highlight, or open the PDF. A quotation made from a highlight cites its source too.

Type `/bibliography` to place the list of references. It always lists what the page cites, in the order the style asks for.

## Citation styles

Choose a style in Settings, Library. The same style applies to every page, and citations and bibliographies change at once. The picker shows an example and lets you choose the language of the words a style adds ("and", "edited by").

Bundled: ACM, ACS, AIP, AMA, APA 7, APSA, ASA, BMJ, Cell, Chicago (author-date, and notes and bibliography), Elsevier (Harvard and Vancouver), Harvard (Cite Them Right), IEEE, MLA, Nature, PLOS, Royal Society of Chemistry, Science, Springer (author-date and LNCS).

For any other journal, add its `.csl` file with "Add a style file". A file that only points to another style ("dependent" style) is refused; add the style it points to.

A footnote style shows "Note 1" in the page, with the note's text on hover. Exported documents carry real footnotes.

## BibTeX files

A `.bib` file holds LaTeX. On import, accents (`M{\"u}ller`), escapes (`\&`), case braces (`{DNA}`) and styling commands are read as the text they stand for. Math between `$` signs and commands Notebarn does not know stay as written. References imported by an earlier version still hold the LaTeX; citations and bibliographies print them clean, and the library shows them as stored. A BibTeX export escapes the reserved characters again and braces words with a capital inside, so that a style does not lower them.

## Citation keys

A reference gets a citation key (for example `shannon1948mathematical`) when it is imported, or the first time it is cited. A key you already have is never changed.

## Duplicates and deleted references

If you merge two duplicates, citations of the one that went away point at the one that stayed, and it is listed once. If you delete a reference that is cited, the citation keeps its text and is marked "Missing reference".

## Manuscripts

Open a page's settings menu and choose "Manuscript". The page and the pages under it are the sections of one document.

- Reorder the sections, leave one out, choose whether its title is a heading and whether it is numbered. Clicking a section opens that page to write in.
- "Add section" makes a new page under this one. The journal article and thesis templates add their usual sections as empty pages.
- The view shows the outline, the word count against a goal you set, and every source the manuscript cites.
- Give the title, authors and affiliation, the page size and the citation style, then export.

Exports are saved to your Downloads folder and never replace a file that is there.

| Format | What you get |
| --- | --- |
| Word (`.docx`) | Headings, lists, tables, pictures, links, page numbers and real footnotes, with the usual Word styles so you can restyle it. |
| PDF | The same, laid out on A4 or US Letter with the fonts inside the file. |
| Markdown | `[^1]` footnotes and a reference list. A manuscript with pictures is saved as a zip with an `assets` folder. |

Where the page cites several works side by side, the export writes one citation. A footnote style puts citations in footnotes, numbered together with your own footnotes. The bibliography goes where you put the bibliography block, or at the end.

The export tells you what did not come across as it looks in the app:

- Equations are written as their LaTeX source.
- Databases and drawings are left out.
- Pictures linked from the internet are left out, because nothing is downloaded. Add the file itself. Pictures inside table cells are left out too.
- The PDF has no shapes for some scripts, such as Chinese, Japanese, Arabic and Devanagari. Word does.
- The PDF is not tagged for screen readers. For an accessible file, export to Word and save as PDF from there.

### Speed with a long manuscript

Measured on 2026-12-10 on Windows 11 (AMD Ryzen 7 7840HS, 31 GB), with about 30,800 words (58 to 68 printed pages, by style) and 150 citations.

| What | Measured |
| --- | --- |
| Export to Word, PDF or Markdown, release optimisations (test harness) | 0.01 to 0.40 s each |
| Export through the unoptimised development app | 0.3 to 2 s for Word and Markdown, 9 to 12 s for PDF |
| Typing, development app with the manuscript view open (8 sections) | key to screen: median 5 ms, 95th 9 ms |
| Typing, all the text on one page, test browser | median 7 to 8 ms, 95th 14 to 15 ms |

The checks are `manuscript::tests::a_60_page_manuscript_with_150_citations_exports_in_three_styles` (fails above 20 s an export) and `e2e/manuscript-perf.spec.ts` (fails above a median of 50 ms or a 95th percentile of 150 ms). To time the export with release optimisations:

```sh
cargo test --release --config 'profile.release.package.notebarn.debug-assertions=true' --lib manuscript::tests::a_60_page -- --nocapture
```

LaTeX export, Overleaf and word processor add-ins are not part of Notebarn; see [ideas for contributors](contributing-ideas-phase8.md).

## How citations are made

The app formats citations in Rust with `hayagriva` from the CSL style files (`src-tauri/src/cite/`). Some things the engine gets wrong are put right around it (`cite/tidy.rs`): a page range typed as `377--387` is read as a range, words such as `PLoS`, `eLife` and `mRNA` keep their capitals, and a conference paper with only a year reads `(2015)`. Known limits:

- A style that only a more complete CSL processor can render may be refused or leave something out. One found in testing: the NLM citation-sequence style leaves out author names, so it is not bundled.
- In the page, two citations side by side show as `[1] [2]`. An exported document groups them as one citation.
- Date ranges in a reference are shown as the first date.
