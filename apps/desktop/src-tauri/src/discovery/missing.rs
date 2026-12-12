// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! "Missing from my library": the works that several papers of the library cite and the library
//! lacks.
//!
//! It is one background job. The reference lists of the library's papers are asked in filters of
//! 100 DOIs (a 300-paper library is three requests), each answer is saved by batch, and the works
//! cited by at least `threshold` library papers are looked up for their details (one or two more
//! requests). When OpenAlex says the day's free allowance is used up the job stops, says when it
//! resets and keeps what it finished: pressing "Resume" after the reset asks only for what is
//! left, because the finished batches are in the saved answers.
//!
//! Nothing is sent but DOIs and OpenAlex ids, and only after the person confirmed the plan.

use std::collections::{HashMap, HashSet};

use chrono::{DateTime, Duration, SecondsFormat, Utc};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::library::LibraryIndex;
use super::types::{DiscoveryError, DiscoveryWork};
use super::{filterable_dois, Discovery, BATCH};
use crate::db::{settings, Db};
use crate::error::AppError;
use crate::identifiers::normalize_identifier;
use crate::models::BackgroundJob;
use crate::queue::background::{enqueue_pdf_job, JobFailure};
use crate::queue::control::JobContext;
use crate::resolvers::openalex_budget;

pub const JOB_TYPE: &str = "discover_missing";

/// A work is listed when at least this many library papers cite it, unless the person changed it.
pub const DEFAULT_THRESHOLD: u32 = 2;

/// The most works looked up for their details in one run. The rest are counted, not lost: the
/// threshold can be raised to narrow the list.
pub const MAX_LISTED: usize = 200;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(rename = "MissingRunStatus")]
pub enum RunStatus {
    Running,
    /// The free allowance is used up; `resets_at` says when to resume.
    WaitingForReset,
    Done,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "MissingItem")]
pub struct Item {
    pub work: DiscoveryWork,
    /// How many library papers cite it.
    pub cited_by_library: u32,
    /// Which ones, so the person can open them.
    pub cited_by_reference_ids: Vec<String>,
}

/// What is saved about the last run, so the page opens with the result and its date.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "MissingReport")]
pub struct Report {
    pub status: RunStatus,
    /// A collection's id, or none for the whole library.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub scope: Option<String>,
    pub threshold: u32,
    pub batches_total: u32,
    pub batches_done: u32,
    /// Requests made to OpenAlex over the runs that made this report.
    pub requests_made: u32,
    pub papers_checked: u32,
    pub papers_without_doi: u32,
    pub items: Vec<Item>,
    /// How many more works met the threshold than were looked up.
    pub left_out: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub computed_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub resets_at: Option<String>,
}

impl Report {
    fn start(scope: Option<&str>, threshold: u32) -> Self {
        Self {
            status: RunStatus::Running,
            scope: scope.map(str::to_string),
            threshold,
            batches_total: 0,
            batches_done: 0,
            requests_made: 0,
            papers_checked: 0,
            papers_without_doi: 0,
            items: Vec::new(),
            left_out: 0,
            computed_at: None,
            resets_at: None,
        }
    }
}

fn state_key(workspace_id: &str, scope: Option<&str>) -> String {
    format!(
        "discovery.missing:{workspace_id}:{}",
        scope.unwrap_or("all")
    )
}

pub fn load(db: &Db, workspace_id: &str, scope: Option<&str>) -> Result<Option<Report>, AppError> {
    settings::get_global_json(db, &state_key(workspace_id, scope))
}

fn save(db: &Db, workspace_id: &str, scope: Option<&str>, report: &Report) -> Result<(), AppError> {
    settings::set_global_json(db, &state_key(workspace_id, scope), report)
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Payload {
    workspace_id: String,
    scope: Option<String>,
    threshold: u32,
}

/// Queues one run. The plan was shown and confirmed before this is called.
pub fn enqueue(
    db: &Db,
    workspace_id: &str,
    scope: Option<&str>,
    threshold: u32,
) -> Result<BackgroundJob, AppError> {
    let payload = Payload {
        workspace_id: workspace_id.to_string(),
        scope: scope.map(str::to_string),
        threshold: threshold.max(1),
    };
    let json = serde_json::to_string(&payload)
        .map_err(|e| AppError::Internal(format!("A run could not be queued: {e}")))?;
    db.with_writer(|conn| enqueue_pdf_job(conn, workspace_id, JOB_TYPE, workspace_id, 5, &json))
}

/// Runs the job on the worker thread with the real transport.
pub fn run(db: &Db, job: &BackgroundJob, ctx: &JobContext<'_>) -> Result<(), JobFailure> {
    let settings = crate::db::settings::get_resolver_settings(db).unwrap_or_default();
    let transport = crate::resolvers::transport::ReqwestTransport::new(
        &settings.contact_email,
        settings.timeout_seconds,
    );
    let payload: Payload = serde_json::from_str(&job.payload_json)
        .map_err(|_| JobFailure::GiveUp("This run could not be read. Start it again.".into()))?;
    let discovery = Discovery {
        db,
        transport: &transport,
        settings: &settings,
        now: Utc::now(),
    };
    tauri::async_runtime::block_on(run_with(
        &discovery,
        ctx,
        &payload.workspace_id,
        payload.scope.as_deref(),
        payload.threshold,
    ))
    .map(|_| ())
}

struct Paper {
    reference_id: String,
    doi: String,
}

fn papers(db: &Db, workspace_id: &str, scope: Option<&str>) -> Result<(Vec<Paper>, u32), AppError> {
    db.with_reader(|conn| {
        let sql = if scope.is_some() {
            "SELECT r.id, r.doi FROM reference r \
             JOIN collection_item ci ON ci.reference_id = r.id AND ci.deleted_at IS NULL \
             WHERE r.workspace_id = ?1 AND r.deleted_at IS NULL AND ci.collection_id = ?2"
        } else {
            "SELECT r.id, r.doi FROM reference r \
             WHERE r.workspace_id = ?1 AND r.deleted_at IS NULL AND ?2 IS NULL"
        };
        let mut statement = conn.prepare(sql)?;
        let rows = statement.query_map(params![workspace_id, scope], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?))
        })?;
        let mut papers = Vec::new();
        let mut without = 0;
        for row in rows {
            let (reference_id, doi) = row?;
            match doi
                .map(|d| normalize_identifier("doi", &d))
                .filter(|d| !d.is_empty())
            {
                Some(doi) => papers.push(Paper { reference_id, doi }),
                None => without += 1,
            }
        }
        Ok((papers, without))
    })
}

fn waiting(
    discovery: &Discovery<'_>,
    workspace_id: &str,
    scope: Option<&str>,
    report: &mut Report,
    resets_in: Option<u64>,
) -> Result<(), JobFailure> {
    let seconds = resets_in
        .map(|s| i64::try_from(s).unwrap_or(i64::MAX))
        .unwrap_or_else(|| {
            i64::try_from(openalex_budget::seconds_until_reset(discovery.now)).unwrap_or(0)
        });
    let resets_at = discovery.now + Duration::seconds(seconds.max(0));
    report.status = RunStatus::WaitingForReset;
    report.resets_at = Some(resets_at.to_rfc3339_opts(SecondsFormat::Secs, true));
    save(discovery.db, workspace_id, scope, report)?;
    Ok(())
}

fn give_up(error: &DiscoveryError) -> JobFailure {
    JobFailure::GiveUp(error.to_string())
}

/// The run itself, with any transport and clock (the tests use a recorded one and a fake clock).
pub async fn run_with(
    discovery: &Discovery<'_>,
    ctx: &JobContext<'_>,
    workspace_id: &str,
    scope: Option<&str>,
    threshold: u32,
) -> Result<Report, JobFailure> {
    let db = discovery.db;
    let threshold = threshold.max(1);
    let mut report = match load(db, workspace_id, scope)? {
        Some(saved) if saved.status != RunStatus::Done && saved.threshold == threshold => saved,
        _ => Report::start(scope, threshold),
    };
    // Before the reset nothing is asked: the answer is the saved report, with when to come back.
    if report.status == RunStatus::WaitingForReset {
        let resets_at = report
            .resets_at
            .as_deref()
            .and_then(|t| DateTime::parse_from_rfc3339(t).ok())
            .map(|t| t.with_timezone(&Utc));
        if resets_at.is_some_and(|t| discovery.now < t) {
            return Ok(report);
        }
    }
    report.status = RunStatus::Running;
    report.resets_at = None;

    let (papers, without_doi) = papers(db, workspace_id, scope)?;
    report.papers_without_doi = without_doi;
    let dois: Vec<String> = papers.iter().map(|p| p.doi.clone()).collect();
    let (dois, _) = filterable_dois(&dois);
    report.papers_checked = u32::try_from(dois.len()).unwrap_or(u32::MAX);
    let batches: Vec<&[String]> = dois.chunks(BATCH).collect();
    report.batches_total = u32::try_from(batches.len()).unwrap_or(u32::MAX);
    save(db, workspace_id, scope, &report)?;

    let mut by_doi: HashMap<&str, Vec<&str>> = HashMap::new();
    for paper in &papers {
        by_doi
            .entry(paper.doi.as_str())
            .or_default()
            .push(paper.reference_id.as_str());
    }

    let mut own: HashSet<String> = HashSet::new();
    let mut cited_by: HashMap<String, HashSet<String>> = HashMap::new();
    for (index, batch) in batches.iter().enumerate() {
        ctx.checkpoint().map_err(JobFailure::Stopped)?;
        ctx.report(index as f64 / batches.len().max(1) as f64);
        let answer = match discovery.reference_batch(batch, false).await {
            Ok(answer) => answer,
            Err(DiscoveryError::DailyLimit { resets_in_seconds }) => {
                waiting(
                    discovery,
                    workspace_id,
                    scope,
                    &mut report,
                    resets_in_seconds,
                )?;
                return Ok(report);
            }
            Err(other) => return Err(give_up(&other)),
        };
        for entry in &answer.entries {
            own.insert(entry.openalex_id.clone());
            let Some(citing) = by_doi.get(entry.doi.as_str()) else {
                continue;
            };
            for cited in &entry.referenced {
                cited_by
                    .entry(cited.clone())
                    .or_default()
                    .extend(citing.iter().map(|r| (*r).to_string()));
            }
        }
        report.batches_done = u32::try_from(index + 1).unwrap_or(u32::MAX);
        report.requests_made += u32::from(!answer.from_cache);
        save(db, workspace_id, scope, &report)?;
    }

    let library = db.with_reader(|conn| LibraryIndex::load(conn, workspace_id))?;
    let mut candidates: Vec<(String, Vec<String>)> = cited_by
        .into_iter()
        .filter(|(id, citing)| {
            citing.len() >= threshold as usize
                && !own.contains(id)
                && !library.holds_openalex_id(id)
        })
        .map(|(id, citing)| {
            let mut citing: Vec<String> = citing.into_iter().collect();
            citing.sort();
            (id, citing)
        })
        .collect();
    candidates.sort_by(|a, b| b.1.len().cmp(&a.1.len()).then(a.0.cmp(&b.0)));
    report.left_out = u32::try_from(candidates.len().saturating_sub(MAX_LISTED)).unwrap_or(0);
    candidates.truncate(MAX_LISTED);

    ctx.checkpoint().map_err(JobFailure::Stopped)?;
    let ids: Vec<String> = candidates.iter().map(|(id, _)| id.clone()).collect();
    let details = match discovery.works_by_ids(&ids, false).await {
        Ok(list) => list,
        Err(DiscoveryError::DailyLimit { resets_in_seconds }) => {
            waiting(
                discovery,
                workspace_id,
                scope,
                &mut report,
                resets_in_seconds,
            )?;
            return Ok(report);
        }
        Err(other) => return Err(give_up(&other)),
    };
    if !details.from_cache {
        // Each list of up to 100 is one request; a run that was answered from saved copies
        // made none.
        report.requests_made += u32::try_from(ids.len().div_ceil(BATCH)).unwrap_or(0);
    }
    let citing_of: HashMap<&str, &Vec<String>> =
        candidates.iter().map(|(id, c)| (id.as_str(), c)).collect();
    let mut items: Vec<Item> = details
        .works
        .into_iter()
        .filter(|work| !library.has(work))
        .filter_map(|work| {
            let citing = citing_of.get(work.openalex_id.as_str())?;
            Some(Item {
                cited_by_library: u32::try_from(citing.len()).unwrap_or(u32::MAX),
                cited_by_reference_ids: (*citing).clone(),
                work,
            })
        })
        .collect();
    items.sort_by(|a, b| {
        b.cited_by_library
            .cmp(&a.cited_by_library)
            .then(b.work.cited_by_count.cmp(&a.work.cited_by_count))
            .then(a.work.openalex_id.cmp(&b.work.openalex_id))
    });
    report.items = items;
    report.status = RunStatus::Done;
    report.computed_at = Some(discovery.now.to_rfc3339_opts(SecondsFormat::Secs, true));
    save(db, workspace_id, scope, &report)?;
    ctx.report(1.0);
    Ok(report)
}
