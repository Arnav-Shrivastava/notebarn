// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * SQLite Schema Initialization for Local Client and Server Replicas
 */

export const INITIAL_SCHEMA_SQL = `
-- Reference Table (Metadata items)
CREATE TABLE IF NOT EXISTS reference (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL,
    item_type TEXT NOT NULL,
    title TEXT NOT NULL,
    abstract TEXT,
    publication_title TEXT,
    date TEXT,
    doi TEXT,
    url TEXT,
    citation_key TEXT,
    extra_fields TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ref_workspace ON reference(workspace_id);
CREATE INDEX IF NOT EXISTS idx_ref_doi ON reference(doi);

-- Page Table (Hierarchical notes & documents)
CREATE TABLE IF NOT EXISTS page (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL,
    parent_page_id TEXT,
    title TEXT NOT NULL,
    icon TEXT,
    position TEXT NOT NULL DEFAULT 'a0',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_page_parent ON page(parent_page_id);
CREATE INDEX IF NOT EXISTS idx_page_position ON page(position);

-- Tag Table (Natural key: workspace_id + name)
CREATE TABLE IF NOT EXISTS tag (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL,
    name TEXT NOT NULL,
    color TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL,
    UNIQUE(workspace_id, name)
);

-- Collection Item Table (Join table with unique constraint)
CREATE TABLE IF NOT EXISTS collection_item (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL,
    collection_id TEXT NOT NULL,
    reference_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL,
    UNIQUE(collection_id, reference_id)
);

-- Field-level HLC registry for Last-Writer-Wins (LWW) conflict resolution
CREATE TABLE IF NOT EXISTS field_hlc (
    entity_id TEXT NOT NULL,
    field_name TEXT NOT NULL,
    hlc TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (entity_id, field_name)
);

-- Append-only Sync Operations Log
CREATE TABLE IF NOT EXISTS sync_op_log (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    op_type TEXT NOT NULL,
    field TEXT,
    value TEXT,
    hlc TEXT NOT NULL,
    client_origin TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    is_synced INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_sync_op_hlc ON sync_op_log(hlc);
CREATE INDEX IF NOT EXISTS idx_sync_op_is_synced ON sync_op_log(is_synced);

-- Idempotency Registry (Tracks processed ops to prevent duplicate execution)
CREATE TABLE IF NOT EXISTS applied_ops (
    op_id TEXT PRIMARY KEY NOT NULL,
    applied_at INTEGER NOT NULL
);
`;

