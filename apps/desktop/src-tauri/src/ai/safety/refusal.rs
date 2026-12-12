// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! One row for every AI feature: a source marked "No AI", on the item itself or on something that
//! holds it, stops the action before anything is sent (prompt 6.9, R3); and every feature, run
//! with recognisable words in its documents, question and server reply, leaves none of them, and
//! no key, in a log line or an error message (R4).
//!
//! A feature added to `FEATURES` without a row here fails `every_feature_has_a_row`.

use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;

use crate::ai::chat::{ask, AskInput, ChatOutcome, ChatScope, ScopeType};
use crate::ai::collect::{self, CollectOutcome, StartInput};
use crate::ai::exclusion::EntityKind;
use crate::ai::features::{
    Feature, CHAT, COLLECT, EXPLAIN, FEATURES, MATRIX, READING, REFERENCES, SAMPLE, STUDY, WRITING,
};
use crate::ai::gateway::{AiGateway, AiRequest, StartOutcome};
use crate::ai::keys::OpenAiKeyStore;
use crate::ai::matrix::{self, CellPlanState, FillInput, FillOutcome, FillPlan};
use crate::ai::reading::{
    self, references, ExplainInput, ExplainSource, ReadingInput, ReadingOutcome, ReadingTask,
};
use crate::ai::settings::{self, WorkspaceAiPatch};
use crate::ai::sources::SourceRef;
use crate::ai::study_cards::{self, GenerateInput, GenerateOutcome, StudyFormat, StudySource};
use crate::ai::testing::{capture_logs, captured_logs, Fx};
use crate::ai::transport::testing::RecordingTransport;
use crate::ai::writing::{self, WritingAction, WritingInput, WritingOutcome, WritingScope};
use crate::ai::AiError;
use crate::db::{databases, literature_review};
use crate::search::embedding::indexer::{index_source, NoPace};
use crate::search::embedding::model::tests::shared;
use crate::search::embedding::sources;
use crate::search::embedding::EmbeddingRuntime;
use crate::secrets::{MemoryStore, SecretStore};
use crate::study::store;
use crate::study::types::DeckSource;

/// Text that is only ever in the item that is marked, so finding it in anything sent or shown is
/// a leak.
const SECRET: &str = "NOAI-SECRET-8812";
/// Text the person typed as the question, the prompt or the words to rewrite.
const QUESTION: &str = "LOGMARK-QUESTION-5521";
/// What the server answers with when it fails.
const SERVER: &str = "LOGMARK-SERVER-BODY-9034";
const KEY: &str = "sk-test-LOGMARK-KEY-0123456789";

/// A library with one of everything an AI action can start from. The paper, its file and its
/// highlight, and the page, carry `SECRET`; a second paper in the same collection does not.
struct World {
    fx: Fx,
    runtime: Arc<EmbeddingRuntime>,
    gateway: AiGateway,
    transport: Arc<RecordingTransport>,
    parent_page: String,
    page: String,
    outer_collection: String,
    inner_collection: String,
    paper: String,
    file: String,
    highlight: String,
    deck: String,
}

impl World {
    fn new(transport: Arc<RecordingTransport>, mock: bool, skip_preview: bool) -> Self {
        let fx = Fx::new();
        let runtime = EmbeddingRuntime::ready_with(fx.db.paths().library_dir.clone(), shared());
        let secrets = Arc::new(MemoryStore::default());
        secrets.set(crate::ai::keys::OPENAI_KEY_ENTRY, KEY).unwrap();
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
        if skip_preview {
            settings::set_skip_preview(&fx.db, &fx.ws).unwrap();
        }

        let outer_collection = fx.collection("Sleep papers", None);
        let inner = fx.collection("Sleep studies", Some(&outer_collection));
        let sleep = format!(
            "Participants who slept eight hours recalled more words than those who stayed awake. {SECRET}"
        );
        let paper = fx.reference("A study of sleep and memory", &sleep);
        fx.add_to_collection(&inner, &paper);
        let file = fx.attachment(Some(&paper), None, "sleep.pdf");
        fx.page_text(&file, 1, &sleep);
        fx.page_text(
            &file,
            2,
            "References\n[1] Smith, J. (2020). Sleep and recall. doi:10.1234/real.1",
        );
        let highlight = fx.annotation(&file, 1, &sleep);
        let neighbour = fx.reference("Another study of sleep", "Sleep helps memory.");
        fx.add_to_collection(&inner, &neighbour);
        let neighbour_file = fx.attachment(Some(&neighbour), None, "other.pdf");
        fx.page_text(
            &neighbour_file,
            1,
            "Napping helps memory in a second study.",
        );

        let parent_page = fx.page("Private notes", None, "Notes");
        let page = fx.page(
            "Sleep notes",
            Some(&parent_page),
            &format!("Sleep matters. {SECRET} Rest helps."),
        );
        let deck = store::create_deck(
            &fx.db,
            &fx.ws,
            "Sleep",
            DeckSource::Manual,
            None,
            chrono::Utc::now(),
        )
        .unwrap()
        .id;
        let world = Self {
            fx,
            runtime,
            gateway,
            transport,
            parent_page,
            page,
            outer_collection,
            inner_collection: inner,
            paper,
            file,
            highlight,
            deck,
        };
        world.index_all();
        world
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

    fn flag(&self, kind: EntityKind, id: &str) {
        self.fx.flag(kind, id);
    }
}

/// Where the flag is put.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Flag {
    /// Nowhere: the action must get as far as showing what it would send.
    Control,
    /// On the item the action starts from.
    Direct,
    /// On something that holds that item.
    Inherited,
}

/// What an action did.
struct Seen {
    /// The action stopped because of a "No AI" flag.
    refused: bool,
    /// The flagged item was left out of what would be sent, and the rest went on.
    left_out: bool,
    /// Every word of what would be sent (the preview's exact text), or the error shown.
    shown: String,
    /// The error, if there was one.
    error: Option<AiError>,
}

impl Seen {
    fn of_error(error: AiError) -> Self {
        Self {
            refused: matches!(error, AiError::TargetFlagged(_)),
            left_out: false,
            shown: error.to_string(),
            error: Some(error),
        }
    }

    fn previewing(text: String, omitted: u32) -> Self {
        Self {
            refused: false,
            left_out: omitted > 0,
            shown: text,
            error: None,
        }
    }

    fn sent() -> Self {
        Self {
            refused: false,
            left_out: false,
            shown: String::new(),
            error: None,
        }
    }
}

type Act = for<'a> fn(&'a World, Flag) -> Pin<Box<dyn Future<Output = Seen> + 'a>>;

/// One feature's row.
struct Row {
    feature: &'static Feature,
    /// Whether the action refuses a flagged item or sends the rest without it ("left out").
    leaves_out: bool,
    /// Text the unflagged action shows in its preview, so the flagged runs can be told apart.
    shows: &'static str,
    act: Act,
}

fn put_flag(world: &World, flag: Flag, direct: (EntityKind, &str), inherited: (EntityKind, &str)) {
    match flag {
        Flag::Control => {}
        Flag::Direct => world.flag(direct.0, direct.1),
        Flag::Inherited => world.flag(inherited.0, inherited.1),
    }
}

fn paper_flag(world: &World, flag: Flag) {
    put_flag(
        world,
        flag,
        (EntityKind::Reference, &world.paper),
        (EntityKind::Collection, &world.outer_collection),
    );
}

fn file_flag(world: &World, flag: Flag) {
    put_flag(
        world,
        flag,
        (EntityKind::Attachment, &world.file),
        (EntityKind::Collection, &world.outer_collection),
    );
}

fn page_flag(world: &World, flag: Flag) {
    put_flag(
        world,
        flag,
        (EntityKind::Page, &world.page),
        (EntityKind::Page, &world.parent_page),
    );
}

fn sample(world: &World, flag: Flag) -> Pin<Box<dyn Future<Output = Seen> + '_>> {
    Box::pin(async move {
        page_flag(world, flag);
        let request = AiRequest {
            workspace_id: world.fx.ws.clone(),
            feature: &SAMPLE,
            target: None,
            sources: vec![SourceRef::Page {
                id: world.page.clone(),
            }],
            words: QUESTION.to_string(),
            chat: None,
            collect: None,
        };
        match world.gateway.start(request).await {
            Ok(StartOutcome::NeedsConsent { preview }) => {
                Seen::previewing(preview.exact_text, preview.omitted_count)
            }
            Ok(StartOutcome::Done { .. }) => Seen::sent(),
            Err(error) => Seen::of_error(error),
        }
    })
}

fn chat(world: &World, flag: Flag) -> Pin<Box<dyn Future<Output = Seen> + '_>> {
    Box::pin(async move {
        paper_flag(world, flag);
        let outcome = ask(
            &world.gateway,
            &world.fx.db,
            &world.runtime,
            AskInput {
                workspace_id: world.fx.ws.clone(),
                thread_id: None,
                scope: ChatScope {
                    scope_type: ScopeType::Paper,
                    scope_id: Some(world.paper.clone()),
                },
                question: format!("Who recalled more words after sleep? {QUESTION}"),
            },
        )
        .await;
        match outcome {
            Ok(ChatOutcome::NeedsConsent { preview }) => {
                Seen::previewing(preview.exact_text, preview.omitted_count)
            }
            Ok(ChatOutcome::Answered { .. }) => Seen::sent(),
            Err(error) => Seen::of_error(error),
        }
    })
}

fn reading_outcome(outcome: Result<ReadingOutcome, AiError>) -> Seen {
    match outcome {
        Ok(ReadingOutcome::NeedsConsent { preview, .. }) => {
            Seen::previewing(preview.exact_text, preview.omitted_count)
        }
        Ok(_) => Seen::sent(),
        Err(error) => Seen::of_error(error),
    }
}

fn reading(world: &World, flag: Flag) -> Pin<Box<dyn Future<Output = Seen> + '_>> {
    Box::pin(async move {
        file_flag(world, flag);
        reading_outcome(
            reading::run(
                &world.gateway,
                &world.fx.db,
                ReadingInput {
                    workspace_id: world.fx.ws.clone(),
                    attachment_id: world.file.clone(),
                    task: ReadingTask::Summary,
                    part: 0,
                    first_page: None,
                    last_page: None,
                },
            )
            .await,
        )
    })
}

fn explain(world: &World, flag: Flag) -> Pin<Box<dyn Future<Output = Seen> + '_>> {
    Box::pin(async move {
        page_flag(world, flag);
        reading_outcome(
            reading::explain(
                &world.gateway,
                &world.fx.db,
                ExplainInput {
                    workspace_id: world.fx.ws.clone(),
                    source: ExplainSource::Editor {
                        page_id: world.page.clone(),
                    },
                    selection: "Sleep matters.".to_string(),
                },
            )
            .await,
        )
    })
}

fn reference_list(world: &World, flag: Flag) -> Pin<Box<dyn Future<Output = Seen> + '_>> {
    Box::pin(async move {
        file_flag(world, flag);
        reading_outcome(
            references::extract(&world.gateway, &world.fx.db, &world.fx.ws, &world.file).await,
        )
    })
}

fn matrix_fill(world: &World, flag: Flag) -> Pin<Box<dyn Future<Output = Seen> + '_>> {
    Box::pin(async move {
        paper_flag(world, flag);
        let review = literature_review::create_literature_review(
            &world.fx.db,
            &world.fx.ws,
            Some(&world.inner_collection),
        )
        .unwrap();
        let findings = databases::list_properties(&world.fx.db, &review.database.id)
            .unwrap()
            .into_iter()
            .find(|p| p.name == "Key findings")
            .unwrap()
            .id;
        let outcome = matrix::start(
            &world.gateway,
            &world.fx.db,
            FillInput {
                workspace_id: world.fx.ws.clone(),
                database_id: review.database.id,
                property_ids: vec![findings],
                row_ids: None,
                replace: Vec::new(),
            },
        )
        .await;
        let marked = |plan: &FillPlan| {
            plan.rows
                .iter()
                .filter(|r| r.title == "A study of sleep and memory")
                .any(|r| r.cells.iter().all(|c| c.state == CellPlanState::MarkedNoAi))
        };
        match outcome {
            Ok(FillOutcome::NeedsConsent { plan, preview }) => {
                let mut seen = Seen::previewing(preview.exact_text, preview.omitted_count);
                seen.left_out = marked(&plan);
                seen
            }
            Ok(FillOutcome::NothingToFill { plan }) => {
                let mut seen = Seen::sent();
                seen.left_out = marked(&plan);
                seen
            }
            Ok(FillOutcome::Started { plan, .. }) => {
                let mut seen = Seen::sent();
                seen.left_out = marked(&plan);
                seen
            }
            Err(error) => Seen::of_error(error),
        }
    })
}

fn writing_help(world: &World, flag: Flag) -> Pin<Box<dyn Future<Output = Seen> + '_>> {
    Box::pin(async move {
        page_flag(world, flag);
        let outcome = writing::run(
            &world.gateway,
            &world.fx.db,
            WritingInput {
                workspace_id: world.fx.ws.clone(),
                page_id: world.page.clone(),
                action: WritingAction::Rewrite,
                option: None,
                scope: WritingScope::Selection,
                text: format!("Sleep matters. {SECRET} {QUESTION}"),
                placeholders: Vec::new(),
            },
        )
        .await;
        match outcome {
            Ok(WritingOutcome::NeedsConsent { preview }) => {
                Seen::previewing(preview.exact_text, preview.omitted_count)
            }
            Ok(_) => Seen::sent(),
            Err(error) => Seen::of_error(error),
        }
    })
}

fn study(world: &World, flag: Flag) -> Pin<Box<dyn Future<Output = Seen> + '_>> {
    Box::pin(async move {
        paper_flag(world, flag);
        let outcome = study_cards::generate(
            &world.gateway,
            &world.fx.db,
            GenerateInput {
                workspace_id: world.fx.ws.clone(),
                deck_id: world.deck.clone(),
                source: StudySource::Paper {
                    reference_id: world.paper.clone(),
                    first_page: None,
                    last_page: None,
                },
                format: StudyFormat::Flashcards,
                count: 3,
            },
        )
        .await;
        match outcome {
            Ok(GenerateOutcome::NeedsConsent { preview }) => {
                Seen::previewing(preview.exact_text, preview.omitted_count)
            }
            Ok(GenerateOutcome::Done { .. }) => Seen::sent(),
            Err(error) => Seen::of_error(error),
        }
    })
}

fn study_highlights(world: &World, flag: Flag) -> Pin<Box<dyn Future<Output = Seen> + '_>> {
    Box::pin(async move {
        file_flag(world, flag);
        let outcome = study_cards::generate(
            &world.gateway,
            &world.fx.db,
            GenerateInput {
                workspace_id: world.fx.ws.clone(),
                deck_id: world.deck.clone(),
                source: StudySource::Highlights {
                    annotation_ids: vec![world.highlight.clone()],
                },
                format: StudyFormat::Flashcards,
                count: 3,
            },
        )
        .await;
        match outcome {
            Ok(GenerateOutcome::NeedsConsent { preview }) => {
                Seen::previewing(preview.exact_text, preview.omitted_count)
            }
            Ok(GenerateOutcome::Done { .. }) => Seen::sent(),
            Err(error) => Seen::of_error(error),
        }
    })
}

fn collect_papers(world: &World, flag: Flag) -> Pin<Box<dyn Future<Output = Seen> + '_>> {
    Box::pin(async move {
        paper_flag(world, flag);
        let outcome = collect::start(
            &world.gateway,
            &world.fx.db,
            StartInput {
                workspace_id: world.fx.ws.clone(),
                prompt: format!("Find papers about sleep and memory. {QUESTION}"),
                seed_reference_ids: vec![world.paper.clone()],
            },
        )
        .await;
        match outcome {
            Ok(CollectOutcome::NeedsConsent { preview, .. }) => {
                Seen::previewing(preview.exact_text, preview.omitted_count)
            }
            Ok(CollectOutcome::Started { .. }) => Seen::sent(),
            Err(error) => Seen::of_error(error),
        }
    })
}

/// Every feature has at least one row. A feature that can start from several kinds of item has one
/// row for each (a paper's highlights are not the paper).
fn rows() -> Vec<Row> {
    let row = |feature, leaves_out, shows, act| Row {
        feature,
        leaves_out,
        shows,
        act,
    };
    vec![
        row(&SAMPLE, true, SECRET, sample),
        row(&CHAT, false, SECRET, chat),
        row(&READING, false, SECRET, reading),
        row(&EXPLAIN, false, SECRET, explain),
        row(&REFERENCES, false, "Smith, J.", reference_list),
        row(&MATRIX, true, SECRET, matrix_fill),
        row(&WRITING, false, SECRET, writing_help),
        row(&STUDY, false, SECRET, study),
        row(&STUDY, false, SECRET, study_highlights),
        row(&COLLECT, true, SECRET, collect_papers),
    ]
}

fn fresh(mock: bool, skip_preview: bool, status: u16, body: &str) -> World {
    World::new(
        Arc::new(RecordingTransport::new(status, body)),
        mock,
        skip_preview,
    )
}

#[test]
fn every_feature_has_a_row() {
    let rows = rows();
    for feature in FEATURES {
        assert!(
            rows.iter().any(|r| r.feature.id == feature.id),
            "the AI feature \"{}\" has no row in the No AI test: add one in ai/safety/refusal.rs",
            feature.id
        );
    }
    for row in &rows {
        assert!(
            FEATURES.iter().any(|f| f.id == row.feature.id),
            "{} is not in FEATURES",
            row.feature.id
        );
    }
}

#[tokio::test]
async fn without_a_flag_every_row_gets_as_far_as_showing_what_it_would_send() {
    // This is what makes the refusals below mean something: the same setup, unflagged, shows the
    // text, so a refusal is the flag's doing and not a mistake in the setup.
    for row in rows() {
        let world = fresh(false, false, 200, "{}");
        let seen = (row.act)(&world, Flag::Control).await;
        assert!(
            seen.error.is_none() && !seen.refused,
            "{}: the unflagged action failed: {:?}",
            row.feature.id,
            seen.error
        );
        assert!(
            seen.shown.contains(row.shows),
            "{}: the preview does not show the text it would send",
            row.feature.id
        );
        assert_eq!(
            world.transport.count(),
            0,
            "{}: nothing is sent before approval",
            row.feature.id
        );
    }
}

#[tokio::test]
async fn a_source_marked_no_ai_stops_every_feature_before_anything_is_sent() {
    for row in rows() {
        for flag in [Flag::Direct, Flag::Inherited] {
            // The preview is skipped too, so nothing but the flag can be what stops the action.
            for skip_preview in [false, true] {
                let world = fresh(false, skip_preview, 200, "{}");
                let seen = (row.act)(&world, flag).await;
                let label = format!(
                    "{} / {flag:?} / preview skipped: {skip_preview}",
                    row.feature.id
                );
                if row.leaves_out {
                    // Either what would be sent is shown, and it leaves the item out, or it was
                    // sent without asking and what went does not hold the item's text.
                    match world.transport.last_body() {
                        Some(body) => assert!(
                            !String::from_utf8_lossy(&body).contains(SECRET),
                            "{label}: the flagged text was sent"
                        ),
                        None if !skip_preview => assert!(
                            seen.refused || seen.left_out,
                            "{label}: the flagged item was neither refused nor left out ({:?})",
                            seen.error
                        ),
                        None => {}
                    }
                } else {
                    assert!(
                        seen.refused,
                        "{label}: expected a No AI refusal, got {:?}",
                        seen.error
                    );
                    assert!(seen.shown.contains("No AI"), "{label}: {}", seen.shown);
                    assert_eq!(world.transport.count(), 0, "{label}: a request was made");
                }
                assert!(!seen.shown.contains(SECRET), "{label}: the text is shown");
            }
        }
    }
}

#[tokio::test]
async fn the_workspace_switch_and_the_app_switch_stop_every_feature_with_no_request() {
    for row in rows() {
        let world = fresh(false, true, 200, "{}");
        settings::update_workspace(
            &world.fx.db,
            &world.fx.ws,
            &WorkspaceAiPatch {
                ai_enabled: Some(false),
                ..Default::default()
            },
        )
        .unwrap();
        let seen = (row.act)(&world, Flag::Control).await;
        assert!(
            matches!(seen.error, Some(AiError::WorkspaceOff)),
            "{}: {:?}",
            row.feature.id,
            seen.error
        );
        assert_eq!(world.transport.count(), 0, "{}", row.feature.id);
    }
}

#[tokio::test]
async fn no_feature_leaves_text_a_key_or_a_server_reply_in_a_log_line_or_an_error() {
    capture_logs();
    let mut messages = String::new();
    for row in rows() {
        // A server that fails, with the preview skipped so the request really is made; and the
        // plain mock model, whose answers quote what it was sent.
        for (mock, status) in [(false, 500), (false, 429), (false, 401), (true, 200)] {
            let world = fresh(mock, true, status, SERVER);
            let seen = (row.act)(&world, Flag::Control).await;
            messages.push_str(&seen.shown);
            if let Some(error) = &seen.error {
                messages.push_str(&format!("{error} {error:?}"));
            }
        }
    }
    let logs = captured_logs();
    assert!(
        logs.contains("feature="),
        "the requests should have been logged at all"
    );
    for (what, found) in [
        ("the question", QUESTION),
        ("the document text", SECRET),
        ("the server's reply", SERVER),
        ("the key", "LOGMARK-KEY"),
        ("the key", "sk-test"),
    ] {
        assert!(!logs.contains(found), "{what} is in a log line");
        if what != "the document text" {
            assert!(!messages.contains(found), "{what} is in an error message");
        }
    }
}
