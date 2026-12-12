-- SPDX-FileCopyrightText: 2026 The Notebarn contributors
-- SPDX-License-Identifier: GPL-3.0-or-later

-- Migration 0004: Reference reading status and fast lookup indexes

-- Add status column to reference table (defaulting to 'to_read')
ALTER TABLE reference ADD COLUMN status TEXT NOT NULL DEFAULT 'to_read';

-- Index status for rapid filtering and grouping
CREATE INDEX IF NOT EXISTS idx_reference_status ON reference(status);
CREATE INDEX IF NOT EXISTS idx_reference_ws_status ON reference(workspace_id, status);
