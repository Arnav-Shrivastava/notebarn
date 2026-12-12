-- SPDX-FileCopyrightText: 2026 The Notebarn contributors
-- SPDX-License-Identifier: GPL-3.0-or-later

-- Integrity checks (Phase 7, prompt 7.1).
--
-- Additive only: two new tables, nothing existing is changed. The runner backs up the database
-- before this runs.
--
-- `reference_verification` holds the last result of checking one reference against public
-- scholarly services. It is NOT the reading status of a reference (`reference.status`), which this
-- migration does not touch. "Not checked yet" is the absence of a row. A `could_not_check` row is
-- written only when the reference has no earlier result: a service that was off, offline or at its
-- limit never replaces a real result, and is never recorded as "not found".
--
-- `integrity_dismissal` is the one place every integrity check records a flag the person
-- dismissed. A flag stays hidden while its `fingerprint` (a hash of the data it was about) is the
-- same, and comes back on its own when that data changes. Undo soft-deletes the row.
--
-- The way back is in docs/db-schema.md: dropping the two tables loses the check results and the
-- dismissals only. No reference, page or file is touched.

CREATE TABLE IF NOT EXISTS reference_verification (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    reference_id TEXT NOT NULL REFERENCES reference(id) ON DELETE CASCADE,
    status TEXT NOT NULL
        CHECK (status IN ('verified', 'details_differ', 'not_found', 'possibly_hallucinated',
                          'could_not_check')),
    -- Title similarity of the best candidate, 0 to 1. Empty when nothing was compared.
    similarity REAL,
    -- One plain sentence saying why the status is what it is.
    summary_text TEXT NOT NULL,
    -- Per field (yours, theirs, same or different, similarity), the services asked and what each
    -- answered, and the candidate's identifiers. Metadata only: never an abstract or a note.
    details_json TEXT NOT NULL DEFAULT '{}',
    -- A hash of the fields that were compared. A new value means the flag is about new data.
    fingerprint TEXT NOT NULL,
    checked_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);

-- One active result per reference.
CREATE UNIQUE INDEX IF NOT EXISTS idx_reference_verification_reference
    ON reference_verification(reference_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_reference_verification_workspace_status
    ON reference_verification(workspace_id, status) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS integrity_dismissal (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    subject_type TEXT NOT NULL
        CHECK (subject_type IN ('reference', 'citation', 'page', 'review_record')),
    subject_id TEXT NOT NULL,
    -- Which check raised the flag, such as 'verification' or 'retraction'.
    check_kind TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    reason_code TEXT NOT NULL,
    reason_text TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_integrity_dismissal_subject
    ON integrity_dismissal(subject_type, subject_id, check_kind, fingerprint)
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_integrity_dismissal_workspace
    ON integrity_dismissal(workspace_id, check_kind) WHERE deleted_at IS NULL;

-- The Library gets a "Verification" column: a read-only system property of every References
-- database that shows the last check of each reference (see `db/projections/references.rs`).
-- Added to the two default layouts only where the person has not changed them.
INSERT OR IGNORE INTO property
    (id, workspace_id, database_id, name, property_type, config, is_system, position,
     created_at, updated_at, hlc)
SELECT d.id || ':verification', d.workspace_id, d.id, 'Verification', 'select',
       '{"readOnly":true,"options":[{"id":"verified","name":"Verified","color":"green"},{"id":"details_differ","name":"Details differ","color":"yellow"},{"id":"not_found","name":"Not found","color":"orange"},{"id":"possibly_hallucinated","name":"Possibly hallucinated","color":"red"},{"id":"could_not_check","name":"Could not check","color":"gray"}]}',
       1, 15.0, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now'),
       '0000-0000-node0'
FROM database d
WHERE d.is_builtin = 1 AND d.id = 'db-references-builtin-' || d.workspace_id;

-- Views store property ids with the database id (migration 13 replaced the "@field" markers),
-- so the old default layouts are matched, and the new ones written, with the same replacement.
-- A layout the person changed does not equal the old default and is left alone.
UPDATE view SET layout_config = replace('{"hidden":["@date","@doi","@citation_key","@collections","@last_edited"],"order":["@title","@item_type","@creators","@year","@publication_title","@tags","@status","@verification","@date_added","@attachments"],"widths":{"@title":320,"@item_type":110,"@creators":180,"@year":70,"@publication_title":160,"@tags":150,"@status":110,"@verification":140,"@date_added":110,"@attachments":48}}',
    '"@', '"' || database_id || ':')
WHERE database_id LIKE 'db-references-builtin-%'
  AND layout_config = replace('{"hidden":["@date","@doi","@citation_key","@collections","@last_edited"],"order":["@title","@item_type","@creators","@year","@publication_title","@tags","@status","@date_added","@attachments"],"widths":{"@title":320,"@item_type":110,"@creators":180,"@year":70,"@publication_title":160,"@tags":150,"@status":110,"@date_added":110,"@attachments":48}}',
    '"@', '"' || database_id || ':');

UPDATE view SET layout_config = replace('{"hidden":["@date","@doi","@citation_key","@collections","@last_edited","@date_added"],"order":["@title","@item_type","@creators","@year","@publication_title","@tags","@status","@verification","@date_added","@attachments"],"widths":{"@title":320,"@item_type":110,"@creators":180,"@year":70,"@publication_title":160,"@tags":150,"@status":110,"@verification":140,"@date_added":110,"@attachments":48}}',
    '"@', '"' || database_id || ':')
WHERE database_id LIKE 'db-references-builtin-%'
  AND layout_config = replace('{"hidden":["@date","@doi","@citation_key","@collections","@last_edited","@date_added"],"order":["@title","@item_type","@creators","@year","@publication_title","@tags","@status","@date_added","@attachments"],"widths":{"@title":320,"@item_type":110,"@creators":180,"@year":70,"@publication_title":160,"@tags":150,"@status":110,"@date_added":110,"@attachments":48}}',
    '"@', '"' || database_id || ':');
