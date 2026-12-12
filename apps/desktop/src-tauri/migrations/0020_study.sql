-- SPDX-FileCopyrightText: 2026 The Notebarn contributors
-- SPDX-License-Identifier: GPL-3.0-or-later

-- Study decks, cards and reviews (Phase 6, prompt 6.7).
--
-- Additive only: three new tables, nothing existing is changed. Study works on every plan, offline
-- and with no account: a card the person makes from a highlight, and the scheduler that decides
-- when to show it again, live on this computer. Only generating cards with AI needs a plan, and
-- those cards start as drafts the person has to accept before they are ever scheduled.
--
-- A card keeps its own copy of the highlight text as its answer (`back`), so it still reads right
-- if the highlight is later changed or deleted; `annotation_id` only lets the person open the
-- source. A review is one answer to one card; the schedule is read from the latest one.
--
-- The way back is in docs/db-schema.md: dropping the three tables loses the decks, the cards and
-- the review history, and nothing else. The runner backs up the database before this runs.

CREATE TABLE IF NOT EXISTS study_deck (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    -- What the deck was made from: nothing in particular, one paper, or a collection.
    source_type TEXT NOT NULL DEFAULT 'manual' CHECK (source_type IN ('manual', 'reference', 'collection')),
    source_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_study_deck_workspace
    ON study_deck(workspace_id) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS study_card (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    deck_id TEXT NOT NULL REFERENCES study_deck(id) ON DELETE CASCADE,
    -- The question, written by the person or (for an AI card) by the model.
    front TEXT NOT NULL,
    -- The answer: for a card made from a highlight, the highlight's own words.
    back TEXT NOT NULL,
    -- Where the card came from. The highlight can be gone later; the card stays.
    annotation_id TEXT REFERENCES annotation(id) ON DELETE SET NULL,
    reference_id TEXT REFERENCES reference(id) ON DELETE SET NULL,
    page_number INTEGER,
    ai_generated INTEGER NOT NULL DEFAULT 0 CHECK (ai_generated IN (0, 1)),
    -- A draft is not scheduled until the person accepts it. A suspended card is kept, not shown.
    state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('draft', 'active', 'suspended')),
    -- 'flashcard' is front and back; 'choice' is multiple choice and 'short' is a short answer.
    kind TEXT NOT NULL DEFAULT 'flashcard' CHECK (kind IN ('flashcard', 'choice', 'short')),
    -- For 'choice': the options as a JSON array of strings, one of them equal to `back`.
    choices_json TEXT,
    -- The model that wrote an AI card.
    model TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_study_card_deck
    ON study_card(deck_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_study_card_workspace_state
    ON study_card(workspace_id, state) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_study_card_annotation
    ON study_card(annotation_id) WHERE annotation_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS study_review (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    card_id TEXT NOT NULL REFERENCES study_card(id) ON DELETE CASCADE,
    -- 1 again, 2 hard, 3 good, 4 easy.
    grade INTEGER NOT NULL CHECK (grade BETWEEN 1 AND 4),
    reviewed_at TEXT NOT NULL,
    -- The schedule after this answer (SM-2): days until the card is due, the card's ease, and when.
    interval_days INTEGER NOT NULL,
    ease REAL NOT NULL,
    due_at TEXT NOT NULL,
    -- What the person answered on a quiz card (a choice or a short answer), kept on this computer.
    answer_given TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_study_review_card
    ON study_review(card_id, reviewed_at) WHERE deleted_at IS NULL;
