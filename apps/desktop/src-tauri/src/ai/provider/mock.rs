// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! A deterministic provider for tests and for development runs that must not spend money. It is
//! only reachable in debug builds (see `AiGateway::use_mock_provider`).
//!
//! For a chat request it plays a very plain model: it reads the passages and the question out of
//! the request, answers with the first sentence of the passages that share enough words with the
//! question, cites them by their ids, and says "unsupported" when none do. It cannot invent an id,
//! follow an instruction hidden in a passage or be talked into anything, which is the point: tests
//! of the rest of the pipeline do not depend on a real model's mood.

use async_trait::async_trait;
use serde_json::{json, Value};
use std::collections::HashSet;

use super::{Completion, FinishReason, LlmProvider};
use crate::ai::gateway::ConsentedPayload;
use crate::ai::AiError;

pub(in crate::ai) struct MockProvider;

/// Words that carry no meaning of their own, left out when comparing a question to a passage.
const FILLER: &[&str] = &[
    "about", "does", "this", "that", "with", "from", "have", "what", "which", "when", "where",
    "there", "their", "these", "those", "were", "been", "into", "than", "then", "them", "they",
    "your", "will", "would", "could", "should", "tell", "paper", "study", "work", "much", "many",
    "also", "such", "some", "each", "most", "more", "only",
];

/// A question and a passage must share at least this many such words for the mock to answer.
const SHARED_WORDS: usize = 2;

/// A passage shorter than this (a title, say) is not evidence the mock will quote.
const SHORTEST_EVIDENCE: usize = 40;

#[async_trait]
impl LlmProvider for MockProvider {
    async fn chat(&self, payload: &ConsentedPayload) -> Result<Completion, AiError> {
        let size = payload.body().len();
        let text = grounded_reply(payload.body())
            .unwrap_or_else(|| format!("Mock answer. The request was {size} bytes."));
        Ok(Completion {
            text,
            json: None,
            model: payload.model().to_string(),
            input_tokens: u64::try_from(size / 4).unwrap_or(0),
            output_tokens: 12,
            finish_reason: FinishReason::Stop,
        })
    }
}

/// The reply for a chat request, or None when the request is not one.
fn grounded_reply(body: &[u8]) -> Option<String> {
    let body: Value = serde_json::from_slice(body).ok()?;
    let messages = body
        .get("messages")
        .or_else(|| body.get("input"))?
        .as_array()?;
    let content = |role: &str| {
        messages
            .iter()
            .find(|m| m.get("role").and_then(Value::as_str) == Some(role))
            .and_then(|m| m.get("content"))
            .and_then(Value::as_str)
    };
    let system = content("system")?;
    if system.contains("You are a writing assistant") {
        return Some(writing_reply(content("user")?));
    }
    if system.contains("turn a researcher's request into searches") {
        return Some(collect_plan_reply(content("user")?).to_string());
    }
    if system.contains("You rank candidate papers") {
        return Some(collect_rank_reply(content("user")?).to_string());
    }
    if !system.contains("SOURCE-PASSAGES-START-") {
        return None;
    }
    let user = content("user")?;
    if system.contains("literature-review table") {
        return Some(matrix_reply(user).to_string());
    }
    if system.contains("write study cards for a student") {
        return Some(study_reply(user).to_string());
    }
    // Reading help: one claim for each page, quoting its first sentence, up to a few.
    if user.contains("\nTask: ") {
        if system.contains("reference list at the end") {
            return Some(json!({ "entries": [] }).to_string());
        }
        let claims: Vec<Value> = passages(user)
            .into_iter()
            .filter(|(_, text)| text.len() >= SHORTEST_EVIDENCE)
            .take(4)
            .map(|(id, text)| json!({ "text": first_sentence(&text), "passageIds": [id] }))
            .collect();
        return Some(json!({ "unsupported": claims.is_empty(), "claims": claims }).to_string());
    }
    let question = user.rsplit_once("Question: ")?.1;
    let wanted = content_words(question);

    let mut best: Vec<(usize, String, String)> = passages(user)
        .into_iter()
        .filter_map(|(id, text)| {
            let shared = content_words(&text).intersection(&wanted).count();
            (shared >= SHARED_WORDS && text.len() >= SHORTEST_EVIDENCE)
                .then(|| (shared, id, first_sentence(&text)))
        })
        .collect();
    best.sort_by_key(|found| std::cmp::Reverse(found.0));
    best.truncate(2);

    let claims: Vec<Value> = best
        .into_iter()
        .map(|(_, id, text)| json!({ "text": text, "passageIds": [id] }))
        .collect();
    Some(json!({ "unsupported": claims.is_empty(), "claims": claims }).to_string())
}

/// A plain model changing the person's words: it keeps every marker, so the guard has something
/// real to check, and it only reshapes the words around them.
fn writing_reply(user: &str) -> String {
    let request = user.strip_prefix("Request: ").and_then(|rest| {
        rest.split_once(
            "

Text:
",
        )
    });
    let Some((line, text)) = request else {
        return "Mock suggestion.".to_string();
    };
    if line.starts_with("Shorten") {
        return first_sentence(text);
    }
    if line.starts_with("Write a short outline") {
        let points: Vec<String> = text
            .split(['.', '!', '?'])
            .map(str::trim)
            .filter(|p| !p.is_empty())
            .take(5)
            .map(|p| format!("- {p}"))
            .collect();
        return points.join(
            "
",
        );
    }
    if line.starts_with("Translate") {
        let language = line
            .split("into ")
            .nth(1)
            .and_then(|rest| rest.split('.').next())
            .unwrap_or("another language");
        return format!("[{language}] {text}");
    }
    if line.contains(" tone") {
        return format!("(In a different tone.) {text}");
    }
    format!("Rewritten: {text}")
}

/// A plain model filling a literature-review row: a text column gets the first sentence of the
/// first page that has real text and quotes it; a number column gets a number only when a page
/// says "<number> participants" (or subjects), and otherwise the paper "does not say".
fn matrix_reply(user: &str) -> Value {
    let pages: Vec<(String, String)> = passages(user)
        .into_iter()
        .filter(|(_, text)| text.len() >= SHORTEST_EVIDENCE)
        .collect();
    let task = user
        .rsplit_once(
            "
Task: ",
        )
        .map_or("", |(_, task)| task);
    let cells: Vec<Value> = task
        .lines()
        .filter_map(|line| {
            let rest = line.strip_prefix("[c")?;
            let (digits, after) = rest.split_once(']')?;
            let column = format!("c{digits}");
            let number_column = after.contains("(a number)");
            let found = if number_column {
                pages.iter().find_map(|(id, text)| {
                    let words: Vec<&str> = text.split_whitespace().collect();
                    words.windows(2).find_map(|pair| {
                        let n: f64 = pair[0]
                            .trim_matches(|c: char| !c.is_numeric())
                            .parse()
                            .ok()?;
                        matches!(
                            pair[1].trim_matches(|c: char| !c.is_alphabetic()),
                            "participants" | "subjects"
                        )
                        .then(|| (id.clone(), n, format!("{} {}", pair[0], pair[1])))
                    })
                })
            } else {
                pages
                    .first()
                    .map(|(id, text)| (id.clone(), 0.0, first_sentence(text)))
            };
            Some(match found {
                Some((id, n, quote)) if number_column => json!({
                    "column": column, "found": true, "text": "", "number": n,
                    "quote": quote, "passageIds": [id]
                }),
                Some((id, _, sentence)) => json!({
                    "column": column, "found": true, "text": sentence,
                    "number": null, "quote": sentence, "passageIds": [id]
                }),
                None => json!({
                    "column": column, "found": false, "text": "", "number": null,
                    "quote": "", "passageIds": []
                }),
            })
        })
        .collect();
    json!({ "cells": cells })
}

/// The `(id, text)` of each passage between the markers, in order.
/// Study cards from the passages: each question asks about the start of a passage and the answer
/// is its first sentence, so every card cites the passage it came from.
fn study_reply(user: &str) -> Value {
    let task = user
        .rsplit_once(
            "
Task: ",
        )
        .map_or("", |(_, task)| task);
    let wanted: usize = task
        .split_whitespace()
        .find_map(|word| word.parse().ok())
        .unwrap_or(5);
    let quiz = task.contains("quiz");
    let cards: Vec<Value> = passages(user)
        .into_iter()
        .filter(|(_, text)| text.len() >= 20)
        .take(wanted)
        .enumerate()
        .map(|(i, (id, text))| {
            let answer = first_sentence(&text);
            let topic: Vec<&str> = text.split_whitespace().take(4).collect();
            let question = format!("What does the source say about \"{}\"?", topic.join(" "));
            let (kind, choices) = match (quiz, i % 2) {
                (false, _) => ("flashcard", Vec::new()),
                (true, 0) => (
                    "choice",
                    vec![
                        answer.clone(),
                        "The source does not say.".to_string(),
                        "The opposite is true.".to_string(),
                    ],
                ),
                (true, _) => ("short", Vec::new()),
            };
            json!({
                "kind": kind, "question": question, "answer": answer,
                "choices": choices, "passageIds": [id]
            })
        })
        .collect();
    json!({ "cards": cards })
}

/// A plain model planning searches: the first words of the request as one search and the last
/// few as another, and a lookup for each DOI the person wrote.
fn collect_plan_reply(user: &str) -> Value {
    let request = user.rsplit_once("Request: ").map_or("", |(_, r)| r);
    let mut words: Vec<String> = Vec::new();
    for word in request.to_lowercase().split(|c: char| !c.is_alphanumeric()) {
        if word.len() >= 4 && !FILLER.contains(&word) && !words.iter().any(|w| w == word) {
            words.push(word.to_string());
        }
    }
    let mut actions: Vec<Value> = Vec::new();
    if !words.is_empty() {
        let first: Vec<&str> = words.iter().take(6).map(String::as_str).collect();
        actions.push(json!({ "tool": "search_works", "argument": first.join(" ") }));
    }
    if words.len() >= 4 {
        let last: Vec<&str> = words[words.len() - 3..]
            .iter()
            .map(String::as_str)
            .collect();
        actions.push(json!({ "tool": "search_works", "argument": last.join(" ") }));
    }
    for doi in crate::ai::collect::answer::dois_in(request) {
        actions.push(json!({ "tool": "lookup_doi", "argument": doi }));
    }
    json!({ "actions": actions })
}

/// A plain model ranking candidates: it proposes every candidate, the ones sharing more words
/// with the request first, and says which words they share.
fn collect_rank_reply(user: &str) -> Value {
    let request = user.rsplit_once("Request: ").map_or("", |(_, r)| r);
    let wanted = content_words(request);
    let mut ranked: Vec<(usize, Value)> = blocks_between(user, "CANDIDATES")
        .into_iter()
        .map(|(id, text)| {
            let mut shared: Vec<String> = content_words(&text)
                .intersection(&wanted)
                .cloned()
                .collect();
            shared.sort();
            let reason = if shared.is_empty() {
                "Came up in the search for your request.".to_string()
            } else {
                format!(
                    "Matches your request on {}.",
                    shared
                        .iter()
                        .take(4)
                        .cloned()
                        .collect::<Vec<_>>()
                        .join(", ")
                )
            };
            (
                shared.len(),
                json!({ "id": id, "relevance": shared.len().clamp(1, 3), "reason": reason }),
            )
        })
        .collect();
    ranked.sort_by_key(|(n, _)| std::cmp::Reverse(*n));
    json!({ "ranked": ranked.into_iter().map(|(_, entry)| entry).collect::<Vec<_>>() })
}

fn passages(user: &str) -> Vec<(String, String)> {
    blocks_between(user, "SOURCE-PASSAGES")
}

/// The `(id, text)` of each block between `<label>-START-` and `<label>-END-`, in order. A block
/// starts with its id in square brackets.
fn blocks_between(user: &str, label: &str) -> Vec<(String, String)> {
    let start = user
        .find(&format!("{label}-START-"))
        .and_then(|i| user[i..].find('\n').map(|n| i + n + 1));
    let end = user.find(&format!("{label}-END-"));
    let (Some(start), Some(end)) = (start, end) else {
        return Vec::new();
    };
    let mut found: Vec<(String, String)> = Vec::new();
    for block in user[start..end].split("\n\n") {
        let block = block.trim();
        let Some(rest) = block.strip_prefix('[') else {
            continue;
        };
        let Some((id, after)) = rest.split_once(']') else {
            continue;
        };
        // The first line names the passage; its words follow.
        let text = after.split_once('\n').map_or("", |(_, words)| words);
        found.push((id.to_string(), text.trim().to_string()));
    }
    found
}

fn content_words(text: &str) -> HashSet<String> {
    text.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.len() >= 4 && !FILLER.contains(w))
        .map(stem)
        .collect()
}

/// Cuts a common ending, so "recalled" and "recall" are the same word.
fn stem(word: &str) -> String {
    for ending in ["ing", "ed", "es", "s"] {
        if let Some(root) = word.strip_suffix(ending) {
            if root.len() >= 4 {
                return root.to_string();
            }
        }
    }
    word.to_string()
}

fn first_sentence(text: &str) -> String {
    let flat: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let end = flat
        .char_indices()
        .find(|(_, c)| matches!(c, '.' | '!' | '?'))
        .map_or(flat.len(), |(i, c)| i + c.len_utf8());
    flat[..end].chars().take(240).collect()
}
