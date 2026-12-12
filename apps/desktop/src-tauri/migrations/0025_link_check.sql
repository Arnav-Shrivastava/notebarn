-- SPDX-FileCopyrightText: 2026 The Notebarn contributors
-- SPDX-License-Identifier: GPL-3.0-or-later

-- Migration 0025: Link check results (Prompt 7.4)
--
-- Adds one table and changes no existing column.
--
-- `link_check` remembers, per workspace, what the last check of a DOI or a web address said, so the
-- pre-submission checklist does not ask again for seven days and can still show the result offline.
-- It holds only the address, the outcome and when it was checked: no page, sentence or title.
--
-- The way back is in docs/db-schema.md: dropping the table loses the remembered results only. The
-- next check asks again.

CREATE TABLE IF NOT EXISTS link_check (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    -- For a DOI, https://doi.org/<doi> in lower case; otherwise the address that was asked.
    url TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('doi', 'web')),
    status TEXT NOT NULL CHECK (status IN ('ok', 'redirect', 'not_found', 'blocked', 'error')),
    http_status INTEGER,
    -- Where a redirect led, for "Leads to a different address".
    final_url TEXT,
    checked_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_link_check_url
    ON link_check(workspace_id, kind, url) WHERE deleted_at IS NULL;
