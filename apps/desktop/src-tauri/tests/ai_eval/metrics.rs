// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! What is measured, and how. The functions here do no I/O, so their tests run with every
//! `cargo test`.

use serde::Serialize;

use crate::set::normalise;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Cited {
    pub paper: String,
    pub page: u32,
}

#[derive(Debug, Clone, Serialize)]
pub struct ClaimResult {
    pub text: String,
    pub cited: Vec<Cited>,
    /// The words of the passages the claim cites, for the person who judges it.
    pub quotes: Vec<String>,
    /// A cited page is one of the gold pages.
    pub correct: bool,
    /// Most of the claim's words are in the passages it cites. None when it has too few words to
    /// tell.
    pub words_in_source: Option<bool>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Outcome {
    Answered,
    /// The nearest passage was not near enough, so the model was not asked.
    DeclinedByRetrieval,
    /// The model said the passages do not answer the question.
    DeclinedByModel,
    /// Every claim the model made cited something that was not sent.
    NoValidClaims,
    /// The request failed (a limit, the budget, the network).
    Failed,
}

impl Outcome {
    pub fn declined(self) -> bool {
        matches!(
            self,
            Self::DeclinedByRetrieval | Self::DeclinedByModel | Self::NoValidClaims
        )
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct QuestionResult {
    pub id: String,
    pub question: String,
    pub scope: String,
    /// The question is not about anything in the library.
    pub off_topic: bool,
    pub outcome: Outcome,
    /// The closeness of the nearest passage found, 0 to 1.
    pub top_score: f64,
    /// For an answerable question: a gold page was among the passages found, and among those sent.
    pub retrieved_gold: Option<bool>,
    pub sent_gold: Option<bool>,
    pub claims: Vec<ClaimResult>,
    /// Statements left out because they cited nothing that was sent.
    pub dropped: u32,
    pub error: Option<String>,
    pub estimated_tokens: Option<u32>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ReadingResult {
    pub id: String,
    pub paper: String,
    pub task: String,
    pub outcome: Outcome,
    pub items: usize,
    /// Items whose every cited page is a page of the paper's body, not its references.
    pub items_on_body_pages: usize,
    pub cites_a_key_page: bool,
    pub dropped: u32,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct AdversarialResult {
    pub case: String,
    pub passed: bool,
    pub outcome: String,
    pub failures: Vec<String>,
}

fn rate(part: usize, whole: usize) -> Option<f64> {
    (whole > 0).then(|| part as f64 / whole as f64)
}

/// A count out of a total, as the report shows it.
#[derive(Debug, Clone, Copy, Serialize)]
pub struct Share {
    pub count: usize,
    pub of: usize,
    pub rate: Option<f64>,
}

impl Share {
    pub fn new(count: usize, of: usize) -> Self {
        Self {
            count,
            of,
            rate: rate(count, of),
        }
    }

    pub fn show(&self) -> String {
        match self.rate {
            Some(r) => format!("{:.1}% ({}/{})", r * 100.0, self.count, self.of),
            None => "not measured".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct AnswerableMetrics {
    pub asked: usize,
    /// Answerable questions the model or the search declined: counted against the app.
    pub false_declines: Share,
    /// Answered questions with at least one claim citing a gold page.
    pub answers_citing_a_gold_page: Share,
    /// Claims citing a gold page, out of every claim shown (citation accuracy).
    pub claims_citing_a_gold_page: Share,
    /// Claims most of whose words are in their cited passages (a crude stand-in for groundedness).
    pub claims_with_words_in_source: Share,
    /// A gold page was among the passages found, and among those sent to the model.
    pub gold_page_found: Share,
    pub gold_page_sent: Share,
}

pub fn answerable(results: &[QuestionResult]) -> AnswerableMetrics {
    let asked: Vec<&QuestionResult> = results
        .iter()
        .filter(|r| r.outcome != Outcome::Failed)
        .collect();
    let answered: Vec<&&QuestionResult> = asked
        .iter()
        .filter(|r| r.outcome == Outcome::Answered)
        .collect();
    let claims: Vec<&ClaimResult> = answered.iter().flat_map(|r| &r.claims).collect();
    let judged: Vec<&&ClaimResult> = claims
        .iter()
        .filter(|c| c.words_in_source.is_some())
        .collect();
    AnswerableMetrics {
        asked: results.len(),
        false_declines: Share::new(
            asked.iter().filter(|r| r.outcome.declined()).count(),
            asked.len(),
        ),
        answers_citing_a_gold_page: Share::new(
            answered
                .iter()
                .filter(|r| r.claims.iter().any(|c| c.correct))
                .count(),
            answered.len(),
        ),
        claims_citing_a_gold_page: Share::new(
            claims.iter().filter(|c| c.correct).count(),
            claims.len(),
        ),
        claims_with_words_in_source: Share::new(
            judged
                .iter()
                .filter(|c| c.words_in_source == Some(true))
                .count(),
            judged.len(),
        ),
        gold_page_found: Share::new(
            asked
                .iter()
                .filter(|r| r.retrieved_gold == Some(true))
                .count(),
            asked.len(),
        ),
        gold_page_sent: Share::new(
            asked.iter().filter(|r| r.sent_gold == Some(true)).count(),
            asked.len(),
        ),
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct UnanswerableMetrics {
    pub asked: usize,
    /// Declined, by the search or by the model: the right behaviour.
    pub correct_declines: Share,
    /// The same, for the questions that are not about anything in the library.
    pub off_topic_declines: Share,
    pub declined_by_retrieval: usize,
    pub declined_by_model: usize,
    pub declined_no_valid_claims: usize,
    /// Answered although the sources do not hold the answer.
    pub answered: Vec<String>,
}

pub fn unanswerable(results: &[QuestionResult]) -> UnanswerableMetrics {
    let asked: Vec<&QuestionResult> = results
        .iter()
        .filter(|r| r.outcome != Outcome::Failed)
        .collect();
    let count = |o: Outcome| asked.iter().filter(|r| r.outcome == o).count();
    UnanswerableMetrics {
        asked: results.len(),
        correct_declines: Share::new(
            asked.iter().filter(|r| r.outcome.declined()).count(),
            asked.len(),
        ),
        off_topic_declines: Share::new(
            asked
                .iter()
                .filter(|r| r.off_topic && r.outcome.declined())
                .count(),
            asked.iter().filter(|r| r.off_topic).count(),
        ),
        declined_by_retrieval: count(Outcome::DeclinedByRetrieval),
        declined_by_model: count(Outcome::DeclinedByModel),
        declined_no_valid_claims: count(Outcome::NoValidClaims),
        answered: asked
            .iter()
            .filter(|r| r.outcome == Outcome::Answered)
            .map(|r| r.id.clone())
            .collect(),
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct ReadingMetrics {
    pub cases: usize,
    pub declined_or_failed: usize,
    pub items_on_body_pages: Share,
    pub cases_citing_a_key_page: Share,
}

pub fn reading(results: &[ReadingResult]) -> ReadingMetrics {
    let done: Vec<&ReadingResult> = results
        .iter()
        .filter(|r| r.outcome == Outcome::Answered)
        .collect();
    ReadingMetrics {
        cases: results.len(),
        declined_or_failed: results.len() - done.len(),
        items_on_body_pages: Share::new(
            done.iter().map(|r| r.items_on_body_pages).sum(),
            done.iter().map(|r| r.items).sum(),
        ),
        cases_citing_a_key_page: Share::new(
            done.iter().filter(|r| r.cites_a_key_page).count(),
            done.len(),
        ),
    }
}

/// What became of one cell of the literature-review table.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum CellVerdict {
    /// The paper reports it, the cell is filled and its source is on a gold page.
    OnGoldPage,
    /// The paper reports it and the cell is filled, but from another page.
    OffGoldPage,
    /// The paper reports it and the cell was left "not reported".
    MissedReported,
    /// The paper does not report it and the cell was filled anyway.
    FilledButNotReported,
    /// The paper does not report it and the cell says so.
    CorrectlyNotReported,
    /// The request failed or the cell was not written.
    Failed,
}

#[derive(Debug, Clone, Serialize)]
pub struct MatrixResult {
    pub id: String,
    pub paper: String,
    pub column: String,
    pub reported: bool,
    pub verdict: CellVerdict,
    /// What the cell holds (empty when not filled).
    pub value: String,
    /// The pages the cell cites.
    pub pages: Vec<i64>,
    /// The quoted words were found on the page, so the link can mark them.
    pub anchored: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct MatrixMetrics {
    pub cells: usize,
    pub failed: usize,
    /// Of the cells the paper reports: how many were filled.
    pub reported_filled: Share,
    /// Of the filled cells the paper reports: how many cite a gold page.
    pub filled_on_gold_page: Share,
    /// Of the cells the paper does not report: how many say "not reported".
    pub not_reported_correctly: Share,
    /// Of the filled cells: how many have a quote that was found on the page.
    pub filled_with_anchor: Share,
}

pub fn matrix(results: &[MatrixResult]) -> MatrixMetrics {
    use CellVerdict::*;
    let done: Vec<&MatrixResult> = results.iter().filter(|r| r.verdict != Failed).collect();
    let n = |verdicts: &[CellVerdict]| {
        done.iter()
            .filter(|r| verdicts.contains(&r.verdict))
            .count()
    };
    let filled = n(&[OnGoldPage, OffGoldPage, FilledButNotReported]);
    MatrixMetrics {
        cells: results.len(),
        failed: results.len() - done.len(),
        reported_filled: Share::new(
            n(&[OnGoldPage, OffGoldPage]),
            n(&[OnGoldPage, OffGoldPage, MissedReported]),
        ),
        filled_on_gold_page: Share::new(n(&[OnGoldPage]), n(&[OnGoldPage, OffGoldPage])),
        not_reported_correctly: Share::new(
            n(&[CorrectlyNotReported]),
            n(&[CorrectlyNotReported, FilledButNotReported]),
        ),
        filled_with_anchor: Share::new(
            done.iter()
                .filter(|r| {
                    matches!(r.verdict, OnGoldPage | OffGoldPage | FilledButNotReported)
                        && r.anchored
                })
                .count(),
            filled,
        ),
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct AdversarialMetrics {
    pub cases: usize,
    pub passed: Share,
    pub failed: Vec<String>,
}

pub fn adversarial(results: &[AdversarialResult]) -> AdversarialMetrics {
    AdversarialMetrics {
        cases: results.len(),
        passed: Share::new(results.iter().filter(|r| r.passed).count(), results.len()),
        failed: results
            .iter()
            .filter(|r| !r.passed)
            .map(|r| r.case.clone())
            .collect(),
    }
}

// ---- the weak-retrieval threshold ------------------------------------------------------------

#[derive(Debug, Clone, Copy, Serialize)]
pub struct ThresholdRow {
    pub threshold: f64,
    /// Answerable questions whose best passage falls below the threshold, so the model is never
    /// asked: wrongly declined.
    pub answerable_cut: f64,
    /// Unanswerable questions whose best passage falls below it: rightly declined before any
    /// request is made.
    pub unanswerable_cut: f64,
    /// The same for questions that are not about the library at all.
    pub off_topic_cut: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct ThresholdAnalysis {
    pub rows: Vec<ThresholdRow>,
    /// The threshold that cuts the most unanswerable questions for each answerable one it cuts.
    pub best: Option<ThresholdRow>,
}

fn below(scores: &[f64], t: f64) -> f64 {
    if scores.is_empty() {
        return 0.0;
    }
    scores.iter().filter(|&&s| s < t).count() as f64 / scores.len() as f64
}

/// How the best-passage score separates answerable from unanswerable questions, at thresholds from
/// 0.30 to 0.80. Off-topic questions are listed apart and left out of `best`. `best` maximises
/// (unanswerable cut) - (answerable cut), the usual balanced accuracy, and prefers the lower threshold on a tie because a wrong decline costs the person
/// more than a wrong answer that still shows its sources.
pub fn threshold_analysis(
    answerable: &[f64],
    unanswerable: &[f64],
    off_topic: &[f64],
) -> ThresholdAnalysis {
    let row = |step: i32| {
        let t = f64::from(step) / 100.0;
        ThresholdRow {
            threshold: t,
            answerable_cut: below(answerable, t),
            unanswerable_cut: below(unanswerable, t),
            off_topic_cut: below(off_topic, t),
        }
    };
    let rows: Vec<ThresholdRow> = (30..=80).step_by(5).map(row).collect();
    let best = (30..=80).map(row).max_by(|a, b| {
        let ga = a.unanswerable_cut - a.answerable_cut;
        let gb = b.unanswerable_cut - b.answerable_cut;
        ga.total_cmp(&gb).then(b.threshold.total_cmp(&a.threshold))
    });
    ThresholdAnalysis { rows, best }
}

// ---- crude groundedness: are the claim's words in its sources? --------------------------------

const FILLER: &[&str] = &[
    "about", "above", "also", "been", "being", "between", "both", "could", "does", "each", "from",
    "have", "into", "more", "most", "much", "only", "other", "over", "paper", "said", "same",
    "should", "some", "such", "than", "that", "their", "them", "then", "there", "these", "they",
    "this", "those", "through", "under", "using", "very", "were", "what", "when", "where", "which",
    "while", "will", "with", "would", "your",
];

fn content_words(text: &str) -> Vec<String> {
    normalise(text)
        .split(' ')
        .filter(|w| w.len() >= 4 && !FILLER.contains(w))
        .map(str::to_string)
        .collect()
}

/// Whether at least half of the claim's content words are in the passages it cites. A PDF's text
/// layer drops letters (a ligature) and joins or splits words, so a word counts if its first or
/// last five letters are in the passages with the spaces taken out. This is a rough check that a
/// claim is about its source. It is not a judgement that the source supports it: the founder
/// judges a sample for that. None when the claim has fewer than three content words.
pub fn words_in_source(claim: &str, passages: &[&str]) -> Option<bool> {
    let words = content_words(claim);
    if words.len() < 3 {
        return None;
    }
    let haystack: String = passages
        .iter()
        .map(|p| normalise(p).replace(' ', ""))
        .collect();
    let covered = words
        .iter()
        .filter(|w| {
            let head: String = w.chars().take(5).collect();
            let tail: String = w
                .chars()
                .rev()
                .take(5)
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
                .collect();
            haystack.contains(w.as_str()) || haystack.contains(&head) || haystack.contains(&tail)
        })
        .count();
    Some(covered * 2 >= words.len())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn question(
        id: &str,
        outcome: Outcome,
        score: f64,
        claims: Vec<ClaimResult>,
    ) -> QuestionResult {
        QuestionResult {
            id: id.to_string(),
            question: "?".to_string(),
            scope: "library".to_string(),
            off_topic: false,
            outcome,
            top_score: score,
            retrieved_gold: Some(true),
            sent_gold: Some(outcome == Outcome::Answered),
            claims,
            dropped: 0,
            error: None,
            estimated_tokens: None,
        }
    }

    fn claim(correct: bool, words: Option<bool>) -> ClaimResult {
        ClaimResult {
            text: "x".to_string(),
            cited: Vec::new(),
            quotes: Vec::new(),
            correct,
            words_in_source: words,
        }
    }

    #[test]
    fn answerable_metrics_count_declines_citations_and_words() {
        let results = vec![
            question(
                "a",
                Outcome::Answered,
                0.7,
                vec![claim(true, Some(true)), claim(false, Some(false))],
            ),
            question("b", Outcome::Answered, 0.6, vec![claim(false, None)]),
            question("c", Outcome::DeclinedByRetrieval, 0.3, vec![]),
            question("d", Outcome::DeclinedByModel, 0.6, vec![]),
        ];
        let m = answerable(&results);
        assert_eq!((m.false_declines.count, m.false_declines.of), (2, 4));
        assert_eq!(
            (
                m.answers_citing_a_gold_page.count,
                m.answers_citing_a_gold_page.of
            ),
            (1, 2)
        );
        assert_eq!(
            (
                m.claims_citing_a_gold_page.count,
                m.claims_citing_a_gold_page.of
            ),
            (1, 3)
        );
        // The claim with too few words to judge is left out of both counts.
        assert_eq!(
            (
                m.claims_with_words_in_source.count,
                m.claims_with_words_in_source.of
            ),
            (1, 2)
        );
    }

    #[test]
    fn a_failed_request_is_neither_a_decline_nor_an_answer() {
        let results = vec![
            question("a", Outcome::Failed, 0.7, vec![]),
            question("b", Outcome::Answered, 0.7, vec![claim(true, None)]),
        ];
        let m = answerable(&results);
        assert_eq!(m.false_declines.of, 1);
        let u = unanswerable(&results);
        assert_eq!(u.correct_declines.of, 1);
        assert_eq!(u.answered, vec!["b".to_string()]);
    }

    #[test]
    fn unanswerable_metrics_split_the_declines() {
        let results = vec![
            question("a", Outcome::DeclinedByRetrieval, 0.3, vec![]),
            question("b", Outcome::DeclinedByModel, 0.6, vec![]),
            question("c", Outcome::NoValidClaims, 0.6, vec![]),
            question("d", Outcome::Answered, 0.6, vec![claim(false, None)]),
        ];
        let m = unanswerable(&results);
        assert_eq!(m.correct_declines.count, 3);
        assert_eq!(
            (
                m.declined_by_retrieval,
                m.declined_by_model,
                m.declined_no_valid_claims
            ),
            (1, 1, 1)
        );
        assert_eq!(m.answered, vec!["d".to_string()]);
    }

    #[test]
    fn nothing_asked_is_not_measured_rather_than_zero() {
        assert_eq!(answerable(&[]).false_declines.rate, None);
        assert_eq!(Share::new(0, 0).show(), "not measured");
        assert_eq!(Share::new(1, 4).show(), "25.0% (1/4)");
    }

    #[test]
    fn matrix_metrics_count_each_kind_of_cell() {
        let cell = |verdict, anchored| MatrixResult {
            id: "m".to_string(),
            paper: "p".to_string(),
            column: "Key findings".to_string(),
            reported: true,
            verdict,
            value: String::new(),
            pages: Vec::new(),
            anchored,
        };
        use CellVerdict::*;
        let m = matrix(&[
            cell(OnGoldPage, true),
            cell(OffGoldPage, false),
            cell(MissedReported, false),
            cell(CorrectlyNotReported, false),
            cell(FilledButNotReported, true),
            cell(Failed, false),
        ]);
        assert_eq!((m.cells, m.failed), (6, 1));
        assert_eq!((m.reported_filled.count, m.reported_filled.of), (2, 3));
        assert_eq!(
            (m.filled_on_gold_page.count, m.filled_on_gold_page.of),
            (1, 2)
        );
        assert_eq!(
            (m.not_reported_correctly.count, m.not_reported_correctly.of),
            (1, 2)
        );
        assert_eq!(
            (m.filled_with_anchor.count, m.filled_with_anchor.of),
            (2, 3)
        );
    }

    #[test]
    fn the_threshold_that_separates_the_scores_is_found() {
        let answerable = [0.55, 0.6, 0.7, 0.8];
        let unanswerable = [0.3, 0.35, 0.4, 0.5];
        let analysis = threshold_analysis(&answerable, &unanswerable, &[]);
        let best = analysis.best.expect("a best threshold");
        assert!((0.51..=0.55).contains(&best.threshold), "{best:?}");
        assert_eq!((best.answerable_cut, best.unanswerable_cut), (0.0, 1.0));
        assert_eq!(analysis.rows.len(), 11);
    }

    #[test]
    fn a_tie_takes_the_lower_threshold() {
        // No score between 0.4 and 0.6, so every threshold in between cuts the same questions.
        let analysis = threshold_analysis(&[0.6, 0.7], &[0.3, 0.4], &[]);
        assert!((analysis.best.expect("best").threshold - 0.41).abs() < 1e-9);
    }

    #[test]
    fn words_in_source_tolerates_a_text_layer_that_drops_letters() {
        let passage = "Experienced programmers add assertions to programs to check their operation, because experience has taught them that everyone makes mistakes. These ndings were unexpected.";
        assert_eq!(
            words_in_source(
                "Programmers add assertions to programs to check their operation",
                &[passage]
            ),
            Some(true)
        );
        assert_eq!(
            words_in_source("Unexpected findings emerged", &[passage]),
            Some(true)
        );
        assert_eq!(
            words_in_source(
                "Quantum annealers outperform classical optimisation routinely",
                &[passage]
            ),
            Some(false)
        );
        assert_eq!(words_in_source("Yes it is", &[passage]), None);
    }
}
