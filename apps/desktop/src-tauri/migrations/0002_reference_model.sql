-- SPDX-FileCopyrightText: 2026 The Notebarn contributors
-- SPDX-License-Identifier: GPL-3.0-or-later

-- Migration 0002: Reference model finalization, canonical identifiers, relations, and expanded FTS5

-- 1. Expand reference table with academic publication attributes
ALTER TABLE reference ADD COLUMN volume TEXT;
ALTER TABLE reference ADD COLUMN issue TEXT;
ALTER TABLE reference ADD COLUMN pages TEXT;
ALTER TABLE reference ADD COLUMN publisher TEXT;
ALTER TABLE reference ADD COLUMN language TEXT;
ALTER TABLE reference ADD COLUMN isbn TEXT;
ALTER TABLE reference ADD COLUMN arxiv_id TEXT;
ALTER TABLE reference ADD COLUMN pmid TEXT;

CREATE INDEX IF NOT EXISTS idx_reference_isbn ON reference(isbn);
CREATE INDEX IF NOT EXISTS idx_reference_arxiv_id ON reference(arxiv_id);
CREATE INDEX IF NOT EXISTS idx_reference_pmid ON reference(pmid);

-- 2. Creator model enhancement (literal names, ORCID, relaxed last_name)
CREATE TABLE IF NOT EXISTS creator_v2 (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    reference_id TEXT NOT NULL REFERENCES reference(id) ON DELETE CASCADE,
    creator_type TEXT NOT NULL,
    first_name TEXT,
    last_name TEXT,
    literal_name TEXT,
    orcid TEXT,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);

INSERT INTO creator_v2 (
    id, workspace_id, reference_id, creator_type, first_name, last_name, literal_name, orcid, position, created_at, updated_at, deleted_at, hlc
)
SELECT
    id, workspace_id, reference_id, creator_type, first_name, last_name, NULL, NULL, position, created_at, updated_at, deleted_at, hlc
FROM creator;

DROP TABLE creator;
ALTER TABLE creator_v2 RENAME TO creator;

CREATE INDEX IF NOT EXISTS idx_creator_reference_id ON creator(reference_id);
CREATE INDEX IF NOT EXISTS idx_creator_orcid ON creator(orcid);

-- 3. Attachment metadata enhancements (type, content hash SHA-256, source, text-extraction status)
ALTER TABLE attachment ADD COLUMN attachment_type TEXT NOT NULL DEFAULT 'other';
ALTER TABLE attachment ADD COLUMN content_hash TEXT;
ALTER TABLE attachment ADD COLUMN source TEXT NOT NULL DEFAULT 'imported';
ALTER TABLE attachment ADD COLUMN text_extraction_status TEXT NOT NULL DEFAULT 'pending';

CREATE INDEX IF NOT EXISTS idx_attachment_content_hash ON attachment(content_hash);

-- 4. Relations between items (related, cites, cited-by)
CREATE TABLE IF NOT EXISTS reference_relation (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    source_reference_id TEXT NOT NULL REFERENCES reference(id) ON DELETE CASCADE,
    target_reference_id TEXT NOT NULL REFERENCES reference(id) ON DELETE CASCADE,
    relation_type TEXT NOT NULL, -- 'related', 'cites', 'cited-by'
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL,
    UNIQUE(source_reference_id, target_reference_id, relation_type)
);
CREATE INDEX IF NOT EXISTS idx_ref_rel_source ON reference_relation(source_reference_id);
CREATE INDEX IF NOT EXISTS idx_ref_rel_target ON reference_relation(target_reference_id);

-- 5. Notes attached to items
CREATE TABLE IF NOT EXISTS reference_note (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    reference_id TEXT NOT NULL REFERENCES reference(id) ON DELETE CASCADE,
    title TEXT,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ref_note_ref ON reference_note(reference_id);

-- 6. Canonical identifiers table (DOI, arXiv, PMID, ISBN) used for duplicate detection
CREATE TABLE IF NOT EXISTS reference_identifier (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    reference_id TEXT NOT NULL REFERENCES reference(id) ON DELETE CASCADE,
    identifier_type TEXT NOT NULL, -- 'doi', 'arxiv', 'pmid', 'isbn'
    value TEXT NOT NULL,
    normalized_value TEXT NOT NULL,
    is_canonical INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ref_ident_lookup ON reference_identifier(workspace_id, identifier_type, normalized_value);
CREATE INDEX IF NOT EXISTS idx_ref_ident_ref ON reference_identifier(reference_id);

-- Populate reference_identifier from existing v1 DOI data
INSERT INTO reference_identifier (
    id, workspace_id, reference_id, identifier_type, value, normalized_value, is_canonical, created_at, updated_at, deleted_at, hlc
)
SELECT
    lower(hex(randomblob(16))),
    workspace_id,
    id,
    'doi',
    doi,
    lower(trim(doi)),
    1,
    created_at,
    updated_at,
    deleted_at,
    hlc
FROM reference
WHERE doi IS NOT NULL AND trim(doi) != '';

-- 7. FTS5 full-text index over title, creators, abstract, tags, notes
DROP TRIGGER IF EXISTS trg_reference_ai;
DROP TRIGGER IF EXISTS trg_reference_ad;
DROP TRIGGER IF EXISTS trg_reference_au;
DROP TABLE IF EXISTS reference_fts;

CREATE VIRTUAL TABLE IF NOT EXISTS reference_fts USING fts5(
    reference_id UNINDEXED,
    title,
    creators,
    abstract,
    tags,
    notes
);

-- Backfill FTS5 index for existing items
INSERT INTO reference_fts(reference_id, title, creators, abstract, tags, notes)
SELECT
    r.id,
    coalesce(r.title, ''),
    coalesce((SELECT group_concat(coalesce(c.literal_name, trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))), ' ') FROM creator c WHERE c.reference_id = r.id AND c.deleted_at IS NULL), ''),
    coalesce(r.abstract, ''),
    coalesce((SELECT group_concat(t.name, ' ') FROM reference_tag rt JOIN tag t ON rt.tag_id = t.id WHERE rt.reference_id = r.id AND rt.deleted_at IS NULL), ''),
    coalesce((SELECT group_concat(coalesce(rn.title, '') || ' ' || rn.content, ' ') FROM reference_note rn WHERE rn.reference_id = r.id AND rn.deleted_at IS NULL), '')
FROM reference r
WHERE r.deleted_at IS NULL;

-- Trigger: reference insert
CREATE TRIGGER IF NOT EXISTS trg_reference_ai AFTER INSERT ON reference BEGIN
    INSERT INTO reference_fts(reference_id, title, creators, abstract, tags, notes)
    VALUES (
        new.id,
        coalesce(new.title, ''),
        coalesce((SELECT group_concat(coalesce(c.literal_name, trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))), ' ') FROM creator c WHERE c.reference_id = new.id AND c.deleted_at IS NULL), ''),
        coalesce(new.abstract, ''),
        coalesce((SELECT group_concat(t.name, ' ') FROM reference_tag rt JOIN tag t ON rt.tag_id = t.id WHERE rt.reference_id = new.id AND rt.deleted_at IS NULL), ''),
        coalesce((SELECT group_concat(coalesce(rn.title, '') || ' ' || rn.content, ' ') FROM reference_note rn WHERE rn.reference_id = new.id AND rn.deleted_at IS NULL), '')
    );
END;

-- Trigger: reference delete
CREATE TRIGGER IF NOT EXISTS trg_reference_ad AFTER DELETE ON reference BEGIN
    DELETE FROM reference_fts WHERE reference_id = old.id;
END;

-- Trigger: reference update
CREATE TRIGGER IF NOT EXISTS trg_reference_au AFTER UPDATE ON reference BEGIN
    DELETE FROM reference_fts WHERE reference_id = old.id;
    INSERT INTO reference_fts(reference_id, title, creators, abstract, tags, notes)
    VALUES (
        new.id,
        coalesce(new.title, ''),
        coalesce((SELECT group_concat(coalesce(c.literal_name, trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))), ' ') FROM creator c WHERE c.reference_id = new.id AND c.deleted_at IS NULL), ''),
        coalesce(new.abstract, ''),
        coalesce((SELECT group_concat(t.name, ' ') FROM reference_tag rt JOIN tag t ON rt.tag_id = t.id WHERE rt.reference_id = new.id AND rt.deleted_at IS NULL), ''),
        coalesce((SELECT group_concat(coalesce(rn.title, '') || ' ' || rn.content, ' ') FROM reference_note rn WHERE rn.reference_id = new.id AND rn.deleted_at IS NULL), '')
    );
END;

-- Trigger: creator insert / update / delete updates FTS5
CREATE TRIGGER IF NOT EXISTS trg_creator_ai AFTER INSERT ON creator BEGIN
    DELETE FROM reference_fts WHERE reference_id = new.reference_id;
    INSERT INTO reference_fts(reference_id, title, creators, abstract, tags, notes)
    SELECT
        r.id,
        coalesce(r.title, ''),
        coalesce((SELECT group_concat(coalesce(c.literal_name, trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))), ' ') FROM creator c WHERE c.reference_id = r.id AND c.deleted_at IS NULL), ''),
        coalesce(r.abstract, ''),
        coalesce((SELECT group_concat(t.name, ' ') FROM reference_tag rt JOIN tag t ON rt.tag_id = t.id WHERE rt.reference_id = r.id AND rt.deleted_at IS NULL), ''),
        coalesce((SELECT group_concat(coalesce(rn.title, '') || ' ' || rn.content, ' ') FROM reference_note rn WHERE rn.reference_id = r.id AND rn.deleted_at IS NULL), '')
    FROM reference r WHERE r.id = new.reference_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_creator_ad AFTER DELETE ON creator BEGIN
    DELETE FROM reference_fts WHERE reference_id = old.reference_id;
    INSERT INTO reference_fts(reference_id, title, creators, abstract, tags, notes)
    SELECT
        r.id,
        coalesce(r.title, ''),
        coalesce((SELECT group_concat(coalesce(c.literal_name, trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))), ' ') FROM creator c WHERE c.reference_id = r.id AND c.deleted_at IS NULL), ''),
        coalesce(r.abstract, ''),
        coalesce((SELECT group_concat(t.name, ' ') FROM reference_tag rt JOIN tag t ON rt.tag_id = t.id WHERE rt.reference_id = r.id AND rt.deleted_at IS NULL), ''),
        coalesce((SELECT group_concat(coalesce(rn.title, '') || ' ' || rn.content, ' ') FROM reference_note rn WHERE rn.reference_id = r.id AND rn.deleted_at IS NULL), '')
    FROM reference r WHERE r.id = old.reference_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_creator_au AFTER UPDATE ON creator BEGIN
    DELETE FROM reference_fts WHERE reference_id = new.reference_id;
    INSERT INTO reference_fts(reference_id, title, creators, abstract, tags, notes)
    SELECT
        r.id,
        coalesce(r.title, ''),
        coalesce((SELECT group_concat(coalesce(c.literal_name, trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))), ' ') FROM creator c WHERE c.reference_id = r.id AND c.deleted_at IS NULL), ''),
        coalesce(r.abstract, ''),
        coalesce((SELECT group_concat(t.name, ' ') FROM reference_tag rt JOIN tag t ON rt.tag_id = t.id WHERE rt.reference_id = r.id AND rt.deleted_at IS NULL), ''),
        coalesce((SELECT group_concat(coalesce(rn.title, '') || ' ' || rn.content, ' ') FROM reference_note rn WHERE rn.reference_id = r.id AND rn.deleted_at IS NULL), '')
    FROM reference r WHERE r.id = new.reference_id;
END;

-- Trigger: reference_tag insert / delete updates FTS5
CREATE TRIGGER IF NOT EXISTS trg_reference_tag_ai AFTER INSERT ON reference_tag BEGIN
    DELETE FROM reference_fts WHERE reference_id = new.reference_id;
    INSERT INTO reference_fts(reference_id, title, creators, abstract, tags, notes)
    SELECT
        r.id,
        coalesce(r.title, ''),
        coalesce((SELECT group_concat(coalesce(c.literal_name, trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))), ' ') FROM creator c WHERE c.reference_id = r.id AND c.deleted_at IS NULL), ''),
        coalesce(r.abstract, ''),
        coalesce((SELECT group_concat(t.name, ' ') FROM reference_tag rt JOIN tag t ON rt.tag_id = t.id WHERE rt.reference_id = r.id AND rt.deleted_at IS NULL), ''),
        coalesce((SELECT group_concat(coalesce(rn.title, '') || ' ' || rn.content, ' ') FROM reference_note rn WHERE rn.reference_id = r.id AND rn.deleted_at IS NULL), '')
    FROM reference r WHERE r.id = new.reference_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_reference_tag_ad AFTER DELETE ON reference_tag BEGIN
    DELETE FROM reference_fts WHERE reference_id = old.reference_id;
    INSERT INTO reference_fts(reference_id, title, creators, abstract, tags, notes)
    SELECT
        r.id,
        coalesce(r.title, ''),
        coalesce((SELECT group_concat(coalesce(c.literal_name, trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))), ' ') FROM creator c WHERE c.reference_id = r.id AND c.deleted_at IS NULL), ''),
        coalesce(r.abstract, ''),
        coalesce((SELECT group_concat(t.name, ' ') FROM reference_tag rt JOIN tag t ON rt.tag_id = t.id WHERE rt.reference_id = r.id AND rt.deleted_at IS NULL), ''),
        coalesce((SELECT group_concat(coalesce(rn.title, '') || ' ' || rn.content, ' ') FROM reference_note rn WHERE rn.reference_id = r.id AND rn.deleted_at IS NULL), '')
    FROM reference r WHERE r.id = old.reference_id;
END;

-- Trigger: reference_note insert / update / delete updates FTS5
CREATE TRIGGER IF NOT EXISTS trg_reference_note_ai AFTER INSERT ON reference_note BEGIN
    DELETE FROM reference_fts WHERE reference_id = new.reference_id;
    INSERT INTO reference_fts(reference_id, title, creators, abstract, tags, notes)
    SELECT
        r.id,
        coalesce(r.title, ''),
        coalesce((SELECT group_concat(coalesce(c.literal_name, trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))), ' ') FROM creator c WHERE c.reference_id = r.id AND c.deleted_at IS NULL), ''),
        coalesce(r.abstract, ''),
        coalesce((SELECT group_concat(t.name, ' ') FROM reference_tag rt JOIN tag t ON rt.tag_id = t.id WHERE rt.reference_id = r.id AND rt.deleted_at IS NULL), ''),
        coalesce((SELECT group_concat(coalesce(rn.title, '') || ' ' || rn.content, ' ') FROM reference_note rn WHERE rn.reference_id = r.id AND rn.deleted_at IS NULL), '')
    FROM reference r WHERE r.id = new.reference_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_reference_note_ad AFTER DELETE ON reference_note BEGIN
    DELETE FROM reference_fts WHERE reference_id = old.reference_id;
    INSERT INTO reference_fts(reference_id, title, creators, abstract, tags, notes)
    SELECT
        r.id,
        coalesce(r.title, ''),
        coalesce((SELECT group_concat(coalesce(c.literal_name, trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))), ' ') FROM creator c WHERE c.reference_id = r.id AND c.deleted_at IS NULL), ''),
        coalesce(r.abstract, ''),
        coalesce((SELECT group_concat(t.name, ' ') FROM reference_tag rt JOIN tag t ON rt.tag_id = t.id WHERE rt.reference_id = r.id AND rt.deleted_at IS NULL), ''),
        coalesce((SELECT group_concat(coalesce(rn.title, '') || ' ' || rn.content, ' ') FROM reference_note rn WHERE rn.reference_id = r.id AND rn.deleted_at IS NULL), '')
    FROM reference r WHERE r.id = old.reference_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_reference_note_au AFTER UPDATE ON reference_note BEGIN
    DELETE FROM reference_fts WHERE reference_id = new.reference_id;
    INSERT INTO reference_fts(reference_id, title, creators, abstract, tags, notes)
    SELECT
        r.id,
        coalesce(r.title, ''),
        coalesce((SELECT group_concat(coalesce(c.literal_name, trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))), ' ') FROM creator c WHERE c.reference_id = r.id AND c.deleted_at IS NULL), ''),
        coalesce(r.abstract, ''),
        coalesce((SELECT group_concat(t.name, ' ') FROM reference_tag rt JOIN tag t ON rt.tag_id = t.id WHERE rt.reference_id = r.id AND rt.deleted_at IS NULL), ''),
        coalesce((SELECT group_concat(coalesce(rn.title, '') || ' ' || rn.content, ' ') FROM reference_note rn WHERE rn.reference_id = r.id AND rn.deleted_at IS NULL), '')
    FROM reference r WHERE r.id = new.reference_id;
END;
