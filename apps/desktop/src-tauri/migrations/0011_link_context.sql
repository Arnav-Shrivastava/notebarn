-- SPDX-FileCopyrightText: 2026 The Notebarn contributors
-- SPDX-License-Identifier: GPL-3.0-or-later

-- Migration 0011: Link index context
--
-- The link table (0001) records which entity links to which. Backlinks and tombstones also need
-- the visible text of the link and the surrounding sentence, so both are stored with the row.
-- The table was unused before Phase 3, so these additive columns cannot affect existing data.

ALTER TABLE link ADD COLUMN label TEXT;
ALTER TABLE link ADD COLUMN context TEXT;

-- One active row per distinct link; soft-deleted rows are revived instead of duplicated.
CREATE UNIQUE INDEX IF NOT EXISTS idx_link_unique_active
    ON link(source_id, source_type, target_id, target_type, link_type)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_link_workspace ON link(workspace_id, deleted_at);
