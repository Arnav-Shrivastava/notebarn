// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Search by meaning from end to end, with the real model: a PDF is read and indexed by the
//! background worker, found by meaning, kept in a backup and rebuilt when it is missing.

mod scan_fixture;

use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::exporters::library_archive::{apply_import, export, stage_import};
use notebarn_lib::filestore::attach_file;
use notebarn_lib::models::{CreateWorkspaceInput, MatchedBy, SearchScope};
use notebarn_lib::queue::background::{enqueue_pdf_job, run_next_job_in};
use notebarn_lib::queue::control::WorkerControl;
use notebarn_lib::reader::extractor::create_test_pdf_bytes;
use notebarn_lib::search::embedding::indexer::{queue_changed_sources, NoPace, ScanMode};
use notebarn_lib::search::embedding::store::index_file;
use notebarn_lib::search::embedding::EmbeddingRuntime;
use notebarn_lib::search::parser::ParsedSearchQuery;
use notebarn_lib::search::{all_scopes, HybridSearchProvider, SearchProvider};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tempfile::TempDir;

const PAPER_PAGES: [&str; 3] = [
    "Introduction. This paper describes how we gathered the data used in the study.",
    "Stabilizer codes detect and correct errors in fragile qubits so that quantum computers can run longer.",
    "Conclusion. We thank the reviewers for their careful reading of the manuscript.",
];
const MEANING_QUESTION: &str = "protecting quantum hardware from noise";

struct Library {
    _dir: TempDir,
    paths: DbPaths,
    db: Db,
    ws: String,
    runtime: Arc<EmbeddingRuntime>,
}

fn open_library_in(dir: TempDir) -> Library {
    let paths = DbPaths::from_base_dir(dir.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths.clone()).expect("init db");
    let ws = notebarn_lib::db::workspaces::list_workspaces(&db)
        .expect("workspaces")
        .first()
        .map(|w| w.id.clone())
        .unwrap_or_else(|| {
            create_workspace(
                &db,
                CreateWorkspaceInput {
                    name: "Semantic".to_string(),
                    slug: None,
                    icon: None,
                    description: None,
                },
            )
            .expect("workspace")
            .id
        });
    let runtime = EmbeddingRuntime::new(paths.library_dir.clone(), None);
    runtime.prepare();
    assert!(
        runtime.is_ready(),
        "the bundled model loads: {:?}",
        runtime.status()
    );
    Library {
        _dir: dir,
        paths,
        db,
        ws,
        runtime,
    }
}

fn library() -> Library {
    open_library_in(tempfile::tempdir().expect("tempdir"))
}

impl Library {
    fn add_pdf(&self, name: &str, pages: &[&str]) -> String {
        let path = self.paths.base_dir.join(name);
        std::fs::write(&path, create_test_pdf_bytes("", pages).expect("pdf")).expect("write");
        self.db
            .with_writer(|conn| {
                attach_file(conn, &self.paths.library_dir, &self.ws, None, &path, "copy")
            })
            .expect("attach")
            .id
    }

    /// Runs every job that can run, as the worker would, looking for changes in between.
    fn work_until_idle(&self) {
        let control = WorkerControl::new(false);
        control.set_duty_percent(100);
        for _ in 0..200 {
            // A source's job waits a few seconds for quiet; a test does not.
            self.db
                .with_writer(|conn| {
                    conn.execute(
                        "UPDATE background_job SET updated_at = '2020-01-01T00:00:00.000Z' \
                         WHERE job_type = 'embed_source' AND status = 'queued'",
                        [],
                    )?;
                    Ok(())
                })
                .expect("settle");
            if run_next_job_in(&self.db, Some(&control), Some(&self.runtime))
                .expect("job")
                .is_some()
            {
                continue;
            }
            let queued = queue_changed_sources(&self.db, &self.runtime, ScanMode::Quick, &NoPace)
                .expect("scan");
            if queued == 0 {
                return;
            }
        }
        panic!("the queue never went idle");
    }

    fn search(&self, runtime: &Arc<EmbeddingRuntime>, question: &str) -> Vec<(i32, MatchedBy)> {
        let query = ParsedSearchQuery::parse(question, Some(all_scopes()), None);
        let provider = HybridSearchProvider::new(runtime.clone());
        let response = self
            .db
            .with_reader(|conn| provider.search(conn, &self.ws, &query, 20, 0))
            .expect("search");
        response
            .results
            .into_iter()
            .filter(|r| r.entity_type == SearchScope::PdfText)
            .filter_map(|r| r.page_number.map(|p| (p, r.matched_by)))
            .collect()
    }
}

#[test]
fn a_pdf_is_read_indexed_and_found_by_meaning_on_the_right_page() {
    let lib = library();
    let file = lib.add_pdf("paper.pdf", &PAPER_PAGES);
    lib.db
        .with_writer(|conn| enqueue_pdf_job(conn, &lib.ws, "extract_text", &file, 0, "{}"))
        .expect("queue");
    lib.work_until_idle();

    let found = lib.search(&lib.runtime, MEANING_QUESTION);
    assert_eq!(
        found.first(),
        Some(&(2, MatchedBy::Meaning)),
        "found on page 2 by meaning alone, though no word of the question is on the page: {found:?}"
    );
    // The exact words still work.
    let by_words = lib.search(&lib.runtime, "stabilizer");
    assert_eq!(by_words.first().map(|(page, _)| *page), Some(2));
}

/// A scan (pages that are pictures) is read in the background, and what was read is found by its
/// words and by its meaning, on the right page, with no account and no network.
#[test]
fn a_scanned_pdf_is_read_and_found_by_words_and_by_meaning() {
    let lib = library();
    let scan = scan_fixture::scanned_pdf(&[
        "Introduction. This paper describes how
we gathered the data used in the study.",
        "Stabilizer codes detect and correct errors
in fragile qubits so that quantum
computers can run longer.",
        "Conclusion. We thank the reviewers for
their careful reading of the manuscript.",
    ]);
    let path = lib.paths.base_dir.join("scan.pdf");
    std::fs::write(&path, scan).expect("write");
    let file = lib
        .db
        .with_writer(|conn| attach_file(conn, &lib.paths.library_dir, &lib.ws, None, &path, "copy"))
        .expect("attach")
        .id;
    lib.db
        .with_writer(|conn| enqueue_pdf_job(conn, &lib.ws, "extract_text", &file, 0, "{}"))
        .expect("queue");
    lib.work_until_idle();

    let read: i64 = lib
        .db
        .with_reader(|conn| {
            Ok(conn.query_row(
                "SELECT count(*) FROM pdf_page_text WHERE attachment_id = ?1 AND is_ocr = 1 AND word_count > 0",
                rusqlite::params![file],
                |r| r.get(0),
            )?)
        })
        .expect("count");
    assert_eq!(read, 3, "every page of the scan was read");

    let by_words = lib.search(&lib.runtime, "stabilizer");
    assert_eq!(
        by_words.first().map(|(page, _)| *page),
        Some(2),
        "{by_words:?}"
    );
    let by_meaning = lib.search(&lib.runtime, MEANING_QUESTION);
    assert_eq!(
        by_meaning.first(),
        Some(&(2, MatchedBy::Meaning)),
        "found on page 2 by meaning alone: {by_meaning:?}"
    );
}

#[test]
fn the_index_travels_in_an_export_and_is_searchable_after_an_import() {
    let source = library();
    let file = source.add_pdf("paper.pdf", &PAPER_PAGES);
    source
        .db
        .with_writer(|conn| enqueue_pdf_job(conn, &source.ws, "extract_text", &file, 0, "{}"))
        .expect("queue");
    source.work_until_idle();
    assert!(index_file(&source.paths.library_dir).exists());

    let zip = source.paths.base_dir.join("export.zip");
    export(&source.paths, &zip).expect("export");
    let archive = zip::ZipArchive::new(std::fs::File::open(&zip).expect("open")).expect("zip");
    assert!(
        archive
            .file_names()
            .any(|name| name.is_ok_and(|n| n == "library/index/embeddings.sqlite")),
        "the search index is in the export"
    );

    // Import into a second, empty library and search there without any rebuilding.
    let target_dir = tempfile::tempdir().expect("tempdir");
    let target_paths = DbPaths::from_base_dir(target_dir.path().to_path_buf()).expect("paths");
    stage_import(&target_paths, &zip).expect("stage");
    assert!(apply_import(&target_paths).expect("staged").restored);
    let restored = open_library_in(target_dir);
    assert!(
        restored.runtime.status().chunk_count > 0,
        "the imported index already has its passages"
    );
    let queued =
        queue_changed_sources(&restored.db, &restored.runtime, ScanMode::Thorough, &NoPace)
            .expect("scan");
    assert_eq!(queued, 0, "nothing needs to be read again after an import");
    assert_eq!(
        restored.search(&restored.runtime, MEANING_QUESTION).first(),
        Some(&(2, MatchedBy::Meaning))
    );
}

#[test]
fn a_missing_index_is_rebuilt_while_search_keeps_working_by_words() {
    let lib = library();
    let file = lib.add_pdf("paper.pdf", &PAPER_PAGES);
    lib.db
        .with_writer(|conn| enqueue_pdf_job(conn, &lib.ws, "extract_text", &file, 0, "{}"))
        .expect("queue");
    lib.work_until_idle();
    let path = index_file(&lib.paths.library_dir);
    assert!(path.exists());

    // The file is deleted while the app is closed.
    lib.runtime.close_index();
    std::fs::remove_file(&path).expect("delete the index");
    let reopened = EmbeddingRuntime::new(lib.paths.library_dir.clone(), None);

    // Before the model loads, and with no index, the same search finds the word matches.
    assert!(!reopened.is_ready());
    let by_words = lib.search(&reopened, "stabilizer");
    assert_eq!(by_words.first(), Some(&(2, MatchedBy::Words)));
    assert!(lib.search(&reopened, MEANING_QUESTION).is_empty());

    // The index comes back by itself.
    reopened.prepare();
    assert!(reopened.is_ready());
    assert_eq!(reopened.status().chunk_count, 0);
    let rebuilt = Library {
        runtime: reopened.clone(),
        ..lib
    };
    rebuilt.work_until_idle();
    assert!(reopened.status().chunk_count > 0);
    assert_eq!(
        rebuilt.search(&reopened, MEANING_QUESTION).first(),
        Some(&(2, MatchedBy::Meaning))
    );
}

#[test]
fn the_worker_thread_reads_and_indexes_a_pdf_without_being_asked() {
    let lib = library();
    lib.add_pdf("paper.pdf", &PAPER_PAGES);
    let control = WorkerControl::new(false);
    control.set_duty_percent(100);
    let handle = notebarn_lib::queue::worker::start(
        lib.db.clone(),
        control.clone(),
        lib.runtime.clone(),
        notebarn_lib::queue::control::AiJobSlot::new(),
    );

    let started = Instant::now();
    let found = loop {
        let found = lib.search(&lib.runtime, MEANING_QUESTION);
        if !found.is_empty() {
            break found;
        }
        assert!(
            started.elapsed() < Duration::from_secs(60),
            "the worker never indexed the PDF"
        );
        std::thread::sleep(Duration::from_millis(500));
    };
    control.stop();
    handle.join().expect("the worker stops");
    assert_eq!(found.first(), Some(&(2, MatchedBy::Meaning)));
}

/// Search by meaning must not be able to reach the network. This checks the code and the
/// dependencies; a recorded network capture of the installed app is the founder's run.
#[test]
fn nothing_in_search_by_meaning_can_reach_the_network() {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
    let forbidden = [
        "reqwest",
        "ureq",
        "hyper",
        "TcpStream",
        "UdpSocket",
        "http://",
        "https://",
        "hf_hub",
        "huggingface",
        "ApiClient",
    ];
    let mut files = vec![
        root.join("src/search/hybrid.rs"),
        root.join("src/ai/retrieval.rs"),
    ];
    for entry in std::fs::read_dir(root.join("src/search/embedding")).expect("dir") {
        files.push(entry.expect("entry").path());
    }
    for file in files {
        let text = std::fs::read_to_string(&file).expect("read");
        // A test module may name things it forbids; the shipped code may not.
        let shipped = text.split("#[cfg(test)]").next().unwrap_or(&text);
        for word in forbidden {
            assert!(
                !shipped.contains(word),
                "{} mentions `{word}`; search by meaning must not use the network",
                file.display()
            );
        }
    }

    // The tokenizer's download feature pulls in a Hugging Face client; it must stay off.
    let lock = std::fs::read_to_string(root.join("Cargo.lock")).expect("lockfile");
    assert!(
        !lock.contains("name = \"hf-hub\""),
        "tokenizers was built with its download feature"
    );
    let manifest = std::fs::read_to_string(root.join("Cargo.toml")).expect("manifest");
    let tokenizers_line = manifest
        .lines()
        .find(|l| l.starts_with("tokenizers"))
        .expect("a tokenizers dependency");
    assert!(tokenizers_line.contains("default-features = false"));
    assert!(!tokenizers_line.contains("http"));
}
