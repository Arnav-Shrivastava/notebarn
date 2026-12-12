-- SPDX-FileCopyrightText: 2026 The Notebarn contributors
-- SPDX-License-Identifier: GPL-3.0-or-later

-- AI settings and the "No AI" flag (Phase 6, prompt 6.1).
--
-- Additive only: two new tables, nothing existing is changed. The app-wide AI switch is not a
-- table of its own: it is a `settings` row with a NULL workspace and the key `ai_app_enabled`.
--
-- The way back is in docs/db-schema.md: dropping both tables loses only the AI choices (every
-- workspace goes back to AI off and no item is marked No AI). No library content is touched.

-- One row per workspace: whether AI may be used there, and the person's choices for it.
CREATE TABLE IF NOT EXISTS ai_workspace_setting (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    ai_enabled INTEGER NOT NULL DEFAULT 0 CHECK (ai_enabled IN (0, 1)),
    mode TEXT CHECK (mode IS NULL OR mode IN ('own_key', 'hosted')),
    model TEXT,
    -- "Don't ask again": the destination this workspace stopped asking about. One destination at
    -- a time, so switching between own key and hosted asks again.
    skip_preview_destination TEXT
        CHECK (skip_preview_destination IS NULL OR skip_preview_destination IN ('own_key', 'hosted')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_workspace_setting_workspace
    ON ai_workspace_setting(workspace_id) WHERE deleted_at IS NULL;

-- The "No AI" flag: an item whose content is never sent to an AI provider.
CREATE TABLE IF NOT EXISTS ai_exclusion (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    entity_type TEXT NOT NULL
        CHECK (entity_type IN ('reference', 'attachment', 'page', 'database', 'canvas', 'collection')),
    entity_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_exclusion_entity
    ON ai_exclusion(entity_type, entity_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_ai_exclusion_workspace
    ON ai_exclusion(workspace_id) WHERE deleted_at IS NULL;
