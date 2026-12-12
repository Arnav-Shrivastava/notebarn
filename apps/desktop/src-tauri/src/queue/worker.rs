// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The background worker: one thread that runs queued jobs (reading PDFs, thumbnails, OCR and,
//! later, search indexing) one at a time, slowly, without getting in the way of the app.
//!
//! It starts a few seconds after the window shows, runs at low priority and rests between steps
//! (the speed limit in `control`). The person can pause it in Settings, Search.

use crate::db::settings::{get_global_flag, set_global_flag};
use crate::db::Db;
use crate::error::AppError;
use crate::models::BackgroundWorkStatus;
use crate::queue::background::{
    enqueue_pdf_job, resume_interrupted_jobs, run_next_job_with, runnable_job_types,
};
use crate::queue::control::{AiJobSlot, ControlPace, WorkerControl};
use crate::search::embedding::indexer::{queue_changed_sources, ScanMode};
use crate::search::embedding::EmbeddingRuntime;
use rusqlite::params;
use std::sync::Arc;
use std::time::Duration;

/// The saved choice to pause background work.
pub const PAUSED_SETTING: &str = "background.paused";
/// Set once the person has seen the one-time notice that background reading has started.
pub const NOTICE_SETTING: &str = "background.notice_seen";

/// How long after start-up the worker waits, so opening the app is never slowed by it.
const START_DELAY: Duration = Duration::from_secs(4);
const IDLE_POLL: Duration = Duration::from_secs(1);
const PAUSE_POLL: Duration = Duration::from_millis(250);
const AFTER_ERROR: Duration = Duration::from_secs(2);
/// How often an idle worker looks for sources that changed and need indexing again.
const SCAN_EVERY: Duration = Duration::from_secs(15);
/// While many PDFs are being read, look for new text after this many have finished.
const SCAN_AFTER_JOBS: usize = 25;

/// Starts the worker thread. It stops when `control.stop()` is called.
pub fn start(
    db: Db,
    control: Arc<WorkerControl>,
    embedding: Arc<EmbeddingRuntime>,
    ai: Arc<AiJobSlot>,
) -> std::thread::JoinHandle<()> {
    std::thread::Builder::new()
        .name("notebarn-background-worker".to_string())
        .spawn(move || run(&db, &control, &embedding, &ai))
        .expect("the operating system lets the app start a thread")
}

fn sleep_unless_stopping(control: &WorkerControl, total: Duration) {
    let slice = Duration::from_millis(100);
    let mut slept = Duration::ZERO;
    while slept < total && !control.is_stopping() {
        std::thread::sleep(slice);
        slept += slice;
    }
}

fn run(db: &Db, control: &WorkerControl, embedding: &EmbeddingRuntime, ai: &AiJobSlot) {
    lower_thread_priority();
    sleep_unless_stopping(control, START_DELAY);

    match db.with_writer(|conn| resume_interrupted_jobs(conn)) {
        Ok(0) => {}
        Ok(count) => log::info!("Put {count} interrupted background job(s) back in the queue"),
        Err(e) => log::warn!("Could not resume interrupted background jobs: {e}"),
    }
    match enqueue_missing_extractions(db) {
        Ok(0) => {}
        Ok(count) => log::info!("Queued text extraction for {count} PDF(s) that had none"),
        Err(e) => log::warn!("Could not queue text extraction for existing PDFs: {e}"),
    }

    // Checking and loading the model reads 133 MB, so it happens here, not at start-up.
    embedding.prepare();
    let pace = ControlPace(control);
    scan(db, embedding, ScanMode::Thorough, &pace);
    let mut last_scan = std::time::Instant::now();
    let mut finished_since_scan = 0usize;

    while !control.is_stopping() {
        if control.is_paused() {
            std::thread::sleep(PAUSE_POLL);
            continue;
        }
        match run_next_job_with(
            db,
            Some(control),
            Some(embedding),
            ai.get().map(|host| host.as_ref()),
        ) {
            Ok(Some(job)) => {
                // Only the kind and the outcome: a job's file name is the person's content.
                log::info!("Background job {} finished as {}", job.job_type, job.status);
                if job.job_type != "embed_source"
                    && job.job_type != "embed_rebuild"
                    && job.job_type != "matrix_fill"
                {
                    finished_since_scan += 1;
                }
                if finished_since_scan >= SCAN_AFTER_JOBS {
                    scan(db, embedding, ScanMode::Quick, &pace);
                    last_scan = std::time::Instant::now();
                    finished_since_scan = 0;
                }
            }
            Ok(None) => {
                if last_scan.elapsed() >= SCAN_EVERY {
                    scan(db, embedding, ScanMode::Quick, &pace);
                    last_scan = std::time::Instant::now();
                    finished_since_scan = 0;
                }
                sleep_unless_stopping(control, IDLE_POLL);
            }
            Err(e) => {
                log::warn!("A background job could not be run: {e}");
                sleep_unless_stopping(control, AFTER_ERROR);
            }
        }
    }
}

/// Looks for text that is new or changed and queues indexing jobs for it.
fn scan(db: &Db, embedding: &EmbeddingRuntime, mode: ScanMode, pace: &ControlPace<'_>) {
    match queue_changed_sources(db, embedding, mode, pace) {
        Ok(0) => {}
        Ok(count) => log::info!("Queued {count} source(s) for search by meaning"),
        Err(e) => log::warn!("Could not look for changed sources: {e:?}"),
    }
}

/// What Settings, Search shows.
pub fn status(db: &Db, control: &WorkerControl) -> Result<BackgroundWorkStatus, AppError> {
    let types = runnable_job_types(true)
        .iter()
        .map(|t| format!("'{t}'"))
        .collect::<Vec<_>>()
        .join(", ");
    let (queued, running, failed, ocr) = db.with_reader(|conn| {
        let count = |status: &str| -> Result<i64, AppError> {
            Ok(conn.query_row(
                &format!(
                    "SELECT count(*) FROM background_job WHERE status = ?1 AND job_type IN ({types})"
                ),
                params![status],
                |r| r.get(0),
            )?)
        };
        Ok((
            count("queued")?,
            count("running")?,
            count("failed")?,
            crate::reader::ocr::status(conn)?,
        ))
    })?;
    Ok(BackgroundWorkStatus {
        paused: control.is_paused(),
        queued,
        running,
        failed,
        notice_seen: get_global_flag(db, NOTICE_SETTING)?.unwrap_or(false),
        ocr,
    })
}

/// Pauses or resumes background work and remembers the choice for the next start.
pub fn set_paused(
    db: &Db,
    control: &WorkerControl,
    paused: bool,
) -> Result<BackgroundWorkStatus, AppError> {
    set_global_flag(db, PAUSED_SETTING, paused)?;
    control.set_paused(paused);
    status(db, control)
}

/// Queues text extraction, at the lowest priority, for every PDF that was added before the worker
/// ran and so has no text yet. A file whose extraction already failed is left alone.
pub fn enqueue_missing_extractions(db: &Db) -> Result<usize, AppError> {
    db.with_writer(|conn| {
        let mut statement = conn.prepare(
            "SELECT a.id, a.workspace_id FROM attachment a \
             WHERE a.deleted_at IS NULL AND a.text_extraction_status = 'pending' \
               AND (a.mime_type = 'application/pdf' OR lower(a.filename) LIKE '%.pdf') \
               AND NOT EXISTS (SELECT 1 FROM background_job j \
                   WHERE j.entity_id = a.id AND j.job_type = 'extract_text' \
                     AND j.status IN ('queued', 'running', 'failed')) \
             LIMIT 10000",
        )?;
        let missing: Vec<(String, String)> = statement
            .query_map(params![], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<Result<_, _>>()?;
        drop(statement);
        for (attachment_id, workspace_id) in &missing {
            enqueue_pdf_job(conn, workspace_id, "extract_text", attachment_id, 0, "{}")?;
        }
        Ok(missing.len())
    })
}

/// Asks the operating system to give this thread's turns to everything else first.
#[cfg(windows)]
fn lower_thread_priority() {
    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentThread() -> isize;
        fn SetThreadPriority(thread: isize, priority: i32) -> i32;
    }
    const THREAD_PRIORITY_LOWEST: i32 = -2;
    // SAFETY: both functions take no pointers; the pseudo-handle from `GetCurrentThread` always
    // refers to the calling thread.
    unsafe {
        SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_LOWEST);
    }
}

/// On macOS and Linux the speed limit alone keeps the worker polite. Lowering the thread's own
/// priority there waits for the macOS release (F-12), which is when it can be measured.
#[cfg(not(windows))]
fn lower_thread_priority() {}
