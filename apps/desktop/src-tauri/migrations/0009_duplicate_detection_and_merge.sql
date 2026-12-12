-- SPDX-FileCopyrightText: 2026 The Notebarn contributors
-- SPDX-License-Identifier: GPL-3.0-or-later

-- Migration 0009: Duplicate detection dismissals and merge log audit trail

-- 1. Table for persistent "Not a duplicate" dismissals
CREATE TABLE IF NOT EXISTS duplicate_dismissal (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    reference_a_id TEXT NOT NULL REFERENCES reference(id) ON DELETE CASCADE,
    reference_b_id TEXT NOT NULL REFERENCES reference(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    hlc TEXT NOT NULL,
    CHECK (reference_a_id < reference_b_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_dup_dismissal_pair 
    ON duplicate_dismissal(workspace_id, reference_a_id, reference_b_id);

CREATE INDEX IF NOT EXISTS idx_dup_dismissal_lookup_a 
    ON duplicate_dismissal(workspace_id, reference_a_id);

CREATE INDEX IF NOT EXISTS idx_dup_dismissal_lookup_b 
    ON duplicate_dismissal(workspace_id, reference_b_id);

-- 2. Table for merge audit logs and undo snapshots
CREATE TABLE IF NOT EXISTS merge_log (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    primary_reference_id TEXT NOT NULL REFERENCES reference(id) ON DELETE CASCADE,
    merged_reference_id TEXT NOT NULL REFERENCES reference(id) ON DELETE CASCADE,
    merged_snapshot_json TEXT NOT NULL,
    field_choices_json TEXT NOT NULL,
    merged_at TEXT NOT NULL,
    hlc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_merge_log_primary 
    ON merge_log(workspace_id, primary_reference_id);

CREATE INDEX IF NOT EXISTS idx_merge_log_merged 
    ON merge_log(workspace_id, merged_reference_id);
