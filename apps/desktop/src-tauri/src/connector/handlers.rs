// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::db::Db;
use crate::error::UserSafeError;
use crate::models::reference::{AddCreatorInput, CreateItemInput};
use crate::net_guard::{download_pdf, looks_like_pdf, Rules};
use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::fs;

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureCreatorPayload {
    pub name: Option<String>,
    pub first_name: Option<String>,
    pub last_name: Option<String>,
    pub role: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureMetadataPayload {
    pub item_type: String,
    pub title: String,
    pub abstract_text: Option<String>,
    pub publication_title: Option<String>,
    pub date: Option<String>,
    pub year: Option<i32>,
    pub creators: Option<Vec<CaptureCreatorPayload>>,
    pub doi: Option<String>,
    pub arxiv_id: Option<String>,
    pub pmid: Option<String>,
    pub isbn: Option<String>,
    pub url: Option<String>,
    pub pdf_url: Option<String>,
    pub volume: Option<String>,
    pub issue: Option<String>,
    pub pages: Option<String>,
    pub publisher: Option<String>,
    pub language: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureOptionsPayload {
    #[serde(default = "default_true")]
    pub save_item: bool,
    #[serde(default = "default_true")]
    pub save_pdf: bool,
    #[serde(default)]
    pub save_snapshot: bool,
    pub collection_id: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureRequestPayload {
    pub workspace_id: Option<String>,
    pub metadata: CaptureMetadataPayload,
    pub options: CaptureOptionsPayload,
    pub pdf_base64: Option<String>,
    pub snapshot_html: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureResponse {
    pub success: bool,
    pub reference_id: String,
    pub title: String,
    pub attachment_id: Option<String>,
    pub snapshot_id: Option<String>,
    pub message: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContextResponse {
    pub connected: bool,
    pub version: String,
    pub workspace_id: String,
    pub collections: Vec<ContextItem>,
    pub tags: Vec<ContextItem>,
}

#[derive(Debug, Serialize)]
pub struct ContextItem {
    pub id: String,
    pub name: String,
}

/// The first workspace of the library. There is no made-up fallback: a capture filed under an id
/// that does not exist would be refused by the database.
fn first_workspace_id(db: &Db) -> Result<String, String> {
    db.with_reader(|conn| {
        let mut stmt = conn.prepare("SELECT id FROM workspace ORDER BY created_at ASC LIMIT 1")?;
        let id: String = stmt.query_row([], |row| row.get(0))?;
        Ok(id)
    })
    .map_err(|_| "Open Notebarn once so it can set up your library, then try again.".to_string())
}

pub fn handle_context(db: &Db) -> Result<ContextResponse, String> {
    let workspace_id = first_workspace_id(db)?;

    let collections = crate::db::references::list_collections(db, &workspace_id)
        .map(|list| {
            list.into_iter()
                .map(|c| ContextItem {
                    id: c.id,
                    name: c.name,
                })
                .collect()
        })
        .unwrap_or_default();

    let tags = crate::db::references::list_tags(db, &workspace_id)
        .map(|list| {
            list.into_iter()
                .map(|t| ContextItem {
                    id: t.id,
                    name: t.name,
                })
                .collect()
        })
        .unwrap_or_default();

    Ok(ContextResponse {
        connected: true,
        version: env!("CARGO_PKG_VERSION").to_string(),
        workspace_id,
        collections,
        tags,
    })
}

pub fn handle_capture(db: &Db, payload: CaptureRequestPayload) -> Result<CaptureResponse, String> {
    let workspace_id = match payload.workspace_id.filter(|w| !w.trim().is_empty()) {
        Some(id) => id,
        None => first_workspace_id(db)?,
    };

    let m = payload.metadata;
    let opt = payload.options;

    // Convert creators
    let creators: Option<Vec<AddCreatorInput>> = m.creators.map(|list| {
        list.into_iter()
            .enumerate()
            .map(|(i, c)| {
                let mut first = c.first_name;
                let mut last = c.last_name;
                if last.is_none() && first.is_none() {
                    if let Some(n) = c.name {
                        let parsed = crate::connector::token::parse_name(&n);
                        first = parsed.0;
                        last = parsed.1;
                    }
                }
                AddCreatorInput {
                    creator_type: c.role.unwrap_or_else(|| "author".to_string()),
                    first_name: first,
                    last_name: last,
                    literal_name: None,
                    orcid: None,
                    position: Some(i as i32),
                }
            })
            .collect()
    });

    let collection_ids = opt.collection_id.map(|cid| vec![cid]);
    let tags = if opt.tags.is_empty() {
        None
    } else {
        Some(opt.tags)
    };

    let item_input = CreateItemInput {
        workspace_id: workspace_id.clone(),
        item_type: m.item_type,
        title: if m.title.trim().is_empty() {
            "Untitled Item".to_string()
        } else {
            m.title.trim().to_string()
        },
        abstract_text: m.abstract_text,
        publication_title: m.publication_title,
        date: m.date,
        volume: m.volume,
        issue: m.issue,
        pages: m.pages,
        publisher: m.publisher,
        language: m.language,
        doi: m.doi,
        isbn: m.isbn,
        arxiv_id: m.arxiv_id,
        pmid: m.pmid,
        url: m.url,
        citation_key: None,
        extra_fields: None,
        status: Some("to_read".to_string()),
        creators,
        collection_ids,
        tags,
    };

    let created_item = crate::db::references::create_item(db, item_input)
        .map_err(|e| format!("Failed to create reference item: {e}"))?;

    let ref_id = created_item.reference.id.clone();
    let mut attachment_id: Option<String> = None;
    let mut snapshot_id: Option<String> = None;

    // 1. Process PDF attachment
    let mut pdf_problem: Option<String> = None;
    if opt.save_pdf {
        let mut pdf_bytes: Option<Vec<u8>> = None;

        if let Some(b64) = payload.pdf_base64.filter(|s| !s.is_empty()) {
            match BASE64_STANDARD.decode(b64.trim()) {
                Ok(bytes) if looks_like_pdf(&bytes) => pdf_bytes = Some(bytes),
                _ => pdf_problem = Some("The file sent was not a PDF.".to_string()),
            }
        } else if let Some(pdf_url) = m.pdf_url.filter(|u| !u.is_empty()) {
            match download_page_pdf(&pdf_url) {
                Ok(bytes) => pdf_bytes = Some(bytes),
                Err(e) => pdf_problem = Some(e),
            }
        }

        if let Some(bytes) = pdf_bytes {
            let temp_path =
                std::env::temp_dir().join(format!("notebarn_{}.pdf", fastrand::u64(..)));
            if fs::write(&temp_path, bytes).is_ok() {
                let att_res = db.with_writer(|conn| {
                    crate::filestore::attach_file(
                        conn,
                        &db.paths().library_dir,
                        &workspace_id,
                        Some(&ref_id),
                        &temp_path,
                        "copy",
                    )
                });
                let _ = fs::remove_file(&temp_path);
                if let Ok(att) = att_res {
                    attachment_id = Some(att.id);
                }
            }
        }
    }

    // 2. Process HTML Snapshot attachment
    if opt.save_snapshot {
        if let Some(html) = payload.snapshot_html.filter(|s| !s.is_empty()) {
            let temp_path =
                std::env::temp_dir().join(format!("notebarn_{}.html", fastrand::u64(..)));
            if fs::write(&temp_path, html.as_bytes()).is_ok() {
                let att_res = db.with_writer(|conn| {
                    crate::filestore::attach_file(
                        conn,
                        &db.paths().library_dir,
                        &workspace_id,
                        Some(&ref_id),
                        &temp_path,
                        "copy",
                    )
                });
                let _ = fs::remove_file(&temp_path);
                if let Ok(att) = att_res {
                    snapshot_id = Some(att.id);
                }
            }
        }
    }

    Ok(CaptureResponse {
        success: true,
        reference_id: ref_id,
        title: created_item.reference.title,
        attachment_id,
        snapshot_id,
        message: Some(match pdf_problem {
            Some(problem) => format!("Saved without the PDF. {problem}"),
            None => "Captured successfully into NoteBarn".to_string(),
        }),
    })
}

/// Downloads the PDF a saved page points at (host list entry `connector_pdf`). The page chose the
/// address, so it gets the strict rules: `https`, a public host, a size cap and a time-out.
fn download_page_pdf(address: &str) -> Result<Vec<u8>, String> {
    tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|_| "The PDF could not be downloaded.".to_string())?
        .block_on(download_pdf(address, Rules::default()))
        .map_err(|e| UserSafeError::from(e).message)
}
