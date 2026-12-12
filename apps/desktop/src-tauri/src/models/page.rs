// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Page {
    pub id: String,
    pub workspace_id: String,
    pub parent_page_id: Option<String>,
    pub title: String,
    pub icon: Option<String>,
    pub cover_url: Option<String>,
    pub is_favorite: bool,
    pub position: f64,
    pub order_key: String,
    pub page_font: String,
    pub width: String,
    pub is_locked: bool,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
    pub hlc: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CreatePageInput {
    pub workspace_id: String,
    #[ts(type = "string | null", optional)]
    pub parent_page_id: Option<String>,
    pub title: String,
    #[ts(type = "string | null", optional)]
    pub icon: Option<String>,
    #[ts(type = "string | null", optional)]
    pub cover_url: Option<String>,
    #[ts(type = "number | null", optional)]
    pub position: Option<f64>,
    #[ts(optional)]
    pub order_key: Option<String>,
    #[ts(optional)]
    pub page_font: Option<String>,
    #[ts(optional)]
    pub width: Option<String>,
    #[ts(optional)]
    pub is_locked: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct UpdatePageInput {
    #[ts(type = "string | null", optional)]
    pub title: Option<String>,
    #[ts(type = "string | null", optional)]
    pub parent_page_id: Option<String>,
    #[ts(type = "string | null", optional)]
    pub icon: Option<String>,
    #[ts(type = "string | null", optional)]
    pub cover_url: Option<String>,
    #[ts(type = "boolean | null", optional)]
    pub is_favorite: Option<bool>,
    #[ts(type = "number | null", optional)]
    pub position: Option<f64>,
    #[ts(optional)]
    pub order_key: Option<String>,
    #[ts(optional)]
    pub page_font: Option<String>,
    #[ts(optional)]
    pub width: Option<String>,
    #[ts(optional)]
    pub is_locked: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct PageYjsSnapshot {
    pub id: String,
    pub workspace_id: String,
    pub page_id: String,
    pub doc_binary: Vec<u8>,
    pub state_vector: Option<Vec<u8>>,
    pub created_at: String,
    pub hlc: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct PageYjsUpdate {
    pub id: String,
    pub workspace_id: String,
    pub page_id: String,
    pub update_binary: Vec<u8>,
    pub created_at: String,
    pub hlc: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct PageVersion {
    pub id: String,
    pub workspace_id: String,
    pub page_id: String,
    pub title: String,
    pub doc_binary: Vec<u8>,
    pub word_count: i64,
    pub snapshot_reason: String,
    pub created_at: String,
    pub hlc: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct PageVersionSummary {
    pub id: String,
    pub page_id: String,
    pub title: String,
    pub word_count: i64,
    pub snapshot_reason: String,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SavePageYjsUpdateInput {
    pub workspace_id: String,
    pub page_id: String,
    pub update_binary: Vec<u8>,
    pub plain_text: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct PageYjsDocResponse {
    pub page_id: String,
    pub snapshot: Option<Vec<u8>>,
    pub updates: Vec<Vec<u8>>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CompactPageYjsUpdatesInput {
    pub workspace_id: String,
    pub page_id: String,
    pub doc_binary: Vec<u8>,
    pub state_vector: Option<Vec<u8>>,
    pub plain_text: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CreatePageVersionInput {
    pub workspace_id: String,
    pub page_id: String,
    pub title: String,
    pub doc_binary: Vec<u8>,
    pub word_count: Option<i64>,
    pub snapshot_reason: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CreatePageFromTemplateInput {
    pub workspace_id: String,
    pub parent_page_id: Option<String>,
    pub template_name: String,
    pub title: Option<String>,
}
