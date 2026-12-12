// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The `verify_reference` background job: checks a list of references one after another, saving
//! each result as it arrives.
//!
//! One job per run. It stops between references when the person cancels or pauses background
//! work, and after a restart it carries on from where it was: a reference whose result is newer
//! than the run's start is not asked about again.

use serde::{Deserialize, Serialize};

use super::matching::{Field, Outcome};
use super::pipeline::{gather, AnswerCache, Run, SearchAllowance, CACHE_DAYS};
use super::source_hints::{issn, notes, preprint};
use super::store;
use super::subject::{self, Subject};
use super::verify::{decide, Status, Verdict};
use crate::db::Db;
use crate::error::AppError;
use crate::models::{now_rfc3339, BackgroundJob};
use crate::queue::background::{enqueue_pdf_job, JobFailure};
use crate::queue::control::JobContext;
use crate::resolvers::cache::{get_cache, set_cache};
use crate::resolvers::transport::Transport;
use crate::resolvers::types::ResolverSettings;

pub const JOB_TYPE: &str = "verify_reference";

/// What the job is told when it is queued.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Payload {
    pub reference_ids: Vec<String>,
    /// The most paid OpenAlex searches this run may make.
    pub openalex_search_cap: u32,
    /// When the run was queued. A result saved after this is this run's.
    pub started_at: String,
}

/// Queues one run over these references.
pub fn enqueue(
    db: &Db,
    workspace_id: &str,
    reference_ids: Vec<String>,
    openalex_search_cap: u32,
) -> Result<BackgroundJob, AppError> {
    if reference_ids.is_empty() {
        return Err(AppError::Validation(
            "Choose at least one reference to check.".into(),
        ));
    }
    let payload = Payload {
        reference_ids,
        openalex_search_cap,
        started_at: now_rfc3339(),
    };
    let json = serde_json::to_string(&payload)
        .map_err(|e| AppError::Internal(format!("A check could not be queued: {e}")))?;
    db.with_writer(|conn| enqueue_pdf_job(conn, workspace_id, JOB_TYPE, workspace_id, 5, &json))
}

/// Answers kept in the metadata cache for seven days.
struct DbCache<'a> {
    db: &'a Db,
    ttl: u64,
}

impl AnswerCache for DbCache<'_> {
    fn get(&self, provider: &str, kind: &str, key: &str) -> Option<String> {
        self.db
            .with_reader(|conn| get_cache(conn, provider, &format!("verify:{kind}"), key))
            .ok()
            .flatten()
            .map(|e| e.response_body)
    }

    fn put(&self, provider: &str, kind: &str, key: &str, body: &str) {
        let _ = self.db.with_writer(|conn| {
            set_cache(
                conn,
                provider,
                &format!("verify:{kind}"),
                key,
                200,
                body,
                None,
                self.ttl,
            )
        });
    }
}

/// Runs the job on the worker thread with the real transport.
pub fn run(db: &Db, job: &BackgroundJob, ctx: &JobContext<'_>) -> Result<(), JobFailure> {
    let settings = crate::db::settings::get_resolver_settings(db).unwrap_or_default();
    let transport = crate::resolvers::transport::ReqwestTransport::new(
        &settings.contact_email,
        settings.timeout_seconds,
    );
    tauri::async_runtime::block_on(run_with(db, job, ctx, &transport, &settings))
}

/// Runs the job with any transport (the tests use a recorded one).
pub async fn run_with(
    db: &Db,
    job: &BackgroundJob,
    ctx: &JobContext<'_>,
    transport: &dyn Transport,
    settings: &ResolverSettings,
) -> Result<(), JobFailure> {
    let payload: Payload = serde_json::from_str(&job.payload_json)
        .map_err(|_| JobFailure::GiveUp("This check could not be read. Start it again.".into()))?;
    let allowance = SearchAllowance::new(payload.openalex_search_cap as usize);
    let cache = DbCache {
        db,
        ttl: CACHE_DAYS * 24 * 60 * 60,
    };
    let run = Run {
        transport,
        settings,
        cache: &cache,
        allowance: &allowance,
    };
    let total = payload.reference_ids.len().max(1) as f64;

    for (index, reference_id) in payload.reference_ids.iter().enumerate() {
        ctx.checkpoint()?;
        ctx.report(index as f64 / total);
        let already =
            db.with_reader(|conn| finished_in_this_run(conn, reference_id, &payload.started_at))?;
        if already {
            continue;
        }
        let subject = match db.with_reader(|conn| subject::load(conn, reference_id)) {
            Ok(subject) => subject,
            // The reference was deleted after the run was queued.
            Err(AppError::NotFound { .. }) => continue,
            Err(e) => return Err(e.into()),
        };
        let evidence = gather(&run, &subject).await;
        let verdict = decide(&subject.record, subject.language.as_deref(), &evidence);
        db.with_writer(|conn| store::save(conn, &subject, &verdict).map(|_| ()))?;
        keep_source_facts(db, &subject, &verdict, &cache)?;
    }
    ctx.report(1.0);
    Ok(())
}

/// What a check learns about where a work was published: the journal's ISSN, and, for a preprint,
/// a published version a service named. The reference's own fields are not changed.
fn keep_source_facts(
    db: &Db,
    subject: &Subject,
    verdict: &Verdict,
    cache: &dyn AnswerCache,
) -> Result<(), AppError> {
    // An ISSN is taken only from a record whose journal is the reference's journal.
    let same_journal = verdict.status == Status::Verified
        || (verdict.status == Status::DetailsDiffer
            && verdict
                .fields
                .iter()
                .any(|f| f.field == Field::Venue && f.outcome == Outcome::Same));
    db.with_writer(|conn| {
        if same_journal {
            if let Some(found) = &verdict.found {
                issn::add_if_none(
                    conn,
                    &subject.workspace_id,
                    &subject.reference_id,
                    &found.issns,
                )?;
            }
        }
        let item = notes::load_item(conn, &subject.reference_id)?;
        if item.preprint().is_some() {
            let own = subject.doi();
            let own = own.as_deref();
            let answers = [
                own.and_then(|d| cache.get("crossref", "doi", d))
                    .and_then(|b| preprint::published_from_crossref(&b, own)),
                subject
                    .arxiv_id()
                    .and_then(|a| cache.get("arxiv", "arxiv", &a))
                    .and_then(|b| preprint::published_from_arxiv(&b, own)),
                own.and_then(|d| cache.get("openalex", "doi", d))
                    .and_then(|b| preprint::published_from_openalex(&b, own)),
            ];
            if let Some(published) = answers.into_iter().flatten().next() {
                notes::record_published(conn, &item, &published)?;
            }
        }
        Ok(())
    })?;
    notes::refresh(
        db,
        &subject.workspace_id,
        Some(&subject.reference_id),
        false,
    )?;
    Ok(())
}

fn finished_in_this_run(
    conn: &rusqlite::Connection,
    reference_id: &str,
    started_at: &str,
) -> Result<bool, AppError> {
    use rusqlite::OptionalExtension;
    Ok(conn
        .query_row(
            "SELECT 1 FROM reference_verification \
             WHERE reference_id = ?1 AND deleted_at IS NULL AND checked_at >= ?2",
            rusqlite::params![reference_id, started_at],
            |_| Ok(()),
        )
        .optional()?
        .is_some())
}
