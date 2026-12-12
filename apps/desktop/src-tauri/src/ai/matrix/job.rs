// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The background job that fills a matrix: one request for each paper, in order, on the worker.
//!
//! It runs on the same worker as reading PDFs, so it can be paused and cancelled there, and a
//! restart puts a half-finished fill back in the queue. A fill never sends more than the person
//! approved: every request goes through `AiGateway::send_granted`, which runs every check again
//! and sends only the exact bytes that were previewed.
//!
//! What the job did so far is kept in the job's own record (each row's state and each cell's
//! result), so a restart carries on with the rows that are still waiting and the table can show
//! per-row progress and per-cell failures.

use serde_json::Value;

use rusqlite::OptionalExtension;

use super::answer::{self, Asked, CellAnswer};
use super::provenance::{self, CellPassage, NewProvenance, ProvenanceState, TextQuote};
use super::types::{CellOutcome, CellStatus, RowState};
use super::{build_request, is_empty, JobColumn, JobPayload, RowRequest};
use crate::ai::gateway::{AiGateway, Finished};
use crate::ai::reading::pages::locate;
use crate::ai::retrieval::Passage;
use crate::ai::AiError;
use crate::db::{databases, Db};
use crate::error::AppError;
use crate::models::{now_rfc3339, BackgroundJob, UpdateRowInput};
use crate::queue::background::JobFailure;
use crate::queue::control::JobContext;

/// How much of the page around a quote is kept to find it again.
const CONTEXT_CHARS: usize = 32;

/// The note left in a cell the paper does not answer.
pub const NOT_REPORTED: &str = "Not reported in the paper";

/// Runs a fill on the worker thread.
pub fn run(
    gateway: &AiGateway,
    db: &Db,
    job: &BackgroundJob,
    ctx: &JobContext<'_>,
) -> Result<(), JobFailure> {
    tauri::async_runtime::block_on(run_async(gateway, db, job, ctx))
}

pub async fn run_async(
    gateway: &AiGateway,
    db: &Db,
    job: &BackgroundJob,
    ctx: &JobContext<'_>,
) -> Result<(), JobFailure> {
    let mut payload: JobPayload = serde_json::from_str(&job.payload_json).map_err(|_| {
        JobFailure::GiveUp("This fill could not be read. Start it again.".to_string())
    })?;
    let total = payload
        .rows
        .iter()
        .filter(|r| r.request.is_some())
        .count()
        .max(1);

    for index in 0..payload.rows.len() {
        let waiting = matches!(
            payload.rows[index].state,
            RowState::Waiting | RowState::Failed
        );
        let Some(request) = payload.rows[index].request.clone() else {
            continue;
        };
        let row_id = payload.rows[index].row_id.clone();
        if !waiting {
            continue;
        }
        ctx.checkpoint()?;
        let done = payload
            .rows
            .iter()
            .filter(|r| r.request.is_some() && r.state != RowState::Waiting)
            .count();
        ctx.report(done as f64 / total as f64);

        let outcome = match build_request(db, &payload.workspace_id, &request) {
            Ok(built) => {
                gateway
                    .send_granted(&payload.grant, request.item_index, built)
                    .await
            }
            Err(e) => Err(e),
        };
        let fatal = match outcome {
            Ok(finished) => {
                let row = &mut payload.rows[index];
                match apply(db, &payload.workspace_id, &row_id, &request, finished) {
                    Ok(results) => {
                        row.state = RowState::Done;
                        row.message = None;
                        row.results = results;
                    }
                    Err(e) => {
                        row.state = RowState::Failed;
                        row.message = Some(e.to_string());
                    }
                }
                None
            }
            Err(error) => {
                let row = &mut payload.rows[index];
                match error {
                    AiError::TargetFlagged(_) => {
                        row.state = RowState::Skipped;
                        row.message = Some("Marked No AI".to_string());
                        None
                    }
                    other if stops_everything(&other) => {
                        row.state = RowState::Failed;
                        row.message = Some(other.to_string());
                        Some(other.to_string())
                    }
                    other => {
                        row.state = RowState::Failed;
                        row.message = Some(other.to_string());
                        None
                    }
                }
            }
        };
        save(db, &job.id, &payload)?;
        if let Some(message) = fatal {
            return Err(JobFailure::GiveUp(message));
        }
    }
    Ok(())
}

/// A failure that every later row would meet too: a switch, the plan, the key, the cap.
fn stops_everything(error: &AiError) -> bool {
    !matches!(
        error,
        AiError::Timeout
            | AiError::BadOutput
            | AiError::Refused
            | AiError::Rejected(_)
            | AiError::SourceMissing
            | AiError::PreviewChanged
            | AiError::Invalid(_)
            | AiError::ProviderUnavailable
            | AiError::TargetFlagged(_)
    )
}

fn save(db: &Db, job_id: &str, payload: &JobPayload) -> Result<(), JobFailure> {
    let json = serde_json::to_string(payload)
        .map_err(|_| JobFailure::GiveUp("This fill could not be saved.".to_string()))?;
    db.with_writer(|conn| {
        conn.execute(
            "UPDATE background_job SET payload_json = ?1, updated_at = ?2 WHERE id = ?3",
            rusqlite::params![json, now_rfc3339(), job_id],
        )?;
        Ok(())
    })?;
    Ok(())
}

/// Checks the model's answer against the pages that were sent and writes what passed.
fn apply(
    db: &Db,
    workspace_id: &str,
    row_id: &str,
    request: &RowRequest,
    finished: Finished,
) -> Result<Vec<CellStatus>, AiError> {
    let Finished { result, receipt } = finished;
    let Some(context) = receipt.request.chat else {
        return Err(AiError::Internal);
    };
    let parsed: Value = serde_json::from_str(&result.text).map_err(|_| AiError::BadOutput)?;
    let ids: Vec<Option<String>> = context
        .ids
        .iter()
        .enumerate()
        .map(|(i, id)| receipt.sent.contains(&i).then(|| id.clone()))
        .collect();
    let asked: Vec<Asked<'_>> = request
        .columns
        .iter()
        .map(|c| Asked {
            key: &c.key,
            kind: c.kind,
        })
        .collect();
    let answers = answer::check(&parsed, &asked, &ids);

    let mut statuses = Vec::with_capacity(answers.len());
    for (column, answer) in request.columns.iter().zip(answers) {
        statuses.push(write_cell(
            db,
            workspace_id,
            row_id,
            &context.found,
            column,
            answer,
            &result.model,
        )?);
    }
    Ok(statuses)
}

/// Writes one cell of the answer: the provenance first, then the value, so a failure between the
/// two leaves a record that matches no cell (it shows nothing) and never a value with no marker.
fn write_cell(
    db: &Db,
    workspace_id: &str,
    row_id: &str,
    found: &[Passage],
    column: &JobColumn,
    answer: CellAnswer,
    model: &str,
) -> Result<CellStatus, AiError> {
    let status = |outcome, message: Option<&str>| CellStatus {
        property_id: column.property_id.clone(),
        outcome,
        message: message.map(str::to_string),
    };
    let (current, existing, earlier) = db.with_reader(|conn| {
        let stored: Option<String> = conn
            .query_row(
                "SELECT values_json FROM row WHERE id = ?1 AND deleted_at IS NULL",
                rusqlite::params![row_id],
                |r| r.get(0),
            )
            .optional()?;
        let values: serde_json::Map<String, Value> = stored
            .as_deref()
            .and_then(|v| serde_json::from_str(v).ok())
            .ok_or(AppError::NotFound {
                entity: "row",
                id: row_id.to_string(),
            })?;
        Ok((
            values
                .get(&column.property_id)
                .cloned()
                .unwrap_or(Value::Null),
            provenance::for_cell(conn, row_id, &column.property_id)?,
            provenance::previous_value(conn, row_id, &column.property_id)?,
        ))
    })?;
    // An earlier AI value nobody has confirmed can be filled again; anything else is the person's.
    let own_ai = existing.as_ref().is_some_and(|p| {
        p.state == ProvenanceState::Unconfirmed && provenance::same_value(&p.value, &current)
    });
    let editable = is_empty(&current) || own_ai || column.replace;

    match answer {
        CellAnswer::Rejected(why) => Ok(status(CellOutcome::Failed, Some(why))),
        CellAnswer::NotReported => {
            if !is_empty(&current) {
                return Ok(status(CellOutcome::NotReported, Some("Left as it was")));
            }
            db.with_writer(|conn| {
                provenance::record(
                    conn,
                    &NewProvenance {
                        workspace_id,
                        row_id,
                        property_id: &column.property_id,
                        value: &Value::Null,
                        passages: &[],
                        model,
                        note: Some(NOT_REPORTED),
                        previous: None,
                    },
                )
            })?;
            Ok(status(CellOutcome::NotReported, Some(NOT_REPORTED)))
        }
        CellAnswer::Value {
            value,
            passages,
            quote,
        } => {
            if !editable {
                return Ok(status(
                    CellOutcome::Kept,
                    Some("This cell has a value of its own, so it was left alone"),
                ));
            }
            let cited = cited_passages(found, &passages, quote.as_deref());
            // What "Undo fill" brings back: the value the person chose to replace, or the one an
            // earlier AI fill had itself replaced.
            let previous = if own_ai {
                earlier
            } else if is_empty(&current) {
                None
            } else {
                Some(current)
            };
            db.with_writer(|conn| {
                provenance::record(
                    conn,
                    &NewProvenance {
                        workspace_id,
                        row_id,
                        property_id: &column.property_id,
                        value: &value,
                        passages: &cited,
                        model,
                        note: None,
                        previous: previous.as_ref(),
                    },
                )
            })?;
            let mut values = serde_json::Map::new();
            values.insert(column.property_id.clone(), value);
            databases::update_row(db, row_id, UpdateRowInput { values })?;
            Ok(status(CellOutcome::Filled, None))
        }
    }
}

/// The passages a cell cites. The first cited page the quote is found on gets the quote's anchor
/// and its range; the others are linked by page.
fn cited_passages(found: &[Passage], cited: &[usize], quote: Option<&str>) -> Vec<CellPassage> {
    let mut anchored = false;
    cited
        .iter()
        .filter_map(|&i| found.get(i))
        .map(|passage| {
            let found_here = if anchored {
                None
            } else {
                quote.and_then(|q| anchor_in(&passage.text, q))
            };
            anchored |= found_here.is_some();
            let (start, end, anchor) = match found_here {
                Some((start, end, anchor)) => (start, end, Some(anchor)),
                None => (passage.char_start, passage.char_end, None),
            };
            CellPassage {
                attachment_id: passage.attachment_id.clone().unwrap_or_default(),
                reference_id: passage.reference_id.clone(),
                page: passage.page_number.unwrap_or(0),
                char_start: i64::try_from(start).unwrap_or(0),
                char_end: i64::try_from(end).unwrap_or(0),
                anchor,
            }
        })
        .collect()
}

/// The page, the characters sent and the TextQuote of the words the model quoted, when they are
/// really on the page.
pub(super) fn anchor_in(page: &str, quote: &str) -> Option<(usize, usize, TextQuote)> {
    let (start, end) = locate(page, quote)?;
    let chars: Vec<char> = page.chars().collect();
    let end = end.min(chars.len());
    if start >= end {
        return None;
    }
    let before = start.saturating_sub(CONTEXT_CHARS);
    let after = (end + CONTEXT_CHARS).min(chars.len());
    Some((
        start,
        end,
        TextQuote {
            exact: chars[start..end].iter().collect(),
            prefix: chars[before..start].iter().collect(),
            suffix: chars[end..after].iter().collect(),
        },
    ))
}
