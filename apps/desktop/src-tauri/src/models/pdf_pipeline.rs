// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct PdfPageText {
    pub id: String,
    pub attachment_id: String,
    pub page_number: i32,
    pub text: String,
    pub is_ocr: bool,
    pub word_count: i32,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct BackgroundJob {
    pub id: String,
    pub workspace_id: String,
    pub job_type: String, // "extract_text", "thumbnail", "sniff_metadata", "ocr"
    pub entity_id: String,
    pub priority: i32,
    pub status: String, // "queued", "running", "completed", "failed", "cancelled"
    pub progress: f64,
    pub attempts: i32,
    pub max_attempts: i32,
    pub error_message: Option<String>,
    pub payload_json: String,
    pub created_at: String,
    pub updated_at: String,
    pub started_at: Option<String>,
    pub completed_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct UnmatchedPdf {
    pub id: String,
    pub workspace_id: String,
    pub filename: String,
    pub original_path: String,
    pub blob_id: Option<String>,
    pub file_size: i64,
    pub content_hash: String,
    pub title_candidate: Option<String>,
    pub doi_candidate: Option<String>,
    pub status: String, // "pending", "matched", "dismissed"
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct PdfSearchHit {
    pub attachment_id: String,
    pub reference_id: Option<String>,
    pub reference_title: Option<String>,
    pub filename: String,
    pub page_number: i32,
    pub snippet: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct StoreAttachmentInput {
    pub workspace_id: String,
    pub reference_id: Option<String>,
    pub file_path: String,
    pub link_mode: String, // "copy" or "link"
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentStatus {
    pub attachment_id: String,
    pub filename: String,
    pub exists_on_disk: bool,
    pub is_missing: bool,
    pub storage_path: Option<String>,
    pub file_size: i64,
    pub content_hash: Option<String>,
    pub source: String,
    pub text_extraction_status: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct WatchedFolderConfig {
    pub folders: Vec<String>,
    pub enabled: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct OcrConfig {
    pub language_pack: String, // default: "eng"
    pub available: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct OpenAccessPdfResult {
    pub reference_id: String,
    pub doi: String,
    pub is_oa: bool,
    pub pdf_url: Option<String>,
    pub landing_page_url: Option<String>,
    pub host_type: Option<String>,
    pub license: Option<String>,
    pub version: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct InstitutionalProxyConfig {
    pub proxy_url: String,
    pub enabled: bool,
}

/// What Settings, Search shows about the background worker.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct BackgroundWorkStatus {
    /// The person paused background work.
    pub paused: bool,
    /// Jobs waiting to run, of the kinds this version can run.
    #[ts(type = "number")]
    pub queued: i64,
    /// Jobs running now.
    #[ts(type = "number")]
    pub running: i64,
    /// Jobs that failed and will not be retried by themselves.
    #[ts(type = "number")]
    pub failed: i64,
    /// The person has already seen the one-time notice about background reading.
    pub notice_seen: bool,
    /// Scanned pages (pictures of text) waiting to be read, being read and read.
    pub ocr: crate::reader::ocr::OcrStatus,
}
