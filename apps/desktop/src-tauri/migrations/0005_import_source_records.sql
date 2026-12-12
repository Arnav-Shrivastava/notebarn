-- SPDX-FileCopyrightText: 2026 The Notebarn contributors
-- SPDX-License-Identifier: GPL-3.0-or-later

-- Migration 0005: Source records for idempotent imports and re-import deduplication

CREATE TABLE IF NOT EXISTS source_record (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    source_system TEXT NOT NULL, -- 'zotero', 'mendeley', 'bibtex', 'endnote', 'ris'
    source_key TEXT NOT NULL,    -- e.g. Zotero itemKey, collectionKey, or citation key
    entity_type TEXT NOT NULL,   -- 'reference', 'collection', 'attachment', 'page'
    entity_id TEXT NOT NULL,     -- NoteBarn entity UUID
    content_hash TEXT,           -- SHA-256 or hash of imported payload
    imported_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    hlc TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_source_record_unique
    ON source_record(workspace_id, source_system, entity_type, source_key);

CREATE INDEX IF NOT EXISTS idx_source_record_entity
    ON source_record(entity_type, entity_id);
