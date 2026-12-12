// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Reading scanned PDFs. A scan is a file whose pages are pictures with no text layer. Each such
//! page is drawn as a picture (`page_image`) and read by the embedded Tesseract (`ocr_engine`),
//! one page at a time on the background worker, so it can be paused, cancelled and slowed down.
//!
//! The text is stored the way extracted text is, flagged `is_ocr`, so the reader and the AI features
//! can say it was read by a machine from a scan and may contain mistakes. Nothing is ever stored
//! that was not read: a page that fails stores nothing, and a page with no readable text is
//! recorded as empty (once) so it is not read again and again.

use crate::db::Db;
use crate::error::AppError;
use crate::filestore::resolve_attachment_disk_path;
use crate::models::{generate_hlc, generate_uuidv7, now_rfc3339, OcrConfig};
use crate::queue::control::{JobContext, JobStop};
use crate::reader::extractor::Interrupt;
use rusqlite::{params, Connection, OptionalExtension};
use std::collections::HashSet;
use std::sync::Arc;
use std::time::Instant;

/// The language used when nothing else is chosen and the one whose model every build embeds.
pub const DEFAULT_LANGUAGE: &str = "eng";

/// The languages whose model is embedded, so they can be read with nothing installed.
pub fn get_available_languages() -> Vec<String> {
    super::ocr_engine::embedded_languages()
}

pub fn get_ocr_config(conn: &Connection) -> Result<OcrConfig, AppError> {
    let lang_raw: Option<String> = conn
        .query_row(
            "SELECT value_json FROM settings WHERE key = 'ocr_language_pack' AND workspace_id IS NULL",
            [],
            |r| r.get::<_, String>(0),
        )
        .optional()?;

    let lang = lang_raw.and_then(|v| serde_json::from_str::<String>(&v).ok());

    // A language whose model is not embedded cannot be read: fall back to English.
    let language_pack = lang
        .filter(|chosen| get_available_languages().contains(chosen))
        .unwrap_or_else(|| DEFAULT_LANGUAGE.to_string());
    Ok(OcrConfig {
        language_pack,
        available: true,
    })
}

pub fn save_ocr_config(conn: &Connection, config: &OcrConfig) -> Result<(), AppError> {
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    let lang_json = serde_json::to_string(&config.language_pack)
        .map_err(|e| AppError::Internal(e.to_string()))?;

    conn.execute(
        r#"
        INSERT INTO settings (id, workspace_id, key, value_json, created_at, updated_at, deleted_at, hlc)
        VALUES (?1, NULL, 'ocr_language_pack', ?2, ?3, ?3, NULL, ?4)
        ON CONFLICT(coalesce(workspace_id, '__GLOBAL__'), key) DO UPDATE SET
            value_json = excluded.value_json,
            updated_at = excluded.updated_at,
            hlc = excluded.hlc;
        "#,
        params![generate_uuidv7(), lang_json, now, hlc],
    )?;

    Ok(())
}

/// Why a scan could not be read.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OcrFailure {
    /// The reading engine would not start.
    EngineWontStart,
    /// The file or this page could not be opened, drawn or read.
    Unreadable,
}

impl OcrFailure {
    /// What to tell the person: what happened and what to do next.
    pub fn message(&self) -> &'static str {
        match self {
            Self::EngineWontStart => {
                "Notebarn could not start reading scanned pages. Restart Notebarn, and if this keeps happening reinstall it."
            }
            Self::Unreadable => {
                "Notebarn could not read some pages of this file. The file may be damaged or protected with a password."
            }
        }
    }
}

/// How reading pages ended early.
#[derive(Debug)]
pub enum ScanStop {
    Failed(OcrFailure),
    /// The job was cancelled, paused for good or the app is closing.
    Interrupted,
}

impl From<Interrupt> for ScanStop {
    fn from(_: Interrupt) -> Self {
        Self::Interrupted
    }
}

/// Reads the pictures of a scan. The real one draws pages and runs Tesseract; the tests also use
/// stand-ins to prove what is stored when a page fails.
pub trait ScanReader {
    /// How many pages the file has.
    fn page_count(&self, pdf: &Arc<Vec<u8>>) -> Result<usize, OcrFailure>;

    /// Reads each of `pages` (the first page is 1) and hands the text, or why it failed, to
    /// `each`, which may stop the reading by returning an error.
    fn read_pages(
        &self,
        pdf: &Arc<Vec<u8>>,
        language: &str,
        pages: &[i64],
        each: &mut dyn FnMut(i64, Result<String, OcrFailure>) -> Result<(), ScanStop>,
    ) -> Result<(), ScanStop>;
}

/// What a finished reading did.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct OcrSummary {
    /// Pages whose text was stored.
    pub read: usize,
    /// Pages with no readable text, recorded as empty.
    pub empty: usize,
    /// Pages that could not be read. Nothing was stored for them.
    pub failed: usize,
}

/// Why `run_ocr` stopped.
#[derive(Debug)]
pub enum OcrError {
    Failed(AppError),
    Unreadable(OcrFailure),
    Stopped(JobStop),
}

impl From<AppError> for OcrError {
    fn from(e: AppError) -> Self {
        Self::Failed(e)
    }
}

impl From<OcrError> for AppError {
    fn from(e: OcrError) -> Self {
        match e {
            OcrError::Failed(e) => e,
            OcrError::Unreadable(why) => AppError::Validation(why.message().to_string()),
            OcrError::Stopped(_) => AppError::Internal("Reading was stopped".to_string()),
        }
    }
}

/// What the reading step needs, read in one short look at the database.
struct OcrPlan {
    file_path: std::path::PathBuf,
    language: String,
    /// Pages that already have text, read from the file or from an earlier scan.
    have_text: HashSet<i64>,
}

fn plan(db: &Db, attachment_id: &str) -> Result<OcrPlan, AppError> {
    db.with_reader(|conn| {
        let file_path = resolve_attachment_disk_path(&db.paths().library_dir, conn, attachment_id)?;
        if !file_path.exists() {
            return Err(AppError::NotFound {
                entity: "attachment_file",
                id: file_path.to_string_lossy().to_string(),
            });
        }
        let config = get_ocr_config(conn)?;
        // A page is "done" when it has words or was already read (even if it held none).
        let mut statement = conn.prepare(
            "SELECT page_number FROM pdf_page_text \
             WHERE attachment_id = ?1 AND (word_count > 0 OR is_ocr = 1)",
        )?;
        let have_text = statement
            .query_map(params![attachment_id], |r| r.get::<_, i64>(0))?
            .collect::<Result<HashSet<_>, _>>()?;
        Ok(OcrPlan {
            file_path,
            language: config.language_pack,
            have_text,
        })
    })
}

/// Reads the pages of a file that have no text yet and stores what was read, page by page. The
/// database is touched briefly: once to see what to read and once per page to store it. Drawing
/// and reading happen in between with no lock held. Between pages the job reports progress, rests
/// for the speed limit and honours pause and cancel.
///
/// A page that already has text is never read. A page that cannot be read stores nothing.
pub fn run_ocr(
    db: &Db,
    attachment_id: &str,
    ctx: &JobContext<'_>,
    reader: &dyn ScanReader,
) -> Result<OcrSummary, OcrError> {
    let plan = plan(db, attachment_id)?;
    let bytes = Arc::new(std::fs::read(&plan.file_path).map_err(AppError::from)?);
    let count = reader.page_count(&bytes).map_err(OcrError::Unreadable)?;
    let pending: Vec<i64> = (1..=i64::try_from(count).unwrap_or(i64::MAX))
        .filter(|page| !plan.have_text.contains(page))
        .collect();
    let mut summary = OcrSummary::default();
    if pending.is_empty() {
        return Ok(summary);
    }

    let total = pending.len();
    let mut done = 0;
    let mut stopped = None;
    let mut storage_error = None;
    let mut started = Instant::now();
    let reading = reader.read_pages(&bytes, &plan.language, &pending, &mut |page, result| {
        // Honour pause and cancel before storing anything: a page read while the person cancelled
        // is dropped, not stored.
        if let Err(stop) = ctx.checkpoint() {
            stopped = Some(stop);
            return Err(ScanStop::Interrupted);
        }
        match result {
            Ok(text) => {
                let stored =
                    db.with_writer(|conn| store_ocr_page(conn, attachment_id, page, &text));
                match stored {
                    Ok(true) => summary.read += 1,
                    Ok(false) => summary.empty += 1,
                    Err(e) => {
                        storage_error = Some(e);
                        return Err(ScanStop::Interrupted);
                    }
                }
            }
            Err(_) => summary.failed += 1,
        }
        done += 1;
        ctx.report(done as f64 / total as f64);
        ctx.rest_after(started.elapsed());
        started = Instant::now();
        Ok(())
    });
    if let Some(e) = storage_error {
        return Err(OcrError::Failed(e));
    }
    match reading {
        Ok(()) => {}
        Err(ScanStop::Interrupted) => {
            return Err(OcrError::Stopped(stopped.unwrap_or(JobStop::Shutdown)))
        }
        Err(ScanStop::Failed(why)) => return Err(OcrError::Unreadable(why)),
    }
    if summary.failed == 0 {
        db.with_writer(|conn| mark_ocr_completed(conn, attachment_id))?;
    }
    Ok(summary)
}

/// Stores one page's text as read by a machine. Returns whether any words were stored (an empty
/// page is recorded, once, so it is not read again). A page that already has words, or was
/// already read, is left exactly as it is.
pub fn store_ocr_page(
    conn: &Connection,
    attachment_id: &str,
    page_number: i64,
    text: &str,
) -> Result<bool, AppError> {
    let text = text.trim();
    let words = i64::try_from(text.split_whitespace().count()).unwrap_or(i64::MAX);
    let now = now_rfc3339();
    conn.execute(
        r#"
        INSERT INTO pdf_page_text (
            id, attachment_id, page_number, text, is_ocr, word_count, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, 1, ?5, ?6, ?6)
        ON CONFLICT(attachment_id, page_number) DO UPDATE SET
            text = excluded.text,
            is_ocr = 1,
            word_count = excluded.word_count,
            updated_at = excluded.updated_at
        WHERE pdf_page_text.is_ocr = 0 AND pdf_page_text.word_count = 0;
        "#,
        params![
            generate_uuidv7(),
            attachment_id,
            page_number,
            text,
            words,
            now
        ],
    )?;
    Ok(words > 0)
}

fn mark_ocr_completed(conn: &Connection, attachment_id: &str) -> Result<(), AppError> {
    conn.execute(
        "UPDATE attachment SET text_extraction_status = 'ocr_completed', updated_at = ?1 \
         WHERE id = ?2 AND text_extraction_status = 'needs_ocr'",
        params![now_rfc3339(), attachment_id],
    )?;
    Ok(())
}

/// Scanned pages, for Settings, Search.
#[derive(
    Debug, Clone, Copy, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize, ts_rs::TS,
)]
#[serde(rename_all = "camelCase")]
pub struct OcrStatus {
    /// Pages in files whose reading is queued.
    #[ts(type = "number")]
    pub waiting: i64,
    /// Pages in the file being read now.
    #[ts(type = "number")]
    pub running: i64,
    /// Pages read from scans so far, including pages that held no text.
    #[ts(type = "number")]
    pub done: i64,
}

/// How many scanned pages are waiting, being read and read. A file's pages that still have no
/// text count as waiting or running while its reading job is queued or running.
pub fn status(conn: &Connection) -> Result<OcrStatus, AppError> {
    let unread = |job_status: &str| -> Result<i64, AppError> {
        Ok(conn
            .query_row(
                "SELECT count(*) FROM pdf_page_text p \
                 JOIN background_job j ON j.entity_id = p.attachment_id AND j.job_type = 'ocr' \
                 WHERE j.status = ?1 AND p.is_ocr = 0 AND p.word_count = 0",
                params![job_status],
                |r| r.get(0),
            )
            .optional()?
            .unwrap_or(0))
    };
    let done: i64 = conn.query_row(
        "SELECT count(*) FROM pdf_page_text WHERE is_ocr = 1",
        [],
        |r| r.get(0),
    )?;
    Ok(OcrStatus {
        waiting: unread("queued")?,
        running: unread("running")?,
        done,
    })
}
