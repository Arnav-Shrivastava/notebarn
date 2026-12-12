// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The background worker: queued PDF jobs really run, outside the writer lock, and can be
//! paused, cancelled and resumed.

use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::filestore::attach_file;
use notebarn_lib::models::CreateWorkspaceInput;
use notebarn_lib::queue::background::{
    cancel_background_job, claim_next_job, enqueue_pdf_job, execute_job_work, finish_job,
    get_background_job, resume_interrupted_jobs, run_next_job, search_pdf_pages, JobFailure,
};
use notebarn_lib::queue::control::{JobContext, JobStop, WorkerControl};
use notebarn_lib::queue::worker::{enqueue_missing_extractions, set_paused, status};
use notebarn_lib::reader::extractor::create_test_pdf_bytes;
use rusqlite::params;
use std::sync::mpsc;
use std::time::{Duration, Instant};
use tempfile::TempDir;

struct Fixture {
    db: Db,
    paths: DbPaths,
    ws: String,
    dir: TempDir,
}

fn fixture() -> Fixture {
    let dir = tempfile::tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(dir.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths.clone()).expect("init db");
    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Worker".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("workspace")
    .id;
    Fixture { db, paths, ws, dir }
}

impl Fixture {
    /// Adds a PDF with one page of text per entry and returns the attachment id.
    fn add_pdf(&self, name: &str, pages: &[&str]) -> String {
        let bytes = create_test_pdf_bytes("", pages).expect("pdf");
        let path = self.dir.path().join(name);
        std::fs::write(&path, bytes).expect("write");
        self.db
            .with_writer(|conn| {
                attach_file(conn, &self.paths.library_dir, &self.ws, None, &path, "copy")
            })
            .expect("attach")
            .id
    }

    fn enqueue(&self, job_type: &str, entity: &str, priority: i32) -> String {
        self.db
            .with_writer(|conn| enqueue_pdf_job(conn, &self.ws, job_type, entity, priority, "{}"))
            .expect("enqueue")
            .id
    }

    fn job(&self, id: &str) -> notebarn_lib::models::BackgroundJob {
        self.db
            .with_reader(|conn| get_background_job(conn, id))
            .expect("job")
    }

    fn page_rows(&self, attachment: &str) -> i64 {
        self.db
            .with_reader(|conn| {
                Ok(conn.query_row(
                    "SELECT count(*) FROM pdf_page_text WHERE attachment_id = ?1",
                    params![attachment],
                    |r| r.get(0),
                )?)
            })
            .expect("count")
    }
}

#[test]
fn a_queued_extract_job_fills_the_page_text_and_makes_it_searchable() {
    let fx = fixture();
    let att = fx.add_pdf(
        "paper.pdf",
        &[
            "Opening remarks about nothing in particular.",
            "Stabilizer codes protect fragile quantum states.",
        ],
    );
    assert_eq!(
        fx.page_rows(&att),
        0,
        "nothing is extracted before the job runs"
    );
    let job_id = fx.enqueue("extract_text", &att, 0);

    let done = run_next_job(&fx.db, None).expect("run").expect("a job");
    assert_eq!(done.id, job_id);
    assert_eq!(done.status, "completed");
    assert_eq!(fx.page_rows(&att), 2);

    let hits = fx
        .db
        .with_reader(|conn| search_pdf_pages(conn, &fx.ws, "stabilizer", 10))
        .expect("search");
    assert_eq!(
        hits.len(),
        1,
        "a sentence from the middle of the paper is found"
    );
    assert_eq!(hits[0].page_number, 2);
}

#[test]
fn a_job_type_this_build_does_not_know_is_left_queued_not_failed() {
    let fx = fixture();
    let future_job = fx.enqueue("summarize_everything", "some-entity", 100);
    assert!(
        run_next_job(&fx.db, None).expect("run").is_none(),
        "nothing this build can run"
    );
    let job = fx.job(&future_job);
    assert_eq!(job.status, "queued");
    assert_eq!(job.attempts, 0);

    let att = fx.add_pdf("a.pdf", &["Some words here."]);
    let known = fx.enqueue("extract_text", &att, 0);
    let ran = run_next_job(&fx.db, None).expect("run").expect("a job");
    assert_eq!(ran.id, known, "a known job still runs past the unknown one");
    assert_eq!(fx.job(&future_job).status, "queued");
}

#[test]
fn a_job_cancelled_after_it_was_claimed_does_nothing_and_stays_cancelled() {
    let fx = fixture();
    let pages: Vec<String> = (1..=40).map(|n| format!("Page {n} has words.")).collect();
    let page_refs: Vec<&str> = pages.iter().map(String::as_str).collect();
    let att = fx.add_pdf("long.pdf", &page_refs);
    fx.enqueue("extract_text", &att, 0);

    let claimed = claim_next_job(&fx.db).expect("claim").expect("a job");
    assert_eq!(
        claimed.status, "queued",
        "the claim returns the row as it was read"
    );
    assert_eq!(fx.job(&claimed.id).status, "running");
    // The person presses Cancel while the job is running.
    fx.db
        .with_writer(|conn| cancel_background_job(conn, &claimed.id))
        .expect("cancel");

    let ctx = JobContext::new(&fx.db, &claimed.id, None);
    let outcome = execute_job_work(&fx.db, &claimed, &ctx);
    assert!(
        matches!(outcome, Err(JobFailure::Stopped(JobStop::Cancelled))),
        "got {outcome:?}"
    );
    let finished = finish_job(&fx.db, &claimed, outcome).expect("finish");
    assert_eq!(
        finished.status, "cancelled",
        "a cancelled job is not completed afterwards"
    );
    assert_eq!(
        fx.page_rows(&att),
        0,
        "a cancelled extraction stores nothing"
    );
}

#[test]
fn cancelling_while_pages_are_being_read_stops_the_job_inside_the_long_run() {
    let fx = fixture();
    let pages: Vec<String> = (1..=600).map(|n| format!("Page {n} has words.")).collect();
    let page_refs: Vec<&str> = pages.iter().map(String::as_str).collect();
    let att = fx.add_pdf("very-long.pdf", &page_refs);
    let id = fx.enqueue("extract_text", &att, 0);

    // A slow speed limit keeps the run long enough to cancel in the middle of it.
    let control = WorkerControl::new(false);
    control.set_duty_percent(5);
    let db = fx.db.clone();
    let worker_control = control.clone();
    let worker = std::thread::spawn(move || run_next_job(&db, Some(&worker_control)));

    let waiting_since = Instant::now();
    while fx.job(&id).progress <= 0.0 {
        assert!(
            waiting_since.elapsed() < Duration::from_secs(20),
            "the job never reported progress"
        );
        std::thread::sleep(Duration::from_millis(5));
    }
    assert_eq!(
        fx.job(&id).status,
        "running",
        "cancelling mid-run, not before or after"
    );
    fx.db
        .with_writer(|conn| cancel_background_job(conn, &id))
        .expect("cancel");

    let finished = worker.join().expect("worker").expect("run").expect("a job");
    assert_eq!(finished.status, "cancelled");
    assert_eq!(
        fx.page_rows(&att),
        0,
        "a cancelled extraction stores nothing"
    );
}

#[test]
fn closing_the_app_puts_a_running_job_back_in_the_queue() {
    let fx = fixture();
    let att = fx.add_pdf("a.pdf", &["Words on a page."]);
    fx.enqueue("extract_text", &att, 0);
    let control = WorkerControl::new(false);
    control.stop();

    let job = run_next_job(&fx.db, Some(&control))
        .expect("run")
        .expect("a job");
    assert_eq!(job.status, "queued");
    assert_eq!(fx.page_rows(&att), 0);
}

#[test]
fn a_job_waits_while_work_is_paused_and_carries_on_when_resumed() {
    let fx = fixture();
    let att = fx.add_pdf("a.pdf", &["Words on a page."]);
    let job_id = fx.enqueue("extract_text", &att, 0);
    let control = WorkerControl::new(true);

    let db = fx.db.clone();
    let paused_control = control.clone();
    let (sender, receiver) = mpsc::channel();
    let worker = std::thread::spawn(move || {
        let job = run_next_job(&db, Some(&paused_control)).expect("run");
        sender.send(job).expect("send");
    });

    assert!(
        receiver.recv_timeout(Duration::from_millis(700)).is_err(),
        "nothing finishes while paused"
    );
    assert_eq!(fx.page_rows(&att), 0);
    control.set_paused(false);
    let job = receiver
        .recv_timeout(Duration::from_secs(10))
        .expect("finishes after resume")
        .expect("a job");
    worker.join().expect("worker thread");
    assert_eq!(job.id, job_id);
    assert_eq!(job.status, "completed");
}

#[test]
fn the_pause_choice_is_saved_and_shown_in_the_status() {
    let fx = fixture();
    let control = WorkerControl::new(false);
    let shown = set_paused(&fx.db, &control, true).expect("pause");
    assert!(shown.paused && control.is_paused());
    let saved = notebarn_lib::db::settings::get_global_flag(
        &fx.db,
        notebarn_lib::queue::worker::PAUSED_SETTING,
    )
    .expect("read");
    assert_eq!(saved, Some(true));
    assert!(!set_paused(&fx.db, &control, false).expect("resume").paused);
}

#[test]
fn jobs_interrupted_by_a_restart_are_queued_again() {
    let fx = fixture();
    let att = fx.add_pdf("a.pdf", &["Words on a page."]);
    let id = fx.enqueue("extract_text", &att, 0);
    claim_next_job(&fx.db).expect("claim");
    assert_eq!(fx.job(&id).status, "running");

    let resumed = fx
        .db
        .with_writer(|conn| resume_interrupted_jobs(conn))
        .expect("resume");
    assert_eq!(resumed, 1);
    assert_eq!(fx.job(&id).status, "queued");
}

#[test]
fn pdfs_added_before_the_worker_ran_are_queued_once() {
    let fx = fixture();
    let first = fx.add_pdf("one.pdf", &["First paper."]);
    let second = fx.add_pdf("two.pdf", &["Second paper."]);
    fx.enqueue("extract_text", &second, 5);

    assert_eq!(enqueue_missing_extractions(&fx.db).expect("backfill"), 1);
    assert_eq!(
        enqueue_missing_extractions(&fx.db).expect("again"),
        0,
        "a second pass adds nothing"
    );
    let queued: Vec<String> = fx
        .db
        .with_reader(|conn| {
            let mut statement = conn.prepare(
                "SELECT entity_id FROM background_job WHERE job_type = 'extract_text' ORDER BY entity_id",
            )?;
            let rows = statement
                .query_map([], |r| r.get(0))?
                .collect::<Result<Vec<String>, _>>()?;
            Ok(rows)
        })
        .expect("jobs");
    let mut expected = vec![first, second];
    expected.sort();
    assert_eq!(queued, expected);
}

#[test]
fn the_status_counts_only_jobs_this_build_can_run() {
    let fx = fixture();
    let att = fx.add_pdf("a.pdf", &["Words."]);
    fx.enqueue("extract_text", &att, 0);
    fx.enqueue("from_the_future", "x", 0);
    let control = WorkerControl::new(false);
    let shown = status(&fx.db, &control).expect("status");
    assert_eq!((shown.queued, shown.running, shown.failed), (1, 0, 0));
}

#[test]
fn ocr_reads_with_no_database_lock_held() {
    use notebarn_lib::reader::ocr::{run_ocr, OcrFailure, ScanReader, ScanStop};
    use std::sync::Arc;

    struct Slow {
        db: Db,
        waited: std::sync::Mutex<Option<Duration>>,
    }
    impl ScanReader for Slow {
        fn page_count(&self, _: &Arc<Vec<u8>>) -> Result<usize, OcrFailure> {
            Ok(1)
        }
        fn read_pages(
            &self,
            _: &Arc<Vec<u8>>,
            _: &str,
            pages: &[i64],
            each: &mut dyn FnMut(i64, Result<String, OcrFailure>) -> Result<(), ScanStop>,
        ) -> Result<(), ScanStop> {
            // While the "reader" works, another thread must be able to take the writer lock at once.
            let started = Instant::now();
            let db = self.db.clone();
            std::thread::spawn(move || {
                db.with_writer(|_| Ok(())).expect("writer");
            })
            .join()
            .expect("writer thread");
            *self.waited.lock().expect("lock") = Some(started.elapsed());
            std::thread::sleep(Duration::from_millis(150));
            for &page in pages {
                each(page, Ok("Scanned words".to_string()))?;
            }
            Ok(())
        }
    }

    let fx = fixture();
    let att = fx.add_pdf("scan.pdf", &[""]);
    let slow = Slow {
        db: fx.db.clone(),
        waited: std::sync::Mutex::new(None),
    };
    let ctx = JobContext::new(&fx.db, "no-such-job", None);
    let result = run_ocr(&fx.db, &att, &ctx, &slow);
    assert!(result.is_ok());
    let waited = slow.waited.lock().expect("lock").expect("the reader ran");
    assert!(
        waited < Duration::from_millis(100),
        "the writer lock was free while OCR read the scan (waited {waited:?})"
    );
}

#[test]
fn a_scan_that_cannot_be_opened_fails_the_job_at_once_with_a_message() {
    let fx = fixture();
    // A file that is not a PDF at all: the renderer cannot open it, so nothing can be read.
    let path = fx.dir.path().join("broken.pdf");
    std::fs::write(&path, b"this is not a pdf").expect("write");
    let att = fx
        .db
        .with_writer(|conn| attach_file(conn, &fx.paths.library_dir, &fx.ws, None, &path, "copy"))
        .expect("attach")
        .id;
    let id = fx.enqueue("ocr", &att, 0);
    let job = run_next_job(&fx.db, None).expect("run").expect("a job");
    assert_eq!(job.id, id);
    assert_eq!(job.status, "failed");
    assert!(job
        .error_message
        .as_deref()
        .is_some_and(|m| m.contains("could not read")));
    assert_eq!(
        fx.page_rows(&att),
        0,
        "nothing is stored for a file that cannot be read"
    );
}
