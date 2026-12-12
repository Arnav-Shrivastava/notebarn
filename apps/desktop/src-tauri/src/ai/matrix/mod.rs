// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Filling a literature-review matrix with AI (prompt 6.6).
//!
//! The matrix is an ordinary database whose rows link to papers. "Fill with AI" reads each paper's
//! own PDF text and writes a cell for each chosen column. Every filled cell keeps the passage it
//! came from and shows "AI-generated, check source" until the person confirms it; nothing the
//! person typed is replaced unless they chose Replace for that cell.
//!
//! The steps, in order:
//!
//! 1. the gateway's first three checks, so with AI off nothing at all happens;
//! 2. a plan: for each row, whether it has a paper, whether the paper or its file is marked "No
//!    AI", whether there is PDF text to read, and for each cell whether it is empty;
//! 3. one request per paper that has something to fill, built from page references (the gateway
//!    reads the words itself, after checking the flag);
//! 4. one preview for the whole batch, approved once; the approval is kept with a background job,
//!    so a batch carries on after a restart and each request still goes only if it builds exactly
//!    the bytes that were previewed;
//! 5. the job (`job.rs`) sends the requests one at a time, checks each answer against the pages
//!    that were sent, and writes cells and their provenance.

pub mod answer;
pub mod job;
pub mod provenance;
pub mod types;

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

pub use self::types::*;
use super::chat::{new_ids, source_ref, ChatContext, ChatScope, ScopeType};
use super::exclusion::{self, EntityKind};
use super::features::{MATRIX, MATRIX_MAX_COLUMNS, MATRIX_MAX_PAPERS, MATRIX_PAGE_CHARS};
use super::gateway::{AiGateway, AiRequest, BatchGrant, BatchStarted};
use super::prompts::{self, Task};
use super::reading::pages::PER_PAGE_OVERHEAD;
use super::retrieval::Passage;
use super::AiError;
use crate::db::property_types::PropertyKind;
use crate::db::Db;
use crate::queue::background::enqueue_pdf_job;

/// The background job type.
pub const JOB_TYPE: &str = "matrix_fill";

/// How long a plan waits for the person to approve its preview.
const PLAN_TTL: Duration = Duration::from_secs(10 * 60);

/// What the person asks for.
#[derive(Debug, Clone)]
pub struct FillInput {
    pub workspace_id: String,
    pub database_id: String,
    /// The columns to fill.
    pub property_ids: Vec<String>,
    /// The rows to fill. None means every row.
    pub row_ids: Option<Vec<String>>,
    /// Cells with a value of the person's own that they chose to replace.
    pub replace: Vec<CellRef>,
}

// ---- what a job carries ------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct JobPayload {
    pub workspace_id: String,
    pub database_id: String,
    pub grant: BatchGrant,
    pub rows: Vec<RowJob>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RowJob {
    pub row_id: String,
    pub title: String,
    pub state: RowState,
    pub message: Option<String>,
    pub results: Vec<CellStatus>,
    /// What to send for this row. None for a row nothing is sent for.
    pub request: Option<RowRequest>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RowRequest {
    pub reference_id: String,
    pub attachment_id: String,
    /// Where this request sits in the batch's grant.
    pub item_index: usize,
    pub pages: Vec<PagePick>,
    /// The random ids the model cites the pages by, one for each page.
    pub ids: Vec<String>,
    pub columns: Vec<JobColumn>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PagePick {
    pub number: i64,
    /// How much of the page is sent, in characters.
    pub chars: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct JobColumn {
    /// What the model names the column by in its answer ("c1", "c2", ...).
    pub key: String,
    pub property_id: String,
    pub name: String,
    pub kind: CellKind,
    pub replace: bool,
}

// ---- columns ---------------------------------------------------------------------------------

/// What each known column asks of the paper. Any other text column asks its own name.
fn question_for(name: &str, kind: CellKind) -> String {
    match name.trim().to_lowercase().as_str() {
        "research question" => "What research question, aim or hypothesis does the paper state?",
        "methodology" | "method" | "methods" => {
            "What method does the paper use (design, data collection, analysis)?"
        }
        "sample size" => {
            "How many participants, subjects or items does the study use in total? Give one number only if the paper states it."
        }
        "key findings" | "findings" => "What are the main findings the paper reports?",
        "limitations" => "What limitations does the paper state, or clearly have?",
        _ => {
            return match kind {
                CellKind::Number => format!("{name}? Give one number only if the paper states it."),
                CellKind::Text => format!("{name}?"),
            }
        }
    }
    .to_string()
}

/// The words of a request: the person's columns, each by its key. Built from the stored columns
/// alone so a resumed job asks exactly what the preview showed.
fn question_of(columns: &[JobColumn]) -> String {
    let mut text = String::from("Fill these columns for the paper:");
    for column in columns {
        let kind = if column.kind == CellKind::Number {
            " (a number)"
        } else {
            ""
        };
        text.push_str(&format!(
            "\n[{}] {}{kind}: {}",
            column.key,
            column.name,
            question_for(&column.name, column.kind)
        ));
    }
    text
}

struct Column {
    property_id: String,
    name: String,
    kind: CellKind,
}

/// A column can be filled when it is a plain text or number column the person can edit.
fn fillable(property_type: &str, is_system: bool) -> Option<CellKind> {
    if is_system {
        return None;
    }
    match PropertyKind::parse(property_type).ok()? {
        PropertyKind::Text => Some(CellKind::Text),
        PropertyKind::Number => Some(CellKind::Number),
        _ => None,
    }
}

// ---- the plan ----------------------------------------------------------------------------------

pub(crate) struct Planned {
    pub plan: FillPlan,
    pub rows: Vec<RowJob>,
    pub requests: usize,
}

pub(crate) struct PaperText {
    pub(crate) attachment_id: String,
    pub(crate) pages: Vec<(i64, String)>,
}

/// The PDF with the most text among the paper's files.
pub(crate) fn best_pdf(
    conn: &Connection,
    reference_id: &str,
) -> Result<Option<PaperText>, AiError> {
    let attachment: Option<String> = conn
        .query_row(
            "SELECT a.id FROM attachment a \
             JOIN pdf_page_text t ON t.attachment_id = a.id AND length(trim(t.text)) > 0 \
             WHERE a.reference_id = ?1 AND a.deleted_at IS NULL \
             GROUP BY a.id ORDER BY count(*) DESC, a.created_at, a.id LIMIT 1",
            params![reference_id],
            |r| r.get(0),
        )
        .optional()?;
    let Some(attachment_id) = attachment else {
        return Ok(None);
    };
    let mut statement = conn.prepare(
        "SELECT page_number, text FROM pdf_page_text \
         WHERE attachment_id = ?1 AND length(trim(text)) > 0 ORDER BY page_number",
    )?;
    let pages = statement
        .query_map(params![attachment_id], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<Result<Vec<(i64, String)>, _>>()?;
    Ok(Some(PaperText {
        attachment_id,
        pages,
    }))
}

/// The bytes of the first `MATRIX_PAGE_CHARS` characters of a page, and how many characters that
/// is.
fn sendable(text: &str) -> (usize, usize) {
    let chars = text.chars().count().min(MATRIX_PAGE_CHARS);
    let bytes = text.chars().take(chars).map(char::len_utf8).sum();
    (chars, bytes)
}

/// Chooses the pages of a paper that fit one request. A paper that fits is read whole; a longer one
/// is read from both ends (the aims and methods at the start, the results and limits at the end)
/// and the preview says so.
fn pick_pages(pages: &[(i64, String)], budget: usize) -> Vec<PagePick> {
    let sizes: Vec<(usize, usize)> = pages.iter().map(|(_, text)| sendable(text)).collect();
    let cost = |i: usize| sizes[i].1 + PER_PAGE_OVERHEAD;
    let total: usize = (0..pages.len()).map(cost).sum();
    let mut keep = vec![total <= budget; pages.len()];
    if total > budget {
        let (mut low, mut high, mut room, mut front) = (0usize, pages.len(), budget, true);
        while low < high {
            let index = if front { low } else { high - 1 };
            if cost(index) > room {
                break;
            }
            room -= cost(index);
            keep[index] = true;
            if front {
                low += 1;
            } else {
                high -= 1;
            }
            front = !front;
        }
    }
    pages
        .iter()
        .enumerate()
        .filter(|(i, _)| keep[*i])
        .map(|(i, (number, _))| PagePick {
            number: *number,
            chars: sizes[i].0,
        })
        .collect()
}

/// "pages 1 to 6 and 25 to 30 of 30".
fn describe_pages(picks: &[PagePick], of: usize) -> String {
    let mut runs: Vec<(i64, i64)> = Vec::new();
    for pick in picks {
        match runs.last_mut() {
            Some(run) if run.1 + 1 == pick.number => run.1 = pick.number,
            _ => runs.push((pick.number, pick.number)),
        }
    }
    let parts: Vec<String> = runs
        .iter()
        .map(|(a, b)| {
            if a == b {
                format!("page {a}")
            } else {
                format!("pages {a} to {b}")
            }
        })
        .collect();
    let covered = picks.len();
    if covered == of {
        parts.join(" and ")
    } else {
        format!("{} (of {of} pages)", parts.join(" and "))
    }
}

/// What the request can spend on pages: the feature's limit, less the instructions, the schema,
/// the question and the markers.
fn page_budget(question: &str) -> usize {
    let fixed = prompts::matrix_system(&"0".repeat(32)).len()
        + answer::schema().to_string().len()
        + question.len()
        + 400;
    MATRIX.max_input_bytes.saturating_sub(fixed)
}

fn cell_value(values: &Map<String, Value>, property_id: &str) -> Value {
    values.get(property_id).cloned().unwrap_or(Value::Null)
}

fn is_empty(value: &Value) -> bool {
    provenance::same_value(value, &Value::Null)
}

/// Works out what a fill would do, with nothing sent.
pub(crate) fn plan(db: &Db, input: &FillInput) -> Result<Planned, AiError> {
    if input.property_ids.is_empty() {
        return Err(AiError::Invalid(
            "Choose at least one column to fill.".to_string(),
        ));
    }
    if input.property_ids.len() > MATRIX_MAX_COLUMNS {
        return Err(AiError::Invalid(format!(
            "Fill up to {MATRIX_MAX_COLUMNS} columns at a time."
        )));
    }
    db.with_reader(|conn| Ok(plan_in(conn, input)))?
}

fn plan_in(conn: &Connection, input: &FillInput) -> Result<Planned, AiError> {
    {
        let database_workspace: Option<String> = conn
            .query_row(
                "SELECT workspace_id FROM database WHERE id = ?1 AND deleted_at IS NULL",
                params![input.database_id],
                |r| r.get(0),
            )
            .optional()?;
        if database_workspace.as_deref() != Some(input.workspace_id.as_str()) {
            return Err(AiError::SourceMissing);
        }

        let mut properties = conn.prepare(
            "SELECT id, name, property_type, is_system FROM property \
             WHERE database_id = ?1 AND deleted_at IS NULL ORDER BY position",
        )?;
        let all: Vec<(String, String, String, bool)> = properties
            .query_map(params![input.database_id], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
            })?
            .collect::<Result<_, _>>()?;
        let citation = all
            .iter()
            .find(|(_, _, kind, _)| kind == "citation")
            .map(|(id, ..)| id.clone())
            .ok_or_else(|| {
                AiError::Invalid(
                    "This table has no Reference column that links its rows to papers, so there is nothing to read."
                        .to_string(),
                )
            })?;
        let title = all
            .iter()
            .find(|(_, _, kind, _)| kind == "title")
            .map(|(id, ..)| id.clone());

        let mut columns = Vec::new();
        for property_id in &input.property_ids {
            let (_, name, kind, system) = all
                .iter()
                .find(|(id, ..)| id == property_id)
                .ok_or(AiError::SourceMissing)?;
            let Some(kind) = fillable(kind, *system) else {
                return Err(AiError::Invalid(format!(
                    "\"{name}\" cannot be filled with AI. Choose a text or number column."
                )));
            };
            columns.push(Column {
                property_id: property_id.clone(),
                name: name.clone(),
                kind,
            });
        }

        let mut statement = conn.prepare(
            "SELECT id, values_json FROM row WHERE database_id = ?1 AND deleted_at IS NULL \
             ORDER BY created_at, id",
        )?;
        let mut rows: Vec<(String, Map<String, Value>)> = statement
            .query_map(params![input.database_id], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            })?
            .map(|r| r.map(|(id, values)| (id, serde_json::from_str(&values).unwrap_or_default())))
            .collect::<Result<_, _>>()?;
        if let Some(wanted) = &input.row_ids {
            rows.retain(|(id, _)| wanted.contains(id));
        }
        if rows.len() > MATRIX_MAX_PAPERS {
            return Err(AiError::Invalid(format!(
                "That is more than {MATRIX_MAX_PAPERS} papers. Select fewer rows and fill them in turn."
            )));
        }
        if rows.is_empty() {
            return Err(AiError::Invalid("There are no rows to fill.".to_string()));
        }

        let mut planned_rows = Vec::new();
        let mut jobs = Vec::new();
        let (mut to_fill, mut kept, mut requests) = (0u32, 0u32, 0usize);
        for (row_id, values) in rows {
            let row_title = title
                .as_ref()
                .and_then(|t| values.get(t))
                .and_then(Value::as_str)
                .filter(|t| !t.trim().is_empty())
                .unwrap_or("Untitled")
                .to_string();
            let reference_id = values
                .get(&citation)
                .and_then(Value::as_str)
                .map(str::to_string);

            // Why nothing can be sent for this row, if so.
            let mut blocked: Option<(CellPlanState, &str)> = None;
            let mut paper = None;
            match &reference_id {
                None => blocked = Some((CellPlanState::NoPaper, "Not linked to a paper")),
                Some(reference_id) => {
                    if exclusion::effective(conn, EntityKind::Reference, reference_id)?.is_some() {
                        blocked = Some((CellPlanState::MarkedNoAi, "Marked No AI"));
                    } else {
                        match best_pdf(conn, reference_id)? {
                            None => blocked = Some((CellPlanState::NoPdf, "No PDF to read")),
                            Some(text) => {
                                if exclusion::effective(
                                    conn,
                                    EntityKind::Attachment,
                                    &text.attachment_id,
                                )?
                                .is_some()
                                {
                                    blocked = Some((CellPlanState::MarkedNoAi, "Marked No AI"));
                                } else {
                                    paper = Some(text);
                                }
                            }
                        }
                    }
                }
            }

            let mut cells = Vec::new();
            let mut job_columns = Vec::new();
            for column in &columns {
                let current = cell_value(&values, &column.property_id);
                let state = if let Some((state, _)) = blocked {
                    state
                } else if is_empty(&current) {
                    CellPlanState::Fill
                } else {
                    let own = provenance::for_cell(conn, &row_id, &column.property_id)?
                        .is_some_and(|p| {
                            p.state == provenance::ProvenanceState::Unconfirmed
                                && provenance::same_value(&p.value, &current)
                        });
                    let replace = input
                        .replace
                        .iter()
                        .any(|c| c.row_id == row_id && c.property_id == column.property_id);
                    if own {
                        CellPlanState::Fill
                    } else if replace {
                        CellPlanState::Replace
                    } else {
                        CellPlanState::KeepsValue
                    }
                };
                match state {
                    CellPlanState::Fill | CellPlanState::Replace => {
                        to_fill += 1;
                        job_columns.push(JobColumn {
                            key: format!("c{}", job_columns.len() + 1),
                            property_id: column.property_id.clone(),
                            name: column.name.clone(),
                            kind: column.kind,
                            replace: state == CellPlanState::Replace,
                        });
                    }
                    CellPlanState::KeepsValue => kept += 1,
                    _ => {}
                }
                cells.push(PlannedCell {
                    property_id: column.property_id.clone(),
                    name: column.name.clone(),
                    state,
                });
            }

            let mut pages_text = None;
            let mut request = None;
            if let (Some(paper), Some(reference_id)) = (paper, reference_id) {
                if !job_columns.is_empty() {
                    let budget = page_budget(&question_of(&job_columns));
                    let picks = pick_pages(&paper.pages, budget);
                    pages_text = Some(describe_pages(&picks, paper.pages.len()));
                    request = Some(RowRequest {
                        reference_id,
                        attachment_id: paper.attachment_id,
                        item_index: requests,
                        ids: new_ids(picks.len()),
                        pages: picks,
                        columns: job_columns,
                    });
                    requests += 1;
                }
            }
            let (state, message) = match (&request, blocked) {
                (Some(_), _) => (RowState::Waiting, None),
                (None, Some((_, why))) => (RowState::Skipped, Some(why.to_string())),
                (None, None) => (
                    RowState::Skipped,
                    Some("Every chosen cell already has a value".to_string()),
                ),
            };
            planned_rows.push(PlannedRow {
                row_id: row_id.clone(),
                title: row_title.clone(),
                pages: pages_text,
                cells,
            });
            jobs.push(RowJob {
                row_id,
                title: row_title,
                state,
                message,
                results: Vec::new(),
                request,
            });
        }
        Ok(Planned {
            plan: FillPlan {
                database_id: input.database_id.clone(),
                rows: planned_rows,
                requests: u32::try_from(requests).unwrap_or(u32::MAX),
                cells_to_fill: to_fill,
                cells_kept: kept,
            },
            rows: jobs,
            requests,
        })
    }
}

/// The request for one row: its pages as references (the gateway reads the words after checking
/// the "No AI" flag) and the question that names the columns.
pub(crate) fn build_request(
    db: &Db,
    workspace_id: &str,
    row: &RowRequest,
) -> Result<AiRequest, AiError> {
    let found = db.with_reader(|conn| Ok(load_found(conn, row)))??;
    let question = question_of(&row.columns);
    let words = format!(
        "Fill {} column{} of the literature-review table from this paper.",
        row.columns.len(),
        if row.columns.len() == 1 { "" } else { "s" }
    );
    let offered: Vec<usize> = (0..found.len()).collect();
    Ok(AiRequest {
        collect: None,
        workspace_id: workspace_id.to_string(),
        feature: &MATRIX,
        target: Some((EntityKind::Reference, row.reference_id.clone())),
        sources: found.iter().map(source_ref).collect(),
        words,
        chat: Some(ChatContext {
            task: Task::Matrix,
            part: None,
            thread_id: None,
            scope: ChatScope {
                scope_type: ScopeType::Paper,
                scope_id: Some(row.reference_id.clone()),
            },
            question,
            ids: row.ids.clone(),
            offered,
            found,
        }),
    })
}

/// The pages of a request as they are in the library now, cut as they were when it was planned.
pub(crate) fn load_found(conn: &Connection, row: &RowRequest) -> Result<Vec<Passage>, AiError> {
    {
        let mut found = Vec::with_capacity(row.pages.len());
        for pick in &row.pages {
            let text: Option<String> = conn
                .query_row(
                    "SELECT text FROM pdf_page_text WHERE attachment_id = ?1 AND page_number = ?2",
                    params![row.attachment_id, pick.number],
                    |r| r.get(0),
                )
                .optional()?;
            let text = text.ok_or(AiError::SourceMissing)?;
            let take = text.chars().count().min(pick.chars);
            found.push(Passage {
                source_type: "pdf_pages".to_string(),
                source_id: row.attachment_id.clone(),
                reference_id: Some(row.reference_id.clone()),
                attachment_id: Some(row.attachment_id.clone()),
                page_number: Some(pick.number),
                char_start: 0,
                char_end: take,
                text: text.chars().take(take).collect(),
                score: 1.0,
            });
        }
        Ok(found)
    }
}

// ---- starting and approving ---------------------------------------------------------------------

struct PendingFill {
    database_id: String,
    workspace_id: String,
    rows: Vec<RowJob>,
    created: Instant,
}

static PENDING: Mutex<Option<HashMap<String, PendingFill>>> = Mutex::new(None);

fn with_pending<R>(f: impl FnOnce(&mut HashMap<String, PendingFill>) -> R) -> R {
    let mut guard = PENDING
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let map = guard.get_or_insert_with(HashMap::new);
    let now = Instant::now();
    map.retain(|_, p| now.duration_since(p.created) < PLAN_TTL);
    f(map)
}

/// Starts a fill: plans it, and either asks for approval (one preview for the whole batch) or, when
/// the workspace chose "Don't ask again", starts the job.
pub async fn start(gateway: &AiGateway, db: &Db, input: FillInput) -> Result<FillOutcome, AiError> {
    gateway.check_available(&input.workspace_id)?;
    let planned = plan(db, &input)?;
    if planned.requests == 0 {
        return Ok(FillOutcome::NothingToFill { plan: planned.plan });
    }
    let mut requests = Vec::with_capacity(planned.requests);
    for row in &planned.rows {
        if let Some(request) = &row.request {
            requests.push(build_request(db, &input.workspace_id, request)?);
        }
    }
    let words = format!(
        "Fill {} cell{} of a literature-review table, reading {} paper{}. One request is sent for each paper.",
        planned.plan.cells_to_fill,
        if planned.plan.cells_to_fill == 1 { "" } else { "s" },
        planned.requests,
        if planned.requests == 1 { "" } else { "s" },
    );
    match gateway.start_batch(requests, words).await? {
        BatchStarted::Granted(grant) => {
            let job_id = enqueue(
                db,
                &input.workspace_id,
                &input.database_id,
                grant,
                planned.rows,
            )?;
            Ok(FillOutcome::Started {
                plan: planned.plan,
                job_id,
            })
        }
        BatchStarted::NeedsConsent(preview) => {
            let id = preview.id.clone();
            with_pending(|map| {
                map.insert(
                    id,
                    PendingFill {
                        database_id: input.database_id.clone(),
                        workspace_id: input.workspace_id.clone(),
                        rows: planned.rows,
                        created: Instant::now(),
                    },
                );
            });
            Ok(FillOutcome::NeedsConsent {
                plan: planned.plan,
                preview,
            })
        }
    }
}

/// The person approved the batch preview: the job starts. Returns the job's id.
pub fn confirm(
    gateway: &AiGateway,
    db: &Db,
    preview_id: &str,
    dont_ask_again: bool,
) -> Result<String, AiError> {
    let pending = with_pending(|map| map.remove(preview_id)).ok_or(AiError::PreviewExpired)?;
    let (grant, _) = gateway.confirm_batch(preview_id, dont_ask_again)?;
    enqueue(
        db,
        &pending.workspace_id,
        &pending.database_id,
        grant,
        pending.rows,
    )
}

fn enqueue(
    db: &Db,
    workspace_id: &str,
    database_id: &str,
    grant: BatchGrant,
    rows: Vec<RowJob>,
) -> Result<String, AiError> {
    let payload = JobPayload {
        workspace_id: workspace_id.to_string(),
        database_id: database_id.to_string(),
        grant,
        rows,
    };
    let json = serde_json::to_string(&payload).map_err(|_| AiError::Internal)?;
    let job = db
        .with_writer(|conn| enqueue_pdf_job(conn, workspace_id, JOB_TYPE, database_id, 5, &json))?;
    Ok(job.id)
}

/// How a fill is going: the job's state and each row's result.
pub fn status(db: &Db, job_id: &str) -> Result<FillStatus, AiError> {
    let job = db.with_reader(|conn| crate::queue::background::get_background_job(conn, job_id))?;
    if job.job_type != JOB_TYPE {
        return Err(AiError::SourceMissing);
    }
    let payload: JobPayload =
        serde_json::from_str(&job.payload_json).map_err(|_| AiError::Internal)?;
    Ok(FillStatus {
        job_id: job.id,
        database_id: payload.database_id,
        state: job.status,
        progress: job.progress,
        rows: payload
            .rows
            .into_iter()
            .map(|row| RowStatus {
                row_id: row.row_id,
                title: row.title,
                state: row.state,
                message: row.message,
                cells: row.results,
            })
            .collect(),
        message: job.error_message,
    })
}

#[cfg(test)]
mod tests;
