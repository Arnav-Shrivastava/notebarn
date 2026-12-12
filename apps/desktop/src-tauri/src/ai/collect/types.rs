// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! What the find-and-collect screens read and send. Plain data.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::ai::gateway::Preview;

/// The most a run can do, shown with the "what will be sent" preview before it starts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RunLimits {
    pub max_ai_requests: u32,
    pub max_searches: u32,
    pub results_per_search: u32,
    pub max_candidates: u32,
    pub max_steps: u32,
}

/// Where a run is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum RunState {
    /// Queued or working.
    Running,
    Done,
    /// A limit of the run was reached; what was found is kept.
    Stopped,
    /// The person stopped it; what was found is kept.
    Cancelled,
    Failed,
}

impl RunState {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Running => "running",
            Self::Done => "done",
            Self::Stopped => "stopped",
            Self::Cancelled => "cancelled",
            Self::Failed => "failed",
        }
    }

    pub fn parse(text: &str) -> Self {
        match text {
            "done" => Self::Done,
            "stopped" => Self::Stopped,
            "cancelled" => Self::Cancelled,
            "failed" => Self::Failed,
            _ => Self::Running,
        }
    }

    pub fn is_over(self) -> bool {
        self != Self::Running
    }
}

/// What a run is doing now, in the person's words.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum RunStep {
    Waiting,
    Planning,
    Searching,
    Ranking,
    Finished,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CollectStatus {
    pub run_id: String,
    pub job_id: Option<String>,
    pub database_id: String,
    pub prompt: String,
    pub state: RunState,
    pub step: RunStep,
    pub steps_done: u32,
    pub max_steps: u32,
    /// Searches and lookups run so far, and how many the plan holds (0 until it is made).
    pub searches_done: u32,
    pub searches_total: u32,
    pub candidates_found: u32,
    /// Candidates put in the database so far.
    pub candidates_staged: u32,
    pub ai_requests: u32,
    pub max_ai_requests: u32,
    #[ts(type = "number")]
    pub input_tokens: u64,
    #[ts(type = "number")]
    pub output_tokens: u64,
    /// Why a run stopped early or failed, in words for the person.
    pub note: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(
    tag = "status",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
pub enum CollectOutcome {
    /// The workspace chose "Don't ask again", so the run started.
    Started { run: CollectStarted },
    /// Show this preview and the limits, then call `confirm_collect_run`.
    NeedsConsent { preview: Preview, limits: RunLimits },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CollectStarted {
    pub run_id: String,
    pub job_id: String,
    pub database_id: String,
}

/// What happened to one candidate when the person asked to add it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum AddOutcome {
    Added,
    /// It was in the library already (by DOI or title), so nothing was made.
    AlreadyInLibrary,
    /// It could not be added; the message says why.
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AddedCandidate {
    pub row_id: String,
    pub outcome: AddOutcome,
    pub reference_id: Option<String>,
    pub message: Option<String>,
}
