-- SPDX-FileCopyrightText: 2026 The Notebarn contributors
-- SPDX-License-Identifier: GPL-3.0-or-later

-- Canvas items and connectors in the Trash (Phase 4, prompt 4.3).
--
-- A delete from the canvas is a soft delete (`deleted_at`). `delete_kind` says why a row is
-- hidden: NULL means the person deleted it (it is listed in the Trash and can be restored from
-- there); 'undo' means they undid its creation (the row is hidden but not listed, so Undo does
-- not fill the Trash). A restore clears it. The partial indexes keep the Trash query cheap on a
-- canvas with thousands of rows.
ALTER TABLE canvas_item ADD COLUMN delete_kind TEXT;
ALTER TABLE canvas_connector ADD COLUMN delete_kind TEXT;

CREATE INDEX IF NOT EXISTS idx_canvas_item_trash
    ON canvas_item(canvas_id, deleted_at) WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_canvas_connector_trash
    ON canvas_connector(canvas_id, deleted_at) WHERE deleted_at IS NOT NULL;
