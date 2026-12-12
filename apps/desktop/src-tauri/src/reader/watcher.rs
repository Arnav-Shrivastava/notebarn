// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::error::AppError;
use crate::filestore::{compute_file_sha256, store_file};
use crate::models::{
    generate_hlc, generate_uuidv7, now_rfc3339, Attachment, Reference, UnmatchedPdf,
    WatchedFolderConfig,
};
use crate::queue::background::enqueue_pdf_job;
use crate::reader::extractor::extract_text_from_file;
use crate::reader::sniffer::{find_reference_by_sniffed_doi, sniff_metadata};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ScanSummary {
    pub discovered: usize,
    pub matched: usize,
    pub unmatched: usize,
    pub duplicates: usize,
}

pub fn get_watched_folder_config(conn: &Connection) -> Result<WatchedFolderConfig, AppError> {
    let folders_raw: Option<String> = conn
        .query_row(
            "SELECT value_json FROM settings WHERE key = 'watched_folders' AND workspace_id IS NULL",
            [],
            |r| r.get::<_, String>(0),
        )
        .optional()?;

    let folders: Vec<String> = folders_raw
        .and_then(|v| serde_json::from_str(&v).ok())
        .unwrap_or_default();

    let enabled_raw: Option<String> = conn
        .query_row(
            "SELECT value_json FROM settings WHERE key = 'watched_folders_enabled' AND workspace_id IS NULL",
            [],
            |r| r.get::<_, String>(0),
        )
        .optional()?;

    let enabled: bool = enabled_raw
        .and_then(|v| serde_json::from_str(&v).ok())
        .unwrap_or(false);

    Ok(WatchedFolderConfig { folders, enabled })
}

pub fn save_watched_folder_config(
    conn: &Connection,
    config: &WatchedFolderConfig,
) -> Result<(), AppError> {
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    let folders_json =
        serde_json::to_string(&config.folders).map_err(|e| AppError::Internal(e.to_string()))?;

    conn.execute(
        r#"
        INSERT INTO settings (id, workspace_id, key, value_json, created_at, updated_at, deleted_at, hlc)
        VALUES (?1, NULL, 'watched_folders', ?2, ?3, ?3, NULL, ?4)
        ON CONFLICT(coalesce(workspace_id, '__GLOBAL__'), key) DO UPDATE SET
            value_json = excluded.value_json,
            updated_at = excluded.updated_at,
            hlc = excluded.hlc;
        "#,
        params![generate_uuidv7(), folders_json, now, hlc],
    )?;

    let enabled_json =
        serde_json::to_string(&config.enabled).map_err(|e| AppError::Internal(e.to_string()))?;

    conn.execute(
        r#"
        INSERT INTO settings (id, workspace_id, key, value_json, created_at, updated_at, deleted_at, hlc)
        VALUES (?1, NULL, 'watched_folders_enabled', ?2, ?3, ?3, NULL, ?4)
        ON CONFLICT(coalesce(workspace_id, '__GLOBAL__'), key) DO UPDATE SET
            value_json = excluded.value_json,
            updated_at = excluded.updated_at,
            hlc = excluded.hlc;
        "#,
        params![generate_uuidv7(), enabled_json, now, hlc],
    )?;

    Ok(())
}

pub fn scan_folder(
    conn: &Connection,
    library_dir: &Path,
    workspace_id: &str,
    folder_path: &Path,
) -> Result<ScanSummary, AppError> {
    if !folder_path.exists() || !folder_path.is_dir() {
        return Ok(ScanSummary {
            discovered: 0,
            matched: 0,
            unmatched: 0,
            duplicates: 0,
        });
    }

    let mut discovered = 0;
    let mut matched = 0;
    let mut unmatched = 0;
    let mut duplicates = 0;

    let entries = fs::read_dir(folder_path)?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file()
            && path
                .extension()
                .map(|e| e.eq_ignore_ascii_case("pdf"))
                .unwrap_or(false)
        {
            discovered += 1;

            let (hash, size) = compute_file_sha256(&path)?;

            // 1. Check if identical file already exists in blob store
            let existing_blob: Option<String> = conn
                .query_row(
                    "SELECT id FROM blob WHERE sha256 = ?1",
                    params![hash],
                    |r| r.get(0),
                )
                .optional()?;

            if existing_blob.is_some() {
                duplicates += 1;
                continue;
            }

            // Check if already in unmatched inbox
            let existing_unmatched: Option<String> = conn
                .query_row(
                    "SELECT id FROM unmatched_pdf WHERE content_hash = ?1",
                    params![hash],
                    |r| r.get(0),
                )
                .optional()?;

            if existing_unmatched.is_some() {
                duplicates += 1;
                continue;
            }

            // 2. Store file into content-addressed file store
            let (blob, _target_path, _is_dup) = store_file(library_dir, conn, workspace_id, &path)?;

            // 3. Sniff metadata from first page
            let first_page_text = extract_text_from_file(&path)
                .ok()
                .and_then(|pages| pages.into_iter().next().map(|(_, text)| text))
                .unwrap_or_default();

            let (doi_cand, title_cand) = sniff_metadata(&first_page_text);

            // 4. Check if DOI matches an existing reference in the workspace
            let matched_ref_id = doi_cand
                .as_deref()
                .and_then(|doi| find_reference_by_sniffed_doi(conn, workspace_id, doi));

            let filename = path
                .file_name()
                .map(|f| f.to_string_lossy().to_string())
                .unwrap_or_else(|| "document.pdf".to_string());

            let now = now_rfc3339();
            let hlc = generate_hlc("node0");

            if let Some(ref_id) = matched_ref_id {
                // Auto-match: attach to reference
                let att_id = generate_uuidv7();
                conn.execute(
                    r#"
                    INSERT INTO attachment (
                        id, workspace_id, reference_id, page_id, blob_id, filename,
                        mime_type, file_size, path, created_at, updated_at, deleted_at, hlc,
                        attachment_type, content_hash, source, text_extraction_status
                    ) VALUES (
                        ?1, ?2, ?3, NULL, ?4, ?5, 'application/pdf', ?6, ?7, ?8, ?8, NULL, ?9, 'pdf', ?10, 'imported', 'pending'
                    );
                    "#,
                    params![
                        att_id,
                        workspace_id,
                        ref_id,
                        blob.id,
                        filename,
                        size as i64,
                        blob.storage_path,
                        now,
                        hlc,
                        hash,
                    ],
                )?;

                // Enqueue background text extraction
                let _ = enqueue_pdf_job(conn, workspace_id, "extract_text", &att_id, 5, "{}");
                matched += 1;
            } else {
                // Unmatched: add to review inbox
                let unmatched_id = generate_uuidv7();
                conn.execute(
                    r#"
                    INSERT INTO unmatched_pdf (
                        id, workspace_id, filename, original_path, blob_id, file_size,
                        content_hash, title_candidate, doi_candidate, status, created_at, updated_at
                    ) VALUES (
                        ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'pending', ?10, ?10
                    );
                    "#,
                    params![
                        unmatched_id,
                        workspace_id,
                        filename,
                        path.to_string_lossy().to_string(),
                        blob.id,
                        size as i64,
                        hash,
                        title_cand,
                        doi_cand,
                        now,
                    ],
                )?;

                unmatched += 1;
            }
        }
    }

    Ok(ScanSummary {
        discovered,
        matched,
        unmatched,
        duplicates,
    })
}

pub fn list_unmatched_pdfs(
    conn: &Connection,
    workspace_id: &str,
) -> Result<Vec<UnmatchedPdf>, AppError> {
    let mut stmt = conn.prepare(
        r#"
        SELECT id, workspace_id, filename, original_path, blob_id, file_size,
               content_hash, title_candidate, doi_candidate, status, created_at, updated_at
        FROM unmatched_pdf
        WHERE workspace_id = ?1 AND status = 'pending'
        ORDER BY created_at DESC;
        "#,
    )?;

    let rows = stmt.query_map(params![workspace_id], |row| {
        Ok(UnmatchedPdf {
            id: row.get(0)?,
            workspace_id: row.get(1)?,
            filename: row.get(2)?,
            original_path: row.get(3)?,
            blob_id: row.get(4)?,
            file_size: row.get(5)?,
            content_hash: row.get(6)?,
            title_candidate: row.get(7)?,
            doi_candidate: row.get(8)?,
            status: row.get(9)?,
            created_at: row.get(10)?,
            updated_at: row.get(11)?,
        })
    })?;

    let mut list = Vec::new();
    for r in rows {
        list.push(r?);
    }
    Ok(list)
}

pub fn match_unmatched_pdf(
    conn: &Connection,
    unmatched_id: &str,
    reference_id: &str,
) -> Result<Attachment, AppError> {
    let unmatched: UnmatchedPdf = conn.query_row(
        r#"
        SELECT id, workspace_id, filename, original_path, blob_id, file_size,
               content_hash, title_candidate, doi_candidate, status, created_at, updated_at
        FROM unmatched_pdf WHERE id = ?1
        "#,
        params![unmatched_id],
        |row| {
            Ok(UnmatchedPdf {
                id: row.get(0)?,
                workspace_id: row.get(1)?,
                filename: row.get(2)?,
                original_path: row.get(3)?,
                blob_id: row.get(4)?,
                file_size: row.get(5)?,
                content_hash: row.get(6)?,
                title_candidate: row.get(7)?,
                doi_candidate: row.get(8)?,
                status: row.get(9)?,
                created_at: row.get(10)?,
                updated_at: row.get(11)?,
            })
        },
    )?;

    let now = now_rfc3339();
    let hlc = generate_hlc("node0");
    let att_id = generate_uuidv7();

    // Get storage_path from blob
    let storage_path: Option<String> = if let Some(ref bid) = unmatched.blob_id {
        conn.query_row(
            "SELECT storage_path FROM blob WHERE id = ?1",
            params![bid],
            |r| r.get(0),
        )
        .ok()
    } else {
        None
    };

    conn.execute(
        r#"
        INSERT INTO attachment (
            id, workspace_id, reference_id, page_id, blob_id, filename,
            mime_type, file_size, path, created_at, updated_at, deleted_at, hlc,
            attachment_type, content_hash, source, text_extraction_status
        ) VALUES (
            ?1, ?2, ?3, NULL, ?4, ?5, 'application/pdf', ?6, ?7, ?8, ?8, NULL, ?9, 'pdf', ?10, 'imported', 'pending'
        );
        "#,
        params![
            att_id,
            unmatched.workspace_id,
            reference_id,
            unmatched.blob_id,
            unmatched.filename,
            unmatched.file_size,
            storage_path,
            now,
            hlc,
            unmatched.content_hash,
        ],
    )?;

    // Mark unmatched as matched
    conn.execute(
        "UPDATE unmatched_pdf SET status = 'matched', updated_at = ?1 WHERE id = ?2",
        params![now, unmatched_id],
    )?;

    // Enqueue background extraction
    let _ = enqueue_pdf_job(
        conn,
        &unmatched.workspace_id,
        "extract_text",
        &att_id,
        5,
        "{}",
    );

    Ok(Attachment {
        id: att_id,
        workspace_id: unmatched.workspace_id,
        reference_id: Some(reference_id.to_string()),
        page_id: None,
        blob_id: unmatched.blob_id,
        filename: unmatched.filename,
        mime_type: "application/pdf".to_string(),
        file_size: unmatched.file_size,
        path: storage_path,
        attachment_type: "pdf".to_string(),
        content_hash: Some(unmatched.content_hash),
        source: "imported".to_string(),
        text_extraction_status: "pending".to_string(),
        created_at: now.clone(),
        updated_at: now,
        deleted_at: None,
        hlc,
    })
}

pub fn create_reference_from_unmatched(
    conn: &Connection,
    unmatched_id: &str,
) -> Result<Reference, AppError> {
    let unmatched: UnmatchedPdf = conn.query_row(
        r#"
        SELECT id, workspace_id, filename, original_path, blob_id, file_size,
               content_hash, title_candidate, doi_candidate, status, created_at, updated_at
        FROM unmatched_pdf WHERE id = ?1
        "#,
        params![unmatched_id],
        |row| {
            Ok(UnmatchedPdf {
                id: row.get(0)?,
                workspace_id: row.get(1)?,
                filename: row.get(2)?,
                original_path: row.get(3)?,
                blob_id: row.get(4)?,
                file_size: row.get(5)?,
                content_hash: row.get(6)?,
                title_candidate: row.get(7)?,
                doi_candidate: row.get(8)?,
                status: row.get(9)?,
                created_at: row.get(10)?,
                updated_at: row.get(11)?,
            })
        },
    )?;

    let now = now_rfc3339();
    let hlc = generate_hlc("node0");
    let ref_id = generate_uuidv7();

    let title = unmatched
        .title_candidate
        .clone()
        .unwrap_or_else(|| unmatched.filename.trim_end_matches(".pdf").to_string());

    conn.execute(
        r#"
        INSERT INTO reference (
            id, workspace_id, item_type, title, abstract, publication_title, date,
            volume, issue, pages, publisher, language, doi, isbn, arxiv_id, pmid,
            url, citation_key, extra_fields, status, created_at, updated_at, deleted_at, hlc
        ) VALUES (
            ?1, ?2, 'journalArticle', ?3, NULL, NULL, NULL,
            NULL, NULL, NULL, NULL, NULL, ?4, NULL, NULL, NULL,
            NULL, NULL, '{}', 'to_read', ?5, ?5, NULL, ?6
        );
        "#,
        params![
            ref_id,
            unmatched.workspace_id,
            title,
            unmatched.doi_candidate,
            now,
            hlc
        ],
    )?;

    // Link PDF attachment to newly created reference
    let _ = match_unmatched_pdf(conn, unmatched_id, &ref_id)?;

    Ok(Reference {
        id: ref_id,
        workspace_id: unmatched.workspace_id,
        item_type: "journalArticle".to_string(),
        title,
        abstract_text: None,
        publication_title: None,
        date: None,
        volume: None,
        issue: None,
        pages: None,
        publisher: None,
        language: None,
        doi: unmatched.doi_candidate,
        isbn: None,
        arxiv_id: None,
        pmid: None,
        url: None,
        citation_key: None,
        extra_fields: Some("{}".to_string()),
        status: "to_read".to_string(),
        created_at: now.clone(),
        updated_at: now,
        deleted_at: None,
        hlc,
    })
}

pub fn dismiss_unmatched_pdf(conn: &Connection, unmatched_id: &str) -> Result<(), AppError> {
    let now = now_rfc3339();
    conn.execute(
        "UPDATE unmatched_pdf SET status = 'dismissed', updated_at = ?1 WHERE id = ?2",
        params![now, unmatched_id],
    )?;
    Ok(())
}
