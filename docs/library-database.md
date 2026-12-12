# The Library as a database

From Phase 3 the Library is the built-in **References** database shown by the same view engine as every other database. It keeps everything the Phase 2 library did and adds boards, galleries, calendars, timelines, custom properties and literature-review tables.

## One rule: the reference tables stay the source of truth

References, creators, tags, collections, attachments, identifiers, notes and relations stay in the tables Phase 2 made for them. Nothing is copied into `row`. Migration 13 adds one table and a few seeded rows (`docs/db-schema.md`) and touches none of the others. Tests prove it: a dump of every table outside the library layer, including full-text index storage, is identical before and after the migration, after reading the Library through the engine, and after editing custom properties.

## How rows and columns work

- A **row** is a reference. Its id is the reference id.
- A **column** is a system property, one per reference field, with an id of `<database id>:<field>`. The query engine asks `Field::sql` for the SQL of a column, so a filter on *Year* or *Tags* is an ordinary filter whose column expression reads the reference tables.
- Only the rows of the returned page are turned into cells, after the page is chosen by id.
- **Tags and collections** are multi-select columns whose options are the current tags and collections, listed fresh each time the properties are read. Their cell value is a list of tag or collection ids.
- **Year** is read from the publication date the way the Library always did: a leading four-digit year (`2020-05-01`) or a trailing one (`May 2021`).

### Which columns you can edit

| Column | Editing |
|---|---|
| Title, item type, publication date, publication, reading status, DOI, citation key | Edits the reference. Clearing a cell clears the field. A DOI also updates the reference's canonical identifier. Title and item type cannot be empty. |
| Authors, year, tags, collections, attachments, date added, last edited | Read-only in the table. They come from other tables or from the clock; edit them in the item panel or with the bulk bar. |
| Properties you add | Stored in `reference_custom_property`. Editing one never writes to a reference table, not even a timestamp. |

System properties cannot be renamed, reconfigured or deleted. Removing a custom property keeps the values people typed into it.

## Custom properties

Add one with the **+** at the end of the table header, or Properties in the toolbar. The simple types are offered: text, number, select, multi-select, status, date, checkbox, URL, email, phone, rating, DOI and page range. Formula, relation, rollup, files, ID and the time properties need rows in the `row` table, so they are not offered for references. A custom property can be filtered, sorted, grouped and calculated, appears in the table, board, list and gallery, and is shown and edited in the item panel.

## Saved views

The Phase 2 library kept saved views in the browser's `localStorage` (`notebarn_library_saved_views`, `notebarn_library_active_view`). The first time the Library opens after the update they are copied into the `view` table of the References database:

- The four default views are updated in place; views a person made are added.
- Filters keep their meaning: tag names become tag ids, a year comparison becomes a number, the search text becomes a search filter, and sorts, column order, visibility and widths are kept.
- Anything a database cannot express is **reported in a message**, not dropped silently. Today that is grouping by tag or collection (the engine cannot group by a multi-value property) and sorting by tags. The view still opens, ungrouped.
- The old keys are left in place as a backup. A progress record makes an interrupted run safe to repeat, and concurrent runs share one run.

## Collections, tags and search

The collections tree, smart collections, tags and the search box put a filter on top of the open view's own filter. It is never saved with the view. "Unfiled" is *Collections is empty*; "Reading queue" is *Reading status is To read or Reading*; "Recent" is *Date added in the last 7 days*; "PDF" is *Attachments greater than 0*. Search matches the title, authors, publication, citation key and tag names.

## Literature review

*Create literature review table* (a collection's menu, or the toolbar) builds an ordinary database with the columns Paper, Reference, Research question, Methodology, Sample size, Key findings, Limitations and Relevance, and one row for each paper in the collection (papers in the trash are left out). The *Reference* column is a citation property: it stores only the reference id, and shows the author and year read from the Library. The *Paper* column starts as a copy of the paper's title so the table is readable; it is the row's own label from then on. Authors, year and the rest are never copied.

## Known limits

- Formulas, relations and rollups do not work with references (see above).
- Grouping by tag or collection is not available.
- Search matches substrings in title, authors, publication, key and tags. It scans every reference; about 200 ms for 20,000 references, asked once per pause in typing.
- A custom property edit does not change *Last edited*, because it does not write to the reference.
- Browser preview (Playwright) mirrors the field definitions in `referenceFields.ts`; a Rust test fails if they drift from the app's.

## Performance (20,000 references)

Measured on Windows, release build. See `apps/desktop/src-tauri/tests/references_benchmarks.rs` and `apps/desktop/e2e/library-perf.spec.ts`.

| What | Result |
|---|---|
| First page (200 rows, newest first) | 34 to 48 ms |
| Last page | 49 to 55 ms |
| Grouped by status | 38 to 46 ms |
| Collection and status filter, sorted by year | 53 to 58 ms |
| Search | 194 to 199 ms |
| Five collection counts | 225 ms total |
| 5,000 rows for a board or gallery | 133 to 176 ms |
| Phase 2 `list_items` of all 20,000 (baseline) | 179 ms |
| Open an item (detail and row) | under 1 ms |
| Scroll, production build, 20,001 references | 59.9 fps, 34 rows in the DOM |
| Open an item in the UI | 10 ms |
