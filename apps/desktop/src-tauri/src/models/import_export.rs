// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SourceRecord {
    pub id: String,
    pub workspace_id: String,
    pub source_system: String,
    pub source_key: String,
    pub entity_type: String,
    pub entity_id: String,
    pub content_hash: Option<String>,
    pub imported_at: String,
    pub updated_at: String,
    pub hlc: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ImportPreview {
    pub format: String,
    pub total_items: usize,
    pub creators_count: usize,
    pub collections_count: usize,
    pub tags_count: usize,
    pub attachments_count: usize,
    pub notes_count: usize,
    pub sample_titles: Vec<String>,
    pub warnings: Vec<String>,
    pub unmapped_fields: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ImportReport {
    pub format: String,
    pub total_found: usize,
    pub imported_items: usize,
    pub skipped_items: usize,
    pub imported_creators: usize,
    pub imported_collections: usize,
    pub imported_tags: usize,
    pub imported_attachments: usize,
    pub imported_notes: usize,
    pub imported_annotations: usize,
    pub warnings: Vec<String>,
    pub unmapped_fields: Vec<String>,
    pub report_note_id: Option<String>,
    pub duration_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ExportOptions {
    pub format: String,
    pub workspace_id: String,
    pub item_ids: Option<Vec<String>>,
    pub collection_id: Option<String>,
    pub citation_key_pattern: Option<String>,
}
