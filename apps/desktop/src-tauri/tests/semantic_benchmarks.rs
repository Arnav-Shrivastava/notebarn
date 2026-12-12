// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Numbers for search by meaning (Prompt 6.3 R10). Slow, so they are ignored by default:
//!
//! `cargo test --test semantic_benchmarks -- --ignored --nocapture --test-threads=1`
//!
//! The figures are printed; `docs/ai.md` records the ones from the last run, with the date and the
//! machine. Nothing here asserts a speed except the budgets the product promises.

use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::filestore::attach_file;
use notebarn_lib::models::{CreateWorkspaceInput, SavePageYjsUpdateInput};
use notebarn_lib::queue::control::WorkerControl;
use notebarn_lib::reader::extractor::create_test_pdf_bytes;
use notebarn_lib::search::embedding::indexer::{index_source, NoPace};
use notebarn_lib::search::embedding::sources::{self, SourceKind};
use notebarn_lib::search::embedding::store::{index_file, IndexStore, NewChunk};
use notebarn_lib::search::embedding::EmbeddingRuntime;
use notebarn_lib::search::parser::ParsedSearchQuery;
use notebarn_lib::search::{all_scopes, HybridSearchProvider, SearchProvider};
use std::time::{Duration, Instant};

const WORDS: &[&str] = &[
    "analysis",
    "results",
    "model",
    "participants",
    "significant",
    "method",
    "data",
    "framework",
    "evidence",
    "network",
    "learning",
    "treatment",
    "effect",
    "sample",
    "measurement",
    "variable",
    "theory",
    "approach",
    "performance",
    "outcome",
    "system",
    "process",
    "structure",
    "function",
    "population",
    "temperature",
    "algorithm",
    "protein",
    "climate",
    "economic",
    "policy",
    "survey",
    "experiment",
    "hypothesis",
    "correlation",
    "regression",
    "distribution",
    "estimate",
    "control",
    "clinical",
    "genome",
    "signal",
    "energy",
    "transport",
    "language",
    "memory",
    "behaviour",
    "cognitive",
    "neural",
    "quantum",
    "material",
    "surface",
    "pressure",
    "velocity",
    "design",
    "intervention",
    "baseline",
    "cohort",
    "outcomes",
    "mechanism",
    "pathway",
    "expression",
    "the",
    "of",
    "and",
    "in",
    "to",
    "was",
    "were",
    "that",
    "with",
    "for",
    "this",
    "which",
    "between",
];

/// Deterministic text of `count` words.
fn text(seed: u64, count: usize) -> String {
    let mut state = seed
        .wrapping_mul(6364136223846793005)
        .wrapping_add(1442695040888963407);
    (0..count)
        .map(|_| {
            state = state
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            WORDS[(state >> 33) as usize % WORDS.len()]
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn percentile(sorted: &[f64], p: f64) -> f64 {
    let index = ((sorted.len() as f64 - 1.0) * p).round() as usize;
    sorted[index.min(sorted.len() - 1)]
}

fn summary(mut ms: Vec<f64>) -> String {
    ms.sort_by(f64::total_cmp);
    format!(
        "n={} p50={:.1} ms p95={:.1} ms max={:.1} ms",
        ms.len(),
        percentile(&ms, 0.5),
        percentile(&ms, 0.95),
        ms.last().copied().unwrap_or(0.0)
    )
}

fn library() -> (tempfile::TempDir, DbPaths, Db, String) {
    let dir = tempfile::tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(dir.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths.clone()).expect("init db");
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
    (dir, paths, db, ws)
}

/// The nearest-neighbour search over the index of a large library: 60,000 passages is about
/// 20,000 PDF pages. The vectors are random (this measures the search and the file, not the model).
#[test]
#[ignore = "benchmark"]
fn nearest_neighbour_search_at_20000_pages() {
    let dir = tempfile::tempdir().expect("tempdir");
    let (mut store, _) = IndexStore::open(&index_file(dir.path()), "bench").expect("index");
    let mut state = 12345u64;
    let mut random_vector = || -> Vec<f32> {
        let mut v: Vec<f32> = (0..384)
            .map(|_| {
                state = state
                    .wrapping_mul(6364136223846793005)
                    .wrapping_add(1442695040888963407);
                ((state >> 40) as f32 / (1u64 << 24) as f32) - 0.5
            })
            .collect();
        let norm = v.iter().map(|x| x * x).sum::<f32>().sqrt();
        v.iter_mut().for_each(|x| *x /= norm);
        v
    };
    let started = Instant::now();
    for batch in 0..60 {
        let items: Vec<(NewChunk, Vec<f32>)> = (0..1000)
            .map(|i| {
                (
                    NewChunk {
                        workspace_id: "ws".into(),
                        source_type: "pdf_pages".into(),
                        source_id: format!("att-{}", (batch * 1000 + i) / 60),
                        reference_id: None,
                        attachment_id: None,
                        page_number: Some(i as i64),
                        char_start: 0,
                        char_end: 100,
                        text_hash: format!("{batch}-{i}"),
                    },
                    random_vector(),
                )
            })
            .collect();
        store.insert_chunks(&items).expect("insert");
    }
    println!(
        "inserted 60,000 passages in {:.1} s",
        started.elapsed().as_secs_f64()
    );
    let size = std::fs::metadata(index_file(dir.path()))
        .expect("file")
        .len();
    println!(
        "index file: {:.1} MB for 60,000 passages",
        size as f64 / 1_048_576.0
    );

    let mut times = Vec::new();
    for _ in 0..60 {
        let query = random_vector();
        let t = Instant::now();
        let hits = store.nearest(&query, 60, None).expect("nearest");
        times.push(t.elapsed().as_secs_f64() * 1000.0);
        assert_eq!(hits.len(), 60);
    }
    println!("nearest 60 of 60,000: {}", summary(times));
}

/// A 5,000-paper library: how long a hybrid search takes, end to end, with real embeddings.
#[test]
#[ignore = "benchmark"]
fn hybrid_search_on_5000_items() {
    let (_dir, paths, db, ws) = library();
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        for i in 0..5000u64 {
            tx.execute(
                "INSERT INTO reference (id, workspace_id, item_type, title, abstract, created_at, \
                 updated_at, hlc) VALUES (?1, ?2, 'journalArticle', ?3, ?4, '2026-12-01T00:00:00.000Z', \
                 '2026-12-01T00:00:00.000Z', 'h')",
                rusqlite::params![format!("ref-{i}"), ws, text(i, 8), text(i + 100_000, 70)],
            )?;
        }
        tx.commit()?;
        Ok(())
    })
    .expect("insert");
    let runtime = EmbeddingRuntime::new(paths.library_dir.clone(), None);
    let load = Instant::now();
    runtime.prepare();
    println!(
        "model check and load: {:.2} s",
        load.elapsed().as_secs_f64()
    );
    assert!(runtime.is_ready());

    let started = Instant::now();
    let live = db
        .with_reader(|c| sources::live_sources(c, &ws))
        .expect("sources");
    assert_eq!(live.len(), 5000);
    let mut one = Vec::new();
    for source in &live {
        let t = Instant::now();
        db.with_reader(|c| {
            index_source(&runtime, c, SourceKind::Reference, &source.id, &NoPace).expect("index");
            Ok(())
        })
        .expect("read");
        one.push(t.elapsed().as_secs_f64() * 1000.0);
    }
    println!(
        "indexed 5,000 papers (title and abstract) in {:.1} s; per paper {}",
        started.elapsed().as_secs_f64(),
        summary(one)
    );
    println!(
        "index: {} passages, file {:.1} MB",
        runtime.status().chunk_count,
        std::fs::metadata(index_file(&paths.library_dir))
            .expect("file")
            .len() as f64
            / 1_048_576.0
    );

    let provider = HybridSearchProvider::new(runtime.clone());
    let questions = [
        "analysis of results",
        "neural network learning",
        "effect of treatment on outcome",
        "quantum system energy",
        "climate and temperature",
        "protein expression pathway",
        "economic policy survey",
        "memory and cognitive behaviour",
        "regression estimate",
        "sample of participants",
        "clinical cohort baseline",
        "signal transport mechanism",
    ];
    let mut times = Vec::new();
    for round in 0..5 {
        for question in questions {
            let query = ParsedSearchQuery::parse(question, Some(all_scopes()), None);
            let t = Instant::now();
            let response = db
                .with_reader(|c| provider.search(c, &ws, &query, 50, 0))
                .expect("search");
            let ms = t.elapsed().as_secs_f64() * 1000.0;
            if round > 0 {
                times.push(ms);
            }
            assert!(response.results.len() <= 50);
        }
    }
    let mut sorted = times.clone();
    sorted.sort_by(f64::total_cmp);
    println!("hybrid search over 5,000 papers: {}", summary(times));
    assert!(
        percentile(&sorted, 0.95) < 200.0,
        "the budget is a p95 under 200 ms"
    );
}

/// The background worker busy on PDFs while pages are saved: how long a save waits for the
/// database. Also prints how fast the worker reads and indexes.
#[test]
#[ignore = "benchmark"]
fn saving_pages_while_the_worker_reads_and_indexes_pdfs() {
    let (_dir, paths, db, ws) = library();
    const PDFS: usize = 20;
    const PAGES: usize = 20;
    for p in 0..PDFS {
        let pages: Vec<String> = (0..PAGES)
            .map(|g| text((p * 1000 + g) as u64, 380))
            .collect();
        let refs: Vec<&str> = pages.iter().map(String::as_str).collect();
        let path = paths.base_dir.join(format!("bench-{p}.pdf"));
        std::fs::write(&path, create_test_pdf_bytes("", &refs).expect("pdf")).expect("write");
        db.with_writer(|c| attach_file(c, &paths.library_dir, &ws, None, &path, "copy"))
            .expect("attach");
    }
    let page_id = {
        let page = notebarn_lib::db::pages::create_page(
            &db,
            notebarn_lib::models::CreatePageInput {
                workspace_id: ws.clone(),
                title: "Typing".into(),
                parent_page_id: None,
                icon: None,
                cover_url: None,
                position: None,
                order_key: None,
                page_font: None,
                width: None,
                is_locked: None,
            },
        )
        .expect("page");
        page.id
    };
    let runtime = EmbeddingRuntime::new(paths.library_dir.clone(), None);
    let control = WorkerControl::new(false);
    let started = Instant::now();
    let handle = notebarn_lib::queue::worker::start(
        db.clone(),
        control.clone(),
        runtime.clone(),
        notebarn_lib::queue::control::AiJobSlot::new(),
    );

    // Type: save the page every 40 ms (a fast typist's debounced saves) while the worker runs.
    let mut waits = Vec::new();
    let mut n = 0u64;
    let finished = loop {
        let t = Instant::now();
        notebarn_lib::db::pages::save_page_yjs_update(
            &db,
            SavePageYjsUpdateInput {
                workspace_id: ws.clone(),
                page_id: page_id.clone(),
                update_binary: vec![1, 2, 3, (n % 250) as u8],
                plain_text: Some(text(n, 200)),
            },
        )
        .expect("save");
        waits.push(t.elapsed().as_secs_f64() * 1000.0);
        n += 1;
        std::thread::sleep(Duration::from_millis(40));
        let status = notebarn_lib::queue::worker::status(&db, &control).expect("status");
        let indexed = runtime.status();
        if started.elapsed() > Duration::from_secs(9 * 60)
            || (indexed.available
                && status.queued + status.running == 0
                && indexed.source_count as usize >= PDFS)
        {
            break started.elapsed();
        }
    };
    control.stop();
    handle.join().expect("worker stops");
    let status = runtime.status();
    println!(
        "worker read and indexed {} PDFs ({} pages) in {:.0} s: {} passages, {:.2} passages/s",
        PDFS,
        PDFS * PAGES,
        finished.as_secs_f64(),
        status.chunk_count,
        status.chunk_count as f64 / finished.as_secs_f64()
    );
    println!("page saves while the worker ran: {}", summary(waits));
}

/// The whole job on a big library: 1,000 PDFs of 20 pages are added, the worker reads and indexes
/// them with a person typing, and nothing else runs. It takes hours, so it prints a line every two
/// minutes. It stops by itself after 10 hours. Memory and processor time are sampled from outside
/// (`Get-Process`), because the test itself only knows time, counts and file sizes.
///
/// Run it with `cargo test --release`-like settings if you want the shipped speed; the figures in
/// `docs/ai.md` say which profile they came from.
#[test]
#[ignore = "benchmark: hours"]
fn one_thousand_pdfs_read_and_indexed_in_the_background() {
    const PDFS: usize = 1000;
    const PAGES: usize = 20;
    let (_dir, paths, db, ws) = library();

    let adding = Instant::now();
    for p in 0..PDFS {
        let pages: Vec<String> = (0..PAGES)
            .map(|g| text((p * 1000 + g) as u64, 380))
            .collect();
        let refs: Vec<&str> = pages.iter().map(String::as_str).collect();
        let path = paths.base_dir.join(format!("bench-{p}.pdf"));
        std::fs::write(&path, create_test_pdf_bytes("", &refs).expect("pdf")).expect("write");
        db.with_writer(|c| attach_file(c, &paths.library_dir, &ws, None, &path, "copy"))
            .expect("attach");
        std::fs::remove_file(&path).expect("remove the source copy");
    }
    println!(
        "added {PDFS} PDFs ({} pages) in {:.0} s",
        PDFS * PAGES,
        adding.elapsed().as_secs_f64()
    );

    let page_id = notebarn_lib::db::pages::create_page(
        &db,
        notebarn_lib::models::CreatePageInput {
            workspace_id: ws.clone(),
            title: "Typing".into(),
            parent_page_id: None,
            icon: None,
            cover_url: None,
            position: None,
            order_key: None,
            page_font: None,
            width: None,
            is_locked: None,
        },
    )
    .expect("page")
    .id;

    let runtime = EmbeddingRuntime::new(paths.library_dir.clone(), None);
    let control = WorkerControl::new(false);
    let started = Instant::now();
    let handle = notebarn_lib::queue::worker::start(
        db.clone(),
        control.clone(),
        runtime.clone(),
        notebarn_lib::queue::control::AiJobSlot::new(),
    );

    let mut waits = Vec::new();
    let mut n = 0u64;
    let mut last_line = Instant::now();
    let limit = Duration::from_secs(10 * 3600);
    let finished = loop {
        let t = Instant::now();
        notebarn_lib::db::pages::save_page_yjs_update(
            &db,
            SavePageYjsUpdateInput {
                workspace_id: ws.clone(),
                page_id: page_id.clone(),
                update_binary: vec![1, 2, 3, (n % 250) as u8],
                plain_text: Some(text(n, 200)),
            },
        )
        .expect("save");
        waits.push(t.elapsed().as_secs_f64() * 1000.0);
        n += 1;
        std::thread::sleep(Duration::from_millis(100));

        let status = notebarn_lib::queue::worker::status(&db, &control).expect("status");
        let indexed = runtime.status();
        if last_line.elapsed() >= Duration::from_secs(120) {
            last_line = Instant::now();
            println!(
                "[{:>6.0} s] jobs queued {} running {} | PDFs indexed {} | passages {} | index {:.1} MB",
                started.elapsed().as_secs_f64(),
                status.queued,
                status.running,
                indexed.source_count,
                indexed.chunk_count,
                std::fs::metadata(index_file(&paths.library_dir))
                    .map(|m| m.len() as f64 / 1_048_576.0)
                    .unwrap_or(0.0)
            );
        }
        if started.elapsed() > limit
            || (indexed.available
                && status.queued + status.running == 0
                && indexed.source_count as usize >= PDFS)
        {
            break started.elapsed();
        }
    };
    control.stop();
    handle.join().expect("worker stops");

    let status = runtime.status();
    let index_mb = std::fs::metadata(index_file(&paths.library_dir))
        .expect("index file")
        .len() as f64
        / 1_048_576.0;
    println!(
        "RESULT: {PDFS} PDFs ({} pages) read and indexed in {:.0} s ({:.2} h): {} passages, {:.2} passages/s, index {index_mb:.1} MB, {} PDFs indexed",
        PDFS * PAGES,
        finished.as_secs_f64(),
        finished.as_secs_f64() / 3600.0,
        status.chunk_count,
        status.chunk_count as f64 / finished.as_secs_f64(),
        status.source_count
    );
    println!(
        "RESULT: page saves while the worker ran: {}",
        summary(waits)
    );

    // Searching the finished index.
    let provider = HybridSearchProvider::new(runtime.clone());
    let questions = [
        "analysis of results",
        "neural network learning",
        "effect of treatment on outcome",
        "quantum system energy",
        "climate and temperature",
        "regression estimate",
    ];
    let mut times = Vec::new();
    for round in 0..5 {
        for question in questions {
            let query = ParsedSearchQuery::parse(question, Some(all_scopes()), None);
            let t = Instant::now();
            db.with_reader(|c| provider.search(c, &ws, &query, 50, 0))
                .expect("search");
            if round > 0 {
                times.push(t.elapsed().as_secs_f64() * 1000.0);
            }
        }
    }
    println!(
        "RESULT: hybrid search over the full library: {}",
        summary(times)
    );
}
