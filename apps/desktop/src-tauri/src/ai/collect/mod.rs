// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The find-and-collect agent (prompt 6.8): from a prompt such as "recent randomised trials on X in
//! adolescents" it searches OpenAlex and proposes papers in a candidates database. Nothing enters
//! the library until the person adds it.
//!
//! The agent is a short fixed sequence, not a loop the model steers:
//!
//! 1. one AI request turns the person's words into a few searches (the plan);
//! 2. the app runs them. The only tools are `search_works` and `lookup_doi`, both read-only
//!    requests to OpenAlex, and a tool the model names that is not on that list is never run;
//! 3. up to three AI requests rank what was found and write a one-line reason for each, from the
//!    details OpenAlex returned and nothing else;
//! 4. the ranked candidates are written to the candidates database in whole batches.
//!
//! One preview, before the run, shows the exact first request and says what the others carry. It
//! covers the run only up to the limits in `features::COLLECT_LIMITS`, which the run enforces.
//! Everything from OpenAlex is treated as data: it is cleaned, placed between random markers,
//! and cannot name a tool, add an item or change the run.

pub mod answer;
pub mod job;
pub mod prompt;
pub mod staging;
pub mod types;

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

pub use self::prompt::{CandidateText, CollectContext, Step};
pub use self::types::*;
use super::features::{COLLECT, COLLECT_LIMITS, COLLECT_MAX_SEEDS, COLLECT_PROMPT_CHARS};
use super::gateway::{AiGateway, AiRequest, PreviewSource, RunGrant, RunStarted};
use super::sources::SourceRef;
use super::AiError;
use crate::db::Db;
use crate::models::{generate_hlc, generate_uuidv7, now_rfc3339};
use crate::queue::background::enqueue_pdf_job;
use crate::resolvers::search::Candidate;

/// The background job type.
pub const JOB_TYPE: &str = "collect_run";

/// How long a preview waits for the person.
const PENDING_TTL: Duration = Duration::from_secs(10 * 60);

/// What the person asks for.
#[derive(Debug, Clone)]
pub struct StartInput {
    pub workspace_id: String,
    pub prompt: String,
    /// Papers of the library the agent may read the titles and abstracts of, to find similar ones.
    pub seed_reference_ids: Vec<String>,
}

// ---- what a job carries ------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct JobPayload {
    pub workspace_id: String,
    pub run_id: String,
    pub database_id: String,
    pub prompt: String,
    pub seed_reference_ids: Vec<String>,
    pub grant: RunGrant,
    /// The plan has been made and its actions are in `actions`.
    pub planned: bool,
    pub actions: Vec<answer::Action>,
    /// What each action found, in the order of `actions` (empty until it has run).
    pub found: Vec<Vec<Candidate>>,
    /// The searches are over and `to_rank` holds the candidates to rank.
    pub searched: bool,
    pub to_rank: Vec<Candidate>,
    /// Ranking requests whose rows are written.
    pub batches_done: usize,
    pub ai_requests: u32,
    pub steps: u32,
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub staged: u32,
    pub model: String,
    /// Why the searches ended early (OpenAlex refused more for the day), kept for the last note.
    #[serde(default)]
    pub note: Option<String>,
}

// ---- starting and approving --------------------------------------------------------------------

struct Pending {
    input: StartInput,
    created: Instant,
}

static PENDING: Mutex<Option<HashMap<String, Pending>>> = Mutex::new(None);

fn with_pending<R>(f: impl FnOnce(&mut HashMap<String, Pending>) -> R) -> R {
    let mut guard = PENDING
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let map = guard.get_or_insert_with(HashMap::new);
    let now = Instant::now();
    map.retain(|_, p| now.duration_since(p.created) < PENDING_TTL);
    f(map)
}

fn check_input(db: &Db, input: &StartInput) -> Result<String, AiError> {
    let prompt = input
        .prompt
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    if prompt.is_empty() {
        return Err(AiError::Invalid(
            "Type what you are looking for first.".to_string(),
        ));
    }
    if prompt.chars().count() > COLLECT_PROMPT_CHARS {
        return Err(AiError::Invalid(format!(
            "That request is too long. Keep it under {COLLECT_PROMPT_CHARS} characters."
        )));
    }
    if input.seed_reference_ids.len() > COLLECT_MAX_SEEDS {
        return Err(AiError::Invalid(format!(
            "Choose at most {COLLECT_MAX_SEEDS} papers to start from."
        )));
    }
    db.with_reader(|conn| {
        for id in &input.seed_reference_ids {
            let exists = conn
                .prepare(
                    "SELECT 1 FROM reference WHERE id = ?1 AND workspace_id = ?2 \
                     AND deleted_at IS NULL",
                )?
                .exists(params![id, input.workspace_id])?;
            if !exists {
                return Ok(Err(AiError::SourceMissing));
            }
        }
        Ok(Ok(()))
    })??;
    Ok(prompt)
}

/// The planning request: the person's words and the seed papers they chose.
pub(crate) fn plan_request(workspace_id: &str, prompt: &str, seeds: &[String]) -> AiRequest {
    AiRequest {
        workspace_id: workspace_id.to_string(),
        feature: &COLLECT,
        target: None,
        sources: seeds
            .iter()
            .map(|id| SourceRef::Reference { id: id.clone() })
            .collect(),
        words: "Plan searches of OpenAlex".to_string(),
        chat: None,
        collect: Some(CollectContext {
            step: Step::Plan,
            request: prompt.to_string(),
            candidates: Vec::new(),
        }),
    }
}

/// What the later requests carry, for the preview. They cannot be shown in full because they are
/// built from search results that do not exist yet.
fn later_requests_note() -> (String, Vec<PreviewSource>) {
    let ranking_requests = COLLECT_LIMITS.max_ai_requests.saturating_sub(1);
    let note = format!(
        "Later requests (at most {ranking_requests}) are built from the search results when the run \
         reaches them. Each carries your request above and up to {} candidates at a time, with the \
         title, year, authors, journal and the start of the abstract that OpenAlex returned for \
         each. They carry nothing from your library.",
        COLLECT_LIMITS.rank_batch
    );
    let sources = vec![PreviewSource {
        kind: "OpenAlex results".to_string(),
        title: "Titles, authors, years, journals and abstracts of up to ".to_string()
            + &COLLECT_LIMITS.max_candidates.to_string()
            + " candidates",
        detail: Some(format!(
            "sent in at most {ranking_requests} ranking request{}",
            if ranking_requests == 1 { "" } else { "s" }
        )),
        characters: u32::try_from(
            COLLECT_LIMITS.max_candidates * (super::features::COLLECT_ABSTRACT_CHARS + 300),
        )
        .unwrap_or(u32::MAX),
    }];
    (note, sources)
}

fn describe(prompt: &str, seeds: usize) -> String {
    let short: String = prompt.chars().take(120).collect();
    let seed_note = match seeds {
        0 => String::new(),
        1 => ", starting from 1 paper of your library".to_string(),
        n => format!(", starting from {n} papers of your library"),
    };
    format!(
        "Find papers for \"{short}\"{seed_note}. The run makes at most {} AI requests and {} \
         searches, and proposes papers in a table. Nothing is added to your library until you add it.",
        COLLECT_LIMITS.max_ai_requests, COLLECT_LIMITS.max_actions
    )
}

/// Starts a run: checks the request, and either asks for approval (one preview for the whole run)
/// or, when the workspace chose "Don't ask again", starts it.
pub async fn start(
    gateway: &AiGateway,
    db: &Db,
    input: StartInput,
) -> Result<CollectOutcome, AiError> {
    gateway.check_available(&input.workspace_id)?;
    let prompt = check_input(db, &input)?;
    let request = plan_request(&input.workspace_id, &prompt, &input.seed_reference_ids);
    let (note, extra) = later_requests_note();
    let words = describe(&prompt, input.seed_reference_ids.len());
    let input = StartInput { prompt, ..input };
    match gateway
        .start_run(request, COLLECT_LIMITS.max_ai_requests, words, note, extra)
        .await?
    {
        RunStarted::Granted(grant) => Ok(CollectOutcome::Started {
            run: begin(db, &input, grant)?,
        }),
        RunStarted::NeedsConsent(preview) => {
            let id = preview.id.clone();
            with_pending(|map| {
                map.insert(
                    id,
                    Pending {
                        input,
                        created: Instant::now(),
                    },
                );
            });
            Ok(CollectOutcome::NeedsConsent {
                preview,
                limits: answer::limits(),
            })
        }
    }
}

/// The person approved the preview: the run starts.
pub fn confirm(
    gateway: &AiGateway,
    db: &Db,
    preview_id: &str,
    dont_ask_again: bool,
) -> Result<CollectStarted, AiError> {
    let pending = with_pending(|map| map.remove(preview_id)).ok_or(AiError::PreviewExpired)?;
    let grant = gateway.confirm_run(preview_id, dont_ask_again)?;
    begin(db, &pending.input, grant)
}

/// Makes the candidates database, the run's record and its background job.
fn begin(db: &Db, input: &StartInput, grant: RunGrant) -> Result<CollectStarted, AiError> {
    let database_id = staging::create_database(db, &input.workspace_id, &input.prompt)?;
    let run_id = generate_uuidv7();
    let payload = JobPayload {
        workspace_id: input.workspace_id.clone(),
        run_id: run_id.clone(),
        database_id: database_id.clone(),
        prompt: input.prompt.clone(),
        seed_reference_ids: input.seed_reference_ids.clone(),
        grant,
        planned: false,
        actions: Vec::new(),
        found: Vec::new(),
        searched: false,
        to_rank: Vec::new(),
        batches_done: 0,
        ai_requests: 0,
        steps: 0,
        input_tokens: 0,
        output_tokens: 0,
        staged: 0,
        model: String::new(),
        note: None,
    };
    let json = serde_json::to_string(&payload).map_err(|_| AiError::Internal)?;
    let job_id = db.with_writer(|conn| {
        let now = now_rfc3339();
        conn.execute(
            "INSERT INTO collect_run (id, workspace_id, prompt, database_id, created_at, \
             updated_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6)",
            params![
                run_id,
                input.workspace_id,
                input.prompt,
                database_id,
                now,
                generate_hlc(crate::db::databases::NODE_ID)
            ],
        )?;
        Ok(enqueue_pdf_job(conn, &input.workspace_id, JOB_TYPE, &run_id, 5, &json)?.id)
    })?;
    Ok(CollectStarted {
        run_id,
        job_id,
        database_id,
    })
}

// ---- how a run is going ---------------------------------------------------------------------------

struct RunRow {
    id: String,
    database_id: String,
    prompt: String,
    state: String,
    steps_done: i64,
    queries_json: String,
    ai_requests: i64,
    input_tokens: i64,
    output_tokens: i64,
    candidates_found: i64,
    note: Option<String>,
}

const RUN_COLUMNS: &str = "id, database_id, prompt, state, steps_done, queries_json, ai_requests, \
    input_tokens, output_tokens, candidates_found, note";

fn run_from_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<RunRow> {
    Ok(RunRow {
        id: r.get(0)?,
        database_id: r.get(1)?,
        prompt: r.get(2)?,
        state: r.get(3)?,
        steps_done: r.get(4)?,
        queries_json: r.get(5)?,
        ai_requests: r.get(6)?,
        input_tokens: r.get(7)?,
        output_tokens: r.get(8)?,
        candidates_found: r.get(9)?,
        note: r.get(10)?,
    })
}

fn to_u32(n: i64) -> u32 {
    u32::try_from(n.max(0)).unwrap_or(u32::MAX)
}

fn status_of(conn: &Connection, run: RunRow) -> Result<CollectStatus, AiError> {
    let job: Option<(String, String)> = conn
        .query_row(
            "SELECT id, status FROM background_job WHERE job_type = ?1 AND entity_id = ?2 \
             ORDER BY created_at DESC LIMIT 1",
            params![JOB_TYPE, run.id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let mut state = RunState::parse(&run.state);
    let mut note = run.note.clone();
    // A job the person cancelled is cancelled even if the app closed before the run's own record
    // said so.
    if let Some((_, job_status)) = &job {
        if job_status == "cancelled" && !state.is_over() {
            state = RunState::Cancelled;
            note = Some("You stopped this run. What it had found is kept.".to_string());
        }
    }
    let actions: Vec<answer::Action> = serde_json::from_str(&run.queries_json).unwrap_or_default();
    let searches_done = u32::try_from(actions.iter().filter(|a| a.done).count()).unwrap_or(0);
    let staged: i64 = conn.query_row(
        "SELECT count(*) FROM row WHERE database_id = ?1 AND deleted_at IS NULL",
        params![run.database_id],
        |r| r.get(0),
    )?;
    let step = if state.is_over() {
        RunStep::Finished
    } else if run.ai_requests == 0 && actions.is_empty() {
        if job.as_ref().is_some_and(|(_, s)| s == "running") {
            RunStep::Planning
        } else {
            RunStep::Waiting
        }
    } else if searches_done < u32::try_from(actions.len()).unwrap_or(0) {
        RunStep::Searching
    } else {
        RunStep::Ranking
    };
    Ok(CollectStatus {
        run_id: run.id,
        job_id: job.map(|(id, _)| id),
        database_id: run.database_id,
        prompt: run.prompt,
        state,
        step,
        steps_done: to_u32(run.steps_done),
        max_steps: COLLECT_LIMITS.max_steps,
        searches_done,
        searches_total: u32::try_from(actions.len()).unwrap_or(0),
        candidates_found: to_u32(run.candidates_found),
        candidates_staged: to_u32(staged),
        ai_requests: to_u32(run.ai_requests),
        max_ai_requests: COLLECT_LIMITS.max_ai_requests,
        input_tokens: u64::try_from(run.input_tokens).unwrap_or(0),
        output_tokens: u64::try_from(run.output_tokens).unwrap_or(0),
        note,
    })
}

/// How one run is going.
pub fn status(db: &Db, run_id: &str) -> Result<CollectStatus, AiError> {
    db.with_reader(|conn| {
        let run = conn
            .query_row(
                &format!(
                    "SELECT {RUN_COLUMNS} FROM collect_run WHERE id = ?1 AND deleted_at IS NULL"
                ),
                params![run_id],
                run_from_row,
            )
            .optional()?;
        let Some(run) = run else {
            return Ok(Err(AiError::SourceMissing));
        };
        Ok(status_of(conn, run))
    })?
}

/// The runs of a workspace, newest first.
pub fn list(db: &Db, workspace_id: &str) -> Result<Vec<CollectStatus>, AiError> {
    db.with_reader(|conn| {
        let mut statement = conn.prepare(&format!(
            "SELECT {RUN_COLUMNS} FROM collect_run WHERE workspace_id = ?1 AND deleted_at IS NULL \
             ORDER BY created_at DESC, id DESC LIMIT 50"
        ))?;
        let runs = statement
            .query_map(params![workspace_id], run_from_row)?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(runs
            .into_iter()
            .map(|run| status_of(conn, run))
            .collect::<Result<Vec<_>, _>>())
    })?
}

#[cfg(test)]
mod tests;
