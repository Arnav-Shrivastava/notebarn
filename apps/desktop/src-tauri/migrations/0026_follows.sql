-- SPDX-FileCopyrightText: 2026 The Notebarn contributors
-- SPDX-License-Identifier: GPL-3.0-or-later

-- Migration 0026: Follows and the feed (Prompt 7.6)
--
-- Adds two tables and changes no existing column.
--
-- `follow` is something the person chose to keep an eye on: an author, a topic, a paper whose new
-- citations they want, or an online search. `feed_item` is a paper a follow found. Both live in the
-- library database, so they are in backups and export. Nothing here is sent anywhere: a check asks
-- OpenAlex only while the app is open and only if the person turned the check on in Settings.
--
-- `last_attempt_at` is not in the prompt's column list. It is the time of the last try, so a
-- failed check is not tried again for six hours, which `last_checked_at` (the last success) cannot
-- say.
--
-- The way back is in docs/db-schema.md: dropping both tables loses the follows and the feed only.

CREATE TABLE IF NOT EXISTS follow (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('author', 'topic', 'seed', 'search')),
    label TEXT NOT NULL,
    -- The OpenAlex id of the author (A...), topic (T...) or seed work (W...).
    openalex_id TEXT,
    -- The words of a followed search.
    query_text TEXT,
    -- Years and type for a followed search, as JSON.
    filters_json TEXT NOT NULL DEFAULT '{}',
    enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
    interval_hours INTEGER NOT NULL DEFAULT 24 CHECK (interval_hours >= 24),
    last_checked_at TEXT,
    last_attempt_at TEXT,
    last_result_count INTEGER,
    -- A short code for why the last check failed (offline, limit, unreadable), or empty.
    last_error_kind TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_follow_workspace
    ON follow(workspace_id) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS feed_item (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    follow_id TEXT NOT NULL REFERENCES follow(id) ON DELETE CASCADE,
    openalex_id TEXT NOT NULL,
    doi TEXT,
    title TEXT NOT NULL,
    authors_json TEXT NOT NULL DEFAULT '[]',
    year INTEGER,
    venue TEXT,
    -- Plain text, cut at 500 characters.
    abstract_snippet TEXT,
    first_seen_at TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'seen', 'saved', 'dismissed')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_feed_item_follow_work
    ON feed_item(follow_id, openalex_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_feed_item_workspace_state
    ON feed_item(workspace_id, state) WHERE deleted_at IS NULL;
