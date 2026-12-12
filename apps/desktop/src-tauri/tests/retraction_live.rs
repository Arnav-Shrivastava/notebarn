// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! One download of the real Retraction Watch list, on demand only.
//!
//! It never runs in `cargo test` (it is `#[ignore]`d) and refuses to start unless
//! `RETRACTION_LIVE=1` is set. It probes the size, downloads the file to a temporary folder,
//! builds the list with the real parser, prints the row count and the counts per nature, then asks
//! again with the stored `ETag` to see whether the server answers "not modified". No library, no
//! reference and no DOI is involved: the only request is to the public file. The numbers are for
//! `docs/phase-7-tracker.md`.
//!
//! Run it with:
//! `RETRACTION_LIVE=1 cargo test --test retraction_live -- --ignored --nocapture`

use std::time::Instant;

use notebarn_lib::db::references::create_item;
use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::models::{CreateItemInput, CreateWorkspaceInput};
use notebarn_lib::retraction::alerts::match_library;
use notebarn_lib::retraction::download::{Fetched, HttpListSource, ListSource, Validators};
use notebarn_lib::retraction::list_file::{self, ListReader, Source, PLAUSIBLE_MIN_ROWS};
use rusqlite::Connection;
use tempfile::tempdir;

#[tokio::test]
#[ignore = "downloads about 65 MB from the public list host; run on demand with RETRACTION_LIVE=1"]
async fn the_real_list_downloads_parses_and_is_not_downloaded_twice() {
    assert_eq!(
        std::env::var("RETRACTION_LIVE").as_deref(),
        Ok("1"),
        "set RETRACTION_LIVE=1 to download the real list"
    );
    let tmp = tempdir().unwrap();
    let source = HttpListSource::new();

    let probe = source.probe().await.expect("the probe");
    eprintln!("\n=== the real retraction list ===");
    eprintln!(
        "probe: Content-Length {:?}, ETag {:?}, Last-Modified {:?}",
        probe.content_length, probe.etag, probe.last_modified
    );

    let csv = tmp.path().join("download.csv");
    let started = Instant::now();
    let fetched = source
        .fetch(&csv, &Validators::default())
        .await
        .expect("the download");
    let download_seconds = started.elapsed().as_secs_f64();
    let Fetched::Saved {
        etag,
        last_modified,
        bytes,
    } = fetched
    else {
        panic!("a first download cannot be 'not modified'");
    };
    eprintln!("downloaded {bytes} bytes in {download_seconds:.1} s");

    let dest = list_file::list_path(tmp.path());
    let started = Instant::now();
    let info = list_file::build(
        &csv,
        &dest,
        &Source {
            url: notebarn_lib::retraction::download::LIST_URL.to_string(),
            etag: etag.clone(),
            last_modified: last_modified.clone(),
            size_bytes: bytes,
            downloaded_at: chrono::Utc::now().to_rfc3339(),
        },
        PLAUSIBLE_MIN_ROWS,
    )
    .expect("the real list builds");
    eprintln!(
        "built {} rows in {:.1} s; the list file is {} bytes",
        info.row_count,
        started.elapsed().as_secs_f64(),
        std::fs::metadata(&dest).unwrap().len()
    );

    let conn = Connection::open(&dest).unwrap();
    let mut stmt = conn
        .prepare("SELECT nature, COUNT(*) FROM notice GROUP BY nature ORDER BY 2 DESC")
        .unwrap();
    let rows = stmt
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))
        .unwrap();
    for row in rows {
        let (nature, count) = row.unwrap();
        eprintln!("  {nature:<24} {count}");
    }
    assert!(ListReader::open(&dest).is_some());

    // The same file again, with the stored validator.
    let again = source
        .fetch(
            &tmp.path().join("second.csv"),
            &Validators {
                etag,
                last_modified,
            },
        )
        .await
        .expect("the second request");
    eprintln!("second request with the stored validator: {again:?}");

    // How long the comparison takes for a large library: 10,000 references, 40 of which have a DOI
    // that the real list names (taken from the list itself), the rest a DOI that no list has.
    let known: Vec<String> = conn
        .prepare("SELECT DISTINCT original_doi FROM notice WHERE nature = 'retraction' AND original_doi IS NOT NULL LIMIT 40")
        .unwrap()
        .query_map([], |r| r.get::<_, String>(0))
        .unwrap()
        .map(Result::unwrap)
        .collect();
    assert_eq!(known.len(), 40);
    let lib = tempdir().unwrap();
    let (db, _) = Db::init(DbPaths::from_base_dir(lib.path().to_path_buf()).unwrap()).unwrap();
    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Live run".into(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .unwrap();
    for i in 0..10_000 {
        let doi = if i < known.len() {
            known[i].clone()
        } else {
            format!("10.9999/benchmark-{i}")
        };
        create_item(
            &db,
            CreateItemInput {
                workspace_id: ws.id.clone(),
                item_type: "journalArticle".into(),
                title: format!("Benchmark paper {i}"),
                abstract_text: None,
                publication_title: None,
                date: None,
                volume: None,
                issue: None,
                pages: None,
                publisher: None,
                language: None,
                doi: Some(doi),
                isbn: None,
                arxiv_id: None,
                pmid: None,
                url: None,
                citation_key: None,
                extra_fields: None,
                status: None,
                creators: None,
                collection_ids: None,
                tags: None,
            },
        )
        .unwrap();
    }
    let reader = ListReader::open(&dest).unwrap();
    let started = Instant::now();
    let summary = match_library(&db, &reader, "2026-12-04").unwrap();
    eprintln!(
        "compared 10,000 references with the real list in {:.0} ms: {} papers matched, {} new alerts, {} notifications",
        started.elapsed().as_secs_f64() * 1000.0,
        summary.papers_matched,
        summary.new_alerts,
        summary.notifications
    );
    let started = Instant::now();
    let again = match_library(&db, &reader, "2026-12-04").unwrap();
    eprintln!(
        "the same comparison again: {:.0} ms, {} new alerts",
        started.elapsed().as_secs_f64() * 1000.0,
        again.new_alerts
    );
    assert_eq!(again.new_alerts, 0);
}
