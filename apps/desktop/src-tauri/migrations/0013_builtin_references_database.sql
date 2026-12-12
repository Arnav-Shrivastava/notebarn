-- SPDX-FileCopyrightText: 2026 The Notebarn contributors
-- SPDX-License-Identifier: GPL-3.0-or-later

-- Migration 0013: built-in References database
--
-- The Library is rebuilt on the database engine. Bibliographic data stays where it is: the
-- `reference`, `creator`, `collection`, `tag`, `attachment` and related tables remain the single
-- source of truth and nothing in them is read-modify-written here. The References database is a
-- window onto those tables (answered by the ReferenceProjection provider), so no reference is
-- copied into `row`.
--
-- This migration is additive only:
--   * `reference_custom_property` stores the values of properties a user adds to references.
--   * One References database per workspace, with its system properties and the four default
--     library views. Its id is derived from the workspace id because workspace ids are generated
--     at run time and databases are workspace scoped. New workspaces get theirs when they are
--     created (see `projections::references::ensure_references_database`).

CREATE TABLE IF NOT EXISTS reference_custom_property (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    reference_id TEXT NOT NULL REFERENCES reference(id) ON DELETE CASCADE,
    property_id TEXT NOT NULL REFERENCES property(id) ON DELETE CASCADE,
    value_json TEXT NOT NULL DEFAULT 'null',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    hlc TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ref_custom_prop
    ON reference_custom_property(reference_id, property_id);
CREATE INDEX IF NOT EXISTS idx_ref_custom_prop_property
    ON reference_custom_property(property_id);

INSERT OR IGNORE INTO database
    (id, workspace_id, name, description, is_builtin, icon, created_at, updated_at, hlc)
SELECT 'db-references-builtin-' || w.id, w.id, 'References', 'Your reference library',
       1, 'book-open', strftime('%Y-%m-%dT%H:%M:%SZ', 'now'),
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), '0000-0000-node0'
FROM workspace w
WHERE w.deleted_at IS NULL;

-- System properties. A property's id is the database id, a colon and the field it shows.
INSERT OR IGNORE INTO property
    (id, workspace_id, database_id, name, property_type, config, is_system, position,
     created_at, updated_at, hlc)
SELECT d.id || ':' || f.field, d.workspace_id, d.id, f.name, f.kind, f.config, 1, f.position,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now'),
       '0000-0000-node0'
FROM database d
JOIN (
    SELECT 'title' AS field, 'Title' AS name, 'title' AS kind, NULL AS config, 1.0 AS position
    UNION ALL SELECT 'item_type', 'Item type', 'select',
        '{"options":[{"id":"journalArticle","name":"Journal article","color":"default"},{"id":"preprint","name":"Preprint","color":"default"},{"id":"conferencePaper","name":"Conference paper","color":"default"},{"id":"book","name":"Book","color":"default"},{"id":"bookChapter","name":"Book chapter","color":"default"},{"id":"thesis","name":"Thesis","color":"default"},{"id":"report","name":"Report","color":"default"},{"id":"dataset","name":"Dataset","color":"default"},{"id":"patent","name":"Patent","color":"default"},{"id":"webpage","name":"Web page","color":"default"},{"id":"video","name":"Video","color":"default"},{"id":"podcast","name":"Podcast","color":"default"},{"id":"software","name":"Software","color":"default"},{"id":"standard","name":"Standard","color":"default"},{"id":"other","name":"Other","color":"default"}]}',
        2.0
    UNION ALL SELECT 'creators', 'Authors', 'text', '{"readOnly":true}', 3.0
    UNION ALL SELECT 'year', 'Year', 'number', '{"readOnly":true}', 4.0
    UNION ALL SELECT 'date', 'Publication date', 'text', NULL, 5.0
    UNION ALL SELECT 'publication_title', 'Publication', 'text', NULL, 6.0
    UNION ALL SELECT 'status', 'Reading status', 'status',
        '{"options":[{"id":"to_read","name":"To read","color":"gray","group":"todo"},{"id":"reading","name":"Reading","color":"blue","group":"in_progress"},{"id":"done","name":"Done","color":"green","group":"done"}]}',
        7.0
    UNION ALL SELECT 'doi', 'DOI', 'doi', NULL, 8.0
    UNION ALL SELECT 'citation_key', 'Citation key', 'text', NULL, 9.0
    UNION ALL SELECT 'tags', 'Tags', 'multi_select', '{"readOnly":true,"options":[]}', 10.0
    UNION ALL SELECT 'collections', 'Collections', 'multi_select', '{"readOnly":true,"options":[]}', 11.0
    UNION ALL SELECT 'attachments', 'Attachments', 'number', '{"readOnly":true}', 12.0
    UNION ALL SELECT 'date_added', 'Date added', 'created_time', NULL, 13.0
    UNION ALL SELECT 'last_edited', 'Last edited', 'last_edited_time', NULL, 14.0
) f
WHERE d.is_builtin = 1 AND d.id LIKE 'db-references-builtin-%';

-- The four library views Phase 2 started with. Views a user saved in the browser are copied over
-- by the app on first start (see `savedViews.ts`).
INSERT OR IGNORE INTO view
    (id, workspace_id, database_id, name, view_type, filter_query, sort_query, group_by,
     layout_config, position, created_at, updated_at, hlc)
SELECT d.id || ':' || v.slug, d.workspace_id, d.id, v.name, 'table', v.filter_query,
       v.sort_query, v.group_by, v.layout_config, v.position,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now'),
       '0000-0000-node0'
FROM database d
JOIN (
    SELECT 'view-all' AS slug, 'All items' AS name, NULL AS filter_query,
           '[{"propertyId":"@date_added","direction":"desc"}]' AS sort_query,
           NULL AS group_by, '{"hidden":["@date","@doi","@citation_key","@collections","@last_edited"],"order":["@title","@item_type","@creators","@year","@publication_title","@tags","@status","@date_added","@attachments"],"widths":{"@title":320,"@item_type":110,"@creators":180,"@year":70,"@publication_title":160,"@tags":150,"@status":110,"@date_added":110,"@attachments":48}}' AS layout_config, 1.0 AS position
    UNION ALL SELECT 'view-to-read', 'To read',
           '{"kind":"group","logic":"and","filters":[{"kind":"condition","propertyId":"@status","operator":"equals","value":"to_read"}]}',
           '[{"propertyId":"@date_added","direction":"desc"}]', NULL, '{"hidden":["@date","@doi","@citation_key","@collections","@last_edited"],"order":["@title","@item_type","@creators","@year","@publication_title","@tags","@status","@date_added","@attachments"],"widths":{"@title":320,"@item_type":110,"@creators":180,"@year":70,"@publication_title":160,"@tags":150,"@status":110,"@date_added":110,"@attachments":48}}', 2.0
    UNION ALL SELECT 'view-reading', 'Reading',
           '{"kind":"group","logic":"and","filters":[{"kind":"condition","propertyId":"@status","operator":"equals","value":"reading"}]}',
           '[{"propertyId":"@date_added","direction":"desc"}]', NULL, '{"hidden":["@date","@doi","@citation_key","@collections","@last_edited"],"order":["@title","@item_type","@creators","@year","@publication_title","@tags","@status","@date_added","@attachments"],"widths":{"@title":320,"@item_type":110,"@creators":180,"@year":70,"@publication_title":160,"@tags":150,"@status":110,"@date_added":110,"@attachments":48}}', 3.0
    UNION ALL SELECT 'view-by-status', 'By status', NULL,
           '[{"propertyId":"@title","direction":"asc"}]',
           '{"propertyId":"@status","direction":"asc"}', '{"hidden":["@date","@doi","@citation_key","@collections","@last_edited","@date_added"],"order":["@title","@item_type","@creators","@year","@publication_title","@tags","@status","@date_added","@attachments"],"widths":{"@title":320,"@item_type":110,"@creators":180,"@year":70,"@publication_title":160,"@tags":150,"@status":110,"@date_added":110,"@attachments":48}}', 4.0
) v
WHERE d.is_builtin = 1 AND d.id LIKE 'db-references-builtin-%';

-- Views refer to properties by id, which includes the database id. Replace the "@field" markers.
UPDATE view
SET filter_query = replace(filter_query, '"@', '"' || database_id || ':'),
    sort_query = replace(sort_query, '"@', '"' || database_id || ':'),
    group_by = replace(group_by, '"@', '"' || database_id || ':'),
    layout_config = replace(layout_config, '"@', '"' || database_id || ':')
WHERE database_id LIKE 'db-references-builtin-%'
  AND (filter_query LIKE '%"@%' OR sort_query LIKE '%"@%' OR group_by LIKE '%"@%'
       OR layout_config LIKE '%"@%');
