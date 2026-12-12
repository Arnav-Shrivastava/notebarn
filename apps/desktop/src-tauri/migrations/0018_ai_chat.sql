-- SPDX-FileCopyrightText: 2026 The Notebarn contributors
-- SPDX-License-Identifier: GPL-3.0-or-later

-- Local chat history (Phase 6, prompt 6.4).
--
-- Additive only: three new tables, nothing existing is changed. Conversations with "Ask your
-- sources" live only in this database. They are never sent anywhere by themselves: a follow-up
-- question resends earlier turns only as part of a request the person agreed to in the preview.
--
-- The way back is in docs/db-schema.md: dropping the three tables loses only the conversations.
-- No library content is touched. The runner backs up the database before this runs.

-- One conversation, about one scope (a paper, a collection, a canvas, a page or the library).
CREATE TABLE IF NOT EXISTS ai_thread (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    scope_type TEXT NOT NULL
        CHECK (scope_type IN ('paper', 'collection', 'canvas', 'page', 'library')),
    -- The paper, collection, canvas or page. NULL for the whole library.
    scope_id TEXT,
    title TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_thread_workspace
    ON ai_thread(workspace_id, updated_at DESC) WHERE deleted_at IS NULL;

-- A question (role 'user') or an answer (role 'assistant'). `content_json` holds the question
-- text, or the answer: its claims, how it was declined if it was, and what was dropped.
CREATE TABLE IF NOT EXISTS ai_message (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    thread_id TEXT NOT NULL REFERENCES ai_thread(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content_json TEXT NOT NULL,
    -- For an answer: the model that wrote it and where the request went ('own_key' or 'hosted').
    -- NULL when nothing was sent (a question, or an answer declined on this computer).
    model TEXT,
    mode TEXT CHECK (mode IS NULL OR mode IN ('own_key', 'hosted')),
    input_tokens INTEGER,
    output_tokens INTEGER,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_message_thread
    ON ai_message(thread_id, created_at, id) WHERE deleted_at IS NULL;

-- A passage found for an answer: where it is and the words themselves, so "Show passages" works
-- later and so a source that is marked "No AI" afterwards can be traced to the answers that used
-- it. `source_type` and `source_id` say what holds the passage (a file, a highlight, a note, a
-- page, a card or a paper's abstract); the other columns say where inside it.
CREATE TABLE IF NOT EXISTS ai_message_source (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    message_id TEXT NOT NULL REFERENCES ai_message(id) ON DELETE CASCADE,
    source_type TEXT NOT NULL,
    source_id TEXT NOT NULL,
    reference_id TEXT,
    attachment_id TEXT,
    page_number INTEGER,
    char_start INTEGER,
    char_end INTEGER,
    quote TEXT NOT NULL,
    -- How close in meaning to the question (0 to 1), and whether the passage went in the request.
    score REAL NOT NULL DEFAULT 0,
    sent INTEGER NOT NULL DEFAULT 0 CHECK (sent IN (0, 1)),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_message_source_message
    ON ai_message_source(message_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_ai_message_source_origin
    ON ai_message_source(source_type, source_id) WHERE deleted_at IS NULL;
