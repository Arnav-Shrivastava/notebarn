-- SPDX-FileCopyrightText: 2026 The Notebarn contributors
-- SPDX-License-Identifier: GPL-3.0-or-later

-- Migration 0010: Page Persistence, Yjs CRDT Snapshots, and Version History

-- 1. Alter page table with fractional order_key, page_font, width, is_locked
ALTER TABLE page ADD COLUMN order_key TEXT NOT NULL DEFAULT 'a0';
ALTER TABLE page ADD COLUMN page_font TEXT NOT NULL DEFAULT 'sans';
ALTER TABLE page ADD COLUMN width TEXT NOT NULL DEFAULT 'default';
ALTER TABLE page ADD COLUMN is_locked INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_page_order ON page(workspace_id, parent_page_id, order_key, id);

-- 2. Yjs CRDT document binary persistence: snapshot table
CREATE TABLE IF NOT EXISTS page_yjs_snapshot (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    page_id TEXT NOT NULL REFERENCES page(id) ON DELETE CASCADE,
    doc_binary BLOB NOT NULL,
    state_vector BLOB,
    created_at TEXT NOT NULL,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_page_yjs_snapshot_page ON page_yjs_snapshot(page_id, created_at DESC);

-- 3. Yjs CRDT document binary persistence: incremental update table
CREATE TABLE IF NOT EXISTS page_yjs_update (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    page_id TEXT NOT NULL REFERENCES page(id) ON DELETE CASCADE,
    update_binary BLOB NOT NULL,
    created_at TEXT NOT NULL,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_page_yjs_update_page ON page_yjs_update(page_id, created_at ASC);

-- 4. Local version history table
CREATE TABLE IF NOT EXISTS page_version (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    page_id TEXT NOT NULL REFERENCES page(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    doc_binary BLOB NOT NULL,
    word_count INTEGER NOT NULL DEFAULT 0,
    snapshot_reason TEXT NOT NULL DEFAULT 'auto',
    created_at TEXT NOT NULL,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_page_version_page ON page_version(page_id, created_at DESC);

-- 5. Extend page_fts for full text search over title AND extracted plain text body
DROP TRIGGER IF EXISTS trg_page_fts_ai;
DROP TRIGGER IF EXISTS trg_page_fts_ad;
DROP TRIGGER IF EXISTS trg_page_fts_au;
DROP TABLE IF EXISTS page_fts;

CREATE VIRTUAL TABLE IF NOT EXISTS page_fts USING fts5(
    page_id UNINDEXED,
    title,
    body
);

CREATE TRIGGER trg_page_fts_ai AFTER INSERT ON page BEGIN
    INSERT INTO page_fts(rowid, page_id, title, body)
    VALUES (new.rowid, new.id, coalesce(new.title, ''), '');
END;

CREATE TRIGGER trg_page_fts_ad AFTER DELETE ON page BEGIN
    DELETE FROM page_fts WHERE rowid = old.rowid;
END;

CREATE TRIGGER trg_page_fts_au AFTER UPDATE OF title ON page BEGIN
    UPDATE page_fts SET title = coalesce(new.title, '') WHERE rowid = old.rowid;
END;

-- Backfill page_fts from page
INSERT INTO page_fts(rowid, page_id, title, body)
SELECT rowid, id, coalesce(title, ''), ''
FROM page
WHERE deleted_at IS NULL;
