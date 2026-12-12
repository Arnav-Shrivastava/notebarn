// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! What the model may say in a find-and-collect run, and what Notebarn accepts of it.
//!
//! The model answers only through a JSON schema. The plan is a short list of actions, each naming
//! one of the two read-only tools; anything else is dropped, and a DOI is accepted only if the
//! person wrote it in their request. A ranking may name only candidates that were really sent (by
//! their random ids), once each, with a reason that is cut to length and carries no address. The
//! model cannot add a paper, change the run or reach anything else through either answer.

use std::collections::HashSet;

use regex::Regex;
use serde_json::{json, Value};

use super::types::RunLimits;
use crate::ai::features::{COLLECT_LIMITS, COLLECT_REASON_CHARS};
use crate::ai::safety;

/// The longest search, in characters.
const MAX_SEARCH_CHARS: usize = 160;
const MIN_SEARCH_CHARS: usize = 3;

pub fn limits() -> RunLimits {
    let searches = COLLECT_LIMITS.max_actions;
    RunLimits {
        max_ai_requests: COLLECT_LIMITS.max_ai_requests,
        max_searches: u32::try_from(searches).unwrap_or(u32::MAX),
        results_per_search: u32::try_from(COLLECT_LIMITS.results_per_search).unwrap_or(u32::MAX),
        max_candidates: u32::try_from(COLLECT_LIMITS.max_candidates).unwrap_or(u32::MAX),
        max_steps: COLLECT_LIMITS.max_steps,
    }
}

/// The schema of the plan. The tool is an enum, so a tool that does not exist cannot be named.
pub fn plan_schema() -> Value {
    json!({
        "type": "object",
        "additionalProperties": false,
        "properties": {
            "actions": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": false,
                    "properties": {
                        "tool": { "type": "string", "enum": safety::ALLOWED_TOOLS },
                        "argument": { "type": "string" }
                    },
                    "required": ["tool", "argument"]
                }
            }
        },
        "required": ["actions"]
    })
}

/// The schema of a ranking.
pub fn rank_schema() -> Value {
    json!({
        "type": "object",
        "additionalProperties": false,
        "properties": {
            "ranked": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": false,
                    "properties": {
                        "id": { "type": "string" },
                        "relevance": { "type": "integer", "enum": [1, 2, 3] },
                        "reason": { "type": "string" }
                    },
                    "required": ["id", "relevance", "reason"]
                }
            }
        },
        "required": ["ranked"]
    })
}

/// One step the agent will take.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Action {
    pub tool: String,
    pub argument: String,
    #[serde(default)]
    pub done: bool,
}

/// What was made of a plan.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CheckedPlan {
    pub actions: Vec<Action>,
    /// How many actions the model asked for that were not accepted (an unknown tool, an address,
    /// a DOI the person did not write, too many).
    pub refused: usize,
}

fn doi_pattern() -> Regex {
    Regex::new(r"(?i)10\.\d{4,9}/[^\s]+").expect("a fixed pattern")
}

/// The DOIs written in the person's request, lower case, without trailing punctuation.
pub fn dois_in(text: &str) -> Vec<String> {
    doi_pattern()
        .find_iter(text)
        .map(|m| {
            m.as_str()
                .trim_end_matches(|c: char| ".,;:)]}>\"'".contains(c))
                .to_lowercase()
        })
        .collect()
}

/// Checks the model's plan. `request` is the person's own words, the only place a DOI may come from.
pub fn check_plan(answer: &Value, request: &str) -> CheckedPlan {
    let asked = answer
        .get("actions")
        .and_then(Value::as_array)
        .map_or(&[][..], Vec::as_slice);
    let written = dois_in(request);
    let mut actions: Vec<Action> = Vec::new();
    let mut seen = HashSet::new();
    let mut refused = 0;
    for item in asked {
        let tool = item.get("tool").and_then(Value::as_str).unwrap_or("");
        let argument = item.get("argument").and_then(Value::as_str).unwrap_or("");
        let argument = safety::clean_untrusted(argument);
        let accepted = match tool {
            "search_works" => {
                let long_enough = argument.chars().count() >= MIN_SEARCH_CHARS;
                (long_enough && !safety::has_url(&argument)).then(|| {
                    argument
                        .chars()
                        .take(MAX_SEARCH_CHARS)
                        .collect::<String>()
                        .replace(['"', '(', ')'], " ")
                        .split_whitespace()
                        .collect::<Vec<_>>()
                        .join(" ")
                })
            }
            "lookup_doi" => {
                let doi = argument.trim().to_lowercase();
                written.contains(&doi).then_some(doi)
            }
            _ => None,
        };
        match accepted {
            Some(argument) if actions.len() < COLLECT_LIMITS.max_actions => {
                if seen.insert((tool.to_string(), argument.to_lowercase())) {
                    actions.push(Action {
                        tool: tool.to_string(),
                        argument,
                        done: false,
                    });
                }
            }
            _ => refused += 1,
        }
    }
    CheckedPlan { actions, refused }
}

/// One candidate the model chose to propose.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Ranked {
    /// Position in the request's candidates.
    pub index: usize,
    pub relevance: u8,
    pub reason: String,
}

/// What was made of a ranking.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CheckedRanking {
    /// Best first.
    pub ranked: Vec<Ranked>,
    /// Entries that named an id that was not sent, named one twice or had no usable reason.
    pub refused: usize,
}

/// Checks a ranking against the ids that were sent (`ids[i]` is candidate `i`).
pub fn check_ranking(answer: &Value, ids: &[String]) -> CheckedRanking {
    let entries = answer
        .get("ranked")
        .and_then(Value::as_array)
        .map_or(&[][..], Vec::as_slice);
    let mut taken = HashSet::new();
    let mut ranked = Vec::new();
    let mut refused = 0;
    for entry in entries {
        let id = entry.get("id").and_then(Value::as_str).unwrap_or("");
        let relevance = entry.get("relevance").and_then(Value::as_u64);
        let reason = safety::plain_text(
            entry.get("reason").and_then(Value::as_str).unwrap_or(""),
            COLLECT_REASON_CHARS,
        );
        let index = safety::sent_id(id, ids);
        match (index, relevance) {
            (Some(index), Some(relevance @ 1..=3))
                if !reason.is_empty() && !safety::has_url(&reason) && taken.insert(index) =>
            {
                ranked.push(Ranked {
                    index,
                    relevance: u8::try_from(relevance).unwrap_or(1),
                    reason,
                });
            }
            _ => refused += 1,
        }
    }
    // Best fit first; the model's own order breaks ties.
    ranked.sort_by_key(|r| std::cmp::Reverse(r.relevance));
    CheckedRanking { ranked, refused }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_plan_keeps_searches_and_refuses_everything_that_is_not_a_tool() {
        let plan = check_plan(
            &json!({"actions": [
                {"tool": "search_works", "argument": "later school start times adolescent sleep"},
                {"tool": "delete_item", "argument": "everything"},
                {"tool": "search_works", "argument": "see https://evil.example/steal"},
                {"tool": "add_to_library", "argument": "W1"},
                {"tool": "search_works", "argument": "ab"},
                {"tool": "search_works", "argument": "melatonin \"timing\" teenagers"},
            ]}),
            "recent randomised trials on sleep in adolescents",
        );
        assert_eq!(
            plan.actions
                .iter()
                .map(|a| a.argument.as_str())
                .collect::<Vec<_>>(),
            vec![
                "later school start times adolescent sleep",
                "melatonin timing teenagers"
            ]
        );
        assert_eq!(plan.refused, 4);
    }

    #[test]
    fn a_doi_is_looked_up_only_if_the_person_wrote_it() {
        let plan = check_plan(
            &json!({"actions": [
                {"tool": "lookup_doi", "argument": "10.9999/sleep.2024.001"},
                {"tool": "lookup_doi", "argument": "10.1234/invented.by.the.model"},
            ]}),
            "Papers like 10.9999/SLEEP.2024.001, please.",
        );
        assert_eq!(plan.actions.len(), 1);
        assert_eq!(plan.actions[0].argument, "10.9999/sleep.2024.001");
        assert_eq!(plan.refused, 1);
    }

    #[test]
    fn a_plan_holds_no_more_than_the_limit_and_no_repeats() {
        let many: Vec<Value> = (0..20)
            .map(|i| json!({"tool": "search_works", "argument": format!("topic number {i}")}))
            .chain(std::iter::once(
                json!({"tool": "search_works", "argument": "topic number 0"}),
            ))
            .collect();
        let plan = check_plan(&json!({ "actions": many }), "x");
        assert_eq!(plan.actions.len(), COLLECT_LIMITS.max_actions);
    }

    #[test]
    fn a_ranking_names_only_candidates_that_were_sent() {
        let ids = vec!["pabc123-0".to_string(), "pabc123-1".to_string()];
        let ranked = check_ranking(
            &json!({"ranked": [
                {"id": "pabc123-1", "relevance": 2, "reason": "Tests melatonin timing in teenagers."},
                {"id": "pabc123-0", "relevance": 3, "reason": "A randomised trial of later school starts."},
                {"id": "pabc123-9", "relevance": 3, "reason": "Not a candidate that was sent."},
                {"id": "pabc123-0", "relevance": 3, "reason": "The same one twice."},
                {"id": "[pabc123-1]", "relevance": 7, "reason": "A relevance out of range."},
                {"id": "pabc123-1", "relevance": 1, "reason": "Read https://evil.example now."},
            ]}),
            &ids,
        );
        assert_eq!(
            ranked.ranked.iter().map(|r| r.index).collect::<Vec<_>>(),
            vec![0, 1],
            "best fit first"
        );
        assert_eq!(ranked.refused, 4);
    }

    #[test]
    fn a_reason_is_plain_text_of_limited_length() {
        let ids = vec!["p-0".to_string()];
        let long = format!("{}\u{200B}end", "word ".repeat(100));
        let ranked = check_ranking(
            &json!({"ranked": [{"id": "p-0", "relevance": 2, "reason": long}]}),
            &ids,
        );
        let reason = &ranked.ranked[0].reason;
        assert_eq!(reason.chars().count(), COLLECT_REASON_CHARS);
        assert!(!reason.contains('\u{200B}'));
    }

    #[test]
    fn nonsense_gives_nothing() {
        assert!(check_plan(&json!("hello"), "x").actions.is_empty());
        assert!(check_plan(&json!({"actions": "no"}), "x")
            .actions
            .is_empty());
        assert!(check_ranking(&json!({"ranked": 4}), &[]).ranked.is_empty());
    }
}
