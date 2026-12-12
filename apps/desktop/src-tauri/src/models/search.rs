// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::models::{BackgroundJob, BackgroundWorkStatus};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum SearchScope {
    Library,
    PdfText,
    Highlight,
    Note,
    Page,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SearchFilters {
    pub collection_id: Option<String>,
    pub tag: Option<String>,
    pub year_min: Option<i32>,
    pub year_max: Option<i32>,
    pub author: Option<String>,
    pub item_type: Option<String>,
    pub status: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SearchQueryInput {
    pub workspace_id: String,
    pub raw_query: String,
    pub scopes: Option<Vec<SearchScope>>,
    pub filters: Option<SearchFilters>,
    pub limit: Option<usize>,
    pub offset: Option<usize>,
}

/// How a result was found.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum MatchedBy {
    /// The words of the search are in it.
    Words,
    /// It means about the same as the search, though it may use other words.
    Meaning,
    /// Both.
    Both,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SearchResultItem {
    pub id: String,
    pub entity_type: SearchScope,
    pub title: String,
    pub subtitle: Option<String>,
    pub snippet: Option<String>,
    pub page_number: Option<i32>,
    pub reference_id: Option<String>,
    pub attachment_id: Option<String>,
    pub annotation_id: Option<String>,
    pub score: f64,
    pub date: Option<String>,
    pub tags: Vec<String>,
    pub matched_by: MatchedBy,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SearchResponse {
    pub results: Vec<SearchResultItem>,
    pub total_count: usize,
    pub execution_time_ms: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SavedSearch {
    pub id: String,
    pub workspace_id: String,
    pub name: String,
    pub query: String,
    pub scopes: Vec<SearchScope>,
    pub filters: SearchFilters,
    pub count: Option<usize>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CreateSavedSearchInput {
    pub workspace_id: String,
    pub name: String,
    pub query: String,
    pub scopes: Vec<SearchScope>,
    pub filters: Option<SearchFilters>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct UpdateSavedSearchInput {
    pub id: String,
    pub name: Option<String>,
    pub query: Option<String>,
    pub scopes: Option<Vec<SearchScope>>,
    pub filters: Option<SearchFilters>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RecentSearch {
    pub id: String,
    pub workspace_id: String,
    pub query: String,
    pub scopes: Vec<SearchScope>,
    pub filters: SearchFilters,
    pub used_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SearchIntegrityReport {
    pub ok: bool,
    pub reference_count: i64,
    pub pdf_page_count: i64,
    pub annotation_count: i64,
    pub note_count: i64,
    pub page_count: i64,
    pub errors: Vec<String>,
    /// Passages in the search-by-meaning index, or `None` when it is not available.
    #[ts(type = "number | null")]
    pub semantic_chunk_count: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RebuildIndexReport {
    pub ok: bool,
    pub references_indexed: i64,
    pub pdf_pages_indexed: i64,
    pub annotations_indexed: i64,
    pub notes_indexed: i64,
    pub pages_indexed: i64,
    pub elapsed_ms: f64,
    /// The background job that rebuilds the search-by-meaning index, when one was started. Its
    /// progress is in the job list and it can be cancelled there.
    pub semantic_job_id: Option<String>,
}

/// What Settings, Search shows.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SearchIndexStatus {
    pub semantic: crate::search::embedding::SemanticStatus,
    pub worker: BackgroundWorkStatus,
    /// The rebuild of the search-by-meaning index that is waiting or running, if any.
    pub rebuild_job: Option<BackgroundJob>,
}
