// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::models::{ItemDetail, ItemSummary};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateGroup {
    pub id: String,
    pub items: Vec<ItemSummary>,
    pub confidence: f64,
    pub match_type: String,
    pub match_details: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct MergeFieldChoices {
    pub title: Option<String>,
    pub item_type: Option<String>,
    pub abstract_text: Option<String>,
    pub publication_title: Option<String>,
    pub date: Option<String>,
    pub volume: Option<String>,
    pub issue: Option<String>,
    pub pages: Option<String>,
    pub publisher: Option<String>,
    pub language: Option<String>,
    pub doi: Option<String>,
    pub isbn: Option<String>,
    pub arxiv_id: Option<String>,
    pub pmid: Option<String>,
    pub url: Option<String>,
    pub citation_key: Option<String>,
    pub extra_fields: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct MergeReferencesInput {
    pub workspace_id: String,
    pub primary_reference_id: String,
    pub secondary_reference_id: String,
    pub field_choices: MergeFieldChoices,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct MergeResult {
    pub merge_log_id: String,
    pub primary_item: ItemDetail,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct MergeLogEntry {
    pub id: String,
    pub workspace_id: String,
    pub primary_reference_id: String,
    pub merged_reference_id: String,
    pub merged_snapshot_json: String,
    pub field_choices_json: String,
    pub merged_at: String,
    pub hlc: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct DismissDuplicateInput {
    pub workspace_id: String,
    pub reference_a_id: String,
    pub reference_b_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateDismissal {
    pub id: String,
    pub workspace_id: String,
    pub reference_a_id: String,
    pub reference_b_id: String,
    pub created_at: String,
    pub hlc: String,
}
