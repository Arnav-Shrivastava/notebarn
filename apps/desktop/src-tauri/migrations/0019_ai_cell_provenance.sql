-- SPDX-FileCopyrightText: 2026 The Notebarn contributors
-- SPDX-License-Identifier: GPL-3.0-or-later

-- Where an AI-filled database cell came from (Phase 6, prompt 6.6).
--
-- Additive only: one new table, nothing existing is changed. A matrix cell holds its value in the
-- row as always (`row.values_json`); this table holds what the row cannot: the passage the value
-- was read from, the model that read it, and whether the person has checked it yet.
--
-- A cell shows the "AI-generated, check source" marker only while its current value is still the
-- value written here and the state is 'unconfirmed'. Typing a different value makes the cell the
-- person's own, so a hand edit needs no change to this table, and undoing the edit brings the
-- marker back by itself.
--
-- The way back is in docs/db-schema.md: dropping the table loses only the source links and the
-- markers. Every cell keeps its value. The runner backs up the database before this runs.

CREATE TABLE IF NOT EXISTS ai_cell_provenance (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    row_id TEXT NOT NULL REFERENCES row(id) ON DELETE CASCADE,
    property_id TEXT NOT NULL REFERENCES property(id) ON DELETE CASCADE,
    -- The value the AI wrote, as the cell stores it (JSON). 'null' when the paper does not say.
    value_json TEXT NOT NULL,
    -- Where it was read: [{ attachmentId, referenceId, page, charStart, charEnd, anchor }], where
    -- anchor is a W3C TextQuote ({ exact, prefix, suffix }) or null when the quoted words were
    -- not found on the page. Empty when the paper does not say.
    passages_json TEXT NOT NULL DEFAULT '[]',
    model TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'unconfirmed' CHECK (state IN ('unconfirmed', 'confirmed')),
    -- "Not reported in the paper" when the cell was left empty because the paper does not say.
    note TEXT,
    -- What the cell held before a fill the person chose to replace (JSON), so the replace can be
    -- undone. NULL when the cell was empty or held an earlier AI value.
    previous_value_json TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);

-- One live record per cell: a new fill takes over from the earlier one.
CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_cell_provenance_cell
    ON ai_cell_provenance(row_id, property_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_ai_cell_provenance_workspace
    ON ai_cell_provenance(workspace_id) WHERE deleted_at IS NULL;
