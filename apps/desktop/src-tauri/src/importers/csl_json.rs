// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::csl::mapping::csl_to_reference;
use crate::csl::model::CslItem;
use crate::error::AppError;
use crate::models::{generate_hlc, generate_uuidv7, now_rfc3339, ImportPreview, ImportReport};
use rusqlite::{params, Connection};
use std::collections::{HashMap, HashSet};
use std::time::Instant;

pub struct CslJsonImporter;

impl CslJsonImporter {
    pub fn parse_csl(input: &str) -> Result<Vec<CslItem>, AppError> {
        let trimmed = input.trim();
        if trimmed.starts_with('[') {
            serde_json::from_str::<Vec<CslItem>>(trimmed)
                .map_err(|e| AppError::Validation(format!("Failed to parse CSL-JSON array: {e}")))
        } else if trimmed.starts_with('{') {
            let single = serde_json::from_str::<CslItem>(trimmed).map_err(|e| {
                AppError::Validation(format!("Failed to parse CSL-JSON object: {e}"))
            })?;
            Ok(vec![single])
        } else {
            Err(AppError::Validation("Input is not valid JSON".to_string()))
        }
    }

    pub fn preview(input: &str) -> Result<ImportPreview, AppError> {
        let items = Self::parse_csl(input)?;
        let total_items = items.len();
        let mut sample_titles = Vec::new();
        let mut creators_count = 0;

        for item in &items {
            if let Some(ref t) = item.title {
                if sample_titles.len() < 5 {
                    sample_titles.push(t.clone());
                }
            }
            if let Some(ref authors) = item.author {
                creators_count += authors.len();
            }
            if let Some(ref editors) = item.editor {
                creators_count += editors.len();
            }
        }

        Ok(ImportPreview {
            format: "csl-json".to_string(),
            total_items,
            creators_count,
            collections_count: 0,
            tags_count: 0,
            attachments_count: 0,
            notes_count: 0,
            sample_titles,
            warnings: Vec::new(),
            unmapped_fields: Vec::new(),
        })
    }

    pub fn import(
        conn: &mut Connection,
        workspace_id: &str,
        input: &str,
    ) -> Result<ImportReport, AppError> {
        let start_time = Instant::now();
        let items = Self::parse_csl(input)?;

        let mut existing_source_keys: HashSet<String> = HashSet::new();
        {
            let mut stmt = conn.prepare(
                "SELECT source_key FROM source_record WHERE workspace_id = ?1 AND source_system = 'csl-json'",
            )?;
            let rows = stmt.query_map(params![workspace_id], |row| row.get::<_, String>(0))?;
            for k in rows.flatten() {
                existing_source_keys.insert(k);
            }
        }

        let mut existing_tags: HashMap<String, String> = HashMap::new();
        {
            let mut stmt = conn.prepare("SELECT name, id FROM tag WHERE workspace_id = ?1")?;
            let rows = stmt.query_map(params![workspace_id], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })?;
            for r in rows.flatten() {
                existing_tags.insert(r.0.to_lowercase(), r.1);
            }
        }

        let total_found = items.len();
        let mut imported_items = 0;
        let mut skipped_items = 0;
        let mut imported_creators = 0;
        let mut imported_tags = 0;
        let mut imported_notes = 0;

        let tx = conn.transaction()?;

        for item in items {
            let source_key = item.id.clone();
            if existing_source_keys.contains(&source_key) {
                skipped_items += 1;
                continue;
            }

            let (reference, creators, identifiers, tags, notes) =
                csl_to_reference(&item, workspace_id);

            tx.execute(
                r#"INSERT INTO reference (
                    id, workspace_id, item_type, title, abstract, publication_title,
                    date, volume, issue, pages, publisher, language, doi, isbn,
                    arxiv_id, pmid, url, citation_key, extra_fields, status,
                    created_at, updated_at, deleted_at, hlc
                ) VALUES (
                    ?1, ?2, ?3, ?4, ?5, ?6,
                    ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14,
                    ?15, ?16, ?17, ?18, ?19, ?20,
                    ?21, ?22, ?23, ?24
                )"#,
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
                    reference.hlc
                ],
            )?;

            for c in creators {
                tx.execute(
                    "INSERT INTO creator (id, workspace_id, reference_id, creator_type, first_name, last_name, literal_name, orcid, position, created_at, updated_at, deleted_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
                    params![
                        c.id, c.workspace_id, c.reference_id, c.creator_type,
                        c.first_name, c.last_name, c.literal_name, c.orcid,
                        c.position, c.created_at, c.updated_at, c.deleted_at, c.hlc
                    ],
                )?;
                imported_creators += 1;
            }

            for ident in identifiers {
                tx.execute(
                    "INSERT OR IGNORE INTO reference_identifier (id, workspace_id, reference_id, identifier_type, value, normalized_value, is_canonical, created_at, updated_at, deleted_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, NULL, ?10)",
                    params![
                        ident.id, ident.workspace_id, ident.reference_id, ident.identifier_type,
                        ident.value, ident.normalized_value, ident.is_canonical,
                        ident.created_at, ident.updated_at, ident.hlc
                    ],
                )?;
            }

            for tag_name in tags {
                let clean = tag_name.trim();
                if clean.is_empty() {
                    continue;
                }
                let lower = clean.to_lowercase();
                let tag_uuid = if let Some(existing_uuid) = existing_tags.get(&lower) {
                    existing_uuid.clone()
                } else {
                    let new_uuid = generate_uuidv7();
                    let now = now_rfc3339();
                    let hlc = generate_hlc("node0");
                    tx.execute(
                        "INSERT INTO tag (id, workspace_id, name, color, created_at, updated_at, hlc) VALUES (?1, ?2, ?3, NULL, ?4, ?5, ?6)",
                        params![new_uuid, workspace_id, clean, now, now, hlc],
                    )?;
                    existing_tags.insert(lower, new_uuid.clone());
                    imported_tags += 1;
                    new_uuid
                };

                tx.execute(
                    "INSERT OR IGNORE INTO reference_tag (id, workspace_id, reference_id, tag_id, created_at, updated_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                    params![generate_uuidv7(), workspace_id, reference.id, tag_uuid, reference.created_at, reference.updated_at, reference.hlc],
                )?;
            }

            for note in notes {
                tx.execute(
                    "INSERT INTO reference_note (id, workspace_id, reference_id, title, content, created_at, updated_at, deleted_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL, ?8)",
                    params![note.id, note.workspace_id, note.reference_id, note.title, note.content, note.created_at, note.updated_at, note.hlc],
                )?;
                imported_notes += 1;
            }

            tx.execute(
                "INSERT INTO source_record (id, workspace_id, source_system, source_key, entity_type, entity_id, content_hash, imported_at, updated_at, hlc) VALUES (?1, ?2, 'csl-json', ?3, 'reference', ?4, NULL, ?5, ?6, ?7)",
                params![generate_uuidv7(), workspace_id, source_key, reference.id, reference.created_at, reference.updated_at, reference.hlc],
            )?;

            imported_items += 1;
        }

        let report_note_id = generate_uuidv7();
        let now = now_rfc3339();
        let hlc = generate_hlc("node0");
        let duration = start_time.elapsed();

        tx.execute(
            "INSERT INTO page (id, workspace_id, parent_page_id, title, icon, is_favorite, position, created_at, updated_at, deleted_at, hlc) VALUES (?1, ?2, NULL, ?3, 'clipboard-check', 0, 0.0, ?4, ?5, NULL, ?6)",
            params![
                report_note_id,
                workspace_id,
                format!("Import Report — CSL-JSON ({})", &now[0..10]),
                now,
                now,
                hlc
            ],
        )?;

        tx.commit()?;

        Ok(ImportReport {
            format: "csl-json".to_string(),
            total_found,
            imported_items,
            skipped_items,
            imported_creators,
            imported_collections: 0,
            imported_tags,
            imported_attachments: 0,
            imported_notes,
            imported_annotations: 0,
            warnings: Vec::new(),
            unmapped_fields: Vec::new(),
            report_note_id: Some(report_note_id),
            duration_ms: duration.as_millis() as u64,
        })
    }
}
