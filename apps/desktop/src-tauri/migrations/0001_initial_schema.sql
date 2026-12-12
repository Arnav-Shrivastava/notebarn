-- SPDX-FileCopyrightText: 2026 The Notebarn contributors
-- SPDX-License-Identifier: GPL-3.0-or-later

-- Migration 0001: Initial schema v1 with core entities and FTS5 search tables

-- 1. Workspace
CREATE TABLE IF NOT EXISTS workspace (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    icon TEXT,
    description TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_workspace_slug ON workspace(slug);
CREATE INDEX IF NOT EXISTS idx_workspace_deleted_at ON workspace(deleted_at);

-- 2. Page
CREATE TABLE IF NOT EXISTS page (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    parent_page_id TEXT REFERENCES page(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    icon TEXT,
    cover_url TEXT,
    is_favorite INTEGER NOT NULL DEFAULT 0,
    position REAL NOT NULL DEFAULT 0.0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_page_workspace_id ON page(workspace_id);
CREATE INDEX IF NOT EXISTS idx_page_parent_page_id ON page(parent_page_id);
CREATE INDEX IF NOT EXISTS idx_page_deleted_at ON page(deleted_at);

-- 3. Database (collections of structured rows)
CREATE TABLE IF NOT EXISTS database (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    page_id TEXT REFERENCES page(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    description TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_database_workspace_id ON database(workspace_id);
CREATE INDEX IF NOT EXISTS idx_database_page_id ON database(page_id);

-- 4. Property
CREATE TABLE IF NOT EXISTS property (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    database_id TEXT NOT NULL REFERENCES database(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    property_type TEXT NOT NULL,
    config TEXT,
    position REAL NOT NULL DEFAULT 0.0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_property_database_id ON property(database_id);

-- 5. Row
CREATE TABLE IF NOT EXISTS row (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    database_id TEXT NOT NULL REFERENCES database(id) ON DELETE CASCADE,
    page_id TEXT REFERENCES page(id) ON DELETE SET NULL,
    values_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_row_database_id ON row(database_id);
CREATE INDEX IF NOT EXISTS idx_row_page_id ON row(page_id);

-- 6. View
CREATE TABLE IF NOT EXISTS view (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    database_id TEXT NOT NULL REFERENCES database(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    view_type TEXT NOT NULL,
    filter_query TEXT,
    sort_query TEXT,
    group_by TEXT,
    layout_config TEXT,
    position REAL NOT NULL DEFAULT 0.0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_view_database_id ON view(database_id);

-- 7. Reference (Zotero-style items)
CREATE TABLE IF NOT EXISTS reference (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    item_type TEXT NOT NULL,
    title TEXT NOT NULL,
    abstract TEXT,
    publication_title TEXT,
    date TEXT,
    doi TEXT,
    url TEXT,
    citation_key TEXT,
    extra_fields TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_reference_workspace_id ON reference(workspace_id);
CREATE INDEX IF NOT EXISTS idx_reference_citation_key ON reference(citation_key);
CREATE INDEX IF NOT EXISTS idx_reference_doi ON reference(doi);

-- 8. Creator
CREATE TABLE IF NOT EXISTS creator (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    reference_id TEXT NOT NULL REFERENCES reference(id) ON DELETE CASCADE,
    creator_type TEXT NOT NULL,
    first_name TEXT,
    last_name TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_creator_reference_id ON creator(reference_id);

-- 9. Collection (folders for references)
CREATE TABLE IF NOT EXISTS collection (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    parent_id TEXT REFERENCES collection(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    description TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_collection_workspace_id ON collection(workspace_id);
CREATE INDEX IF NOT EXISTS idx_collection_parent_id ON collection(parent_id);

-- 10. Collection Item (join table)
CREATE TABLE IF NOT EXISTS collection_item (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    collection_id TEXT NOT NULL REFERENCES collection(id) ON DELETE CASCADE,
    reference_id TEXT NOT NULL REFERENCES reference(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL,
    UNIQUE(collection_id, reference_id)
);
CREATE INDEX IF NOT EXISTS idx_collection_item_ref ON collection_item(reference_id);

-- 11. Tag
CREATE TABLE IF NOT EXISTS tag (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    color TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL,
    UNIQUE(workspace_id, name)
);
CREATE INDEX IF NOT EXISTS idx_tag_workspace_id ON tag(workspace_id);

-- 12. Reference Tag (join table)
CREATE TABLE IF NOT EXISTS reference_tag (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    reference_id TEXT NOT NULL REFERENCES reference(id) ON DELETE CASCADE,
    tag_id TEXT NOT NULL REFERENCES tag(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL,
    UNIQUE(reference_id, tag_id)
);
CREATE INDEX IF NOT EXISTS idx_ref_tag_tag_id ON reference_tag(tag_id);

-- 13. Blob (content-addressed store)
CREATE TABLE IF NOT EXISTS blob (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT REFERENCES workspace(id) ON DELETE CASCADE,
    sha256 TEXT NOT NULL UNIQUE,
    byte_size INTEGER NOT NULL,
    mime_type TEXT NOT NULL,
    storage_path TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_blob_sha256 ON blob(sha256);

-- 14. Attachment
CREATE TABLE IF NOT EXISTS attachment (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    reference_id TEXT REFERENCES reference(id) ON DELETE SET NULL,
    page_id TEXT REFERENCES page(id) ON DELETE SET NULL,
    blob_id TEXT REFERENCES blob(id) ON DELETE SET NULL,
    filename TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    file_size INTEGER NOT NULL,
    path TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attachment_ref ON attachment(reference_id);
CREATE INDEX IF NOT EXISTS idx_attachment_page ON attachment(page_id);
CREATE INDEX IF NOT EXISTS idx_attachment_blob ON attachment(blob_id);

-- 15. Annotation (PDF highlights, notes)
CREATE TABLE IF NOT EXISTS annotation (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    attachment_id TEXT NOT NULL REFERENCES attachment(id) ON DELETE CASCADE,
    page_number INTEGER NOT NULL,
    annotation_type TEXT NOT NULL,
    text TEXT,
    comment TEXT,
    color TEXT,
    position_data TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_annotation_attachment_id ON annotation(attachment_id);

-- 16. Link (backlinks and entity relations)
CREATE TABLE IF NOT EXISTS link (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    source_id TEXT NOT NULL,
    source_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    target_type TEXT NOT NULL,
    link_type TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_link_source ON link(source_id, source_type);
CREATE INDEX IF NOT EXISTS idx_link_target ON link(target_id, target_type);

-- 17. Canvas
CREATE TABLE IF NOT EXISTS canvas (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT,
    viewport TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_canvas_workspace_id ON canvas(workspace_id);

-- 18. Canvas Item
CREATE TABLE IF NOT EXISTS canvas_item (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    canvas_id TEXT NOT NULL REFERENCES canvas(id) ON DELETE CASCADE,
    item_type TEXT NOT NULL,
    reference_target_id TEXT,
    x REAL NOT NULL,
    y REAL NOT NULL,
    width REAL NOT NULL,
    height REAL NOT NULL,
    content TEXT,
    style TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_canvas_item_canvas_id ON canvas_item(canvas_id);

-- 19. Sync Op (row-level sync operations)
CREATE TABLE IF NOT EXISTS sync_op (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    op_type TEXT NOT NULL,
    payload TEXT NOT NULL,
    applied_locally INTEGER NOT NULL DEFAULT 1,
    synced_to_cloud INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sync_op_pending ON sync_op(synced_to_cloud, created_at);

-- 20. Settings (application and workspace level settings)
CREATE TABLE IF NOT EXISTS settings (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT REFERENCES workspace(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    value_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_settings_workspace_key ON settings(coalesce(workspace_id, '__GLOBAL__'), key);

-- FTS5: Reference metadata full-text search
CREATE VIRTUAL TABLE IF NOT EXISTS reference_fts USING fts5(
    reference_id UNINDEXED,
    title,
    abstract,
    publication_title,
    citation_key
);

-- Triggers for Reference FTS synchronization
CREATE TRIGGER IF NOT EXISTS trg_reference_ai AFTER INSERT ON reference BEGIN
    INSERT INTO reference_fts(rowid, reference_id, title, abstract, publication_title, citation_key)
    VALUES (
        new.rowid,
        new.id,
        coalesce(new.title, ''),
        coalesce(new.abstract, ''),
        coalesce(new.publication_title, ''),
        coalesce(new.citation_key, '')
    );
END;

CREATE TRIGGER IF NOT EXISTS trg_reference_ad AFTER DELETE ON reference BEGIN
    DELETE FROM reference_fts WHERE rowid = old.rowid;
END;

CREATE TRIGGER IF NOT EXISTS trg_reference_au AFTER UPDATE ON reference BEGIN
    DELETE FROM reference_fts WHERE rowid = old.rowid;
    INSERT INTO reference_fts(rowid, reference_id, title, abstract, publication_title, citation_key)
    VALUES (
        new.rowid,
        new.id,
        coalesce(new.title, ''),
        coalesce(new.abstract, ''),
        coalesce(new.publication_title, ''),
        coalesce(new.citation_key, '')
    );
END;

-- FTS5: Annotation text and comment full-text search
CREATE VIRTUAL TABLE IF NOT EXISTS annotation_fts USING fts5(
    annotation_id UNINDEXED,
    text,
    comment
);

-- Triggers for Annotation FTS synchronization
CREATE TRIGGER IF NOT EXISTS trg_annotation_ai AFTER INSERT ON annotation BEGIN
    INSERT INTO annotation_fts(rowid, annotation_id, text, comment)
    VALUES (
        new.rowid,
        new.id,
        coalesce(new.text, ''),
        coalesce(new.comment, '')
    );
END;

CREATE TRIGGER IF NOT EXISTS trg_annotation_ad AFTER DELETE ON annotation BEGIN
    DELETE FROM annotation_fts WHERE rowid = old.rowid;
END;

CREATE TRIGGER IF NOT EXISTS trg_annotation_au AFTER UPDATE ON annotation BEGIN
    DELETE FROM annotation_fts WHERE rowid = old.rowid;
    INSERT INTO annotation_fts(rowid, annotation_id, text, comment)
    VALUES (
        new.rowid,
        new.id,
        coalesce(new.text, ''),
        coalesce(new.comment, '')
    );
END;
