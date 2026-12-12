// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Link {
    pub id: String,
    pub workspace_id: String,
    pub source_id: String,
    pub source_type: String,
    pub target_id: String,
    pub target_type: String,
    pub link_type: String,
    pub label: Option<String>,
    pub context: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
    pub hlc: String,
}

/// A link found in a page's document by the editor.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedLink {
    pub target_id: String,
    /// `page`, `reference`, `highlight_card`, `canvas` or `annotation`.
    pub target_type: String,
    /// `wikilink`, `mention`, `citation` or `quote`.
    pub link_type: String,
    pub label: Option<String>,
    /// About 100 characters of text around the link.
    pub context: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SyncPageLinksInput {
    pub workspace_id: String,
    pub page_id: String,
    pub links: Vec<ExtractedLink>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SyncPageLinksResult {
    pub added: u32,
    pub updated: u32,
    pub removed: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Backlink {
    pub link_id: String,
    pub source_id: String,
    pub source_type: String,
    pub source_title: String,
    pub link_type: String,
    pub context: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct LinkSuggestion {
    pub id: String,
    pub target_type: String,
    pub title: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct BrokenLink {
    pub link_id: String,
    pub source_id: String,
    pub source_title: String,
    pub target_id: String,
    pub target_type: String,
    pub label: Option<String>,
    /// `deleted` when the target is in the trash, `missing` when it no longer exists.
    pub reason: String,
    pub suggestions: Vec<LinkSuggestion>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct UnlinkedMention {
    pub page_id: String,
    pub page_title: String,
    pub snippet: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct GraphNode {
    pub id: String,
    /// `page`, `reference`, `highlight_card` or (a graph of canvas items) `canvas_item`.
    pub node_type: String,
    pub label: String,
    /// Collection name for references and cards, used to colour and filter nodes.
    pub group: Option<String>,
    pub degree: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct GraphEdge {
    pub source: String,
    pub target: String,
    /// `link`, `citation`, `quote` or `relation`; for canvas items `connector` or `link`.
    pub edge_type: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct GraphData {
    pub nodes: Vec<GraphNode>,
    pub edges: Vec<GraphEdge>,
}
