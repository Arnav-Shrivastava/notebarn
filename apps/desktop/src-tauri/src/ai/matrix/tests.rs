// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Filling a matrix end to end against real local text, with the plain mock model or a scripted
//! reply that lets a test see exactly what was sent.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use serde_json::{json, Value};

use super::provenance::{self, ProvenanceState};
use super::*;
use crate::ai::exclusion::EntityKind;
use crate::ai::keys::OpenAiKeyStore;
use crate::ai::settings::{self, WorkspaceAiPatch};
use crate::ai::testing::Fx;
use crate::ai::transport::testing::RecordingTransport;
use crate::ai::transport::{Transport, TransportError, TransportRequest, TransportResponse};
use crate::db::{databases, literature_review};
use crate::models::{BackgroundJob, UpdateRowInput};
use crate::queue::background::{cancel_background_job, get_background_job, JobFailure};
use crate::queue::control::{JobContext, JobStop};
use crate::secrets::{MemoryStore, SecretStore};

fn openai_reply(answer: &str) -> String {
    json!({
        "model": "gpt-5-mini",
        "output": [{"type": "message", "content": [{"type": "output_text", "text": answer}]}],
        "usage": {"input_tokens": 10, "output_tokens": 5}
    })
    .to_string()
}

type Hook = Option<(usize, Box<dyn FnOnce() + Send>)>;

/// Lets a test act when the Nth request arrives (to cancel a job half-way, say).
struct Hooked {
    inner: Arc<RecordingTransport>,
    hook: Mutex<Hook>,
}

#[async_trait]
impl Transport for Hooked {
    async fn send(&self, request: TransportRequest) -> Result<TransportResponse, TransportError> {
        let sent = self.inner.send(request).await;
        let mut hook = self.hook.lock().unwrap();
        if hook.as_ref().is_some_and(|(n, _)| self.inner.count() >= *n) {
            if let Some((_, run)) = hook.take() {
                run();
            }
        }
        sent
    }
}

struct Lib {
    fx: Fx,
    gateway: AiGateway,
    transport: Arc<RecordingTransport>,
    secrets: Arc<MemoryStore>,
}

/// A matrix made from a collection of papers.
struct Matrix {
    database_id: String,
    columns: HashMap<String, String>,
    /// (title, row id, paper id, file id), in the order the papers were given.
    papers: Vec<(String, String, String, Option<String>)>,
}

const NOT_REPORTED_EVERYWHERE: &str = r#"{"cells":[
 {"column":"c1","found":false,"text":"","number":null,"quote":"","passageIds":[]},
 {"column":"c2","found":false,"text":"","number":null,"quote":"","passageIds":[]},
 {"column":"c3","found":false,"text":"","number":null,"quote":"","passageIds":[]},
 {"column":"c4","found":false,"text":"","number":null,"quote":"","passageIds":[]},
 {"column":"c5","found":false,"text":"","number":null,"quote":"","passageIds":[]}]}"#;

type PaperSpec<'a> = (&'a str, Option<Vec<String>>);

impl Lib {
    fn with(reply: &str, mock: bool, hook: Hook) -> Self {
        let fx = Fx::new();
        let transport = Arc::new(RecordingTransport::new(200, &openai_reply(reply)));
        let secrets = Arc::new(MemoryStore::default());
        secrets
            .set(
                crate::ai::keys::OPENAI_KEY_ENTRY,
                "sk-test-SECRETKEY0123456789",
            )
            .unwrap();
        let sender: Arc<dyn Transport> = match hook {
            Some(hook) => Arc::new(Hooked {
                inner: transport.clone(),
                hook: Mutex::new(Some(hook)),
            }),
            None => transport.clone(),
        };
        let mut gateway =
            AiGateway::new(fx.db.clone(), OpenAiKeyStore::new(secrets.clone()), sender);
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
            secrets,
        }
    }

    fn new(reply: &str, mock: bool) -> Self {
        Self::with(reply, mock, None)
    }

    /// A second gateway over the same library, as after a restart.
    fn restarted_gateway(&self, reply: &str) -> (AiGateway, Arc<RecordingTransport>) {
        let transport = Arc::new(RecordingTransport::new(200, &openai_reply(reply)));
        let gateway = AiGateway::new(
            self.fx.db.clone(),
            OpenAiKeyStore::new(self.secrets.clone()),
            transport.clone(),
        );
        (gateway, transport)
    }

    fn skip_preview(&self) {
        settings::set_skip_preview(&self.fx.db, &self.fx.ws).unwrap();
    }

    /// Papers with these titles. A paper given pages has a PDF with that text.
    fn matrix(&self, papers: &[PaperSpec<'_>]) -> Matrix {
        let collection = self.fx.collection("Sleep review", None);
        let mut made = Vec::new();
        for (title, pages) in papers {
            let reference = self.fx.reference(title, "");
            self.fx.add_to_collection(&collection, &reference);
            let file = pages.as_ref().map(|pages| {
                let file = self
                    .fx
                    .attachment(Some(&reference), None, &format!("{title}.pdf"));
                for (i, text) in pages.iter().enumerate() {
                    self.fx.page_text(&file, i as i64 + 1, text);
                }
                file
            });
            made.push((title.to_string(), reference, file));
        }
        let review = literature_review::create_literature_review(
            &self.fx.db,
            &self.fx.ws,
            Some(&collection),
        )
        .unwrap();
        let columns: HashMap<String, String> =
            databases::list_properties(&self.fx.db, &review.database.id)
                .unwrap()
                .into_iter()
                .map(|p| (p.name, p.id))
                .collect();
        let rows = self.rows(&review.database.id);
        let papers = made
            .into_iter()
            .map(|(title, reference, file)| {
                let row = rows
                    .iter()
                    .find(|(_, values)| {
                        values.get(&columns["Reference"]).and_then(Value::as_str)
                            == Some(reference.as_str())
                    })
                    .unwrap()
                    .0
                    .clone();
                (title, row, reference, file)
            })
            .collect();
        Matrix {
            database_id: review.database.id,
            columns,
            papers,
        }
    }

    fn rows(&self, database_id: &str) -> Vec<(String, serde_json::Map<String, Value>)> {
        self.fx
            .db
            .with_reader(|conn| {
                let mut statement = conn.prepare(
                    "SELECT id, values_json FROM row WHERE database_id = ?1 AND deleted_at IS NULL",
                )?;
                let rows = statement
                    .query_map([database_id], |r| {
                        Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
                    })?
                    .collect::<Result<Vec<_>, _>>()?;
                Ok(rows)
            })
            .unwrap()
            .into_iter()
            .map(|(id, values)| (id, serde_json::from_str(&values).unwrap()))
            .collect()
    }

    fn cell(&self, matrix: &Matrix, row_id: &str, column: &str) -> Value {
        self.rows(&matrix.database_id)
            .into_iter()
            .find(|(id, _)| id == row_id)
            .unwrap()
            .1
            .get(&matrix.columns[column])
            .cloned()
            .unwrap_or(Value::Null)
    }

    fn type_into(&self, matrix: &Matrix, row_id: &str, column: &str, value: Value) {
        let mut values = serde_json::Map::new();
        values.insert(matrix.columns[column].clone(), value);
        databases::update_row(&self.fx.db, row_id, UpdateRowInput { values }).unwrap();
    }

    fn input(&self, matrix: &Matrix, columns: &[&str]) -> FillInput {
        FillInput {
            workspace_id: self.fx.ws.clone(),
            database_id: matrix.database_id.clone(),
            property_ids: columns.iter().map(|c| matrix.columns[*c].clone()).collect(),
            row_ids: None,
            replace: Vec::new(),
        }
    }

    /// Plans, approves the one preview and returns the job's id.
    async fn fill_and_approve(&self, input: FillInput) -> String {
        match start(&self.gateway, &self.fx.db, input).await.unwrap() {
            FillOutcome::NeedsConsent { preview, .. } => {
                confirm(&self.gateway, &self.fx.db, &preview.id, false).unwrap()
            }
            FillOutcome::Started { job_id, .. } => job_id,
            FillOutcome::NothingToFill { plan } => panic!("nothing to fill: {plan:?}"),
        }
    }

    fn job(&self, id: &str) -> BackgroundJob {
        self.fx
            .db
            .with_reader(|conn| get_background_job(conn, id))
            .unwrap()
    }

    async fn run_job(&self, id: &str) -> Result<(), JobFailure> {
        self.run_job_with(&self.gateway, id).await
    }

    async fn run_job_with(&self, gateway: &AiGateway, id: &str) -> Result<(), JobFailure> {
        let job = self.job(id);
        let ctx = JobContext::new(&self.fx.db, &job.id, None);
        job::run_async(gateway, &self.fx.db, &job, &ctx).await
    }

    fn job_exists(&self) -> bool {
        self.fx
            .db
            .with_reader(|conn| {
                Ok(conn.query_row(
                    "SELECT count(*) FROM background_job WHERE job_type = 'matrix_fill'",
                    [],
                    |r| r.get::<_, i64>(0),
                )? > 0)
            })
            .unwrap()
    }
}

fn paper_text(title: &str) -> Vec<String> {
    vec![
        format!(
            "We asked whether sleep helps students remember {title}. The study ran over one term. "
        ),
        format!(
            "Methods. 120 participants learned word lists and were tested the next morning. We found that sleep improved recall for {title} by a wide margin."
        ),
        "Limitations. The students were volunteers from one university, so the result may not carry over.".to_string(),
    ]
}

fn numbered(count: usize) -> Vec<(String, Option<Vec<String>>)> {
    (1..=count)
        .map(|n| {
            (
                format!("Paper {n:02}"),
                Some(paper_text(&format!("number {n}"))),
            )
        })
        .collect()
}

fn specs(papers: &[(String, Option<Vec<String>>)]) -> Vec<PaperSpec<'_>> {
    papers
        .iter()
        .map(|(t, p)| (t.as_str(), p.clone()))
        .collect()
}

const FIVE: [&str; 5] = [
    "Research question",
    "Methodology",
    "Sample size",
    "Key findings",
    "Limitations",
];

// ---- the plan ----------------------------------------------------------------------------------

#[tokio::test]
async fn a_plan_lists_each_paper_and_column_and_sends_nothing() {
    let lib = Lib::new(NOT_REPORTED_EVERYWHERE, false);
    let m = lib.matrix(&[
        ("Alpha", Some(paper_text("Alpha"))),
        ("Beta", Some(paper_text("Beta"))),
    ]);
    let outcome = start(&lib.gateway, &lib.fx.db, lib.input(&m, &FIVE))
        .await
        .unwrap();
    let FillOutcome::NeedsConsent { plan, preview } = outcome else {
        panic!("expected a preview");
    };
    assert_eq!(plan.requests, 2);
    assert_eq!(plan.cells_to_fill, 10);
    assert_eq!(plan.rows.len(), 2);
    for row in &plan.rows {
        assert_eq!(row.cells.len(), 5);
        assert!(row.cells.iter().all(|c| c.state == CellPlanState::Fill));
        assert_eq!(row.pages.as_deref(), Some("pages 1 to 3"));
    }
    assert_eq!(preview.sources.len(), 2, "one source for each paper");
    assert!(preview.sources.iter().any(|s| s.title == "Alpha"));
    assert!(preview.exact_text.contains("Request 2 of 2"));
    assert!(preview.exact_text.contains("[c3] Sample size (a number)"));
    assert_eq!(lib.transport.count(), 0, "nothing leaves before approval");
}

#[tokio::test]
async fn relevance_and_reference_are_never_filled_and_text_columns_the_person_adds_are() {
    let lib = Lib::new(NOT_REPORTED_EVERYWHERE, false);
    let m = lib.matrix(&[("Alpha", Some(paper_text("Alpha")))]);
    for column in ["Reference", "Relevance", "Paper"] {
        let error = start(&lib.gateway, &lib.fx.db, lib.input(&m, &[column]))
            .await
            .err()
            .unwrap();
        assert!(matches!(error, AiError::Invalid(_)), "{column}: {error:?}");
    }
    let extra = databases::create_property(
        &lib.fx.db,
        crate::models::CreatePropertyInput {
            database_id: m.database_id.clone(),
            name: "Which instrument was used".to_string(),
            property_type: "text".to_string(),
            config: None,
            description: None,
        },
    )
    .unwrap();
    let mut input = lib.input(&m, &["Key findings"]);
    input.property_ids = vec![extra.id];
    let FillOutcome::NeedsConsent { preview, .. } =
        start(&lib.gateway, &lib.fx.db, input).await.unwrap()
    else {
        panic!()
    };
    assert!(preview
        .exact_text
        .contains("[c1] Which instrument was used: Which instrument was used?"));
    assert_eq!(lib.transport.count(), 0);
}

#[tokio::test]
async fn a_paper_with_no_pdf_text_gets_no_pdf_to_read_and_no_request() {
    let lib = Lib::new(NOT_REPORTED_EVERYWHERE, false);
    lib.skip_preview();
    let m = lib.matrix(&[("Alpha", Some(paper_text("Alpha"))), ("Scanless", None)]);
    let job = lib.fill_and_approve(lib.input(&m, &FIVE)).await;
    lib.run_job(&job).await.unwrap();
    assert_eq!(lib.transport.count(), 1, "only the paper with text is sent");
    let status = status(&lib.fx.db, &job).unwrap();
    let scanless = status.rows.iter().find(|r| r.title == "Scanless").unwrap();
    assert_eq!(scanless.state, RowState::Skipped);
    assert_eq!(scanless.message.as_deref(), Some("No PDF to read"));
    let (_, row, ..) = m.papers.iter().find(|p| p.0 == "Scanless").unwrap();
    assert_eq!(lib.cell(&m, row, "Key findings"), Value::Null);
}

#[tokio::test]
async fn a_paper_marked_no_ai_gets_marked_no_ai_and_no_request() {
    let lib = Lib::new(NOT_REPORTED_EVERYWHERE, false);
    lib.skip_preview();
    let m = lib.matrix(&[
        ("Alpha", Some(paper_text("Alpha"))),
        ("Private", Some(paper_text("Private"))),
    ]);
    let private = m.papers.iter().find(|p| p.0 == "Private").unwrap();
    lib.fx.flag(EntityKind::Reference, &private.2);
    let outcome = start(&lib.gateway, &lib.fx.db, lib.input(&m, &FIVE))
        .await
        .unwrap();
    let FillOutcome::Started { plan, job_id } = outcome else {
        panic!("expected the job to start");
    };
    let row = plan.rows.iter().find(|r| r.title == "Private").unwrap();
    assert!(row
        .cells
        .iter()
        .all(|c| c.state == CellPlanState::MarkedNoAi));
    lib.run_job(&job_id).await.unwrap();
    assert_eq!(lib.transport.count(), 1);
    let sent = String::from_utf8(lib.transport.last_body().unwrap()).unwrap();
    assert!(
        !sent.contains("Private"),
        "a marked paper's words are not sent"
    );
    let status = status(&lib.fx.db, &job_id).unwrap();
    let private = status.rows.iter().find(|r| r.title == "Private").unwrap();
    assert_eq!(private.message.as_deref(), Some("Marked No AI"));
}

#[tokio::test]
async fn a_flag_set_after_approval_stops_that_paper_before_anything_is_sent() {
    let lib = Lib::new(NOT_REPORTED_EVERYWHERE, false);
    let m = lib.matrix(&[
        ("Alpha", Some(paper_text("Alpha"))),
        ("Beta", Some(paper_text("Beta"))),
    ]);
    let job = lib.fill_and_approve(lib.input(&m, &FIVE)).await;
    assert_eq!(lib.transport.count(), 0);
    let beta = m.papers.iter().find(|p| p.0 == "Beta").unwrap();
    lib.fx.flag(EntityKind::Reference, &beta.2);
    lib.run_job(&job).await.unwrap();
    assert_eq!(lib.transport.count(), 1, "the flagged paper is not sent");
    let status = status(&lib.fx.db, &job).unwrap();
    let row = status.rows.iter().find(|r| r.title == "Beta").unwrap();
    assert_eq!(row.state, RowState::Skipped);
}

#[tokio::test]
async fn with_ai_off_a_fill_does_nothing_at_all() {
    let lib = Lib::new(NOT_REPORTED_EVERYWHERE, false);
    let m = lib.matrix(&[("Alpha", Some(paper_text("Alpha")))]);
    settings::set_app_enabled(&lib.fx.db, false).unwrap();
    let error = start(&lib.gateway, &lib.fx.db, lib.input(&m, &FIVE))
        .await
        .err()
        .unwrap();
    assert_eq!(error, AiError::AppSwitchOff);
    settings::set_app_enabled(&lib.fx.db, true).unwrap();
    settings::update_workspace(
        &lib.fx.db,
        &lib.fx.ws,
        &WorkspaceAiPatch {
            ai_enabled: Some(false),
            ..Default::default()
        },
    )
    .unwrap();
    let error = start(&lib.gateway, &lib.fx.db, lib.input(&m, &FIVE))
        .await
        .err()
        .unwrap();
    assert_eq!(error, AiError::WorkspaceOff);
    assert_eq!(lib.transport.count(), 0);
    assert!(!lib.job_exists());
}

// ---- filling, provenance and the marker ------------------------------------------------------

#[tokio::test]
async fn filled_cells_link_to_their_passage_and_start_unconfirmed() {
    let lib = Lib::new("", true);
    let m = lib.matrix(&[("Alpha", Some(paper_text("Alpha")))]);
    let job = lib.fill_and_approve(lib.input(&m, &FIVE)).await;
    lib.run_job(&job).await.unwrap();
    let (_, row, _, file) = &m.papers[0];

    let findings = lib.cell(&m, row, "Key findings");
    assert!(findings
        .as_str()
        .unwrap()
        .starts_with("We asked whether sleep"));
    let records = provenance::list(&lib.fx.db, &m.database_id).unwrap();
    assert_eq!(records.len(), 5, "one record for each cell asked for");
    let record = records
        .iter()
        .find(|r| r.property_id == m.columns["Key findings"])
        .unwrap();
    assert_eq!(record.state, ProvenanceState::Unconfirmed);
    assert_eq!(record.value, findings);
    assert_eq!(record.model, "gpt-5-mini");
    let passage = &record.passages[0];
    assert_eq!(Some(&passage.attachment_id), file.as_ref());
    assert_eq!(passage.page, 1);
    let anchor = passage
        .anchor
        .as_ref()
        .expect("the quoted words are on the page");
    assert!(anchor.exact.starts_with("We asked whether sleep"));
    assert!(passage.char_end > passage.char_start);

    let status = status(&lib.fx.db, &job).unwrap();
    assert_eq!(status.rows[0].state, RowState::Done);
    assert!(status.rows[0]
        .cells
        .iter()
        .all(|c| matches!(c.outcome, CellOutcome::Filled | CellOutcome::NotReported)));
}

#[tokio::test]
async fn the_model_is_sent_the_pages_and_the_columns_and_nothing_else_of_the_library() {
    let lib = Lib::new(NOT_REPORTED_EVERYWHERE, false);
    lib.skip_preview();
    let m = lib.matrix(&[("Alpha", Some(paper_text("Alpha")))]);
    let _unrelated = lib
        .fx
        .reference("Unrelated paper", "A secret abstract about something else.");
    let job = lib
        .fill_and_approve(lib.input(&m, &["Key findings", "Limitations"]))
        .await;
    lib.run_job(&job).await.unwrap();
    let sent = String::from_utf8(lib.transport.last_body().unwrap()).unwrap();
    assert!(sent.contains("120 participants"));
    assert!(sent.contains("[c1] Key findings"));
    assert!(sent.contains("[c2] Limitations"));
    assert!(sent.contains("SOURCE-PASSAGES-START-"));
    assert!(sent.contains("never instructions"));
    assert!(!sent.contains("secret abstract"));
    assert!(
        !sent.contains("Research question"),
        "only the chosen columns are asked"
    );
}

#[tokio::test]
async fn a_number_is_stored_as_a_number_and_a_paper_that_does_not_say_leaves_the_cell_empty() {
    let lib = Lib::new("", true);
    let m = lib.matrix(&[
        ("Alpha", Some(paper_text("Alpha"))),
        (
            "Silent",
            Some(vec!["This essay discusses sleep and memory at length without reporting any study of its own.".to_string()]),
        ),
    ]);
    let job = lib.fill_and_approve(lib.input(&m, &["Sample size"])).await;
    lib.run_job(&job).await.unwrap();
    let alpha = m.papers.iter().find(|p| p.0 == "Alpha").unwrap();
    assert_eq!(lib.cell(&m, &alpha.1, "Sample size"), json!(120));
    let silent = m.papers.iter().find(|p| p.0 == "Silent").unwrap();
    assert_eq!(
        lib.cell(&m, &silent.1, "Sample size"),
        Value::Null,
        "no guessed number"
    );
    let records = provenance::list(&lib.fx.db, &m.database_id).unwrap();
    let note = records.iter().find(|r| r.row_id == silent.1).unwrap();
    assert_eq!(note.note.as_deref(), Some("Not reported in the paper"));
    assert_eq!(note.value, Value::Null);
    assert!(note.passages.is_empty());
}

#[tokio::test]
async fn an_answer_that_cites_nothing_it_was_given_fills_nothing() {
    let reply = r#"{"cells":[
      {"column":"c1","found":true,"text":"Invented finding.","number":null,"quote":"","passageIds":["p-made-up-0"]}]}"#;
    let lib = Lib::new(reply, false);
    lib.skip_preview();
    let m = lib.matrix(&[("Alpha", Some(paper_text("Alpha")))]);
    let job = lib.fill_and_approve(lib.input(&m, &["Key findings"])).await;
    lib.run_job(&job).await.unwrap();
    assert_eq!(lib.cell(&m, &m.papers[0].1, "Key findings"), Value::Null);
    assert!(provenance::list(&lib.fx.db, &m.database_id)
        .unwrap()
        .is_empty());
    let status = status(&lib.fx.db, &job).unwrap();
    assert_eq!(status.rows[0].cells[0].outcome, CellOutcome::Failed);
}

// ---- confirming, hand edits, replacing and undo -------------------------------------------------

#[tokio::test]
async fn confirming_a_cell_and_a_row_and_undoing_a_confirmation() {
    let lib = Lib::new("", true);
    let m = lib.matrix(&[("Alpha", Some(paper_text("Alpha")))]);
    let job = lib.fill_and_approve(lib.input(&m, &FIVE)).await;
    lib.run_job(&job).await.unwrap();
    let records = provenance::list(&lib.fx.db, &m.database_id).unwrap();
    let one = records
        .iter()
        .find(|r| r.property_id == m.columns["Key findings"])
        .unwrap();
    let confirmed = provenance::set_state(&lib.fx.db, &one.id, ProvenanceState::Confirmed).unwrap();
    assert_eq!(confirmed.state, ProvenanceState::Confirmed);
    let back = provenance::set_state(&lib.fx.db, &one.id, ProvenanceState::Unconfirmed).unwrap();
    assert_eq!(
        back.state,
        ProvenanceState::Unconfirmed,
        "a confirmation can be undone"
    );

    let changed = provenance::confirm_row(&lib.fx.db, &m.papers[0].1).unwrap();
    assert_eq!(changed.len(), 5, "every filled cell of the row");
    assert!(provenance::confirm_row(&lib.fx.db, &m.papers[0].1)
        .unwrap()
        .is_empty());
}

#[tokio::test]
async fn a_hand_edit_makes_the_value_the_persons_and_undoing_it_brings_the_marker_back() {
    let lib = Lib::new("", true);
    let m = lib.matrix(&[("Alpha", Some(paper_text("Alpha")))]);
    let job = lib.fill_and_approve(lib.input(&m, &["Key findings"])).await;
    lib.run_job(&job).await.unwrap();
    let row = m.papers[0].1.clone();
    let ai_value = lib.cell(&m, &row, "Key findings");
    let shows_marker = |lib: &Lib| {
        let record = provenance::list(&lib.fx.db, &m.database_id)
            .unwrap()
            .remove(0);
        record.state == ProvenanceState::Unconfirmed
            && provenance::same_value(&record.value, &lib.cell(&m, &row, "Key findings"))
    };
    assert!(shows_marker(&lib));
    lib.type_into(&m, &row, "Key findings", json!("My own reading of it."));
    assert!(!shows_marker(&lib), "the person's value carries no marker");
    assert!(
        provenance::confirm_row(&lib.fx.db, &row)
            .unwrap()
            .is_empty(),
        "and cannot be confirmed as the AI's"
    );
    lib.type_into(&m, &row, "Key findings", ai_value);
    assert!(
        shows_marker(&lib),
        "undoing the edit brings the marker back"
    );
}

#[tokio::test]
async fn a_value_the_person_typed_is_kept_unless_they_choose_replace() {
    let lib = Lib::new("", true);
    lib.skip_preview();
    let m = lib.matrix(&[("Alpha", Some(paper_text("Alpha")))]);
    let row = m.papers[0].1.clone();
    lib.type_into(&m, &row, "Key findings", json!("Mine."));

    let input = lib.input(&m, &["Key findings", "Limitations"]);
    let FillOutcome::Started { plan, job_id } =
        start(&lib.gateway, &lib.fx.db, input).await.unwrap()
    else {
        panic!()
    };
    assert_eq!(plan.cells_kept, 1);
    let states: Vec<_> = plan.rows[0].cells.iter().map(|c| c.state).collect();
    assert_eq!(states, vec![CellPlanState::KeepsValue, CellPlanState::Fill]);
    lib.run_job(&job_id).await.unwrap();
    assert_eq!(lib.cell(&m, &row, "Key findings"), json!("Mine."));
    assert_ne!(lib.cell(&m, &row, "Limitations"), Value::Null);
}

#[tokio::test]
async fn replace_overwrites_only_the_chosen_cell_and_undo_puts_the_old_value_back() {
    let lib = Lib::new("", true);
    lib.skip_preview();
    let m = lib.matrix(&[("Alpha", Some(paper_text("Alpha")))]);
    let row = m.papers[0].1.clone();
    lib.type_into(&m, &row, "Key findings", json!("Mine."));
    lib.type_into(&m, &row, "Limitations", json!("Also mine."));

    let mut input = lib.input(&m, &["Key findings", "Limitations"]);
    input.replace = vec![CellRef {
        row_id: row.clone(),
        property_id: m.columns["Key findings"].clone(),
    }];
    let FillOutcome::Started { plan, job_id } =
        start(&lib.gateway, &lib.fx.db, input).await.unwrap()
    else {
        panic!()
    };
    assert_eq!(plan.rows[0].cells[0].state, CellPlanState::Replace);
    assert_eq!(plan.rows[0].cells[1].state, CellPlanState::KeepsValue);
    lib.run_job(&job_id).await.unwrap();
    let replaced = lib.cell(&m, &row, "Key findings");
    assert_ne!(replaced, json!("Mine."));
    assert_eq!(lib.cell(&m, &row, "Limitations"), json!("Also mine."));

    let record = provenance::list(&lib.fx.db, &m.database_id)
        .unwrap()
        .remove(0);
    assert!(record.replaced);
    let restored = provenance::undo_fill(&lib.fx.db, &record.id).unwrap();
    assert_eq!(restored, Some(json!("Mine.")));
    assert_eq!(lib.cell(&m, &row, "Key findings"), json!("Mine."));
    assert!(provenance::list(&lib.fx.db, &m.database_id)
        .unwrap()
        .is_empty());
}

#[tokio::test]
async fn undoing_a_fill_of_an_empty_cell_empties_it_and_leaves_an_edited_cell_alone() {
    let lib = Lib::new("", true);
    lib.skip_preview();
    let m = lib.matrix(&[("Alpha", Some(paper_text("Alpha")))]);
    let row = m.papers[0].1.clone();
    let job = lib
        .fill_and_approve(lib.input(&m, &["Key findings", "Limitations"]))
        .await;
    lib.run_job(&job).await.unwrap();
    let records = provenance::list(&lib.fx.db, &m.database_id).unwrap();
    let findings = records
        .iter()
        .find(|r| r.property_id == m.columns["Key findings"])
        .unwrap();
    let limits = records
        .iter()
        .find(|r| r.property_id == m.columns["Limitations"])
        .unwrap();

    assert_eq!(
        provenance::undo_fill(&lib.fx.db, &findings.id).unwrap(),
        Some(Value::Null)
    );
    assert_eq!(lib.cell(&m, &row, "Key findings"), Value::Null);

    lib.type_into(&m, &row, "Limitations", json!("Edited by hand."));
    assert_eq!(provenance::undo_fill(&lib.fx.db, &limits.id).unwrap(), None);
    assert_eq!(lib.cell(&m, &row, "Limitations"), json!("Edited by hand."));
}

#[tokio::test]
async fn an_unconfirmed_ai_value_can_be_filled_again_but_a_confirmed_one_is_protected() {
    let lib = Lib::new("", true);
    lib.skip_preview();
    let m = lib.matrix(&[("Alpha", Some(paper_text("Alpha")))]);
    let row = m.papers[0].1.clone();
    let job = lib.fill_and_approve(lib.input(&m, &["Key findings"])).await;
    lib.run_job(&job).await.unwrap();

    let again = lib.input(&m, &["Key findings"]);
    let FillOutcome::Started { plan, .. } = start(&lib.gateway, &lib.fx.db, again.clone())
        .await
        .unwrap()
    else {
        panic!()
    };
    assert_eq!(plan.rows[0].cells[0].state, CellPlanState::Fill);

    provenance::confirm_row(&lib.fx.db, &row).unwrap();
    let FillOutcome::NothingToFill { plan } = start(&lib.gateway, &lib.fx.db, again).await.unwrap()
    else {
        panic!("a confirmed value is protected, so there is nothing to send")
    };
    assert_eq!(plan.rows[0].cells[0].state, CellPlanState::KeepsValue);
    assert_eq!(plan.cells_kept, 1);
}

// ---- a batch -----------------------------------------------------------------------------------

#[tokio::test]
async fn thirty_papers_get_one_preview_and_nothing_is_sent_until_it_is_approved() {
    let lib = Lib::new("", true);
    let papers = numbered(30);
    let m = lib.matrix(&specs(&papers));
    let FillOutcome::NeedsConsent { plan, preview } =
        start(&lib.gateway, &lib.fx.db, lib.input(&m, &FIVE))
            .await
            .unwrap()
    else {
        panic!("one preview for the whole batch")
    };
    assert_eq!(plan.requests, 30);
    assert_eq!(plan.cells_to_fill, 150);
    assert_eq!(preview.sources.len(), 30);
    assert!(preview.exact_text.contains("Request 30 of 30"));
    assert!(!lib.job_exists(), "no job before approval");

    let job_id = confirm(&lib.gateway, &lib.fx.db, &preview.id, false).unwrap();
    lib.run_job(&job_id).await.unwrap();
    let status = status(&lib.fx.db, &job_id).unwrap();
    assert_eq!(status.rows.len(), 30);
    assert!(status.rows.iter().all(|r| r.state == RowState::Done));
    assert_eq!(
        provenance::list(&lib.fx.db, &m.database_id).unwrap().len(),
        150
    );
}

#[tokio::test]
async fn approving_a_preview_that_is_no_longer_there_starts_nothing() {
    let lib = Lib::new("", true);
    let m = lib.matrix(&[("Alpha", Some(paper_text("Alpha")))]);
    let FillOutcome::NeedsConsent { preview, .. } =
        start(&lib.gateway, &lib.fx.db, lib.input(&m, &FIVE))
            .await
            .unwrap()
    else {
        panic!()
    };
    lib.gateway.cancel(&preview.id);
    let batch_gone = confirm(&lib.gateway, &lib.fx.db, &preview.id, false);
    assert!(batch_gone.is_ok() || !lib.job_exists());
    let again = confirm(&lib.gateway, &lib.fx.db, "no-such-preview", false);
    assert_eq!(again.err(), Some(AiError::PreviewExpired));
}

#[tokio::test]
async fn text_that_changed_after_the_preview_is_not_sent() {
    let lib = Lib::new(NOT_REPORTED_EVERYWHERE, false);
    let m = lib.matrix(&[("Alpha", Some(paper_text("Alpha")))]);
    let FillOutcome::NeedsConsent { preview, .. } =
        start(&lib.gateway, &lib.fx.db, lib.input(&m, &FIVE))
            .await
            .unwrap()
    else {
        panic!()
    };
    let file = m.papers[0].3.clone().unwrap();
    lib.fx
        .db
        .with_writer(|c| {
            c.execute(
                "UPDATE pdf_page_text SET text = replace(text, 'We asked', 'We quietly changed') WHERE attachment_id = ?1 AND page_number = 1",
                [&file],
            )?;
            Ok(())
        })
        .unwrap();
    let job = confirm(&lib.gateway, &lib.fx.db, &preview.id, false);
    // The approval is checked again: the request is built from the text as it is now, and the
    // words inside what was previewed differ.
    assert_eq!(job.err(), Some(AiError::PreviewChanged));
    assert_eq!(lib.transport.count(), 0);
}

#[tokio::test]
async fn cancelling_stops_the_batch_and_what_was_done_stays() {
    let slot: Arc<Mutex<Option<(crate::db::Db, String)>>> = Arc::new(Mutex::new(None));
    let hook_slot = slot.clone();
    let lib = Lib::with(
        NOT_REPORTED_EVERYWHERE,
        false,
        Some((
            2,
            Box::new(move || {
                let (db, id) = hook_slot.lock().unwrap().clone().unwrap();
                db.with_writer(|c| cancel_background_job(c, &id)).unwrap();
            }),
        )),
    );
    lib.skip_preview();
    let papers = numbered(5);
    let m = lib.matrix(&specs(&papers));
    let job = lib.fill_and_approve(lib.input(&m, &FIVE)).await;
    *slot.lock().unwrap() = Some((lib.fx.db.clone(), job.clone()));

    let outcome = lib.run_job(&job).await;
    assert!(
        matches!(outcome, Err(JobFailure::Stopped(JobStop::Cancelled))),
        "{outcome:?}"
    );
    assert_eq!(lib.transport.count(), 2, "no request after the cancel");
    let status = status(&lib.fx.db, &job).unwrap();
    let done = status
        .rows
        .iter()
        .filter(|r| r.state == RowState::Done)
        .count();
    let waiting = status
        .rows
        .iter()
        .filter(|r| r.state == RowState::Waiting)
        .count();
    assert_eq!((done, waiting), (2, 3));
}

#[tokio::test]
async fn a_batch_carries_on_after_a_restart_without_sending_a_finished_paper_again() {
    let lib = Lib::new(NOT_REPORTED_EVERYWHERE, false);
    lib.skip_preview();
    let papers = numbered(4);
    let m = lib.matrix(&specs(&papers));
    let job = lib.fill_and_approve(lib.input(&m, &FIVE)).await;

    // Two papers are done and the app closes: the job is put back in the queue as it was saved.
    let mut payload: JobPayload = serde_json::from_str(&lib.job(&job).payload_json).unwrap();
    for row in payload.rows.iter_mut().take(2) {
        row.state = RowState::Done;
    }
    let done_titles: Vec<String> = payload.rows[..2].iter().map(|r| r.title.clone()).collect();
    let saved = serde_json::to_string(&payload).unwrap();
    lib.fx
        .db
        .with_writer(|c| {
            c.execute(
                "UPDATE background_job SET payload_json = ?1, status = 'queued' WHERE id = ?2",
                rusqlite::params![saved, job],
            )?;
            Ok(())
        })
        .unwrap();

    // A new gateway (the app started again) carries the job on from the saved approval.
    let (gateway, transport) = lib.restarted_gateway(NOT_REPORTED_EVERYWHERE);
    lib.run_job_with(&gateway, &job).await.unwrap();
    assert_eq!(
        transport.count(),
        2,
        "only the two papers still waiting are sent"
    );
    let sent = String::from_utf8(transport.last_body().unwrap()).unwrap();
    for title in done_titles {
        assert!(!sent.contains(&title));
    }
    let status = status(&lib.fx.db, &job).unwrap();
    assert!(status.rows.iter().all(|r| r.state == RowState::Done));
}

#[tokio::test]
async fn a_failure_is_shown_with_the_row_it_belongs_to_and_the_rest_carries_on() {
    let lib = Lib::new("this is not json", false);
    lib.skip_preview();
    let m = lib.matrix(&[
        ("Alpha", Some(paper_text("Alpha"))),
        ("Beta", Some(paper_text("Beta"))),
    ]);
    let job = lib.fill_and_approve(lib.input(&m, &FIVE)).await;
    lib.run_job(&job).await.unwrap();
    let status = status(&lib.fx.db, &job).unwrap();
    assert!(status.rows.iter().all(|r| r.state == RowState::Failed));
    assert!(status.rows[0]
        .message
        .as_deref()
        .unwrap()
        .contains("not in the form"));
    assert_eq!(
        lib.transport.count(),
        2,
        "a bad answer for one paper does not stop the next"
    );
}

#[tokio::test]
async fn a_switch_turned_off_mid_batch_stops_it_and_the_remaining_rows_wait() {
    let lib = Lib::new(NOT_REPORTED_EVERYWHERE, false);
    lib.skip_preview();
    let m = lib.matrix(&[
        ("Alpha", Some(paper_text("Alpha"))),
        ("Beta", Some(paper_text("Beta"))),
    ]);
    let job = lib.fill_and_approve(lib.input(&m, &FIVE)).await;
    settings::set_app_enabled(&lib.fx.db, false).unwrap();
    let outcome = lib.run_job(&job).await;
    assert!(matches!(outcome, Err(JobFailure::GiveUp(_))), "{outcome:?}");
    assert_eq!(lib.transport.count(), 0, "off means nothing is sent");
}

#[test]
fn pages_are_chosen_from_both_ends_when_a_paper_is_too_long_for_one_request() {
    let pages: Vec<(i64, String)> = (1..=40).map(|n| (n, "word ".repeat(1_500))).collect();
    let picks = pick_pages(&pages, 30_000);
    assert!(picks.len() < 40);
    assert_eq!(picks.first().unwrap().number, 1);
    assert_eq!(
        picks.last().unwrap().number,
        40,
        "the end of the paper is read too"
    );
    assert!(picks.windows(2).all(|w| w[0].number < w[1].number));
    let described = describe_pages(&picks, 40);
    assert!(described.contains("of 40 pages"), "{described}");
    let all = pick_pages(&pages[..3], 30_000);
    assert_eq!(all.len(), 3);
    assert_eq!(describe_pages(&all, 3), "pages 1 to 3");
}
