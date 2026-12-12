// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Reading scanned PDFs (prompt 6.4A): pages that are pictures are read page by page, and nothing
//! is ever stored that was not read.

mod scan_fixture;

use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::filestore::attach_file;
use notebarn_lib::models::{CreateWorkspaceInput, OcrConfig};
use notebarn_lib::queue::background::{
    cancel_background_job, enqueue_pdf_job, run_next_job, search_pdf_pages,
};
use notebarn_lib::queue::control::{JobContext, JobStop};
use notebarn_lib::reader::extractor::{create_test_pdf_bytes, process_and_store_pdf_text};
use notebarn_lib::reader::ocr::{
    get_available_languages, get_ocr_config, run_ocr, save_ocr_config, status, OcrError,
    OcrFailure, ScanReader, ScanStop,
};
use notebarn_lib::reader::ocr_engine::TesseractReader;
use rusqlite::params;
use std::cell::RefCell;
use std::sync::Arc;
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
            name: "Archive".to_string(),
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
    fn attach(&self, name: &str, bytes: &[u8]) -> String {
        let path = self.dir.path().join(name);
        std::fs::write(&path, bytes).expect("write");
        self.db
            .with_writer(|conn| {
                attach_file(conn, &self.paths.library_dir, &self.ws, None, &path, "copy")
            })
            .expect("attach")
            .id
    }

    /// Stores what the PDF's own text layer holds, as the extraction job would.
    fn extract(&self, attachment: &str) {
        let file = self
            .db
            .with_reader(|conn| {
                notebarn_lib::filestore::resolve_attachment_disk_path(
                    &self.paths.library_dir,
                    conn,
                    attachment,
                )
            })
            .expect("path");
        self.db
            .with_writer(|conn| process_and_store_pdf_text(conn, attachment, &file))
            .expect("extract");
    }

    fn pages(&self, attachment: &str) -> Vec<(i64, String, bool)> {
        self.db
            .with_reader(|conn| {
                let mut statement = conn.prepare(
                    "SELECT page_number, text, is_ocr FROM pdf_page_text \
                     WHERE attachment_id = ?1 ORDER BY page_number",
                )?;
                let rows = statement
                    .query_map(params![attachment], |r| {
                        Ok((r.get(0)?, r.get(1)?, r.get::<_, i64>(2)? == 1))
                    })?
                    .collect::<Result<Vec<_>, _>>()?;
                Ok(rows)
            })
            .expect("pages")
    }

    fn ocr_jobs(&self) -> i64 {
        self.db
            .with_reader(|conn| {
                Ok(conn.query_row(
                    "SELECT count(*) FROM background_job WHERE job_type = 'ocr'",
                    [],
                    |r| r.get(0),
                )?)
            })
            .expect("jobs")
    }

    fn run(
        &self,
        attachment: &str,
        reader: &dyn ScanReader,
    ) -> Result<notebarn_lib::reader::ocr::OcrSummary, OcrError> {
        let ctx = JobContext::new(&self.db, "no-such-job", None);
        run_ocr(&self.db, attachment, &ctx, reader)
    }
}

/// Stands in for the engine. It "reads" the given text for each page and records which pages it
/// was asked to read.
struct Reads {
    pages_in_file: usize,
    text: Box<dyn Fn(i64) -> Result<String, OcrFailure>>,
    asked: RefCell<Vec<i64>>,
}

impl Reads {
    fn new(
        pages_in_file: usize,
        text: impl Fn(i64) -> Result<String, OcrFailure> + 'static,
    ) -> Self {
        Self {
            pages_in_file,
            text: Box::new(text),
            asked: RefCell::new(Vec::new()),
        }
    }
}

impl ScanReader for Reads {
    fn page_count(&self, _: &Arc<Vec<u8>>) -> Result<usize, OcrFailure> {
        Ok(self.pages_in_file)
    }

    fn read_pages(
        &self,
        _: &Arc<Vec<u8>>,
        _: &str,
        pages: &[i64],
        each: &mut dyn FnMut(i64, Result<String, OcrFailure>) -> Result<(), ScanStop>,
    ) -> Result<(), ScanStop> {
        for &page in pages {
            self.asked.borrow_mut().push(page);
            each(page, (self.text)(page))?;
        }
        Ok(())
    }
}

#[test]
fn the_reading_engine_is_built_in_and_needs_nothing_installed() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths).expect("init db");

    assert!(get_available_languages().contains(&"eng".to_string()));
    db.with_writer(|conn| {
        let initial = get_ocr_config(conn).expect("get config");
        assert_eq!(initial.language_pack, "eng");
        assert!(initial.available, "the engine ships inside the app");

        // A language whose model is not embedded cannot be read, so English is used.
        save_ocr_config(
            conn,
            &OcrConfig {
                language_pack: "deu".to_string(),
                available: true,
            },
        )
        .expect("save config");
        assert_eq!(get_ocr_config(conn).expect("reload").language_pack, "eng");
        Ok(())
    })
    .expect("writer");
}

#[test]
fn text_read_from_a_scan_is_stored_flagged_as_read_by_a_machine_and_found_by_words() {
    let fx = fixture();
    let pdf = create_test_pdf_bytes("", &[""]).expect("pdf");
    let att = fx.attach("scan.pdf", &pdf);
    fx.extract(&att);

    let reader = Reads::new(1, |_| {
        Ok("Scanned archival cybernetic memorandum and field trial report".to_string())
    });
    let summary = fx.run(&att, &reader).expect("run ocr");
    assert_eq!((summary.read, summary.empty, summary.failed), (1, 0, 0));

    let pages = fx.pages(&att);
    assert_eq!(pages.len(), 1);
    assert!(pages[0].1.contains("cybernetic memorandum"));
    assert!(pages[0].2, "the page is flagged as read by a machine");

    fx.db
        .with_reader(|conn| {
            let hits = search_pdf_pages(conn, &fx.ws, "cybernetic", 10).expect("search");
            assert_eq!(hits.len(), 1, "found by the words in the scan");
            assert_eq!(hits[0].page_number, 1);
            Ok(())
        })
        .expect("reader");
}

#[test]
fn a_page_that_already_has_text_is_never_read() {
    let fx = fixture();
    // Page 1 and 3 have a text layer; page 2 is blank, as a scanned page would be.
    let pdf = create_test_pdf_bytes("", &["First page has text.", "", "Third page has text."])
        .expect("pdf");
    let att = fx.attach("mixed.pdf", &pdf);
    fx.extract(&att);

    let reader = Reads::new(3, |page| Ok(format!("Read page {page}")));
    fx.run(&att, &reader).expect("run ocr");

    assert_eq!(
        *reader.asked.borrow(),
        vec![2],
        "only the page with no text"
    );
    let pages = fx.pages(&att);
    assert!(pages[0].1.contains("First page has text"));
    assert!(!pages[0].2, "the text page keeps its own text and its flag");
    assert_eq!(pages[1].1, "Read page 2");
    assert!(pages[1].2);
    assert!(pages[2].1.contains("Third page has text"));
}

#[test]
fn a_page_with_no_readable_text_is_recorded_as_empty_and_not_read_again() {
    let fx = fixture();
    let pdf = create_test_pdf_bytes("", &["", ""]).expect("pdf");
    let att = fx.attach("blank.pdf", &pdf);
    fx.extract(&att);

    let first = Reads::new(2, |_| Ok(String::new()));
    let summary = fx.run(&att, &first).expect("first run");
    assert_eq!((summary.read, summary.empty), (0, 2));
    assert_eq!(first.asked.borrow().len(), 2);
    assert!(fx
        .pages(&att)
        .iter()
        .all(|(_, text, ocr)| text.trim().is_empty() && *ocr));

    let second = Reads::new(2, |_| panic!("an empty page must not be read again"));
    let summary = fx.run(&att, &second).expect("second run");
    assert_eq!((summary.read, summary.empty, summary.failed), (0, 0, 0));
    assert!(second.asked.borrow().is_empty());
}

#[test]
fn a_page_that_fails_stores_nothing_and_the_others_are_still_read() {
    let fx = fixture();
    let pdf = create_test_pdf_bytes("", &["", "", ""]).expect("pdf");
    let att = fx.attach("damaged.pdf", &pdf);
    fx.extract(&att);

    let reader = Reads::new(3, |page| {
        if page == 2 {
            Err(OcrFailure::Unreadable)
        } else {
            Ok(format!("Words on page {page}"))
        }
    });
    let summary = fx.run(&att, &reader).expect("run ocr");
    assert_eq!((summary.read, summary.failed), (2, 1));

    let pages = fx.pages(&att);
    assert_eq!(pages[0].1, "Words on page 1");
    assert!(
        pages[1].1.trim().is_empty(),
        "no text is better than made-up text"
    );
    assert!(
        !pages[1].2,
        "the failed page is not marked as read, so it can be tried again"
    );
    assert_eq!(pages[2].1, "Words on page 3");
    let status: String = fx
        .db
        .with_reader(|conn| {
            Ok(conn.query_row(
                "SELECT text_extraction_status FROM attachment WHERE id = ?1",
                params![att],
                |r| r.get(0),
            )?)
        })
        .expect("status");
    assert_eq!(
        status, "needs_ocr",
        "a file with an unread page is not marked finished"
    );
}

#[test]
fn cancelling_a_reading_stops_it_and_stores_nothing_more() {
    let fx = fixture();
    let pdf = create_test_pdf_bytes("", &["", "", "", ""]).expect("pdf");
    let att = fx.attach("long.pdf", &pdf);
    fx.extract(&att);
    let job = fx
        .db
        .with_writer(|conn| enqueue_pdf_job(conn, &fx.ws, "ocr", &att, 0, "{}"))
        .expect("queue");
    fx.db
        .with_writer(|conn| {
            conn.execute(
                "UPDATE background_job SET status = 'running' WHERE id = ?1",
                params![job.id],
            )?;
            Ok(())
        })
        .expect("running");

    let db = fx.db.clone();
    let job_id = job.id.clone();
    let reader = Reads::new(4, move |page| {
        if page == 2 {
            db.with_writer(|conn| cancel_background_job(conn, &job_id))
                .expect("cancel");
        }
        Ok(format!("Words on page {page}"))
    });
    let ctx = JobContext::new(&fx.db, &job.id, None);
    let result = run_ocr(&fx.db, &att, &ctx, &reader);
    assert!(matches!(result, Err(OcrError::Stopped(JobStop::Cancelled))));

    let pages = fx.pages(&att);
    assert_eq!(pages[0].1, "Words on page 1");
    for (number, text, ocr) in &pages[1..] {
        assert!(
            text.trim().is_empty() && !ocr,
            "page {number} was not stored after the cancel"
        );
    }
}

#[test]
fn the_status_counts_scanned_pages_waiting_and_read() {
    let fx = fixture();
    let pdf = create_test_pdf_bytes("", &["", "", ""]).expect("pdf");
    let att = fx.attach("counted.pdf", &pdf);
    fx.extract(&att);
    fx.db
        .with_writer(|conn| enqueue_pdf_job(conn, &fx.ws, "ocr", &att, 0, "{}"))
        .expect("queue");
    let shown = fx.db.with_reader(status).expect("status");
    assert_eq!((shown.waiting, shown.running, shown.done), (3, 0, 0));

    fx.run(&att, &Reads::new(3, |p| Ok(format!("Words {p}"))))
        .expect("run");
    let shown = fx.db.with_reader(status).expect("status");
    assert_eq!(shown.done, 3);
}

#[test]
fn a_text_pdf_makes_no_reading_job() {
    let fx = fixture();
    let pdf =
        create_test_pdf_bytes("", &["Every page has words.", "So does this one."]).expect("pdf");
    let att = fx.attach("text.pdf", &pdf);
    fx.db
        .with_writer(|conn| enqueue_pdf_job(conn, &fx.ws, "extract_text", &att, 0, "{}"))
        .expect("queue");
    run_next_job(&fx.db, None).expect("run").expect("a job");
    assert_eq!(fx.ocr_jobs(), 0, "text pages are never sent to OCR");
}

#[test]
fn a_scan_gets_a_reading_job_when_its_text_is_extracted() {
    let fx = fixture();
    let att = fx.attach("scan.pdf", &scan_fixture::scanned_pdf(&["One page"]));
    fx.db
        .with_writer(|conn| enqueue_pdf_job(conn, &fx.ws, "extract_text", &att, 0, "{}"))
        .expect("queue");
    run_next_job(&fx.db, None).expect("run").expect("a job");
    assert_eq!(fx.ocr_jobs(), 1);
}

#[test]
fn the_real_engine_reads_a_generated_scan_with_no_text_layer() {
    let fx = fixture();
    let scan = scan_fixture::scanned_pdf(&[
        "The cybernetic memorandum describes a field trial of reading scanned pages.",
        "",
        "Results were recorded on page three of the archive.",
    ]);
    let att = fx.attach("generated-scan.pdf", &scan);

    // The extraction job finds no text and queues the reading; the worker would run both.
    fx.db
        .with_writer(|conn| enqueue_pdf_job(conn, &fx.ws, "extract_text", &att, 0, "{}"))
        .expect("queue");
    run_next_job(&fx.db, None).expect("extract").expect("a job");
    assert!(
        fx.pages(&att)
            .iter()
            .all(|(_, text, _)| text.trim().is_empty()),
        "the file has no text layer"
    );

    let ctx = JobContext::new(&fx.db, "no-such-job", None);
    let started = std::time::Instant::now();
    let summary = run_ocr(&fx.db, &att, &ctx, &TesseractReader).expect("read the scan");
    println!("read 3 scanned pages in {:?}", started.elapsed());
    assert_eq!(summary.failed, 0);
    assert_eq!(summary.read, 2);
    assert_eq!(summary.empty, 1, "the blank page holds no text");

    let pages = fx.pages(&att);
    assert!(pages.iter().all(|(_, _, ocr)| *ocr));
    assert!(
        pages[0].1.to_lowercase().contains("cybernetic memorandum"),
        "{pages:?}"
    );
    assert!(pages[0].1.to_lowercase().contains("scanned pages"));
    assert_eq!(pages[1].1, "", "a blank page yields no made-up words");
    assert!(pages[2].1.to_lowercase().contains("archive"), "{pages:?}");

    // Found by a phrase in the scan.
    fx.db
        .with_reader(|conn| {
            let hits = search_pdf_pages(conn, &fx.ws, "memorandum", 10).expect("search");
            assert_eq!(hits.len(), 1);
            assert_eq!(hits[0].page_number, 1);
            let hits = search_pdf_pages(conn, &fx.ws, "archive", 10).expect("search");
            assert_eq!(hits[0].page_number, 3);
            Ok(())
        })
        .expect("reader");
}

/// Reading scans must not be able to reach the network or run another program. This checks the
/// shipped code; a recorded capture of the installed app is the founder's run.
#[test]
fn reading_scans_cannot_reach_the_network_or_run_another_program() {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
    let forbidden = [
        "reqwest",
        "hyper",
        "TcpStream",
        "UdpSocket",
        "http://",
        "https://",
        "ApiClient",
        "std::process",
        "Command::new",
    ];
    for file in ["ocr.rs", "ocr_engine.rs", "page_image.rs"] {
        let path = root.join("src/reader").join(file);
        let text = std::fs::read_to_string(&path).expect("read");
        let shipped = text.split("#[cfg(test)]").next().unwrap_or(&text);
        for word in forbidden {
            assert!(
                !shipped.contains(word),
                "{} mentions `{word}`; reading scans must stay on this computer",
                path.display()
            );
        }
    }
    // The renderer is the pure-Rust one and has no HTTP client of its own.
    let lock = std::fs::read_to_string(root.join("Cargo.lock")).expect("lockfile");
    assert!(lock.contains("name = \"hayro\""));
}
