// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::error::AppError;
use crate::identifiers::{parse_identifier, IdentifierKind};
use crate::models::{generate_hlc, generate_uuidv7, now_rfc3339, ImportPreview, ImportReport};
use rusqlite::{params, Connection};
use std::collections::HashSet;
use std::time::Instant;

pub struct DoiListImporter;

impl DoiListImporter {
    pub fn extract_dois(input: &str) -> Vec<String> {
        let mut dois = Vec::new();
        let mut seen = HashSet::new();

        for line in input.lines() {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }

            for part in trimmed.split([',', ';', '\t']) {
                let candidate = part.trim().trim_matches(|c| c == '"' || c == '\'');
                if let Some(parsed) = parse_identifier(candidate) {
                    if parsed.kind == IdentifierKind::Doi && !seen.contains(&parsed.normalized) {
                        seen.insert(parsed.normalized.clone());
                        dois.push(parsed.raw);
                    }
                }
            }
        }

        dois
    }

    pub fn preview(input: &str) -> Result<ImportPreview, AppError> {
        let dois = Self::extract_dois(input);
        let total_items = dois.len();
        let sample_titles = dois.iter().take(5).map(|d| format!("DOI: {d}")).collect();

        Ok(ImportPreview {
            format: "doi-list".to_string(),
            total_items,
            creators_count: 0,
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
        let dois = Self::extract_dois(input);

        let mut existing_dois: HashSet<String> = HashSet::new();
        {
            let mut stmt = conn.prepare(
                "SELECT normalized_value FROM reference_identifier WHERE workspace_id = ?1 AND identifier_type = 'doi'",
            )?;
            let rows = stmt.query_map(params![workspace_id], |row| row.get::<_, String>(0))?;
            for d in rows.flatten() {
                existing_dois.insert(d);
            }
        }

        let total_found = dois.len();
        let mut imported_items = 0;
        let mut skipped_items = 0;

        let tx = conn.transaction()?;

        for raw_doi in dois {
            let norm = raw_doi.trim().to_lowercase();
            if existing_dois.contains(&norm) {
                skipped_items += 1;
                continue;
            }

            let ref_uuid = generate_uuidv7();
            let now = now_rfc3339();
            let hlc = generate_hlc("node0");
            let title = format!("DOI: {raw_doi}");

            tx.execute(
                r#"INSERT INTO reference (
                    id, workspace_id, item_type, title, abstract, publication_title,
                    date, volume, issue, pages, publisher, language, doi, isbn,
                    arxiv_id, pmid, url, citation_key, extra_fields, status,
                    created_at, updated_at, deleted_at, hlc
                ) VALUES (
                    ?1, ?2, 'journalArticle', ?3, NULL, NULL,
                    NULL, NULL, NULL, NULL, NULL, NULL, ?4, NULL,
                    NULL, NULL, NULL, NULL, '{}', 'to_read',
                    ?5, ?6, NULL, ?7
                )"#,
                params![ref_uuid, workspace_id, title, raw_doi, now, now, hlc],
            )?;

            tx.execute(
                "INSERT INTO reference_identifier (id, workspace_id, reference_id, identifier_type, value, normalized_value, is_canonical, created_at, updated_at, deleted_at, hlc) VALUES (?1, ?2, ?3, 'doi', ?4, ?5, 1, ?6, ?7, NULL, ?8)",
                params![generate_uuidv7(), workspace_id, ref_uuid, raw_doi, norm, now, now, hlc],
            )?;

            tx.execute(
                "INSERT INTO metadata_queue (id, workspace_id, reference_id, raw_input, identifier_type, identifier_value, status, attempts, max_attempts, next_retry_at, last_error, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, 'doi', ?5, 'pending', 0, 5, ?6, NULL, ?7, ?8)",
                params![generate_uuidv7(), workspace_id, ref_uuid, raw_doi, norm, now, now, now],
            )?;

            tx.execute(
                "INSERT INTO source_record (id, workspace_id, source_system, source_key, entity_type, entity_id, content_hash, imported_at, updated_at, hlc) VALUES (?1, ?2, 'doi-list', ?3, 'reference', ?4, NULL, ?5, ?6, ?7)",
                params![generate_uuidv7(), workspace_id, norm, ref_uuid, now, now, hlc],
            )?;

            existing_dois.insert(norm);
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
                format!("Import Report — DOI List ({})", &now[0..10]),
                now,
                now,
                hlc
            ],
        )?;

        tx.commit()?;

        Ok(ImportReport {
            format: "doi-list".to_string(),
            total_found,
            imported_items,
            skipped_items,
            imported_creators: 0,
            imported_collections: 0,
            imported_tags: 0,
            imported_attachments: 0,
            imported_notes: 0,
            imported_annotations: 0,
            warnings: Vec::new(),
            unmapped_fields: Vec::new(),
            report_note_id: Some(report_note_id),
            duration_ms: duration.as_millis() as u64,
        })
    }
}
