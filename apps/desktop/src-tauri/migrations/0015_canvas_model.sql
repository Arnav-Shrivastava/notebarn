-- SPDX-FileCopyrightText: 2026 The Notebarn contributors
-- SPDX-License-Identifier: GPL-3.0-or-later

-- Migration 0015: Canvas model.
--
-- Migration 1 created `canvas` and `canvas_item`. They are altered here, not re-created, so any
-- rows written by an earlier build keep every value. New: connectors, card text (Yjs), z-order,
-- groups, section membership, locks, typed source links that survive their source, and a
-- plain-text preview the webview keeps so Rust can show a card without reading Yjs.

-- 1. Canvas: icon, sidebar order and per-canvas settings. `viewport` (JSON {x, y, zoom}) stays.
ALTER TABLE canvas ADD COLUMN icon TEXT;
ALTER TABLE canvas ADD COLUMN order_key TEXT NOT NULL DEFAULT 'a0';
ALTER TABLE canvas ADD COLUMN settings TEXT NOT NULL DEFAULT '{}';
CREATE INDEX IF NOT EXISTS idx_canvas_order ON canvas(workspace_id, deleted_at, order_key, id);

-- 2. Canvas item. The source link is typed and has no foreign key: deleting, trashing or
-- purging a source must never change or remove a card.
ALTER TABLE canvas_item RENAME COLUMN reference_target_id TO source_id;
ALTER TABLE canvas_item ADD COLUMN source_type TEXT;
ALTER TABLE canvas_item ADD COLUMN source_snapshot TEXT;
ALTER TABLE canvas_item ADD COLUMN order_key TEXT NOT NULL DEFAULT 'a0';
ALTER TABLE canvas_item ADD COLUMN parent_item_id TEXT;
ALTER TABLE canvas_item ADD COLUMN group_id TEXT;
ALTER TABLE canvas_item ADD COLUMN is_locked INTEGER NOT NULL DEFAULT 0;
ALTER TABLE canvas_item ADD COLUMN text_preview TEXT;

CREATE INDEX IF NOT EXISTS idx_canvas_item_canvas_deleted ON canvas_item(canvas_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_canvas_item_parent ON canvas_item(parent_item_id);
CREATE INDEX IF NOT EXISTS idx_canvas_item_group ON canvas_item(group_id);
CREATE INDEX IF NOT EXISTS idx_canvas_item_source ON canvas_item(source_type, source_id);

-- Legacy reference cards become `reference` items pointing at the same reference.
UPDATE canvas_item
SET item_type = 'reference', source_type = 'reference'
WHERE item_type = 'reference_card';

-- 3. Connectors. Both ends are required. The endpoint columns are not cascading foreign keys: a
-- connector whose item is in the Trash is hidden, and comes back when the item is restored.
CREATE TABLE IF NOT EXISTS canvas_connector (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    canvas_id TEXT NOT NULL REFERENCES canvas(id) ON DELETE CASCADE,
    from_item_id TEXT NOT NULL,
    to_item_id TEXT NOT NULL,
    from_side TEXT NOT NULL DEFAULT 'auto',
    to_side TEXT NOT NULL DEFAULT 'auto',
    route TEXT NOT NULL DEFAULT 'curve',
    label TEXT,
    arrow_start TEXT NOT NULL DEFAULT 'none',
    arrow_end TEXT NOT NULL DEFAULT 'arrow',
    line_style TEXT NOT NULL DEFAULT 'solid',
    color TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_canvas_connector_canvas ON canvas_connector(canvas_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_canvas_connector_from ON canvas_connector(from_item_id);
CREATE INDEX IF NOT EXISTS idx_canvas_connector_to ON canvas_connector(to_item_id);

-- 4. Card text: one Yjs document per text card, loaded on demand (same shape as page_yjs_*).
-- The cascade only fires when a purge from the Trash hard-deletes the item.
CREATE TABLE IF NOT EXISTS canvas_item_yjs_snapshot (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL REFERENCES canvas_item(id) ON DELETE CASCADE,
    doc_binary BLOB NOT NULL,
    state_vector BLOB,
    created_at TEXT NOT NULL,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_canvas_item_yjs_snapshot_item ON canvas_item_yjs_snapshot(item_id, created_at DESC);

CREATE TABLE IF NOT EXISTS canvas_item_yjs_update (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL REFERENCES canvas_item(id) ON DELETE CASCADE,
    update_binary BLOB NOT NULL,
    created_at TEXT NOT NULL,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_canvas_item_yjs_update_item ON canvas_item_yjs_update(item_id, created_at ASC);
