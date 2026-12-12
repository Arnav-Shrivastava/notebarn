// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! What the matrix screens read and send. Plain data.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::ai::gateway::Preview;

/// What kind of cell a column holds, as far as filling goes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum CellKind {
    Text,
    Number,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CellRef {
    pub row_id: String,
    pub property_id: String,
}

/// What a fill would do with one cell.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum CellPlanState {
    /// Empty (or an earlier AI value nobody has confirmed): it will be filled.
    Fill,
    /// The person has a value here and chose Replace for it.
    Replace,
    /// The person's own (or confirmed) value stays. Choose Replace to change it.
    KeepsValue,
    /// The row's paper has no PDF text.
    NoPdf,
    /// The paper or its file is marked No AI.
    MarkedNoAi,
    /// The row is not linked to a paper.
    NoPaper,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct PlannedCell {
    pub property_id: String,
    pub name: String,
    pub state: CellPlanState,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct PlannedRow {
    pub row_id: String,
    pub title: String,
    /// "pages 1 to 6 and 25 to 30 of 30": what will be read, when anything will.
    pub pages: Option<String>,
    pub cells: Vec<PlannedCell>,
}

/// Everything a fill would do, shown with the "what will be sent" preview.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct FillPlan {
    pub database_id: String,
    pub rows: Vec<PlannedRow>,
    /// How many requests it takes: one for each paper that has something to fill.
    pub requests: u32,
    pub cells_to_fill: u32,
    /// Cells that already hold a value and are left alone.
    pub cells_kept: u32,
}

/// What starting a fill returns.
// One of these exists for the length of one click, so the size difference costs nothing.
#[allow(clippy::large_enum_variant)]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(
    tag = "status",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
pub enum FillOutcome {
    /// Show the plan and this preview, then call `confirm_matrix_fill`.
    NeedsConsent { plan: FillPlan, preview: Preview },
    /// The workspace chose "Don't ask again", so the job is already running.
    Started { plan: FillPlan, job_id: String },
    /// Nothing in the chosen cells can be filled (see the plan for why).
    NothingToFill { plan: FillPlan },
}

/// How one row of a running fill is going.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum RowState {
    Waiting,
    Done,
    Failed,
    /// Nothing was sent for this row, and why is in its message.
    Skipped,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum CellOutcome {
    Filled,
    NotReported,
    /// The cell held a value of its own by the time the answer came, so it was left alone.
    Kept,
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CellStatus {
    pub property_id: String,
    pub outcome: CellOutcome,
    pub message: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RowStatus {
    pub row_id: String,
    pub title: String,
    pub state: RowState,
    pub message: Option<String>,
    pub cells: Vec<CellStatus>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct FillStatus {
    pub job_id: String,
    pub database_id: String,
    /// queued, running, completed, failed or cancelled.
    pub state: String,
    pub progress: f64,
    pub rows: Vec<RowStatus>,
    /// Why the whole fill stopped, when it did.
    pub message: Option<String>,
}
