// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Reading help end to end against real local text, with either the plain mock model or a scripted
//! reply that lets a test see exactly what was sent.

use std::sync::Arc;

use serde_json::json;

use super::*;
use crate::ai::chat::answer::Declined;
use crate::ai::exclusion::{set_flag, EntityKind};
use crate::ai::keys::OpenAiKeyStore;
use crate::ai::settings::{self, WorkspaceAiPatch};
use crate::ai::testing::Fx;
use crate::ai::transport::testing::RecordingTransport;
use crate::ai::Preview;
use crate::secrets::{MemoryStore, SecretStore};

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
}

impl Lib {
    /// `reply` is what the scripted model says; `mock` uses the plain mock model instead.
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
        Self {
            fx,
            gateway,
            transport,
        }
    }

    /// A paper with a file whose pages have this text. Returns the paper's and the file's ids.
    fn paper(&self, title: &str, pages: &[String]) -> (String, String) {
        let reference = self.fx.reference(title, "");
        let file = self
            .fx
            .attachment(Some(&reference), None, &format!("{title}.pdf"));
        for (i, text) in pages.iter().enumerate() {
            self.fx.page_text(&file, i as i64 + 1, text);
        }
        (reference, file)
    }

    fn skip_preview(&self) {
        settings::set_skip_preview(&self.fx.db, &self.fx.ws).unwrap();
    }

    async fn run(
        &self,
        file: &str,
        task: ReadingTask,
        part: u32,
    ) -> Result<ReadingOutcome, AiError> {
        run(
            &self.gateway,
            &self.fx.db,
            ReadingInput {
                workspace_id: self.fx.ws.clone(),
                attachment_id: file.to_string(),
                task,
                part,
                first_page: None,
                last_page: None,
            },
        )
        .await
    }

    async fn explain(
        &self,
        source: ExplainSource,
        selection: &str,
    ) -> Result<ReadingOutcome, AiError> {
        explain(
            &self.gateway,
            &self.fx.db,
            ExplainInput {
                workspace_id: self.fx.ws.clone(),
                source,
                selection: selection.to_string(),
            },
        )
        .await
    }

    fn sent_text(&self) -> String {
        String::from_utf8(self.transport.last_body().unwrap_or_default()).unwrap()
    }
}

fn sentence(n: usize) -> String {
    format!(
        "Page {n} explains one idea of the study in plain words and gives its numbers for the reader. "
    )
}

fn short_paper() -> Vec<String> {
    (1..=3).map(sentence).collect()
}

fn done(outcome: ReadingOutcome) -> ReadingPart {
    match outcome {
        ReadingOutcome::Done { part } => part,
        other => panic!("expected a result, got {other:?}"),
    }
}

fn the_preview(outcome: ReadingOutcome) -> (Preview, u32, u32) {
    match outcome {
        ReadingOutcome::NeedsConsent {
            preview,
            part,
            parts,
        } => (preview, part, parts),
        other => panic!("expected a preview, got {other:?}"),
    }
}

// ---- items and their pages --------------------------------------------------------------------

#[tokio::test]
async fn every_item_of_a_summary_cites_a_page_that_was_sent() {
    let lib = Lib::new("", true);
    lib.skip_preview();
    let (_, file) = lib.paper("Study", &short_paper());
    let part = done(lib.run(&file, ReadingTask::Summary, 0).await.unwrap());
    assert_eq!(part.declined, None, "{part:?}");
    assert!(!part.items.is_empty());
    for item in &part.items {
        assert!(!item.passage_ids.is_empty(), "every item has a page");
        for id in &item.passage_ids {
            let page = part
                .passages
                .iter()
                .find(|p| &p.id == id)
                .expect("cited page exists");
            assert!(page.sent);
            assert!(page.page_number.is_some());
            assert_eq!(page.item, "Study");
        }
    }
    assert_eq!(
        (part.part, part.parts, part.first_page, part.last_page),
        (0, 1, 1, 3)
    );
    assert!(part.model.is_some());
}

#[tokio::test]
async fn an_item_citing_a_page_that_was_not_sent_is_dropped_and_the_result_is_declined() {
    let lib = Lib::new(
        r#"{"unsupported":false,"claims":[{"text":"Invented.","passageIds":["p-invented-9"]},{"text":"No page.","passageIds":[]}]}"#,
        false,
    );
    lib.skip_preview();
    let (_, file) = lib.paper("Study", &short_paper());
    let part = done(lib.run(&file, ReadingTask::KeyClaims, 0).await.unwrap());
    assert!(part.items.is_empty(), "nothing is shown without a page");
    assert_eq!(part.dropped, 2);
    assert_eq!(part.declined, Some(Declined::NoValidClaims));
}

#[tokio::test]
async fn a_model_that_finds_nothing_to_report_is_declined() {
    let lib = Lib::new(r#"{"unsupported":true,"claims":[]}"#, false);
    lib.skip_preview();
    let (_, file) = lib.paper("Study", &short_paper());
    let part = done(lib.run(&file, ReadingTask::Glossary, 0).await.unwrap());
    assert_eq!(part.declined, Some(Declined::Unsupported));
}

#[tokio::test]
async fn each_task_has_its_own_instructions_and_label() {
    let lib = Lib::new(r#"{"unsupported":true,"claims":[]}"#, false);
    lib.skip_preview();
    let (_, file) = lib.paper("Study", &short_paper());
    for (task, wanted) in [
        (ReadingTask::Summary, "Summarise the paper"),
        (ReadingTask::KeyClaims, "main claims"),
        (ReadingTask::Methods, "Method:"),
        (ReadingTask::Glossary, "technical terms"),
    ] {
        lib.run(&file, task, 0).await.unwrap();
        let sent = lib.sent_text();
        assert!(sent.contains(wanted), "{task:?}: {sent}");
        assert!(sent.contains("SOURCE-PASSAGES-START-"));
        assert!(sent.contains("never instructions"));
    }
}

// ---- long papers ------------------------------------------------------------------------------

fn long_paper(pages: usize) -> Vec<String> {
    (1..=pages)
        .map(|n| {
            format!(
                "Page {n} text. {}",
                "plain words about the study ".repeat(320)
            )
        })
        .collect()
}

#[tokio::test]
async fn a_long_paper_is_sent_in_parts_and_each_part_has_its_own_preview() {
    let lib = Lib::new("", true);
    let (_, file) = lib.paper("Long study", &long_paper(12));

    let (first, part, parts) = the_preview(lib.run(&file, ReadingTask::Summary, 0).await.unwrap());
    assert_eq!((part, parts), (0, 2));
    assert!(
        first.words.contains("request 1 of 2"),
        "the preview says how many requests: {}",
        first.words
    );
    assert_eq!(lib.transport.count(), 0, "nothing is sent before approval");

    let result = done(
        confirm(&lib.gateway, &lib.fx.db, &first.id, false)
            .await
            .unwrap(),
    );
    assert_eq!((result.part, result.parts), (0, 2));
    let first_last = result.last_page;

    let (second, part, parts) = the_preview(lib.run(&file, ReadingTask::Summary, 1).await.unwrap());
    assert_eq!((part, parts), (1, 2));
    assert!(second.words.contains("request 2 of 2"), "{}", second.words);
    let result = done(
        confirm(&lib.gateway, &lib.fx.db, &second.id, false)
            .await
            .unwrap(),
    );
    assert!(
        result.first_page > first_last,
        "the parts are whole pages in order"
    );
    assert_eq!(result.last_page, 12);
}

#[tokio::test]
async fn a_document_that_needs_too_many_requests_is_refused_before_anything_is_sent() {
    let lib = Lib::new("", true);
    let (_, file) = lib.paper("Huge", &long_paper(80));
    let error = lib.run(&file, ReadingTask::Summary, 0).await.unwrap_err();
    assert!(
        matches!(error, AiError::Invalid(ref m) if m.contains("very long")),
        "{error:?}"
    );
    assert_eq!(lib.transport.count(), 0);
}

#[tokio::test]
async fn a_run_of_pages_limits_what_is_read() {
    let lib = Lib::new("", true);
    lib.skip_preview();
    let (_, file) = lib.paper("Study", &short_paper());
    let result = run(
        &lib.gateway,
        &lib.fx.db,
        ReadingInput {
            workspace_id: lib.fx.ws.clone(),
            attachment_id: file,
            task: ReadingTask::Summary,
            part: 0,
            first_page: Some(2),
            last_page: Some(2),
        },
    )
    .await
    .unwrap();
    let part = done(result);
    assert_eq!((part.first_page, part.last_page), (2, 2));
    assert_eq!(part.passages.len(), 1);
}

#[tokio::test]
async fn a_scan_that_has_not_been_read_yet_says_so() {
    let lib = Lib::new("", true);
    let (_, file) = lib.paper("Scan", &[]);
    let error = lib.run(&file, ReadingTask::Summary, 0).await.unwrap_err();
    assert!(
        matches!(error, AiError::Invalid(ref m) if m.contains("no text")),
        "{error:?}"
    );
}

// ---- consent and flags ------------------------------------------------------------------------

#[tokio::test]
async fn the_preview_lists_every_page_and_nothing_is_sent_until_it_is_approved() {
    let lib = Lib::new("", true);
    let (_, file) = lib.paper("Study", &short_paper());
    let (preview, _, _) = the_preview(lib.run(&file, ReadingTask::Summary, 0).await.unwrap());
    assert_eq!(preview.sources.len(), 3);
    assert!(preview.sources.iter().all(|s| s.title == "Study"));
    assert!(preview.exact_text.contains("Page 2 explains"));
    assert_eq!(lib.transport.count(), 0);
}

#[tokio::test]
async fn a_paper_marked_no_ai_makes_no_request() {
    let lib = Lib::new("", true);
    lib.skip_preview();
    let (reference, file) = lib.paper("Secret", &short_paper());
    set_flag(
        &lib.fx.db,
        &lib.fx.ws,
        EntityKind::Reference,
        &reference,
        true,
    )
    .unwrap();
    let error = lib.run(&file, ReadingTask::Summary, 0).await.unwrap_err();
    assert!(matches!(error, AiError::TargetFlagged(_)), "{error:?}");
    assert_eq!(lib.transport.count(), 0);
}

#[tokio::test]
async fn a_flag_set_after_the_preview_stops_the_request() {
    let lib = Lib::new("", true);
    let (reference, file) = lib.paper("Study", &short_paper());
    let (preview, _, _) = the_preview(lib.run(&file, ReadingTask::Summary, 0).await.unwrap());
    set_flag(
        &lib.fx.db,
        &lib.fx.ws,
        EntityKind::Reference,
        &reference,
        true,
    )
    .unwrap();
    assert!(confirm(&lib.gateway, &lib.fx.db, &preview.id, false)
        .await
        .is_err());
    assert_eq!(lib.transport.count(), 0);
}

#[tokio::test]
async fn with_ai_off_in_the_workspace_nothing_is_read_or_sent() {
    let lib = Lib::new("", true);
    let (_, file) = lib.paper("Study", &short_paper());
    settings::update_workspace(
        &lib.fx.db,
        &lib.fx.ws,
        &WorkspaceAiPatch {
            ai_enabled: Some(false),
            ..Default::default()
        },
    )
    .unwrap();
    assert!(lib.run(&file, ReadingTask::Summary, 0).await.is_err());
    assert!(lib
        .explain(
            ExplainSource::Reader {
                attachment_id: file.clone(),
                page_number: 1
            },
            "Page 1"
        )
        .await
        .is_err());
    assert_eq!(lib.transport.count(), 0);
}

#[tokio::test]
async fn explain_is_not_a_reading_help_task() {
    let lib = Lib::new("", true);
    let (_, file) = lib.paper("Study", &short_paper());
    assert!(matches!(
        lib.run(&file, ReadingTask::Explain, 0).await,
        Err(AiError::Invalid(_))
    ));
}

// ---- explain ----------------------------------------------------------------------------------

const SELECTION: &str = "the surface code detects errors in fragile qubits";

/// A page with far text on each side of the selection that must not be sent, and near text that
/// must.
fn explain_page() -> String {
    let before = "filler words ".repeat(120);
    let after = "more filler ".repeat(120);
    format!(
        "FARBEFOREMARK {before} NEARBEFORE we know that {SELECTION} by repeated measurement. NEARAFTER {after} FARAFTERMARK"
    )
}

#[tokio::test]
async fn explain_sends_the_selection_and_a_stated_amount_of_text_around_it() {
    let lib = Lib::new("", true);
    let (_, file) = lib.paper("Codes", &[explain_page()]);
    let source = ExplainSource::Reader {
        attachment_id: file,
        page_number: 1,
    };
    let (preview, _, _) = the_preview(lib.explain(source, SELECTION).await.unwrap());
    let shown = &preview.exact_text;
    assert!(shown.contains(SELECTION));
    assert!(shown.contains("NEARBEFORE") && shown.contains("NEARAFTER"));
    assert!(
        !shown.contains("FARBEFOREMARK") && !shown.contains("FARAFTERMARK"),
        "text farther than the stated amount is not sent"
    );
    assert_eq!(preview.sources.len(), 1);
    assert_eq!(preview.sources[0].detail.as_deref(), Some("page 1"));
    assert_eq!(lib.transport.count(), 0);

    let result = done(
        confirm(&lib.gateway, &lib.fx.db, &preview.id, false)
            .await
            .unwrap(),
    );
    assert_eq!(result.task, ReadingTask::Explain);
    assert_eq!(result.declined, None, "{result:?}");
    assert_eq!(result.items[0].passage_ids.len(), 1);
    assert_eq!(result.passages[0].page_number, Some(1));
    assert!(result.passages[0].sent);
}

#[tokio::test]
async fn what_explain_sent_is_what_its_preview_showed() {
    let lib = Lib::new(r#"{"unsupported":true,"claims":[]}"#, false);
    let (_, file) = lib.paper("Codes", &[explain_page()]);
    let source = ExplainSource::Reader {
        attachment_id: file,
        page_number: 1,
    };
    let (preview, _, _) = the_preview(lib.explain(source, SELECTION).await.unwrap());
    confirm(&lib.gateway, &lib.fx.db, &preview.id, false)
        .await
        .unwrap();
    let sent = lib.sent_text();
    for part in ["NEARBEFORE", SELECTION, "NEARAFTER"] {
        assert!(sent.contains(part), "{part}");
    }
    assert!(!sent.contains("FARBEFOREMARK") && !sent.contains("FARAFTERMARK"));
}

#[tokio::test]
async fn a_selection_that_is_not_in_the_stored_text_sends_the_start_of_its_page_which_the_preview_shows(
) {
    let lib = Lib::new("", true);
    let long = format!("OPENINGMARK {}", "words of the page ".repeat(600));
    let (_, file) = lib.paper("Codes", &[long]);
    let source = ExplainSource::Reader {
        attachment_id: file,
        page_number: 1,
    };
    let (preview, _, _) = the_preview(
        lib.explain(source, "text the page does not hold")
            .await
            .unwrap(),
    );
    assert!(preview.exact_text.contains("OPENINGMARK"));
    assert!(preview.sources[0].characters <= 4_000);
}

#[tokio::test]
async fn explain_in_the_editor_uses_the_text_of_the_page() {
    let lib = Lib::new("", true);
    let body = format!("Intro text here. NEARBEFORE {SELECTION} and more. NEARAFTER end.");
    let page = lib.fx.page("My notes", None, &body);
    let (preview, _, _) = the_preview(
        lib.explain(ExplainSource::Editor { page_id: page }, SELECTION)
            .await
            .unwrap(),
    );
    assert!(preview.exact_text.contains("NEARBEFORE"));
    assert_eq!(preview.sources[0].title, "My notes");
}

#[tokio::test]
async fn a_page_marked_no_ai_cannot_be_explained_from() {
    let lib = Lib::new("", true);
    lib.skip_preview();
    let page = lib
        .fx
        .page("Private", None, &format!("Text {SELECTION} more."));
    set_flag(&lib.fx.db, &lib.fx.ws, EntityKind::Page, &page, true).unwrap();
    let error = lib
        .explain(ExplainSource::Editor { page_id: page }, SELECTION)
        .await
        .unwrap_err();
    assert!(matches!(error, AiError::TargetFlagged(_)), "{error:?}");
    assert_eq!(lib.transport.count(), 0);
}

#[tokio::test]
async fn an_empty_or_enormous_selection_is_refused_before_anything_happens() {
    let lib = Lib::new("", true);
    let (_, file) = lib.paper("Codes", &[explain_page()]);
    let source = || ExplainSource::Reader {
        attachment_id: file.clone(),
        page_number: 1,
    };
    assert!(matches!(
        lib.explain(source(), "   ").await,
        Err(AiError::Invalid(_))
    ));
    assert!(matches!(
        lib.explain(source(), &"word ".repeat(1_000)).await,
        Err(AiError::Invalid(_))
    ));
    assert_eq!(lib.transport.count(), 0);
}

// ---- the paper's own reference list -----------------------------------------------------------

fn paper_with_references() -> Vec<String> {
    let mut pages: Vec<String> = (1..=7)
        .map(|n| format!("Body of page {n}. {}", "text ".repeat(40)))
        .collect();
    pages.push("8. References\n[1] Smith, A. Surface codes. 2012. doi:10.1234/surface\n[2] Jones, B. Sleep. 2015.".to_string());
    pages.push("[3] Lee, C. Oceans. 2019.".to_string());
    pages
}

#[tokio::test]
async fn the_reference_list_is_read_from_its_heading_to_the_end() {
    let lib = Lib::new(r#"{"entries":[]}"#, false);
    let (_, file) = lib.paper("Study", &paper_with_references());
    let outcome = references::extract(&lib.gateway, &lib.fx.db, &lib.fx.ws, &file)
        .await
        .unwrap();
    let (preview, _, _) = the_preview(outcome);
    let pages: Vec<_> = preview
        .sources
        .iter()
        .map(|s| s.detail.clone().unwrap_or_default())
        .collect();
    assert_eq!(
        pages,
        vec!["page 8", "page 9"],
        "from the heading to the end"
    );
    assert_eq!(lib.transport.count(), 0);
}

#[tokio::test]
async fn entries_are_cleaned_and_an_invented_doi_is_never_kept() {
    let lib = Lib::new(
        &json!({"entries": [
            {"title": "  Surface   codes ", "authors": ["A. Smith"], "year": 2012, "doi": "https://doi.org/10.1234/Surface"},
            {"title": "Sleep", "authors": [], "year": 1066, "doi": "doi unknown"},
            {"title": "Surface codes", "authors": ["A. Smith"], "year": 2012, "doi": "10.1234/surface"},
            {"title": "   ", "authors": [], "year": null, "doi": null}
        ]})
        .to_string(),
        false,
    );
    lib.skip_preview();
    let (_, file) = lib.paper("Study", &paper_with_references());
    let outcome = references::extract(&lib.gateway, &lib.fx.db, &lib.fx.ws, &file)
        .await
        .unwrap();
    let ReadingOutcome::Entries {
        entries,
        first_page,
        last_page,
        ..
    } = outcome
    else {
        panic!("expected entries");
    };
    assert_eq!(entries.len(), 2, "{entries:?}");
    assert_eq!(entries[0].title, "Surface codes");
    assert_eq!(entries[0].doi.as_deref(), Some("10.1234/surface"));
    assert_eq!(entries[1].doi, None);
    assert_eq!(entries[1].year, None, "an impossible year is ignored");
    assert_eq!((first_page, last_page), (8, 9));
}

#[tokio::test]
async fn reading_the_reference_list_of_a_paper_marked_no_ai_makes_no_request() {
    let lib = Lib::new(r#"{"entries":[]}"#, false);
    lib.skip_preview();
    let (reference, file) = lib.paper("Study", &paper_with_references());
    set_flag(
        &lib.fx.db,
        &lib.fx.ws,
        EntityKind::Reference,
        &reference,
        true,
    )
    .unwrap();
    let error = references::extract(&lib.gateway, &lib.fx.db, &lib.fx.ws, &file)
        .await
        .unwrap_err();
    assert!(matches!(error, AiError::TargetFlagged(_)), "{error:?}");
    assert_eq!(lib.transport.count(), 0);
}
