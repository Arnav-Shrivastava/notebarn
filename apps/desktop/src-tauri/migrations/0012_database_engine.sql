-- SPDX-FileCopyrightText: 2026 The Notebarn contributors
-- SPDX-License-Identifier: GPL-3.0-or-later

-- Migration 0012: Database engine
--
-- The database, property, row and view tables exist since 0001 but were never used. This migration
-- adds the columns and tables the Phase 3 database engine needs. All changes are additive, so no
-- existing data is touched.

ALTER TABLE database ADD COLUMN is_builtin INTEGER NOT NULL DEFAULT 0;
ALTER TABLE database ADD COLUMN icon TEXT;
ALTER TABLE database ADD COLUMN cover_url TEXT;

ALTER TABLE property ADD COLUMN is_system INTEGER NOT NULL DEFAULT 0;
ALTER TABLE property ADD COLUMN description TEXT;

-- A relation property links rows of this database to rows of a target database. A two-way relation
-- also owns a mirror property on the target database (two_way_property_id).
CREATE TABLE IF NOT EXISTS property_relation_config (
    id TEXT PRIMARY KEY NOT NULL,
    property_id TEXT NOT NULL UNIQUE REFERENCES property(id) ON DELETE CASCADE,
    target_database_id TEXT NOT NULL REFERENCES database(id) ON DELETE CASCADE,
    is_two_way INTEGER NOT NULL DEFAULT 0,
    two_way_property_id TEXT REFERENCES property(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_relation_config_target ON property_relation_config(target_database_id);

-- A rollup property aggregates one property of the rows reached through a relation property.
CREATE TABLE IF NOT EXISTS property_rollup_config (
    id TEXT PRIMARY KEY NOT NULL,
    property_id TEXT NOT NULL UNIQUE REFERENCES property(id) ON DELETE CASCADE,
    relation_property_id TEXT NOT NULL REFERENCES property(id) ON DELETE CASCADE,
    target_property_id TEXT NOT NULL REFERENCES property(id) ON DELETE CASCADE,
    calculation TEXT NOT NULL,
    created_at TEXT NOT NULL,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rollup_config_relation ON property_rollup_config(relation_property_id);
CREATE INDEX IF NOT EXISTS idx_rollup_config_target ON property_rollup_config(target_property_id);

-- Relation values live here, not in row.values_json, so both directions are indexed and a
-- removed link keeps a soft-delete marker for sync. One active row per distinct link.
CREATE TABLE IF NOT EXISTS row_relation (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    property_id TEXT NOT NULL REFERENCES property(id) ON DELETE CASCADE,
    source_row_id TEXT NOT NULL REFERENCES row(id) ON DELETE CASCADE,
    target_row_id TEXT NOT NULL REFERENCES row(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_row_relation_unique_active
    ON row_relation(property_id, source_row_id, target_row_id)
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_row_relation_source ON row_relation(source_row_id, property_id)
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_row_relation_target ON row_relation(target_row_id, property_id)
    WHERE deleted_at IS NULL;

-- Derived rollup results. A row is dropped from the cache whenever something it depends on
-- changes and is recomputed on next read. Not synced: it can always be rebuilt.
CREATE TABLE IF NOT EXISTS rollup_cache (
    property_id TEXT NOT NULL REFERENCES property(id) ON DELETE CASCADE,
    row_id TEXT NOT NULL REFERENCES row(id) ON DELETE CASCADE,
    value_json TEXT NOT NULL,
    computed_at TEXT NOT NULL,
    PRIMARY KEY (property_id, row_id)
) WITHOUT ROWID;

-- Typical query: live rows of one database.
CREATE INDEX IF NOT EXISTS idx_row_database_live ON row(database_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_property_database_live ON property(database_id, deleted_at, position);
