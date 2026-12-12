// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! What the model may write into a matrix row, and what Notebarn accepts of it.
//!
//! The model answers only through a JSON schema: one cell for each column asked for, naming the
//! column by a short key, saying whether the paper answers it, and citing the pages it read the
//! answer on. A cell that claims an answer without citing a page that was sent is rejected, and a
//! number column takes only a number the model gives as a number: nothing is parsed out of prose
//! and nothing is guessed. "The paper does not say" is a normal answer and leaves the cell empty.

use serde_json::{json, Value};

use super::types::CellKind;
use crate::ai::features::MATRIX_CELL_CHARS;

/// The schema the model must follow. Strict, so every key is required and nothing else is allowed.
pub fn schema() -> Value {
    json!({
        "type": "object",
        "additionalProperties": false,
        "properties": {
            "cells": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": false,
                    "properties": {
                        "column": { "type": "string" },
                        "found": { "type": "boolean" },
                        "text": { "type": "string" },
                        "number": { "type": ["number", "null"] },
                        "quote": { "type": "string" },
                        "passageIds": { "type": "array", "items": { "type": "string" } }
                    },
                    "required": ["column", "found", "text", "number", "quote", "passageIds"]
                }
            }
        },
        "required": ["cells"]
    })
}

/// A column that was asked for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Asked<'a> {
    pub key: &'a str,
    pub kind: CellKind,
}

/// What was made of one column of the answer.
#[derive(Debug, Clone, PartialEq)]
pub enum CellAnswer {
    /// The paper answers it: the value for the cell, the passages (by position in the request) it
    /// cites and the words the model quoted as evidence.
    Value {
        value: Value,
        passages: Vec<usize>,
        quote: Option<String>,
    },
    /// The paper does not say. The cell stays empty.
    NotReported,
    /// The answer could not be used, and why, in words for the person.
    Rejected(&'static str),
}

/// Checks the model's answer against the columns asked for and the passage ids that were sent
/// (`ids[i]` is passage `i`, or `None` when that passage was offered but not sent). One entry per
/// column asked for, in the order asked.
pub fn check(answer: &Value, asked: &[Asked<'_>], ids: &[Option<String>]) -> Vec<CellAnswer> {
    let cells = answer
        .get("cells")
        .and_then(Value::as_array)
        .map_or(&[][..], Vec::as_slice);
    asked
        .iter()
        .map(|column| {
            let cell = cells.iter().find(|c| {
                c.get("column")
                    .and_then(Value::as_str)
                    .is_some_and(|named| names_key(named, column.key))
            });
            match cell {
                None => {
                    log::warn!(
                        "matrix answer had no cell for {}; it gave {} cells",
                        column.key,
                        cells.len()
                    );
                    CellAnswer::Rejected("The AI left this column out.")
                }
                Some(cell) => accept(cell, column.kind, ids),
            }
        })
        .collect()
}

/// The model may write the key as it was shown to it, "[c1]", or in another case: all name column c1.
fn names_key(named: &str, key: &str) -> bool {
    named
        .trim()
        .trim_matches(|c| c == '[' || c == ']')
        .trim()
        .eq_ignore_ascii_case(key)
}

fn accept(cell: &Value, kind: CellKind, ids: &[Option<String>]) -> CellAnswer {
    if !cell.get("found").and_then(Value::as_bool).unwrap_or(false) {
        return CellAnswer::NotReported;
    }
    let cited = cell
        .get("passageIds")
        .and_then(Value::as_array)
        .map_or(&[][..], Vec::as_slice);
    let mut passages = Vec::new();
    for id in cited {
        let Some(position) = ids
            .iter()
            .position(|known| known.as_deref().is_some_and(|k| Some(k) == id.as_str()))
        else {
            return CellAnswer::Rejected(
                "The AI named a page it was not given, so nothing was filled in.",
            );
        };
        if !passages.contains(&position) {
            passages.push(position);
        }
    }
    if passages.is_empty() {
        return CellAnswer::Rejected(
            "The AI did not say which page this came from, so nothing was filled in.",
        );
    }
    let quote = cell
        .get("quote")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|q| !q.is_empty())
        .map(str::to_string);
    match kind {
        CellKind::Number => match cell.get("number").and_then(Value::as_f64) {
            Some(n) if n.is_finite() && n >= 0.0 => CellAnswer::Value {
                value: number_value(n),
                passages,
                quote,
            },
            _ => CellAnswer::Rejected("The AI did not give a number, so nothing was filled in."),
        },
        CellKind::Text => {
            let text: String = cell
                .get("text")
                .and_then(Value::as_str)
                .unwrap_or("")
                .chars()
                .filter(|c| !c.is_control() || *c == '\n')
                .collect();
            let text = text.trim();
            if text.is_empty() {
                return CellAnswer::Rejected(
                    "The AI gave an empty answer, so nothing was filled in.",
                );
            }
            CellAnswer::Value {
                value: Value::String(text.chars().take(MATRIX_CELL_CHARS).collect()),
                passages,
                quote,
            }
        }
    }
}

/// A whole number is stored as one ("120"), not as "120.0".
fn number_value(n: f64) -> Value {
    if n.fract() == 0.0 && n < 1e15 {
        #[allow(clippy::cast_possible_truncation)]
        return json!(n as i64);
    }
    json!(n)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ids() -> Vec<Option<String>> {
        vec![Some("pa-0".into()), Some("pa-1".into()), None]
    }

    fn asked() -> Vec<Asked<'static>> {
        vec![
            Asked {
                key: "c1",
                kind: CellKind::Text,
            },
            Asked {
                key: "c2",
                kind: CellKind::Number,
            },
        ]
    }

    #[test]
    fn a_found_cell_with_a_sent_page_is_kept_and_a_whole_number_stays_whole() {
        let answer = json!({"cells":[
            {"column":"c1","found":true,"text":"  Does sleep help memory?  ","number":null,"quote":"sleep","passageIds":["pa-1","pa-0","pa-1"]},
            {"column":"c2","found":true,"text":"","number":120.0,"quote":"","passageIds":["pa-0"]}
        ]});
        let cells = check(&answer, &asked(), &ids());
        assert_eq!(
            cells[0],
            CellAnswer::Value {
                value: json!("Does sleep help memory?"),
                passages: vec![1, 0],
                quote: Some("sleep".into())
            }
        );
        assert_eq!(
            cells[1],
            CellAnswer::Value {
                value: json!(120),
                passages: vec![0],
                quote: None
            }
        );
    }

    #[test]
    fn a_column_named_with_brackets_or_another_case_is_still_that_column() {
        let answer = json!({"cells":[
            {"column":"[c1]","found":true,"text":"Does sleep help memory?","number":null,"quote":"","passageIds":["pa-0"]},
            {"column":" C2 ","found":false,"text":"","number":null,"quote":"","passageIds":[]}
        ]});
        let cells = check(&answer, &asked(), &ids());
        assert!(matches!(cells[0], CellAnswer::Value { .. }));
        assert_eq!(cells[1], CellAnswer::NotReported);
        let other = json!({"cells":[
            {"column":"Research question","found":true,"text":"x","number":null,"quote":"","passageIds":["pa-0"]}
        ]});
        assert!(matches!(
            check(&other, &asked()[..1], &ids())[0],
            CellAnswer::Rejected(_)
        ));
    }

    #[test]
    fn not_found_means_not_reported_whatever_else_the_cell_says() {
        let answer = json!({"cells":[
            {"column":"c1","found":false,"text":"Probably sleep.","number":null,"quote":"","passageIds":["pa-0"]},
            {"column":"c2","found":false,"text":"","number":42,"quote":"","passageIds":[]}
        ]});
        let cells = check(&answer, &asked(), &ids());
        assert_eq!(
            cells,
            vec![CellAnswer::NotReported, CellAnswer::NotReported]
        );
    }

    #[test]
    fn a_cell_that_cites_nothing_or_a_page_it_was_not_given_is_rejected() {
        let answer = json!({"cells":[
            {"column":"c1","found":true,"text":"Invented.","number":null,"quote":"","passageIds":[]},
            {"column":"c2","found":true,"text":"","number":10,"quote":"","passageIds":["pa-9"]}
        ]});
        let cells = check(&answer, &asked(), &ids());
        assert!(matches!(cells[0], CellAnswer::Rejected(_)));
        assert!(matches!(cells[1], CellAnswer::Rejected(_)));
        let offered_not_sent = json!({"cells":[
            {"column":"c1","found":true,"text":"x","number":null,"quote":"","passageIds":[""]},
        ]});
        assert!(matches!(
            check(&offered_not_sent, &asked()[..1], &ids())[0],
            CellAnswer::Rejected(_)
        ));
    }

    #[test]
    fn a_number_column_takes_only_a_number_never_words() {
        for number in [json!(null), json!("120"), json!(-4), json!("about 120")] {
            let answer = json!({"cells":[
                {"column":"c2","found":true,"text":"about 120 people","number":number,"quote":"","passageIds":["pa-0"]}
            ]});
            let cells = check(&answer, &asked()[1..], &ids());
            assert!(
                matches!(cells[0], CellAnswer::Rejected(_)),
                "{number} must not become a sample size"
            );
        }
    }

    #[test]
    fn a_missing_column_and_an_empty_text_are_rejected() {
        let answer = json!({"cells":[
            {"column":"c1","found":true,"text":"   ","number":null,"quote":"","passageIds":["pa-0"]}
        ]});
        let cells = check(&answer, &asked(), &ids());
        assert!(matches!(cells[0], CellAnswer::Rejected(_)));
        assert!(matches!(cells[1], CellAnswer::Rejected(_)));
    }

    #[test]
    fn a_long_cell_is_cut_and_a_decimal_number_is_kept() {
        let long = "x".repeat(MATRIX_CELL_CHARS + 40);
        let answer = json!({"cells":[
            {"column":"c1","found":true,"text":long,"number":null,"quote":"","passageIds":["pa-0"]},
            {"column":"c2","found":true,"text":"","number":0.5,"quote":"","passageIds":["pa-0"]}
        ]});
        let cells = check(&answer, &asked(), &ids());
        match &cells[0] {
            CellAnswer::Value { value, .. } => {
                assert_eq!(value.as_str().unwrap().chars().count(), MATRIX_CELL_CHARS);
            }
            other => panic!("{other:?}"),
        }
        assert!(matches!(&cells[1], CellAnswer::Value { value, .. } if *value == json!(0.5)));
    }

    #[test]
    fn the_schema_is_strict_and_asks_for_every_key() {
        let schema = schema();
        assert_eq!(schema["additionalProperties"], false);
        assert_eq!(schema["required"], json!(["cells"]));
        assert_eq!(
            schema["properties"]["cells"]["items"]["required"],
            json!(["column", "found", "text", "number", "quote", "passageIds"])
        );
    }
}
