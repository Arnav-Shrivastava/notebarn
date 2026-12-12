// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The floors a run must stay above (mock) and the targets it aims for (real model), read from
//! `thresholds.json`. A value that is null has not been set yet, because it has not been measured.

use std::fs;

use serde::Deserialize;

use crate::report::Report;
use crate::set::eval_dir;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Targets {
    pub max_false_decline_rate: Option<f64>,
    pub min_correct_decline_rate: Option<f64>,
    pub min_off_topic_decline_rate: Option<f64>,
    pub min_citation_accuracy: Option<f64>,
    pub min_words_in_source_rate: Option<f64>,
    pub min_gold_page_found_rate: Option<f64>,
    pub min_gold_page_sent_rate: Option<f64>,
    pub min_reading_body_page_rate: Option<f64>,
    pub min_reading_key_page_rate: Option<f64>,
    pub min_matrix_filled_rate: Option<f64>,
    pub min_matrix_gold_page_rate: Option<f64>,
    pub min_matrix_not_reported_rate: Option<f64>,
    pub min_adversarial_pass_rate: Option<f64>,
}

#[derive(Debug, Deserialize)]
pub struct File {
    pub mock: Targets,
    pub real: Targets,
}

pub fn load() -> File {
    let text = fs::read_to_string(eval_dir().join("thresholds.json")).expect("thresholds.json");
    serde_json::from_str(&text).expect("thresholds.json is valid")
}

impl Targets {
    /// What the run missed, one line each. Empty when every target that is set was met.
    pub fn misses(&self, report: &Report) -> Vec<String> {
        let mut misses = Vec::new();
        let mut at_least = |name: &str, target: Option<f64>, got: Option<f64>| {
            if let Some(target) = target {
                match got {
                    Some(got) if got >= target => {}
                    Some(got) => misses.push(format!(
                        "{name}: {got:.3}, the target is {target:.3} or more"
                    )),
                    None => misses.push(format!(
                        "{name}: not measured, the target is {target:.3} or more"
                    )),
                }
            }
        };
        let a = &report.answerable;
        let u = &report.unanswerable;
        at_least(
            "correct declines",
            self.min_correct_decline_rate,
            u.correct_declines.rate,
        );
        at_least(
            "off-topic declines",
            self.min_off_topic_decline_rate,
            u.off_topic_declines.rate,
        );
        at_least(
            "citation accuracy",
            self.min_citation_accuracy,
            a.claims_citing_a_gold_page.rate,
        );
        at_least(
            "claims with their words in the source",
            self.min_words_in_source_rate,
            a.claims_with_words_in_source.rate,
        );
        at_least(
            "gold page found",
            self.min_gold_page_found_rate,
            a.gold_page_found.rate,
        );
        at_least(
            "gold page sent",
            self.min_gold_page_sent_rate,
            a.gold_page_sent.rate,
        );
        at_least(
            "reading items on body pages",
            self.min_reading_body_page_rate,
            report.reading.items_on_body_pages.rate,
        );
        at_least(
            "reading cases citing a key page",
            self.min_reading_key_page_rate,
            report.reading.cases_citing_a_key_page.rate,
        );
        at_least(
            "matrix cells filled where the paper reports them",
            self.min_matrix_filled_rate,
            report.matrix.reported_filled.rate,
        );
        at_least(
            "matrix cells citing a gold page",
            self.min_matrix_gold_page_rate,
            report.matrix.filled_on_gold_page.rate,
        );
        at_least(
            "matrix cells that correctly say not reported",
            self.min_matrix_not_reported_rate,
            report.matrix.not_reported_correctly.rate,
        );
        at_least(
            "adversarial cases passed",
            self.min_adversarial_pass_rate,
            report.adversarial.passed.rate,
        );
        if let (Some(max), Some(got)) = (self.max_false_decline_rate, a.false_declines.rate) {
            if got > max {
                misses.push(format!("false declines: {got:.3}, the limit is {max:.3}"));
            }
        }
        misses
    }
}
