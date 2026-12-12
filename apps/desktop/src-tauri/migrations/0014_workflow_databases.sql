-- SPDX-FileCopyrightText: 2026 The Notebarn contributors
-- SPDX-License-Identifier: GPL-3.0-or-later

-- Migration 0014: workflow scaffolding (Projects, Tasks, Inbox, daily notes, sample data)
--
-- Additive only: no existing table is altered and no existing row is touched.
--
-- The built-in Projects and Tasks databases are seeded by `db::workflow::ensure_workflow_databases`
-- (for every workspace when the app starts, and for a new workspace when it is created) rather
-- than by SQL here. Their two-way relation needs the same helpers the engine uses for any
-- relation, and one seeding path cannot drift from itself (see Stage D, migration 13).

-- Things captured quickly (the Quick Capture window, or the Inbox screen) and not yet filed.
CREATE TABLE IF NOT EXISTS inbox_item (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('note', 'task', 'link', 'doi')),
    body TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'filed', 'dismissed')),
    filed_type TEXT,
    filed_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_inbox_status
    ON inbox_item(workspace_id, status, created_at);

-- One page per workspace and calendar day. `note_date` is `YYYY-MM-DD` in the user's local time.
CREATE TABLE IF NOT EXISTS daily_note (
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    note_date TEXT NOT NULL,
    page_id TEXT NOT NULL REFERENCES page(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (workspace_id, note_date)
);
CREATE INDEX IF NOT EXISTS idx_daily_note_page ON daily_note(page_id);

-- Records created by the first-run sample workspace, so "Clear sample data" removes exactly
-- those and nothing the user made.
CREATE TABLE IF NOT EXISTS sample_record (
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    entity_type TEXT NOT NULL CHECK (entity_type IN ('page', 'reference', 'collection', 'row')),
    entity_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (entity_type, entity_id)
);
CREATE INDEX IF NOT EXISTS idx_sample_record_workspace ON sample_record(workspace_id);

-- A reminder is sent once per task and reminder time. Changing the due date or the reminder
-- gives a new time, so the new reminder fires again.
CREATE TABLE IF NOT EXISTS task_reminder_fired (
    row_id TEXT NOT NULL,
    fire_at TEXT NOT NULL,
    fired_at TEXT NOT NULL,
    PRIMARY KEY (row_id, fire_at)
);
