// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! What the model may write as study cards, and what Notebarn accepts of it.
//!
//! The model answers only through a JSON schema: each card has a kind, a question, an answer,
//! choices (for a multiple-choice card) and the ids of the passages it rests on. A card that cites
//! nothing, cites an id that was not sent, asks for a kind that was not wanted, or is malformed
//! (a choice card whose right answer is not among its choices, empty or oversized text) is dropped.
//! Nothing is repaired or guessed.

use serde_json::{json, Value};

use crate::study::store::{BACK_MAX, FRONT_MAX};
use crate::study::types::CardKind;

/// The longest one choice may be.
pub const CHOICE_MAX: usize = 300;

/// What the person asked for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Format {
    /// Question and answer cards.
    Flashcards,
    /// Multiple-choice and short-answer questions.
    Quiz,
}

impl Format {
    fn allows(self, kind: CardKind) -> bool {
        match self {
            Self::Flashcards => kind == CardKind::Flashcard,
            Self::Quiz => matches!(kind, CardKind::Choice | CardKind::Short),
        }
    }
}

/// The schema the model must follow. Strict, so every key is required and nothing else is allowed.
pub fn schema() -> Value {
    json!({
        "type": "object",
        "additionalProperties": false,
        "properties": {
            "cards": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": false,
                    "properties": {
                        "kind": { "type": "string", "enum": ["flashcard", "choice", "short"] },
                        "question": { "type": "string" },
                        "answer": { "type": "string" },
                        "choices": { "type": "array", "items": { "type": "string" } },
                        "passageIds": { "type": "array", "items": { "type": "string" } }
                    },
                    "required": ["kind", "question", "answer", "choices", "passageIds"]
                }
            }
        },
        "required": ["cards"]
    })
}

/// A card that passed every check.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Accepted {
    pub kind: CardKind,
    pub front: String,
    pub back: String,
    pub choices: Vec<String>,
    /// The passage it rests on, by position in the request (the first one it cited).
    pub position: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Checked {
    pub accepted: Vec<Accepted>,
    /// How many cards the model wrote that were not used.
    pub dropped: u32,
}

fn plain(text: Option<&str>, max: usize) -> Option<String> {
    let text: String = text?
        .chars()
        .filter(|c| !c.is_control() || *c == '\n')
        .collect();
    let text = text.trim();
    (!text.is_empty() && text.chars().count() <= max).then(|| text.to_string())
}

/// Checks the model's answer against the passage ids that were sent (`ids[i]` is passage `i`, or
/// `None` when that passage was offered but not sent, so citing it is citing something unknown).
/// At most `limit` cards are kept, in the order written. `seed` turns the choices so the right one
/// is not always in the same place.
pub fn check(
    answer: &Value,
    ids: &[Option<String>],
    format: Format,
    limit: usize,
    seed: usize,
) -> Checked {
    let cards = answer
        .get("cards")
        .and_then(Value::as_array)
        .map_or(&[][..], Vec::as_slice);
    let mut accepted: Vec<Accepted> = Vec::new();
    let mut dropped = 0u32;
    for (index, card) in cards.iter().enumerate() {
        match accept(card, ids, format, seed.wrapping_add(index)) {
            Some(card)
                if accepted.len() < limit
                    && !accepted
                        .iter()
                        .any(|kept| same_question(&kept.front, &card.front)) =>
            {
                accepted.push(card);
            }
            _ => dropped += 1,
        }
    }
    Checked { accepted, dropped }
}

fn same_question(a: &str, b: &str) -> bool {
    a.to_lowercase() == b.to_lowercase()
}

fn accept(card: &Value, ids: &[Option<String>], format: Format, turn: usize) -> Option<Accepted> {
    let kind = match card.get("kind").and_then(Value::as_str)? {
        "flashcard" => CardKind::Flashcard,
        "choice" => CardKind::Choice,
        "short" => CardKind::Short,
        _ => return None,
    };
    if !format.allows(kind) {
        return None;
    }
    let front = plain(card.get("question").and_then(Value::as_str), FRONT_MAX)?;
    let back = plain(card.get("answer").and_then(Value::as_str), BACK_MAX)?;

    let mut position = None;
    let cited = card
        .get("passageIds")
        .and_then(Value::as_array)
        .map_or(&[][..], Vec::as_slice);
    for id in cited {
        let found = ids
            .iter()
            .position(|known| known.as_deref().is_some_and(|k| Some(k) == id.as_str()))?;
        position.get_or_insert(found);
    }
    let position = position?;

    let raw: Vec<&str> = card
        .get("choices")
        .and_then(Value::as_array)
        .map_or(&[][..], Vec::as_slice)
        .iter()
        .filter_map(Value::as_str)
        .collect();
    let choices = if kind == CardKind::Choice {
        let mut choices: Vec<String> = Vec::new();
        for choice in raw {
            let choice = plain(Some(choice), CHOICE_MAX)?;
            if choices.iter().any(|kept| same_question(kept, &choice)) {
                return None;
            }
            choices.push(choice);
        }
        if !(3..=5).contains(&choices.len()) || !choices.contains(&back) {
            return None;
        }
        let by = turn % choices.len();
        choices.rotate_left(by);
        choices
    } else {
        Vec::new()
    };
    Some(Accepted {
        kind,
        front,
        back,
        choices,
        position,
    })
}
