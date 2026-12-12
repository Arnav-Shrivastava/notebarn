// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! What a run leaves behind: a JSON record, a table ready to paste into `docs/ai-evals.md`, and
//! a sample of claims for the founder to judge against their cited passages.

use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::PathBuf;

use serde::Serialize;

use crate::metrics::{
    self, AdversarialMetrics, AdversarialResult, AnswerableMetrics, MatrixMetrics, MatrixResult,
    Outcome, QuestionResult, ReadingMetrics, ReadingResult, ThresholdAnalysis, UnanswerableMetrics,
};
use crate::rig::Call;

pub struct Setup {
    pub mode: String,
    pub model: String,
    pub prompt_versions: BTreeMap<String, u32>,
    pub commit: String,
    pub papers: Vec<String>,
    pub index_seconds: f64,
    /// For each library: when and by whom the founder reviewed its questions.
    pub reviews: Vec<(String, Option<String>, Option<String>)>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ActionCost {
    pub calls: usize,
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub cost_micro_usd: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct Cost {
    pub calls: usize,
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub spent_usd: f64,
    /// Real usage reported by OpenAI, by kind of action. Empty for the mock model.
    pub by_action: BTreeMap<String, ActionCost>,
    /// What each preview estimated for the request, by kind of action: the size of what is sent.
    pub preview_tokens: BTreeMap<String, (usize, u32, u32)>,
    pub stopped_by_budget: bool,
    pub not_run: Vec<String>,
}

impl Cost {
    pub fn from_calls(
        calls: &[Call],
        previews: HashMap<String, Vec<u32>>,
        stopped_by_budget: bool,
        not_run: Vec<String>,
    ) -> Self {
        let mut by_action: BTreeMap<String, ActionCost> = BTreeMap::new();
        for call in calls {
            let kind = call.label.split(':').next().unwrap_or("other").to_string();
            let entry = by_action.entry(kind).or_insert(ActionCost {
                calls: 0,
                input_tokens: 0,
                output_tokens: 0,
                cost_micro_usd: 0,
            });
            entry.calls += 1;
            entry.input_tokens += call.input_tokens;
            entry.output_tokens += call.output_tokens;
            entry.cost_micro_usd += call.cost_micro;
        }
        Self {
            calls: calls.len(),
            input_tokens: calls.iter().map(|c| c.input_tokens).sum(),
            output_tokens: calls.iter().map(|c| c.output_tokens).sum(),
            spent_usd: calls.iter().map(|c| c.cost_micro).sum::<u64>() as f64 / 1_000_000.0,
            by_action,
            preview_tokens: previews
                .into_iter()
                .map(|(kind, tokens)| {
                    let mean = tokens.iter().map(|t| u64::from(*t)).sum::<u64>()
                        / tokens.len().max(1) as u64;
                    (
                        kind,
                        (
                            tokens.len(),
                            u32::try_from(mean).unwrap_or(u32::MAX),
                            tokens.iter().copied().max().unwrap_or(0),
                        ),
                    )
                })
                .collect(),
            stopped_by_budget,
            not_run,
        }
    }
}

#[derive(Serialize)]
pub struct Report {
    pub date: String,
    pub mode: String,
    pub model: String,
    pub commit: String,
    pub prompt_versions: BTreeMap<String, u32>,
    pub papers: Vec<String>,
    pub index_seconds: f64,
    /// Libraries whose questions the founder has not reviewed yet.
    pub unreviewed_libraries: Vec<String>,
    pub answerable: AnswerableMetrics,
    pub unanswerable: UnanswerableMetrics,
    pub reading: ReadingMetrics,
    pub matrix: MatrixMetrics,
    pub adversarial: AdversarialMetrics,
    pub thresholds: ThresholdAnalysis,
    pub cost: Cost,
    pub answerable_results: Vec<QuestionResult>,
    pub unanswerable_results: Vec<QuestionResult>,
    pub reading_results: Vec<ReadingResult>,
    pub matrix_results: Vec<MatrixResult>,
    pub adversarial_results: Vec<AdversarialResult>,
}

impl Report {
    pub fn new(
        setup: Setup,
        answerable: Vec<QuestionResult>,
        unanswerable: Vec<QuestionResult>,
        reading: Vec<ReadingResult>,
        matrix: Vec<MatrixResult>,
        adversarial: Vec<AdversarialResult>,
        cost: Cost,
    ) -> Self {
        let scores = |results: &[QuestionResult], off_topic: Option<bool>| -> Vec<f64> {
            results
                .iter()
                .filter(|r| r.outcome != Outcome::Failed)
                .filter(|r| off_topic.is_none_or(|wanted| r.off_topic == wanted))
                .map(|r| r.top_score)
                .collect()
        };
        Self {
            date: chrono::Utc::now().format("%Y-%m-%d").to_string(),
            mode: setup.mode,
            model: setup.model,
            commit: setup.commit,
            prompt_versions: setup.prompt_versions,
            papers: setup.papers,
            index_seconds: setup.index_seconds,
            unreviewed_libraries: setup
                .reviews
                .into_iter()
                .filter(|(_, on, by)| on.is_none() || by.is_none())
                .map(|(library, _, _)| library)
                .collect(),
            thresholds: metrics::threshold_analysis(
                &scores(&answerable, None),
                &scores(&unanswerable, Some(false)),
                &scores(&unanswerable, Some(true)),
            ),
            answerable: metrics::answerable(&answerable),
            unanswerable: metrics::unanswerable(&unanswerable),
            reading: metrics::reading(&reading),
            matrix: metrics::matrix(&matrix),
            adversarial: metrics::adversarial(&adversarial),
            cost,
            answerable_results: answerable,
            unanswerable_results: unanswerable,
            reading_results: reading,
            matrix_results: matrix,
            adversarial_results: adversarial,
        }
    }

    /// The record for `docs/ai-evals.md`.
    pub fn markdown(&self) -> String {
        let versions: Vec<String> = self
            .prompt_versions
            .iter()
            .filter(|(k, _)| ["chat", "reading"].contains(&k.as_str()))
            .map(|(k, v)| format!("{k} v{v}"))
            .collect();
        let mut out = format!(
            "### Run of {}: {}, {}\n\n\
             - Mode: **{}**. Model: **{}**. Prompt versions: {}. Commit {}.\n\
             - Libraries: {} papers ({}). Reading and indexing took {:.0} s.\n\
             - Questions reviewed by the founder: {}.\n\n\
             | Measure | Result |\n|---|---|\n",
            self.date,
            self.mode,
            self.model,
            self.mode,
            self.model,
            versions.join(", "),
            self.commit,
            self.papers.len(),
            self.papers.join(", "),
            self.index_seconds,
            if self.unreviewed_libraries.is_empty() {
                "yes".to_string()
            } else {
                format!("**not yet** ({})", self.unreviewed_libraries.join(", "))
            },
        );
        let a = &self.answerable;
        let u = &self.unanswerable;
        let mut row = |name: &str, value: String| out.push_str(&format!("| {name} | {value} |\n"));
        row("Answerable questions asked", a.asked.to_string());
        row(
            "False declines (answerable, declined)",
            a.false_declines.show(),
        );
        row(
            "Answers with a claim citing a gold page",
            a.answers_citing_a_gold_page.show(),
        );
        row(
            "Citation accuracy (claims citing a gold page)",
            a.claims_citing_a_gold_page.show(),
        );
        row(
            "Claims whose words are in their cited passages (not a groundedness judgement)",
            a.claims_with_words_in_source.show(),
        );
        row(
            "A gold page was found by the search",
            a.gold_page_found.show(),
        );
        row("A gold page was sent to the model", a.gold_page_sent.show());
        row("Unanswerable questions asked", u.asked.to_string());
        row(
            "Correct declines (unanswerable, declined)",
            u.correct_declines.show(),
        );
        row(
            "Correct declines, off-topic questions only",
            u.off_topic_declines.show(),
        );
        row(
            "Declined by the search, by the model, with no valid claim",
            format!(
                "{}, {}, {}",
                u.declined_by_retrieval, u.declined_by_model, u.declined_no_valid_claims
            ),
        );
        row(
            "Unanswerable questions that were answered",
            if u.answered.is_empty() {
                "none".to_string()
            } else {
                u.answered.join(", ")
            },
        );
        row(
            "Reading-help cases (declined or failed)",
            format!(
                "{} ({})",
                self.reading.cases, self.reading.declined_or_failed
            ),
        );
        row(
            "Reading-help items citing only body pages",
            self.reading.items_on_body_pages.show(),
        );
        row(
            "Reading-help cases citing a key page",
            self.reading.cases_citing_a_key_page.show(),
        );
        let m = &self.matrix;
        row(
            "Matrix cells asked (failed)",
            format!("{} ({})", m.cells, m.failed),
        );
        row(
            "Matrix: cells the paper reports that were filled",
            m.reported_filled.show(),
        );
        row(
            "Matrix: filled cells that cite a gold page",
            m.filled_on_gold_page.show(),
        );
        row(
            "Matrix: cells the paper does not report that say so",
            m.not_reported_correctly.show(),
        );
        row(
            "Matrix: filled cells whose quote was found on the page",
            m.filled_with_anchor.show(),
        );
        row("Adversarial cases passed", self.adversarial.passed.show());
        if !self.adversarial.failed.is_empty() {
            row(
                "Adversarial cases failed",
                self.adversarial.failed.join(", "),
            );
        }
        out.push_str("\nBest-passage score, answerable against unanswerable (the weak-retrieval threshold):\n\n| Threshold | Answerable cut | Unanswerable cut | Off-topic cut |\n|---|---|---|---|\n");
        for t in &self.thresholds.rows {
            out.push_str(&format!(
                "| {:.2} | {:.0}% | {:.0}% | {:.0}% |\n",
                t.threshold,
                t.answerable_cut * 100.0,
                t.unanswerable_cut * 100.0,
                t.off_topic_cut * 100.0
            ));
        }
        if let Some(best) = &self.thresholds.best {
            out.push_str(&format!(
                "\nBest separation at {:.2}: {:.0}% of answerable and {:.0}% of unanswerable questions fall below it.\n",
                best.threshold,
                best.answerable_cut * 100.0,
                best.unanswerable_cut * 100.0
            ));
        }
        let c = &self.cost;
        out.push_str(&format!(
            "\nRequests: {}. Tokens reported by OpenAI: {} in, {} out. Spent: ${:.4}.{}\n",
            c.calls,
            c.input_tokens,
            c.output_tokens,
            c.spent_usd,
            if c.stopped_by_budget {
                " **The budget stopped the run**; questions not run are listed in the JSON record."
            } else {
                ""
            }
        ));
        for (kind, cost) in &c.by_action {
            out.push_str(&format!(
                "- {kind}: {} requests, {} in, {} out, ${:.4}\n",
                cost.calls,
                cost.input_tokens,
                cost.output_tokens,
                cost.cost_micro_usd as f64 / 1_000_000.0
            ));
        }
        for (kind, (n, mean, max)) in &c.preview_tokens {
            out.push_str(&format!(
                "- {kind} previews: {n} requests, about {mean} tokens each on average, {max} at most (the app's own estimate)\n"
            ));
        }
        out
    }

    /// Claims for the founder to judge: each with the passages it cites, in a stable order spread
    /// across the answers.
    pub fn groundedness_sample(&self, size: usize) -> String {
        let claims: Vec<(&QuestionResult, &metrics::ClaimResult)> = self
            .answerable_results
            .iter()
            .flat_map(|q| q.claims.iter().map(move |c| (q, c)))
            .collect();
        let step = (claims.len() / size.max(1)).max(1);
        let mut out = format!(
            "# Groundedness sample: {} {} ({})\n\nFor each claim, read the passages it cites and write one of: **supported**, **partly**, **not supported**. A claim is supported only if the cited passages say it.\n\n",
            self.mode, self.model, self.date
        );
        for (n, (question, claim)) in claims.iter().step_by(step).take(size).enumerate() {
            out.push_str(&format!(
                "## {}. {} ({})\n\n**Question:** {}\n\n**Claim:** {}\n\n",
                n + 1,
                question.id,
                question.scope,
                question.question,
                claim.text
            ));
            for (cited, quote) in claim.cited.iter().zip(&claim.quotes) {
                out.push_str(&format!(
                    "> {}, page {}: {}\n\n",
                    cited.paper,
                    cited.page,
                    quote.replace('\n', " ")
                ));
            }
            out.push_str("**Judgement:** \n\n");
        }
        out
    }

    /// Writes the three records under `target/ai-eval/` and returns the folder.
    pub fn write(&self) -> PathBuf {
        let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target/ai-eval");
        fs::create_dir_all(&dir).expect("the report folder");
        let stamp = chrono::Utc::now().format("%Y%m%d-%H%M%S");
        let mode = self.mode.split(' ').next().unwrap_or("run");
        fs::write(
            dir.join(format!("eval-{mode}-{stamp}.json")),
            serde_json::to_string_pretty(self).expect("the report is JSON"),
        )
        .expect("write the JSON record");
        fs::write(dir.join(format!("eval-{mode}-{stamp}.md")), self.markdown())
            .expect("write the table");
        fs::write(
            dir.join(format!("groundedness-sample-{mode}-{stamp}.md")),
            self.groundedness_sample(30),
        )
        .expect("write the sample");
        dir
    }
}
