// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::filestore::store_bytes;
use notebarn_lib::models::CreateWorkspaceInput;
use notebarn_lib::queue::background::{
    enqueue_pdf_job, process_next_pdf_job, resume_interrupted_jobs, search_pdf_pages,
};
use notebarn_lib::reader::extractor::create_test_pdf_bytes;
use notebarn_lib::reader::ocr::run_ocr;
use tempfile::tempdir;

#[test]
fn test_acceptance_500_pdfs_pipeline_and_restart_resumption() {
    let tmp = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths.clone()).expect("init db");

    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "High Volume 500 PDF Library".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("create workspace");

    println!("--- 1. Importing 500 PDFs into content-addressed file store ---");
    let start_import = std::time::Instant::now();
    let total_pdfs = 500;
    let mut attachment_ids = Vec::with_capacity(total_pdfs);

    // Prepare 500 distinct PDFs
    for i in 0..total_pdfs {
        let title = format!("Scientific Treatise No. {:04}", i);
        let special_keyword = if i == 42 {
            "SuperconductingFluxoniumQubit"
        } else if i == 250 {
            "CRISPRCas9GenomeEditingEfficiency"
        } else if i == 499 {
            "SubterraneanGeothermalGradient"
        } else {
            "StandardEmpiricalMeasurement"
        };

        let page1 = format!(
            "Monograph {i}: Preliminary observations on thermodynamics. {}\nIndex signature: REF-{:06}",
            special_keyword, i * 17
        );
        let page2 = format!(
            "Chapter 2 for item {i}: Deep neural latent space manifolds and Bayesian priors."
        );

        let pdf_bytes = create_test_pdf_bytes(&title, &[&page1, &page2]).expect("pdf bytes");

        db.with_writer(|conn| {
            let (blob, _, _) = store_bytes(
                &paths.library_dir,
                conn,
                &ws.id,
                &pdf_bytes,
                &format!("paper_{:04}.pdf", i),
                "application/pdf",
            )?;

            let att_id = notebarn_lib::models::generate_uuidv7();
            let now = notebarn_lib::models::now_rfc3339();
            let hlc = notebarn_lib::models::generate_hlc("node0");

            conn.execute(
                r#"
                INSERT INTO attachment (
                    id, workspace_id, reference_id, page_id, blob_id, filename,
                    mime_type, file_size, path, created_at, updated_at, deleted_at, hlc,
                    attachment_type, content_hash, source, text_extraction_status
                ) VALUES (
                    ?1, ?2, NULL, NULL, ?3, ?4, 'application/pdf', ?5, ?6, ?7, ?7, NULL, ?8, 'pdf', ?9, 'imported', 'pending'
                );
                "#,
                rusqlite::params![
                    att_id,
                    ws.id,
                    blob.id,
                    format!("paper_{:04}.pdf", i),
                    blob.byte_size,
                    blob.storage_path,
                    now,
                    hlc,
                    blob.sha256,
                ],
            )?;

            enqueue_pdf_job(conn, &ws.id, "extract_text", &att_id, 5, "{}")?;
            attachment_ids.push(att_id);
            Ok(())
        })
        .expect("import pdf");
    }

    let import_elapsed = start_import.elapsed();
    println!(
        "Imported {} PDFs into content-addressed file store in {:?}",
        total_pdfs, import_elapsed
    );
    assert_eq!(attachment_ids.len(), 500);

    // Verify background queue has 500 queued jobs
    db.with_reader(|conn| {
        let queued_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM background_job WHERE status = 'queued'",
                [],
                |r| r.get(0),
            )
            .expect("count queued");
        assert_eq!(queued_count, 500);
        Ok(())
    })
    .expect("reader");

    println!("--- 2. Processing background extraction queue for 500 PDFs ---");
    let start_queue = std::time::Instant::now();
    let mut processed = 0;

    // Process all jobs via queue worker
    while let Ok(Some(job)) = process_next_pdf_job(&db) {
        assert_eq!(job.status, "completed");
        processed += 1;
        if processed >= total_pdfs {
            break;
        }
    }

    let queue_elapsed = start_queue.elapsed();
    println!(
        "Processed {} PDF extraction jobs without freezing or blocking in {:?}",
        processed, queue_elapsed
    );
    assert_eq!(processed, 500);

    // Verify all 500 PDFs have extracted text and page count = 2 (total 1000 pages)
    db.with_reader(|conn| {
        let page_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM pdf_page_text", [], |r| r.get(0))
            .expect("count pages");
        assert_eq!(
            page_count, 1000,
            "500 PDFs x 2 pages = 1000 extracted pages"
        );

        let fts_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM pdf_page_fts", [], |r| r.get(0))
            .expect("count fts");
        assert_eq!(fts_count, 1000, "FTS5 table must index all 1000 pages");
        Ok(())
    })
    .expect("reader");

    println!("--- 3. Per-page FTS5 full-text search with snippet and page number ---");
    db.with_reader(|conn| {
        // Search for phrase on PDF #42, page 1
        let hits1 = search_pdf_pages(conn, &ws.id, "SuperconductingFluxoniumQubit", 10)
            .expect("search hits1");
        assert_eq!(hits1.len(), 1);
        assert_eq!(hits1[0].page_number, 1);
        assert_eq!(hits1[0].filename, "paper_0042.pdf");
        assert!(hits1[0]
            .snippet
            .to_lowercase()
            .contains("superconductingfluxoniumqubit"));

        // Search for phrase on PDF #250, page 1
        let hits2 = search_pdf_pages(conn, &ws.id, "CRISPRCas9GenomeEditingEfficiency", 10)
            .expect("search hits2");
        assert_eq!(hits2.len(), 1);
        assert_eq!(hits2[0].page_number, 1);
        assert_eq!(hits2[0].filename, "paper_0250.pdf");

        // Search for page 2 phrase across all PDFs
        let hits3 = search_pdf_pages(conn, &ws.id, "Bayesian", 10).expect("search hits3");
        assert!(!hits3.is_empty());
        assert_eq!(hits3[0].page_number, 2, "Bayesian term is on page 2");

        Ok(())
    })
    .expect("reader");

    println!("--- 4. Scanned sample PDF without text layer gets OCR text ---");
    // The sample is a text PDF with one blank page, standing in for a scan. A stand-in reader
    // "reads" it, so the test does not depend on the picture or the engine; the real engine is
    // proved on a generated scan in `ocr_tests.rs`.
    let scanned_att_id = attachment_ids[0].clone();
    struct OneLine;
    impl notebarn_lib::reader::ocr::ScanReader for OneLine {
        fn page_count(
            &self,
            _: &std::sync::Arc<Vec<u8>>,
        ) -> Result<usize, notebarn_lib::reader::ocr::OcrFailure> {
            Ok(1)
        }
        fn read_pages(
            &self,
            _: &std::sync::Arc<Vec<u8>>,
            _: &str,
            pages: &[i64],
            each: &mut dyn FnMut(
                i64,
                Result<String, notebarn_lib::reader::ocr::OcrFailure>,
            ) -> Result<(), notebarn_lib::reader::ocr::ScanStop>,
        ) -> Result<(), notebarn_lib::reader::ocr::ScanStop> {
            for &page in pages {
                each(
                    page,
                    Ok("Scanned archival cybernetic memorandum".to_string()),
                )?;
            }
            Ok(())
        }
    }
    db.with_writer(|conn| {
        conn.execute(
            "UPDATE pdf_page_text SET text = '', word_count = 0, is_ocr = 0              WHERE attachment_id = ?1 AND page_number = 1",
            rusqlite::params![scanned_att_id],
        )?;
        Ok(())
    })
    .expect("blank the first page, as in a scan");
    let ctx = notebarn_lib::queue::control::JobContext::new(&db, "no-such-job", None);
    let summary = run_ocr(&db, &scanned_att_id, &ctx, &OneLine).expect("run ocr");
    assert_eq!(summary.read, 1);

    db.with_reader(|conn| {
        let ocr_hits = search_pdf_pages(conn, &ws.id, "cybernetic", 10).expect("ocr search");
        assert!(
            !ocr_hits.is_empty(),
            "FTS5 must find phrase from OCR hidden text layer"
        );
        assert_eq!(ocr_hits[0].page_number, 1);
        Ok(())
    })
    .expect("reader");

    println!("--- 5. App restart: interrupted jobs are resumed ---");
    // Simulate an unexpected app crash/restart leaving 3 jobs in 'running' state
    db.with_writer(|conn| {
        for k in 0..3 {
            let job_id = notebarn_lib::models::generate_uuidv7();
            let now = notebarn_lib::models::now_rfc3339();
            conn.execute(
                r#"
                INSERT INTO background_job (
                    id, workspace_id, job_type, entity_id, priority, status, progress,
                    attempts, max_attempts, error_message, payload_json, created_at, updated_at, started_at
                ) VALUES (?1, ?2, 'extract_text', ?3, 10, 'running', 0.5, 1, 3, NULL, '{}', ?4, ?4, ?4);
                "#,
                rusqlite::params![job_id, ws.id, format!("interrupted_att_{}", k), now],
            )?;
        }
        Ok(())
    })
    .expect("insert interrupted");

    // On app restart, resume_interrupted_jobs is executed
    let resumed_count = db
        .with_writer(|conn| resume_interrupted_jobs(conn))
        .expect("resume jobs");
    assert_eq!(
        resumed_count, 3,
        "App restart must recover all interrupted jobs"
    );

    // Verify their status was returned to 'queued'
    db.with_reader(|conn| {
        let queued_after_restart: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM background_job WHERE entity_id LIKE 'interrupted_att_%' AND status = 'queued'",
                [],
                |r| r.get(0),
            )
            .expect("count queued interrupted");
        assert_eq!(queued_after_restart, 3);
        Ok(())
    })
    .expect("reader");

    println!("Acceptance test passed! 500 PDFs imported & processed, OCR indexed, FTS5 page+snippet verified, restart recovery verified.");
}
