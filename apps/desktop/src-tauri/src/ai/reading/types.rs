// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! What reading help takes and gives back.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::ai::chat::answer::Declined;
use crate::ai::chat::{ChatClaim, ChatPassage};
use crate::ai::Preview;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum ReadingTask {
    Summary,
    KeyClaims,
    Methods,
    Glossary,
    /// Only ever the result of `explain_selection`; `run_reading_help` refuses it.
    Explain,
}

/// Where a selection was made.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(
    tag = "kind",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
pub enum ExplainSource {
    /// A page of a PDF in the reader.
    Reader {
        attachment_id: String,
        #[ts(type = "number")]
        page_number: i64,
    },
    /// A page in the editor.
    Editor { page_id: String },
}

/// One part of a reading-help result: what one request produced. A short paper is one part; a long
/// one is several, each its own request, and the panel puts them together in page order.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ReadingPart {
    pub task: ReadingTask,
    /// Which part this is, counting from 0, and how many there are.
    pub part: u32,
    pub parts: u32,
    pub first_page: u32,
    pub last_page: u32,
    /// Items with the pages they rest on. Never empty when `declined` is None.
    pub items: Vec<ChatClaim>,
    /// Every page that was offered for this part, with whether it was sent. Items cite these.
    pub passages: Vec<ChatPassage>,
    /// Items the model wrote that were left out because they did not cite a page that was sent.
    pub dropped: u32,
    pub declined: Option<Declined>,
    pub model: Option<String>,
}

/// A reference read from the paper's own list. Unchecked: it is what the model read.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ListedReference {
    pub title: String,
    pub authors: Vec<String>,
    pub year: Option<i32>,
    pub doi: Option<String>,
}

// One of these exists for the length of one action, so the size difference costs nothing.
#[allow(clippy::large_enum_variant)]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(
    tag = "status",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
pub enum ReadingOutcome {
    Done {
        part: ReadingPart,
    },
    /// The entries read from the paper's own reference list, and the pages they came from.
    Entries {
        entries: Vec<ListedReference>,
        first_page: u32,
        last_page: u32,
        model: String,
    },
    /// Show this preview, then call `confirm_reading_help`. `part` and `parts` say which request
    /// of how many this is.
    NeedsConsent {
        preview: Preview,
        part: u32,
        parts: u32,
    },
}
