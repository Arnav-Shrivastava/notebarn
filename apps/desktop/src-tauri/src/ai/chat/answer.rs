// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! What the model may answer, and what Notebarn accepts of it.
//!
//! The model answers only through a JSON schema: claims, each with the ids of the passages it
//! rests on, and a flag for "the passages do not answer this". Passage ids are random per request,
//! so an id the model invents matches nothing. A claim that cites an id that was not sent, or no id
//! at all, is dropped and counted, and an answer with nothing left is shown as "Not supported by
//! your sources". The text is shown as plain text, never as HTML or links.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use ts_rs::TS;

/// The most claims one answer shows, and the longest a claim may be, in characters.
const MAX_CLAIMS: usize = 8;
const MAX_CLAIM_CHARS: usize = 700;

/// Why an answer was declined instead of shown.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum Declined {
    /// The nearest passage was not near enough, so the model was not asked.
    WeakRetrieval,
    /// The model said the passages do not answer the question.
    Unsupported,
    /// Every claim cited something that was not sent, or nothing.
    NoValidClaims,
}

/// A claim that passed: its words and the passages (by position in the request) it cites.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AcceptedClaim {
    pub text: String,
    pub passages: Vec<usize>,
}

/// What was made of the model's answer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Checked {
    pub claims: Vec<AcceptedClaim>,
    /// Claims left out because they cited an unknown passage, or none.
    pub dropped: u32,
    pub declined: Option<Declined>,
}

/// The schema the model must follow. Strict, so every key is required and nothing else is allowed.
pub fn schema() -> Value {
    json!({
        "type": "object",
        "additionalProperties": false,
        "properties": {
            "claims": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": false,
                    "properties": {
                        "text": { "type": "string" },
                        "passageIds": { "type": "array", "items": { "type": "string" } }
                    },
                    "required": ["text", "passageIds"]
                }
            },
            "unsupported": { "type": "boolean" }
        },
        "required": ["claims", "unsupported"]
    })
}

/// Checks the model's answer against the ids that were sent (`ids[i]` is passage `i`, or `None`
/// when that passage was offered but not sent, so citing it is citing something unknown).
pub fn check(answer: &Value, ids: &[Option<String>]) -> Checked {
    let unsupported = answer
        .get("unsupported")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let raw = answer
        .get("claims")
        .and_then(Value::as_array)
        .map_or(&[][..], Vec::as_slice);

    let mut claims = Vec::new();
    let mut dropped = 0u32;
    for claim in raw {
        match accept(claim, ids) {
            Some(accepted) if claims.len() < MAX_CLAIMS => claims.push(accepted),
            _ => dropped += 1,
        }
    }

    let declined = if unsupported {
        Some(Declined::Unsupported)
    } else if claims.is_empty() {
        Some(Declined::NoValidClaims)
    } else {
        None
    };
    if declined.is_some() {
        claims.clear();
    }
    Checked {
        claims,
        dropped,
        declined,
    }
}

fn accept(claim: &Value, ids: &[Option<String>]) -> Option<AcceptedClaim> {
    let text = claim.get("text")?.as_str()?.trim();
    if text.is_empty() {
        return None;
    }
    let cited = claim.get("passageIds")?.as_array()?;
    if cited.is_empty() {
        return None;
    }
    let mut passages = Vec::new();
    for id in cited {
        let position = ids
            .iter()
            .position(|known| known.as_deref().is_some_and(|k| Some(k) == id.as_str()))?;
        if !passages.contains(&position) {
            passages.push(position);
        }
    }
    Some(AcceptedClaim {
        text: text.chars().take(MAX_CLAIM_CHARS).collect(),
        passages,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ids() -> Vec<Option<String>> {
        vec![
            Some("pa-0".into()),
            Some("pa-1".into()),
            Some("pa-2".into()),
        ]
    }

    #[test]
    fn a_claim_that_cites_a_sent_passage_is_kept_with_its_positions() {
        let answer = json!({"claims":[{"text":"Cats purr.","passageIds":["pa-2","pa-0","pa-2"]}],"unsupported":false});
        let checked = check(&answer, &ids());
        assert_eq!(checked.declined, None);
        assert_eq!(checked.dropped, 0);
        assert_eq!(
            checked.claims,
            vec![AcceptedClaim {
                text: "Cats purr.".into(),
                passages: vec![2, 0]
            }]
        );
    }

    #[test]
    fn a_claim_citing_an_unknown_id_is_dropped_and_counted_even_if_it_also_cites_a_real_one() {
        let answer = json!({"claims":[
            {"text":"Made up.","passageIds":["pa-9"]},
            {"text":"Half made up.","passageIds":["pa-1","pb-1"]},
            {"text":"Fine.","passageIds":["pa-1"]}
        ],"unsupported":false});
        let checked = check(&answer, &ids());
        assert_eq!(checked.dropped, 2);
        assert_eq!(checked.claims.len(), 1);
        assert_eq!(checked.claims[0].text, "Fine.");
    }

    #[test]
    fn a_claim_with_no_citation_or_no_words_is_dropped() {
        let answer = json!({"claims":[
            {"text":"No sources.","passageIds":[]},
            {"text":"   ","passageIds":["pa-0"]}
        ],"unsupported":false});
        let checked = check(&answer, &ids());
        assert_eq!(checked.dropped, 2);
        assert_eq!(checked.declined, Some(Declined::NoValidClaims));
        assert!(checked.claims.is_empty());
    }

    #[test]
    fn an_answer_left_with_no_valid_claim_is_declined() {
        let answer =
            json!({"claims":[{"text":"Invented.","passageIds":["zzz"]}],"unsupported":false});
        let checked = check(&answer, &ids());
        assert_eq!(checked.declined, Some(Declined::NoValidClaims));
        assert_eq!(checked.dropped, 1);
    }

    #[test]
    fn a_model_that_says_unsupported_is_declined_whatever_else_it_wrote() {
        let answer = json!({"claims":[{"text":"Maybe.","passageIds":["pa-0"]}],"unsupported":true});
        let checked = check(&answer, &ids());
        assert_eq!(checked.declined, Some(Declined::Unsupported));
        assert!(checked.claims.is_empty());
    }

    #[test]
    fn a_passage_that_was_offered_but_not_sent_cannot_be_cited() {
        let ids = vec![Some("pa-0".to_string()), None, Some("pa-2".to_string())];
        let answer = json!({"claims":[{"text":"Cites the unsent one.","passageIds":["pa-1"]}],"unsupported":false});
        let checked = check(&answer, &ids);
        assert_eq!(checked.declined, Some(Declined::NoValidClaims));
        assert_eq!(checked.dropped, 1);
        let empty_id =
            json!({"claims":[{"text":"Empty id.","passageIds":[""]}],"unsupported":false});
        assert_eq!(check(&empty_id, &ids).dropped, 1);
    }

    #[test]
    fn the_schema_is_strict_and_asks_for_every_key() {
        let schema = schema();
        assert_eq!(schema["additionalProperties"], false);
        assert_eq!(schema["required"], json!(["claims", "unsupported"]));
        assert_eq!(
            schema["properties"]["claims"]["items"]["required"],
            json!(["text", "passageIds"])
        );
    }

    #[test]
    fn claims_beyond_the_limit_are_counted_as_dropped_and_long_ones_cut() {
        let many: Vec<Value> = (0..10)
            .map(|i| json!({"text": format!("Claim {i}"), "passageIds": ["pa-0"]}))
            .collect();
        let checked = check(&json!({"claims": many, "unsupported": false}), &ids());
        assert_eq!(checked.claims.len(), MAX_CLAIMS);
        assert_eq!(checked.dropped, 2);
        let long = "x".repeat(MAX_CLAIM_CHARS + 50);
        let checked = check(
            &json!({"claims":[{"text":long,"passageIds":["pa-0"]}],"unsupported":false}),
            &ids(),
        );
        assert_eq!(checked.claims[0].text.chars().count(), MAX_CLAIM_CHARS);
    }
}
