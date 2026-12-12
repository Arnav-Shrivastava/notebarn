-- SPDX-FileCopyrightText: 2026 The Notebarn contributors
-- SPDX-License-Identifier: GPL-3.0-or-later

-- Migration 0003: Metadata resolvers cache, retry queue, and provider settings

-- 1. Metadata cache with TTL for outbound academic API responses
CREATE TABLE IF NOT EXISTS metadata_cache (
    id TEXT PRIMARY KEY NOT NULL,
    provider TEXT NOT NULL, -- 'crossref', 'openalex', 'semanticscholar', 'arxiv', 'pubmed', 'openlibrary', 'googlebooks', 'unpaywall'
    identifier_type TEXT NOT NULL, -- 'doi', 'arxiv', 'pmid', 'isbn'
    identifier_value TEXT NOT NULL, -- normalized identifier string
    status_code INTEGER NOT NULL,
    response_body TEXT NOT NULL,
    headers_json TEXT,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_meta_cache_lookup ON metadata_cache(provider, identifier_type, identifier_value);
CREATE INDEX IF NOT EXISTS idx_meta_cache_expires ON metadata_cache(expires_at);

-- 2. Retry queue for offline metadata lookups and deferred enrichment
CREATE TABLE IF NOT EXISTS metadata_queue (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    reference_id TEXT REFERENCES reference(id) ON DELETE CASCADE,
    raw_input TEXT NOT NULL,
    identifier_type TEXT NOT NULL,
    identifier_value TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending', -- 'pending', 'processing', 'completed', 'failed'
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 5,
    next_retry_at TEXT NOT NULL,
    last_error TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_meta_queue_status_retry ON metadata_queue(status, next_retry_at);
CREATE INDEX IF NOT EXISTS idx_meta_queue_reference ON metadata_queue(reference_id);
