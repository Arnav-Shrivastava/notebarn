// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The background job that runs the agent: plan, search, rank, write rows, one step at a time on
//! the worker.
//!
//! It shares the worker with reading PDFs and filling matrices, so it can be paused and cancelled
//! there, and a restart puts an unfinished run back in the queue. What it did so far is kept in the
//! job's own record after every step, and rows are written in whole batches together with that
//! record in one transaction, so a restart carries on from the first step not done and never
//! leaves a half-written batch. Every AI request goes through `AiGateway::send_run`, which runs the
//! gateway's checks again first.

use std::collections::HashSet;

use rusqlite::{params, Connection};
use serde_json::Value;

use super::answer::{self, Action};
use super::prompt::{CandidateText, CollectContext, Step};
use super::types::RunState;
use super::{plan_request, JobPayload};
use crate::ai::chat::new_ids;
use crate::ai::features::{COLLECT, COLLECT_LIMITS};
use crate::ai::gateway::{AiGateway, AiRequest, Finished};
use crate::ai::AiError;
use crate::db::Db;
use crate::error::AppError;
use crate::models::{now_rfc3339, BackgroundJob};
use crate::queue::background::JobFailure;
use crate::queue::control::{JobContext, JobStop};
use crate::resolvers::search::{self, Candidate, SearchError};
use crate::resolvers::transport::Transport;
use crate::resolvers::types::ResolverSettings;

/// Why the run left its steps early.
enum Halt {
    /// The person cancelled, or the app is closing.
    Stopped(JobStop),
    /// The run cannot go on and says why. Nothing more is tried.
    Failed(String),
    /// A local failure that may go away on the next try.
    Retry(AppError),
    /// The run ends here with what it has: a limit was reached, or there was nothing to rank.
    Ended(RunState, String),
}

impl From<JobStop> for Halt {
    fn from(stop: JobStop) -> Self {
        Self::Stopped(stop)
    }
}

impl From<AppError> for Halt {
    fn from(error: AppError) -> Self {
        Self::Retry(error)
    }
}

/// Runs a run on the worker thread, with the real OpenAlex transport.
pub fn run(
    gateway: &AiGateway,
    db: &Db,
    job: &BackgroundJob,
    ctx: &JobContext<'_>,
) -> Result<(), JobFailure> {
    let settings = crate::db::settings::get_resolver_settings(db).unwrap_or_default();
    let transport = crate::resolvers::transport::ReqwestTransport::new(
        &settings.contact_email,
        settings.timeout_seconds,
    );
    tauri::async_runtime::block_on(run_async(gateway, &transport, &settings, db, job, ctx))
}

pub async fn run_async(
    gateway: &AiGateway,
    transport: &dyn Transport,
    settings: &ResolverSettings,
    db: &Db,
    job: &BackgroundJob,
    ctx: &JobContext<'_>,
) -> Result<(), JobFailure> {
    let mut payload: JobPayload = serde_json::from_str(&job.payload_json)
        .map_err(|_| JobFailure::GiveUp("This run could not be read. Start it again.".into()))?;
    let run_id = payload.run_id.clone();
    let outcome = drive(gateway, transport, settings, db, job, ctx, &mut payload).await;
    match outcome {
        Ok(()) => {
            let note = payload.note.clone();
            finish(db, &run_id, RunState::Done, note.as_deref())?;
            ctx.report(1.0);
            Ok(())
        }
        Err(Halt::Ended(state, note)) => {
            finish(db, &run_id, state, Some(&note))?;
            Ok(())
        }
        Err(Halt::Stopped(JobStop::Cancelled)) => {
            finish(
                db,
                &run_id,
                RunState::Cancelled,
                Some("You stopped this run. What it had found is kept."),
            )?;
            Err(JobFailure::Stopped(JobStop::Cancelled))
        }
        Err(Halt::Stopped(JobStop::Shutdown)) => Err(JobFailure::Stopped(JobStop::Shutdown)),
        Err(Halt::Failed(message)) => {
            finish(db, &run_id, RunState::Failed, Some(&message))?;
            Err(JobFailure::GiveUp(message))
        }
        Err(Halt::Retry(error)) => Err(JobFailure::Failed(error)),
    }
}

async fn drive(
    gateway: &AiGateway,
    transport: &dyn Transport,
    settings: &ResolverSettings,
    db: &Db,
    job: &BackgroundJob,
    ctx: &JobContext<'_>,
    p: &mut JobPayload,
) -> Result<(), Halt> {
    plan(gateway, db, job, ctx, p).await?;
    search(transport, settings, db, job, ctx, p).await?;
    rank(gateway, db, job, ctx, p).await
}

fn progress(p: &JobPayload) -> f64 {
    f64::from(p.steps) / f64::from(COLLECT_LIMITS.max_steps)
}

/// Step 1: the AI turns the person's words into searches.
async fn plan(
    gateway: &AiGateway,
    db: &Db,
    job: &BackgroundJob,
    ctx: &JobContext<'_>,
    p: &mut JobPayload,
) -> Result<(), Halt> {
    if p.planned {
        return Ok(());
    }
    ctx.checkpoint()?;
    ctx.report(progress(p));
    let request = plan_request(&p.workspace_id, &p.prompt, &p.seed_reference_ids);
    let finished = send(gateway, p, request).await?;
    note_usage(p, &finished);
    p.ai_requests += 1;
    p.steps += 1;
    let parsed: Value = serde_json::from_str(&finished.result.text)
        .map_err(|_| Halt::Failed(AiError::BadOutput.to_string()))?;
    let checked = answer::check_plan(&parsed, &p.prompt);
    if checked.refused > 0 {
        log::warn!(
            "Collect run {}: {} planned actions were refused",
            p.run_id,
            checked.refused
        );
    }
    if checked.actions.is_empty() {
        p.planned = true;
        save(db, &job.id, p)?;
        return Err(Halt::Failed(
            "The AI did not suggest any searches Notebarn could run. Try rewording your request."
                .to_string(),
        ));
    }
    p.found = vec![Vec::new(); checked.actions.len()];
    p.actions = checked.actions;
    p.planned = true;
    save(db, &job.id, p)?;
    over_budget(p)
}

/// Step 2: the app runs the planned searches. These two tools are the only ones there are; each
/// only reads from OpenAlex.
async fn search(
    transport: &dyn Transport,
    settings: &ResolverSettings,
    db: &Db,
    job: &BackgroundJob,
    ctx: &JobContext<'_>,
    p: &mut JobPayload,
) -> Result<(), Halt> {
    if p.searched {
        return Ok(());
    }
    for index in 0..p.actions.len() {
        if p.actions[index].done {
            continue;
        }
        ctx.checkpoint()?;
        ctx.report(progress(p));
        if p.steps >= COLLECT_LIMITS.max_steps {
            return Err(Halt::Ended(
                RunState::Stopped,
                "The run reached its limit of steps, so it stopped. What it found is kept."
                    .to_string(),
            ));
        }
        let action = p.actions[index].clone();
        match run_tool(transport, settings, &action).await {
            Ok(found) => p.found[index] = found,
            Err(SearchError::DailyLimit) => {
                p.note = Some(SearchError::DailyLimit.to_string());
                break;
            }
            Err(SearchError::Disabled) => {
                return Err(Halt::Failed(SearchError::Disabled.to_string()));
            }
            // A search that could not be made is skipped; the others still run.
            Err(_) => {
                log::warn!("Collect run {}: a search could not be made", p.run_id);
            }
        }
        p.actions[index].done = true;
        p.steps += 1;
        save(db, &job.id, p)?;
    }
    p.to_rank = merge(&p.found, COLLECT_LIMITS.max_candidates);
    p.searched = true;
    save(db, &job.id, p)?;
    if p.to_rank.is_empty() {
        let note = p.note.clone().unwrap_or_else(|| {
            "OpenAlex found nothing for these searches. Try describing what you want differently."
                .to_string()
        });
        return Err(Halt::Ended(RunState::Done, note));
    }
    Ok(())
}

/// Runs one tool. Only the two on the allow-list exist; anything else is refused here too, in case
/// a plan was ever built another way.
async fn run_tool(
    transport: &dyn Transport,
    settings: &ResolverSettings,
    action: &Action,
) -> Result<Vec<Candidate>, SearchError> {
    match action.tool.as_str() {
        "search_works" if crate::ai::safety::is_allowed_tool("search_works") => {
            search::search_works(
                transport,
                settings,
                &action.argument,
                COLLECT_LIMITS.results_per_search,
            )
            .await
        }
        "lookup_doi" if crate::ai::safety::is_allowed_tool("lookup_doi") => {
            Ok(search::lookup_doi(transport, settings, &action.argument)
                .await?
                .into_iter()
                .collect())
        }
        _ => Ok(Vec::new()),
    }
}

/// The candidates of all searches, one from each in turn, without repeats, up to `limit`.
fn merge(found: &[Vec<Candidate>], limit: usize) -> Vec<Candidate> {
    let mut seen_ids = HashSet::new();
    let mut seen_dois = HashSet::new();
    let mut merged = Vec::new();
    let longest = found.iter().map(Vec::len).max().unwrap_or(0);
    for position in 0..longest {
        for list in found {
            let Some(candidate) = list.get(position) else {
                continue;
            };
            let new_doi = candidate
                .doi
                .as_ref()
                .is_none_or(|doi| seen_dois.insert(doi.clone()));
            if seen_ids.insert(candidate.openalex_id.clone()) && new_doi {
                merged.push(candidate.clone());
            }
            if merged.len() == limit {
                return merged;
            }
        }
    }
    merged
}

/// Step 3: the AI ranks the candidates in batches and the ranked ones are written as rows.
async fn rank(
    gateway: &AiGateway,
    db: &Db,
    job: &BackgroundJob,
    ctx: &JobContext<'_>,
    p: &mut JobPayload,
) -> Result<(), Halt> {
    let batch_size = COLLECT_LIMITS.rank_batch;
    let batches = p.to_rank.len().div_ceil(batch_size);
    while p.batches_done < batches {
        ctx.checkpoint()?;
        ctx.report(progress(p));
        if p.ai_requests >= COLLECT_LIMITS.max_ai_requests || p.steps >= COLLECT_LIMITS.max_steps {
            return Err(Halt::Ended(
                RunState::Stopped,
                "The run reached its limit of AI requests, so it stopped. What it found is kept."
                    .to_string(),
            ));
        }
        let start = p.batches_done * batch_size;
        let batch: Vec<Candidate> =
            p.to_rank[start..(start + batch_size).min(p.to_rank.len())].to_vec();
        let ids = new_ids(batch.len());
        let request = AiRequest {
            workspace_id: p.workspace_id.clone(),
            feature: &COLLECT,
            target: None,
            sources: Vec::new(),
            words: "Rank candidate papers".to_string(),
            chat: None,
            collect: Some(CollectContext {
                step: Step::Rank,
                request: p.prompt.clone(),
                candidates: batch
                    .iter()
                    .zip(&ids)
                    .map(|(c, id)| CandidateText {
                        id: id.clone(),
                        title: c.title.clone(),
                        authors: c.authors.clone(),
                        year: c.year,
                        venue: c.venue.clone(),
                        abstract_text: c.abstract_text.clone(),
                    })
                    .collect(),
            }),
        };
        let finished = send(gateway, p, request).await?;
        note_usage(p, &finished);
        p.ai_requests += 1;
        p.steps += 1;
        let parsed: Value = serde_json::from_str(&finished.result.text)
            .map_err(|_| Halt::Failed(AiError::BadOutput.to_string()))?;
        let checked = answer::check_ranking(&parsed, &ids);
        if checked.refused > 0 {
            log::warn!(
                "Collect run {}: {} ranked entries were refused",
                p.run_id,
                checked.refused
            );
        }
        let rows: Vec<_> = checked
            .ranked
            .into_iter()
            .map(|r| (batch[r.index].clone(), r))
            .collect();
        p.batches_done += 1;
        p.staged += u32::try_from(rows.len()).unwrap_or(0);
        commit_batch(db, job, p, &rows)?;
        over_budget(p)?;
    }
    Ok(())
}

/// Sends one request of the run. A failure ends the run with the reason, in words for the person.
async fn send(gateway: &AiGateway, p: &JobPayload, request: AiRequest) -> Result<Finished, Halt> {
    gateway
        .send_run(&p.grant, p.ai_requests, request)
        .await
        .map_err(|error| Halt::Failed(error.to_string()))
}

fn note_usage(p: &mut JobPayload, finished: &Finished) {
    p.input_tokens += finished.result.input_tokens;
    p.output_tokens += finished.result.output_tokens;
    p.model.clone_from(&finished.result.model);
}

/// Stops the run when it has used the tokens it is allowed. What is staged stays.
fn over_budget(p: &JobPayload) -> Result<(), Halt> {
    if p.input_tokens > COLLECT_LIMITS.max_input_tokens
        || p.output_tokens > COLLECT_LIMITS.max_output_tokens
    {
        return Err(Halt::Ended(
            RunState::Stopped,
            "The run reached its limit of AI use, so it stopped. What it found is kept."
                .to_string(),
        ));
    }
    Ok(())
}

// ---- keeping the record -----------------------------------------------------------------------

/// Writes the job's payload and the run's counters. Callers decide the transaction.
fn persist(conn: &Connection, job_id: &str, p: &JobPayload) -> Result<(), AppError> {
    let json = serde_json::to_string(p).map_err(|e| AppError::Internal(e.to_string()))?;
    let now = now_rfc3339();
    conn.execute(
        "UPDATE background_job SET payload_json = ?1, updated_at = ?2 WHERE id = ?3",
        params![json, now, job_id],
    )?;
    let queries =
        serde_json::to_string(&p.actions).map_err(|e| AppError::Internal(e.to_string()))?;
    // Before the searches end this counts what they returned; after, the candidates kept.
    let found: usize = if p.searched {
        p.to_rank.len()
    } else {
        p.found.iter().map(Vec::len).sum()
    };
    conn.execute(
        "UPDATE collect_run SET steps_done = ?1, queries_json = ?2, ai_requests = ?3, \
         input_tokens = ?4, output_tokens = ?5, candidates_found = ?6, updated_at = ?7 \
         WHERE id = ?8",
        params![
            p.steps,
            queries,
            p.ai_requests,
            i64::try_from(p.input_tokens).unwrap_or(i64::MAX),
            i64::try_from(p.output_tokens).unwrap_or(i64::MAX),
            i64::try_from(found).unwrap_or(i64::MAX),
            now,
            p.run_id
        ],
    )?;
    Ok(())
}

fn save(db: &Db, job_id: &str, p: &JobPayload) -> Result<(), AppError> {
    db.with_writer(|conn| persist(conn, job_id, p))
}

/// Writes a ranked batch as rows and records the run's progress in one transaction, so a restart
/// sees either both or neither.
fn commit_batch(
    db: &Db,
    job: &BackgroundJob,
    p: &JobPayload,
    rows: &[(Candidate, answer::Ranked)],
) -> Result<(), AppError> {
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        super::staging::stage_batch(&tx, &p.workspace_id, &p.database_id, rows, &p.model)?;
        persist(&tx, &job.id, p)?;
        tx.commit()?;
        Ok(())
    })
}

fn finish(db: &Db, run_id: &str, state: RunState, note: Option<&str>) -> Result<(), AppError> {
    db.with_writer(|conn| {
        conn.execute(
            "UPDATE collect_run SET state = ?1, note = ?2, updated_at = ?3 WHERE id = ?4",
            params![state.as_str(), note, now_rfc3339(), run_id],
        )?;
        Ok(())
    })
}
