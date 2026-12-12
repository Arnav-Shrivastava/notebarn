// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! What the chat panel reads and sends. Everything here is plain data for the screen.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::answer::Declined;
use crate::ai::exclusion::EntityKind;
use crate::ai::gateway::Preview;
use crate::ai::retrieval::Scope;

/// Where a question looks.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum ScopeType {
    Paper,
    Collection,
    Canvas,
    Page,
    Library,
}

impl ScopeType {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Paper => "paper",
            Self::Collection => "collection",
            Self::Canvas => "canvas",
            Self::Page => "page",
            Self::Library => "library",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "paper" => Some(Self::Paper),
            "collection" => Some(Self::Collection),
            "canvas" => Some(Self::Canvas),
            "page" => Some(Self::Page),
            "library" => Some(Self::Library),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ChatScope {
    pub scope_type: ScopeType,
    /// The paper, collection, canvas or page. None for the whole library.
    pub scope_id: Option<String>,
}

impl ChatScope {
    /// The scope as retrieval understands it. A scope that needs an id and has none is invalid.
    pub fn to_retrieval(&self) -> Option<Scope> {
        let id = self.scope_id.clone();
        Some(match (self.scope_type, id) {
            (ScopeType::Library, _) => Scope::Library,
            (ScopeType::Paper, Some(reference_id)) => Scope::Paper { reference_id },
            (ScopeType::Collection, Some(collection_id)) => Scope::Collection { collection_id },
            (ScopeType::Canvas, Some(canvas_id)) => Scope::Canvas { canvas_id },
            (ScopeType::Page, Some(page_id)) => Scope::Page { page_id },
            _ => return None,
        })
    }

    /// The item a "No AI" flag on it would stop the action at.
    pub fn target(&self) -> Option<(EntityKind, String)> {
        let id = self.scope_id.clone()?;
        let kind = match self.scope_type {
            ScopeType::Paper => EntityKind::Reference,
            ScopeType::Collection => EntityKind::Collection,
            ScopeType::Canvas => EntityKind::Canvas,
            ScopeType::Page => EntityKind::Page,
            ScopeType::Library => return None,
        };
        Some((kind, id))
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ThreadSummary {
    pub id: String,
    pub scope: ChatScope,
    pub title: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum MessageRole {
    User,
    Assistant,
}

/// A passage found for an answer.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ChatPassage {
    /// This passage's own id in the history. Claims cite these.
    pub id: String,
    pub source_type: String,
    pub source_id: String,
    pub reference_id: Option<String>,
    pub attachment_id: Option<String>,
    #[ts(type = "number | null")]
    pub page_number: Option<i64>,
    #[ts(type = "number | null")]
    pub char_start: Option<i64>,
    #[ts(type = "number | null")]
    pub char_end: Option<i64>,
    pub quote: String,
    /// How close in meaning to the question, 0 to 1.
    pub score: f64,
    /// Whether the passage went in the request. A passage found but not sent is still shown.
    pub sent: bool,
    /// The paper's title, the file's name or the page's title, as it is now.
    pub item: String,
    /// The highlight, when the passage is one.
    pub highlight: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ChatClaim {
    pub text: String,
    /// The passages the claim rests on, by `ChatPassage::id`. Never empty.
    pub passage_ids: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ChatMessage {
    pub id: String,
    pub role: MessageRole,
    /// The question, for a question.
    pub text: Option<String>,
    pub claims: Vec<ChatClaim>,
    pub declined: Option<Declined>,
    /// Claims the model wrote that were left out because they did not cite what was sent.
    pub dropped: u32,
    /// Every passage found for this answer, sent or not, best first.
    pub passages: Vec<ChatPassage>,
    pub model: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ChatThread {
    pub summary: ThreadSummary,
    pub messages: Vec<ChatMessage>,
}

/// What asking returns.
// One of these exists for the length of one question, so the size difference costs nothing.
#[allow(clippy::large_enum_variant)]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(
    tag = "status",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
pub enum ChatOutcome {
    /// The question and its answer (or its decline) are saved in the conversation.
    Answered {
        thread: ThreadSummary,
        question: ChatMessage,
        answer: ChatMessage,
    },
    /// Show this preview, then call `confirm_ai_chat`.
    NeedsConsent { preview: Preview },
}
