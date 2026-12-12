-- SPDX-FileCopyrightText: 2026 The Notebarn contributors
-- SPDX-License-Identifier: GPL-3.0-or-later

-- Retraction notices and the notification centre (Phase 7, prompt 7.2).
--
-- Additive only: two new tables and one new Library column. Nothing existing is changed except the
-- two default Library layouts, and only where the person has not edited them. The runner backs up
-- the database before this runs.
--
-- `app_notification` is the notification centre: things the app wants a person to see later.
-- `source_key` is unique among rows not deleted, so a repeated check never creates a second row for
-- the same thing. A notification links to references and pages with typed links in `links_json`.
--
-- `retraction_alert` says that a notice (retraction, correction, expression of concern) exists for a
-- reference. It records what a list or a service said, not whether the paper is wrong. It is created
-- by matching the downloaded list on this computer, or by the person's own "Check this paper now".
-- A reinstatement turns an earlier alert for the same paper into `resolved`.
--
-- The retraction list itself is NOT in this database. It is a derived file,
-- `<library>/index/retractions.sqlite`, rebuilt from the downloaded CSV (docs/db-schema.md).
--
-- The way back: dropping the two tables loses the alerts and the notifications only. No reference,
-- page or file is touched.

CREATE TABLE IF NOT EXISTS app_notification (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('retraction', 'follow_feed', 'integrity', 'system')),
    severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning')),
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    -- A JSON array of {"type": "reference" | "page", "id": ..., "label": ..., "referenceId": ...}.
    links_json TEXT NOT NULL DEFAULT '[]',
    source_key TEXT NOT NULL,
    created_at TEXT NOT NULL,
    read_at TEXT,
    dismissed_at TEXT,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_app_notification_source_key
    ON app_notification(workspace_id, source_key) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_app_notification_inbox
    ON app_notification(workspace_id, created_at) WHERE deleted_at IS NULL AND dismissed_at IS NULL;

CREATE TABLE IF NOT EXISTS retraction_alert (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    reference_id TEXT NOT NULL REFERENCES reference(id) ON DELETE CASCADE,
    nature TEXT NOT NULL
        CHECK (nature IN ('retraction', 'correction', 'expression_of_concern', 'reinstatement')),
    -- The DOI of the notice, or an empty string when the list gives none (so the unique index holds).
    notice_doi TEXT NOT NULL DEFAULT '',
    notice_date TEXT,
    original_doi TEXT,
    reasons_text TEXT,
    source TEXT NOT NULL CHECK (source IN ('retraction_watch', 'crossref', 'openalex')),
    -- The date the list was made, or the day of the live check.
    dataset_date TEXT,
    state TEXT NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'seen', 'dismissed', 'resolved')),
    first_seen_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_retraction_alert_notice
    ON retraction_alert(reference_id, nature, notice_doi) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_retraction_alert_workspace
    ON retraction_alert(workspace_id, state) WHERE deleted_at IS NULL;

-- The Library gets a "Retraction notice" column, next to Verification: a read-only system property
-- that shows the most serious notice that is still open for each reference.
INSERT OR IGNORE INTO property
    (id, workspace_id, database_id, name, property_type, config, is_system, position,
     created_at, updated_at, hlc)
SELECT d.id || ':retraction', d.workspace_id, d.id, 'Retraction notice', 'select',
       '{"readOnly":true,"options":[{"id":"retraction","name":"Retraction notice","color":"red"},{"id":"expression_of_concern","name":"Expression of concern","color":"orange"},{"id":"correction","name":"Correction notice","color":"yellow"}]}',
       1, 16.0, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now'),
       '0000-0000-node0'
FROM database d
WHERE d.is_builtin = 1 AND d.id = 'db-references-builtin-' || d.workspace_id;

-- As in migration 22: the old default layouts are matched, and the new ones written, with the
-- "@field" markers replaced by the database id. A layout the person changed is left alone.
UPDATE view SET layout_config = replace('{"hidden":["@date","@doi","@citation_key","@collections","@last_edited"],"order":["@title","@item_type","@creators","@year","@publication_title","@tags","@status","@verification","@retraction","@date_added","@attachments"],"widths":{"@title":320,"@item_type":110,"@creators":180,"@year":70,"@publication_title":160,"@tags":150,"@status":110,"@verification":140,"@retraction":150,"@date_added":110,"@attachments":48}}',
    '"@', '"' || database_id || ':')
WHERE database_id LIKE 'db-references-builtin-%'
  AND layout_config = replace('{"hidden":["@date","@doi","@citation_key","@collections","@last_edited"],"order":["@title","@item_type","@creators","@year","@publication_title","@tags","@status","@verification","@date_added","@attachments"],"widths":{"@title":320,"@item_type":110,"@creators":180,"@year":70,"@publication_title":160,"@tags":150,"@status":110,"@verification":140,"@date_added":110,"@attachments":48}}',
    '"@', '"' || database_id || ':');

UPDATE view SET layout_config = replace('{"hidden":["@date","@doi","@citation_key","@collections","@last_edited","@date_added"],"order":["@title","@item_type","@creators","@year","@publication_title","@tags","@status","@verification","@retraction","@date_added","@attachments"],"widths":{"@title":320,"@item_type":110,"@creators":180,"@year":70,"@publication_title":160,"@tags":150,"@status":110,"@verification":140,"@retraction":150,"@date_added":110,"@attachments":48}}',
    '"@', '"' || database_id || ':')
WHERE database_id LIKE 'db-references-builtin-%'
  AND layout_config = replace('{"hidden":["@date","@doi","@citation_key","@collections","@last_edited","@date_added"],"order":["@title","@item_type","@creators","@year","@publication_title","@tags","@status","@verification","@date_added","@attachments"],"widths":{"@title":320,"@item_type":110,"@creators":180,"@year":70,"@publication_title":160,"@tags":150,"@status":110,"@verification":140,"@date_added":110,"@attachments":48}}',
    '"@', '"' || database_id || ':');
