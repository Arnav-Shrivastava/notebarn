# Database engine

How databases, properties, rows and queries work. Schema details are in `docs/db-schema.md` (v12). Formulas are in `docs/formulas.md`.

## Concepts

- A **database** has **properties** (columns) and **rows**. Exactly one property is the **title**; it is created with the database and cannot be deleted.
- Cell values are stored in `row.values_json`, an object keyed by property id. A cleared cell has no key.
- Every write is validated against the property type, so queries can rely on the shape of each cell.
- Deleting a database, property or row is a soft delete. Deleting a property keeps its stored cell values.

## Property types

| Type | Cell value | Settings (`config`) |
|---|---|---|
| `title`, `text` | text (up to 200,000 bytes) | none |
| `number` | number | `format`: `number`, `percent` or `currency` |
| `select`, `multi_select` | option id / list of option ids | `options`: `[{id, name, color}]` |
| `status` | option id | `options` with `group`: `todo`, `in_progress` or `done`. Three default options if none are given. |
| `date` | `{start, end, includeTime, reminderMinutes}`. A bare string is accepted as the start. | none |
| `checkbox` | `true` / `false` | none |
| `url` | `http` or `https` address | none |
| `email`, `phone` | text in a valid shape | none |
| `files` | list of `{name, attachmentId?, url?, blobHash?, mimeType?}` (up to 100) | none |
| `citation` | id of a reference in the same workspace | none |
| `page_range` | `12` or `12-15` (en and em dashes are normalised to `-`) | none |
| `doi` | a DOI, normalised to lower case without a URL prefix | none |
| `rating` | whole number 1 to 5 | none |
| `id` | number, assigned automatically (1, 2, 3...) per database | none |
| `created_time`, `last_edited_time` | read from the row; never stored | none |
| `formula` | calculated; never written by the user | `expression` (see `docs/formulas.md`) |
| `relation` | list of row ids, kept as links (not in the cell) | target database, two-way or not. Created with `create_relation_property`. |
| `rollup` | calculated; never written by the user | relation, property and calculation. Created with `create_rollup_property`. |

Option colours are the design tokens `default`, `gray`, `brown`, `orange`, `yellow`, `green`, `blue`, `purple`, `pink`, `red` (the `--hl-<name>-bg` tokens). Option names are unique within a property, ignoring case.

## Calculated properties

Formula values are computed when rows are read and are never stored. Query results include them in each row's `values_json` next to the stored cells, keyed by property id. A formula that cannot be evaluated for a row shows `{"error": "..."}` in that cell and does not affect other rows.

A formula's expression is checked when the property is saved: syntax and type errors are rejected with the position of the problem, and formulas that depend on each other in a circle are rejected. Renaming a property updates `prop("...")` references in the database's formulas. If a property a formula reads is later deleted, the formula shows its error in every row until it is fixed; other formulas are unaffected.

Formulas can be used in filters, sorts, groups and calculations like any stored value. Formulas cannot read relation or rollup properties yet. Their type decides which operators apply: number, text, checkbox or date. A formula that returns a list can only be tested for emptiness.

## Relations

A relation property links rows of a database to rows of another database in the same workspace (or of the same database). Links are many-to-many and are kept in `row_relation`, not in the cell. Set them with `set_row_relation`, or by passing a list of row ids for the property in `create_row` or `update_row`; each call replaces the row's links for that property. Query results list the linked row ids in each row's `values_json`, oldest link first. Links to deleted rows are not shown.

A **two-way** relation also creates a mirror property on the target database, named by `two_way_name` (default: the name of the source database). Both sides are always written in one transaction, so editing from either side updates the other. Deleting one side keeps the other as a one-way relation with its links.

Relations can be filtered with `is_empty`, `is_not_empty`, `contains` (a row id) and `not_contains`. They cannot be sorted or grouped.

## Rollups

A rollup calculates one property of the rows a relation links to.

| Calculation | Needs | Result |
|---|---|---|
| `count` | any stored property | number of linked rows |
| `sum`, `average`, `min`, `max` | number, rating or ID | number; empty cells are skipped; `average`, `min` and `max` of nothing are empty |
| `unique` | any stored property except multi-select, files and calculated ones | list of distinct values, numbers in numeric order |
| `percent_checked` | checkbox | percentage of linked rows that are checked (0 with no links) |
| `earliest`, `latest` | date, created time or last edited time | a date |

Rollups can be used in filters, sorts, groups and calculations like any other value. A rollup whose relation or property was deleted shows `{"error": "..."}` in each row until it is deleted or the property is restored. A rollup cannot be edited; create a new one instead.

### Caching

Rollup results are cached per row in `rollup_cache` and recalculated only when something they depend on changes. The cache entries to drop are decided inside the same transaction as the change:

- A row's links change: the entries of that row (and, for two-way relations, of the rows on the other side that gained or lost a link) for rollups following that relation.
- A row's value changes: the entries of the rows linking to it, only for rollups that read a property that changed. Last-edited-time rollups always follow.
- A row is deleted: the entries of the rows linking to it.
- A relation or rolled-up property is deleted: the entries of the rollups that depend on it.

Missing entries are filled on the next read through the writer connection, so a read that overlaps a write can never store a stale value.

## Views and row pages

A view is stored in the `view` table: its name, layout (`table`, `board`, `list`, `gallery`, `calendar` or `timeline`) and the filter, sorts and grouping as the same JSON the query takes (`filter_query`, `sort_query`, `group_by`), plus `layout_config` for display settings. The JSON is checked when it is saved. Every database is created with a Table view and the last view of a database cannot be deleted. When updating a view, parts that are not sent stay as they are and an empty string clears one. See `docs/database-views.md` for what the app does with them.

A row's page is created by `ensure_row_page` the first time the row is opened, titled after the row and stored in `row.page_id`. Renaming either the row's title cell or the page keeps the other equal. Pages that belong to rows are left out of `list_pages`, so they do not appear in the sidebar.

## Queries

`query_database_rows(databaseId, query)` takes a `QuerySpec`:

- `filter`: a tree of groups (`logic`: `and` or `or`) and conditions (`propertyId`, `operator`, `value`). Up to 8 levels deep and 100 conditions. An empty group filters nothing.
- `sorts`: up to 8, each with a direction. Empty cells always sort last. Select and status properties sort by option order, not alphabetically.
- `groupBy`: one property. The result lists each group with its row count for the whole filtered set; rows come back ordered by group. Dates group by day, checkboxes by checked or unchecked. Multi-select and files cannot be grouped or sorted.
- `aggregates`: calculations over the whole filtered set: `count`, `count_empty`, `count_not_empty`, `count_unique`, `sum`, `average`, `min`, `max`, `percent_checked`.
- `limit` (1 to 20,000, default 100) and `offset`. `total` always counts every matching row.

Ties in ordering fall back to creation time and id, so pages never overlap or skip rows.

### Operators

| Property kind | Operators |
|---|---|
| Text-like (title, text, url, email, phone, citation, page range, DOI) | `equals`, `not_equals` (ignore case), `contains`, `not_contains`, `starts_with`, `ends_with`, `is_empty`, `is_not_empty`, comparisons and `is_between` on text |
| Number, rating, id | `equals`, `not_equals`, `greater_than(_or_equal)`, `less_than(_or_equal)`, `is_between`, `is_empty`, `is_not_empty` |
| Checkbox | `equals`, `not_equals` with `true` / `false`; a never-set checkbox counts as unchecked |
| Select, status | `equals`, `not_equals`, `is_empty`, `is_not_empty` |
| Multi-select | `contains`, `not_contains`, `is_empty`, `is_not_empty` |
| Date, created time, last edited time | `equals`, `not_equals`, comparisons, `is_between`, `is_empty`, `is_not_empty`. A value such as `2026-11-18` matches every time on that day. |
| Files | `is_empty`, `is_not_empty` |

`contains` is a plain substring match: `%` and `_` have no special meaning.

## Safety

No user-supplied text is ever added to SQL. Property ids must belong to the database being queried before they are used in a JSON path, and filter values, option ids, JSON paths and page sizes are bound parameters. Errors say what to change and never echo SQL.

## Built-in databases

Built-in databases answer queries through the `DatabaseProvider` trait instead of the `row` table, so their data is never copied. Providers are registered in `db/database_query.rs`. A provider says which databases it handles, may adjust their properties (for example, list the current tags as options) and answers queries.

The **References** database (the Library) is the first. It reads the reference tables and runs the same filters, sorts, groups and calculations as any database. How it works, and what it cannot do, is in `docs/library-database.md`. Highlights and Notes will follow the same pattern.

A row source is the other half of the abstraction: `run_query` reads rows from `row` or, for the References database, from `reference`, asking the source for the SQL of each column. Nothing else in the engine knows the difference.
