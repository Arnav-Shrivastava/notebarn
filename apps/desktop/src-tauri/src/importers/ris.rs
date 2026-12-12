// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::citation_key::generate_collision_safe_citation_key_with_cache;
use crate::error::AppError;
use crate::models::{
    generate_hlc, generate_uuidv7, now_rfc3339, Creator, ImportPreview, ImportReport, ItemType,
};
use rusqlite::{params, Connection};
use std::collections::{HashMap, HashSet};
use std::time::Instant;

#[derive(Debug, Clone, Default)]
pub struct ParsedRisRecord {
    pub ris_type: String,
    pub authors: Vec<String>,
    pub title: Option<String>,
    pub journal: Option<String>,
    pub year: Option<String>,
    pub volume: Option<String>,
    pub issue: Option<String>,
    pub start_page: Option<String>,
    pub end_page: Option<String>,
    pub publisher: Option<String>,
    pub doi: Option<String>,
    pub isbn: Option<String>,
    pub url: Option<String>,
    pub abstract_text: Option<String>,
    pub keywords: Vec<String>,
    pub notes: Vec<String>,
    pub extra_tags: HashMap<String, Vec<String>>,
}

pub struct RisImporter;

impl RisImporter {
    pub fn parse_ris(input: &str) -> (Vec<ParsedRisRecord>, Vec<String>) {
        let mut records = Vec::new();
        let mut warnings = Vec::new();

        let mut current_record = ParsedRisRecord::default();
        let mut in_record = false;

        for line in input.lines() {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }

            // RIS line format: "XX  - Value"
            if trimmed.len() >= 6 && trimmed.chars().nth(2) == Some(' ') && &trimmed[2..6] == "  - "
            {
                let tag = &trimmed[0..2].to_uppercase();
                let value = trimmed[6..].trim().to_string();

                match tag.as_str() {
                    "TY" => {
                        if in_record {
                            records.push(current_record);
                            current_record = ParsedRisRecord::default();
                        }
                        in_record = true;
                        current_record.ris_type = value;
                    }
                    "ER" => {
                        if in_record {
                            records.push(current_record);
                            current_record = ParsedRisRecord::default();
                            in_record = false;
                        }
                    }
                    "AU" | "A1" => current_record.authors.push(value),
                    "TI" | "T1" => current_record.title = Some(value),
                    "T2" | "JF" | "JO" | "JA" => current_record.journal = Some(value),
                    "PY" | "Y1" => {
                        // Extract 4 digit year from e.g. "2021///" or "2021/05/12"
                        let y = value
                            .chars()
                            .filter(|c| c.is_ascii_digit())
                            .take(4)
                            .collect::<String>();
                        if !y.is_empty() {
                            current_record.year = Some(y);
                        } else {
                            current_record.year = Some(value);
                        }
                    }
                    "VL" => current_record.volume = Some(value),
                    "IS" | "M1" => current_record.issue = Some(value),
                    "SP" => current_record.start_page = Some(value),
                    "EP" => current_record.end_page = Some(value),
                    "PB" => current_record.publisher = Some(value),
                    "DO" => current_record.doi = Some(value),
                    "SN" => current_record.isbn = Some(value),
                    "UR" | "L1" => current_record.url = Some(value),
                    "AB" | "N2" => current_record.abstract_text = Some(value),
                    "KW" => current_record.keywords.push(value),
                    "N1" => current_record.notes.push(value),
                    _ => {
                        current_record
                            .extra_tags
                            .entry(tag.to_string())
                            .or_default()
                            .push(value);
                    }
                }
            } else if in_record {
                // Continuation line or slightly malformed line
                warnings.push(format!(
                    "Non-standard RIS line ignored: {}",
                    trimmed.chars().take(40).collect::<String>()
                ));
            }
        }

        if in_record && (!current_record.ris_type.is_empty() || current_record.title.is_some()) {
            records.push(current_record);
        }

        (records, warnings)
    }

    pub fn map_ris_type_to_item_type(ris_type: &str) -> ItemType {
        match ris_type.to_uppercase().as_str() {
            "JOUR" => ItemType::JournalArticle,
            "BOOK" => ItemType::Book,
            "CHAP" => ItemType::BookChapter,
            "CONF" | "CPAPER" => ItemType::ConferencePaper,
            "THES" => ItemType::Thesis,
            "RPRT" => ItemType::Report,
            "DATA" => ItemType::Dataset,
            "PAT" => ItemType::Patent,
            "ELEC" | "WEBSITE" => ItemType::Webpage,
            "COMP" => ItemType::Software,
            "STAND" => ItemType::Standard,
            "VIDEO" | "MPCT" => ItemType::Video,
            "SOUND" | "AUDIO" => ItemType::Podcast,
            _ => ItemType::Other,
        }
    }

    pub fn preview(ris_content: &str) -> Result<ImportPreview, AppError> {
        let (records, warnings) = Self::parse_ris(ris_content);
        let total_items = records.len();
        let mut sample_titles = Vec::new();
        let mut creators_count = 0;
        let mut tags_count = 0;

        for r in &records {
            if let Some(ref t) = r.title {
                if sample_titles.len() < 5 {
                    sample_titles.push(t.clone());
                }
            }
            creators_count += r.authors.len();
            tags_count += r.keywords.len();
        }

        Ok(ImportPreview {
            format: "ris".to_string(),
            total_items,
            creators_count,
            collections_count: 0,
            tags_count,
            attachments_count: 0,
            notes_count: 0,
            sample_titles,
            warnings,
            unmapped_fields: Vec::new(),
        })
    }

    pub fn import(
        conn: &mut Connection,
        workspace_id: &str,
        ris_content: &str,
    ) -> Result<ImportReport, AppError> {
        let start_time = Instant::now();
        let (records, warnings) = Self::parse_ris(ris_content);

        // Load existing source records for idempotency
        let mut existing_source_keys: HashSet<String> = HashSet::new();
        {
            let mut stmt = conn.prepare(
                "SELECT source_key FROM source_record WHERE workspace_id = ?1 AND source_system = 'ris'",
            )?;
            let rows = stmt.query_map(params![workspace_id], |row| row.get::<_, String>(0))?;
            for k in rows.flatten() {
                existing_source_keys.insert(k);
            }
        }

        // Load existing citation keys
        let mut citation_suffixes: HashMap<String, usize> = HashMap::new();
        let mut existing_citation_keys: HashSet<String> = HashSet::new();
        {
            let mut stmt = conn.prepare(
                "SELECT citation_key FROM reference WHERE workspace_id = ?1 AND citation_key IS NOT NULL AND deleted_at IS NULL",
            )?;
            let rows = stmt.query_map(params![workspace_id], |row| row.get::<_, String>(0))?;
            for k in rows.flatten() {
                existing_citation_keys.insert(k);
            }
        }

        // Load existing tags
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

        let total_found = records.len();
        let mut imported_items = 0;
        let mut skipped_items = 0;
        let mut imported_creators = 0;
        let mut imported_tags = 0;
        let mut imported_notes = 0;

        let tx = conn.transaction()?;

        for record in records {
            let source_key = record
                .doi
                .clone()
                .or_else(|| record.title.clone())
                .unwrap_or_else(generate_uuidv7);

            // Check idempotency
            if existing_source_keys.contains(&source_key) {
                skipped_items += 1;
                continue;
            }

            let item_type = Self::map_ris_type_to_item_type(&record.ris_type);
            let title = record
                .title
                .unwrap_or_else(|| "Untitled RIS Record".to_string());
            let pages = match (&record.start_page, &record.end_page) {
                (Some(sp), Some(ep)) => Some(format!("{sp}-{ep}")),
                (Some(sp), None) => Some(sp.clone()),
                (None, Some(ep)) => Some(ep.clone()),
                (None, None) => None,
            };

            let ref_uuid = generate_uuidv7();
            let now = now_rfc3339();
            let hlc = generate_hlc("node0");

            // Creators
            let mut model_creators = Vec::new();
            for (idx, author_raw) in record.authors.iter().enumerate() {
                let parts: Vec<&str> = author_raw.splitn(2, ',').collect();
                let (first, last) = if parts.len() == 2 {
                    (
                        Some(parts[1].trim().to_string()),
                        Some(parts[0].trim().to_string()),
                    )
                } else {
                    (None, Some(author_raw.trim().to_string()))
                };

                model_creators.push(Creator {
                    id: generate_uuidv7(),
                    workspace_id: workspace_id.to_string(),
                    reference_id: ref_uuid.clone(),
                    creator_type: "author".to_string(),
                    first_name: first,
                    last_name: last,
                    literal_name: None,
                    orcid: None,
                    position: idx as i32,
                    created_at: now.clone(),
                    updated_at: now.clone(),
                    deleted_at: None,
                    hlc: hlc.clone(),
                });
            }

            // Citation key
            let citation_key = generate_collision_safe_citation_key_with_cache(
                "authorYYYYtitleword",
                &model_creators,
                record.year.as_deref(),
                &title,
                &mut existing_citation_keys,
                &mut citation_suffixes,
            );

            // Build extra_fields JSON
            let mut extra_obj = serde_json::Map::new();
            for (k, vals) in &record.extra_tags {
                extra_obj.insert(k.clone(), serde_json::Value::String(vals.join("; ")));
            }
            extra_obj.insert(
                "_ris_type".to_string(),
                serde_json::Value::String(record.ris_type),
            );
            let extra_fields_json = serde_json::to_string(&extra_obj).unwrap_or_default();

            tx.execute(
                r#"INSERT INTO reference (
                    id, workspace_id, item_type, title, abstract, publication_title,
                    date, volume, issue, pages, publisher, language, doi, isbn,
                    arxiv_id, pmid, url, citation_key, extra_fields, status,
                    created_at, updated_at, deleted_at, hlc
                ) VALUES (
                    ?1, ?2, ?3, ?4, ?5, ?6,
                    ?7, ?8, ?9, ?10, ?11, NULL, ?12, ?13,
                    NULL, NULL, ?14, ?15, ?16, 'to_read',
                    ?17, ?18, NULL, ?19
                )"#,
                params![
                    ref_uuid,
                    workspace_id,
                    item_type.as_str(),
                    title,
                    record.abstract_text,
                    record.journal,
                    record.year,
                    record.volume,
                    record.issue,
                    pages,
                    record.publisher,
                    record.doi,
                    record.isbn,
                    record.url,
                    citation_key,
                    extra_fields_json,
                    now,
                    now,
                    hlc
                ],
            )?;

            // Insert creators
            for c in model_creators {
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

            // Insert canonical identifier
            if let Some(ref d) = record.doi {
                let norm = d.trim().to_lowercase();
                if !norm.is_empty() {
                    tx.execute(
                        "INSERT OR IGNORE INTO reference_identifier (id, workspace_id, reference_id, identifier_type, value, normalized_value, is_canonical, created_at, updated_at, deleted_at, hlc) VALUES (?1, ?2, ?3, 'doi', ?4, ?5, 1, ?6, ?7, NULL, ?8)",
                        params![generate_uuidv7(), workspace_id, ref_uuid, d, norm, now, now, hlc],
                    )?;
                }
            }

            // Tags
            for kw in record.keywords {
                let clean = kw.trim();
                if clean.is_empty() {
                    continue;
                }
                let lower = clean.to_lowercase();
                let tag_uuid = if let Some(existing_uuid) = existing_tags.get(&lower) {
                    existing_uuid.clone()
                } else {
                    let new_uuid = generate_uuidv7();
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
                    params![generate_uuidv7(), workspace_id, ref_uuid, tag_uuid, now, now, hlc],
                )?;
            }

            // Notes
            for note in record.notes {
                let note_uuid = generate_uuidv7();
                tx.execute(
                    "INSERT INTO reference_note (id, workspace_id, reference_id, title, content, created_at, updated_at, deleted_at, hlc) VALUES (?1, ?2, ?3, 'Note', ?4, ?5, ?6, NULL, ?7)",
                    params![note_uuid, workspace_id, ref_uuid, note, now, now, hlc],
                )?;
                imported_notes += 1;
            }

            // Record source_record for idempotency
            tx.execute(
                "INSERT INTO source_record (id, workspace_id, source_system, source_key, entity_type, entity_id, content_hash, imported_at, updated_at, hlc) VALUES (?1, ?2, 'ris', ?3, 'reference', ?4, NULL, ?5, ?6, ?7)",
                params![generate_uuidv7(), workspace_id, source_key, ref_uuid, now, now, hlc],
            )?;

            imported_items += 1;
        }

        // Summary report note
        let report_note_id = generate_uuidv7();
        let now = now_rfc3339();
        let hlc = generate_hlc("node0");
        let duration = start_time.elapsed();

        tx.execute(
            "INSERT INTO page (id, workspace_id, parent_page_id, title, icon, is_favorite, position, created_at, updated_at, deleted_at, hlc) VALUES (?1, ?2, NULL, ?3, 'clipboard-check', 0, 0.0, ?4, ?5, NULL, ?6)",
            params![
                report_note_id,
                workspace_id,
                format!("Import Report — RIS ({})", &now[0..10]),
                now,
                now,
                hlc
            ],
        )?;

        tx.commit()?;

        Ok(ImportReport {
            format: "ris".to_string(),
            total_found,
            imported_items,
            skipped_items,
            imported_creators,
            imported_collections: 0,
            imported_tags,
            imported_attachments: 0,
            imported_notes,
            imported_annotations: 0,
            warnings,
            unmapped_fields: Vec::new(),
            report_note_id: Some(report_note_id),
            duration_ms: duration.as_millis() as u64,
        })
    }
}
