// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct HighlightCard {
    pub id: String,
    pub workspace_id: String,
    pub reference_id: Option<String>,
    pub attachment_id: Option<String>,
    pub page_id: Option<String>,
    pub annotation_id: Option<String>,
    pub page_number: i32,
    pub quote: String,
    pub comment: Option<String>,
    pub color: Option<String>,
    pub citation_chip: Option<String>,
    pub tags: Option<String>,
    pub is_source_missing: bool,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
    pub hlc: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CreateHighlightCardInput {
    pub workspace_id: String,
    pub reference_id: Option<String>,
    pub attachment_id: Option<String>,
    pub page_id: Option<String>,
    pub annotation_id: Option<String>,
    pub page_number: i32,
    pub quote: String,
    pub comment: Option<String>,
    pub color: Option<String>,
    pub citation_chip: Option<String>,
    pub tags: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct LibraryHighlightItem {
    pub id: String,
    pub annotation_id: String,
    pub workspace_id: String,
    pub reference_id: Option<String>,
    pub reference_title: Option<String>,
    pub citation_key: Option<String>,
    pub attachment_id: String,
    pub page_number: i32,
    pub annotation_type: String,
    pub text: Option<String>,
    pub comment: Option<String>,
    pub color: Option<String>,
    pub position_data: Option<String>,
    pub tags: Option<String>,
    pub card_id: Option<String>,
    pub created_at: String,
}
