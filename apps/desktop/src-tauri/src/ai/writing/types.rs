// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! What writing help takes and gives back.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::ai::Preview;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum WritingAction {
    Rewrite,
    Shorten,
    /// Needs a tone from [`TONES`](super::TONES).
    Tone,
    Outline,
    /// Needs a language from [`LANGUAGES`](super::LANGUAGES).
    Translate,
}

/// What the text is: words the person selected, or the whole page (for an outline).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum WritingScope {
    Selection,
    Page,
}

/// A suggestion. Nothing is applied: the person accepts it or discards it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct WritingSuggestion {
    pub action: WritingAction,
    /// The suggested words, with the request's markers still in them.
    pub text: String,
    /// Something that looks like a citation, and is not one the person had, was taken out.
    pub removed_citation: bool,
    pub model: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum WritingOutcome {
    NeedsConsent { preview: Preview },
    Suggestion { suggestion: WritingSuggestion },
}
