// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::citation_key::generate_collision_safe_citation_key_with_cache;
use crate::error::AppError;
use crate::importers::latex;
use crate::models::{
    generate_hlc, generate_uuidv7, now_rfc3339, Creator, ImportPreview, ImportReport, ItemType,
};
use rusqlite::{params, Connection};
use std::collections::{HashMap, HashSet};
use std::time::Instant;

#[derive(Debug, Clone)]
pub struct ParsedBibEntry {
    pub entry_type: String,
    pub citation_key: String,
    pub fields: HashMap<String, String>,
}

pub struct BibtexImporter;

impl BibtexImporter {
    pub fn parse_bibtex(input: &str) -> (Vec<ParsedBibEntry>, Vec<String>) {
        let mut entries = Vec::new();
        let mut warnings = Vec::new();

        let chars: Vec<char> = input.chars().collect();
        let len = chars.len();
        let mut i = 0;

        while i < len {
            // Find '@'
            while i < len && chars[i] != '@' {
                i += 1;
            }
            if i >= len {
                break;
            }

            i += 1; // skip '@'
            let mut type_start = i;
            while type_start < len && chars[type_start].is_whitespace() {
                type_start += 1;
            }
            let mut type_end = type_start;
            while type_end < len && (chars[type_end].is_alphanumeric() || chars[type_end] == '-') {
                type_end += 1;
            }
            let entry_type = chars[type_start..type_end]
                .iter()
                .collect::<String>()
                .to_lowercase();

            if entry_type.is_empty() || entry_type == "comment" || entry_type == "preamble" {
                i = type_end;
                continue;
            }

            // Find opening brace '{' or '('
            while type_end < len && chars[type_end] != '{' && chars[type_end] != '(' {
                type_end += 1;
            }
            if type_end >= len {
                warnings.push(format!(
                    "Malformed BibTeX entry @{entry_type}: missing opening delimiter"
                ));
                break;
            }
            let open_delim = chars[type_end];
            let close_delim = if open_delim == '{' { '}' } else { ')' };
            i = type_end + 1;

            // Find citation key (up to comma)
            let mut key_start = i;
            while key_start < len && chars[key_start].is_whitespace() {
                key_start += 1;
            }
            let mut key_end = key_start;
            while key_end < len && chars[key_end] != ',' && chars[key_end] != close_delim {
                key_end += 1;
            }
            let citation_key = chars[key_start..key_end]
                .iter()
                .collect::<String>()
                .trim()
                .to_string();

            if citation_key.is_empty() {
                warnings.push(format!(
                    "BibTeX entry @{entry_type} has missing citation key"
                ));
            }

            if key_end < len && chars[key_end] == ',' {
                i = key_end + 1;
            } else {
                i = key_end;
            }

            let mut fields = HashMap::new();
            let brace_depth = 1;

            // Parse key-value pairs
            while i < len && brace_depth > 0 {
                // skip whitespace and commas
                while i < len && (chars[i].is_whitespace() || chars[i] == ',') {
                    i += 1;
                }
                if i >= len || chars[i] == close_delim {
                    if i < len && chars[i] == close_delim {
                        i += 1;
                    }
                    break;
                }

                // Field name
                let field_start = i;
                while i < len && (chars[i].is_alphanumeric() || chars[i] == '_' || chars[i] == '-')
                {
                    i += 1;
                }
                let field_name = chars[field_start..i]
                    .iter()
                    .collect::<String>()
                    .to_lowercase()
                    .trim()
                    .to_string();

                // Skip to '='
                while i < len && chars[i] != '=' && chars[i] != close_delim {
                    i += 1;
                }
                if i >= len || chars[i] == close_delim {
                    break;
                }
                i += 1; // skip '='

                // Skip whitespace
                while i < len && chars[i].is_whitespace() {
                    i += 1;
                }
                if i >= len {
                    break;
                }

                // Read value: enclosed in { ... } or " ... " or raw number
                let val_str = if chars[i] == '{' {
                    let mut depth = 1;
                    i += 1;
                    let val_start = i;
                    while i < len && depth > 0 {
                        if chars[i] == '{' {
                            depth += 1;
                        } else if chars[i] == '}' {
                            depth -= 1;
                        }
                        if depth > 0 {
                            i += 1;
                        }
                    }
                    let res: String = chars[val_start..i].iter().collect();
                    if i < len && chars[i] == '}' {
                        i += 1;
                    }
                    res
                } else if chars[i] == '"' {
                    i += 1;
                    let val_start = i;
                    while i < len && chars[i] != '"' {
                        if chars[i] == '\\' && i + 1 < len {
                            i += 2;
                        } else {
                            i += 1;
                        }
                    }
                    let res: String = chars[val_start..i].iter().collect();
                    if i < len && chars[i] == '"' {
                        i += 1;
                    }
                    res
                } else {
                    let val_start = i;
                    while i < len && chars[i] != ',' && chars[i] != close_delim {
                        i += 1;
                    }
                    chars[val_start..i].iter().collect()
                };

                if !field_name.is_empty() {
                    let cleaned = val_str
                        .trim()
                        .replace(['\n', '\r'], " ")
                        .split_whitespace()
                        .collect::<Vec<_>>()
                        .join(" ");
                    fields.insert(field_name, cleaned);
                }
            }

            Self::read_latex(&mut fields);
            entries.push(ParsedBibEntry {
                entry_type,
                citation_key,
                fields,
            });
        }

        (entries, warnings)
    }

    /// Turns the LaTeX in each field into the text it stands for. Pages stay as written (the
    /// citation formatter reads `377--387`), and name lists keep their braces for `parse_authors`.
    fn read_latex(fields: &mut HashMap<String, String>) {
        for (key, value) in fields.iter_mut() {
            *value = match key.as_str() {
                "pages" | "file" => continue,
                "author" | "editor" => latex::names(value),
                "url" | "doi" | "eprint" | "arxivid" | "isbn" | "issn" => latex::address(value),
                _ => latex::text(value),
            };
        }
    }

    pub fn map_bib_type_to_item_type(bib_type: &str) -> ItemType {
        match bib_type.to_lowercase().as_str() {
            "article" => ItemType::JournalArticle,
            "book" | "booklet" => ItemType::Book,
            "inbook" | "incollection" => ItemType::BookChapter,
            "inproceedings" | "conference" | "proceedings" => ItemType::ConferencePaper,
            "phdthesis" | "mastersthesis" | "thesis" => ItemType::Thesis,
            "techreport" | "report" => ItemType::Report,
            "misc" | "online" => ItemType::Webpage,
            "dataset" => ItemType::Dataset,
            "patent" => ItemType::Patent,
            "software" => ItemType::Software,
            "standard" => ItemType::Standard,
            _ => ItemType::Other,
        }
    }

    pub fn parse_authors(
        author_str: &str,
    ) -> Vec<(Option<String>, Option<String>, Option<String>)> {
        // Returns list of (firstName, lastName, literalName)
        let mut authors = Vec::new();
        for piece in author_str.split(" and ") {
            let trimmed = piece.trim();
            if trimmed.is_empty() {
                continue;
            }

            // Check if corporate author enclosed in braces: {World Health Organization}
            if trimmed.starts_with('{') && trimmed.ends_with('}') {
                let name = trimmed.trim_matches(|c| c == '{' || c == '}').trim();
                authors.push((None, None, Some(name.to_string())));
                continue;
            }

            if trimmed.contains(',') {
                let parts: Vec<&str> = trimmed.splitn(2, ',').collect();
                let last = parts[0].trim().replace(['{', '}'], "");
                let first = parts[1].trim().replace(['{', '}'], "");
                authors.push((Some(first), Some(last), None));
            } else {
                let parts: Vec<&str> = trimmed.split_whitespace().collect();
                if parts.len() == 1 {
                    let last = parts[0].replace(['{', '}'], "");
                    authors.push((None, Some(last), None));
                } else {
                    let last = parts.last().unwrap().replace(['{', '}'], "");
                    let first = parts[..parts.len() - 1].join(" ").replace(['{', '}'], "");
                    authors.push((Some(first), Some(last), None));
                }
            }
        }
        authors
    }

    pub fn preview(bib_content: &str) -> Result<ImportPreview, AppError> {
        let (entries, warnings) = Self::parse_bibtex(bib_content);
        let total_items = entries.len();
        let mut sample_titles = Vec::new();
        let mut creators_count = 0;
        let mut tags_count = 0;

        for e in &entries {
            if let Some(t) = e.fields.get("title") {
                if sample_titles.len() < 5 {
                    sample_titles.push(t.clone());
                }
            }
            if let Some(a) = e.fields.get("author") {
                creators_count += Self::parse_authors(a).len();
            }
            if let Some(kw) = e.fields.get("keywords") {
                tags_count += kw
                    .split([',', ';'])
                    .filter(|s| !s.trim().is_empty())
                    .count();
            }
        }

        Ok(ImportPreview {
            format: "bibtex".to_string(),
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
        bib_content: &str,
    ) -> Result<ImportReport, AppError> {
        let start_time = Instant::now();
        let (entries, warnings) = Self::parse_bibtex(bib_content);

        // Load existing source records for idempotency (citation_key or doi)
        let mut existing_source_keys: HashSet<String> = HashSet::new();
        {
            let mut stmt = conn.prepare(
                "SELECT source_key FROM source_record WHERE workspace_id = ?1 AND source_system = 'bibtex'",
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

        let total_found = entries.len();
        let mut imported_items = 0;
        let mut skipped_items = 0;
        let mut imported_creators = 0;
        let mut imported_tags = 0;

        let tx = conn.transaction()?;

        for entry in entries {
            let clean_key = entry.citation_key.trim().to_string();
            let source_key = if clean_key.is_empty() {
                entry
                    .fields
                    .get("doi")
                    .cloned()
                    .unwrap_or_else(generate_uuidv7)
            } else {
                clean_key.clone()
            };

            // Idempotency check: already imported with this key?
            if existing_source_keys.contains(&source_key) {
                skipped_items += 1;
                continue;
            }

            let item_type = Self::map_bib_type_to_item_type(&entry.entry_type);
            let title = entry
                .fields
                .get("title")
                .cloned()
                .unwrap_or_else(|| "Untitled BibTeX Entry".to_string());
            let publication_title = entry
                .fields
                .get("journal")
                .or_else(|| entry.fields.get("booktitle"))
                .cloned();
            let year = entry.fields.get("year").cloned();
            let volume = entry.fields.get("volume").cloned();
            let issue = entry
                .fields
                .get("number")
                .or_else(|| entry.fields.get("issue"))
                .cloned();
            let pages = entry.fields.get("pages").cloned();
            let publisher = entry
                .fields
                .get("publisher")
                .or_else(|| entry.fields.get("institution"))
                .or_else(|| entry.fields.get("school"))
                .cloned();
            let doi = entry.fields.get("doi").cloned();
            let isbn = entry.fields.get("isbn").cloned();
            let url = entry.fields.get("url").cloned();
            let abstract_text = entry.fields.get("abstract").cloned();
            let arxiv_id = entry
                .fields
                .get("eprint")
                .or_else(|| entry.fields.get("arxivid"))
                .cloned();

            let ref_uuid = generate_uuidv7();
            let now = now_rfc3339();
            let hlc = generate_hlc("node0");

            // Authors
            let mut model_creators = Vec::new();
            if let Some(author_str) = entry.fields.get("author") {
                let parsed_creators = Self::parse_authors(author_str);
                for (idx, (first, last, literal)) in parsed_creators.into_iter().enumerate() {
                    model_creators.push(Creator {
                        id: generate_uuidv7(),
                        workspace_id: workspace_id.to_string(),
                        reference_id: ref_uuid.clone(),
                        creator_type: "author".to_string(),
                        first_name: first,
                        last_name: last,
                        literal_name: literal,
                        orcid: None,
                        position: idx as i32,
                        created_at: now.clone(),
                        updated_at: now.clone(),
                        deleted_at: None,
                        hlc: hlc.clone(),
                    });
                }
            }

            // Assign citation key
            let final_citation_key =
                if !clean_key.is_empty() && !existing_citation_keys.contains(&clean_key) {
                    existing_citation_keys.insert(clean_key.clone());
                    clean_key
                } else {
                    generate_collision_safe_citation_key_with_cache(
                        "authorYYYYtitleword",
                        &model_creators,
                        year.as_deref(),
                        &title,
                        &mut existing_citation_keys,
                        &mut citation_suffixes,
                    )
                };

            // Build extra_fields JSON
            let mut extra_obj = serde_json::Map::new();
            for (k, v) in &entry.fields {
                if ![
                    "title",
                    "author",
                    "journal",
                    "booktitle",
                    "year",
                    "volume",
                    "number",
                    "issue",
                    "pages",
                    "publisher",
                    "doi",
                    "isbn",
                    "url",
                    "abstract",
                    "eprint",
                    "keywords",
                ]
                .contains(&k.as_str())
                {
                    extra_obj.insert(k.clone(), serde_json::Value::String(v.clone()));
                }
            }
            extra_obj.insert(
                "_bibtex_type".to_string(),
                serde_json::Value::String(entry.entry_type.clone()),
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
                    ?14, NULL, ?15, ?16, ?17, 'to_read',
                    ?18, ?19, NULL, ?20
                )"#,
                params![
                    ref_uuid,
                    workspace_id,
                    item_type.as_str(),
                    title,
                    abstract_text,
                    publication_title,
                    year,
                    volume,
                    issue,
                    pages,
                    publisher,
                    doi,
                    isbn,
                    arxiv_id,
                    url,
                    final_citation_key,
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

            // Insert canonical identifiers
            if let Some(ref d) = doi {
                let norm = d.trim().to_lowercase();
                if !norm.is_empty() {
                    tx.execute(
                        "INSERT OR IGNORE INTO reference_identifier (id, workspace_id, reference_id, identifier_type, value, normalized_value, is_canonical, created_at, updated_at, deleted_at, hlc) VALUES (?1, ?2, ?3, 'doi', ?4, ?5, 1, ?6, ?7, NULL, ?8)",
                        params![generate_uuidv7(), workspace_id, ref_uuid, d, norm, now, now, hlc],
                    )?;
                }
            }

            // Insert tags from keywords
            if let Some(kw) = entry.fields.get("keywords") {
                for tag_name in kw.split([',', ';']) {
                    let clean_tag = tag_name.trim();
                    if clean_tag.is_empty() {
                        continue;
                    }
                    let lower = clean_tag.to_lowercase();
                    let tag_uuid = if let Some(existing_uuid) = existing_tags.get(&lower) {
                        existing_uuid.clone()
                    } else {
                        let new_tag_uuid = generate_uuidv7();
                        tx.execute(
                            "INSERT INTO tag (id, workspace_id, name, color, created_at, updated_at, hlc) VALUES (?1, ?2, ?3, NULL, ?4, ?5, ?6)",
                            params![new_tag_uuid, workspace_id, clean_tag, now, now, hlc],
                        )?;
                        existing_tags.insert(lower, new_tag_uuid.clone());
                        imported_tags += 1;
                        new_tag_uuid
                    };

                    tx.execute(
                        "INSERT OR IGNORE INTO reference_tag (id, workspace_id, reference_id, tag_id, created_at, updated_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                        params![generate_uuidv7(), workspace_id, ref_uuid, tag_uuid, now, now, hlc],
                    )?;
                }
            }

            // Record in source_record for idempotency
            tx.execute(
                "INSERT INTO source_record (id, workspace_id, source_system, source_key, entity_type, entity_id, content_hash, imported_at, updated_at, hlc) VALUES (?1, ?2, 'bibtex', ?3, 'reference', ?4, NULL, ?5, ?6, ?7)",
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
                format!("Import Report — BibTeX ({})", &now[0..10]),
                now,
                now,
                hlc
            ],
        )?;

        tx.commit()?;

        Ok(ImportReport {
            format: "bibtex".to_string(),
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
