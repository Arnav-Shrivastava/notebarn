// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! How fast scanned pages are read, on a dense page of text. Ignored by default; run with
//! `cargo test --test ocr_benchmarks -- --ignored --nocapture`. Memory is read from outside the
//! process (its peak working set), as for the other benchmarks.

mod scan_fixture;

use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::filestore::attach_file;
use notebarn_lib::models::CreateWorkspaceInput;
use notebarn_lib::queue::background::enqueue_pdf_job;
use notebarn_lib::queue::control::JobContext;
use notebarn_lib::reader::ocr::run_ocr;
use notebarn_lib::reader::ocr_engine::TesseractReader;
use std::time::Instant;

const LINES: [&str; 8] = [
    "Stabilizer codes detect and correct errors in fragile qubits so that quantum computers can run",
    "We measured the logical error rate of the surface code across forty independent trials of the",
    "experiment, and the observed rate fell as the distance of the code grew from three to seven, as",
    "predicted by the threshold theorem. The reviewers asked for the raw counts, which we provide in",
    "the supplementary tables together with the calibration data for every device used in the study.",
    "Participants completed a questionnaire about their reading habits, and responses were coded by",
    "two researchers working independently, with disagreements resolved by discussion until agreed.",
    "The sample size was chosen to detect a moderate effect at the five percent level with high power.",
];

#[test]
#[ignore = "a benchmark; run on purpose"]
fn reading_ten_dense_scanned_pages() {
    let page: String = (0..46)
        .map(|i| LINES[i % LINES.len()])
        .collect::<Vec<_>>()
        .join("\n");
    let pages: Vec<&str> = vec![page.as_str(); 10];
    let dir = tempfile::tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(dir.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths.clone()).expect("init");
    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Bench".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("workspace")
    .id;
    let scan = scan_fixture::scanned_pdf(&pages);
    let path = dir.path().join("dense.pdf");
    std::fs::write(&path, &scan).expect("write");
    println!("RESULT scan file {} KB", scan.len() / 1024);
    let att = db
        .with_writer(|conn| attach_file(conn, &paths.library_dir, &ws, None, &path, "copy"))
        .expect("attach")
        .id;
    db.with_writer(|conn| {
        // The pages are recorded as having no text, as extraction would.
        for page in 1..=10 {
            conn.execute(
                "INSERT INTO pdf_page_text (id, attachment_id, page_number, text, is_ocr, word_count, created_at, updated_at) \
                 VALUES (lower(hex(randomblob(16))), ?1, ?2, '', 0, 0, '2026-01-01', '2026-01-01')",
                rusqlite::params![att, page],
            )?;
        }
        enqueue_pdf_job(conn, &ws, "ocr", &att, 0, "{}")?;
        Ok(())
    })
    .expect("pages");

    let ctx = JobContext::new(&db, "no-such-job", None);
    let started = Instant::now();
    let summary = run_ocr(&db, &att, &ctx, &TesseractReader).expect("read");
    let total = started.elapsed();
    println!(
        "RESULT 10 dense pages (about 46 lines each): {:?} in all, {:?} a page; read {} empty {} failed {}",
        total,
        total / 10,
        summary.read,
        summary.empty,
        summary.failed
    );
    let words: i64 = db
        .with_reader(|conn| {
            Ok(conn.query_row(
                "SELECT sum(word_count) FROM pdf_page_text WHERE attachment_id = ?1",
                rusqlite::params![att],
                |r| r.get(0),
            )?)
        })
        .expect("words");
    println!(
        "RESULT {words} words read; the page holds about {} words",
        46 * 15
    );
}
