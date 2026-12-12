// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::citation_key::generate_collision_safe_citation_key_with_cache;
use crate::error::AppError;
use crate::filestore::{resolve_attachment_disk_path, store_bytes};
use crate::importers::{
    rebuild_workspace_reference_fts, DROP_FTS_TRIGGERS_SQL, RECREATE_FTS_TRIGGERS_SQL,
};
use crate::models::{
    generate_hlc, generate_uuidv7, now_rfc3339, Creator, ImportPreview, ImportReport,
};
use crate::queue::background::enqueue_pdf_job;
use rusqlite::limits::Limit;
use rusqlite::{params, Connection, OpenFlags};
use serde_json::json;
use std::collections::{HashMap, HashSet};
use std::path::{Component, Path, PathBuf};
use std::time::Instant;

pub struct ZoteroImporter;

/// The tables read from a Zotero database. It is somebody else's file, so each must be a plain
/// table: a view or a virtual table of the same name could compute rows without end.
const READ_TABLES: [&str; 17] = [
    "items",
    "itemTypes",
    "itemData",
    "fields",
    "itemDataValues",
    "itemCreators",
    "creators",
    "creatorTypes",
    "collections",
    "collectionItems",
    "tags",
    "itemTags",
    "itemAttachments",
    "itemAnnotations",
    "itemNotes",
    "deletedItems",
    "version",
];
/// The longest single value read from it.
const MAX_VALUE_BYTES: i32 = 16 * 1024 * 1024;

/// A private copy of the Zotero database, so the original is never opened. Removed when dropped.
struct DatabaseCopy {
    folder: PathBuf,
}

impl DatabaseCopy {
    fn of(zotero_dir: &Path) -> Result<(Self, Connection), AppError> {
        let source = zotero_dir.join("zotero.sqlite");
        if !source.is_file() {
            return Err(AppError::Validation(
                "That folder has no zotero.sqlite file. Choose your Zotero data folder."
                    .to_string(),
            ));
        }
        let copy = Self {
            folder: std::env::temp_dir().join(format!("notebarn-zotero-{}", generate_uuidv7())),
        };
        std::fs::create_dir_all(&copy.folder)?;
        let database = copy.folder.join("zotero.sqlite");
        std::fs::copy(&source, &database)?;
        let log = zotero_dir.join("zotero.sqlite-wal");
        if log.is_file() {
            let _ = std::fs::copy(&log, copy.folder.join("zotero.sqlite-wal"));
        }
        let connection = open_foreign(&database)?;
        Ok((copy, connection))
    }
}

impl Drop for DatabaseCopy {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.folder);
    }
}

/// Opens somebody else's database: read only, its own functions and triggers not trusted, no other
/// files attached, and no oversized values.
fn open_foreign(database: &Path) -> Result<Connection, AppError> {
    let unreadable =
        |_| AppError::Validation("That Zotero database could not be read.".to_string());
    let connection = Connection::open_with_flags(database, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(unreadable)?;
    connection
        .execute_batch("PRAGMA trusted_schema = OFF;")
        .map_err(unreadable)?;
    connection
        .set_limit(Limit::SQLITE_LIMIT_LENGTH, MAX_VALUE_BYTES)
        .map_err(unreadable)?;
    connection
        .set_limit(Limit::SQLITE_LIMIT_ATTACHED, 0)
        .map_err(unreadable)?;
    {
        let mut statement = connection
            .prepare("SELECT name, type, coalesce(sql, '') FROM sqlite_master")
            .map_err(unreadable)?;
        let mut rows = statement.query([]).map_err(unreadable)?;
        while let Some(row) = rows.next().map_err(unreadable)? {
            let (name, kind, sql): (String, String, String) = (
                row.get(0).map_err(unreadable)?,
                row.get(1).map_err(unreadable)?,
                row.get(2).map_err(unreadable)?,
            );
            let read = READ_TABLES.iter().any(|t| t.eq_ignore_ascii_case(&name));
            let virtual_table = sql
                .to_ascii_uppercase()
                .trim_start()
                .starts_with("CREATE VIRTUAL");
            if read && (kind != "table" || virtual_table) {
                return Err(AppError::Validation(
                    "That database does not look like a Zotero library.".to_string(),
                ));
            }
        }
    }
    Ok(connection)
}

/// Whether `relative` is made of plain names only, so it cannot leave the folder it is joined to.
fn is_plain_path(relative: &str) -> bool {
    !relative.is_empty()
        && Path::new(relative)
            .components()
            .all(|part| matches!(part, Component::Normal(_)))
}

/// The file Zotero keeps for one attachment, in `storage/<key>/`. The key and the file name come
/// from the database, so the result must really be inside the storage folder, links followed.
fn stored_file(storage_dir: &Path, key: &str, recorded: Option<&str>) -> Option<PathBuf> {
    if !is_plain_path(key) {
        return None;
    }
    let folder = storage_dir.join(key);
    let named = recorded
        .and_then(|path| path.strip_prefix("storage:"))
        .filter(|name| is_plain_path(name))
        .map(|name| folder.join(name))
        .filter(|path| path.is_file());
    let found = named.or_else(|| {
        let mut files: Vec<PathBuf> = std::fs::read_dir(&folder)
            .ok()?
            .flatten()
            .map(|entry| entry.path())
            .filter(|path| {
                path.is_file()
                    && !path
                        .file_name()
                        .is_some_and(|n| n.to_string_lossy().starts_with('.'))
            })
            .collect();
        files.sort();
        files.into_iter().next()
    })?;
    let inside = found
        .canonicalize()
        .ok()?
        .starts_with(storage_dir.canonicalize().ok()?);
    inside.then_some(found)
}

impl ZoteroImporter {
    pub fn preview(zotero_dir: &Path) -> Result<ImportPreview, AppError> {
        let (_copy, zconn) = DatabaseCopy::of(zotero_dir)?;

        let total_items: usize = zconn
            .query_row(
                "SELECT count(*) FROM items i JOIN itemTypes it ON i.itemTypeID = it.itemTypeID WHERE it.typeName NOT IN ('note', 'attachment', 'annotation')",
                [],
                |row| row.get::<_, i64>(0),
            )
            .unwrap_or(0) as usize;

        let creators_count: usize = zconn
            .query_row("SELECT count(*) FROM itemCreators", [], |row| {
                row.get::<_, i64>(0)
            })
            .unwrap_or(0) as usize;

        let collections_count: usize = zconn
            .query_row("SELECT count(*) FROM collections", [], |row| {
                row.get::<_, i64>(0)
            })
            .unwrap_or(0) as usize;

        let tags_count: usize = zconn
            .query_row("SELECT count(*) FROM tags", [], |row| row.get::<_, i64>(0))
            .unwrap_or(0) as usize;

        let attachments_count: usize = zconn
            .query_row(
                "SELECT count(*) FROM items i JOIN itemTypes it ON i.itemTypeID = it.itemTypeID WHERE it.typeName = 'attachment'",
                [],
                |row| row.get::<_, i64>(0),
            )
            .unwrap_or(0) as usize;

        let notes_count: usize = zconn
            .query_row(
                "SELECT count(*) FROM items i JOIN itemTypes it ON i.itemTypeID = it.itemTypeID WHERE it.typeName = 'note'",
                [],
                |row| row.get::<_, i64>(0),
            )
            .unwrap_or(0) as usize;

        let mut sample_titles = Vec::new();
        if let Ok(mut stmt) = zconn.prepare(
            "SELECT v.value FROM itemData id JOIN fields f ON id.fieldID = f.fieldID JOIN itemDataValues v ON id.valueID = v.valueID WHERE f.fieldName = 'title' LIMIT 5",
        ) {
            let rows = stmt.query_map([], |row| row.get::<_, String>(0));
            if let Ok(titles) = rows {
                for t in titles.flatten() {
                    sample_titles.push(t);
                }
            }
        }

        Ok(ImportPreview {
            format: "zotero".to_string(),
            total_items,
            creators_count,
            collections_count,
            tags_count,
            attachments_count,
            notes_count,
            sample_titles,
            warnings: Vec::new(),
            unmapped_fields: Vec::new(),
        })
    }

    /// Imports a Zotero data folder. Zotero's stored files are copied into the library at
    /// `library_dir`; linked files stay where they are.
    pub fn import(
        conn: &mut Connection,
        library_dir: &Path,
        workspace_id: &str,
        zotero_dir: &Path,
    ) -> Result<ImportReport, AppError> {
        let (_copy, zconn) = DatabaseCopy::of(zotero_dir)?;
        // Rows arrive in any order, so references between them are checked by the database only
        // once the import is done. Switched back on whatever happens.
        conn.execute_batch("PRAGMA foreign_keys = OFF;")?;
        let report = Self::import_from(conn, library_dir, workspace_id, zotero_dir, &zconn);
        conn.execute_batch("PRAGMA foreign_keys = ON;")?;
        report
    }

    fn import_from(
        conn: &mut Connection,
        library_dir: &Path,
        workspace_id: &str,
        zotero_dir: &Path,
        zconn: &Connection,
    ) -> Result<ImportReport, AppError> {
        let start_time = Instant::now();
        let storage_dir = zotero_dir.join("storage");

        let mut warnings = Vec::new();
        let unmapped_fields = Vec::new();

        let mut existing_source_records: HashMap<(String, String), String> = HashMap::new();
        {
            let mut stmt = conn.prepare(
                "SELECT source_key, entity_type, entity_id FROM source_record WHERE workspace_id = ?1 AND source_system = 'zotero'",
            )?;
            let rows = stmt.query_map(params![workspace_id], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                ))
            })?;
            for r in rows.flatten() {
                existing_source_records.insert((r.0, r.1), r.2);
            }
        }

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

        let tx = conn.transaction()?;
        tx.execute_batch(DROP_FTS_TRIGGERS_SQL)?;

        let mut citekey_counter_map: HashMap<String, usize> = HashMap::new();
        let batch_now = now_rfc3339();
        let batch_hlc = generate_hlc("node0");

        let mut imported_items = 0;
        let mut skipped_items = 0;
        let mut imported_creators = 0;
        let mut imported_collections = 0;
        let mut imported_tags = 0;
        let mut imported_attachments = 0;
        let mut imported_notes = 0;
        let mut imported_annotations = 0;

        let col_map: HashMap<i64, String>;
        let mut ref_map: HashMap<i64, String> = HashMap::new();
        let mut att_map: HashMap<i64, String> = HashMap::new();

        // 3. Process Collections
        {
            struct RawCol {
                id: i64,
                name: String,
                parent_id: Option<i64>,
                key: String,
            }

            let mut raw_cols = Vec::new();
            if let Ok(mut stmt) = zconn.prepare("SELECT collectionID, collectionName, parentCollectionID, key FROM collections ORDER BY collectionID ASC") {
                let rows = stmt.query_map([], |row| {
                    Ok(RawCol {
                        id: row.get(0)?,
                        name: row.get(1)?,
                        parent_id: row.get(2)?,
                        key: row.get(3)?,
                    })
                });
                if let Ok(iter) = rows {
                    for c in iter.flatten() {
                        raw_cols.push(c);
                    }
                }
            }

            let mut temp_col_map: HashMap<i64, String> = HashMap::new();
            for c in &raw_cols {
                let col_uuid = if let Some(existing_id) =
                    existing_source_records.get(&(c.key.clone(), "collection".to_string()))
                {
                    existing_id.clone()
                } else {
                    generate_uuidv7()
                };
                temp_col_map.insert(c.id, col_uuid);
            }

            let mut inserted_cols = HashSet::new();
            let mut remaining = raw_cols;
            let mut iteration = 0;

            while !remaining.is_empty() && iteration < 20 {
                iteration += 1;
                let mut next_remaining = Vec::new();
                let prev_count = remaining.len();

                for c in remaining {
                    if c.parent_id.is_none() || inserted_cols.contains(&c.parent_id.unwrap()) {
                        let col_uuid = temp_col_map.get(&c.id).unwrap().clone();
                        let parent_uuid =
                            c.parent_id.and_then(|pid| temp_col_map.get(&pid).cloned());

                        if !existing_source_records
                            .contains_key(&(c.key.clone(), "collection".to_string()))
                        {
                            let now = now_rfc3339();
                            let hlc = generate_hlc("node0");
                            tx.execute(
                                "INSERT INTO collection (id, workspace_id, parent_id, name, description, created_at, updated_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                                params![col_uuid, workspace_id, parent_uuid, c.name, Option::<String>::None, now, now, hlc],
                            )?;

                            tx.execute(
                                "INSERT INTO source_record (id, workspace_id, source_system, source_key, entity_type, entity_id, content_hash, imported_at, updated_at, hlc) VALUES (?1, ?2, 'zotero', ?3, 'collection', ?4, NULL, ?5, ?6, ?7)",
                                params![generate_uuidv7(), workspace_id, c.key, col_uuid, now, now, hlc],
                            )?;
                            imported_collections += 1;
                        }
                        inserted_cols.insert(c.id);
                    } else {
                        next_remaining.push(c);
                    }
                }

                if next_remaining.len() == prev_count {
                    for c in next_remaining {
                        let col_uuid = temp_col_map.get(&c.id).unwrap().clone();
                        if !existing_source_records
                            .contains_key(&(c.key.clone(), "collection".to_string()))
                        {
                            let now = now_rfc3339();
                            let hlc = generate_hlc("node0");
                            tx.execute(
                                "INSERT INTO collection (id, workspace_id, parent_id, name, description, created_at, updated_at, hlc) VALUES (?1, ?2, NULL, ?3, 'Orphaned collection attached to root', ?4, ?5, ?6)",
                                params![col_uuid, workspace_id, c.name, now, now, hlc],
                            )?;
                            tx.execute(
                                "INSERT INTO source_record (id, workspace_id, source_system, source_key, entity_type, entity_id, content_hash, imported_at, updated_at, hlc) VALUES (?1, ?2, 'zotero', ?3, 'collection', ?4, NULL, ?5, ?6, ?7)",
                                params![generate_uuidv7(), workspace_id, c.key, col_uuid, now, now, hlc],
                            )?;
                            imported_collections += 1;
                        }
                        inserted_cols.insert(c.id);
                    }
                    break;
                }
                remaining = next_remaining;
            }
            col_map = temp_col_map;
        }

        // 4. Process Tags
        let mut tag_map: HashMap<i64, String> = HashMap::new();
        {
            struct RawTag {
                id: i64,
                name: String,
            }

            let mut raw_tags = Vec::new();
            if let Ok(mut stmt) = zconn.prepare("SELECT tagID, name FROM tags ORDER BY tagID ASC") {
                let rows = stmt.query_map([], |row| {
                    Ok(RawTag {
                        id: row.get(0)?,
                        name: row.get(1)?,
                    })
                });
                if let Ok(iter) = rows {
                    for t in iter.flatten() {
                        raw_tags.push(t);
                    }
                }
            }

            let mut stmt_tag = tx.prepare(
                "INSERT OR IGNORE INTO tag (id, workspace_id, name, color, created_at, updated_at, hlc) VALUES (?1, ?2, ?3, NULL, ?4, ?5, ?6)",
            )?;

            for t in raw_tags {
                let clean_name = t.name.trim();
                if clean_name.is_empty() {
                    continue;
                }
                let lower = clean_name.to_lowercase();
                if let Some(existing_uuid) = existing_tags.get(&lower) {
                    tag_map.insert(t.id, existing_uuid.clone());
                } else {
                    let tag_uuid = generate_uuidv7();
                    stmt_tag.execute(params![
                        tag_uuid,
                        workspace_id,
                        clean_name,
                        &batch_now,
                        &batch_now,
                        &batch_hlc
                    ])?;
                    existing_tags.insert(lower, tag_uuid.clone());
                    tag_map.insert(t.id, tag_uuid);
                    imported_tags += 1;
                }
            }
            drop(stmt_tag);
        }

        // 5. Query Deleted Items (trash)
        let mut deleted_map: HashMap<i64, String> = HashMap::new();
        if let Ok(mut stmt) = zconn.prepare("SELECT itemID, dateDeleted FROM deletedItems") {
            let rows = stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?)));
            if let Ok(iter) = rows {
                for r in iter.flatten() {
                    deleted_map.insert(r.0, r.1);
                }
            }
        }

        // 6. Query Items and classify
        struct RawItem {
            id: i64,
            type_name: String,
            key: String,
            date_added: Option<String>,
            date_modified: Option<String>,
        }

        let mut ref_items = Vec::new();
        let mut note_items = Vec::new();
        let mut attach_items = Vec::new();
        let mut anno_items = Vec::new();

        if let Ok(mut stmt) = zconn.prepare(
            "SELECT i.itemID, it.typeName, i.key, i.dateAdded, i.dateModified FROM items i JOIN itemTypes it ON i.itemTypeID = it.itemTypeID ORDER BY i.itemID ASC"
        ) {
            let rows = stmt.query_map([], |row| {
                Ok(RawItem {
                    id: row.get(0)?,
                    type_name: row.get(1)?,
                    key: row.get(2)?,
                    date_added: row.get(3)?,
                    date_modified: row.get(4)?,
                })
            });
            if let Ok(iter) = rows {
                for item in iter.flatten() {
                    match item.type_name.as_str() {
                        "note" => note_items.push(item),
                        "attachment" => attach_items.push(item),
                        "annotation" => anno_items.push(item),
                        _ => ref_items.push(item),
                    }
                }
            }
        }

        let total_found = ref_items.len();

        // 7. Load itemData fields
        let mut item_fields_map: HashMap<i64, HashMap<String, String>> = HashMap::new();
        if let Ok(mut stmt) = zconn.prepare(
            "SELECT id.itemID, f.fieldName, v.value FROM itemData id JOIN fields f ON id.fieldID = f.fieldID JOIN itemDataValues v ON id.valueID = v.valueID"
        ) {
            let rows = stmt.query_map([], |row| {
                Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?, row.get::<_, String>(2)?))
            });
            if let Ok(iter) = rows {
                for (item_id, field_name, value) in iter.flatten() {
                    item_fields_map.entry(item_id).or_default().insert(field_name, value);
                }
            }
        }

        // 8. Load Creators for items
        struct RawCreator {
            item_id: i64,
            creator_type: String,
            order_index: i32,
            first_name: Option<String>,
            last_name: String,
            field_mode: i32,
        }

        let mut item_creators_map: HashMap<i64, Vec<RawCreator>> = HashMap::new();
        if let Ok(mut stmt) = zconn.prepare(
            "SELECT ic.itemID, ct.creatorType, ic.orderIndex, c.firstName, c.lastName, c.fieldMode FROM itemCreators ic JOIN creators c ON ic.creatorID = c.creatorID JOIN creatorTypes ct ON ic.creatorTypeID = ct.creatorTypeID ORDER BY ic.itemID, ic.orderIndex ASC"
        ) {
            let rows = stmt.query_map([], |row| {
                Ok(RawCreator {
                    item_id: row.get(0)?,
                    creator_type: row.get(1)?,
                    order_index: row.get(2)?,
                    first_name: row.get(3)?,
                    last_name: row.get::<_, Option<String>>(4)?.unwrap_or_else(|| "Unknown".to_string()),
                    field_mode: row.get(5)?,
                })
            });
            if let Ok(iter) = rows {
                for c in iter.flatten() {
                    item_creators_map.entry(c.item_id).or_default().push(c);
                }
            }
        }

        let core_field_names: HashSet<&str> = [
            "title",
            "shortTitle",
            "abstractNote",
            "publicationTitle",
            "bookTitle",
            "proceedingsTitle",
            "encyclopediaTitle",
            "dictionaryTitle",
            "date",
            "issueDate",
            "dateDecided",
            "DOI",
            "url",
            "citationKey",
            "volume",
            "issue",
            "pages",
            "publisher",
            "language",
            "ISBN",
            "issn",
            "arxiv",
            "extra",
        ]
        .iter()
        .copied()
        .collect();

        let citekey_regex =
            regex::Regex::new(r"(?i)(?:Citation Key|bibtex):\s*([^\r\n]+)").unwrap();

        let mut stmt_ref = tx.prepare(
            r#"INSERT INTO reference (
                id, workspace_id, item_type, title, abstract, publication_title,
                date, volume, issue, pages, publisher, language, doi, isbn,
                arxiv_id, pmid, url, citation_key, extra_fields, status,
                created_at, updated_at, deleted_at, hlc
            ) VALUES (
                ?1, ?2, ?3, ?4, ?5, ?6,
                ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14,
                NULL, NULL, ?15, ?16, ?17, 'to_read',
                ?18, ?19, ?20, ?21
            )"#,
        )?;

        let mut stmt_creator = tx.prepare(
            "INSERT INTO creator (id, workspace_id, reference_id, creator_type, first_name, last_name, literal_name, orcid, position, created_at, updated_at, deleted_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
        )?;

        let mut stmt_doi = tx.prepare(
            "INSERT OR IGNORE INTO reference_identifier (id, workspace_id, reference_id, identifier_type, value, normalized_value, is_canonical, created_at, updated_at, deleted_at, hlc) VALUES (?1, ?2, ?3, 'doi', ?4, ?5, 1, ?6, ?7, NULL, ?8)",
        )?;

        let mut stmt_src = tx.prepare(
            "INSERT INTO source_record (id, workspace_id, source_system, source_key, entity_type, entity_id, content_hash, imported_at, updated_at, hlc) VALUES (?1, ?2, 'zotero', ?3, ?4, ?5, NULL, ?6, ?7, ?8)",
        )?;

        // 9. Insert References
        for item in ref_items {
            if let Some(existing_uuid) =
                existing_source_records.get(&(item.key.clone(), "reference".to_string()))
            {
                ref_map.insert(item.id, existing_uuid.clone());
                skipped_items += 1;
                continue;
            }

            let fmap = item_fields_map.remove(&item.id).unwrap_or_default();
            let title = fmap
                .get("title")
                .or_else(|| fmap.get("shortTitle"))
                .cloned()
                .unwrap_or_else(|| "Untitled Reference".to_string());
            let abstract_text = fmap.get("abstractNote").cloned();
            let publication_title = fmap
                .get("publicationTitle")
                .or_else(|| fmap.get("bookTitle"))
                .or_else(|| fmap.get("proceedingsTitle"))
                .or_else(|| fmap.get("encyclopediaTitle"))
                .or_else(|| fmap.get("dictionaryTitle"))
                .cloned();

            let date = fmap
                .get("date")
                .or_else(|| fmap.get("issueDate"))
                .or_else(|| fmap.get("dateDecided"))
                .cloned();
            let doi = fmap.get("DOI").cloned();
            let url = fmap.get("url").cloned();
            let volume = fmap.get("volume").cloned();
            let issue = fmap.get("issue").cloned();
            let pages = fmap.get("pages").cloned();
            let publisher = fmap.get("publisher").cloned();
            let language = fmap.get("language").cloned();
            let isbn = fmap.get("ISBN").cloned();

            let mut citation_key = fmap.get("citationKey").cloned();
            if citation_key.is_none() {
                if let Some(extra) = fmap.get("extra") {
                    if let Some(caps) = citekey_regex.captures(extra) {
                        citation_key = Some(caps[1].trim().to_string());
                    }
                }
            }

            let mut extra_obj = serde_json::Map::new();
            for (k, v) in &fmap {
                if !core_field_names.contains(k.as_str()) || k == "extra" {
                    extra_obj.insert(k.clone(), serde_json::Value::String(v.clone()));
                }
            }
            extra_obj.insert(
                "_zotero_key".to_string(),
                serde_json::Value::String(item.key.clone()),
            );
            extra_obj.insert("_zotero_item_id".to_string(), json!(item.id));
            let extra_fields_json = serde_json::to_string(&extra_obj).unwrap_or_default();

            let ref_uuid = generate_uuidv7();
            ref_map.insert(item.id, ref_uuid.clone());

            let created_at = item.date_added.as_deref().unwrap_or(&batch_now);
            let updated_at = item.date_modified.as_deref().unwrap_or(&batch_now);
            let deleted_at = deleted_map.get(&item.id).map(|s| s.as_str());

            let mut model_creators = Vec::new();
            if let Some(creators) = item_creators_map.remove(&item.id) {
                for c in creators {
                    let (first, last, literal) = if c.field_mode == 1 {
                        (None, None, Some(c.last_name.clone()))
                    } else {
                        (c.first_name, Some(c.last_name), None)
                    };

                    let creator = Creator {
                        id: generate_uuidv7(),
                        workspace_id: workspace_id.to_string(),
                        reference_id: ref_uuid.clone(),
                        creator_type: c.creator_type,
                        first_name: first,
                        last_name: last,
                        literal_name: literal,
                        orcid: None,
                        position: c.order_index,
                        created_at: created_at.to_string(),
                        updated_at: updated_at.to_string(),
                        deleted_at: None,
                        hlc: batch_hlc.clone(),
                    };
                    model_creators.push(creator);
                }
            }

            if citation_key.is_none() {
                citation_key = Some(generate_collision_safe_citation_key_with_cache(
                    "authorYYYYtitleword",
                    &model_creators,
                    date.as_deref(),
                    &title,
                    &mut existing_citation_keys,
                    &mut citekey_counter_map,
                ));
            } else if let Some(ref ck) = citation_key {
                existing_citation_keys.insert(ck.clone());
            }

            stmt_ref.execute(params![
                ref_uuid,
                workspace_id,
                item.type_name,
                title,
                abstract_text,
                publication_title,
                date,
                volume,
                issue,
                pages,
                publisher,
                language,
                doi,
                isbn,
                url,
                citation_key,
                extra_fields_json,
                created_at,
                updated_at,
                deleted_at,
                &batch_hlc
            ])?;

            for c in model_creators {
                stmt_creator.execute(params![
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
                    &batch_hlc
                ])?;
                imported_creators += 1;
            }

            if let Some(ref d) = doi {
                let norm = d.trim().to_lowercase();
                if !norm.is_empty() {
                    stmt_doi.execute(params![
                        generate_uuidv7(),
                        workspace_id,
                        ref_uuid,
                        d,
                        norm,
                        &batch_now,
                        &batch_now,
                        &batch_hlc
                    ])?;
                }
            }

            stmt_src.execute(params![
                generate_uuidv7(),
                workspace_id,
                item.key,
                "reference",
                ref_uuid,
                &batch_now,
                &batch_now,
                &batch_hlc
            ])?;

            imported_items += 1;
        }

        drop(stmt_ref);
        drop(stmt_creator);
        drop(stmt_doi);
        drop(stmt_src);

        // 10. Link Collections to References
        if let Ok(mut stmt) = zconn.prepare("SELECT collectionID, itemID FROM collectionItems") {
            let mut stmt_col_item = tx.prepare(
                "INSERT OR IGNORE INTO collection_item (id, workspace_id, collection_id, reference_id, created_at, updated_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            )?;
            let rows = stmt.query_map([], |row| Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?)));
            if let Ok(iter) = rows {
                for (col_id, item_id) in iter.flatten() {
                    if let (Some(col_uuid), Some(ref_uuid)) =
                        (col_map.get(&col_id), ref_map.get(&item_id))
                    {
                        stmt_col_item.execute(params![
                            generate_uuidv7(),
                            workspace_id,
                            col_uuid,
                            ref_uuid,
                            &batch_now,
                            &batch_now,
                            &batch_hlc
                        ])?;
                    }
                }
            }
            drop(stmt_col_item);
        }

        // 11. Link Tags to References
        if let Ok(mut stmt) = zconn.prepare("SELECT itemID, tagID FROM itemTags") {
            let mut stmt_tag_item = tx.prepare(
                "INSERT OR IGNORE INTO reference_tag (id, workspace_id, reference_id, tag_id, created_at, updated_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            )?;
            let rows = stmt.query_map([], |row| Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?)));
            if let Ok(iter) = rows {
                for (item_id, tag_id) in iter.flatten() {
                    if let (Some(ref_uuid), Some(tag_uuid)) =
                        (ref_map.get(&item_id), tag_map.get(&tag_id))
                    {
                        stmt_tag_item.execute(params![
                            generate_uuidv7(),
                            workspace_id,
                            ref_uuid,
                            tag_uuid,
                            &batch_now,
                            &batch_now,
                            &batch_hlc
                        ])?;
                    }
                }
            }
            drop(stmt_tag_item);
        }

        // 12. Process Attachments
        struct RawAttachment {
            item_id: i64,
            parent_id: Option<i64>,
            link_mode: i32,
            content_type: Option<String>,
            path: Option<String>,
            key: String,
            date_added: Option<String>,
            date_modified: Option<String>,
        }

        let mut raw_attachments = Vec::new();
        if let Ok(mut stmt) = zconn.prepare(
            "SELECT a.itemID, a.parentItemID, a.linkMode, a.contentType, a.path, i.key, i.dateAdded, i.dateModified FROM itemAttachments a JOIN items i ON a.itemID = i.itemID"
        ) {
            let rows = stmt.query_map([], |row| {
                Ok(RawAttachment {
                    item_id: row.get(0)?,
                    parent_id: row.get(1)?,
                    link_mode: row.get(2)?,
                    content_type: row.get(3)?,
                    path: row.get(4)?,
                    key: row.get(5)?,
                    date_added: row.get(6)?,
                    date_modified: row.get(7)?,
                })
            });
            if let Ok(iter) = rows {
                for a in iter.flatten() {
                    raw_attachments.push(a);
                }
            }
        }

        for a in raw_attachments {
            // Zotero's link modes: 0 a file it imported, 1 a file saved from a web page and 4 an
            // image in a note are all kept in its storage folder. 2 is a linked file.
            let stored = matches!(a.link_mode, 0 | 1 | 4);
            let found = stored
                .then(|| stored_file(&storage_dir, &a.key, a.path.as_deref()))
                .flatten();
            let mime_type = a
                .content_type
                .unwrap_or_else(|| "application/pdf".to_string());

            if let Some(existing_uuid) =
                existing_source_records.get(&(a.key.clone(), "attachment".to_string()))
            {
                att_map.insert(a.item_id, existing_uuid.clone());
                // Earlier versions recorded stored files without copying them. Copy them now.
                let present = resolve_attachment_disk_path(library_dir, &tx, existing_uuid)
                    .is_ok_and(|path| path.is_file());
                if let (false, Some(file)) = (present, found.as_deref()) {
                    let bytes = std::fs::read(file)?;
                    let name = file_name_of(file);
                    let (blob, _, _) =
                        store_bytes(library_dir, &tx, workspace_id, &bytes, &name, &mime_type)?;
                    let repaired = tx.execute(
                        "UPDATE attachment SET blob_id = ?1, path = ?2, file_size = ?3, content_hash = ?4, source = 'copied', updated_at = ?5 WHERE id = ?6",
                        params![blob.id, blob.storage_path, blob.byte_size, blob.sha256, now_rfc3339(), existing_uuid],
                    )?;
                    imported_attachments += repaired;
                }
                continue;
            }

            let att_uuid = generate_uuidv7();
            att_map.insert(a.item_id, att_uuid.clone());

            let parent_ref_uuid = a.parent_id.and_then(|pid| ref_map.get(&pid).cloned());
            let mut filename = "attachment.pdf".to_string();
            let mut blob_uuid: Option<String> = None;
            let mut byte_size: i64 = 0;
            let mut content_hash: Option<String> = None;
            let mut effective_path: Option<String> = a.path.clone();
            let mut source = "linked";

            if stored {
                match found {
                    Some(file) => {
                        let bytes = std::fs::read(&file)?;
                        filename = file_name_of(&file);
                        let (blob, _, _) = store_bytes(
                            library_dir,
                            &tx,
                            workspace_id,
                            &bytes,
                            &filename,
                            &mime_type,
                        )?;
                        byte_size = blob.byte_size;
                        content_hash = Some(blob.sha256);
                        blob_uuid = Some(blob.id);
                        effective_path = Some(blob.storage_path);
                        source = "copied";
                    }
                    None => {
                        effective_path = None;
                        warnings.push(format!(
                            "A file Zotero lists is missing from its storage folder (item {})",
                            a.key
                        ));
                    }
                }
            } else if let Some(ref p) = a.path {
                if let Some(name) = Path::new(p).file_name() {
                    filename = name.to_string_lossy().to_string();
                }
            }

            let now = now_rfc3339();
            let created_at = a.date_added.unwrap_or_else(|| now.clone());
            let updated_at = a.date_modified.unwrap_or_else(|| now.clone());
            let hlc = generate_hlc("node0");

            tx.execute(
                "INSERT INTO attachment (id, workspace_id, reference_id, page_id, blob_id, filename, mime_type, file_size, path, created_at, updated_at, deleted_at, hlc, content_hash, source) VALUES (?1, ?2, ?3, NULL, ?4, ?5, ?6, ?7, ?8, ?9, ?10, NULL, ?11, ?12, ?13)",
                params![att_uuid, workspace_id, parent_ref_uuid, blob_uuid, filename, mime_type, byte_size, effective_path, created_at, updated_at, hlc, content_hash, source],
            )?;
            if blob_uuid.is_some() && mime_type == "application/pdf" {
                enqueue_pdf_job(&tx, workspace_id, "extract_text", &att_uuid, 5, "{}")?;
            }

            tx.execute(
                "INSERT INTO source_record (id, workspace_id, source_system, source_key, entity_type, entity_id, content_hash, imported_at, updated_at, hlc) VALUES (?1, ?2, 'zotero', ?3, 'attachment', ?4, NULL, ?5, ?6, ?7)",
                params![generate_uuidv7(), workspace_id, a.key, att_uuid, now, now, hlc],
            )?;

            imported_attachments += 1;
        }

        // 13. Process Annotations
        struct RawAnnotation {
            parent_id: i64,
            anno_type: i32,
            text: Option<String>,
            comment: Option<String>,
            color: Option<String>,
            page_label: Option<String>,
            position: Option<String>,
            key: String,
            date_added: Option<String>,
            date_modified: Option<String>,
        }

        let mut raw_annotations = Vec::new();
        if let Ok(mut stmt) = zconn.prepare(
            "SELECT an.parentItemID, an.type, an.text, an.comment, an.color, an.pageLabel, an.position, i.key, i.dateAdded, i.dateModified FROM itemAnnotations an JOIN items i ON an.itemID = i.itemID"
        ) {
            let rows = stmt.query_map([], |row| {
                Ok(RawAnnotation {
                    parent_id: row.get(0)?,
                    anno_type: row.get(1)?,
                    text: row.get(2)?,
                    comment: row.get(3)?,
                    color: row.get(4)?,
                    page_label: row.get(5)?,
                    position: row.get(6)?,
                    key: row.get(7)?,
                    date_added: row.get(8)?,
                    date_modified: row.get(9)?,
                })
            });
            if let Ok(iter) = rows {
                for an in iter.flatten() {
                    raw_annotations.push(an);
                }
            }
        }

        for an in raw_annotations {
            if existing_source_records.contains_key(&(an.key.clone(), "annotation".to_string())) {
                continue;
            }

            if let Some(att_uuid) = att_map.get(&an.parent_id) {
                let mut page_number = 1;
                let mut position_data_str = an.position.clone().unwrap_or_default();

                if let Some(pos_str) = an.position.as_deref() {
                    if let Ok(pos_val) = serde_json::from_str::<serde_json::Value>(pos_str) {
                        if let Some(p_idx) = pos_val.get("pageIndex").and_then(|v| v.as_i64()) {
                            page_number = (p_idx + 1) as i32;
                        }
                        let mut normalized_rects = Vec::new();
                        if let Some(rects) = pos_val.get("rects").and_then(|v| v.as_array()) {
                            for r in rects {
                                if let Some(arr) = r.as_array() {
                                    if arr.len() >= 4 {
                                        let x1 = arr[0].as_f64().unwrap_or(0.0);
                                        let y1 = arr[1].as_f64().unwrap_or(0.0);
                                        let x2 = arr[2].as_f64().unwrap_or(0.0);
                                        let y2 = arr[3].as_f64().unwrap_or(0.0);
                                        normalized_rects.push(json!({
                                            "x": x1,
                                            "y": y1,
                                            "width": (x2 - x1).abs(),
                                            "height": (y2 - y1).abs(),
                                        }));
                                    }
                                }
                            }
                        }

                        let payload = json!({
                            "pageIndex": page_number - 1,
                            "pageLabel": an.page_label,
                            "normalizedRects": normalized_rects,
                            "textAnchor": {
                                "exact": an.text.as_deref().unwrap_or(""),
                                "prefix": "",
                                "suffix": "",
                            }
                        });
                        position_data_str = payload.to_string();
                    }
                }

                let anno_uuid = generate_uuidv7();
                let now = now_rfc3339();
                let created_at = an.date_added.unwrap_or_else(|| now.clone());
                let updated_at = an.date_modified.unwrap_or_else(|| now.clone());
                let hlc = generate_hlc("node0");
                let anno_type_str = if an.anno_type == 2 {
                    "rect"
                } else {
                    "highlight"
                };

                tx.execute(
                    "INSERT INTO annotation (id, workspace_id, attachment_id, page_number, annotation_type, text, comment, color, position_data, created_at, updated_at, deleted_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, NULL, ?12)",
                    params![anno_uuid, workspace_id, att_uuid, page_number, anno_type_str, an.text, an.comment, an.color, position_data_str, created_at, updated_at, hlc],
                )?;

                tx.execute(
                    "INSERT INTO source_record (id, workspace_id, source_system, source_key, entity_type, entity_id, content_hash, imported_at, updated_at, hlc) VALUES (?1, ?2, 'zotero', ?3, 'annotation', ?4, NULL, ?5, ?6, ?7)",
                    params![generate_uuidv7(), workspace_id, an.key, anno_uuid, now, now, hlc],
                )?;

                imported_annotations += 1;
            }
        }

        // 14. Process Notes
        struct RawNote {
            parent_id: Option<i64>,
            note: String,
            title: Option<String>,
            key: String,
            date_added: Option<String>,
            date_modified: Option<String>,
        }

        let mut raw_notes = Vec::new();
        if let Ok(mut stmt) = zconn.prepare(
            "SELECT n.parentItemID, n.note, n.title, i.key, i.dateAdded, i.dateModified FROM itemNotes n JOIN items i ON n.itemID = i.itemID"
        ) {
            let rows = stmt.query_map([], |row| {
                Ok(RawNote {
                    parent_id: row.get(0)?,
                    note: row.get(1)?,
                    title: row.get(2)?,
                    key: row.get(3)?,
                    date_added: row.get(4)?,
                    date_modified: row.get(5)?,
                })
            });
            if let Ok(iter) = rows {
                for n in iter.flatten() {
                    raw_notes.push(n);
                }
            }
        }

        for n in raw_notes {
            if existing_source_records.contains_key(&(n.key.clone(), "note".to_string())) {
                continue;
            }

            let note_title = n.title.clone().unwrap_or_else(|| {
                let stripped = n.note.replace(['<', '>'], " ");
                let first_line = stripped.lines().next().unwrap_or("Note").trim();
                if first_line.is_empty() {
                    "Note".to_string()
                } else {
                    first_line.chars().take(80).collect()
                }
            });

            let note_uuid = generate_uuidv7();
            let now = now_rfc3339();
            let created_at = n.date_added.unwrap_or_else(|| now.clone());
            let updated_at = n.date_modified.unwrap_or_else(|| now.clone());
            let hlc = generate_hlc("node0");

            if let Some(parent_id) = n.parent_id {
                if let Some(ref_uuid) = ref_map.get(&parent_id) {
                    tx.execute(
                        "INSERT INTO reference_note (id, workspace_id, reference_id, title, content, created_at, updated_at, deleted_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL, ?8)",
                        params![note_uuid, workspace_id, ref_uuid, note_title, n.note, created_at, updated_at, hlc],
                    )?;
                } else {
                    tx.execute(
                        "INSERT INTO page (id, workspace_id, parent_page_id, title, icon, is_favorite, position, created_at, updated_at, deleted_at, hlc) VALUES (?1, ?2, NULL, ?3, 'sticky-note', 0, 0.0, ?4, ?5, NULL, ?6)",
                        params![note_uuid, workspace_id, note_title, created_at, updated_at, hlc],
                    )?;
                }
            } else {
                tx.execute(
                    "INSERT INTO page (id, workspace_id, parent_page_id, title, icon, is_favorite, position, created_at, updated_at, deleted_at, hlc) VALUES (?1, ?2, NULL, ?3, 'sticky-note', 0, 0.0, ?4, ?5, NULL, ?6)",
                    params![note_uuid, workspace_id, note_title, created_at, updated_at, hlc],
                )?;
            }

            tx.execute(
                "INSERT INTO source_record (id, workspace_id, source_system, source_key, entity_type, entity_id, content_hash, imported_at, updated_at, hlc) VALUES (?1, ?2, 'zotero', ?3, 'note', ?4, NULL, ?5, ?6, ?7)",
                params![generate_uuidv7(), workspace_id, n.key, note_uuid, now, now, hlc],
            )?;

            imported_notes += 1;
        }

        // 15. Create Summary Report Page
        let report_note_id = generate_uuidv7();
        let duration = start_time.elapsed();
        let now = now_rfc3339();
        let hlc = generate_hlc("node0");

        tx.execute(
            "INSERT INTO page (id, workspace_id, parent_page_id, title, icon, is_favorite, position, created_at, updated_at, deleted_at, hlc) VALUES (?1, ?2, NULL, ?3, 'clipboard-check', 0, 0.0, ?4, ?5, NULL, ?6)",
            params![
                report_note_id,
                workspace_id,
                format!("Import Report — Zotero ({})", &now[0..10]),
                now,
                now,
                hlc
            ],
        )?;

        tx.execute_batch(RECREATE_FTS_TRIGGERS_SQL)?;
        rebuild_workspace_reference_fts(&tx, workspace_id)?;
        tx.commit()?;

        log::info!(
            "Zotero import completed in {:.2?}: {} imported, {} skipped",
            duration,
            imported_items,
            skipped_items
        );

        Ok(ImportReport {
            format: "zotero".to_string(),
            total_found,
            imported_items,
            skipped_items,
            imported_creators,
            imported_collections,
            imported_tags,
            imported_attachments,
            imported_notes,
            imported_annotations,
            warnings,
            unmapped_fields,
            report_note_id: Some(report_note_id),
            duration_ms: duration.as_millis() as u64,
        })
    }
}

fn file_name_of(path: &Path) -> String {
    path.file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .to_string()
}
