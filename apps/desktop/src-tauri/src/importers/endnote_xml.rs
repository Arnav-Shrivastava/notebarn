// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::citation_key::generate_collision_safe_citation_key_with_cache;
use crate::error::AppError;
use crate::models::{
    generate_hlc, generate_uuidv7, now_rfc3339, Creator, ImportPreview, ImportReport, ItemType,
};
use quick_xml::events::Event;
use quick_xml::reader::Reader;
use rusqlite::{params, Connection};
use std::collections::{HashMap, HashSet};
use std::time::Instant;

#[derive(Debug, Clone, Default)]
pub struct EndNoteRecord {
    pub ref_type: String,
    pub title: Option<String>,
    pub journal: Option<String>,
    pub authors: Vec<String>,
    pub year: Option<String>,
    pub volume: Option<String>,
    pub issue: Option<String>,
    pub pages: Option<String>,
    pub publisher: Option<String>,
    pub doi: Option<String>,
    pub isbn: Option<String>,
    pub url: Option<String>,
    pub abstract_text: Option<String>,
    pub keywords: Vec<String>,
}

pub struct EndNoteXmlImporter;

impl EndNoteXmlImporter {
    pub fn parse_xml(xml_content: &str) -> (Vec<EndNoteRecord>, Vec<String>) {
        let mut records = Vec::new();
        let mut warnings = Vec::new();

        let mut reader = Reader::from_str(xml_content);
        reader.config_mut().trim_text(true);

        let mut in_record = false;
        let mut current_record = EndNoteRecord::default();
        let mut current_tag = String::new();
        let mut tag_stack: Vec<String> = Vec::new();

        let mut buf = Vec::new();

        loop {
            match reader.read_event_into(&mut buf) {
                Ok(Event::Start(ref e)) => {
                    let name = e.name().as_ref().to_lowercase();
                    if name == "record" {
                        in_record = true;
                        current_record = EndNoteRecord::default();
                    }
                    tag_stack.push(name.clone());
                    current_tag = name;
                }
                Ok(Event::End(ref e)) => {
                    let name = e.name().as_ref().to_lowercase();
                    if name == "record" && in_record {
                        records.push(current_record);
                        current_record = EndNoteRecord::default();
                        in_record = false;
                    }
                    tag_stack.pop();
                    current_tag = tag_stack.last().cloned().unwrap_or_default();
                }
                Ok(Event::Text(ref e)) => {
                    if in_record {
                        let text = e.as_ref().to_string();
                        let trimmed = text.trim().to_string();
                        if !trimmed.is_empty() {
                            match current_tag.as_str() {
                                "ref-type" => current_record.ref_type = trimmed,
                                "title" => {
                                    if current_record.title.is_none() {
                                        current_record.title = Some(trimmed);
                                    }
                                }
                                "secondary-title" => current_record.journal = Some(trimmed),
                                "author" => current_record.authors.push(trimmed),
                                "year" => current_record.year = Some(trimmed),
                                "volume" => current_record.volume = Some(trimmed),
                                "number" => current_record.issue = Some(trimmed),
                                "pages" => current_record.pages = Some(trimmed),
                                "publisher" => current_record.publisher = Some(trimmed),
                                "electronic-resource-num" => current_record.doi = Some(trimmed),
                                "isbn" => current_record.isbn = Some(trimmed),
                                "url" => current_record.url = Some(trimmed),
                                "abstract" => current_record.abstract_text = Some(trimmed),
                                "keyword" => current_record.keywords.push(trimmed),
                                _ => {}
                            }
                        }
                    }
                }
                Ok(Event::Eof) => break,
                Err(e) => {
                    warnings.push(format!("XML parser warning: {e}"));
                    break;
                }
                _ => {}
            }
            buf.clear();
        }

        (records, warnings)
    }

    pub fn map_ref_type(ref_type: &str) -> ItemType {
        match ref_type.to_lowercase().as_str() {
            "journal article" | "17" => ItemType::JournalArticle,
            "book" | "6" => ItemType::Book,
            "book section" | "chapter" | "5" => ItemType::BookChapter,
            "conference proceedings" | "conference paper" | "10" | "47" => {
                ItemType::ConferencePaper
            }
            "thesis" | "32" => ItemType::Thesis,
            "report" | "27" => ItemType::Report,
            "electronic article" | "web page" | "12" => ItemType::Webpage,
            "dataset" => ItemType::Dataset,
            "patent" | "25" => ItemType::Patent,
            _ => ItemType::Other,
        }
    }

    pub fn preview(xml_content: &str) -> Result<ImportPreview, AppError> {
        let (records, warnings) = Self::parse_xml(xml_content);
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
            format: "endnote-xml".to_string(),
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
        xml_content: &str,
    ) -> Result<ImportReport, AppError> {
        let start_time = Instant::now();
        let (records, warnings) = Self::parse_xml(xml_content);

        let mut existing_source_keys: HashSet<String> = HashSet::new();
        {
            let mut stmt = conn.prepare(
                "SELECT source_key FROM source_record WHERE workspace_id = ?1 AND source_system = 'endnote'",
            )?;
            let rows = stmt.query_map(params![workspace_id], |row| row.get::<_, String>(0))?;
            for k in rows.flatten() {
                existing_source_keys.insert(k);
            }
        }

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

        let tx = conn.transaction()?;

        for record in records {
            let source_key = record
                .doi
                .clone()
                .or_else(|| record.title.clone())
                .unwrap_or_else(generate_uuidv7);

            if existing_source_keys.contains(&source_key) {
                skipped_items += 1;
                continue;
            }

            let item_type = Self::map_ref_type(&record.ref_type);
            let title = record
                .title
                .unwrap_or_else(|| "Untitled EndNote Record".to_string());
            let ref_uuid = generate_uuidv7();
            let now = now_rfc3339();
            let hlc = generate_hlc("node0");

            let mut model_creators = Vec::new();
            for (idx, a) in record.authors.iter().enumerate() {
                let parts: Vec<&str> = a.splitn(2, ',').collect();
                let (first, last) = if parts.len() == 2 {
                    (
                        Some(parts[1].trim().to_string()),
                        Some(parts[0].trim().to_string()),
                    )
                } else {
                    (None, Some(a.trim().to_string()))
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

            let citation_key = generate_collision_safe_citation_key_with_cache(
                "authorYYYYtitleword",
                &model_creators,
                record.year.as_deref(),
                &title,
                &mut existing_citation_keys,
                &mut citation_suffixes,
            );

            let mut extra_obj = serde_json::Map::new();
            extra_obj.insert(
                "_endnote_ref_type".to_string(),
                serde_json::Value::String(record.ref_type),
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
                    record.pages,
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

            if let Some(ref d) = record.doi {
                let norm = d.trim().to_lowercase();
                if !norm.is_empty() {
                    tx.execute(
                        "INSERT OR IGNORE INTO reference_identifier (id, workspace_id, reference_id, identifier_type, value, normalized_value, is_canonical, created_at, updated_at, deleted_at, hlc) VALUES (?1, ?2, ?3, 'doi', ?4, ?5, 1, ?6, ?7, NULL, ?8)",
                        params![generate_uuidv7(), workspace_id, ref_uuid, d, norm, now, now, hlc],
                    )?;
                }
            }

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

            tx.execute(
                "INSERT INTO source_record (id, workspace_id, source_system, source_key, entity_type, entity_id, content_hash, imported_at, updated_at, hlc) VALUES (?1, ?2, 'endnote', ?3, 'reference', ?4, NULL, ?5, ?6, ?7)",
                params![generate_uuidv7(), workspace_id, source_key, ref_uuid, now, now, hlc],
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
                format!("Import Report — EndNote XML ({})", &now[0..10]),
                now,
                now,
                hlc
            ],
        )?;

        tx.commit()?;

        Ok(ImportReport {
            format: "endnote-xml".to_string(),
            total_found,
            imported_items,
            skipped_items,
            imported_creators,
            imported_collections: 0,
            imported_tags,
            imported_attachments: 0,
            imported_notes: 0,
            imported_annotations: 0,
            warnings,
            unmapped_fields: Vec::new(),
            report_note_id: Some(report_note_id),
            duration_ms: duration.as_millis() as u64,
        })
    }
}
