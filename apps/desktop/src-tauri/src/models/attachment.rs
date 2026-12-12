// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct BlobRecord {
    pub id: String,
    pub workspace_id: Option<String>,
    pub sha256: String,
    pub byte_size: i64,
    pub mime_type: String,
    pub storage_path: String,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
    pub hlc: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Attachment {
    pub id: String,
    pub workspace_id: String,
    pub reference_id: Option<String>,
    pub page_id: Option<String>,
    pub blob_id: Option<String>,
    pub filename: String,
    pub mime_type: String,
    pub file_size: i64,
    pub path: Option<String>,
    pub attachment_type: String,
    pub content_hash: Option<String>,
    pub source: String,
    pub text_extraction_status: String,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
    pub hlc: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Annotation {
    pub id: String,
    pub workspace_id: String,
    pub attachment_id: String,
    pub page_number: i32,
    pub annotation_type: String,
    pub text: Option<String>,
    pub comment: Option<String>,
    pub color: Option<String>,
    pub position_data: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
    pub hlc: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CreateAnnotationInput {
    pub workspace_id: String,
    pub attachment_id: String,
    pub page_number: i32,
    pub annotation_type: String,
    pub text: Option<String>,
    pub comment: Option<String>,
    pub color: Option<String>,
    pub position_data: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct UpdateAnnotationInput {
    pub comment: Option<String>,
    pub color: Option<String>,
    pub position_data: Option<String>,
}
