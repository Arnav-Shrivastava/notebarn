// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::models::{Database, Page};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// The built-in Projects and Tasks databases of a workspace.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowDatabases {
    pub projects: Database,
    pub tasks: Database,
}

pub const INBOX_KINDS: [&str; 4] = ["note", "task", "link", "doi"];

/// Something captured quickly that has not been filed yet.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct InboxItem {
    pub id: String,
    pub workspace_id: String,
    /// `note`, `task`, `link` or `doi`.
    pub kind: String,
    pub body: String,
    /// `new`, `filed` or `dismissed`.
    pub status: String,
    pub filed_type: Option<String>,
    pub filed_id: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CreateInboxItemInput {
    pub workspace_id: String,
    pub body: String,
    /// Left out, the kind is guessed from the text (a DOI, a link, or a note).
    #[ts(optional)]
    pub kind: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInboxItemInput {
    #[ts(optional)]
    pub body: Option<String>,
    #[ts(optional)]
    pub kind: Option<String>,
}

/// A daily note page, and whether this call created it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct DailyNoteResult {
    pub page: Page,
    pub date: String,
    pub created: bool,
}

/// A day that has a daily note, for the calendar picker.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct DailyNoteDay {
    pub date: String,
    pub page_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SampleRecordInput {
    /// `page`, `reference`, `collection` or `row`.
    pub entity_type: String,
    pub entity_id: String,
}

/// What "Clear sample data" would remove (or did remove).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SampleDataSummary {
    #[ts(type = "number")]
    pub pages: i64,
    #[ts(type = "number")]
    pub references: i64,
    #[ts(type = "number")]
    pub collections: i64,
    #[ts(type = "number")]
    pub rows: i64,
}

/// A task whose reminder time has arrived.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct DueReminder {
    pub row_id: String,
    pub workspace_id: String,
    pub title: String,
    /// When the task is due, local time, `YYYY-MM-DDTHH:MM`.
    pub due_at: String,
    /// When the reminder was meant to fire, local time, `YYYY-MM-DDTHH:MM:SS`.
    pub fire_at: String,
}

/// Whether the Quick Capture shortcut could be registered with the operating system.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct QuickCaptureStatus {
    pub shortcut: String,
    pub registered: bool,
    /// Why registration failed, in words a person can act on. Empty when it worked.
    pub problem: Option<String>,
}

/// A page in the Trash that was deleted on its own or as the top of a deleted branch, with the
/// number of sub-pages that were deleted along with it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct TrashedPage {
    pub page: Page,
    #[ts(type = "number")]
    pub descendants: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct TrashedReference {
    pub id: String,
    pub title: String,
    pub item_type: String,
    pub deleted_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct TrashedRow {
    pub id: String,
    pub database_id: String,
    pub database_name: String,
    pub title: String,
    pub deleted_at: String,
}

/// A database in the Trash. Its rows go with it and come back with it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct TrashedDatabase {
    pub id: String,
    pub name: String,
    #[ts(type = "number")]
    pub row_count: i64,
    pub deleted_at: String,
}

/// Everything in the Trash of a workspace, by kind.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct TrashContents {
    pub pages: Vec<TrashedPage>,
    pub references: Vec<TrashedReference>,
    pub rows: Vec<TrashedRow>,
    pub databases: Vec<TrashedDatabase>,
    pub canvases: Vec<crate::models::TrashedCanvas>,
    /// Items and connectors deleted from a canvas, one entry per delete.
    pub canvas_items: Vec<crate::models::TrashedCanvasItems>,
}

/// What an automatic or manual purge removed.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct PurgeReport {
    #[ts(type = "number")]
    pub pages: i64,
    #[ts(type = "number")]
    pub references: i64,
    #[ts(type = "number")]
    pub rows: i64,
    #[ts(type = "number")]
    pub databases: i64,
    #[ts(type = "number")]
    pub canvases: i64,
    #[ts(type = "number")]
    pub canvas_items: i64,
}
