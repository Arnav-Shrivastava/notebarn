// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::db::Db;
use crate::error::AppError;
use crate::models::{
    generate_hlc, generate_uuidv7, normalize_identifier, now_rfc3339, AddAttachmentInput,
    AddCreatorInput, AddNoteInput, Attachment, Collection, CollectionWithCount, CreateItemInput,
    Creator, ItemDetail, ItemSummary, Reference, ReferenceIdentifier, ReferenceNote,
    ReferenceRelation, Tag, TagWithCount, UpdateItemInput,
};
use rusqlite::{params, Connection, OptionalExtension};

pub fn create_item(db: &Db, input: CreateItemInput) -> Result<ItemDetail, AppError> {
    let id = db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let id = insert_item(&tx, input)?;
        tx.commit()?;
        Ok(id)
    })?;
    get_item(db, &id)
}

/// Writes a new reference with its identifiers, creators, collections and tags, inside the
/// caller's transaction, and returns its id.
pub(crate) fn insert_item(tx: &Connection, input: CreateItemInput) -> Result<String, AppError> {
    if input.workspace_id.trim().is_empty() {
        return Err(AppError::Validation(
            "Workspace ID cannot be empty".to_string(),
        ));
    }
    if input.title.trim().is_empty() {
        return Err(AppError::Validation("Title cannot be empty".to_string()));
    }

    let id = generate_uuidv7();
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");
    let status = input.status.unwrap_or_else(|| "to_read".to_string());

    let reference = Reference {
        id: id.clone(),
        workspace_id: input.workspace_id.clone(),
        item_type: input.item_type.clone(),
        title: input.title.trim().to_string(),
        abstract_text: input.abstract_text,
        publication_title: input.publication_title,
        date: input.date,
        volume: input.volume,
        issue: input.issue,
        pages: input.pages,
        publisher: input.publisher,
        language: input.language,
        doi: input
            .doi
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string),
        isbn: input
            .isbn
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string),
        arxiv_id: input
            .arxiv_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string),
        pmid: input
            .pmid
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string),
        url: input.url,
        citation_key: input.citation_key,
        extra_fields: input.extra_fields,
        status,
        created_at: now.clone(),
        updated_at: now.clone(),
        deleted_at: None,
        hlc: hlc.clone(),
    };

    let mut identifiers: Vec<ReferenceIdentifier> = Vec::new();

    if let Some(ref doi) = reference.doi {
        identifiers.push(ReferenceIdentifier {
            id: generate_uuidv7(),
            workspace_id: reference.workspace_id.clone(),
            reference_id: reference.id.clone(),
            identifier_type: "doi".to_string(),
            value: doi.clone(),
            normalized_value: normalize_identifier("doi", doi),
            is_canonical: true,
            created_at: now.clone(),
            updated_at: now.clone(),
            deleted_at: None,
            hlc: generate_hlc("node0"),
        });
    }
    if let Some(ref arxiv) = reference.arxiv_id {
        identifiers.push(ReferenceIdentifier {
            id: generate_uuidv7(),
            workspace_id: reference.workspace_id.clone(),
            reference_id: reference.id.clone(),
            identifier_type: "arxiv".to_string(),
            value: arxiv.clone(),
            normalized_value: normalize_identifier("arxiv", arxiv),
            is_canonical: true,
            created_at: now.clone(),
            updated_at: now.clone(),
            deleted_at: None,
            hlc: generate_hlc("node0"),
        });
    }
    if let Some(ref pmid) = reference.pmid {
        identifiers.push(ReferenceIdentifier {
            id: generate_uuidv7(),
            workspace_id: reference.workspace_id.clone(),
            reference_id: reference.id.clone(),
            identifier_type: "pmid".to_string(),
            value: pmid.clone(),
            normalized_value: normalize_identifier("pmid", pmid),
            is_canonical: true,
            created_at: now.clone(),
            updated_at: now.clone(),
            deleted_at: None,
            hlc: generate_hlc("node0"),
        });
    }
    if let Some(ref isbn) = reference.isbn {
        identifiers.push(ReferenceIdentifier {
            id: generate_uuidv7(),
            workspace_id: reference.workspace_id.clone(),
            reference_id: reference.id.clone(),
            identifier_type: "isbn".to_string(),
            value: isbn.clone(),
            normalized_value: normalize_identifier("isbn", isbn),
            is_canonical: true,
            created_at: now.clone(),
            updated_at: now.clone(),
            deleted_at: None,
            hlc: generate_hlc("node0"),
        });
    }

    let mut creators: Vec<Creator> = Vec::new();
    if let Some(input_creators) = input.creators {
        for (idx, c) in input_creators.into_iter().enumerate() {
            creators.push(Creator {
                id: generate_uuidv7(),
                workspace_id: reference.workspace_id.clone(),
                reference_id: reference.id.clone(),
                creator_type: c.creator_type,
                first_name: c.first_name,
                last_name: c.last_name,
                literal_name: c.literal_name,
                orcid: c.orcid,
                position: c.position.unwrap_or(idx as i32),
                created_at: now.clone(),
                updated_at: now.clone(),
                deleted_at: None,
                hlc: generate_hlc("node0"),
            });
        }
    }

    tx.execute(
        r#"
            INSERT INTO reference (
                id, workspace_id, item_type, title, abstract, publication_title,
                date, volume, issue, pages, publisher, language, doi, isbn,
                arxiv_id, pmid, url, citation_key, extra_fields, status, created_at,
                updated_at, deleted_at, hlc
            ) VALUES (
                ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15,
                ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24
            );
            "#,
        params![
            reference.id,
            reference.workspace_id,
            reference.item_type,
            reference.title,
            reference.abstract_text,
            reference.publication_title,
            reference.date,
            reference.volume,
            reference.issue,
            reference.pages,
            reference.publisher,
            reference.language,
            reference.doi,
            reference.isbn,
            reference.arxiv_id,
            reference.pmid,
            reference.url,
            reference.citation_key,
            reference.extra_fields,
            reference.status,
            reference.created_at,
            reference.updated_at,
            reference.deleted_at,
            reference.hlc,
        ],
    )?;

    for ident in &identifiers {
        tx.execute(
            r#"
                INSERT INTO reference_identifier (
                    id, workspace_id, reference_id, identifier_type, value,
                    normalized_value, is_canonical, created_at, updated_at, deleted_at, hlc
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11);
                "#,
            params![
                ident.id,
                ident.workspace_id,
                ident.reference_id,
                ident.identifier_type,
                ident.value,
                ident.normalized_value,
                if ident.is_canonical { 1 } else { 0 },
                ident.created_at,
                ident.updated_at,
                ident.deleted_at,
                ident.hlc,
            ],
        )?;
    }

    for c in &creators {
        tx.execute(
            r#"
                INSERT INTO creator (
                    id, workspace_id, reference_id, creator_type, first_name,
                    last_name, literal_name, orcid, position, created_at,
                    updated_at, deleted_at, hlc
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13);
                "#,
            params![
                c.id,
                c.workspace_id,
                c.reference_id,
                c.creator_type,
                c.first_name,
                c.last_name,
                c.literal_name,
                c.orcid,
                c.position,
                c.created_at,
                c.updated_at,
                c.deleted_at,
                c.hlc,
            ],
        )?;
    }

    if let Some(col_ids) = input.collection_ids {
        for cid in col_ids {
            tx.execute(
                    r#"
                    INSERT OR IGNORE INTO collection_item (
                        id, workspace_id, collection_id, reference_id, created_at, updated_at, deleted_at, hlc
                    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, ?7);
                    "#,
                    params![
                        generate_uuidv7(),
                        reference.workspace_id,
                        cid,
                        reference.id,
                        now,
                        now,
                        generate_hlc("node0"),
                    ],
                )?;
        }
    }

    if let Some(tags) = input.tags {
        for tag_name in tags {
            let trimmed = tag_name.trim();
            if trimmed.is_empty() {
                continue;
            }
            let existing_id: Option<String> = {
                let mut tag_stmt = tx.prepare(
                        "SELECT id FROM tag WHERE workspace_id = ?1 AND name = ?2 AND deleted_at IS NULL;"
                    )?;
                tag_stmt
                    .query_row(params![reference.workspace_id, trimmed], |row| row.get(0))
                    .optional()?
            };

            let tag_id = match existing_id {
                Some(id) => id,
                None => {
                    let new_id = generate_uuidv7();
                    tx.execute(
                            r#"
                            INSERT INTO tag (id, workspace_id, name, color, created_at, updated_at, deleted_at, hlc)
                            VALUES (?1, ?2, ?3, NULL, ?4, ?5, NULL, ?6);
                            "#,
                            params![new_id, reference.workspace_id, trimmed, now, now, generate_hlc("node0")],
                        )?;
                    new_id
                }
            };

            tx.execute(
                    r#"
                    INSERT OR IGNORE INTO reference_tag (
                        id, workspace_id, reference_id, tag_id, created_at, updated_at, deleted_at, hlc
                    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, ?7);
                    "#,
                    params![
                        generate_uuidv7(),
                        reference.workspace_id,
                        reference.id,
                        tag_id,
                        now,
                        now,
                        generate_hlc("node0"),
                    ],
                )?;
        }
    }

    Ok(reference.id)
}

pub fn get_item(db: &Db, id: &str) -> Result<ItemDetail, AppError> {
    db.with_reader(|conn| {
        let mut ref_stmt = conn.prepare(
            r#"
            SELECT
                id, workspace_id, item_type, title, abstract, publication_title,
                date, volume, issue, pages, publisher, language, doi, isbn,
                arxiv_id, pmid, url, citation_key, extra_fields, status, created_at,
                updated_at, deleted_at, hlc
            FROM reference
            WHERE id = ?1 AND deleted_at IS NULL;
            "#,
        )?;

        let reference = ref_stmt.query_row(params![id], |row| {
            Ok(Reference {
                id: row.get(0)?,
                workspace_id: row.get(1)?,
                item_type: row.get(2)?,
                title: row.get(3)?,
                abstract_text: row.get(4)?,
                publication_title: row.get(5)?,
                date: row.get(6)?,
                volume: row.get(7)?,
                issue: row.get(8)?,
                pages: row.get(9)?,
                publisher: row.get(10)?,
                language: row.get(11)?,
                doi: row.get(12)?,
                isbn: row.get(13)?,
                arxiv_id: row.get(14)?,
                pmid: row.get(15)?,
                url: row.get(16)?,
                citation_key: row.get(17)?,
                extra_fields: row.get(18)?,
                status: row.get(19)?,
                created_at: row.get(20)?,
                updated_at: row.get(21)?,
                deleted_at: row.get(22)?,
                hlc: row.get(23)?,
            })
        }).optional()?.ok_or_else(|| AppError::NotFound { entity: "reference", id: id.to_string() })?;

        // Creators
        let mut creators_stmt = conn.prepare(
            r#"
            SELECT
                id, workspace_id, reference_id, creator_type, first_name,
                last_name, literal_name, orcid, position, created_at,
                updated_at, deleted_at, hlc
            FROM creator
            WHERE reference_id = ?1 AND deleted_at IS NULL
            ORDER BY position ASC, created_at ASC;
            "#,
        )?;
        let creators_rows = creators_stmt.query_map(params![id], |row| {
            Ok(Creator {
                id: row.get(0)?,
                workspace_id: row.get(1)?,
                reference_id: row.get(2)?,
                creator_type: row.get(3)?,
                first_name: row.get(4)?,
                last_name: row.get(5)?,
                literal_name: row.get(6)?,
                orcid: row.get(7)?,
                position: row.get(8)?,
                created_at: row.get(9)?,
                updated_at: row.get(10)?,
                deleted_at: row.get(11)?,
                hlc: row.get(12)?,
            })
        })?;
        let mut creators = Vec::new();
        for c in creators_rows {
            creators.push(c?);
        }

        // Identifiers
        let mut ident_stmt = conn.prepare(
            r#"
            SELECT
                id, workspace_id, reference_id, identifier_type, value,
                normalized_value, is_canonical, created_at, updated_at, deleted_at, hlc
            FROM reference_identifier
            WHERE reference_id = ?1 AND deleted_at IS NULL
            ORDER BY identifier_type ASC;
            "#,
        )?;
        let ident_rows = ident_stmt.query_map(params![id], |row| {
            let is_canonical: i32 = row.get(6)?;
            Ok(ReferenceIdentifier {
                id: row.get(0)?,
                workspace_id: row.get(1)?,
                reference_id: row.get(2)?,
                identifier_type: row.get(3)?,
                value: row.get(4)?,
                normalized_value: row.get(5)?,
                is_canonical: is_canonical != 0,
                created_at: row.get(7)?,
                updated_at: row.get(8)?,
                deleted_at: row.get(9)?,
                hlc: row.get(10)?,
            })
        })?;
        let mut identifiers = Vec::new();
        for ident in ident_rows {
            identifiers.push(ident?);
        }

        // Collections
        let mut col_stmt = conn.prepare(
            r#"
            SELECT c.id, c.workspace_id, c.parent_id, c.name, c.description, c.created_at, c.updated_at, c.deleted_at, c.hlc
            FROM collection c
            JOIN collection_item ci ON c.id = ci.collection_id
            WHERE ci.reference_id = ?1 AND ci.deleted_at IS NULL AND c.deleted_at IS NULL
            ORDER BY c.name ASC;
            "#,
        )?;
        let col_rows = col_stmt.query_map(params![id], |row| {
            Ok(Collection {
                id: row.get(0)?,
                workspace_id: row.get(1)?,
                parent_id: row.get(2)?,
                name: row.get(3)?,
                description: row.get(4)?,
                created_at: row.get(5)?,
                updated_at: row.get(6)?,
                deleted_at: row.get(7)?,
                hlc: row.get(8)?,
            })
        })?;
        let mut collections = Vec::new();
        for col in col_rows {
            collections.push(col?);
        }

        // Tags
        let mut tag_stmt = conn.prepare(
            r#"
            SELECT t.id, t.workspace_id, t.name, t.color, t.created_at, t.updated_at, t.deleted_at, t.hlc
            FROM tag t
            JOIN reference_tag rt ON t.id = rt.tag_id
            WHERE rt.reference_id = ?1 AND rt.deleted_at IS NULL AND t.deleted_at IS NULL
            ORDER BY t.name ASC;
            "#,
        )?;
        let tag_rows = tag_stmt.query_map(params![id], |row| {
            Ok(Tag {
                id: row.get(0)?,
                workspace_id: row.get(1)?,
                name: row.get(2)?,
                color: row.get(3)?,
                created_at: row.get(4)?,
                updated_at: row.get(5)?,
                deleted_at: row.get(6)?,
                hlc: row.get(7)?,
            })
        })?;
        let mut tags = Vec::new();
        for tag in tag_rows {
            tags.push(tag?);
        }

        // Notes
        let mut note_stmt = conn.prepare(
            r#"
            SELECT id, workspace_id, reference_id, title, content, created_at, updated_at, deleted_at, hlc
            FROM reference_note
            WHERE reference_id = ?1 AND deleted_at IS NULL
            ORDER BY created_at ASC;
            "#,
        )?;
        let note_rows = note_stmt.query_map(params![id], |row| {
            Ok(ReferenceNote {
                id: row.get(0)?,
                workspace_id: row.get(1)?,
                reference_id: row.get(2)?,
                title: row.get(3)?,
                content: row.get(4)?,
                created_at: row.get(5)?,
                updated_at: row.get(6)?,
                deleted_at: row.get(7)?,
                hlc: row.get(8)?,
            })
        })?;
        let mut notes = Vec::new();
        for note in note_rows {
            notes.push(note?);
        }

        // Relations
        let mut rel_stmt = conn.prepare(
            r#"
            SELECT id, workspace_id, source_reference_id, target_reference_id, relation_type, created_at, updated_at, deleted_at, hlc
            FROM reference_relation
            WHERE (source_reference_id = ?1 OR target_reference_id = ?1) AND deleted_at IS NULL
            ORDER BY created_at ASC;
            "#,
        )?;
        let rel_rows = rel_stmt.query_map(params![id], |row| {
            Ok(ReferenceRelation {
                id: row.get(0)?,
                workspace_id: row.get(1)?,
                source_reference_id: row.get(2)?,
                target_reference_id: row.get(3)?,
                relation_type: row.get(4)?,
                created_at: row.get(5)?,
                updated_at: row.get(6)?,
                deleted_at: row.get(7)?,
                hlc: row.get(8)?,
            })
        })?;
        let mut relations = Vec::new();
        for rel in rel_rows {
            relations.push(rel?);
        }

        // Attachments
        let mut att_stmt = conn.prepare(
            r#"
            SELECT
                id, workspace_id, reference_id, page_id, blob_id, filename,
                mime_type, file_size, path, attachment_type, content_hash,
                source, text_extraction_status, created_at, updated_at, deleted_at, hlc
            FROM attachment
            WHERE reference_id = ?1 AND deleted_at IS NULL
            ORDER BY created_at ASC;
            "#,
        )?;
        let att_rows = att_stmt.query_map(params![id], |row| {
            Ok(crate::models::Attachment {
                id: row.get(0)?,
                workspace_id: row.get(1)?,
                reference_id: row.get(2)?,
                page_id: row.get(3)?,
                blob_id: row.get(4)?,
                filename: row.get(5)?,
                mime_type: row.get(6)?,
                file_size: row.get(7)?,
                path: row.get(8)?,
                attachment_type: row.get(9)?,
                content_hash: row.get(10)?,
                source: row.get(11)?,
                text_extraction_status: row.get(12)?,
                created_at: row.get(13)?,
                updated_at: row.get(14)?,
                deleted_at: row.get(15)?,
                hlc: row.get(16)?,
            })
        })?;
        let mut attachments = Vec::new();
        for att in att_rows {
            attachments.push(att?);
        }

        Ok(ItemDetail {
            reference,
            creators,
            identifiers,
            collections,
            tags,
            notes,
            relations,
            attachments,
        })
    })
}

/// Replaces the canonical identifier of a type: removes the old one and, unless the new value
/// is empty, stores it.
pub(crate) fn sync_identifier(
    conn: &rusqlite::Connection,
    workspace_id: &str,
    reference_id: &str,
    ident_type: &str,
    value: &str,
    now: &str,
) -> Result<(), AppError> {
    let trimmed = value.trim();
    conn.execute(
        "DELETE FROM reference_identifier WHERE reference_id = ?1 AND identifier_type = ?2;",
        params![reference_id, ident_type],
    )?;
    if !trimmed.is_empty() {
        let norm = normalize_identifier(ident_type, trimmed);
        conn.execute(
            r#"
            INSERT INTO reference_identifier (
                id, workspace_id, reference_id, identifier_type, value,
                normalized_value, is_canonical, created_at, updated_at, deleted_at, hlc
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, ?7, ?8, NULL, ?9);
            "#,
            params![
                generate_uuidv7(),
                workspace_id,
                reference_id,
                ident_type,
                trimmed,
                norm,
                now,
                now,
                generate_hlc("node0"),
            ],
        )?;
    }
    Ok(())
}

pub fn update_item(db: &Db, id: &str, input: UpdateItemInput) -> Result<ItemDetail, AppError> {
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    db.with_writer(|conn| {
        let tx = conn.transaction()?;

        let (ref_id, workspace_id): (String, String) = {
            let mut existing_stmt = tx.prepare(
                "SELECT id, workspace_id FROM reference WHERE id = ?1 AND deleted_at IS NULL;",
            )?;
            existing_stmt
                .query_row(params![id], |row| Ok((row.get(0)?, row.get(1)?)))
                .optional()?
                .ok_or_else(|| AppError::NotFound {
                    entity: "reference",
                    id: id.to_string(),
                })?
        };

        if let Some(ref title) = input.title {
            if title.trim().is_empty() {
                return Err(AppError::Validation("Title cannot be empty".to_string()));
            }
        }

        tx.execute(
            r#"
            UPDATE reference SET
                item_type = coalesce(?1, item_type),
                title = coalesce(?2, title),
                abstract = coalesce(?3, abstract),
                publication_title = coalesce(?4, publication_title),
                date = coalesce(?5, date),
                volume = coalesce(?6, volume),
                issue = coalesce(?7, issue),
                pages = coalesce(?8, pages),
                publisher = coalesce(?9, publisher),
                language = coalesce(?10, language),
                doi = coalesce(?11, doi),
                isbn = coalesce(?12, isbn),
                arxiv_id = coalesce(?13, arxiv_id),
                pmid = coalesce(?14, pmid),
                url = coalesce(?15, url),
                citation_key = coalesce(?16, citation_key),
                extra_fields = coalesce(?17, extra_fields),
                status = coalesce(?18, status),
                updated_at = ?19,
                hlc = ?20
            WHERE id = ?21;
            "#,
            params![
                input.item_type,
                input.title.as_deref().map(str::trim),
                input.abstract_text,
                input.publication_title,
                input.date,
                input.volume,
                input.issue,
                input.pages,
                input.publisher,
                input.language,
                input.doi.as_deref().map(str::trim),
                input.isbn.as_deref().map(str::trim),
                input.arxiv_id.as_deref().map(str::trim),
                input.pmid.as_deref().map(str::trim),
                input.url,
                input.citation_key,
                input.extra_fields,
                input.status,
                now,
                hlc,
                ref_id,
            ],
        )?;

        // Update canonical identifiers if provided
        let sync_ident = |tx: &rusqlite::Transaction,
                          ident_type: &str,
                          val_opt: Option<&String>|
         -> Result<(), AppError> {
            if let Some(val) = val_opt {
                sync_identifier(tx, &workspace_id, &ref_id, ident_type, val, &now)?;
            }
            Ok(())
        };

        sync_ident(&tx, "doi", input.doi.as_ref())?;
        sync_ident(&tx, "arxiv", input.arxiv_id.as_ref())?;
        sync_ident(&tx, "pmid", input.pmid.as_ref())?;
        sync_ident(&tx, "isbn", input.isbn.as_ref())?;

        tx.commit()?;
        Ok(())
    })?;

    get_item(db, id)
}

pub fn delete_item(db: &Db, id: &str) -> Result<(), AppError> {
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    db.with_writer(|conn| {
        let count = conn.execute(
            "UPDATE reference SET deleted_at = ?1, hlc = ?2 WHERE id = ?3 AND deleted_at IS NULL;",
            params![now, hlc, id],
        )?;
        if count == 0 {
            return Err(AppError::NotFound {
                entity: "reference",
                id: id.to_string(),
            });
        }
        Ok(())
    })
}

pub fn list_items(db: &Db, workspace_id: &str) -> Result<Vec<ItemSummary>, AppError> {
    db.with_reader(|conn| {
        let mut stmt = conn.prepare(
            r#"
            SELECT
                r.id, r.workspace_id, r.item_type, r.title, r.date,
                r.publication_title, r.citation_key, r.doi, r.status,
                r.created_at, r.updated_at,
                coalesce((
                    SELECT group_concat(
                        coalesce(c.literal_name, trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))),
                        ', '
                    )
                    FROM creator c
                    WHERE c.reference_id = r.id AND c.deleted_at IS NULL
                ), '') as creators_summary,
                coalesce((
                    SELECT group_concat(t.name, '||')
                    FROM reference_tag rt
                    JOIN tag t ON rt.tag_id = t.id
                    WHERE rt.reference_id = r.id AND rt.deleted_at IS NULL AND t.deleted_at IS NULL
                ), '') as tags_summary,
                coalesce((
                    SELECT group_concat(ci.collection_id, ',')
                    FROM collection_item ci
                    WHERE ci.reference_id = r.id AND ci.deleted_at IS NULL
                ), '') as collections_summary,
                (
                    SELECT count(*)
                    FROM attachment a
                    WHERE a.reference_id = r.id AND a.deleted_at IS NULL
                ) as attachments_count
            FROM reference r
            WHERE r.workspace_id = ?1 AND r.deleted_at IS NULL
            ORDER BY r.created_at DESC;
            "#,
        )?;

        let rows = stmt.query_map(params![workspace_id], |row| {
            let tags_str: String = row.get(12)?;
            let cols_str: String = row.get(13)?;
            let tags: Vec<String> = if tags_str.is_empty() {
                Vec::new()
            } else {
                tags_str.split("||").map(|s| s.to_string()).collect()
            };
            let collection_ids: Vec<String> = if cols_str.is_empty() {
                Vec::new()
            } else {
                cols_str.split(',').map(|s| s.to_string()).collect()
            };

            Ok(ItemSummary {
                id: row.get(0)?,
                workspace_id: row.get(1)?,
                item_type: row.get(2)?,
                title: row.get(3)?,
                date: row.get(4)?,
                publication_title: row.get(5)?,
                citation_key: row.get(6)?,
                doi: row.get(7)?,
                status: row.get(8)?,
                created_at: row.get(9)?,
                updated_at: row.get(10)?,
                creators_summary: row.get(11)?,
                tags,
                collection_ids,
                attachments_count: row.get(14)?,
            })
        })?;

        let mut items = Vec::new();
        for r in rows {
            items.push(r?);
        }
        Ok(items)
    })
}

pub fn add_creator(
    db: &Db,
    reference_id: &str,
    input: AddCreatorInput,
) -> Result<Creator, AppError> {
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    db.with_writer(|conn| {
        let mut ref_stmt = conn.prepare(
            "SELECT workspace_id FROM reference WHERE id = ?1 AND deleted_at IS NULL;"
        )?;
        let workspace_id: String = ref_stmt
            .query_row(params![reference_id], |row| row.get(0))
            .optional()?
            .ok_or_else(|| AppError::NotFound { entity: "reference", id: reference_id.to_string() })?;

        let pos = match input.position {
            Some(p) => p,
            None => {
                let mut max_stmt = conn.prepare(
                    "SELECT coalesce(max(position), -1) + 1 FROM creator WHERE reference_id = ?1 AND deleted_at IS NULL;"
                )?;
                max_stmt.query_row(params![reference_id], |row| row.get(0))?
            }
        };

        let creator = Creator {
            id: generate_uuidv7(),
            workspace_id,
            reference_id: reference_id.to_string(),
            creator_type: input.creator_type,
            first_name: input.first_name,
            last_name: input.last_name,
            literal_name: input.literal_name,
            orcid: input.orcid,
            position: pos,
            created_at: now.clone(),
            updated_at: now,
            deleted_at: None,
            hlc,
        };

        conn.execute(
            r#"
            INSERT INTO creator (
                id, workspace_id, reference_id, creator_type, first_name,
                last_name, literal_name, orcid, position, created_at,
                updated_at, deleted_at, hlc
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13);
            "#,
            params![
                creator.id,
                creator.workspace_id,
                creator.reference_id,
                creator.creator_type,
                creator.first_name,
                creator.last_name,
                creator.literal_name,
                creator.orcid,
                creator.position,
                creator.created_at,
                creator.updated_at,
                creator.deleted_at,
                creator.hlc,
            ],
        )?;

        Ok(creator)
    })
}

pub fn remove_creator(db: &Db, creator_id: &str) -> Result<(), AppError> {
    db.with_writer(|conn| {
        let count = conn.execute("DELETE FROM creator WHERE id = ?1;", params![creator_id])?;
        if count == 0 {
            return Err(AppError::NotFound {
                entity: "creator",
                id: creator_id.to_string(),
            });
        }
        Ok(())
    })
}

pub fn set_item_collections(
    db: &Db,
    reference_id: &str,
    collection_ids: &[String],
) -> Result<(), AppError> {
    let now = now_rfc3339();

    db.with_writer(|conn| {
        let tx = conn.transaction()?;

        let workspace_id: String = {
            let mut ref_stmt = tx.prepare(
                "SELECT workspace_id FROM reference WHERE id = ?1 AND deleted_at IS NULL;"
            )?;
            ref_stmt
                .query_row(params![reference_id], |row| row.get(0))
                .optional()?
                .ok_or_else(|| AppError::NotFound { entity: "reference", id: reference_id.to_string() })?
        };

        tx.execute(
            "DELETE FROM collection_item WHERE reference_id = ?1;",
            params![reference_id],
        )?;

        for cid in collection_ids {
            tx.execute(
                r#"
                INSERT INTO collection_item (
                    id, workspace_id, collection_id, reference_id, created_at, updated_at, deleted_at, hlc
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, ?7);
                "#,
                params![
                    generate_uuidv7(),
                    workspace_id,
                    cid,
                    reference_id,
                    now,
                    now,
                    generate_hlc("node0"),
                ],
            )?;
        }

        tx.commit()?;
        Ok(())
    })
}

pub fn set_item_tags(
    db: &Db,
    reference_id: &str,
    tag_names: &[String],
) -> Result<Vec<Tag>, AppError> {
    let now = now_rfc3339();

    db.with_writer(|conn| {
        let tx = conn.transaction()?;

        let workspace_id: String = {
            let mut ref_stmt = tx.prepare(
                "SELECT workspace_id FROM reference WHERE id = ?1 AND deleted_at IS NULL;"
            )?;
            ref_stmt
                .query_row(params![reference_id], |row| row.get(0))
                .optional()?
                .ok_or_else(|| AppError::NotFound { entity: "reference", id: reference_id.to_string() })?
        };

        tx.execute(
            "DELETE FROM reference_tag WHERE reference_id = ?1;",
            params![reference_id],
        )?;

        let mut tags = Vec::new();

        for name in tag_names {
            let trimmed = name.trim();
            if trimmed.is_empty() {
                continue;
            }

            let existing: Option<Tag> = {
                let mut tag_stmt = tx.prepare(
                    "SELECT id, workspace_id, name, color, created_at, updated_at, deleted_at, hlc FROM tag WHERE workspace_id = ?1 AND name = ?2 AND deleted_at IS NULL;"
                )?;
                tag_stmt
                    .query_row(params![workspace_id, trimmed], |row| {
                        Ok(Tag {
                            id: row.get(0)?,
                            workspace_id: row.get(1)?,
                            name: row.get(2)?,
                            color: row.get(3)?,
                            created_at: row.get(4)?,
                            updated_at: row.get(5)?,
                            deleted_at: row.get(6)?,
                            hlc: row.get(7)?,
                        })
                    })
                    .optional()?
            };

            let tag = match existing {
                Some(t) => t,
                None => {
                    let new_tag = Tag {
                        id: generate_uuidv7(),
                        workspace_id: workspace_id.clone(),
                        name: trimmed.to_string(),
                        color: None,
                        created_at: now.clone(),
                        updated_at: now.clone(),
                        deleted_at: None,
                        hlc: generate_hlc("node0"),
                    };
                    tx.execute(
                        r#"
                        INSERT INTO tag (id, workspace_id, name, color, created_at, updated_at, deleted_at, hlc)
                        VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, ?7);
                        "#,
                        params![
                            new_tag.id,
                            new_tag.workspace_id,
                            new_tag.name,
                            new_tag.color,
                            new_tag.created_at,
                            new_tag.updated_at,
                            new_tag.hlc,
                        ],
                    )?;
                    new_tag
                }
            };

            tx.execute(
                r#"
                INSERT INTO reference_tag (
                    id, workspace_id, reference_id, tag_id, created_at, updated_at, deleted_at, hlc
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, ?7);
                "#,
                params![
                    generate_uuidv7(),
                    workspace_id,
                    reference_id,
                    tag.id,
                    now,
                    now,
                    generate_hlc("node0"),
                ],
            )?;

            tags.push(tag);
        }

        tx.commit()?;
        Ok(tags)
    })
}

pub fn find_duplicate_by_identifier(
    db: &Db,
    workspace_id: &str,
    identifier_type: &str,
    value: &str,
) -> Result<Option<String>, AppError> {
    let norm = normalize_identifier(identifier_type, value);
    db.with_reader(|conn| {
        let mut stmt = conn.prepare(
            r#"
            SELECT ri.reference_id
            FROM reference_identifier ri
            JOIN reference r ON ri.reference_id = r.id
            WHERE ri.workspace_id = ?1
              AND ri.identifier_type = ?2
              AND ri.normalized_value = ?3
              AND ri.deleted_at IS NULL
              AND r.deleted_at IS NULL
            LIMIT 1;
            "#,
        )?;
        let found: Option<String> = stmt
            .query_row(
                params![workspace_id, identifier_type.to_lowercase(), norm],
                |row| row.get(0),
            )
            .optional()?;
        Ok(found)
    })
}

// Collections CRUD
pub fn list_collections(db: &Db, workspace_id: &str) -> Result<Vec<CollectionWithCount>, AppError> {
    db.with_reader(|conn| {
        let mut stmt = conn.prepare(
            r#"
            SELECT
                c.id, c.workspace_id, c.parent_id, c.name, c.description,
                (
                    SELECT count(DISTINCT ci.reference_id)
                    FROM collection_item ci
                    JOIN reference r ON ci.reference_id = r.id
                    WHERE ci.collection_id = c.id AND ci.deleted_at IS NULL AND r.deleted_at IS NULL
                ) as item_count,
                c.created_at, c.updated_at
            FROM collection c
            WHERE c.workspace_id = ?1 AND c.deleted_at IS NULL
            ORDER BY c.name ASC;
            "#,
        )?;

        let rows = stmt.query_map(params![workspace_id], |row| {
            Ok(CollectionWithCount {
                id: row.get(0)?,
                workspace_id: row.get(1)?,
                parent_id: row.get(2)?,
                name: row.get(3)?,
                description: row.get(4)?,
                item_count: row.get(5)?,
                created_at: row.get(6)?,
                updated_at: row.get(7)?,
            })
        })?;

        let mut res = Vec::new();
        for r in rows {
            res.push(r?);
        }
        Ok(res)
    })
}

pub fn create_collection(
    db: &Db,
    workspace_id: &str,
    name: &str,
    parent_id: Option<String>,
) -> Result<Collection, AppError> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(AppError::Validation(
            "Collection name cannot be empty".to_string(),
        ));
    }
    let id = generate_uuidv7();
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    db.with_writer(|conn| {
        conn.execute(
            r#"
            INSERT INTO collection (
                id, workspace_id, parent_id, name, description, created_at, updated_at, deleted_at, hlc
            ) VALUES (?1, ?2, ?3, ?4, NULL, ?5, ?6, NULL, ?7);
            "#,
            params![id, workspace_id, parent_id, trimmed, now, now, hlc],
        )?;
        Ok(())
    })?;

    Ok(Collection {
        id,
        workspace_id: workspace_id.to_string(),
        parent_id,
        name: trimmed.to_string(),
        description: None,
        created_at: now.clone(),
        updated_at: now,
        deleted_at: None,
        hlc,
    })
}

pub fn update_collection(
    db: &Db,
    id: &str,
    name: Option<String>,
    parent_id: Option<Option<String>>,
) -> Result<Collection, AppError> {
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    db.with_writer(|conn| {
        if let Some(ref n) = name {
            if n.trim().is_empty() {
                return Err(AppError::Validation("Collection name cannot be empty".to_string()));
            }
            conn.execute(
                "UPDATE collection SET name = ?1, updated_at = ?2, hlc = ?3 WHERE id = ?4 AND deleted_at IS NULL;",
                params![n.trim(), now, hlc, id],
            )?;
        }
        if let Some(ref pid) = parent_id {
            conn.execute(
                "UPDATE collection SET parent_id = ?1, updated_at = ?2, hlc = ?3 WHERE id = ?4 AND deleted_at IS NULL;",
                params![pid, now, hlc, id],
            )?;
        }
        Ok(())
    })?;

    db.with_reader(|conn| {
        conn.query_row(
            "SELECT id, workspace_id, parent_id, name, description, created_at, updated_at, deleted_at, hlc FROM collection WHERE id = ?1;",
            params![id],
            |row| {
                Ok(Collection {
                    id: row.get(0)?,
                    workspace_id: row.get(1)?,
                    parent_id: row.get(2)?,
                    name: row.get(3)?,
                    description: row.get(4)?,
                    created_at: row.get(5)?,
                    updated_at: row.get(6)?,
                    deleted_at: row.get(7)?,
                    hlc: row.get(8)?,
                })
            },
        )
        .map_err(AppError::from)
    })
}

pub fn delete_collection(db: &Db, id: &str) -> Result<(), AppError> {
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");
    db.with_writer(|conn| {
        conn.execute(
            "UPDATE collection SET deleted_at = ?1, hlc = ?2 WHERE id = ?3;",
            params![now, hlc, id],
        )?;
        Ok(())
    })
}

// Tags CRUD
pub fn list_tags(db: &Db, workspace_id: &str) -> Result<Vec<TagWithCount>, AppError> {
    db.with_reader(|conn| {
        let mut stmt = conn.prepare(
            r#"
            SELECT
                t.id, t.workspace_id, t.name, t.color,
                (
                    SELECT count(DISTINCT rt.reference_id)
                    FROM reference_tag rt
                    JOIN reference r ON rt.reference_id = r.id
                    WHERE rt.tag_id = t.id AND rt.deleted_at IS NULL AND r.deleted_at IS NULL
                ) as item_count,
                t.created_at, t.updated_at
            FROM tag t
            WHERE t.workspace_id = ?1 AND t.deleted_at IS NULL
            ORDER BY t.name ASC;
            "#,
        )?;

        let rows = stmt.query_map(params![workspace_id], |row| {
            Ok(TagWithCount {
                id: row.get(0)?,
                workspace_id: row.get(1)?,
                name: row.get(2)?,
                color: row.get(3)?,
                item_count: row.get(4)?,
                created_at: row.get(5)?,
                updated_at: row.get(6)?,
            })
        })?;

        let mut res = Vec::new();
        for r in rows {
            res.push(r?);
        }
        Ok(res)
    })
}

pub fn create_tag(
    db: &Db,
    workspace_id: &str,
    name: &str,
    color: Option<String>,
) -> Result<Tag, AppError> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(AppError::Validation("Tag name cannot be empty".to_string()));
    }
    let id = generate_uuidv7();
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    db.with_writer(|conn| {
        conn.execute(
            r#"
            INSERT INTO tag (id, workspace_id, name, color, created_at, updated_at, deleted_at, hlc)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, ?7)
            ON CONFLICT(workspace_id, name) DO UPDATE SET deleted_at = NULL, color = coalesce(excluded.color, tag.color);
            "#,
            params![id, workspace_id, trimmed, color, now, now, hlc],
        )?;
        Ok(())
    })?;

    Ok(Tag {
        id,
        workspace_id: workspace_id.to_string(),
        name: trimmed.to_string(),
        color,
        created_at: now.clone(),
        updated_at: now,
        deleted_at: None,
        hlc,
    })
}

pub fn delete_tag(db: &Db, id: &str) -> Result<(), AppError> {
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");
    db.with_writer(|conn| {
        conn.execute(
            "UPDATE tag SET deleted_at = ?1, hlc = ?2 WHERE id = ?3;",
            params![now, hlc, id],
        )?;
        conn.execute(
            "UPDATE reference_tag SET deleted_at = ?1, hlc = ?2 WHERE tag_id = ?3;",
            params![now, hlc, id],
        )?;
        Ok(())
    })
}

// Attachments
pub fn add_attachment(db: &Db, input: AddAttachmentInput) -> Result<Attachment, AppError> {
    let id = generate_uuidv7();
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");
    let att_type = input.attachment_type.unwrap_or_else(|| "pdf".to_string());

    db.with_writer(|conn| {
        conn.execute(
            r#"
            INSERT INTO attachment (
                id, workspace_id, reference_id, page_id, blob_id, filename,
                mime_type, file_size, path, attachment_type, content_hash,
                source, text_extraction_status, created_at, updated_at, deleted_at, hlc
            ) VALUES (
                ?1, ?2, ?3, NULL, NULL, ?4, ?5, ?6, ?7, ?8, NULL, 'manual', 'pending', ?9, ?10, NULL, ?11
            );
            "#,
            params![
                id,
                input.workspace_id,
                input.reference_id,
                input.filename,
                input.mime_type,
                input.file_size,
                input.path,
                att_type,
                now,
                now,
                hlc,
            ],
        )?;
        Ok(())
    })?;

    Ok(Attachment {
        id,
        workspace_id: input.workspace_id,
        reference_id: Some(input.reference_id),
        page_id: None,
        blob_id: None,
        filename: input.filename,
        mime_type: input.mime_type,
        file_size: input.file_size,
        path: input.path,
        attachment_type: att_type,
        content_hash: None,
        source: "manual".to_string(),
        text_extraction_status: "pending".to_string(),
        created_at: now.clone(),
        updated_at: now,
        deleted_at: None,
        hlc,
    })
}

pub fn delete_attachment(db: &Db, id: &str) -> Result<(), AppError> {
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");
    db.with_writer(|conn| {
        conn.execute(
            "UPDATE attachment SET deleted_at = ?1, hlc = ?2 WHERE id = ?3;",
            params![now, hlc, id],
        )?;
        Ok(())
    })
}

// Notes
pub fn add_note(db: &Db, input: AddNoteInput) -> Result<ReferenceNote, AppError> {
    let id = generate_uuidv7();
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    db.with_writer(|conn| {
        conn.execute(
            r#"
            INSERT INTO reference_note (
                id, workspace_id, reference_id, title, content, created_at, updated_at, deleted_at, hlc
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL, ?8);
            "#,
            params![
                id,
                input.workspace_id,
                input.reference_id,
                input.title,
                input.content,
                now,
                now,
                hlc,
            ],
        )?;
        Ok(())
    })?;

    Ok(ReferenceNote {
        id,
        workspace_id: input.workspace_id,
        reference_id: input.reference_id,
        title: input.title,
        content: input.content,
        created_at: now.clone(),
        updated_at: now,
        deleted_at: None,
        hlc,
    })
}

pub fn delete_note(db: &Db, id: &str) -> Result<(), AppError> {
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");
    db.with_writer(|conn| {
        conn.execute(
            "UPDATE reference_note SET deleted_at = ?1, hlc = ?2 WHERE id = ?3;",
            params![now, hlc, id],
        )?;
        Ok(())
    })
}

// Bulk Actions
pub fn bulk_update_status(db: &Db, item_ids: &[String], status: &str) -> Result<(), AppError> {
    if item_ids.is_empty() {
        return Ok(());
    }
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        for id in item_ids {
            tx.execute(
                "UPDATE reference SET status = ?1, updated_at = ?2, hlc = ?3 WHERE id = ?4 AND deleted_at IS NULL;",
                params![status, now, hlc, id],
            )?;
        }
        tx.commit()?;
        Ok(())
    })
}

pub fn bulk_delete_items(db: &Db, item_ids: &[String]) -> Result<(), AppError> {
    if item_ids.is_empty() {
        return Ok(());
    }
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        for id in item_ids {
            tx.execute(
                "UPDATE reference SET deleted_at = ?1, hlc = ?2 WHERE id = ?3 AND deleted_at IS NULL;",
                params![now, hlc, id],
            )?;
        }
        tx.commit()?;
        Ok(())
    })
}

pub fn bulk_add_collection(
    db: &Db,
    item_ids: &[String],
    collection_id: &str,
) -> Result<(), AppError> {
    if item_ids.is_empty() {
        return Ok(());
    }
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        for id in item_ids {
            let mut ws_stmt = tx.prepare("SELECT workspace_id FROM reference WHERE id = ?1;")?;
            let ws_id: Option<String> = ws_stmt.query_row(params![id], |r| r.get(0)).optional()?;
            if let Some(ws) = ws_id {
                tx.execute(
                    r#"
                    INSERT INTO collection_item (id, workspace_id, collection_id, reference_id, created_at, updated_at, deleted_at, hlc)
                    VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, ?7)
                    ON CONFLICT(collection_id, reference_id) DO UPDATE SET deleted_at = NULL;
                    "#,
                    params![generate_uuidv7(), ws, collection_id, id, now, now, hlc],
                )?;
            }
        }
        tx.commit()?;
        Ok(())
    })
}

pub fn bulk_remove_collection(
    db: &Db,
    item_ids: &[String],
    collection_id: &str,
) -> Result<(), AppError> {
    if item_ids.is_empty() {
        return Ok(());
    }
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        for id in item_ids {
            tx.execute(
                "DELETE FROM collection_item WHERE collection_id = ?1 AND reference_id = ?2;",
                params![collection_id, id],
            )?;
        }
        tx.commit()?;
        Ok(())
    })
}

pub fn bulk_add_tag(db: &Db, item_ids: &[String], tag_name: &str) -> Result<(), AppError> {
    let trimmed = tag_name.trim();
    if trimmed.is_empty() || item_ids.is_empty() {
        return Ok(());
    }
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        for id in item_ids {
            let mut ws_stmt = tx.prepare("SELECT workspace_id FROM reference WHERE id = ?1;")?;
            let ws_id: Option<String> = ws_stmt.query_row(params![id], |r| r.get(0)).optional()?;
            if let Some(ws) = ws_id {
                let tag_id: String = {
                    let mut tag_stmt = tx.prepare("SELECT id FROM tag WHERE workspace_id = ?1 AND name = ?2 AND deleted_at IS NULL;")?;
                    let existing: Option<String> = tag_stmt.query_row(params![ws, trimmed], |r| r.get(0)).optional()?;
                    match existing {
                        Some(tid) => tid,
                        None => {
                            let new_id = generate_uuidv7();
                            tx.execute(
                                "INSERT INTO tag (id, workspace_id, name, color, created_at, updated_at, deleted_at, hlc) VALUES (?1, ?2, ?3, NULL, ?4, ?5, NULL, ?6);",
                                params![new_id, ws, trimmed, now, now, hlc],
                            )?;
                            new_id
                        }
                    }
                };

                tx.execute(
                    r#"
                    INSERT INTO reference_tag (id, workspace_id, reference_id, tag_id, created_at, updated_at, deleted_at, hlc)
                    VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, ?7)
                    ON CONFLICT(reference_id, tag_id) DO UPDATE SET deleted_at = NULL;
                    "#,
                    params![generate_uuidv7(), ws, id, tag_id, now, now, hlc],
                )?;
            }
        }
        tx.commit()?;
        Ok(())
    })
}

pub fn bulk_remove_tag(db: &Db, item_ids: &[String], tag_name: &str) -> Result<(), AppError> {
    let trimmed = tag_name.trim();
    if trimmed.is_empty() || item_ids.is_empty() {
        return Ok(());
    }
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        for id in item_ids {
            tx.execute(
                r#"
                DELETE FROM reference_tag
                WHERE reference_id = ?1
                  AND tag_id IN (SELECT id FROM tag WHERE name = ?2);
                "#,
                params![id, trimmed],
            )?;
        }
        tx.commit()?;
        Ok(())
    })
}

pub fn get_items_for_export(
    db: &Db,
    workspace_id: &str,
    item_ids: Option<&[String]>,
    collection_id: Option<&str>,
) -> Result<Vec<(Reference, Vec<Creator>)>, AppError> {
    db.with_reader(|conn| {
        let (sql, params_vec): (String, Vec<Box<dyn rusqlite::ToSql>>) = match (item_ids, collection_id) {
            (Some(ids), _) if !ids.is_empty() => {
                let placeholders = ids.iter().map(|_| "?").collect::<Vec<_>>().join(",");
                let mut p: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();
                p.push(Box::new(workspace_id.to_string()));
                for id in ids {
                    p.push(Box::new(id.clone()));
                }
                (
                    format!(
                        "SELECT id, workspace_id, item_type, title, abstract, publication_title, date, volume, issue, pages, publisher, language, doi, isbn, arxiv_id, pmid, url, citation_key, extra_fields, status, created_at, updated_at, deleted_at, hlc FROM reference WHERE workspace_id = ?1 AND deleted_at IS NULL AND id IN ({placeholders}) ORDER BY created_at ASC"
                    ),
                    p,
                )
            }
            (_, Some(col_id)) if !col_id.is_empty() => (
                "SELECT r.id, r.workspace_id, r.item_type, r.title, r.abstract, r.publication_title, r.date, r.volume, r.issue, r.pages, r.publisher, r.language, r.doi, r.isbn, r.arxiv_id, r.pmid, r.url, r.citation_key, r.extra_fields, r.status, r.created_at, r.updated_at, r.deleted_at, r.hlc FROM reference r JOIN collection_item ci ON r.id = ci.reference_id WHERE r.workspace_id = ?1 AND ci.collection_id = ?2 AND r.deleted_at IS NULL ORDER BY r.created_at ASC".to_string(),
                vec![Box::new(workspace_id.to_string()), Box::new(col_id.to_string())],
            ),
            _ => (
                "SELECT id, workspace_id, item_type, title, abstract, publication_title, date, volume, issue, pages, publisher, language, doi, isbn, arxiv_id, pmid, url, citation_key, extra_fields, status, created_at, updated_at, deleted_at, hlc FROM reference WHERE workspace_id = ?1 AND deleted_at IS NULL ORDER BY created_at ASC".to_string(),
                vec![Box::new(workspace_id.to_string())],
            ),
        };

        let mut stmt = conn.prepare(&sql)?;
        let refs = {
            let slice: Vec<&dyn rusqlite::ToSql> = params_vec.iter().map(|b| &**b as &dyn rusqlite::ToSql).collect();
            let mut rows = stmt.query(slice.as_slice())?;
            let mut list = Vec::new();
            while let Some(row) = rows.next()? {
                list.push(map_reference_row(row)?);
            }
            list
        };

        let mut results = Vec::new();
        for reference in refs {
            let mut creator_stmt = conn.prepare(
                "SELECT id, workspace_id, reference_id, creator_type, first_name, last_name, literal_name, orcid, position, created_at, updated_at, deleted_at, hlc FROM creator WHERE reference_id = ?1 AND deleted_at IS NULL ORDER BY position ASC"
            )?;
            let c_rows = creator_stmt.query_map(params![reference.id], |row| {
                Ok(Creator {
                    id: row.get(0)?,
                    workspace_id: row.get(1)?,
                    reference_id: row.get(2)?,
                    creator_type: row.get(3)?,
                    first_name: row.get(4)?,
                    last_name: row.get(5)?,
                    literal_name: row.get(6)?,
                    orcid: row.get(7)?,
                    position: row.get(8)?,
                    created_at: row.get(9)?,
                    updated_at: row.get(10)?,
                    deleted_at: row.get(11)?,
                    hlc: row.get(12)?,
                })
            })?;
            let mut creators = Vec::new();
            for c in c_rows {
                creators.push(c?);
            }
            results.push((reference, creators));
        }

        Ok(results)
    })
}

fn map_reference_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<Reference> {
    Ok(Reference {
        id: row.get(0)?,
        workspace_id: row.get(1)?,
        item_type: row.get(2)?,
        title: row.get(3)?,
        abstract_text: row.get(4)?,
        publication_title: row.get(5)?,
        date: row.get(6)?,
        volume: row.get(7)?,
        issue: row.get(8)?,
        pages: row.get(9)?,
        publisher: row.get(10)?,
        language: row.get(11)?,
        doi: row.get(12)?,
        isbn: row.get(13)?,
        arxiv_id: row.get(14)?,
        pmid: row.get(15)?,
        url: row.get(16)?,
        citation_key: row.get(17)?,
        extra_fields: row.get(18)?,
        status: row.get(19)?,
        created_at: row.get(20)?,
        updated_at: row.get(21)?,
        deleted_at: row.get(22)?,
        hlc: row.get(23)?,
    })
}
