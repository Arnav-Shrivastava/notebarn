-- SPDX-FileCopyrightText: 2026 The Notebarn contributors
-- SPDX-License-Identifier: GPL-3.0-or-later

-- Migration 0006: PDF pipeline, page text extraction, FTS5 per-page search, background jobs, and unmatched inbox

-- 1. PDF Page Text: stores per-page extracted and OCR text
CREATE TABLE IF NOT EXISTS pdf_page_text (
    id TEXT PRIMARY KEY NOT NULL,
    attachment_id TEXT NOT NULL REFERENCES attachment(id) ON DELETE CASCADE,
    page_number INTEGER NOT NULL,
    text TEXT NOT NULL,
    is_ocr INTEGER NOT NULL DEFAULT 0,
    word_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(attachment_id, page_number)
);

CREATE INDEX IF NOT EXISTS idx_pdf_page_text_attachment ON pdf_page_text(attachment_id, page_number);

-- 2. FTS5 Virtual Table for per-page PDF text search
CREATE VIRTUAL TABLE IF NOT EXISTS pdf_page_fts USING fts5(
    attachment_id UNINDEXED,
    page_number UNINDEXED,
    text
);

-- Triggers for PDF page text synchronization into FTS5
CREATE TRIGGER IF NOT EXISTS trg_pdf_page_text_ai AFTER INSERT ON pdf_page_text BEGIN
    INSERT INTO pdf_page_fts(rowid, attachment_id, page_number, text)
    VALUES (
        new.rowid,
        new.attachment_id,
        new.page_number,
        coalesce(new.text, '')
    );
END;

CREATE TRIGGER IF NOT EXISTS trg_pdf_page_text_ad AFTER DELETE ON pdf_page_text BEGIN
    DELETE FROM pdf_page_fts WHERE rowid = old.rowid;
END;

CREATE TRIGGER IF NOT EXISTS trg_pdf_page_text_au AFTER UPDATE ON pdf_page_text BEGIN
    DELETE FROM pdf_page_fts WHERE rowid = old.rowid;
    INSERT INTO pdf_page_fts(rowid, attachment_id, page_number, text)
    VALUES (
        new.rowid,
        new.attachment_id,
        new.page_number,
        coalesce(new.text, '')
    );
END;

-- 3. Background Job Queue: Tokio priority job queue for text extraction, thumbnails, sniffing, and OCR
CREATE TABLE IF NOT EXISTS background_job (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    job_type TEXT NOT NULL, -- 'extract_text', 'thumbnail', 'sniff_metadata', 'ocr'
    entity_id TEXT NOT NULL, -- attachment_id or unmatched_pdf_id
    priority INTEGER NOT NULL DEFAULT 0, -- higher executes first
    status TEXT NOT NULL DEFAULT 'queued', -- 'queued', 'running', 'completed', 'failed', 'cancelled'
    progress REAL NOT NULL DEFAULT 0.0,
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 3,
    error_message TEXT,
    payload_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    started_at TEXT,
    completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_bg_job_status_priority ON background_job(status, priority DESC, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_bg_job_entity ON background_job(entity_id);

-- 4. Unmatched PDF table: review inbox for PDFs discovered via watched folders
CREATE TABLE IF NOT EXISTS unmatched_pdf (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    filename TEXT NOT NULL,
    original_path TEXT NOT NULL,
    blob_id TEXT REFERENCES blob(id) ON DELETE SET NULL,
    file_size INTEGER NOT NULL,
    content_hash TEXT NOT NULL,
    title_candidate TEXT,
    doi_candidate TEXT,
    status TEXT NOT NULL DEFAULT 'pending', -- 'pending', 'matched', 'dismissed'
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_unmatched_pdf_ws_status ON unmatched_pdf(workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_unmatched_pdf_hash ON unmatched_pdf(content_hash);
