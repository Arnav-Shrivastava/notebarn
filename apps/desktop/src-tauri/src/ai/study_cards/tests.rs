// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Study cards written by AI: the answer checks, the consent order, the "No AI" flag, and what is
//! saved.

use std::sync::Arc;

use chrono::{Duration as Days, Utc};
use serde_json::{json, Value};

use super::answer::{check, Format};
use super::*;
use crate::ai::exclusion::EntityKind;
use crate::ai::keys::OpenAiKeyStore;
use crate::ai::settings::{self, WorkspaceAiPatch};
use crate::ai::testing::Fx;
use crate::ai::transport::testing::RecordingTransport;
use crate::secrets::{MemoryStore, SecretStore};
use crate::study::store;
use crate::study::types::{CardKind, DeckSource};

fn openai_reply(answer: &str) -> String {
    json!({
        "model": "gpt-5-mini",
        "output": [{"type": "message", "content": [{"type": "output_text", "text": answer}]}],
        "usage": {"input_tokens": 10, "output_tokens": 5}
    })
    .to_string()
}

struct Lib {
    fx: Fx,
    gateway: AiGateway,
    transport: Arc<RecordingTransport>,
    deck: String,
    paper: String,
    file: String,
    highlight: String,
}

const PAGE_ONE: &str =
    "Sleep consolidates memory. During slow-wave sleep the brain replays the day.";
const PAGE_TWO: &str =
    "Caffeine blocks adenosine receptors, which delays the feeling of tiredness.";

impl Lib {
    /// `mock` uses the plain mock model, which writes cards that cite what it was sent.
    fn new(reply: &str, mock: bool) -> Self {
        let fx = Fx::new();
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
        let paper = fx.reference("Sleep and memory", "");
        let file = fx.attachment(Some(&paper), None, "sleep.pdf");
        fx.page_text(&file, 1, PAGE_ONE);
        fx.page_text(&file, 2, PAGE_TWO);
        let highlight = fx.annotation(
            &file,
            1,
            "Sleep consolidates memory. Slow-wave sleep replays the day.",
        );
        let deck = store::create_deck(
            &fx.db,
            &fx.ws,
            "Sleep",
            DeckSource::Manual,
            None,
            Utc::now(),
        )
        .unwrap()
        .id;
        Self {
            fx,
            gateway,
            transport,
            deck,
            paper,
            file,
            highlight,
        }
    }

    fn input(&self, source: StudySource, format: StudyFormat) -> GenerateInput {
        GenerateInput {
            workspace_id: self.fx.ws.clone(),
            deck_id: self.deck.clone(),
            source,
            format,
            count: 4,
        }
    }

    fn highlights(&self, format: StudyFormat) -> GenerateInput {
        self.input(
            StudySource::Highlights {
                annotation_ids: vec![self.highlight.clone()],
            },
            format,
        )
    }

    fn whole_paper(&self, format: StudyFormat) -> GenerateInput {
        self.input(
            StudySource::Paper {
                reference_id: self.paper.clone(),
                first_page: None,
                last_page: None,
            },
            format,
        )
    }

    fn skip_preview(&self) {
        settings::set_skip_preview(&self.fx.db, &self.fx.ws).unwrap();
    }

    fn cards(&self) -> Vec<crate::study::types::StudyCard> {
        store::list_cards(&self.fx.db, &self.deck).unwrap()
    }

    fn due(&self) -> i64 {
        store::due_cards(
            &self.fx.db,
            &self.fx.ws,
            None,
            Utc::now() + Days::days(30),
            100,
        )
        .unwrap()
        .total
    }
}

fn ids(list: &[&str]) -> Vec<Option<String>> {
    list.iter().map(|s| Some((*s).to_string())).collect()
}

fn card(kind: &str, question: &str, answer: &str, choices: &[&str], cited: &[&str]) -> Value {
    json!({
        "kind": kind, "question": question, "answer": answer,
        "choices": choices, "passageIds": cited
    })
}

// ---- what is accepted of an answer --------------------------------------------------------------

#[test]
fn a_card_that_cites_a_passage_that_was_sent_is_kept() {
    let answer = json!({"cards": [card("flashcard", "What does sleep do?", "It consolidates memory.", &[], &["p-1"])]});
    let out = check(&answer, &ids(&["p-0", "p-1"]), Format::Flashcards, 5, 0);
    assert_eq!(out.dropped, 0);
    assert_eq!(out.accepted.len(), 1);
    assert_eq!(out.accepted[0].position, 1);
    assert_eq!(out.accepted[0].kind, CardKind::Flashcard);
}

#[test]
fn cards_with_no_source_or_a_source_that_was_not_sent_are_dropped() {
    let answer = json!({"cards": [
        card("flashcard", "Uncited?", "Yes.", &[], &[]),
        card("flashcard", "Invented source?", "Yes.", &[], &["p-9"]),
        card("flashcard", "Half real?", "Yes.", &[], &["p-0", "p-9"]),
        card("flashcard", "Fine?", "Yes.", &[], &["p-0"]),
    ]});
    let out = check(&answer, &ids(&["p-0"]), Format::Flashcards, 5, 0);
    assert_eq!(out.accepted.len(), 1);
    assert_eq!(out.accepted[0].front, "Fine?");
    assert_eq!(out.dropped, 3);
}

#[test]
fn a_passage_offered_but_not_sent_cannot_be_cited() {
    let answer = json!({"cards": [card("flashcard", "Q?", "A.", &[], &["p-1"])]});
    let known = vec![Some("p-0".to_string()), None];
    // Position 1 was offered and left out: its id is not known to the request.
    let out = check(&answer, &known, Format::Flashcards, 5, 0);
    assert!(out.accepted.is_empty());
}

#[test]
fn only_the_kinds_that_were_asked_for_are_kept() {
    let answer = json!({"cards": [
        card("flashcard", "Plain?", "Yes.", &[], &["p-0"]),
        card("short", "Short?", "Yes.", &[], &["p-0"]),
        card("choice", "Pick?", "A", &["A", "B", "C"], &["p-0"]),
    ]});
    let flash = check(&answer, &ids(&["p-0"]), Format::Flashcards, 5, 0);
    assert_eq!(flash.accepted.len(), 1);
    let quiz = check(&answer, &ids(&["p-0"]), Format::Quiz, 5, 0);
    assert_eq!(quiz.accepted.len(), 2);
    assert!(quiz.accepted.iter().all(|c| c.kind != CardKind::Flashcard));
}

#[test]
fn a_choice_card_needs_three_to_five_distinct_choices_with_the_right_one_among_them() {
    let cases = [
        card("choice", "Two?", "A", &["A", "B"], &["p-0"]),
        card(
            "choice",
            "Six?",
            "A",
            &["A", "B", "C", "D", "E", "F"],
            &["p-0"],
        ),
        card("choice", "Missing?", "Z", &["A", "B", "C"], &["p-0"]),
        card("choice", "Same?", "A", &["A", "a", "C"], &["p-0"]),
        card("choice", "Blank?", "A", &["A", " ", "C"], &["p-0"]),
    ];
    for case in cases {
        let out = check(
            &json!({ "cards": [case.clone()] }),
            &ids(&["p-0"]),
            Format::Quiz,
            5,
            0,
        );
        assert!(out.accepted.is_empty(), "{case}");
    }
    let good = card("choice", "Which?", "B", &["A", "B", "C", "D"], &["p-0"]);
    for seed in 0..8 {
        let out = check(
            &json!({"cards": [good.clone()]}),
            &ids(&["p-0"]),
            Format::Quiz,
            5,
            seed,
        );
        let kept = &out.accepted[0];
        assert!(kept.choices.contains(&kept.back), "seed {seed}");
        assert_eq!(kept.choices.len(), 4);
    }
    // The right answer does not always sit in the same place.
    let places: std::collections::HashSet<usize> = (0..4)
        .map(|seed| {
            let out = check(
                &json!({"cards": [good.clone()]}),
                &ids(&["p-0"]),
                Format::Quiz,
                5,
                seed,
            );
            out.accepted[0]
                .choices
                .iter()
                .position(|c| c == "B")
                .unwrap()
        })
        .collect();
    assert!(places.len() > 1);
}

#[test]
fn empty_oversized_repeated_and_surplus_cards_are_dropped() {
    let long = "x".repeat(1_001);
    let answer = json!({"cards": [
        card("flashcard", "  ", "A.", &[], &["p-0"]),
        card("flashcard", "Q?", "", &[], &["p-0"]),
        card("flashcard", &long, "A.", &[], &["p-0"]),
        card("flashcard", "One?", "A.", &[], &["p-0"]),
        card("flashcard", "one?", "B.", &[], &["p-0"]),
        card("flashcard", "Two?", "A.", &[], &["p-0"]),
        card("flashcard", "Three?", "A.", &[], &["p-0"]),
    ]});
    let out = check(&answer, &ids(&["p-0"]), Format::Flashcards, 2, 0);
    assert_eq!(
        out.accepted
            .iter()
            .map(|c| c.front.as_str())
            .collect::<Vec<_>>(),
        ["One?", "Two?"]
    );
    assert_eq!(out.dropped, 5);
}

#[test]
fn nothing_but_the_schema_is_read_from_the_answer() {
    for answer in [
        json!({}),
        json!({"cards": "many"}),
        json!({"cards": [1, null, "x"]}),
    ] {
        let out = check(&answer, &ids(&["p-0"]), Format::Flashcards, 5, 0);
        assert!(out.accepted.is_empty());
    }
}

// ---- the gateway: consent, the flag and what is saved -------------------------------------------

#[tokio::test]
async fn nothing_is_sent_until_the_preview_is_approved_and_it_names_the_highlights() {
    let lib = Lib::new("", true);
    let out = generate(
        &lib.gateway,
        &lib.fx.db,
        lib.highlights(StudyFormat::Flashcards),
    )
    .await
    .unwrap();
    let GenerateOutcome::NeedsConsent { preview } = out else {
        panic!("expected a preview")
    };
    assert_eq!(lib.transport.count(), 0);
    assert_eq!(preview.feature, "study");
    assert!(preview.exact_text.contains("Sleep consolidates memory"));
    assert!(preview.words.contains("1 highlight"));
    assert!(lib.cards().is_empty());

    let done = confirm(&lib.gateway, &lib.fx.db, &preview.id, false)
        .await
        .unwrap();
    let GenerateOutcome::Done { generated } = done else {
        panic!("expected cards")
    };
    assert_eq!(generated.added, 1);
    assert_eq!(
        confirm(&lib.gateway, &lib.fx.db, &preview.id, false)
            .await
            .err(),
        Some(AiError::PreviewExpired)
    );
}

#[tokio::test]
async fn generated_cards_are_drafts_that_cite_their_highlight_and_are_never_due() {
    let lib = Lib::new("", true);
    lib.skip_preview();
    let out = generate(
        &lib.gateway,
        &lib.fx.db,
        lib.highlights(StudyFormat::Flashcards),
    )
    .await
    .unwrap();
    assert!(matches!(out, GenerateOutcome::Done { .. }));
    let cards = lib.cards();
    assert_eq!(cards.len(), 1);
    let made = &cards[0];
    assert_eq!(made.state, crate::study::types::CardState::Draft);
    assert!(made.ai_generated);
    assert_eq!(made.annotation_id.as_deref(), Some(lib.highlight.as_str()));
    assert_eq!(made.reference_id.as_deref(), Some(lib.paper.as_str()));
    assert_eq!(made.page_number, Some(1));
    assert!(made.model.is_some());
    // A draft is not scheduled and cannot be reviewed until the person accepts it.
    assert_eq!(lib.due(), 0);
    assert!(store::review(&lib.fx.db, &made.id, 3, Utc::now(), None).is_err());
    store::set_state(&lib.fx.db, &made.id, crate::study::types::CardState::Active).unwrap();
    assert_eq!(lib.due(), 1);
}

#[tokio::test]
async fn a_quiz_from_a_paper_cites_the_page_each_question_came_from() {
    let lib = Lib::new("", true);
    lib.skip_preview();
    generate(&lib.gateway, &lib.fx.db, lib.whole_paper(StudyFormat::Quiz))
        .await
        .unwrap();
    let cards = lib.cards();
    assert_eq!(cards.len(), 2);
    let pages: Vec<_> = cards.iter().map(|c| c.page_number).collect();
    assert!(pages.contains(&Some(1)) && pages.contains(&Some(2)));
    assert!(cards
        .iter()
        .all(|c| c.reference_id.as_deref() == Some(lib.paper.as_str())));
    assert!(cards.iter().all(|c| c.annotation_id.is_none()));
    let choice = cards.iter().find(|c| c.kind == CardKind::Choice).unwrap();
    assert!(choice.choices.contains(&choice.back));
    assert!(cards.iter().any(|c| c.kind == CardKind::Short));
}

#[tokio::test]
async fn only_the_chosen_pages_are_sent() {
    let lib = Lib::new("", true);
    let mut input = lib.whole_paper(StudyFormat::Flashcards);
    input.source = StudySource::Paper {
        reference_id: lib.paper.clone(),
        first_page: Some(2),
        last_page: Some(2),
    };
    let GenerateOutcome::NeedsConsent { preview } =
        generate(&lib.gateway, &lib.fx.db, input).await.unwrap()
    else {
        panic!("expected a preview")
    };
    assert!(preview.exact_text.contains("Caffeine blocks adenosine"));
    assert!(!preview.exact_text.contains("slow-wave"));
    assert!(preview.words.contains("page 2"));
}

#[tokio::test]
async fn an_answer_whose_cards_cite_nothing_that_was_sent_adds_nothing() {
    let lib = Lib::new(
        r#"{"cards":[{"kind":"flashcard","question":"Q?","answer":"A.","choices":[],"passageIds":["p000000-0"]},
            {"kind":"flashcard","question":"R?","answer":"B.","choices":[],"passageIds":[]}]}"#,
        false,
    );
    lib.skip_preview();
    let error = generate(
        &lib.gateway,
        &lib.fx.db,
        lib.highlights(StudyFormat::Flashcards),
    )
    .await
    .err()
    .unwrap();
    assert!(error.to_string().contains("nothing was added"), "{error}");
    assert!(lib.cards().is_empty());
    assert_eq!(lib.transport.count(), 1);
}

#[tokio::test]
async fn a_highlight_marked_no_ai_sends_nothing() {
    let lib = Lib::new("", true);
    lib.fx.flag(EntityKind::Attachment, &lib.file);
    let error = generate(
        &lib.gateway,
        &lib.fx.db,
        lib.highlights(StudyFormat::Flashcards),
    )
    .await
    .err()
    .unwrap();
    assert!(error.to_string().contains("No AI"), "{error}");
    assert_eq!(lib.transport.count(), 0);
    assert!(lib.cards().is_empty());
}

#[tokio::test]
async fn a_paper_marked_no_ai_sends_nothing_and_so_does_its_file() {
    for kind in [EntityKind::Reference, EntityKind::Attachment] {
        let lib = Lib::new("", true);
        lib.skip_preview();
        let id = if kind == EntityKind::Reference {
            &lib.paper
        } else {
            &lib.file
        };
        lib.fx.flag(kind, id);
        let result = generate(&lib.gateway, &lib.fx.db, lib.whole_paper(StudyFormat::Quiz)).await;
        assert!(result.is_err(), "{kind:?}");
        assert_eq!(lib.transport.count(), 0, "{kind:?}");
        assert!(lib.cards().is_empty());
    }
}

#[tokio::test]
async fn a_flag_set_after_the_preview_still_stops_the_request() {
    let lib = Lib::new("", true);
    let GenerateOutcome::NeedsConsent { preview } = generate(
        &lib.gateway,
        &lib.fx.db,
        lib.highlights(StudyFormat::Flashcards),
    )
    .await
    .unwrap() else {
        panic!("expected a preview")
    };
    lib.fx.flag(EntityKind::Attachment, &lib.file);
    assert!(confirm(&lib.gateway, &lib.fx.db, &preview.id, false)
        .await
        .is_err());
    assert_eq!(lib.transport.count(), 0);
    assert!(lib.cards().is_empty());
}

#[tokio::test]
async fn with_ai_off_for_the_workspace_nothing_happens_at_all() {
    let lib = Lib::new("", true);
    settings::update_workspace(
        &lib.fx.db,
        &lib.fx.ws,
        &WorkspaceAiPatch {
            ai_enabled: Some(false),
            ..Default::default()
        },
    )
    .unwrap();
    let error = generate(
        &lib.gateway,
        &lib.fx.db,
        lib.highlights(StudyFormat::Flashcards),
    )
    .await
    .err()
    .unwrap();
    assert!(matches!(error, AiError::WorkspaceOff), "{error:?}");
    assert_eq!(lib.transport.count(), 0);
    assert!(lib.cards().is_empty());
}

#[tokio::test]
async fn a_deck_or_highlight_from_another_workspace_is_refused_before_anything_is_sent() {
    let lib = Lib::new("", true);
    let other = lib.fx.second_workspace();
    let mut input = lib.highlights(StudyFormat::Flashcards);
    input.workspace_id = other;
    assert!(generate(&lib.gateway, &lib.fx.db, input).await.is_err());

    let mut input = lib.highlights(StudyFormat::Flashcards);
    input.deck_id = "no-such-deck".to_string();
    assert_eq!(
        generate(&lib.gateway, &lib.fx.db, input).await.err(),
        Some(AiError::SourceMissing)
    );
    assert_eq!(lib.transport.count(), 0);
}

#[tokio::test]
async fn the_number_of_cards_and_highlights_is_limited() {
    let lib = Lib::new("", true);
    for count in [0, 16] {
        let mut input = lib.highlights(StudyFormat::Flashcards);
        input.count = count;
        assert!(matches!(
            generate(&lib.gateway, &lib.fx.db, input).await,
            Err(AiError::Invalid(_))
        ));
    }
    let input = lib.input(
        StudySource::Highlights {
            annotation_ids: Vec::new(),
        },
        StudyFormat::Flashcards,
    );
    assert!(generate(&lib.gateway, &lib.fx.db, input).await.is_err());
    let input = lib.input(
        StudySource::Highlights {
            annotation_ids: (0..41).map(|i| format!("a{i}")).collect(),
        },
        StudyFormat::Flashcards,
    );
    assert!(generate(&lib.gateway, &lib.fx.db, input).await.is_err());
    assert_eq!(lib.transport.count(), 0);
}

#[tokio::test]
async fn a_paper_with_no_readable_text_says_so_and_sends_nothing() {
    let lib = Lib::new("", true);
    let bare = lib.fx.reference("Scanned only", "");
    let input = lib.input(
        StudySource::Paper {
            reference_id: bare,
            first_page: None,
            last_page: None,
        },
        StudyFormat::Flashcards,
    );
    let error = generate(&lib.gateway, &lib.fx.db, input)
        .await
        .err()
        .unwrap();
    assert!(error.to_string().contains("no readable text"), "{error}");
    assert_eq!(lib.transport.count(), 0);
}

#[tokio::test]
async fn the_request_carries_the_task_and_the_passages_between_random_markers() {
    let lib = Lib::new("", true);
    let GenerateOutcome::NeedsConsent { preview } =
        generate(&lib.gateway, &lib.fx.db, lib.whole_paper(StudyFormat::Quiz))
            .await
            .unwrap()
    else {
        panic!("expected a preview")
    };
    let text = &preview.exact_text;
    assert!(text.contains("Task: Write up to 4 quiz questions"));
    let start = text.rfind("SOURCE-PASSAGES-START-").unwrap();
    let end = text.rfind("SOURCE-PASSAGES-END-").unwrap();
    assert!(start < text.find("Sleep consolidates").unwrap());
    assert!(text.find("Caffeine").unwrap() < end);
}
