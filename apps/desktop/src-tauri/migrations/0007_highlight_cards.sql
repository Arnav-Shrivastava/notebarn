-- SPDX-FileCopyrightText: 2026 The Notebarn contributors
-- SPDX-License-Identifier: GPL-3.0-or-later

-- 0007_highlight_cards.sql: Highlight cards and quote cards linked to annotations, items, and pages

CREATE TABLE IF NOT EXISTS highlight_card (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    reference_id TEXT REFERENCES reference(id) ON DELETE SET NULL,
    attachment_id TEXT REFERENCES attachment(id) ON DELETE SET NULL,
    page_id TEXT REFERENCES page(id) ON DELETE SET NULL,
    annotation_id TEXT, -- Intentionally NOT an ON DELETE CASCADE FK so deleting the annotation leaves the card intact
    page_number INTEGER NOT NULL DEFAULT 1,
    quote TEXT NOT NULL,
    comment TEXT,
    color TEXT,
    citation_chip TEXT,
    tags TEXT, -- JSON array of tags
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_hl_card_ref ON highlight_card(reference_id);
CREATE INDEX IF NOT EXISTS idx_hl_card_page ON highlight_card(page_id);
CREATE INDEX IF NOT EXISTS idx_hl_card_ann ON highlight_card(annotation_id);
CREATE INDEX IF NOT EXISTS idx_hl_card_workspace ON highlight_card(workspace_id);
CREATE INDEX IF NOT EXISTS idx_hl_card_deleted_at ON highlight_card(deleted_at);
