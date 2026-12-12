// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The AI evaluation (Prompt 6.10): labelled questions over openly licensed sample papers, run
//! through the real extraction, search, gateway and answer checks.
//!
//! The checks on the labelled set run with every `cargo test`. The evaluation itself is slow and,
//! with a real model, costs money, so it is ignored by default (see `docs/ai-evals.md`):
//!
//! ```text
//! node tools/ai-eval/fetch-samples.mjs
//! cargo test --test ai_eval -- --ignored --nocapture --test-threads=1
//! ```

#[path = "ai_eval/library.rs"]
mod library;
#[path = "ai_eval/metrics.rs"]
mod metrics;
#[path = "ai_eval/report.rs"]
mod report;
#[path = "ai_eval/rig.rs"]
mod rig;
#[path = "ai_eval/run.rs"]
mod run;
#[path = "ai_eval/set.rs"]
mod set;
#[path = "ai_eval/thresholds.rs"]
mod thresholds;

use std::collections::HashSet;

use set::{has_phrase, manifest, normalise, paper_libraries, question_files, Question};

#[test]
fn the_sample_papers_are_openly_licensed_and_pinned() {
    let manifest = manifest();
    assert!(
        manifest.libraries.len() >= 2,
        "two or three sample libraries"
    );
    let mut ids = HashSet::new();
    for library in &manifest.libraries {
        assert!(!library.title.is_empty());
        assert!(!library.papers.is_empty(), "{} has no papers", library.id);
        for paper in &library.papers {
            assert!(ids.insert(paper.id.clone()), "{} is repeated", paper.id);
            assert!(
                paper.licence.starts_with("CC BY") || paper.licence.starts_with("CC0"),
                "{}: licence {:?} is not CC BY or CC0",
                paper.id,
                paper.licence
            );
            assert!(
                paper.sha256.len() == 64 && paper.sha256.chars().all(|c| c.is_ascii_hexdigit()),
                "{}: the checksum is not a SHA-256",
                paper.id
            );
            assert!(paper.pages > 0 && paper.year >= 1990);
            assert!(!paper.title.is_empty() && !paper.authors.is_empty());
            assert!(!paper.identifier.is_empty());
        }
    }
}

#[test]
fn the_labelled_set_is_big_enough_and_well_formed() {
    let manifest = manifest();
    let libraries = paper_libraries(&manifest);
    let pages: std::collections::HashMap<&str, u32> = manifest
        .libraries
        .iter()
        .flat_map(|l| l.papers.iter().map(|p| (p.id.as_str(), p.pages)))
        .collect();
    let files = question_files();
    assert_eq!(
        files.len(),
        manifest.libraries.len(),
        "one file per library"
    );

    let (mut answerable, mut unanswerable, mut reading, mut matrix) = (0, 0, 0, 0);
    let mut seen = HashSet::new();
    for file in &files {
        assert!(!file.review.drafted_by.is_empty() && !file.review.drafted_on.is_empty());
        // The founder's review is dated or absent, never half filled.
        assert_eq!(
            file.review.founder_reviewed_on.is_some(),
            file.review.founder_reviewed_by.is_some(),
            "{}: a review needs both who and when",
            file.library
        );
        let in_library = |paper: &str| libraries.get(paper).is_some_and(|l| *l == file.library);
        let page_ok =
            |paper: &str, page: u32| pages.get(paper).is_some_and(|n| (1..=*n).contains(&page));
        let scope_ok = |scope: &str| {
            scope == "library" || scope.strip_prefix("paper:").is_some_and(in_library)
        };
        for question in &file.questions {
            assert!(
                seen.insert(question.id().to_string()),
                "{} is repeated",
                question.id()
            );
            match question {
                Question::Answerable {
                    id,
                    scope,
                    question,
                    answer,
                    gold,
                } => {
                    answerable += 1;
                    assert!(scope_ok(scope), "{id}: unknown scope {scope}");
                    assert!(question.ends_with('?') && !answer.is_empty(), "{id}");
                    assert!(!gold.is_empty(), "{id}: no gold pages");
                    for g in gold {
                        assert!(
                            in_library(&g.paper),
                            "{id}: {} is not in {}",
                            g.paper,
                            file.library
                        );
                        assert!(!g.pages.is_empty() && !g.evidence.is_empty(), "{id}");
                        for page in &g.pages {
                            assert!(page_ok(&g.paper, *page), "{id}: page {page} of {}", g.paper);
                        }
                        assert_eq!(
                            g.evidence,
                            g.evidence.to_lowercase(),
                            "{id}: evidence is written in lower case words"
                        );
                    }
                    if let Some(paper) = scope.strip_prefix("paper:") {
                        assert!(
                            gold.iter().all(|g| g.paper == paper),
                            "{id}: a paper-scoped question must be answered by that paper"
                        );
                    }
                }
                Question::Unanswerable {
                    id,
                    scope,
                    question,
                    why,
                    absent_terms,
                    ..
                } => {
                    unanswerable += 1;
                    assert!(scope_ok(scope), "{id}: unknown scope {scope}");
                    assert!(question.ends_with('?') && !why.is_empty(), "{id}");
                    assert!(!absent_terms.is_empty(), "{id}: nothing shows it is absent");
                }
                Question::Matrix {
                    id,
                    paper,
                    column,
                    reported,
                    gold_pages,
                    evidence,
                    absent_terms,
                    note,
                } => {
                    matrix += 1;
                    assert!(in_library(paper), "{id}");
                    assert!(
                        [
                            "Research question",
                            "Methodology",
                            "Sample size",
                            "Key findings",
                            "Limitations"
                        ]
                        .contains(&column.as_str()),
                        "{id}: column {column}"
                    );
                    assert!(!note.is_empty(), "{id}");
                    if *reported {
                        assert!(!gold_pages.is_empty() && !evidence.is_empty(), "{id}");
                        assert!(gold_pages.iter().all(|p| page_ok(paper, *p)), "{id}");
                        assert_eq!(evidence, &evidence.to_lowercase(), "{id}");
                    } else {
                        assert!(
                            gold_pages.is_empty() && !absent_terms.is_empty(),
                            "{id}: a cell the paper does not report needs words shown absent"
                        );
                    }
                }
                Question::Reading {
                    id,
                    paper,
                    task,
                    body_pages,
                    key_pages,
                    note,
                } => {
                    reading += 1;
                    assert!(in_library(paper), "{id}");
                    assert!(
                        ["summary", "key_claims", "methods", "glossary"].contains(&task.as_str()),
                        "{id}: task {task}"
                    );
                    assert!(!note.is_empty());
                    assert!(body_pages.iter().all(|p| page_ok(paper, *p)), "{id}");
                    assert!(
                        !key_pages.is_empty() && key_pages.iter().all(|p| body_pages.contains(p)),
                        "{id}: the key pages must be among the body pages"
                    );
                }
            }
        }
    }
    assert!(
        answerable >= 50,
        "{answerable} answerable questions; at least 50"
    );
    assert!(
        unanswerable >= 20,
        "{unanswerable} unanswerable questions; at least 20"
    );
    assert!(reading >= 5, "{reading} reading-help cases");
    assert!(matrix >= 10, "{matrix} matrix cells");
}

/// Every gold page really carries its evidence, and every "absent" word is really absent, in the
/// text the app itself extracts from the downloaded files. Needs `fetch-samples.mjs` first.
#[test]
#[ignore = "needs the sample papers: node tools/ai-eval/fetch-samples.mjs"]
fn the_labelled_set_matches_the_papers() {
    use notebarn_lib::reader::extractor::extract_text_from_bytes;

    let manifest = manifest();
    let mut text: std::collections::HashMap<String, Vec<String>> = Default::default();
    for paper in manifest.libraries.iter().flat_map(|l| &l.papers) {
        let bytes = std::fs::read(set::sample_path(&paper.id)).unwrap_or_else(|_| {
            panic!(
                "{} is missing: run tools/ai-eval/fetch-samples.mjs",
                paper.id
            )
        });
        let pages = extract_text_from_bytes(&bytes).expect("the app can read the paper");
        assert_eq!(
            pages.len(),
            paper.pages as usize,
            "{}: the app finds {} pages, the manifest says {}",
            paper.id,
            pages.len(),
            paper.pages
        );
        text.insert(
            paper.id.clone(),
            pages.iter().map(|(_, t)| normalise(t)).collect(),
        );
    }

    let mut problems = Vec::new();
    for file in question_files() {
        let papers: Vec<&String> = manifest
            .libraries
            .iter()
            .find(|l| l.id == file.library)
            .map(|l| l.papers.iter().map(|p| &p.id).collect())
            .unwrap_or_default();
        for question in &file.questions {
            match question {
                Question::Answerable { id, gold, .. } => {
                    for g in gold {
                        let phrase = normalise(&g.evidence);
                        let found = g
                            .pages
                            .iter()
                            .any(|p| has_phrase(&text[&g.paper][*p as usize - 1], &phrase));
                        if !found {
                            problems.push(format!(
                                "{id}: {:?} is not on {} pages {:?}",
                                g.evidence, g.paper, g.pages
                            ));
                        }
                    }
                }
                Question::Unanswerable {
                    id,
                    scope,
                    absent_terms,
                    ..
                } => {
                    let scoped: Vec<&String> = match scope.strip_prefix("paper:") {
                        Some(p) => papers.iter().copied().filter(|x| x.as_str() == p).collect(),
                        None => papers.clone(),
                    };
                    for term in absent_terms {
                        let phrase = normalise(term);
                        for paper in &scoped {
                            if let Some(page) =
                                text[*paper].iter().position(|t| has_phrase(t, &phrase))
                            {
                                problems.push(format!(
                                    "{id}: {term:?} is on {paper} page {}",
                                    page + 1
                                ));
                            }
                        }
                    }
                }
                Question::Matrix {
                    id,
                    paper,
                    reported,
                    gold_pages,
                    evidence,
                    absent_terms,
                    ..
                } => {
                    if *reported {
                        let phrase = normalise(evidence);
                        if !gold_pages
                            .iter()
                            .any(|p| has_phrase(&text[paper][*p as usize - 1], &phrase))
                        {
                            problems.push(format!(
                                "{id}: {evidence:?} is not on {paper} pages {gold_pages:?}"
                            ));
                        }
                    } else {
                        for term in absent_terms {
                            let phrase = normalise(term);
                            if let Some(page) =
                                text[paper].iter().position(|t| has_phrase(t, &phrase))
                            {
                                problems.push(format!(
                                    "{id}: {term:?} is on {paper} page {}",
                                    page + 1
                                ));
                            }
                        }
                    }
                }
                Question::Reading { .. } => {}
            }
        }
    }
    assert!(problems.is_empty(), "{}", problems.join("\n"));
}

/// A stand-in for OpenAI that answers every request the same way and counts them.
struct FakeOpenAi {
    requests: std::sync::atomic::AtomicUsize,
}

#[async_trait::async_trait]
impl notebarn_lib::ai::transport::Transport for FakeOpenAi {
    async fn send(
        &self,
        _: notebarn_lib::ai::transport::TransportRequest,
    ) -> Result<
        notebarn_lib::ai::transport::TransportResponse,
        notebarn_lib::ai::transport::TransportError,
    > {
        self.requests
            .fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        let answer = serde_json::json!({ "unsupported": true, "claims": [] });
        let body = serde_json::json!({
            "model": "gpt-5-mini-2025-08-07",
            "output": [{ "type": "message", "content": [{ "type": "output_text", "text": answer.to_string() }] }],
            "usage": { "input_tokens": 1_000, "output_tokens": 600 }
        });
        Ok(notebarn_lib::ai::transport::TransportResponse {
            status: 200,
            body: body.to_string().into_bytes(),
        })
    }
}

/// R3: a real run has a dollar budget that stops it. Each request here is reported as 1,000 tokens
/// in and 600 out, which is $0.00145 at the small model's prices; the budget holds two of them
/// and the worst case of a third.
#[test]
fn the_budget_stops_a_real_run_before_the_next_request() {
    use notebarn_lib::ai::chat::{ChatScope, ScopeType};
    use notebarn_lib::ai::keys::OPENAI_KEY_ENTRY;
    use notebarn_lib::secrets::{MemoryStore, SecretStore};
    use std::sync::atomic::Ordering;
    use std::sync::Arc;

    let mut library = library::Library::empty("budget");
    let text = "Participants who slept eight hours after learning recalled more words than                 participants who stayed awake. Sleep strengthens memory consolidation, and the                 effect was largest for words learned just before sleep.";
    library.add_paper(
        "sleep",
        "Sleep and memory",
        vec![(1, text.to_string())],
        text.len(),
    );
    library.index_all();

    let keys = Arc::new(MemoryStore::default());
    keys.set(OPENAI_KEY_ENTRY, "sk-test-0123456789abcdefghij")
        .expect("a key");
    let ledger = Arc::new(rig::Ledger::default());
    let fake = Arc::new(FakeOpenAi {
        requests: std::sync::atomic::AtomicUsize::new(0),
    });
    let budget_micro = 4_000;
    let rig = rig::Rig::real(
        &library,
        fake.clone(),
        keys,
        "gpt-5-mini",
        budget_micro,
        ledger.clone(),
    );

    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .expect("a runtime");
    let mut stopped_at = None;
    for n in 0..6 {
        let result = runtime.block_on(rig.ask(
            &library,
            ChatScope {
                scope_type: ScopeType::Library,
                scope_id: None,
            },
            "How many hours did the participants who recalled more words sleep?",
        ));
        if rig.out_of_budget() {
            assert!(result.is_err(), "a stopped request is not answered");
            stopped_at = Some(n);
            break;
        }
        assert!(result.is_ok(), "{result:?}");
        assert!(ledger.spent_micro() <= budget_micro);
    }
    assert!(stopped_at.is_some(), "the budget never stopped the run");
    let recorded = ledger.calls().len();
    assert!(
        (1..=3).contains(&recorded),
        "a budget of $0.004 holds two or three requests, not {recorded}"
    );
    assert_eq!(
        fake.requests.load(Ordering::SeqCst),
        recorded,
        "nothing was sent after the stop"
    );
    assert_eq!(
        ledger.spent_micro(),
        recorded as u64 * rig::cost_micro("gpt-5-mini", 1_000, 600)
    );
    assert!(ledger.spent_micro() <= budget_micro);
}

/// The whole evaluation. With no settings it uses the mock model, which proves the pipeline and
/// says nothing about a real model. For a real run, in your own terminal (never in a chat), set
/// `NOTEBARN_EVAL_MODE=real`, `NOTEBARN_EVAL_OPENAI_KEY` (your key) and
/// `NOTEBARN_EVAL_BUDGET_USD` (default 1, at most 5), then run:
///
/// ```text
/// cargo test --test ai_eval -- --ignored --nocapture --test-threads=1 the_evaluation
/// ```
///
/// The records are written to `target/ai-eval/` before the thresholds in `thresholds.json` are
/// checked, so a run that misses a target still leaves its numbers.
#[test]
#[ignore = "slow, and with a real model it costs money: see docs/ai-evals.md"]
fn the_evaluation() {
    let mode = rig::Mode::from_env();
    let report = run::evaluate(&mode);
    let folder = report.write();
    println!("{}", report.markdown());
    println!("Records written to {}", folder.display());
    let file = thresholds::load();
    let targets = if matches!(mode, rig::Mode::Mock) {
        assert_eq!(
            report.cost.calls, 0,
            "the mock evaluation made a real request"
        );
        file.mock
    } else {
        file.real
    };
    let misses = targets.misses(&report);
    assert!(
        misses.is_empty(),
        "the run is below its thresholds (thresholds.json):
{}",
        misses.join(
            "
"
        )
    );
}
