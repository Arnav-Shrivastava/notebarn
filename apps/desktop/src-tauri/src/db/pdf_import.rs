// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Adds a PDF to the library: the file is copied into the library's file store and a reference
//! with its attachment is created for it, in one step. If any part fails, nothing is kept.

use crate::db::databases::NODE_ID;
use crate::db::references::{get_item, insert_item};
use crate::db::Db;
use crate::error::AppError;
use crate::filestore::store_bytes;
use crate::models::{generate_hlc, generate_uuidv7, now_rfc3339, CreateItemInput, ItemDetail};
use crate::queue::background::enqueue_pdf_job;
use rusqlite::params;
use std::path::{Path, PathBuf};

/// The largest PDF the library takes, as the add dialog tells people.
pub const MAX_PDF_BYTES: usize = 100 * 1024 * 1024;

/// How far into a file the `%PDF-` marker may start; readers accept some leading bytes.
const PDF_MARKER_WINDOW: usize = 1024;

/// The request header that carries the workspace, title and file name, form-encoded, while the
/// request body carries the PDF's bytes.
pub const IMPORT_PDF_HEADER: &str = "x-notebarn-import";

#[derive(Debug, Default, PartialEq, Eq)]
pub struct ImportPdfInput {
    pub workspace_id: String,
    /// The title people typed. When empty, the file name without its extension is used.
    pub title: Option<String>,
    /// The name of the chosen file. Only its last part is kept.
    pub filename: String,
}

impl ImportPdfInput {
    /// Reads the form-encoded `workspaceId`, `title` and `filename` from the import header.
    pub fn from_header(header: &str) -> Self {
        let mut input = Self::default();
        for (key, value) in url::form_urlencoded::parse(header.as_bytes()) {
            match key.as_ref() {
                "workspaceId" => input.workspace_id = value.into_owned(),
                "title" => input.title = Some(value.into_owned()),
                "filename" => input.filename = value.into_owned(),
                _ => {}
            }
        }
        input
    }
}

/// Copies the PDF into the library and creates a reference with the PDF attached, then queues
/// its text for extraction. Returns the new item.
pub fn import_pdf(db: &Db, input: ImportPdfInput, bytes: &[u8]) -> Result<ItemDetail, AppError> {
    if input.workspace_id.trim().is_empty() {
        return Err(AppError::Validation(
            "Open a workspace before adding a PDF.".to_string(),
        ));
    }
    check_pdf_bytes(bytes)?;

    let filename = clean_filename(&input.filename);
    let title = input
        .title
        .as_deref()
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| file_stem(&filename));

    let library_dir = db.paths().library_dir.clone();
    let mut new_file: Option<PathBuf> = None;

    let result = db.with_writer(|conn| {
        let tx = conn.transaction()?;

        let (blob, disk_path, already_stored) = store_bytes(
            &library_dir,
            &tx,
            &input.workspace_id,
            bytes,
            &filename,
            "application/pdf",
        )?;
        if !already_stored {
            new_file = Some(disk_path);
        }

        let reference_id = insert_item(
            &tx,
            CreateItemInput {
                workspace_id: input.workspace_id.clone(),
                item_type: "preprint".to_string(),
                title,
                abstract_text: None,
                publication_title: None,
                date: None,
                volume: None,
                issue: None,
                pages: None,
                publisher: None,
                language: None,
                doi: None,
                isbn: None,
                arxiv_id: None,
                pmid: None,
                url: None,
                citation_key: None,
                extra_fields: None,
                status: Some("to_read".to_string()),
                creators: None,
                collection_ids: None,
                tags: Some(vec!["pdf".to_string()]),
            },
        )?;

        let attachment_id = generate_uuidv7();
        let now = now_rfc3339();
        tx.execute(
            r#"
            INSERT INTO attachment (
                id, workspace_id, reference_id, page_id, blob_id, filename,
                mime_type, file_size, path, created_at, updated_at, deleted_at, hlc,
                attachment_type, content_hash, source, text_extraction_status
            ) VALUES (
                ?1, ?2, ?3, NULL, ?4, ?5, 'application/pdf', ?6, ?7, ?8, ?8, NULL, ?9,
                'pdf', ?10, 'copied', 'pending'
            );
            "#,
            params![
                attachment_id,
                input.workspace_id,
                reference_id,
                blob.id,
                filename,
                blob.byte_size,
                blob.storage_path,
                now,
                generate_hlc(NODE_ID),
                blob.sha256,
            ],
        )?;

        enqueue_pdf_job(
            &tx,
            &input.workspace_id,
            "extract_text",
            &attachment_id,
            5,
            "{}",
        )?;

        tx.commit()?;
        Ok(reference_id)
    });

    match result {
        Ok(reference_id) => get_item(db, &reference_id),
        Err(err) => {
            if let Some(path) = new_file {
                let _ = std::fs::remove_file(path);
            }
            Err(err)
        }
    }
}

fn check_pdf_bytes(bytes: &[u8]) -> Result<(), AppError> {
    if bytes.is_empty() {
        return Err(AppError::Validation(
            "This file is empty. Choose a PDF that opens in a PDF reader.".to_string(),
        ));
    }
    if bytes.len() > MAX_PDF_BYTES {
        return Err(AppError::Validation(
            "This PDF is larger than 100 MB. Choose a smaller file.".to_string(),
        ));
    }
    let window = &bytes[..bytes.len().min(PDF_MARKER_WINDOW)];
    if !window.windows(5).any(|w| w == b"%PDF-") {
        return Err(AppError::Validation(
            "This file is not a PDF. Choose a file that opens in a PDF reader.".to_string(),
        ));
    }
    Ok(())
}

fn clean_filename(raw: &str) -> String {
    let last = raw
        .rsplit(['/', '\\'])
        .next()
        .map(str::trim)
        .unwrap_or_default();
    if last.is_empty() {
        "document.pdf".to_string()
    } else {
        last.to_string()
    }
}

fn file_stem(filename: &str) -> String {
    Path::new(filename)
        .file_stem()
        .map(|s| s.to_string_lossy().trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Untitled PDF".to_string())
}
