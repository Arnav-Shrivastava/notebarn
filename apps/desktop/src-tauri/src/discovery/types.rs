// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// One author of a work, with OpenAlex's id for them when it has one (so "Follow author" can
/// start from a row).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct WorkAuthor {
    pub name: String,
    /// Such as "A5000000001".
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub openalex_id: Option<String>,
}

/// One work as OpenAlex describes it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveryWork {
    /// Such as "W9000000001".
    pub openalex_id: String,
    /// Lower case, without the "https://doi.org/" prefix.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub doi: Option<String>,
    pub title: String,
    pub authors: Vec<WorkAuthor>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub year: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub venue: Option<String>,
    pub cited_by_count: u32,
}

/// An answer to one discovery call, with where it came from.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct WorkList {
    pub works: Vec<DiscoveryWork>,
    /// How many works match in all, when OpenAlex said (for "Cited by" lists).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub total: Option<u32>,
    /// The page this is, counting from 1.
    pub page: u32,
    pub has_more: bool,
    /// When OpenAlex answered, an RFC 3339 time. For a list built from several answers, the
    /// oldest of them.
    pub fetched_at: String,
    /// The answer came from the saved copy, not from OpenAlex just now.
    pub from_cache: bool,
    /// The saved copy is older than seven days and was shown because OpenAlex could not be asked
    /// (offline, or the day's allowance is used up).
    pub stale: bool,
    /// How many works were left out because the list was longer than the limit.
    pub left_out: u32,
}

/// How a paper is named when it is asked about. A DOI is what a person usually has; the OpenAlex
/// id is what a list row carries.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum WorkRef {
    Doi(String),
    OpenAlexId(String),
}

/// How a list of citing works is ordered.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(rename = "DiscoveryCitedBySort")]
pub enum CitedBySort {
    MostCited,
    Newest,
}

impl CitedBySort {
    pub(super) fn parameter(self) -> &'static str {
        match self {
            Self::MostCited => "cited_by_count:desc",
            Self::Newest => "publication_date:desc",
        }
    }
}

/// Why a call gave nothing. Each says what happened and what to do next.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum DiscoveryError {
    #[error("OpenAlex is switched off in Settings, so Notebarn cannot ask it. Turn it on under Online lookups.")]
    Off,
    #[error("OpenAlex has no record of this paper, so it has nothing to show for it.")]
    NotKnown,
    #[error(
        "OpenAlex can only be asked about papers with a DOI. Add one, or use Find it by title."
    )]
    NoIdentifier,
    #[error("OpenAlex's free allowance for today is used up. Nothing more is asked until it resets. Answers already saved stay available.")]
    DailyLimit {
        /// Seconds until the allowance resets, when known.
        resets_in_seconds: Option<u64>,
    },
    #[error("OpenAlex asked Notebarn to slow down. Try again in a few minutes.")]
    SlowDown { retry_after_seconds: Option<u64> },
    #[error("Notebarn could not reach OpenAlex, and nothing was saved from an earlier visit. Check the connection and try again.")]
    Offline,
    #[error("OpenAlex sent a reply Notebarn could not read. Try again later.")]
    BadReply,
    #[error("Notebarn could not save or read its stored answers: {0}")]
    Storage(String),
}

impl From<crate::error::AppError> for DiscoveryError {
    fn from(error: crate::error::AppError) -> Self {
        Self::Storage(error.to_string())
    }
}
