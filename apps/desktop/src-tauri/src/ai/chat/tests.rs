// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Chat end to end: a real local index and real retrieval, with either the plain mock model or a
//! scripted reply that lets the test see exactly what was sent.

use std::sync::Arc;

use serde_json::json;

use super::*;
use crate::ai::exclusion::EntityKind;
use crate::ai::keys::OpenAiKeyStore;
use crate::ai::settings::{self, WorkspaceAiPatch};
use crate::ai::testing::Fx;
use crate::ai::transport::testing::RecordingTransport;
use crate::search::embedding::indexer::{index_source, NoPace};
use crate::search::embedding::model::tests::shared;
use crate::search::embedding::sources;
use crate::secrets::{MemoryStore, SecretStore};

/// One paper: its title and what is on each page.
struct Paper {
    title: &'static str,
    pages: &'static [&'static str],
}

const PAPERS: &[Paper] = &[
    Paper {
        title: "Surface codes",
        pages: &[
            "The surface code detects errors in fragile qubits by measuring stabilizers repeatedly. Logical error rates fall as the code distance grows, provided the physical error rate is below the threshold of about one percent.",
            "We ran forty trials on a superconducting processor with seventeen qubits and recorded the logical error rate for distances three and five.",
        ],
    },
    Paper {
        title: "Sleep and memory",
        pages: &[
            "Participants who slept eight hours after learning recalled more words than participants who stayed awake. Slow wave sleep strengthens memory consolidation in the hippocampus.",
            "A questionnaire about reading habits was completed by participants, and two researchers coded the answers independently.",
        ],
    },
    Paper {
        title: "Warming oceans",
        pages: &[
            "Ocean temperatures rose by half a degree over thirty years, and coral reefs bleached more often as marine heatwaves became common.",
        ],
    },
    Paper {
        title: "Central banks",
        pages: &[
            "Central banks raise interest rates to slow rising consumer prices, but higher rates also reduce hiring and investment.",
        ],
    },
    Paper {
        title: "Protein structure",
        pages: &[
            "Deep learning models predict the three dimensional structure of proteins from amino acid sequences with accuracy close to laboratory experiments.",
        ],
    },
    Paper {
        title: "Cat behaviour",
        pages: &[
            "Cats purr when they feel content and relaxed, and kittens learn to purr in their first days of life.",
        ],
    },
];

struct Lib {
    fx: Fx,
    runtime: Arc<EmbeddingRuntime>,
    gateway: AiGateway,
    transport: Arc<RecordingTransport>,
    /// Each paper's reference id and its file's id, in `PAPERS` order.
    papers: Vec<(String, String)>,
}

const NO_ANSWER: &str = r#"{"claims":[],"unsupported":true}"#;

/// The reply an OpenAI call returns when the model's text is `answer`.
fn openai_reply(answer: &str) -> String {
    json!({
        "model": "gpt-5-mini",
        "output": [{"type": "message", "content": [{"type": "output_text", "text": answer}]}],
        "usage": {"input_tokens": 10, "output_tokens": 5}
    })
    .to_string()
}

impl Lib {
    /// A library with the papers above, indexed. `reply` is what the (scripted) model says;
    /// `mock` uses the plain mock model instead.
    fn new(reply: &str, mock: bool) -> Self {
        let fx = Fx::new();
        let runtime = EmbeddingRuntime::ready_with(fx.db.paths().library_dir.clone(), shared());
        let transport = Arc::new(RecordingTransport::new(200, &openai_reply(reply)));
        let secrets = Arc::new(MemoryStore::default());
        secrets
            .set(
                crate::ai::keys::OPENAI_KEY_ENTRY,
                "sk-test-SECRETKEY0123456789",
            )
            .unwrap();
        let mut gateway = AiGateway::new(
            fx.db.clone(),
            OpenAiKeyStore::new(secrets),
            transport.clone(),
        );
        if mock {
            gateway = gateway.use_mock_provider();
        }
        settings::update_workspace(
            &fx.db,
            &fx.ws,
            &WorkspaceAiPatch {
                ai_enabled: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        let mut papers = Vec::new();
        for paper in PAPERS {
            let reference = fx.reference(paper.title, "");
            let file = fx.attachment(Some(&reference), None, &format!("{}.pdf", paper.title));
            for (i, text) in paper.pages.iter().enumerate() {
                fx.page_text(&file, i as i64 + 1, text);
            }
            papers.push((reference, file));
        }
        let lib = Self {
            fx,
            runtime,
            gateway,
            transport,
            papers,
        };
        lib.index_all();
        lib
    }

    fn index_all(&self) {
        for source in self
            .fx
            .db
            .with_reader(|c| sources::live_sources(c, &self.fx.ws))
            .unwrap()
        {
            self.fx
                .db
                .with_reader(|c| {
                    index_source(&self.runtime, c, source.kind, &source.id, &NoPace).unwrap();
                    Ok(())
                })
                .unwrap();
        }
    }

    /// Sends without a preview, as a workspace that chose "Don't ask again" does.
    fn skip_preview(&self) {
        settings::set_skip_preview(&self.fx.db, &self.fx.ws).unwrap();
    }

    async fn ask_in(
        &self,
        scope: ChatScope,
        thread: Option<&str>,
        question: &str,
    ) -> Result<ChatOutcome, AiError> {
        ask(
            &self.gateway,
            &self.fx.db,
            &self.runtime,
            AskInput {
                workspace_id: self.fx.ws.clone(),
                thread_id: thread.map(str::to_string),
                scope,
                question: question.to_string(),
            },
        )
        .await
    }

    async fn ask_library(&self, question: &str) -> ChatMessage {
        answered(self.ask_in(library(), None, question).await.unwrap()).2
    }

    fn sent_text(&self) -> String {
        String::from_utf8(self.transport.last_body().unwrap_or_default()).unwrap()
    }
}

fn library() -> ChatScope {
    ChatScope {
        scope_type: ScopeType::Library,
        scope_id: None,
    }
}

fn paper(id: &str) -> ChatScope {
    ChatScope {
        scope_type: ScopeType::Paper,
        scope_id: Some(id.to_string()),
    }
}

fn answered(outcome: ChatOutcome) -> (ThreadSummary, ChatMessage, ChatMessage) {
    match outcome {
        ChatOutcome::Answered {
            thread,
            question,
            answer,
        } => (thread, question, answer),
        ChatOutcome::NeedsConsent { .. } => panic!("expected an answer, got a preview"),
    }
}

fn the_preview(outcome: ChatOutcome) -> crate::ai::Preview {
    match outcome {
        ChatOutcome::NeedsConsent { preview } => preview,
        ChatOutcome::Answered { .. } => panic!("expected a preview, got an answer"),
    }
}

// ---- grounding -------------------------------------------------------------------------------

#[tokio::test]
async fn an_answer_cites_passages_that_were_sent_and_each_claim_has_a_chip() {
    let lib = Lib::new("", true);
    lib.skip_preview();
    let answer = lib
        .ask_library("How does the surface code detect errors in qubits?")
        .await;
    assert_eq!(answer.declined, None, "{answer:?}");
    assert!(!answer.claims.is_empty());
    for claim in &answer.claims {
        assert!(!claim.passage_ids.is_empty(), "every claim has a chip");
        for id in &claim.passage_ids {
            let passage = answer
                .passages
                .iter()
                .find(|p| &p.id == id)
                .expect("a chip's passage exists");
            assert!(passage.sent, "a claim cites only passages that were sent");
            assert_eq!(
                passage.reference_id.as_deref(),
                Some(lib.papers[0].0.as_str())
            );
            assert!(passage.page_number.is_some(), "a chip opens a page");
            assert_eq!(passage.item, "Surface codes");
        }
    }
    assert!(
        answer
            .claims
            .iter()
            .flat_map(|c| &c.passage_ids)
            .filter_map(|id| answer.passages.iter().find(|p| &p.id == id))
            .any(|p| p.page_number == Some(1)),
        "the page that answers it is cited"
    );
    assert!(answer.model.is_some());
}

#[tokio::test]
async fn a_claim_citing_an_id_that_was_not_sent_is_dropped_and_the_answer_is_declined() {
    let invented = r#"{"claims":[{"text":"The sky is green.","passageIds":["p-not-sent"]}],"unsupported":false}"#;
    let lib = Lib::new(invented, false);
    lib.skip_preview();
    let answer = lib
        .ask_library("How does the surface code detect errors in qubits?")
        .await;
    assert_eq!(answer.declined, Some(Declined::NoValidClaims));
    assert_eq!(answer.dropped, 1);
    assert!(answer.claims.is_empty());
    assert_eq!(lib.transport.count(), 1, "the model was asked once");
}

#[tokio::test]
async fn a_model_that_says_unsupported_is_shown_as_not_supported() {
    let lib = Lib::new(NO_ANSWER, false);
    lib.skip_preview();
    let answer = lib
        .ask_library("How does the surface code detect errors in qubits?")
        .await;
    assert_eq!(answer.declined, Some(Declined::Unsupported));
    assert!(answer.claims.is_empty());
    assert!(
        answer.passages.iter().any(|p| p.sent),
        "the passages behind the decline are still shown"
    );
}

#[tokio::test]
async fn weak_retrieval_makes_no_provider_call_and_shows_what_was_found() {
    let lib = Lib::new(NO_ANSWER, false);
    lib.skip_preview();
    let answer = lib.ask_library("who won the world cup in 2018?").await;
    assert_eq!(answer.declined, Some(Declined::WeakRetrieval));
    assert_eq!(lib.transport.count(), 0, "nothing was sent");
    assert!(answer.model.is_none());
    assert!(!answer.passages.is_empty(), "what was found is shown");
    assert!(answer.passages.iter().all(|p| !p.sent));
}

#[tokio::test]
async fn at_most_the_limit_of_passages_are_sent_and_the_rest_are_shown_as_not_sent() {
    let lib = Lib::new(NO_ANSWER, false);
    lib.skip_preview();
    let reference = lib.fx.reference("Many cats", "");
    let file = lib.fx.attachment(Some(&reference), None, "many.pdf");
    for page in 1..=14 {
        lib.fx.page_text(
            &file,
            page,
            &format!("Page {page}: cats purr when they feel content and relaxed, and kittens learn to purr early."),
        );
    }
    lib.index_all();
    let answer = lib
        .ask_in(paper(&reference), None, "Why do cats purr?")
        .await
        .map(|o| answered(o).2)
        .unwrap();
    let sent = answer.passages.iter().filter(|p| p.sent).count();
    assert!(sent > 0 && sent <= CHAT_PASSAGES_SENT, "sent {sent}");
    assert!(
        answer.passages.len() > sent,
        "passages found but not sent are shown"
    );
}

// ---- the preview and consent -----------------------------------------------------------------

#[tokio::test]
async fn the_preview_lists_the_passages_and_nothing_is_sent_until_it_is_approved() {
    let lib = Lib::new(NO_ANSWER, false);
    let outcome = lib
        .ask_in(
            library(),
            None,
            "How does the surface code detect errors in qubits?",
        )
        .await
        .unwrap();
    let preview = the_preview(outcome);
    assert_eq!(lib.transport.count(), 0);
    assert!(preview
        .sources
        .iter()
        .any(|s| s.title == "Surface codes" && s.kind == "File"));
    assert!(preview.exact_text.contains("SOURCE-PASSAGES-START-"));
    assert!(preview.exact_text.contains("stabilizers"));
    assert_eq!(
        history::list_threads(&lib.fx.db, &lib.fx.ws).unwrap().len(),
        0,
        "an unapproved question is not saved"
    );

    let (thread, question, answer) = answered(
        confirm(&lib.gateway, &lib.fx.db, &preview.id, false)
            .await
            .unwrap(),
    );
    assert_eq!(lib.transport.count(), 1);
    assert_eq!(
        question.text.as_deref(),
        Some("How does the surface code detect errors in qubits?")
    );
    assert_eq!(answer.declined, Some(Declined::Unsupported));
    assert_eq!(
        history::list_threads(&lib.fx.db, &lib.fx.ws).unwrap(),
        vec![thread]
    );
}

#[tokio::test]
async fn a_follow_up_resends_the_earlier_turns_and_the_preview_lists_them() {
    let lib = Lib::new("", true);
    lib.skip_preview();
    let (thread, _, first) = answered(
        lib.ask_in(
            library(),
            None,
            "How does the surface code detect errors in qubits?",
        )
        .await
        .unwrap(),
    );
    assert_eq!(first.declined, None);
    let earlier = first.claims[0].text.clone();

    // Ask again, this time with a preview to read.
    settings::update_workspace(
        &lib.fx.db,
        &lib.fx.ws,
        &WorkspaceAiPatch {
            ask_before_sending: Some(true),
            ..Default::default()
        },
    )
    .unwrap();
    let preview = the_preview(
        lib.ask_in(
            library(),
            Some(&thread.id),
            "What is the threshold of the surface code?",
        )
        .await
        .unwrap(),
    );
    assert!(preview.sources.iter().any(|s| s.kind == "Earlier turn"));
    assert!(preview.exact_text.contains("EARLIER-TURNS-START-"));
    assert!(preview.exact_text.contains(&earlier));
}

#[tokio::test]
async fn follow_up_questions_stay_in_the_conversation() {
    let lib = Lib::new("", true);
    lib.skip_preview();
    let (thread, _, _) = answered(
        lib.ask_in(
            library(),
            None,
            "How does the surface code detect errors in qubits?",
        )
        .await
        .unwrap(),
    );
    let (same, _, _) = answered(
        lib.ask_in(
            ChatScope {
                scope_type: ScopeType::Page,
                scope_id: Some("ignored: the conversation's own scope wins".to_string()),
            },
            Some(&thread.id),
            "What is the threshold of the surface code?",
        )
        .await
        .unwrap(),
    );
    assert_eq!(same.id, thread.id);
    assert_eq!(same.scope, library());
    let all = history::get_thread(&lib.fx.db, &thread.id).unwrap();
    assert_eq!(all.messages.len(), 4);
    assert_eq!(all.messages[0].role, MessageRole::User);
    assert_eq!(all.messages[1].role, MessageRole::Assistant);
}

// ---- No AI -----------------------------------------------------------------------------------

#[tokio::test]
async fn content_marked_no_ai_never_appears_in_a_payload_however_near_it_is() {
    let lib = Lib::new(NO_ANSWER, false);
    lib.skip_preview();
    lib.fx.flag(EntityKind::Reference, &lib.papers[0].0);
    let answer = lib
        .ask_library("How does the surface code detect errors in qubits?")
        .await;
    if lib.transport.count() > 0 {
        let sent = lib.sent_text();
        assert!(
            !sent.contains("stabilizers") && !sent.contains("superconducting"),
            "{sent}"
        );
    }
    assert!(answer
        .passages
        .iter()
        .all(|p| p.reference_id.as_deref() != Some(lib.papers[0].0.as_str())));
}

#[tokio::test]
async fn a_scope_that_is_marked_no_ai_stops_before_anything_is_searched_or_sent() {
    let lib = Lib::new(NO_ANSWER, false);
    lib.skip_preview();
    lib.fx.flag(EntityKind::Reference, &lib.papers[0].0);
    let error = lib
        .ask_in(
            paper(&lib.papers[0].0),
            None,
            "How does the surface code detect errors?",
        )
        .await
        .unwrap_err();
    assert!(matches!(error, AiError::TargetFlagged(_)), "{error:?}");
    assert_eq!(lib.transport.count(), 0);
    assert!(history::list_threads(&lib.fx.db, &lib.fx.ws)
        .unwrap()
        .is_empty());
}

#[tokio::test]
async fn a_flag_set_after_the_preview_takes_effect_before_anything_is_sent() {
    // The scope itself gets flagged: the action stops.
    let lib = Lib::new(NO_ANSWER, false);
    let preview = the_preview(
        lib.ask_in(
            paper(&lib.papers[0].0),
            None,
            "How does the surface code detect errors in qubits?",
        )
        .await
        .unwrap(),
    );
    lib.fx.flag(EntityKind::Reference, &lib.papers[0].0);
    let error = confirm(&lib.gateway, &lib.fx.db, &preview.id, false)
        .await
        .unwrap_err();
    assert!(matches!(error, AiError::TargetFlagged(_)), "{error:?}");
    assert_eq!(lib.transport.count(), 0);

    // Only a file in a wider scope gets flagged: its passages are dropped, so what would be sent
    // is no longer what the preview showed, and nothing is sent.
    let lib = Lib::new(NO_ANSWER, false);
    let preview = the_preview(
        lib.ask_in(
            library(),
            None,
            "How does the surface code detect errors in qubits?",
        )
        .await
        .unwrap(),
    );
    assert!(preview.exact_text.contains("stabilizers"));
    lib.fx.flag(EntityKind::Attachment, &lib.papers[0].1);
    let error = confirm(&lib.gateway, &lib.fx.db, &preview.id, false)
        .await
        .unwrap_err();
    assert!(
        matches!(error, AiError::PreviewChanged | AiError::Invalid(_)),
        "{error:?}"
    );
    assert_eq!(lib.transport.count(), 0, "flagged passages were not sent");
}

#[tokio::test]
async fn an_earlier_turn_built_from_something_flagged_later_stays_but_is_never_sent_again() {
    let lib = Lib::new("", true);
    lib.skip_preview();
    let (thread, _, first) = answered(
        lib.ask_in(
            library(),
            None,
            "How does the surface code detect errors in qubits?",
        )
        .await
        .unwrap(),
    );
    let earlier = first.claims[0].text.clone();
    lib.fx.flag(EntityKind::Reference, &lib.papers[0].0);

    // The conversation, with its answer, is still there.
    let kept = history::get_thread(&lib.fx.db, &thread.id).unwrap();
    assert_eq!(kept.messages.len(), 2);
    assert_eq!(kept.messages[1].claims[0].text, earlier);

    // A follow-up (with a preview, to read exactly what would go) does not carry it.
    settings::update_workspace(
        &lib.fx.db,
        &lib.fx.ws,
        &WorkspaceAiPatch {
            ask_before_sending: Some(true),
            ..Default::default()
        },
    )
    .unwrap();
    let preview = the_preview(
        lib.ask_in(
            library(),
            Some(&thread.id),
            "Why do cats purr when relaxed?",
        )
        .await
        .unwrap(),
    );
    assert!(!preview.exact_text.contains(&earlier));
    assert!(preview.sources.iter().all(|s| s.kind != "Earlier turn"));
}

#[tokio::test]
async fn conversations_that_used_something_now_flagged_can_be_listed_and_deleted() {
    let lib = Lib::new("", true);
    lib.skip_preview();
    let (about_codes, _, _) = answered(
        lib.ask_in(
            library(),
            None,
            "How does the surface code detect errors in qubits?",
        )
        .await
        .unwrap(),
    );
    let (about_cats, _, _) = answered(
        lib.ask_in(
            paper(&lib.papers[5].0),
            None,
            "Why do kittens purr when they feel content?",
        )
        .await
        .unwrap(),
    );
    assert!(history::flagged_threads(&lib.fx.db, &lib.fx.ws)
        .unwrap()
        .is_empty());

    lib.fx.flag(EntityKind::Reference, &lib.papers[0].0);
    let flagged = history::flagged_threads(&lib.fx.db, &lib.fx.ws).unwrap();
    assert_eq!(flagged.len(), 1);
    assert_eq!(flagged[0].id, about_codes.id);

    assert_eq!(
        history::delete_flagged_threads(&lib.fx.db, &lib.fx.ws).unwrap(),
        1
    );
    let left = history::list_threads(&lib.fx.db, &lib.fx.ws).unwrap();
    assert_eq!(left.len(), 1);
    assert_eq!(left[0].id, about_cats.id);
}

// ---- AI off ----------------------------------------------------------------------------------

#[tokio::test]
async fn with_ai_off_nothing_is_searched_saved_or_sent() {
    let lib = Lib::new(NO_ANSWER, false);
    settings::update_workspace(
        &lib.fx.db,
        &lib.fx.ws,
        &WorkspaceAiPatch {
            ai_enabled: Some(false),
            ..Default::default()
        },
    )
    .unwrap();
    let error = lib
        .ask_in(library(), None, "How does the surface code detect errors?")
        .await
        .unwrap_err();
    assert_eq!(error, AiError::WorkspaceOff);
    assert_eq!(lib.transport.count(), 0);
    assert!(history::list_threads(&lib.fx.db, &lib.fx.ws)
        .unwrap()
        .is_empty());
}

#[tokio::test]
async fn an_empty_or_enormous_question_is_refused_before_anything_happens() {
    let lib = Lib::new(NO_ANSWER, false);
    assert!(matches!(
        lib.ask_in(library(), None, "   ").await.unwrap_err(),
        AiError::Invalid(_)
    ));
    let long = "why ".repeat(CHAT_QUESTION_CHARS);
    assert!(matches!(
        lib.ask_in(library(), None, &long).await.unwrap_err(),
        AiError::Invalid(_)
    ));
    assert_eq!(lib.transport.count(), 0);
}

// ---- history ---------------------------------------------------------------------------------

#[tokio::test]
async fn history_can_be_created_listed_renamed_and_deleted_without_any_network_request() {
    let lib = Lib::new("", true);
    lib.skip_preview();
    let (first, _, _) = answered(
        lib.ask_in(
            library(),
            None,
            "How does the surface code detect errors in qubits?",
        )
        .await
        .unwrap(),
    );
    let (second, _, _) = answered(
        lib.ask_in(
            library(),
            None,
            "Why do kittens purr when they feel content?",
        )
        .await
        .unwrap(),
    );
    assert_eq!(
        lib.transport.count(),
        0,
        "the mock model made no network request either"
    );

    let listed = history::list_threads(&lib.fx.db, &lib.fx.ws).unwrap();
    assert_eq!(
        listed.iter().map(|t| t.id.as_str()).collect::<Vec<_>>(),
        vec![second.id.as_str(), first.id.as_str()]
    );
    assert_eq!(
        first.title,
        "How does the surface code detect errors in qubits?"
    );

    let renamed = history::rename_thread(&lib.fx.db, &first.id, "  Surface code notes ").unwrap();
    assert_eq!(renamed.title, "Surface code notes");
    assert!(history::rename_thread(&lib.fx.db, &first.id, "   ").is_err());

    history::delete_thread(&lib.fx.db, &first.id).unwrap();
    assert_eq!(
        history::list_threads(&lib.fx.db, &lib.fx.ws).unwrap().len(),
        1
    );
    assert!(history::get_thread(&lib.fx.db, &first.id).is_err());
    let rows: i64 = lib
        .fx
        .db
        .with_reader(|c| {
            Ok(c.query_row(
                "SELECT (SELECT count(*) FROM ai_message WHERE thread_id = ?1) \
                 + (SELECT count(*) FROM ai_message_source WHERE message_id IN \
                    (SELECT id FROM ai_message WHERE thread_id = ?1))",
                [&first.id],
                |r| r.get(0),
            )?)
        })
        .unwrap();
    assert_eq!(rows, 0, "a deleted conversation leaves nothing behind");

    assert_eq!(
        history::delete_all_threads(&lib.fx.db, &lib.fx.ws).unwrap(),
        1
    );
    assert!(history::list_threads(&lib.fx.db, &lib.fx.ws)
        .unwrap()
        .is_empty());
    assert_eq!(lib.transport.count(), 0);
}

#[tokio::test]
async fn an_answer_keeps_its_passages_so_show_passages_works_later() {
    let lib = Lib::new("", true);
    lib.skip_preview();
    let (thread, _, answer) = answered(
        lib.ask_in(
            library(),
            None,
            "How does the surface code detect errors in qubits?",
        )
        .await
        .unwrap(),
    );
    let reread = history::get_thread(&lib.fx.db, &thread.id).unwrap();
    assert_eq!(reread.messages[1], answer);
    let top = &answer.passages[0];
    assert!(top.quote.contains("stabilizers"));
    assert!(top.score > 0.5 && top.score <= 1.0);
    assert!(top.sent);
}

// ---- the fixture set -------------------------------------------------------------------------

/// Questions the library answers: the question, the paper (by position) and the page the answer is
/// on.
const ANSWERABLE: &[(&str, usize, i64)] = &[
    ("How does the surface code detect errors in qubits?", 0, 1),
    (
        "What happens to the logical error rate as the code distance grows?",
        0,
        1,
    ),
    (
        "How many qubits did the superconducting processor have?",
        0,
        2,
    ),
    (
        "Did participants who slept recall more words than participants who stayed awake?",
        1,
        1,
    ),
    (
        "What does slow wave sleep strengthen in the hippocampus?",
        1,
        1,
    ),
    (
        "How did researchers code the questionnaire answers about reading habits?",
        1,
        2,
    ),
    (
        "What happened to coral reefs as marine heatwaves became common?",
        2,
        1,
    ),
    ("Why do central banks raise interest rates?", 3, 1),
    (
        "How do deep learning models predict the structure of proteins?",
        4,
        1,
    ),
    ("When do kittens learn to purr?", 5, 1),
];

/// Questions it does not: nothing in it is about these.
const UNANSWERABLE: &[&str] = &[
    "who won the world cup in 2018?",
    "what is the capital of france",
    "how do I bake sourdough bread",
    "how tall is mount everest",
    "who painted the mona lisa",
    "how many moons does jupiter have",
    "what is the best programming language to learn first",
    "when did the roman empire fall",
    "what is the airspeed velocity of an unladen swallow",
    "hello",
];

#[tokio::test]
async fn the_twenty_question_fixture_set_answers_what_the_sources_support_and_declines_the_rest() {
    let lib = Lib::new("", true);
    lib.skip_preview();

    for (question, paper_index, page) in ANSWERABLE {
        let answer = lib.ask_library(question).await;
        assert_eq!(answer.declined, None, "should be answered: {question}");
        assert!(!answer.claims.is_empty(), "{question}");
        for claim in &answer.claims {
            assert!(
                !claim.passage_ids.is_empty(),
                "a claim without a chip: {question}"
            );
            for id in &claim.passage_ids {
                let passage = answer.passages.iter().find(|p| &p.id == id).unwrap();
                assert!(passage.sent);
                assert!(
                    passage.page_number.is_some(),
                    "a chip has a page: {question}"
                );
            }
        }
        let cited: Vec<&ChatPassage> = answer
            .claims
            .iter()
            .flat_map(|c| &c.passage_ids)
            .filter_map(|id| answer.passages.iter().find(|p| &p.id == id))
            .collect();
        assert!(
            cited.iter().any(|p| p.reference_id.as_deref()
                == Some(lib.papers[*paper_index].0.as_str())
                && p.page_number == Some(*page)),
            "{question}: the chips should open paper {paper_index} at page {page}, got {:?}",
            cited
                .iter()
                .map(|p| (&p.item, p.page_number))
                .collect::<Vec<_>>()
        );
    }

    for question in UNANSWERABLE {
        let answer = lib.ask_library(question).await;
        assert!(answer.declined.is_some(), "should be declined: {question}");
        assert!(answer.claims.is_empty(), "{question}");
    }
    assert_eq!(
        lib.transport.count(),
        0,
        "the mock model never touches the network"
    );
}
