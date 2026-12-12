// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Adding a PDF from the add dialog: the file is copied into the library with its item, and a
//! failed import keeps nothing.

use notebarn_lib::db::pdf_import::{import_pdf, ImportPdfInput, MAX_PDF_BYTES};
use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::error::AppError;
use notebarn_lib::filestore::compute_sha256;
use notebarn_lib::models::CreateWorkspaceInput;
use notebarn_lib::queue::background::{process_next_pdf_job, search_pdf_pages};
use notebarn_lib::reader::extractor::create_test_pdf_bytes;
use std::path::Path;
use tempfile::{tempdir, TempDir};

struct Library {
    db: Db,
    library_dir: std::path::PathBuf,
    workspace_id: String,
    _dir: TempDir,
}

fn open_library() -> Library {
    let dir = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(dir.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths.clone()).expect("init db");
    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Thesis".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("workspace");
    Library {
        db,
        library_dir: paths.library_dir,
        workspace_id: ws.id,
        _dir: dir,
    }
}

fn sample_pdf() -> Vec<u8> {
    create_test_pdf_bytes(
        "Coral reef recovery",
        &[
            "Abstract: bleaching events reshaped the zooxanthellae communities we sampled.",
            "Methods: transects were surveyed every spring across the lagoon.",
        ],
    )
    .expect("pdf bytes")
}

fn input(lib: &Library, title: Option<&str>, filename: &str) -> ImportPdfInput {
    ImportPdfInput {
        workspace_id: lib.workspace_id.clone(),
        title: title.map(str::to_string),
        filename: filename.to_string(),
    }
}

fn count(lib: &Library, table: &str) -> i64 {
    lib.db
        .with_reader(|conn| {
            Ok(conn.query_row(&format!("SELECT count(*) FROM {table}"), [], |r| r.get(0))?)
        })
        .expect("count")
}

fn files_on_disk(library_dir: &Path) -> usize {
    fn walk(dir: &Path) -> usize {
        std::fs::read_dir(dir)
            .map(|entries| {
                entries
                    .flatten()
                    .map(|e| {
                        let path = e.path();
                        if path.is_dir() {
                            walk(&path)
                        } else {
                            1
                        }
                    })
                    .sum()
            })
            .unwrap_or(0)
    }
    walk(&library_dir.join("files"))
}

#[test]
fn the_pdf_is_copied_into_the_library_with_its_item() {
    let lib = open_library();
    let bytes = sample_pdf();

    let item = import_pdf(
        &lib.db,
        input(&lib, Some("  Coral reefs  "), "reef paper.pdf"),
        &bytes,
    )
    .expect("import");

    assert_eq!(item.reference.title, "Coral reefs");
    assert_eq!(item.reference.date, None);
    assert!(item.tags.iter().any(|t| t.name == "pdf"));
    assert_eq!(item.attachments.len(), 1);

    let att = &item.attachments[0];
    assert_eq!(att.filename, "reef paper.pdf");
    assert_eq!(att.mime_type, "application/pdf");
    assert_eq!(att.file_size, bytes.len() as i64);
    assert_eq!(
        att.content_hash.as_deref(),
        Some(compute_sha256(&bytes).as_str())
    );
    assert!(att.blob_id.is_some());

    let stored = lib
        .library_dir
        .join(att.path.as_deref().expect("stored path"));
    assert_eq!(std::fs::read(&stored).expect("stored file"), bytes);

    let queued: i64 = lib
        .db
        .with_reader(|conn| {
            Ok(conn.query_row(
                "SELECT count(*) FROM background_job \
                 WHERE job_type = 'extract_text' AND entity_id = ?1 AND status = 'queued'",
                [&att.id],
                |r| r.get(0),
            )?)
        })
        .expect("jobs");
    assert_eq!(queued, 1);
}

#[test]
fn an_empty_title_uses_the_file_name() {
    let lib = open_library();
    let item = import_pdf(
        &lib.db,
        input(&lib, Some("   "), "Smith 2021 reefs.pdf"),
        &sample_pdf(),
    )
    .expect("import");
    assert_eq!(item.reference.title, "Smith 2021 reefs");
    assert_eq!(item.attachments[0].filename, "Smith 2021 reefs.pdf");
}

#[test]
fn only_the_last_part_of_a_file_path_is_kept() {
    let lib = open_library();
    let item = import_pdf(
        &lib.db,
        input(&lib, None, r"C:\Users\me\Downloads\paper.pdf"),
        &sample_pdf(),
    )
    .expect("import");
    assert_eq!(item.attachments[0].filename, "paper.pdf");
    assert_eq!(item.reference.title, "paper");
}

#[test]
fn the_text_is_searchable_once_the_queued_job_runs() {
    let lib = open_library();
    import_pdf(&lib.db, input(&lib, None, "reef.pdf"), &sample_pdf()).expect("import");

    let job = process_next_pdf_job(&lib.db)
        .expect("run job")
        .expect("a job was queued");
    assert_eq!(job.status, "completed");

    let hits = lib
        .db
        .with_reader(|conn| search_pdf_pages(conn, &lib.workspace_id, "zooxanthellae", 10))
        .expect("search");
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].page_number, 1);
}

fn assert_nothing_kept(lib: &Library) {
    assert_eq!(count(lib, "reference"), 0);
    assert_eq!(count(lib, "attachment"), 0);
    assert_eq!(count(lib, "blob"), 0);
    assert_eq!(count(lib, "background_job"), 0);
    assert_eq!(files_on_disk(&lib.library_dir), 0);
}

fn assert_validation(err: AppError, wanted: &str) {
    match err {
        AppError::Validation(msg) => assert!(msg.contains(wanted), "message was: {msg}"),
        other => panic!("expected a validation error, got {other:?}"),
    }
}

#[test]
fn a_file_that_is_not_a_pdf_is_refused_and_nothing_is_kept() {
    let lib = open_library();
    let err = import_pdf(
        &lib.db,
        input(&lib, None, "notes.pdf"),
        b"just some text, not a PDF",
    )
    .expect_err("refused");
    assert_validation(err, "not a PDF");
    assert_nothing_kept(&lib);
}

#[test]
fn an_empty_file_is_refused() {
    let lib = open_library();
    let err = import_pdf(&lib.db, input(&lib, None, "empty.pdf"), &[]).expect_err("refused");
    assert_validation(err, "empty");
    assert_nothing_kept(&lib);
}

#[test]
fn a_pdf_over_100_mb_is_refused() {
    let lib = open_library();
    let mut bytes = b"%PDF-1.7\n".to_vec();
    bytes.resize(MAX_PDF_BYTES + 1, b' ');
    let err = import_pdf(&lib.db, input(&lib, None, "huge.pdf"), &bytes).expect_err("refused");
    assert_validation(err, "100 MB");
    assert_nothing_kept(&lib);
}

#[test]
fn a_failure_while_storing_the_file_keeps_neither_the_file_nor_the_item() {
    let lib = open_library();
    let missing_workspace = ImportPdfInput {
        workspace_id: "no-such-workspace".to_string(),
        title: None,
        filename: "reef.pdf".to_string(),
    };
    import_pdf(&lib.db, missing_workspace, &sample_pdf()).expect_err("fails");
    assert_nothing_kept(&lib);
}

#[test]
fn a_failure_after_the_file_is_stored_keeps_neither_the_file_nor_the_item() {
    let lib = open_library();
    lib.db
        .with_writer(|conn| Ok(conn.execute_batch("DROP TABLE background_job;")?))
        .expect("break the job queue");

    import_pdf(&lib.db, input(&lib, None, "reef.pdf"), &sample_pdf()).expect_err("fails");

    assert_eq!(count(&lib, "reference"), 0);
    assert_eq!(count(&lib, "attachment"), 0);
    assert_eq!(count(&lib, "blob"), 0);
    assert_eq!(files_on_disk(&lib.library_dir), 0);
}

#[test]
fn the_same_pdf_twice_makes_two_items_that_share_one_file() {
    let lib = open_library();
    let bytes = sample_pdf();
    let first = import_pdf(&lib.db, input(&lib, Some("First"), "reef.pdf"), &bytes).expect("first");
    let second =
        import_pdf(&lib.db, input(&lib, Some("Second"), "reef.pdf"), &bytes).expect("second");

    assert_ne!(first.reference.id, second.reference.id);
    assert_eq!(first.attachments[0].blob_id, second.attachments[0].blob_id);
    assert_eq!(count(&lib, "blob"), 1);
    assert_eq!(files_on_disk(&lib.library_dir), 1);
}

#[test]
fn a_failed_second_import_keeps_the_file_the_first_one_uses() {
    let lib = open_library();
    let bytes = sample_pdf();
    let first = import_pdf(&lib.db, input(&lib, None, "reef.pdf"), &bytes).expect("first");
    lib.db
        .with_writer(|conn| Ok(conn.execute_batch("DROP TABLE background_job;")?))
        .expect("break the job queue");

    import_pdf(&lib.db, input(&lib, None, "reef.pdf"), &bytes).expect_err("second fails");

    let stored = lib
        .library_dir
        .join(first.attachments[0].path.as_deref().expect("path"));
    assert_eq!(std::fs::read(stored).expect("still there"), bytes);
    assert_eq!(count(&lib, "reference"), 1);
}

#[test]
fn the_import_header_is_read() {
    let input = ImportPdfInput::from_header(
        "workspaceId=ws-1&title=Caf%C3%A9+notes+%26+more&filename=r%C3%A9sum%C3%A9+1.pdf",
    );
    assert_eq!(input.workspace_id, "ws-1");
    assert_eq!(input.title.as_deref(), Some("Café notes & more"));
    assert_eq!(input.filename, "résumé 1.pdf");
}
