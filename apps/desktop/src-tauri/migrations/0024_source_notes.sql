-- SPDX-FileCopyrightText: 2026 The Notebarn contributors
-- SPDX-License-Identifier: GPL-3.0-or-later

-- Source notes (Phase 7, prompt 7.3).
--
-- Additive only: one new table and one new Library column. Nothing existing is changed except the
-- two default Library layouts, and only where the person has not edited them. The runner backs up
-- the database before this runs.
--
-- `reference_source_note` holds what the app can say about where a reference was published: it
-- appears on a list, it is a preprint, a published version may exist, another item looks like the
-- same work. A note records what was compared, never a judgement about the journal. Notes about
-- lists, preprints and duplicates are worked out again from the lists and the library, so they can
-- always be rebuilt; a note about a published version came from a lookup the person asked for.
-- Dismissals are in `integrity_dismissal` and outlive the notes.
--
-- The journal lists themselves are NOT in this database. They are a derived file,
-- `<library>/index/journals.sqlite` (docs/db-schema.md).
--
-- The way back: dropping the table loses the notes only. No reference, page or file is touched.

CREATE TABLE IF NOT EXISTS reference_source_note (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    reference_id TEXT NOT NULL REFERENCES reference(id) ON DELETE CASCADE,
    kind TEXT NOT NULL
        CHECK (kind IN ('imported_list', 'doaj', 'preprint', 'published_version', 'duplicate')),
    -- What tells two notes of one kind apart: a list's name, a published DOI, another reference.
    subject_key TEXT NOT NULL DEFAULT '',
    details_json TEXT NOT NULL DEFAULT '{}',
    -- A hash of the data the note is about. A dismissal holds while this stays the same.
    fingerprint TEXT NOT NULL,
    found_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_reference_source_note_one
    ON reference_source_note(reference_id, kind, subject_key) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_reference_source_note_workspace
    ON reference_source_note(workspace_id) WHERE deleted_at IS NULL;

-- The Library gets a "Source notes" column, next to Retraction notice: a read-only system property
-- that shows whether a reference has a note that was not dismissed.
INSERT OR IGNORE INTO property
    (id, workspace_id, database_id, name, property_type, config, is_system, position,
     created_at, updated_at, hlc)
SELECT d.id || ':source_notes', d.workspace_id, d.id, 'Source notes', 'select',
       '{"readOnly":true,"options":[{"id":"has_notes","name":"Source notes","color":"gray"}]}',
       1, 17.0, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now'),
       '0000-0000-node0'
FROM database d
WHERE d.is_builtin = 1 AND d.id = 'db-references-builtin-' || d.workspace_id;

-- As in migration 23: the old default layouts are matched, and the new ones written, with the
-- "@field" markers replaced by the database id. A layout the person changed is left alone.
-- A layout written by migration 23 has a Verification width of 140; one made for a new workspace
-- after that has 180. Both are untouched defaults.

UPDATE view SET layout_config = replace('{"hidden":["@date","@doi","@citation_key","@collections","@last_edited"],"order":["@title","@item_type","@creators","@year","@publication_title","@tags","@status","@verification","@retraction","@source_notes","@date_added","@attachments"],"widths":{"@title":320,"@item_type":110,"@creators":180,"@year":70,"@publication_title":160,"@tags":150,"@status":110,"@verification":140,"@retraction":150,"@source_notes":130,"@date_added":110,"@attachments":48}}',
    '"@', '"' || database_id || ':')
WHERE database_id LIKE 'db-references-builtin-%'
  AND layout_config = replace('{"hidden":["@date","@doi","@citation_key","@collections","@last_edited"],"order":["@title","@item_type","@creators","@year","@publication_title","@tags","@status","@verification","@retraction","@date_added","@attachments"],"widths":{"@title":320,"@item_type":110,"@creators":180,"@year":70,"@publication_title":160,"@tags":150,"@status":110,"@verification":140,"@retraction":150,"@date_added":110,"@attachments":48}}',
    '"@', '"' || database_id || ':');

UPDATE view SET layout_config = replace('{"hidden":["@date","@doi","@citation_key","@collections","@last_edited"],"order":["@title","@item_type","@creators","@year","@publication_title","@tags","@status","@verification","@retraction","@source_notes","@date_added","@attachments"],"widths":{"@title":320,"@item_type":110,"@creators":180,"@year":70,"@publication_title":160,"@tags":150,"@status":110,"@verification":180,"@retraction":150,"@source_notes":130,"@date_added":110,"@attachments":48}}',
    '"@', '"' || database_id || ':')
WHERE database_id LIKE 'db-references-builtin-%'
  AND layout_config = replace('{"hidden":["@date","@doi","@citation_key","@collections","@last_edited"],"order":["@title","@item_type","@creators","@year","@publication_title","@tags","@status","@verification","@retraction","@date_added","@attachments"],"widths":{"@title":320,"@item_type":110,"@creators":180,"@year":70,"@publication_title":160,"@tags":150,"@status":110,"@verification":180,"@retraction":150,"@date_added":110,"@attachments":48}}',
    '"@', '"' || database_id || ':');

UPDATE view SET layout_config = replace('{"hidden":["@date","@doi","@citation_key","@collections","@last_edited","@date_added"],"order":["@title","@item_type","@creators","@year","@publication_title","@tags","@status","@verification","@retraction","@source_notes","@date_added","@attachments"],"widths":{"@title":320,"@item_type":110,"@creators":180,"@year":70,"@publication_title":160,"@tags":150,"@status":110,"@verification":140,"@retraction":150,"@source_notes":130,"@date_added":110,"@attachments":48}}',
    '"@', '"' || database_id || ':')
WHERE database_id LIKE 'db-references-builtin-%'
  AND layout_config = replace('{"hidden":["@date","@doi","@citation_key","@collections","@last_edited","@date_added"],"order":["@title","@item_type","@creators","@year","@publication_title","@tags","@status","@verification","@retraction","@date_added","@attachments"],"widths":{"@title":320,"@item_type":110,"@creators":180,"@year":70,"@publication_title":160,"@tags":150,"@status":110,"@verification":140,"@retraction":150,"@date_added":110,"@attachments":48}}',
    '"@', '"' || database_id || ':');

UPDATE view SET layout_config = replace('{"hidden":["@date","@doi","@citation_key","@collections","@last_edited","@date_added"],"order":["@title","@item_type","@creators","@year","@publication_title","@tags","@status","@verification","@retraction","@source_notes","@date_added","@attachments"],"widths":{"@title":320,"@item_type":110,"@creators":180,"@year":70,"@publication_title":160,"@tags":150,"@status":110,"@verification":180,"@retraction":150,"@source_notes":130,"@date_added":110,"@attachments":48}}',
    '"@', '"' || database_id || ':')
WHERE database_id LIKE 'db-references-builtin-%'
  AND layout_config = replace('{"hidden":["@date","@doi","@citation_key","@collections","@last_edited","@date_added"],"order":["@title","@item_type","@creators","@year","@publication_title","@tags","@status","@verification","@retraction","@date_added","@attachments"],"widths":{"@title":320,"@item_type":110,"@creators":180,"@year":70,"@publication_title":160,"@tags":150,"@status":110,"@verification":180,"@retraction":150,"@date_added":110,"@attachments":48}}',
    '"@', '"' || database_id || ':');
