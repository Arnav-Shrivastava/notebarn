-- SPDX-FileCopyrightText: 2026 The Notebarn contributors
-- SPDX-License-Identifier: GPL-3.0-or-later

-- Migration 0008: Unified Search, Page FTS, Note FTS, and Saved Searches

-- 1. Page FTS: Full-text search over page titles
CREATE VIRTUAL TABLE IF NOT EXISTS page_fts USING fts5(
    page_id UNINDEXED,
    title
);

-- Triggers for page_fts
CREATE TRIGGER IF NOT EXISTS trg_page_fts_ai AFTER INSERT ON page BEGIN
    INSERT INTO page_fts(rowid, page_id, title)
    VALUES (new.rowid, new.id, coalesce(new.title, ''));
END;

CREATE TRIGGER IF NOT EXISTS trg_page_fts_ad AFTER DELETE ON page BEGIN
    DELETE FROM page_fts WHERE rowid = old.rowid;
END;

CREATE TRIGGER IF NOT EXISTS trg_page_fts_au AFTER UPDATE ON page BEGIN
    DELETE FROM page_fts WHERE rowid = old.rowid;
    INSERT INTO page_fts(rowid, page_id, title)
    VALUES (new.rowid, new.id, coalesce(new.title, ''));
END;

-- Backfill page_fts
INSERT INTO page_fts(rowid, page_id, title)
SELECT rowid, id, coalesce(title, '')
FROM page
WHERE deleted_at IS NULL;

-- 2. Note FTS: Full-text search over reference notes
CREATE VIRTUAL TABLE IF NOT EXISTS note_fts USING fts5(
    note_id UNINDEXED,
    reference_id UNINDEXED,
    title,
    content
);

-- Triggers for note_fts
CREATE TRIGGER IF NOT EXISTS trg_note_fts_ai AFTER INSERT ON reference_note BEGIN
    INSERT INTO note_fts(rowid, note_id, reference_id, title, content)
    VALUES (new.rowid, new.id, new.reference_id, coalesce(new.title, ''), coalesce(new.content, ''));
END;

CREATE TRIGGER IF NOT EXISTS trg_note_fts_ad AFTER DELETE ON reference_note BEGIN
    DELETE FROM note_fts WHERE rowid = old.rowid;
END;

CREATE TRIGGER IF NOT EXISTS trg_note_fts_au AFTER UPDATE ON reference_note BEGIN
    DELETE FROM note_fts WHERE rowid = old.rowid;
    INSERT INTO note_fts(rowid, note_id, reference_id, title, content)
    VALUES (new.rowid, new.id, new.reference_id, coalesce(new.title, ''), coalesce(new.content, ''));
END;

-- Backfill note_fts
INSERT INTO note_fts(rowid, note_id, reference_id, title, content)
SELECT rowid, id, reference_id, coalesce(title, ''), coalesce(content, '')
FROM reference_note
WHERE deleted_at IS NULL;

-- 3. Saved Search: User-saved search queries functioning as smart collections
CREATE TABLE IF NOT EXISTS saved_search (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    query TEXT NOT NULL,
    scopes TEXT NOT NULL DEFAULT '["library","pdf_text","highlight","note","page"]',
    filters TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_saved_search_ws ON saved_search(workspace_id);

-- 4. Recent Search: Recent search history
CREATE TABLE IF NOT EXISTS recent_search (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    query TEXT NOT NULL,
    scopes TEXT NOT NULL DEFAULT '["library","pdf_text","highlight","note","page"]',
    filters TEXT NOT NULL DEFAULT '{}',
    used_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_recent_search_ws ON recent_search(workspace_id, used_at DESC);
