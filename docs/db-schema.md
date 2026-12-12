# Local Database Schema (v2 — Phase 2 Reference Model)

Notebarn uses SQLite in **WAL (Write-Ahead Logging)** mode with foreign key constraints, synchronous NORMAL, and a busy timeout of 5,000 ms. Concurrency is handled with a single writer connection lock and an `r2d2` read pool.

Every domain entity table contains:
- `id`: Time-sortable UUIDv7 (stored as TEXT).
- `workspace_id`: Foreign key to `workspace(id)` where applicable (ON DELETE CASCADE).
- `created_at`: UTC RFC3339 timestamp.
- `updated_at`: UTC RFC3339 timestamp.
- `deleted_at`: Soft-delete tombstone (kept on every table; also keeps the door open for sync, which is not planned).
- `hlc`: Hybrid Logical Clock string (`<rfc3339>-<counter>-<node_id>`). Kept on every table as a sync-ready column; online sync is not planned (ADR 0009, ADR 0010), so nothing resolves conflicts with it today.
- `sync_op` (in the diagram below) was created in schema v1 for sync. No code reads or writes it, and sync is not planned. Do not build on it.

---

## Entity-Relationship Diagram

```mermaid
erDiagram
    WORKSPACE ||--o{ PAGE : contains
    WORKSPACE ||--o{ DATABASE : contains
    WORKSPACE ||--o{ REFERENCE : contains
    WORKSPACE ||--o{ COLLECTION : contains
    WORKSPACE ||--o{ TAG : contains
    WORKSPACE ||--o{ BLOB : stores
    WORKSPACE ||--o{ ATTACHMENT : contains
    WORKSPACE ||--o{ ANNOTATION : contains
    WORKSPACE ||--o{ LINK : contains
    WORKSPACE ||--o{ CANVAS : contains
    WORKSPACE ||--o{ SYNC_OP : tracks
    WORKSPACE ||--o{ SETTINGS : configures
    WORKSPACE ||--o{ REFERENCE_IDENTIFIER : indexes
    WORKSPACE ||--o{ REFERENCE_RELATION : defines
    WORKSPACE ||--o{ REFERENCE_NOTE : attaches

    PAGE ||--o{ PAGE : "parent page"
    PAGE ||--o{ DATABASE : embeds
    PAGE ||--o{ ATTACHMENT : attaches

    DATABASE ||--o{ PROPERTY : defines
    DATABASE ||--o{ ROW : contains
    DATABASE ||--o{ VIEW : presents
    ROW ||--o| PAGE : "row page"

    REFERENCE ||--o{ CREATOR : authored_by
    REFERENCE ||--o{ COLLECTION_ITEM : categorized_in
    REFERENCE ||--o{ REFERENCE_TAG : tagged_with
    REFERENCE ||--o{ ATTACHMENT : files
    REFERENCE ||--o{ REFERENCE_IDENTIFIER : identified_by
    REFERENCE ||--o{ REFERENCE_RELATION : "source of relation"
    REFERENCE ||--o{ REFERENCE_RELATION : "target of relation"
    REFERENCE ||--o{ REFERENCE_NOTE : annotated_with

    COLLECTION ||--o{ COLLECTION : "parent collection"
    COLLECTION ||--o{ COLLECTION_ITEM : groups

    TAG ||--o{ REFERENCE_TAG : classifies

    BLOB ||--o{ ATTACHMENT : backs

    ATTACHMENT ||--o{ ANNOTATION : annotates

    CANVAS ||--o{ CANVAS_ITEM : places
    CANVAS ||--o{ CANVAS_CONNECTOR : draws
    CANVAS_ITEM ||--o{ CANVAS_ITEM_YJS_SNAPSHOT : "card text"
    CANVAS_ITEM ||--o{ CANVAS_ITEM_YJS_UPDATE : "card text"

    WORKSPACE {
        text id PK "UUIDv7"
        text name "Display name"
        text slug UK "URL slug"
        text icon "Optional emoji / icon identifier"
        text description "Optional description"
        text created_at "RFC3339 UTC"
        text updated_at "RFC3339 UTC"
        text deleted_at "Soft delete tombstone"
        text hlc "Hybrid logical clock"
    }

    PAGE {
        text id PK "UUIDv7"
        text workspace_id FK "workspace(id)"
        text parent_page_id FK "page(id)"
        text title "Page title"
        text icon "Emoji / icon"
        text cover_url "Cover banner URL"
        integer is_favorite "0 or 1"
        real position "Ordering index"
        text created_at "RFC3339 UTC"
        text updated_at "RFC3339 UTC"
        text deleted_at "Tombstone"
        text hlc "HLC"
    }

    DATABASE {
        text id PK "UUIDv7"
        text workspace_id FK "workspace(id)"
        text page_id FK "page(id)"
        text name "Database name"
        text description "Description"
        text created_at "RFC3339 UTC"
        text updated_at "RFC3339 UTC"
        text deleted_at "Tombstone"
        text hlc "HLC"
    }

    PROPERTY {
        text id PK "UUIDv7"
        text workspace_id FK "workspace(id)"
        text database_id FK "database(id)"
        text name "Property name"
        text property_type "Text, number, select, date, etc."
        text config "JSON schema / options"
        real position "Column order"
        text created_at "RFC3339 UTC"
        text updated_at "RFC3339 UTC"
        text deleted_at "Tombstone"
        text hlc "HLC"
    }

    ROW {
        text id PK "UUIDv7"
        text workspace_id FK "workspace(id)"
        text database_id FK "database(id)"
        text page_id FK "page(id)"
        text values_json "JSON cell values"
        text created_at "RFC3339 UTC"
        text updated_at "RFC3339 UTC"
        text deleted_at "Tombstone"
        text hlc "HLC"
    }

    VIEW {
        text id PK "UUIDv7"
        text workspace_id FK "workspace(id)"
        text database_id FK "database(id)"
        text name "View name"
        text view_type "table, board, list, calendar"
        text filter_query "Filter AST / JSON"
        text sort_query "Sort criteria / JSON"
        text group_by "Grouping property"
        text layout_config "JSON layout state"
        real position "Tab position"
        text created_at "RFC3339 UTC"
        text updated_at "RFC3339 UTC"
        text deleted_at "Tombstone"
        text hlc "HLC"
    }

    REFERENCE {
        text id PK "UUIDv7"
        text workspace_id FK "workspace(id)"
        text item_type "journalArticle, preprint, book, etc."
        text title "Title"
        text abstract "Abstract / summary"
        text publication_title "Container / Publication title"
        text date "Publication date"
        text volume "Volume number"
        text issue "Issue number"
        text pages "Page range"
        text publisher "Publisher name"
        text language "Language code"
        text doi "Digital Object Identifier"
        text isbn "ISBN"
        text arxiv_id "arXiv identifier"
        text pmid "PubMed identifier"
        text url "URL"
        text citation_key "BibTeX / CSL citation key"
        text extra_fields "JSON custom fields"
        text created_at "RFC3339 UTC"
        text updated_at "RFC3339 UTC"
        text deleted_at "Tombstone"
        text hlc "HLC"
    }

    CREATOR {
        text id PK "UUIDv7"
        text workspace_id FK "workspace(id)"
        text reference_id FK "reference(id)"
        text creator_type "author, editor, translator, supervisor"
        text first_name "Given name"
        text last_name "Family name (optional)"
        text literal_name "Single / Institutional name"
        text orcid "ORCID identifier"
        integer position "Order index"
        text created_at "RFC3339 UTC"
        text updated_at "RFC3339 UTC"
        text deleted_at "Tombstone"
        text hlc "HLC"
    }

    COLLECTION {
        text id PK "UUIDv7"
        text workspace_id FK "workspace(id)"
        text parent_id FK "collection(id)"
        text name "Collection name"
        text description "Description"
        text created_at "RFC3339 UTC"
        text updated_at "RFC3339 UTC"
        text deleted_at "Tombstone"
        text hlc "HLC"
    }

    COLLECTION_ITEM {
        text id PK "UUIDv7"
        text workspace_id FK "workspace(id)"
        text collection_id FK "collection(id)"
        text reference_id FK "reference(id)"
        text created_at "RFC3339 UTC"
        text updated_at "RFC3339 UTC"
        text deleted_at "Tombstone"
        text hlc "HLC"
    }

    TAG {
        text id PK "UUIDv7"
        text workspace_id FK "workspace(id)"
        text name "Tag name"
        text color "Block color code"
        text created_at "RFC3339 UTC"
        text updated_at "RFC3339 UTC"
        text deleted_at "Tombstone"
        text hlc "HLC"
    }

    REFERENCE_TAG {
        text id PK "UUIDv7"
        text workspace_id FK "workspace(id)"
        text reference_id FK "reference(id)"
        text tag_id FK "tag(id)"
        text created_at "RFC3339 UTC"
        text updated_at "RFC3339 UTC"
        text deleted_at "Tombstone"
        text hlc "HLC"
    }

    REFERENCE_IDENTIFIER {
        text id PK "UUIDv7"
        text workspace_id FK "workspace(id)"
        text reference_id FK "reference(id)"
        text identifier_type "doi, arxiv, pmid, isbn"
        text value "Raw input identifier"
        text normalized_value "Canonicalized identifier for deduplication"
        integer is_canonical "1 or 0"
        text created_at "RFC3339 UTC"
        text updated_at "RFC3339 UTC"
        text deleted_at "Tombstone"
        text hlc "HLC"
    }

    REFERENCE_RELATION {
        text id PK "UUIDv7"
        text workspace_id FK "workspace(id)"
        text source_reference_id FK "reference(id)"
        text target_reference_id FK "reference(id)"
        text relation_type "related, cites, cited-by"
        text created_at "RFC3339 UTC"
        text updated_at "RFC3339 UTC"
        text deleted_at "Tombstone"
        text hlc "HLC"
    }

    REFERENCE_NOTE {
        text id PK "UUIDv7"
        text workspace_id FK "workspace(id)"
        text reference_id FK "reference(id)"
        text title "Optional note title"
        text content "Note text / Markdown"
        text created_at "RFC3339 UTC"
        text updated_at "RFC3339 UTC"
        text deleted_at "Tombstone"
        text hlc "HLC"
    }

    BLOB {
        text id PK "UUIDv7"
        text workspace_id FK "workspace(id)"
        text sha256 UK "Content SHA-256 hash"
        integer byte_size "Byte count"
        text mime_type "MIME type"
        text storage_path "Relative local file path"
        text created_at "RFC3339 UTC"
        text updated_at "RFC3339 UTC"
        text deleted_at "Tombstone"
        text hlc "HLC"
    }

    ATTACHMENT {
        text id PK "UUIDv7"
        text workspace_id FK "workspace(id)"
        text reference_id FK "reference(id)"
        text page_id FK "page(id)"
        text blob_id FK "blob(id)"
        text filename "Display filename"
        text mime_type "MIME type"
        integer file_size "Byte count"
        text path "Optional direct path"
        text attachment_type "pdf, epub, snapshot, other"
        text content_hash "SHA-256 hash"
        text source "imported, linked, downloaded"
        text text_extraction_status "pending, extracting, done, failed, not_applicable"
        text created_at "RFC3339 UTC"
        text updated_at "RFC3339 UTC"
        text deleted_at "Tombstone"
        text hlc "HLC"
    }

    ANNOTATION {
        text id PK "UUIDv7"
        text workspace_id FK "workspace(id)"
        text attachment_id FK "attachment(id)"
        integer page_number "1-based PDF page"
        text annotation_type "highlight, note, rect"
        text text "Extracted highlighted text"
        text comment "User commentary"
        text color "Highlight color token"
        text position_data "JSON normalized rects and anchors"
        text created_at "RFC3339 UTC"
        text updated_at "RFC3339 UTC"
        text deleted_at "Tombstone"
        text hlc "HLC"
    }

    LINK {
        text id PK "UUIDv7"
        text workspace_id FK "workspace(id)"
        text source_id "Source entity UUID"
        text source_type "page, reference, row, canvas"
        text target_id "Target entity UUID"
        text target_type "page, reference, highlight_card, canvas, annotation"
        text link_type "wikilink, mention, citation, quote"
        text label "Title shown when the link was last indexed (migration 11)"
        text context "About 100 characters around the link (migration 11)"
        text created_at "RFC3339 UTC"
        text updated_at "RFC3339 UTC"
        text deleted_at "Tombstone"
        text hlc "HLC"
    }

    CANVAS {
        text id PK "UUIDv7"
        text workspace_id FK "workspace(id)"
        text name "Canvas board name"
        text description "Description"
        text viewport "JSON {x, y, zoom}"
        text icon "Optional emoji (migration 15)"
        text order_key "Fractional index, sidebar order (migration 15)"
        text settings "JSON object: snap, grid, minimap (migration 15)"
        text created_at "RFC3339 UTC"
        text updated_at "RFC3339 UTC"
        text deleted_at "Tombstone"
        text hlc "HLC"
    }

    CANVAS_ITEM {
        text id PK "UUIDv7"
        text workspace_id FK "workspace(id)"
        text canvas_id FK "canvas(id)"
        text item_type "card, note, reference, highlight, image, database_view, section, sticky, shape, text, canvas (checked in Rust)"
        text source_id "Source UUID, no foreign key (renamed from reference_target_id in migration 15)"
        text source_type "reference, annotation, page, database, canvas, blob"
        text source_snapshot "JSON copy of what the card shows from its source"
        real x "World X"
        real y "World Y"
        real width "Width"
        real height "Height"
        text content "Short plain content (legacy)"
        text style "JSON, keys checked per item type"
        text order_key "Fractional z-order, ties by id"
        text parent_item_id "Section the item is in"
        text group_id "Group shared by items"
        integer is_locked "0 or 1"
        text text_preview "Plain text kept by the webview, max 2,000 characters"
        text created_at "RFC3339 UTC"
        text updated_at "RFC3339 UTC"
        text deleted_at "Tombstone (soft delete)"
        text hlc "HLC"
    }

    CANVAS_CONNECTOR {
        text id PK "UUIDv7"
        text workspace_id FK "workspace(id)"
        text canvas_id FK "canvas(id)"
        text from_item_id "Item at the start, not a cascading key"
        text to_item_id "Item at the end, not a cascading key"
        text from_side "auto, top, right, bottom, left"
        text to_side "auto, top, right, bottom, left"
        text route "curve, straight, elbow"
        text label "Optional label"
        text arrow_start "none, arrow, dot"
        text arrow_end "none, arrow, dot"
        text line_style "solid, dashed"
        text color "One of the nine highlight colour names"
        text created_at "RFC3339 UTC"
        text updated_at "RFC3339 UTC"
        text deleted_at "Tombstone"
        text hlc "HLC"
    }

    CANVAS_ITEM_YJS_SNAPSHOT {
        text id PK "UUIDv7"
        text workspace_id FK "workspace(id)"
        text item_id FK "canvas_item(id), cascade on purge only"
        blob doc_binary "Merged Yjs document"
        blob state_vector "Yjs state vector"
        text created_at "RFC3339 UTC"
        text hlc "HLC"
    }

    CANVAS_ITEM_YJS_UPDATE {
        text id PK "UUIDv7"
        text workspace_id FK "workspace(id)"
        text item_id FK "canvas_item(id), cascade on purge only"
        blob update_binary "Incremental Yjs update"
        text created_at "RFC3339 UTC"
        text hlc "HLC"
    }

    SYNC_OP {
        text id PK "UUIDv7"
        text workspace_id FK "workspace(id)"
        text entity_type "Entity name"
        text entity_id "Entity UUID"
        text op_type "insert, update, delete"
        text payload "JSON operation payload"
        integer applied_locally "0 or 1"
        integer synced_to_cloud "0 or 1"
        text created_at "RFC3339 UTC"
        text updated_at "RFC3339 UTC"
        text deleted_at "Tombstone"
        text hlc "HLC"
    }

    SETTINGS {
        text id PK "UUIDv7"
        text workspace_id FK "workspace(id) or NULL"
        text key "Configuration key"
        text value_json "JSON configuration value"
        text created_at "RFC3339 UTC"
        text updated_at "RFC3339 UTC"
        text deleted_at "Tombstone"
        text hlc "HLC"
    }
```

---

## Canonical Identifiers & Duplicate Detection

The `reference_identifier` table stores raw and canonicalized values for external identifiers:
- **DOI**: Lowercased, stripped of URL prefixes (`https://doi.org/`, `http://dx.doi.org/`, `doi:`).
- **arXiv ID**: Lowercased, stripped of URL prefixes (`https://arxiv.org/abs/`, `arxiv:`).
- **PMID**: Numeric digits only (stripped of `https://pubmed.ncbi.nlm.nih.gov/`, `pmid:`).
- **ISBN**: Hyphens and spaces stripped, ending 'X' capitalized.
- **ISSN** (`issn`, since Phase 7): `NNNN-NNNN`, check digit validated, one row per ISSN of the reference's journal. It names a journal, not a work, so duplicate detection never uses it.

Indexed via `(workspace_id, identifier_type, normalized_value)` to provide $O(1)$ duplicate detection when adding items.

---

## Full-Text Search (FTS5) Virtual Tables

### 1. `reference_fts`
Virtual full-text table indexing reference and related research text:
- `reference_id` (UNINDEXED)
- `title`
- `creators` (concatenated given, family, and literal creator names)
- `abstract`
- `tags` (concatenated tag names)
- `notes` (concatenated attached note titles and contents)

Synchronized automatically using synchronous triggers on:
- `reference`: `trg_reference_ai`, `trg_reference_ad`, `trg_reference_au`
- `creator`: `trg_creator_ai`, `trg_creator_ad`, `trg_creator_au`
- `reference_tag`: `trg_reference_tag_ai`, `trg_reference_tag_ad`
- `reference_note`: `trg_reference_note_ai`, `trg_reference_note_ad`, `trg_reference_note_au`

### 2. `annotation_fts`
Virtual full-text table indexing PDF annotations and user comments:
- `annotation_id` (UNINDEXED)
- `text`
- `comment`

Synchronized automatically using triggers on `annotation`:
- `trg_annotation_ai` (AFTER INSERT)
- `trg_annotation_ad` (AFTER DELETE)
- `trg_annotation_au` (AFTER UPDATE)

---

## Metadata Resolvers Cache & Offline Retry Queue (v3)

### 1. `metadata_cache`
On-disk cache table with TTL for academic provider HTTP API responses (Crossref, OpenAlex, arXiv, PubMed, Open Library, Google Books, Unpaywall; rows cached from Semantic Scholar before its removal on 2026-11-30 are never read again):
- `id`: UUIDv7 primary key
- `provider`: Provider identifier string
- `identifier_type`: Canonical identifier type (`doi`, `arxiv`, `pmid`, `isbn`)
- `identifier_value`: Normalized identifier value
- `status_code`: HTTP status code
- `response_body`: Full response body payload
- `headers_json`: Optional JSON response headers (e.g. `retry-after`)
- `created_at`: UTC RFC3339 timestamp
- `expires_at`: Expiration timestamp based on configurable TTL (default 7 days)

Indexed on `(provider, identifier_type, identifier_value)` and `expires_at`.

### 2. `metadata_queue`
Retry queue for deferred metadata lookup when adding references offline or during network outages:
- `id`: UUIDv7 primary key
- `workspace_id`: Foreign key to `workspace(id)` ON DELETE CASCADE
- `reference_id`: Foreign key to `reference(id)` ON DELETE CASCADE
- `raw_input`: Original user input string
- `identifier_type`: Identifier type
- `identifier_value`: Normalized identifier value
- `status`: Queue status (`pending`, `processing`, `completed`, `failed`)
- `attempts`: Number of retry attempts made
- `max_attempts`: Retry threshold (default 5)
- `next_retry_at`: Scheduled retry time with exponential backoff and jitter
- `last_error`: Optional failure error details
- `created_at`: UTC RFC3339 timestamp
- `updated_at`: UTC RFC3339 timestamp

Indexed on `(status, next_retry_at)` and `reference_id`.

## Database Engine (v12)

Migration `0012_database_engine.sql`. The `database`, `property`, `row` and `view` tables come from v1; this migration is additive.

### Added columns

- `database`: `is_builtin` (0/1), `icon`, `cover_url`.
- `property`: `is_system` (0/1), `description`.

Cell values stay in `row.values_json`, an object keyed by property id. Relation cells are the exception: they live in `row_relation`.

### New tables

- `property_relation_config`: one row per relation property (`property_id` is unique). Holds `target_database_id`, `is_two_way` and, for two-way relations, `two_way_property_id`, the mirror property on the target database.
- `property_rollup_config`: one row per rollup property. Holds the `relation_property_id` to follow, the `target_property_id` to aggregate and the `calculation`.
- `row_relation`: one row per link between two database rows for a relation property. Soft-deleted (`deleted_at`) like other synced tables; a unique index allows one active row per `(property_id, source_row_id, target_row_id)`. Indexed on both directions.
- `rollup_cache`: derived rollup values per `(property_id, row_id)`. Not synced; rows are dropped when a dependency changes and recomputed on read.

### Added indexes

`idx_row_database_live` on `row(database_id, deleted_at)` and `idx_property_database_live` on `property(database_id, deleted_at, position)`.

## Built-in References Database (v13)

Migration `0013_builtin_references_database.sql`. Additive: nothing in the reference tables is read, changed or copied. See `docs/library-database.md` for how the Library uses it.

### New table

- `reference_custom_property`: the value a reference has for a property a person added to the References database. Columns `id`, `workspace_id`, `reference_id` (cascades with the reference), `property_id` (cascades with the property), `value_json` (the cell exactly as the property type stores it), `created_at`, `updated_at`, `hlc`. A unique index on `(reference_id, property_id)` allows one value per reference and property. A cleared cell has no row.

### Seeded rows (one set per live workspace)

- A `database` named References with `is_builtin = 1` and id `db-references-builtin-<workspace id>`. The id is derived from the workspace because workspace ids are generated at run time and databases belong to a workspace.
- 14 `property` rows with `is_system = 1`, one per reference field. A property id is the database id, a colon and the field key (`...:title`, `...:status`, `...:date_added`). The fields are title, item type, authors, year, publication date, publication, reading status, DOI, citation key, tags, collections, attachments, date added and last edited.
- 4 `view` rows, the library views Phase 2 started with (`...:view-all`, `...:view-to-read`, `...:view-reading`, `...:view-by-status`), with the column order and widths of the Phase 2 table.

New workspaces get the same rows when they are created (`ensure_references_database`), and asking for the References database of a workspace that has none creates them. The seeding in the migration and in Rust is checked to produce identical rows by a test.

References are **not** copied into `row`: the References database has no `row` rows. Its rows are the `reference` rows themselves.


## Workflow Databases, Inbox and Sample Data (v14)

Migration `0014_workflow_databases.sql`. Additive: no existing table is altered and no existing row is touched. See `docs/workflow.md` for how the features work.

### New tables

- `inbox_item`: something captured quickly and not yet filed. Columns `id`, `workspace_id`, `kind` (`note`, `task`, `link`, `doi`), `body`, `status` (`new`, `filed`, `dismissed`), `filed_type` and `filed_id` (where it went), `created_at`, `updated_at`, `deleted_at`, `hlc`. Indexed on `(workspace_id, status, created_at)`.
- `daily_note`: which page is the note of a day. Primary key `(workspace_id, note_date)` with `note_date` as local `YYYY-MM-DD`; `page_id` cascades with the page.
- `sample_record`: the records the first-run sample workspace created, so "Clear sample data" removes exactly those. Primary key `(entity_type, entity_id)`; `entity_type` is `page`, `reference`, `collection` or `row`.
- `task_reminder_fired`: a task reminder that was sent, by `(row_id, fire_at)`. Moving the due date or changing the reminder gives a new `fire_at`, so the new reminder is sent too. Not synced; rows older than 30 days are pruned.

### Seeded rows (one set per live workspace, by the app rather than by the migration)

The Projects and Tasks databases are created by `db::workflow::ensure_workflow_databases`, when the app starts (`Db::init`) and when a workspace is created, not by SQL in the migration. Their two-way relation uses the same helpers as any relation, and one seeding path cannot drift from itself. It never changes what exists, so a renamed property or an edited view is kept.

- `database` rows with `is_builtin = 1`: `db-projects-builtin-<workspace id>` and `db-tasks-builtin-<workspace id>`. They cannot be deleted.
- Properties, with ids `<database id>:<key>`:
  - Projects: `title` (Name), `status` (Planning, Active, Paused, Completed), `priority` (Low, Medium, High), `target_date`, `reference` (Related reference, a citation), `notes`, and `tasks` (the mirror of the Tasks relation).
  - Tasks: `title` (Task name), `status` (To do, Doing, Done), `due` (Due date, with an optional reminder), `priority`, `reference` (Reference, a citation), and `project` (a two-way relation to Projects).
  - The properties are ordinary (`is_system = 0`), so people can add statuses or rename them; code that reads them by id copes with one being gone.
- Views: Tasks has Today, This week, Kanban by status and Timeline; Projects has All projects and By status.

### Relative dates in filters

A date filter value may be a token resolved each time the query runs: `@today`, `@yesterday`, `@tomorrow`, `@today+7`, `@today-3`, `@week_start`, `@week_end` (Monday to Sunday), `@month_start`, `@month_end`. The Today view is "due on or before `@today`, and not done"; This week is "due between `@week_start` and `@week_end`, and not done". An unknown token matches nothing.

## Canvas Model (v15)

Migration `0015_canvas_model.sql`. Alters the two Phase 1 tables (`canvas`, `canvas_item`) instead of re-creating them, so rows written by earlier builds keep every value. The runner backs up the database first. See `docs/canvas-model.md` for the rules.

### Altered tables

- `canvas`: adds `icon`, `order_key` (fractional, default `a0`) and `settings` (JSON object, default `{}`). `viewport` stays (JSON `{x, y, zoom}`).
- `canvas_item`: `reference_target_id` is renamed `source_id` (no foreign key). Adds `source_type`, `source_snapshot`, `order_key` (default `a0`), `parent_item_id`, `group_id`, `is_locked` (default 0) and `text_preview`. A legacy `reference_card` row becomes `item_type = 'reference'` with `source_type = 'reference'`.

### New tables

- `canvas_connector`: a line between two items on one canvas. Both ends are required; they are not cascading keys. A connector whose item is in the Trash is hidden, and returns with the item.
- `canvas_item_yjs_snapshot` and `canvas_item_yjs_update`: one Yjs document per text card, the same shape as `page_yjs_*`. `item_id` cascades, which only fires when a purge from the Trash removes the item.

### Added indexes

`idx_canvas_order (workspace_id, deleted_at, order_key, id)`, `idx_canvas_item_canvas_deleted (canvas_id, deleted_at)`, `idx_canvas_item_parent`, `idx_canvas_item_group`, `idx_canvas_item_source (source_type, source_id)`, `idx_canvas_connector_canvas (canvas_id, deleted_at)`, `idx_canvas_connector_from`, `idx_canvas_connector_to`, and the item index on each Yjs table.

## Canvas Trash (v16)

Migration `0016_canvas_trash.sql`. Adds `delete_kind` to `canvas_item` and `canvas_connector` (NULL: the person deleted it and it is listed in the Trash; `undo`: the creation was undone and the row is hidden but not listed) and partial indexes for the Trash query.

## AI settings and the "No AI" flag (v17)

Migration `0017_ai_settings.sql` (Phase 6, prompt 6.1). Additive only: two new tables, nothing existing is changed. The runner backs up the database first. Both tables carry the sync-ready columns (`id` UUIDv7, `workspace_id`, `created_at`, `updated_at`, `deleted_at`, `hlc`).

### New tables

- `ai_workspace_setting`: one live row per workspace (a partial unique index on `workspace_id` where not deleted). `ai_enabled` (0 or 1, default 0: AI is off in a workspace until the person turns it on), `mode` (`own_key` or `hosted`, NULL until chosen), `model` (NULL means the default), `skip_preview_destination` ("Don't ask again": `own_key` or `hosted`, NULL means ask every time). One destination is remembered at a time, so a request to the other destination asks again.
- `ai_exclusion`: the "No AI" flag. `entity_type` is one of `reference`, `attachment`, `page`, `database`, `canvas`, `collection`; `entity_id` is the item. One live row per item (a partial unique index on `entity_type, entity_id` where not deleted). The flag is stored here rather than as a column on six tables, so it can be listed and removed in one place. What a flag covers (its attachments, sub-pages, rows and so on) is worked out when asked, not stored; see `docs/ai.md`.

### Not a table

The app-wide switch "Use AI in Notebarn" is a `settings` row with no workspace (`workspace_id` NULL) and the key `ai_app_enabled` (JSON `true` or `false`; no row means on). It is read and written by `src/ai/settings.rs` directly.

### The way back

Dropping both tables returns AI to its starting state: every workspace has AI off and no item is marked No AI. No library content is touched, and nothing else reads these tables. To go back to a version of the app that ends at migration 16, restore the backup the runner made before it applied 17 (Settings, Backups), or drop the two tables and delete the `ai_app_enabled` settings row, then set `schema_migrations` back to version 16.

## Chat history (v18)

Migration `0018_ai_chat.sql` (Phase 6, prompt 6.4). Additive only: three new tables, nothing existing is changed. The runner backs up the database first, and because backups copy the whole database file, conversations are in every backup.

### New tables

- `ai_thread`: one conversation. `scope_type` is `paper`, `collection`, `canvas`, `page` or `library`; `scope_id` is that item (NULL for the whole library). `title` starts as the first question and can be renamed.
- `ai_message`: a question (`role` `user`; `content_json` is `{"text": ...}`) or an answer (`role` `assistant`; `content_json` holds the claims with the passages they cite, how the answer was declined if it was, and how many claims were dropped). `model`, `mode` (`own_key` or `hosted`) and the token counts are filled only when a request was sent; an answer declined on this computer has none.
- `ai_message_source`: a passage found for an answer. The columns are those the prompt lists (`reference_id`, `attachment_id`, `page_number`, `char_start`, `char_end`, `quote`) plus four that the prompt's list cannot do without: `source_type` and `source_id` (what holds the passage: a file, highlight, note, page, card or abstract), because a highlight or a page has neither a reference nor an attachment to point at, and the flag check and "open at the page" need to find it; and `score` and `sent`, so "Show passages" can show every passage with its closeness and whether it went in the request, for as long as the conversation exists.

### Deleting

Deleting a conversation, or all of them, **removes the rows** (the foreign keys cascade from thread to messages to passages) instead of setting `deleted_at`: a conversation the person deleted must not stay on disk. The `deleted_at` and `hlc` columns exist so the three tables have the same shape as the others.

### Why local

Conversations are the person's own writing and quotes from their library. Nothing reads these tables except the chat panel and the code that builds a follow-up request, and a follow-up resends earlier turns only inside a request the person agreed to in the preview. An earlier turn whose passages are now marked No AI stays in the history and is never resent.

### Way back

Dropping the three tables loses only the conversations; no library content is touched. To go back to a version of the app that ends at migration 17, restore the backup the runner made before it applied 18 (Settings, Backups), or drop the three tables and set `schema_migrations` back to version 17.

## AI-filled cells (v19)

Migration `0019_ai_cell_provenance.sql` (Phase 6, prompt 6.6). Additive only: one new table, nothing existing is changed. The runner backs up the database first.

### New table

- `ai_cell_provenance`: where the value an AI wrote into a database cell came from. One live record for each cell (a unique index on `row_id` and `property_id` where `deleted_at` is empty); a new fill soft-deletes the earlier record and writes a new one.
  - `id`, `workspace_id`, `row_id`, `property_id`, `created_at`, `updated_at`, `deleted_at`, `hlc`: the usual columns. `row_id` and `property_id` cascade when the row or column is removed.
  - `value_json`: the value the AI wrote, as the cell stores it (a string, a number, or `null` when the paper does not say).
  - `passages_json`: where it was read, `[{ attachmentId, referenceId, page, charStart, charEnd, anchor }]`, where `anchor` is a W3C TextQuote (`{ exact, prefix, suffix }`) or `null` when the quoted words were not found on the page. Empty when the paper does not say.
  - `model`: the model that read it.
  - `state`: `unconfirmed` or `confirmed`.
  - `note`: "Not reported in the paper" when the cell was left empty because the paper does not say.
  - `previous_value_json`: **one column the prompt does not list.** What the cell held before a fill the person chose to Replace, so that Undo fill can put it back. It is `NULL` when the cell was empty or held an earlier AI value.

### The value stays in the row

A cell's value is in `row.values_json` as always, so every view, filter, sort, formula, export and search sees the AI's value like any other. This table holds what the row cannot. The mark "AI-generated, check source" is shown only while the cell's current value still equals `value_json` and `state` is `unconfirmed`: a hand edit therefore needs no change to this table, and undoing the edit brings the mark back.

### The way back

Dropping the table loses only the source links and the marks; every cell keeps its value. To go back to a version of the app that ends at migration 18, restore the backup the runner made before it applied 19 (Settings, Backups), or drop the table and set `schema_migrations` back to version 18.

## Study decks, cards and reviews (v20)

Migration `0020_study.sql` (Phase 6, prompt 6.7). Additive only: three new tables, nothing existing is changed. The runner backs up the database first. Study works on every plan, offline and with no account; only generating cards with AI needs a plan.

### New tables

- `study_deck`: `id`, `workspace_id`, `name`, `source_type` (`manual`, `reference` or `collection`), `source_id`, and the usual `created_at`, `updated_at`, `deleted_at`, `hlc`.
- `study_card`: `id`, `workspace_id`, `deck_id` (cascades with the deck), `front` (the question), `back` (the answer: for a card made from a highlight, the highlight's own words, copied), `annotation_id`, `reference_id` and `page_number` (where it came from; both foreign keys are `ON DELETE SET NULL`, so a card outlives its highlight and its paper), `ai_generated`, `state` (`draft`, `active` or `suspended`) and the usual columns. **Three columns the prompt does not list:** `kind` (`flashcard`, `choice` or `short`), `choices_json` (the options of a multiple-choice card, one of them equal to `back`) and `model` (the model that wrote an AI card), so quizzes need no second table.
- `study_review`: one answer to one card: `card_id` (cascades), `grade` (1 again, 2 hard, 3 good, 4 easy), `reviewed_at`, and the schedule after the answer: `interval_days`, `ease` and `due_at`. **One column the prompt does not list:** `answer_given`, what the person chose or typed on a quiz card.

### The schedule is not stored on the card

A card's schedule is read from its latest review (and the number of good answers in a row before it), so there is one place to look and nothing to keep in step. A card that was never reviewed is new and due now. Drafts and suspended cards are never due. Deleting a deck, a card or a review sets `deleted_at`; removing a deck takes its cards with it.

### The way back

Dropping the three tables loses the decks, the cards and the review history, and nothing else: no library content, highlight or paper is touched. To go back to a version of the app that ends at migration 19, restore the backup the runner made before it applied 20 (Settings, Backups), or drop the three tables and set `schema_migrations` back to version 19.

## Find-and-collect runs (v21)

Migration `0021_collect_run.sql` (Phase 6, prompt 6.8). Additive only: one new table, nothing existing is changed. The runner backs up the database first. A run is one use of the find-and-collect agent; the candidates it proposes are ordinary rows of an ordinary database ("Candidates: ..."), not papers in the library.

### New table

- `collect_run`: `id`, `workspace_id`, `prompt` (the person's words), `database_id` (the candidates database; cascades with it), `state` (`running`, `done`, `stopped`, `cancelled` or `failed`), `steps_done`, `queries_json` (the searches the agent chose, with whether each is done), and the usual `created_at`, `updated_at`, `deleted_at`, `hlc`. **Five columns the prompt does not list:** `ai_requests`, `input_tokens`, `output_tokens` (the usage line shown after a run), `candidates_found` and `note` (why a run stopped early, in words for the person; never document text or an answer).

### What a run writes, and when

A run adds rows to its own candidates database in whole batches, each batch in one transaction together with the run's progress, so a restart never leaves a half-written batch. It resumes from the first batch not written. Nothing is added to the library by a run: only the person's "Add to library" does that.

### The way back

Dropping the table loses the run history only: the candidates databases and every paper in the library stay as they are. To go back to a version of the app that ends at migration 20, restore the backup the runner made before it applied 21 (Settings, Backups), or drop the table and set `schema_migrations` back to version 20.

## Integrity checks (v22)

Migration `0022_integrity_checks.sql` (Phase 7, prompt 7.1). Additive: two new tables, one new property row for the Library's References database (the Verification column), and a change to its two default view layouts only when they are still the untouched defaults. No reference, creator, page or file is changed. The runner backs up the database first.

### New tables

- `reference_verification`: the last result of checking one reference against public services. `status` is `verified`, `details_differ`, `not_found`, `possibly_hallucinated` or `could_not_check`; `similarity` (title similarity of the best candidate, 0 to 1); `summary_text` (one plain sentence: why); `details_json` (per field yours and theirs, the services asked and what each answered; metadata only, never an abstract or a note); `fingerprint` (a hash of the fields that were compared); `checked_at`; and the usual `created_at`, `updated_at`, `deleted_at`, `hlc`. One live row per reference (a unique index on `reference_id` where `deleted_at` is empty). "Not checked yet" is the absence of a row. A `could_not_check` row is written only when the reference has no earlier result, so a service that was off, offline or at its limit never replaces a real result. This is **not** the reading status: `reference.status` is not touched.
- `integrity_dismissal`: the one place every integrity check records a flag the person dismissed. `subject_type` (`reference`, `citation`, `page` or `review_record`), `subject_id`, `check_kind` (which check raised it), `fingerprint` (a hash of the data the flag was about), `reason_code`, `reason_text`, and the usual columns. One live row per (`subject_type`, `subject_id`, `check_kind`, `fingerprint`). A flag is hidden while its fingerprint matches and returns by itself when the data changes. Undo sets `deleted_at`.

Both tables have the sync-ready columns (`id`, `workspace_id`, `created_at`, `updated_at`, `deleted_at`, `hlc`).

### The Verification column

The Library is a database projection (`db/projections/references.rs`), and its columns are `property` rows. The migration inserts, with `INSERT OR IGNORE`, one read-only `select` property per References database: id `<database id>:verification`, name "Verification", position 15.0, with the five statuses as its options. The Rust definition and the migration carry the same configuration, and a test keeps them equal. Two `UPDATE view SET layout_config` statements put the column after "Reading status" in the two default layouts, and match only a layout that is still exactly the old default, so a view the person has changed is left alone. The value is read from `reference_verification` by `VERIFICATION_SQL`; "not checked yet" is an empty cell. The TypeScript mirror is `referenceFields.ts` (and `mockDatabase.ts` for the browser preview).

### The way back

Dropping the two tables loses the check results and the dismissals only, and the Verification column then shows empty (delete the `<database id>:verification` property rows to remove it). No reference, page or file is touched. To go back to a version of the app that ends at migration 21, restore the backup the runner made before it applied 22 (Settings, Backups), or drop the two tables and set `schema_migrations` back to version 21.

## Notifications and retraction alerts (v23)

Migration `0023_notifications_retractions.sql` (Phase 7, prompt 7.2). Additive: two new tables, one new property row for the Library's References database (the Retraction notice column), and a change to its two default view layouts only when they are still the untouched defaults. No reference, creator, page or file is changed. The runner backs up the database first.

### New tables

- `app_notification`: the notification centre. `kind` is `retraction`, `follow_feed`, `integrity` or `system` (7.6 adds the second kind); `severity` is `info` or `warning`; `title`, `body`; `links_json` is a JSON array of typed links (`{"type": "reference" | "page", "id", "label", "referenceId"}`); `source_key` says what the notification is about (for a retraction run, the paper and the notice), so a repeated check never creates a second row. A unique index on (`workspace_id`, `source_key`) where `deleted_at` is empty enforces that. `read_at` and `dismissed_at` are the person's state; `deleted_at` is for sync. Plus `created_at`, `updated_at` and `hlc`.
- `retraction_alert`: that a list or a service lists a notice for a reference. `nature` is `retraction`, `correction`, `expression_of_concern` or `reinstatement`; `notice_doi` (an empty string when the list gives none, so the unique index holds), `notice_date`, `original_doi`, `reasons_text`; `source` is `retraction_watch`, `crossref` or `openalex`; `dataset_date` (the date of the list, or the day of a live check); `state` is `new`, `seen`, `dismissed` or `resolved`; `first_seen_at`. A unique index on (`reference_id`, `nature`, `notice_doi`) where `deleted_at` is empty gives one alert per notice however often the list is compared. A reinstatement sets the earlier retraction or expression-of-concern alerts of the paper to `resolved`; corrections stand. A dismissal is recorded in `integrity_dismissal` with `check_kind` `retraction` and a fingerprint of reference, nature and notice DOI, so a dismissed notice stays dismissed and a new notice for the same paper returns.

Both tables have the sync-ready columns (`id`, `workspace_id`, `created_at`, `updated_at`, `deleted_at`, `hlc`).

### The Retraction notice column

As with Verification in v22, one read-only `select` property per References database: id `<database id>:retraction`, name "Retraction notice", position 16.0, options Retraction notice, Expression of concern and Correction notice. The value is the most serious notice still open for the reference, read from `retraction_alert`. The two default layouts get the column after Verification, and only an untouched default is changed.

### The retraction list is a derived file, not part of this database

The downloaded Retraction Watch list is read into `<library folder>/index/retractions.sqlite`, next to `embeddings.sqlite`. It is derived data that anyone can rebuild by downloading the same public file again. It holds no data of yours and no sync-ready columns, because it is never edited, merged or synced; each computer downloads its own. The file has one table (`notice`, by original DOI and PubMed id) and a `meta` table with the date, row count, source address, size and `ETag`. It is built in a temporary file and moved into place only when the header row is right and it has at least 10,000 usable rows, so a bad download never replaces a good list. "Remove the retraction list" deletes the file. The schedule's state (interval, last check, next check, whether the one-time offer was answered, system notifications) is the global setting `retraction.schedule`.

### The way back

Dropping the two tables loses the alerts and the notifications only, and the new column then shows empty (delete the `<database id>:retraction` property rows to remove it). No reference, page or file is touched. To go back to a version of the app that ends at migration 22, restore the backup the runner made before it applied 23 (Settings, Backups), or drop the two tables and set `schema_migrations` back to version 22.

## Source notes (v24)

Migration `0024_source_notes.sql` (Phase 7, prompt 7.3). Additive: one new table, one new property row for the References database (the Source notes column) and a change to its two default view layouts only when they are still the untouched defaults. No reference is changed. The runner backs up the database first.

The Phase 7 plan expected no migration for source notes. One is needed for the Library column and filter and to keep what a lookup said about a published version, so it takes number 24 and the later Phase 7 migrations move up by one.

### New table

- `reference_source_note`: `reference_id`; `kind` (`imported_list`, `doaj`, `preprint`, `published_version`, `duplicate`); `subject_key` (the list's name, `doaj`, the published DOI, or the other reference's id); `details_json` (what the note is based on); `fingerprint` (the data a dismissal is about); `found_at`; and the sync-ready columns. A unique index on (`reference_id`, `kind`, `subject_key`) where `deleted_at` is empty. All but `published_version` rows are worked out again from what is on the computer; a dismissal is in `integrity_dismissal` with `check_kind` `source:<kind>:<subject_key>`.

A `preprint-of` row in `reference_relation` (source: the preprint) is written only when the person says two items are the same work. A merge of the two sets it aside, and undoing the merge brings it back.

### The Source notes column

One read-only `select` property per References database: id `<database id>:source_notes`, position 17.0, one option. A row has the value when it has a note that is not dismissed.

### Journal lists are a separate file, not part of this database

`<library folder>/index/journals.sqlite` holds the DOAJ list and the lists the person imported: `list` (name, source address, list date, row counts, when added) and `journal` (ISSN or normalised name per list). It is kept apart because it is large, replaced as a whole and never merged or synced, so it has no sync-ready columns. The app starts and works without it. If it is deleted, the DOAJ list can be downloaded again and an imported list imported again from the person's file; a full backup includes the file because it is inside the library folder.

### The way back

Dropping the table loses the notes only; dismissals and links stay. Delete the `<database id>:source_notes` property rows to remove the column. To go back to a version of the app that ends at migration 23, restore the backup the runner made before it applied 24 (Settings, Backups), or drop the table and set `schema_migrations` back to version 23.

## Link check results (v25)

Migration `0025_link_check.sql` (Phase 7, prompt 7.4). Additive: one new table. Nothing existing changes. The runner backs up the database first.

- `link_check`: `url` (for a DOI, `https://doi.org/<doi>` in lower case; otherwise the address asked), `kind` (`doi`, `web`), `status` (`ok`, `redirect`, `not_found`, `blocked`, `error`), `http_status`, `final_url` (where a redirect led; the prompt did not list it, and "Leads to a different address" needs it), `checked_at`, and the sync-ready columns. A unique index on (`workspace_id`, `kind`, `url`) where `deleted_at` is empty. It holds no page, sentence or title. A row older than 7 days is ignored and overwritten by the next check.

The checklist needs no other table. Dismissals are in `integrity_dismissal` (`subject_type` `page`, `check_kind` `checklist`). The reading list and "Include sub-pages" are kept per page in `settings` (key `checklist.page.<page id>`).

### The way back

Dropping `link_check` loses the remembered results only; the next check asks again. To go back to a version of the app that ends at migration 24, restore the backup the runner made before it applied 25 (Settings, Backups), or drop the table and delete the version 25 row from `schema_migrations`.

## Follows and the feed (v26)

Migration `0026_follows.sql` (Phase 7, prompt 7.6, stage O2). Additive: two new tables. Nothing existing changes. The runner backs up the database first.

- `follow`: something the person chose to keep an eye on. `kind` (`author`, `topic`, `seed`, `search`), `label`, `openalex_id` (the author `A...`, topic `T...` or seed work `W...`), `query_text` (the words of a followed search), `filters_json` (years and type of a followed search), `enabled`, `interval_hours` (never below 24, enforced by a check constraint), `last_checked_at` (the last good check), `last_result_count`, `last_error_kind` (`offline`, `limit`, `unreadable` or empty), and the sync-ready columns. A follow is deleted by setting `deleted_at`.
- `last_attempt_at` is not in the prompt's column list. It is the time of the last try, so that a failed check waits six hours before the next; `last_checked_at` is only the last success and cannot say that.
- `feed_item`: a paper a follow found. `follow_id`, `openalex_id`, `doi`, `title`, `authors_json` (name and OpenAlex author id, so "Follow author" can start from a row), `year`, `venue`, `abstract_snippet` (plain text, cut at 500 characters), `first_seen_at`, `state` (`new`, `seen`, `saved`, `dismissed`), and the sync-ready columns. A unique index on (`follow_id`, `openalex_id`) where `deleted_at` is empty is what stops a paper appearing twice for one follow.

Deleting a follow marks its `new`, `seen` and `dismissed` items deleted and keeps the `saved` ones, which then show "A follow you deleted" as their source.

The schedule itself (the switch "Check my follows while Notebarn is open", whether the one-time offer was answered, and the time before which nothing is asked after OpenAlex said the day's allowance is used up) is an app-wide setting under the key `follows.schedule`, not a table. The result of the last "Missing from my library" run is an app-wide setting under `discovery.missing:<workspace id>:<collection id or all>`. Discovery's saved answers are rows of the existing `metadata_cache` table (provider `openalex`, identifier types `discovery:links`, `discovery:by_ids`, `discovery:by_dois`, `discovery:by_doi`, `discovery:cited_by` and `discovery:ref_lists`, seven-day time-to-live), so they need no migration. Relations between a paper and a work added from Explore are rows of the existing `reference_relation` table (`cites` and `cited-by`).

**The way back.** Dropping both tables loses the follows and the feed only; the library is untouched. To go back to a version of the app that ends at migration 25, restore the backup the runner made before it applied 26 (Settings, Backups), or run `DROP TABLE feed_item; DROP TABLE follow; DELETE FROM schema_migrations WHERE version = 26;`. The migration test runs exactly that statement.

## Page icons of imported pages (v27)

Migration `0027_page_icons.sql` (stage O9). Data only: pages whose icon is the name `clipboard-check` or `sticky-note`, which the importers stored before 1.0, get 📋 or 📝. No column or table changes. The runner backs up the database first.

### The way back

Restore the backup made before the migration. There is no reason to: the old values only showed as text in the sidebar.

## Search by meaning: a separate index file (no migration)

Prompt 6.3 adds no desktop migration. The vectors live in their own SQLite file, `<library folder>/index/embeddings.sqlite`, so the main database never loads `sqlite-vec` and a failure of the extension turns off search by meaning and nothing else. The file is inside the library folder, so an export includes it and an import brings it back (or, if the file is missing or damaged, the app makes a new one and the worker fills it).

The file has its own version, in `PRAGMA user_version` (now 1), and records the model that made its vectors (`index_meta.model_id`). A file with another version, another model, a failed SQLite check, or passages and vectors that do not match is set aside as `embeddings.sqlite.damaged` and replaced by an empty one. It holds nothing that cannot be rebuilt from the main database. It holds no text: a passage is found again by its source, page and character range, and checked against its hash.

- `embedding_chunk`: one row per passage. `chunk_key` (integer, the key the vector table uses), `id` (UUIDv7), `workspace_id`, `source_type` (`pdf_pages`, `highlight`, `note`, `page`, `canvas_card`, `reference`), `source_id`, `reference_id`, `attachment_id`, `page_number`, `char_start` and `char_end` (characters, not bytes, into the text the passage was cut from), `text_hash` (SHA-256 of the passage), `model_id`, `created_at`, `updated_at`, `deleted_at`, `hlc`. Rows are removed, not marked deleted: `deleted_at` stays empty and `hlc` is kept so the table has the same shape as the others.
- `embedding_vec`: a `vec0` virtual table, `chunk_key` and `embedding float[384]` with cosine distance.
- `source_state`: per source, when it last changed (`source_updated_at`), the hash of everything indexed from it, how many passages it had and when it was indexed. The worker compares this with the library to find what is out of date.
- `index_meta`: `model_id` and `last_updated`.

Why this is per device: the index and the `background_job` queue are derived from the library and cost compute to make, so they are never synced and each computer builds its own. The file is a derived cache: it needs no tombstones, and the queue table (`background_job`, from migration 6) has no sync columns either.

The file uses a rollback journal (`journal_mode = DELETE`), so it is whole between writes and a backup that copies it needs no side files.
