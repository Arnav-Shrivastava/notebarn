// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! What the study screens read and write.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum CardState {
    /// Made by AI and not yet accepted. Never scheduled.
    Draft,
    Active,
    /// Kept, but not shown.
    Suspended,
}

impl CardState {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Draft => "draft",
            Self::Active => "active",
            Self::Suspended => "suspended",
        }
    }

    pub fn parse(text: &str) -> Self {
        match text {
            "draft" => Self::Draft,
            "suspended" => Self::Suspended,
            _ => Self::Active,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum CardKind {
    /// A question and its answer.
    Flashcard,
    /// A question, a few choices and the right one.
    Choice,
    /// A question the person answers in a few words.
    Short,
}

impl CardKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Flashcard => "flashcard",
            Self::Choice => "choice",
            Self::Short => "short",
        }
    }

    pub fn parse(text: &str) -> Self {
        match text {
            "choice" => Self::Choice,
            "short" => Self::Short,
            _ => Self::Flashcard,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum DeckSource {
    Manual,
    Reference,
    Collection,
}

impl DeckSource {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Manual => "manual",
            Self::Reference => "reference",
            Self::Collection => "collection",
        }
    }

    pub fn parse(text: &str) -> Self {
        match text {
            "reference" => Self::Reference,
            "collection" => Self::Collection,
            _ => Self::Manual,
        }
    }
}

/// A deck with what the list needs to show.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct StudyDeck {
    pub id: String,
    pub workspace_id: String,
    pub name: String,
    pub source_type: DeckSource,
    pub source_id: Option<String>,
    pub created_at: String,
    /// Cards that can be studied (active), cards due now, and drafts waiting to be accepted.
    #[ts(type = "number")]
    pub card_count: i64,
    #[ts(type = "number")]
    pub due_count: i64,
    #[ts(type = "number")]
    pub draft_count: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct StudyCard {
    pub id: String,
    pub workspace_id: String,
    pub deck_id: String,
    pub front: String,
    pub back: String,
    pub kind: CardKind,
    /// For a multiple-choice card: the options, one of them equal to `back`.
    pub choices: Vec<String>,
    pub annotation_id: Option<String>,
    pub reference_id: Option<String>,
    #[ts(type = "number | null")]
    pub page_number: Option<i64>,
    pub ai_generated: bool,
    pub state: CardState,
    pub model: Option<String>,
    pub created_at: String,
    /// When the card is next due, from its last review. None for a card never reviewed.
    pub due_at: Option<String>,
    #[ts(type = "number | null")]
    pub interval_days: Option<i64>,
    #[ts(type = "number")]
    pub review_count: i64,
}

/// What a review left the card with.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ReviewResult {
    pub card_id: String,
    #[ts(type = "number")]
    pub interval_days: i64,
    pub ease: f64,
    pub due_at: String,
}

/// The cards to study now, and how many there are.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct DueCards {
    #[ts(type = "number")]
    pub total: i64,
    pub cards: Vec<StudyCard>,
}
