// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::discovery::{DiscoveryError, WorkAuthor};
use crate::error::AppError;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum FollowKind {
    Author,
    Topic,
    Seed,
    Search,
}

impl FollowKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Author => "author",
            Self::Topic => "topic",
            Self::Seed => "seed",
            Self::Search => "search",
        }
    }

    pub fn from_stored(text: &str) -> Option<Self> {
        match text {
            "author" => Some(Self::Author),
            "topic" => Some(Self::Topic),
            "seed" => Some(Self::Seed),
            "search" => Some(Self::Search),
            _ => None,
        }
    }

    /// The letter an OpenAlex id of this kind starts with.
    pub fn id_letter(self) -> Option<char> {
        match self {
            Self::Author => Some('A'),
            Self::Topic => Some('T'),
            Self::Seed => Some('W'),
            Self::Search => None,
        }
    }
}

/// What narrows a followed search.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
pub struct Filters {
    #[ts(optional)]
    pub year_from: Option<i32>,
    #[ts(optional)]
    pub year_to: Option<i32>,
    /// One of article, book, book-chapter, dissertation, preprint, review.
    #[ts(optional)]
    pub work_type: Option<String>,
}

pub const WORK_TYPES: &[&str] = &[
    "article",
    "book",
    "book-chapter",
    "dissertation",
    "preprint",
    "review",
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Follow {
    pub id: String,
    pub workspace_id: String,
    pub kind: FollowKind,
    pub label: String,
    #[ts(optional)]
    pub openalex_id: Option<String>,
    #[ts(optional)]
    pub query_text: Option<String>,
    pub filters: Filters,
    pub enabled: bool,
    pub interval_hours: u32,
    #[ts(optional)]
    pub last_checked_at: Option<String>,
    #[ts(optional)]
    pub last_attempt_at: Option<String>,
    #[ts(optional)]
    pub last_result_count: Option<u32>,
    /// Why the last check failed (`offline`, `limit`, `unreadable`), when it did.
    #[ts(optional)]
    pub last_error_kind: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct NewFollow {
    pub workspace_id: String,
    pub kind: FollowKind,
    pub label: String,
    #[serde(default)]
    #[ts(optional)]
    pub openalex_id: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub query_text: Option<String>,
    #[serde(default)]
    pub filters: Filters,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(rename = "FeedItemState")]
pub enum FeedState {
    New,
    Seen,
    Saved,
    Dismissed,
}

impl FeedState {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::New => "new",
            Self::Seen => "seen",
            Self::Saved => "saved",
            Self::Dismissed => "dismissed",
        }
    }

    pub fn from_stored(text: &str) -> Self {
        match text {
            "seen" => Self::Seen,
            "saved" => Self::Saved,
            "dismissed" => Self::Dismissed,
            _ => Self::New,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct FeedItem {
    pub id: String,
    pub workspace_id: String,
    pub follow_id: String,
    /// The follow that found it. A deleted follow's saved items say so.
    pub follow_label: String,
    pub openalex_id: String,
    #[ts(optional)]
    pub doi: Option<String>,
    pub title: String,
    pub authors: Vec<WorkAuthor>,
    #[ts(optional)]
    pub year: Option<i32>,
    #[ts(optional)]
    pub venue: Option<String>,
    #[ts(optional)]
    pub abstract_snippet: Option<String>,
    pub first_seen_at: String,
    pub state: FeedState,
}

/// Which feed items to list.
#[derive(Debug, Clone, Default, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
pub struct FeedFilter {
    #[ts(optional)]
    pub follow_id: Option<String>,
    #[ts(optional)]
    pub state: Option<FeedState>,
}

/// Why a follow could not be made or changed.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum FollowError {
    #[error("Give the follow a name you will recognise.")]
    NoLabel,
    #[error("This follow needs an OpenAlex id of the right kind. Pick one from the list.")]
    BadId,
    #[error("Type the words to search for.")]
    NoWords,
    #[error(
        "That is not a type of work OpenAlex knows. Choose one from the list or leave it empty."
    )]
    BadType,
    #[error(
        "A follow is checked at most once a day, so the interval cannot be shorter than 24 hours."
    )]
    IntervalTooShort,
    #[error("This follow no longer exists.")]
    NotFound,
    #[error("The file is not a list of follows that Notebarn wrote.")]
    BadFile,
    #[error("{0}")]
    Storage(String),
}

impl From<AppError> for FollowError {
    fn from(error: AppError) -> Self {
        Self::Storage(error.to_string())
    }
}

impl From<rusqlite::Error> for FollowError {
    fn from(error: rusqlite::Error) -> Self {
        Self::Storage(error.to_string())
    }
}

impl From<DiscoveryError> for FollowError {
    fn from(error: DiscoveryError) -> Self {
        Self::Storage(error.to_string())
    }
}
