// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::filestore::attach_file;
use notebarn_lib::models::CreateWorkspaceInput;
use notebarn_lib::queue::background::{
    cancel_background_job, enqueue_pdf_job, get_background_job, process_next_pdf_job,
    resume_interrupted_jobs, search_pdf_pages,
};
use notebarn_lib::reader::extractor::{create_test_pdf_bytes, process_and_store_pdf_text};
use notebarn_lib::reader::sniffer::sniff_metadata;
use notebarn_lib::reader::thumbnail::get_or_generate_thumbnail;
use tempfile::tempdir;

#[test]
fn test_pdf_extraction_and_fts5_search() {
    let tmp = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths.clone()).expect("init db");

    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Research Workspace".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("create workspace");

    // Generate a 3-page test PDF with distinct terms on each page
    let pdf_bytes = create_test_pdf_bytes(
        "Quantum Computation and Micro-Architectures",
        &[
            "Abstract: This monograph investigates topological quantum fault tolerance and syndrome extraction.",
            "Chapter 1: The mathematical formulation of error mitigation relies on stabilizer codes and symplectic geometry.",
            "Chapter 2: Empirical telemetry across cryogenic dilution refrigerators revealed subterranean vibrational resonances.",
        ],
    )
    .expect("generate test pdf");

    let pdf_path = tmp.path().join("quantum_paper.pdf");
    std::fs::write(&pdf_path, &pdf_bytes).expect("write pdf");

    let att = db
        .with_writer(|conn| attach_file(conn, &paths.library_dir, &ws.id, None, &pdf_path, "copy"))
        .expect("attach file");

    let target_disk_path = db
        .with_reader(|conn| {
            notebarn_lib::filestore::resolve_attachment_disk_path(&paths.library_dir, conn, &att.id)
        })
        .expect("resolved disk path");

    // 1. Extract text and verify page count and per-page records
    let res = db
        .with_writer(|conn| process_and_store_pdf_text(conn, &att.id, &target_disk_path))
        .expect("process pdf text");

    assert_eq!(res.page_count, 3);
    assert!(!res.is_empty_scan);
    assert!(res.total_words > 20);
    assert_eq!(res.pages.len(), 3);
    assert_eq!(res.pages[0].page_number, 1);
    assert_eq!(res.pages[1].page_number, 2);
    assert_eq!(res.pages[2].page_number, 3);

    // 2. FTS5 per-page search: search for specific terms on page 1, 2, 3
    db.with_reader(|conn| {
        // Search page 1 term
        let hits_p1 = search_pdf_pages(conn, &ws.id, "topological", 10).expect("search p1");
        assert!(!hits_p1.is_empty(), "Should find topological on page 1");
        assert_eq!(hits_p1[0].page_number, 1);
        assert!(hits_p1[0].snippet.to_lowercase().contains("topological"));

        // Search page 2 term
        let hits_p2 = search_pdf_pages(conn, &ws.id, "symplectic", 10).expect("search p2");
        assert!(!hits_p2.is_empty(), "Should find symplectic on page 2");
        assert_eq!(hits_p2[0].page_number, 2);
        assert!(hits_p2[0].snippet.to_lowercase().contains("symplectic"));

        // Search page 3 term
        let hits_p3 = search_pdf_pages(conn, &ws.id, "cryogenic", 10).expect("search p3");
        assert!(!hits_p3.is_empty(), "Should find cryogenic on page 3");
        assert_eq!(hits_p3[0].page_number, 3);
        assert!(hits_p3[0].snippet.to_lowercase().contains("cryogenic"));
        Ok(())
    })
    .expect("reader");
}

#[test]
fn test_metadata_sniffing_and_thumbnails() {
    let tmp = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("paths");
    let (_db, _) = Db::init(paths.clone()).expect("init db");

    let first_page_sample = "Deep Learning for Genomic Sequences\ndoi: 10.1038/s41586-020-2649-2\nAuthors: Jane Doe, John Smith\nAbstract here...";
    let (doi, title) = sniff_metadata(first_page_sample);
    assert_eq!(doi, Some("10.1038/s41586-020-2649-2".to_string()));
    assert_eq!(
        title,
        Some("Deep Learning for Genomic Sequences".to_string())
    );

    // Test thumbnail generation
    let thumb_path = get_or_generate_thumbnail(
        &paths.library_dir,
        "test_hash_123",
        1,
        Some(first_page_sample),
    )
    .expect("generate thumbnail");
    assert!(thumb_path.exists());
    assert!(std::fs::metadata(&thumb_path).unwrap().len() > 100);

    // Repeated call reuses existing thumbnail
    let thumb_path_cached = get_or_generate_thumbnail(&paths.library_dir, "test_hash_123", 1, None)
        .expect("cached thumbnail");
    assert_eq!(thumb_path, thumb_path_cached);
}

#[test]
fn test_background_job_priorities_retries_and_restart_resumption() {
    let tmp = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths.clone()).expect("init db");

    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Queue Workspace".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("create workspace");

    // Create 3 test jobs with priorities 1, 10, 5
    let (job_low, job_high, job_mid) = db
        .with_writer(|conn| {
            let j1 = enqueue_pdf_job(conn, &ws.id, "thumbnail", "att-low", 1, "{}")?;
            let j2 = enqueue_pdf_job(conn, &ws.id, "thumbnail", "att-high", 10, "{}")?;
            let j3 = enqueue_pdf_job(conn, &ws.id, "thumbnail", "att-mid", 5, "{}")?;
            Ok::<_, notebarn_lib::error::AppError>((j1, j2, j3))
        })
        .expect("enqueue jobs");

    // Process first job -> should be highest priority (priority 10)
    let processed1 = process_next_pdf_job(&db).expect("process 1");
    assert!(processed1.is_some());
    assert_eq!(processed1.unwrap().id, job_high.id);

    // Process second job -> should be mid priority (priority 5)
    let processed2 = process_next_pdf_job(&db).expect("process 2");
    assert!(processed2.is_some());
    assert_eq!(processed2.unwrap().id, job_mid.id);

    // Test cancellation on low priority job before it runs
    db.with_writer(|conn| cancel_background_job(conn, &job_low.id))
        .expect("cancel low");
    let job_low_status = db
        .with_reader(|conn| get_background_job(conn, &job_low.id))
        .expect("get low");
    assert_eq!(job_low_status.status, "cancelled");

    // Test restart resumption: simulate an interrupted job stuck in 'running'
    let job_interrupted = db
        .with_writer(|conn| {
            let j = enqueue_pdf_job(conn, &ws.id, "thumbnail", "att-interrupted", 3, "{}")?;
            conn.execute(
                "UPDATE background_job SET status = 'running' WHERE id = ?1",
                rusqlite::params![j.id],
            )?;
            Ok::<_, notebarn_lib::error::AppError>(j)
        })
        .expect("interrupted job setup");

    // Call resume_interrupted_jobs
    let resumed_count = db
        .with_writer(|conn| resume_interrupted_jobs(conn))
        .expect("resume");
    assert_eq!(resumed_count, 1);

    let resumed_job = db
        .with_reader(|conn| get_background_job(conn, &job_interrupted.id))
        .expect("get resumed");
    assert_eq!(resumed_job.status, "queued");

    // Process resumed job to completion
    let processed3 = process_next_pdf_job(&db).expect("process resumed");
    assert!(processed3.is_some());
    assert_eq!(processed3.unwrap().status, "completed");
}

#[test]
fn the_reader_search_finds_hyphenated_words_in_pdf_text() {
    let tmp = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths.clone()).expect("init db");
    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Hyphens".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("create workspace");
    let bytes = create_test_pdf_bytes(
        "",
        &["A state-of-the-art method for COVID-19 data and plain text."],
    )
    .expect("pdf");
    let pdf_path = tmp.path().join("hyphen.pdf");
    std::fs::write(&pdf_path, bytes).expect("write");
    let att = db
        .with_writer(|conn| attach_file(conn, &paths.library_dir, &ws.id, None, &pdf_path, "copy"))
        .expect("attach");
    let file = db
        .with_reader(|conn| {
            notebarn_lib::filestore::resolve_attachment_disk_path(&paths.library_dir, conn, &att.id)
        })
        .expect("path");
    db.with_writer(|conn| process_and_store_pdf_text(conn, &att.id, &file))
        .expect("extract");

    for query in ["state-of-the-art", "covid-19", "plain"] {
        let hits = db
            .with_reader(|conn| search_pdf_pages(conn, &ws.id, query, 10))
            .expect("a hyphenated search is a valid search");
        assert_eq!(hits.len(), 1, "{query}");
    }
}
