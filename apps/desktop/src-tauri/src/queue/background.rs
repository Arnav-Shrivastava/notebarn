// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::db::Db;
use crate::error::AppError;
use crate::filestore::resolve_attachment_disk_path;
use crate::models::{generate_uuidv7, now_rfc3339, BackgroundJob};
use crate::queue::control::{AiJobs, JobContext, JobStop, WorkerControl};
use crate::reader::extractor::{
    extract_text_from_bytes_with, store_extracted_text, ExtractStop, Interrupt,
};
use crate::reader::ocr::{run_ocr, OcrError};
use crate::reader::ocr_engine::TesseractReader;
use crate::reader::sniffer::sniff_metadata;
use crate::reader::thumbnail::get_or_generate_thumbnail;
use crate::search::embedding::indexer::IndexJobError;
use crate::search::embedding::EmbeddingRuntime;
use rusqlite::{params, Connection, OptionalExtension};
use std::time::Instant;

pub fn enqueue_pdf_job(
    conn: &Connection,
    workspace_id: &str,
    job_type: &str,
    entity_id: &str,
    priority: i32,
    payload_json: &str,
) -> Result<BackgroundJob, AppError> {
    let id = generate_uuidv7();
    let now = now_rfc3339();

    conn.execute(
        r#"
        INSERT INTO background_job (
            id, workspace_id, job_type, entity_id, priority, status, progress,
            attempts, max_attempts, error_message, payload_json, created_at, updated_at
        ) VALUES (
            ?1, ?2, ?3, ?4, ?5, 'queued', 0.0, 0, 3, NULL, ?6, ?7, ?7
        );
        "#,
        params![
            id,
            workspace_id,
            job_type,
            entity_id,
            priority,
            payload_json,
            now
        ],
    )?;

    Ok(BackgroundJob {
        id,
        workspace_id: workspace_id.to_string(),
        job_type: job_type.to_string(),
        entity_id: entity_id.to_string(),
        priority,
        status: "queued".to_string(),
        progress: 0.0,
        attempts: 0,
        max_attempts: 3,
        error_message: None,
        payload_json: payload_json.to_string(),
        created_at: now.clone(),
        updated_at: now,
        started_at: None,
        completed_at: None,
    })
}

pub fn list_background_jobs(
    conn: &Connection,
    workspace_id: &str,
    status_filter: Option<&str>,
    limit: usize,
) -> Result<Vec<BackgroundJob>, AppError> {
    let sql = if let Some(status) = status_filter {
        format!(
            "SELECT id, workspace_id, job_type, entity_id, priority, status, progress, attempts, max_attempts, error_message, payload_json, created_at, updated_at, started_at, completed_at FROM background_job WHERE workspace_id = ?1 AND status = '{status}' ORDER BY priority DESC, created_at ASC LIMIT ?2"
        )
    } else {
        "SELECT id, workspace_id, job_type, entity_id, priority, status, progress, attempts, max_attempts, error_message, payload_json, created_at, updated_at, started_at, completed_at FROM background_job WHERE workspace_id = ?1 ORDER BY priority DESC, created_at ASC LIMIT ?2".to_string()
    };

    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![workspace_id, limit as i64], |row| {
        Ok(BackgroundJob {
            id: row.get(0)?,
            workspace_id: row.get(1)?,
            job_type: row.get(2)?,
            entity_id: row.get(3)?,
            priority: row.get(4)?,
            status: row.get(5)?,
            progress: row.get(6)?,
            attempts: row.get(7)?,
            max_attempts: row.get(8)?,
            error_message: row.get(9)?,
            payload_json: row.get(10)?,
            created_at: row.get(11)?,
            updated_at: row.get(12)?,
            started_at: row.get(13)?,
            completed_at: row.get(14)?,
        })
    })?;

    let mut jobs = Vec::new();
    for j in rows {
        jobs.push(j?);
    }
    Ok(jobs)
}

pub fn get_background_job(conn: &Connection, job_id: &str) -> Result<BackgroundJob, AppError> {
    conn.query_row(
        r#"
        SELECT id, workspace_id, job_type, entity_id, priority, status, progress,
               attempts, max_attempts, error_message, payload_json, created_at, updated_at,
               started_at, completed_at
        FROM background_job WHERE id = ?1
        "#,
        params![job_id],
        |row| {
            Ok(BackgroundJob {
                id: row.get(0)?,
                workspace_id: row.get(1)?,
                job_type: row.get(2)?,
                entity_id: row.get(3)?,
                priority: row.get(4)?,
                status: row.get(5)?,
                progress: row.get(6)?,
                attempts: row.get(7)?,
                max_attempts: row.get(8)?,
                error_message: row.get(9)?,
                payload_json: row.get(10)?,
                created_at: row.get(11)?,
                updated_at: row.get(12)?,
                started_at: row.get(13)?,
                completed_at: row.get(14)?,
            })
        },
    )
    .map_err(|_| AppError::NotFound {
        entity: "background_job",
        id: job_id.to_string(),
    })
}

pub fn cancel_background_job(conn: &Connection, job_id: &str) -> Result<(), AppError> {
    let now = now_rfc3339();
    let updated = conn.execute(
        "UPDATE background_job SET status = 'cancelled', updated_at = ?1 WHERE id = ?2 AND status IN ('queued', 'running')",
        params![now, job_id],
    )?;

    if updated == 0 {
        return Err(AppError::Validation(format!(
            "Job {job_id} is not in a cancellable state"
        )));
    }
    Ok(())
}

pub fn retry_background_job(conn: &Connection, job_id: &str) -> Result<(), AppError> {
    let now = now_rfc3339();
    conn.execute(
        "UPDATE background_job SET status = 'queued', attempts = 0, error_message = NULL, updated_at = ?1 WHERE id = ?2",
        params![now, job_id],
    )?;
    Ok(())
}

/// Restart resilience: resets any interrupted/running jobs back to queued on app start
pub fn resume_interrupted_jobs(conn: &Connection) -> Result<usize, AppError> {
    let now = now_rfc3339();
    let count = conn.execute(
        "UPDATE background_job SET status = 'queued', progress = 0.0, updated_at = ?1 WHERE status = 'running'",
        params![now],
    )?;
    Ok(count)
}

/// The job types this build knows how to run. A queued job of any other type (one written by a
/// newer version of the app, say) stays queued: it is left for the version that can run it.
pub const KNOWN_JOB_TYPES: &[&str] = &[
    "extract_text",
    "thumbnail",
    "ocr",
    "verify_reference",
    "check_links",
    "discover_missing",
];

/// The jobs that build the search-by-meaning index. They run only while it is ready; otherwise
/// they wait in the queue.
pub const EMBEDDING_JOB_TYPES: &[&str] = &["embed_source", "embed_rebuild"];

/// The jobs that call the AI gateway. They run only once the gateway is up, and each request they
/// send passes every gateway check again first.
pub const AI_JOB_TYPES: &[&str] = &["matrix_fill", "collect_run"];

/// The job types that can run now.
pub fn runnable_job_types(embedding_ready: bool) -> Vec<&'static str> {
    runnable_job_types_with(embedding_ready, false)
}

/// As [`runnable_job_types`], also taking the AI jobs when the AI host is up.
pub fn runnable_job_types_with(embedding_ready: bool, ai_ready: bool) -> Vec<&'static str> {
    let mut types = KNOWN_JOB_TYPES.to_vec();
    if embedding_ready {
        types.extend_from_slice(EMBEDDING_JOB_TYPES);
    }
    if ai_ready {
        types.extend_from_slice(AI_JOB_TYPES);
    }
    types
}

const JOB_COLUMNS: &str = "id, workspace_id, job_type, entity_id, priority, status, progress, \
    attempts, max_attempts, error_message, payload_json, created_at, updated_at, started_at, \
    completed_at";

fn job_from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<BackgroundJob> {
    Ok(BackgroundJob {
        id: row.get(0)?,
        workspace_id: row.get(1)?,
        job_type: row.get(2)?,
        entity_id: row.get(3)?,
        priority: row.get(4)?,
        status: row.get(5)?,
        progress: row.get(6)?,
        attempts: row.get(7)?,
        max_attempts: row.get(8)?,
        error_message: row.get(9)?,
        payload_json: row.get(10)?,
        created_at: row.get(11)?,
        updated_at: row.get(12)?,
        started_at: row.get(13)?,
        completed_at: row.get(14)?,
    })
}

/// Why a job did not finish.
#[derive(Debug)]
pub enum JobFailure {
    /// Cancelled by the person, or put back because the app is closing.
    Stopped(JobStop),
    /// A failure that trying again cannot fix. The message is shown to the person.
    GiveUp(String),
    /// A failure that may go away on the next try.
    Failed(AppError),
}

impl From<AppError> for JobFailure {
    fn from(e: AppError) -> Self {
        Self::Failed(e)
    }
}

impl From<JobStop> for JobFailure {
    fn from(stop: JobStop) -> Self {
        Self::Stopped(stop)
    }
}

/// Takes the next job this build can run and marks it running. Only this short step holds the
/// writer lock; the work itself does not.
pub fn claim_next_job(db: &Db) -> Result<Option<BackgroundJob>, AppError> {
    claim_next_job_for(db, false)
}

/// As [`claim_next_job`], also taking the jobs that build the search index when it is ready. A
/// source's indexing job waits until its source has been quiet for a few seconds.
pub fn claim_next_job_for(
    db: &Db,
    embedding_ready: bool,
) -> Result<Option<BackgroundJob>, AppError> {
    claim_next_job_with(db, embedding_ready, false)
}

/// As [`claim_next_job_for`], also taking AI jobs when the AI host is up.
pub fn claim_next_job_with(
    db: &Db,
    embedding_ready: bool,
    ai_ready: bool,
) -> Result<Option<BackgroundJob>, AppError> {
    let types = runnable_job_types_with(embedding_ready, ai_ready)
        .iter()
        .map(|t| format!("'{t}'"))
        .collect::<Vec<_>>()
        .join(", ");
    let settle = crate::search::embedding::indexer::SETTLE_SECONDS;
    db.with_writer(|conn| {
        let job = conn
            .query_row(
                &format!(
                    "SELECT {JOB_COLUMNS} FROM background_job \
                     WHERE status = 'queued' AND job_type IN ({types}) \
                       AND NOT (job_type = 'embed_source' \
                                AND julianday(updated_at) > julianday('now', '-{settle} seconds')) \
                     ORDER BY priority DESC, created_at ASC LIMIT 1"
                ),
                [],
                job_from_row,
            )
            .optional()?;
        if let Some(ref j) = job {
            let now = now_rfc3339();
            conn.execute(
                "UPDATE background_job SET status = 'running', started_at = ?1, updated_at = ?1 WHERE id = ?2",
                params![now, j.id],
            )?;
        }
        Ok(job)
    })
}

/// Executes the next highest priority queued job, one at a time.
pub fn process_next_pdf_job(db: &Db) -> Result<Option<BackgroundJob>, AppError> {
    run_next_job(db, None)
}

/// Claims the next job, runs it with the worker's controls and records the outcome.
pub fn run_next_job(
    db: &Db,
    control: Option<&WorkerControl>,
) -> Result<Option<BackgroundJob>, AppError> {
    run_next_job_in(db, control, None)
}

/// As [`run_next_job`], with the search-by-meaning runtime so indexing jobs can run.
pub fn run_next_job_in(
    db: &Db,
    control: Option<&WorkerControl>,
    embedding: Option<&EmbeddingRuntime>,
) -> Result<Option<BackgroundJob>, AppError> {
    run_next_job_with(db, control, embedding, None)
}

/// As [`run_next_job_in`], with the AI host so AI jobs can run.
pub fn run_next_job_with(
    db: &Db,
    control: Option<&WorkerControl>,
    embedding: Option<&EmbeddingRuntime>,
    ai: Option<&dyn AiJobs>,
) -> Result<Option<BackgroundJob>, AppError> {
    let ready = embedding.is_some_and(EmbeddingRuntime::is_ready);
    let Some(job) = claim_next_job_with(db, ready, ai.is_some())? else {
        return Ok(None);
    };
    let ctx = JobContext::new(db, &job.id, control)
        .with_embedding(embedding)
        .with_ai(ai);
    let outcome = execute_job_work(db, &job, &ctx);
    finish_job(db, &job, outcome).map(Some)
}

/// Records how a claimed job ended. A job the person cancelled while it ran stays cancelled.
pub fn finish_job(
    db: &Db,
    job: &BackgroundJob,
    outcome: Result<(), JobFailure>,
) -> Result<BackgroundJob, AppError> {
    db.with_writer(|conn| -> Result<(), AppError> {
        let now = now_rfc3339();
        match &outcome {
            Ok(()) => {
                conn.execute(
                    "UPDATE background_job SET status = 'completed', progress = 1.0, completed_at = ?1, updated_at = ?1 \
                     WHERE id = ?2 AND status = 'running'",
                    params![now, job.id],
                )?;
            }
            Err(JobFailure::Stopped(JobStop::Cancelled)) => {}
            Err(JobFailure::Stopped(JobStop::Shutdown)) => {
                conn.execute(
                    "UPDATE background_job SET status = 'queued', progress = 0.0, updated_at = ?1 \
                     WHERE id = ?2 AND status = 'running'",
                    params![now, job.id],
                )?;
            }
            Err(JobFailure::GiveUp(message)) => {
                conn.execute(
                    "UPDATE background_job SET status = 'failed', attempts = attempts + 1, error_message = ?1, updated_at = ?2 \
                     WHERE id = ?3 AND status = 'running'",
                    params![message, now, job.id],
                )?;
            }
            Err(JobFailure::Failed(e)) => {
                let new_attempts = job.attempts + 1;
                let status = if new_attempts >= job.max_attempts {
                    "failed"
                } else {
                    "queued"
                };
                conn.execute(
                    "UPDATE background_job SET status = ?1, attempts = ?2, error_message = ?3, updated_at = ?4 \
                     WHERE id = ?5 AND status = 'running'",
                    params![status, new_attempts, e.to_string(), now, job.id],
                )?;
            }
        }
        Ok(())
    })?;
    db.with_reader(|conn| get_background_job(conn, &job.id))
}

/// Runs one job. The heavy part (reading a PDF, running Tesseract) happens with no database lock;
/// results are stored in short transactions afterwards.
pub fn execute_job_work(
    db: &Db,
    job: &BackgroundJob,
    ctx: &JobContext<'_>,
) -> Result<(), JobFailure> {
    ctx.checkpoint()?;
    match job.job_type.as_str() {
        "extract_text" => {
            let (file_path, content_hash) = db.with_reader(|conn| {
                let path =
                    resolve_attachment_disk_path(&db.paths().library_dir, conn, &job.entity_id)?;
                let hash: Option<String> = conn
                    .query_row(
                        "SELECT content_hash FROM attachment WHERE id = ?1",
                        params![job.entity_id],
                        |r| r.get(0),
                    )
                    .ok()
                    .flatten();
                Ok((path, hash.unwrap_or_else(|| "default_hash".to_string())))
            })?;

            if !file_path.exists() {
                return Err(AppError::NotFound {
                    entity: "pdf_file",
                    id: file_path.to_string_lossy().to_string(),
                }
                .into());
            }
            let bytes = std::fs::read(&file_path).map_err(AppError::from)?;
            let mut stopped = None;
            let mut page_started = Instant::now();
            let pages = extract_text_from_bytes_with(&bytes, &mut |done, total| {
                ctx.report(done as f64 / total.max(1) as f64);
                ctx.rest_after(page_started.elapsed());
                let carry_on = ctx.checkpoint();
                page_started = Instant::now();
                carry_on.map_err(|stop| {
                    stopped = Some(stop);
                    Interrupt
                })
            });
            let pages = match pages {
                Ok(pages) => pages,
                Err(ExtractStop::Interrupted(_)) => {
                    return Err(JobFailure::Stopped(stopped.unwrap_or(JobStop::Shutdown)))
                }
                Err(ExtractStop::Failed(e)) => return Err(e.into()),
            };

            let res = db.with_writer(|conn| store_extracted_text(conn, &job.entity_id, pages))?;

            // Generate first-page thumbnail
            let first_page_text = res.pages.first().map(|p| p.text.as_str());
            let _ = get_or_generate_thumbnail(
                &db.paths().library_dir,
                &content_hash,
                1,
                first_page_text,
            );

            // Metadata sniffing
            if let Some(first_text) = first_page_text {
                let (doi_cand, _title_cand) = sniff_metadata(first_text);
                if let Some(doi) = doi_cand {
                    db.with_writer(|conn| {
                        conn.execute(
                            "UPDATE attachment SET content_hash = coalesce(content_hash, ?1) WHERE id = ?2",
                            params![doi, job.entity_id],
                        )?;
                        Ok(())
                    })?;
                }
            }

            // A page with no text may be a picture of text: queue OCR. It reads only the pages that
            // have no text, never a page that already has some.
            if res.has_empty_pages {
                db.with_writer(|conn| {
                    enqueue_pdf_job(
                        conn,
                        &job.workspace_id,
                        "ocr",
                        &job.entity_id,
                        job.priority - 1,
                        "{}",
                    )
                })?;
            }
        }
        "thumbnail" => {
            let (content_hash, page_num) = db.with_reader(|conn| {
                let hash: String = conn
                    .query_row(
                        "SELECT coalesce(content_hash, id) FROM attachment WHERE id = ?1",
                        params![job.entity_id],
                        |r| r.get(0),
                    )
                    .unwrap_or_else(|_| job.entity_id.clone());
                Ok::<_, AppError>((hash, 1))
            })?;
            get_or_generate_thumbnail(&db.paths().library_dir, &content_hash, page_num, None)?;
        }
        "ocr" => {
            match run_ocr(db, &job.entity_id, ctx, &TesseractReader) {
                Ok(summary) if summary.failed == 0 => {}
                Ok(summary) => {
                    return Err(JobFailure::GiveUp(format!(
                        "Notebarn could not read {} page(s) of this file. The file may be damaged or protected with a password.",
                        summary.failed
                    )))
                }
                Err(OcrError::Stopped(stop)) => return Err(JobFailure::Stopped(stop)),
                Err(OcrError::Unreadable(why)) => {
                    return Err(JobFailure::GiveUp(why.message().to_string()))
                }
                Err(OcrError::Failed(e)) => return Err(e.into()),
            }
        }
        "embed_source" => {
            let runtime = ctx
                .embedding()
                .ok_or_else(|| AppError::Internal("Search by meaning is not running".into()))?;
            let kind = crate::search::embedding::indexer::kind_from_payload(&job.payload_json)
                .ok_or_else(|| AppError::Validation("An indexing job has no source kind".into()))?;
            let mut outcome = None;
            db.with_reader(|conn| {
                outcome = Some(crate::search::embedding::indexer::index_source(
                    runtime,
                    conn,
                    kind,
                    &job.entity_id,
                    ctx,
                ));
                Ok(())
            })?;
            index_outcome(outcome.expect("the reader ran"))?;
        }
        "embed_rebuild" => {
            let runtime = ctx
                .embedding()
                .ok_or_else(|| AppError::Internal("Search by meaning is not running".into()))?;
            let outcome = crate::search::embedding::indexer::rebuild_all(db, runtime, ctx, &|f| {
                ctx.report(f)
            });
            index_outcome(outcome)?;
        }
        "check_links" => {
            crate::integrity::checklist::job::run(db, job, ctx)?;
        }
        "verify_reference" => {
            crate::integrity::job::run(db, job, ctx)?;
        }
        "discover_missing" => {
            crate::discovery::missing::run(db, job, ctx)?;
        }
        "matrix_fill" | "collect_run" => {
            let host = ctx
                .ai()
                .ok_or_else(|| AppError::Internal("AI is not running".into()))?;
            host.run(db, job, ctx)?;
        }
        _ => {
            return Err(AppError::Validation(format!("Unknown job type: {}", job.job_type)).into());
        }
    }
    Ok(())
}

/// Turns how an indexing job ended into how a background job ends.
fn index_outcome(
    outcome: Result<crate::search::embedding::indexer::IndexReport, IndexJobError>,
) -> Result<(), JobFailure> {
    match outcome {
        Ok(_) => Ok(()),
        Err(IndexJobError::Stopped(stop)) => Err(JobFailure::Stopped(stop)),
        // The model is not ready (yet): leave the job for later rather than counting a failure.
        Err(IndexJobError::NotReady) => Err(JobFailure::Stopped(JobStop::Shutdown)),
        Err(IndexJobError::Failed(why)) => Err(AppError::Internal(why).into()),
    }
}

pub fn search_pdf_pages(
    conn: &Connection,
    workspace_id: &str,
    query: &str,
    limit: usize,
) -> Result<Vec<crate::models::PdfSearchHit>, AppError> {
    if query.trim().is_empty() {
        return Ok(Vec::new());
    }

    // Clean and sanitize query for FTS5 MATCH
    let clean_query = query
        .chars()
        .filter(|c| c.is_alphanumeric() || c.is_whitespace() || *c == '"' || *c == '*' || *c == '-')
        .collect::<String>();

    let fts_query = if clean_query.contains('"') {
        clean_query
    } else {
        clean_query
            .split_whitespace()
            .filter(|term| term.chars().any(char::is_alphanumeric))
            // A bare hyphen is an operator in FTS5, so a word with one is quoted.
            .map(|term| {
                if term.contains('-') {
                    format!("\"{term}\"*")
                } else {
                    format!("{term}*")
                }
            })
            .collect::<Vec<_>>()
            .join(" ")
    };

    if fts_query.trim().is_empty() {
        return Ok(Vec::new());
    }

    let mut stmt = conn.prepare(
        r#"
        SELECT
            f.attachment_id,
            a.reference_id,
            r.title,
            a.filename,
            f.page_number,
            snippet(pdf_page_fts, 2, '<b>', '</b>', '...', 24) AS snippet
        FROM pdf_page_fts f
        JOIN attachment a ON f.attachment_id = a.id
        LEFT JOIN reference r ON a.reference_id = r.id
        WHERE a.workspace_id = ?1 AND pdf_page_fts MATCH ?2
        ORDER BY rank
        LIMIT ?3;
        "#,
    )?;

    let rows = stmt.query_map(params![workspace_id, fts_query, limit as i64], |row| {
        Ok(crate::models::PdfSearchHit {
            attachment_id: row.get(0)?,
            reference_id: row.get(1)?,
            reference_title: row.get(2)?,
            filename: row.get(3)?,
            page_number: row.get(4)?,
            snippet: row.get(5)?,
        })
    })?;

    let mut hits = Vec::new();
    for hit in rows {
        hits.push(hit?);
    }
    Ok(hits)
}
