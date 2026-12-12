-- SPDX-FileCopyrightText: 2026 The Notebarn contributors
-- SPDX-License-Identifier: GPL-3.0-or-later

-- Find-and-collect runs (Phase 6, prompt 6.8).
--
-- Additive only: one new table, nothing existing is changed. A run is one use of the find-and-
-- collect agent: the person's words, the searches the agent made from them, how far it has got and
-- the database ("Candidates: ...") its proposals were put in. The candidates themselves are ordinary
-- database rows; nothing here is a paper in the library. A run only ever adds rows to its own
-- candidates database, in whole batches, so a restart never leaves a half-written run.
--
-- `state`: 'running' (queued or working), 'done', 'stopped' (a limit of the run was reached; what
-- was found is kept), 'cancelled' (the person stopped it; what was found is kept) or 'failed'.
-- `steps_done` counts searches and AI requests together against the run's step limit.
--
-- The way back is in docs/db-schema.md: dropping the table loses the run history only. The
-- candidates databases and every paper in the library stay as they are. The runner backs up the
-- database before this runs.

CREATE TABLE IF NOT EXISTS collect_run (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    -- What the person asked for, in their own words.
    prompt TEXT NOT NULL,
    -- The candidates database this run fills.
    database_id TEXT NOT NULL REFERENCES database(id) ON DELETE CASCADE,
    state TEXT NOT NULL DEFAULT 'running'
        CHECK (state IN ('running', 'done', 'stopped', 'cancelled', 'failed')),
    steps_done INTEGER NOT NULL DEFAULT 0,
    -- The searches the agent chose, as a JSON array of { tool, argument, done }.
    queries_json TEXT NOT NULL DEFAULT '[]',
    -- Counts for the usage line shown after the run.
    ai_requests INTEGER NOT NULL DEFAULT 0,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    candidates_found INTEGER NOT NULL DEFAULT 0,
    -- Why a run stopped early, in words for the person. Never document text or an answer.
    note TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_collect_run_workspace
    ON collect_run(workspace_id, created_at) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_collect_run_database
    ON collect_run(database_id) WHERE deleted_at IS NULL;
