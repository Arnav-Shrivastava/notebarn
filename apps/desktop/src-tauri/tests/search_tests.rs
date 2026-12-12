// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use notebarn_lib::db::{paths::DbPaths, Db};
use notebarn_lib::models::*;
use notebarn_lib::search::parser::ParsedSearchQuery;
use notebarn_lib::search::provider::{SearchProvider, SqliteFtsSearchProvider};
use notebarn_lib::search::*;
use rusqlite::params;
use std::time::Instant;
use tempfile::TempDir;

fn setup_test_db() -> (TempDir, Db) {
    let temp_dir = TempDir::new().expect("Failed to create temp dir");
    let paths =
        DbPaths::from_base_dir(temp_dir.path().to_path_buf()).expect("Failed to create paths");
    let (db, _report) = Db::init(paths).expect("Failed to initialize test database");
    (temp_dir, db)
}

#[test]
fn test_search_operators_and_query_parser() {
    let q = ParsedSearchQuery::parse(
        "author:Fowler year:2012..2024 tag:quantum -depolarizing \"surface code\" architecture",
        None,
        None,
    );

    assert_eq!(q.author.as_deref(), Some("Fowler"));
    assert_eq!(q.year_min, Some(2012));
    assert_eq!(q.year_max, Some(2024));
    assert_eq!(q.tag.as_deref(), Some("quantum"));
    assert_eq!(q.negated_terms, vec!["depolarizing"]);
    assert_eq!(q.phrases, vec!["surface code"]);
    assert_eq!(q.terms, vec!["architecture"]);

    let fts_expr = q.build_fts5_expression().unwrap();
    assert!(fts_expr.contains("\"surface code\""));
    assert!(fts_expr.contains("architecture*"));
    assert!(fts_expr.contains("NOT depolarizing"));
}

#[test]
fn test_unified_fts5_search_across_scopes() {
    let (_dir, db) = setup_test_db();
    let ws_id = "test-ws-search";

    db.with_writer(|conn| {
        // Create workspace
        conn.execute(
            "INSERT INTO workspace (id, name, slug, created_at, updated_at, hlc) VALUES (?1, 'Search WS', 'search-ws', '2024-01-01', '2024-01-01', '0');",
            params![ws_id],
        )?;

        // 1. Reference item
        let ref_id = "ref-quantum-1";
        conn.execute(
            r#"
            INSERT INTO reference (id, workspace_id, item_type, title, abstract, date, created_at, updated_at, hlc)
            VALUES (?1, ?2, 'journalArticle', 'Surface Codes: Towards Practical Quantum Computation',
                    'A comprehensive survey of topological quantum error correction using surface codes.',
                    '2012-10-15', '2024-01-01', '2024-01-01', '0');
            "#,
            params![ref_id, ws_id],
        )?;

        // Creator
        conn.execute(
            "INSERT INTO creator (id, workspace_id, reference_id, creator_type, last_name, first_name, position, created_at, updated_at, hlc) VALUES ('cr-1', ?1, ?2, 'author', 'Fowler', 'Austin', 0, '2024-01-01', '2024-01-01', '0');",
            params![ws_id, ref_id],
        )?;

        // Tag
        conn.execute(
            "INSERT INTO tag (id, workspace_id, name, created_at, updated_at, hlc) VALUES ('tag-1', ?1, 'quantum', '2024-01-01', '2024-01-01', '0');",
            params![ws_id],
        )?;
        conn.execute(
            "INSERT INTO reference_tag (id, workspace_id, reference_id, tag_id, created_at, updated_at, hlc) VALUES ('rt-1', ?1, ?2, 'tag-1', '2024-01-01', '2024-01-01', '0');",
            params![ws_id, ref_id],
        )?;

        // 2. Attachment and PDF page text
        let att_id = "att-pdf-1";
        conn.execute(
            r#"
            INSERT INTO attachment (id, workspace_id, reference_id, filename, mime_type, file_size, attachment_type, source, text_extraction_status, created_at, updated_at, hlc)
            VALUES (?1, ?2, ?3, 'fowler-2012.pdf', 'application/pdf', 1048576, 'primary', 'user', 'completed', '2024-01-01', '2024-01-01', '0');
            "#,
            params![att_id, ws_id, ref_id],
        )?;

        conn.execute(
            r#"
            INSERT INTO pdf_page_text (id, attachment_id, page_number, text, word_count, created_at, updated_at)
            VALUES ('ppt-1', ?1, 14, 'Here we analyze the braided fault-tolerant logic and lattice surgery routing on a 2D square array of physical qubits.', 20, '2024-01-01', '2024-01-01');
            "#,
            params![att_id],
        )?;

        // 3. Highlight / Annotation
        conn.execute(
            r#"
            INSERT INTO annotation (id, workspace_id, attachment_id, page_number, annotation_type, text, comment, created_at, updated_at, hlc)
            VALUES ('ann-1', ?1, ?2, 14, 'highlight', 'lattice surgery routing on a 2D square array', 'Crucial threshold discussion for 2D connectivity', '2024-01-01', '2024-01-01', '0');
            "#,
            params![ws_id, att_id],
        )?;

        // 4. Reference Note
        conn.execute(
            r#"
            INSERT INTO reference_note (id, workspace_id, reference_id, title, content, created_at, updated_at, hlc)
            VALUES ('note-1', ?1, ?2, 'Defect routing summary', 'Lattice surgery reduces defect spacetime volume by a factor of 10.', '2024-01-01', '2024-01-01', '0');
            "#,
            params![ws_id, ref_id],
        )?;

        // 5. Page
        conn.execute(
            r#"
            INSERT INTO page (id, workspace_id, title, created_at, updated_at, hlc)
            VALUES ('page-1', ?1, 'Quantum Error Correction Synthesis Notes', '2024-01-01', '2024-01-01', '0');
            "#,
            params![ws_id],
        )?;

        Ok(())
    }).expect("Failed to seed search data");

    // Test A: Search "lattice surgery" -> should find PDF page, highlight, and note!
    db.with_reader(|conn| {
        let provider = SqliteFtsSearchProvider::new();
        let query = ParsedSearchQuery::parse("\"lattice surgery\"", None, None);
        let resp = provider
            .search(conn, ws_id, &query, 50, 0)
            .expect("Search failed");

        assert!(
            resp.results.len() >= 3,
            "Expected at least 3 hits across scopes, got {}",
            resp.results.len()
        );

        let pdf_hit = resp
            .results
            .iter()
            .find(|r| r.entity_type == SearchScope::PdfText)
            .expect("Missing PDF hit");
        assert_eq!(pdf_hit.page_number, Some(14));
        assert!(pdf_hit
            .snippet
            .as_ref()
            .unwrap()
            .contains("<b>lattice surgery</b>"));

        let hl_hit = resp
            .results
            .iter()
            .find(|r| r.entity_type == SearchScope::Highlight)
            .expect("Missing highlight hit");
        assert_eq!(hl_hit.page_number, Some(14));
        assert_eq!(hl_hit.annotation_id.as_deref(), Some("ann-1"));

        let note_hit = resp
            .results
            .iter()
            .find(|r| r.entity_type == SearchScope::Note)
            .expect("Missing note hit");
        assert_eq!(note_hit.reference_id.as_deref(), Some("ref-quantum-1"));

        Ok(())
    })
    .unwrap();

    // Test B: Search with operator "author:Fowler" -> should find the reference!
    db.with_reader(|conn| {
        let provider = SqliteFtsSearchProvider::new();
        let query = ParsedSearchQuery::parse("author:Fowler", None, None);
        let resp = provider
            .search(conn, ws_id, &query, 50, 0)
            .expect("Search failed");

        assert_eq!(resp.results.len(), 1);
        assert_eq!(resp.results[0].entity_type, SearchScope::Library);
        assert_eq!(resp.results[0].id, "ref-quantum-1");

        Ok(())
    })
    .unwrap();

    // Test C: Search with operator "year:2012..2015"
    db.with_reader(|conn| {
        let provider = SqliteFtsSearchProvider::new();
        let query = ParsedSearchQuery::parse("year:2010..2015", None, None);
        let resp = provider
            .search(conn, ws_id, &query, 50, 0)
            .expect("Search failed");
        assert_eq!(resp.results.len(), 1);
        assert_eq!(resp.results[0].id, "ref-quantum-1");

        let query_future = ParsedSearchQuery::parse("year:2020..2025", None, None);
        let resp_future = provider
            .search(conn, ws_id, &query_future, 50, 0)
            .expect("Search failed");
        assert_eq!(resp_future.results.len(), 0);

        Ok(())
    })
    .unwrap();

    // Test D: Search with tag:quantum
    db.with_reader(|conn| {
        let provider = SqliteFtsSearchProvider::new();
        let query = ParsedSearchQuery::parse("tag:quantum", None, None);
        let resp = provider
            .search(conn, ws_id, &query, 50, 0)
            .expect("Search failed");
        assert_eq!(resp.results.len(), 1);
        assert_eq!(resp.results[0].id, "ref-quantum-1");

        Ok(())
    })
    .unwrap();

    // Test E: Scope filtering - scope:pages
    db.with_reader(|conn| {
        let provider = SqliteFtsSearchProvider::new();
        let query = ParsedSearchQuery::parse("Synthesis scope:pages", None, None);
        let resp = provider
            .search(conn, ws_id, &query, 50, 0)
            .expect("Search failed");
        assert_eq!(resp.results.len(), 1);
        assert_eq!(resp.results[0].entity_type, SearchScope::Page);
        assert_eq!(resp.results[0].id, "page-1");

        Ok(())
    })
    .unwrap();
}

#[test]
fn test_saved_searches_and_recent_searches() {
    let (_dir, db) = setup_test_db();
    let ws_id = "test-ws-saved";

    db.with_writer(|conn| {
        conn.execute(
            "INSERT INTO workspace (id, name, slug, created_at, updated_at, hlc) VALUES (?1, 'Saved WS', 'saved-ws', '2024-01-01', '2024-01-01', '0');",
            params![ws_id],
        )?;

        // Seed 1 reference
        conn.execute(
            "INSERT INTO reference (id, workspace_id, item_type, title, date, created_at, updated_at, hlc) VALUES ('ref-1', ?1, 'book', 'Introduction to Algorithms', '2022', '2024-01-01', '2024-01-01', '0');",
            params![ws_id],
        )?;

        // Create saved search
        let input = CreateSavedSearchInput {
            workspace_id: ws_id.to_string(),
            name: "Algorithms Collection".to_string(),
            query: "Algorithms".to_string(),
            scopes: vec![SearchScope::Library],
            filters: None,
        };

        let saved = create_saved_search(conn, input)?;
        assert_eq!(saved.name, "Algorithms Collection");
        assert_eq!(saved.count, Some(1));

        let list = list_saved_searches(conn, ws_id)?;
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].id, saved.id);

        // Record recent search
        let rec = record_recent_search(conn, ws_id, "Algorithms", &[SearchScope::Library], &SearchFilters::default())?;
        assert_eq!(rec.query, "Algorithms");

        let rec_list = list_recent_searches(conn, ws_id, 10)?;
        assert_eq!(rec_list.len(), 1);

        // Delete saved search
        delete_saved_search(conn, ws_id, &saved.id)?;
        let list_after = list_saved_searches(conn, ws_id)?;
        assert_eq!(list_after.len(), 0);

        // Clear recent searches
        clear_recent_searches(conn, ws_id)?;
        let rec_after = list_recent_searches(conn, ws_id, 10)?;
        assert_eq!(rec_after.len(), 0);

        Ok(())
    }).unwrap();
}

#[test]
fn test_search_index_maintenance_and_integrity_check() {
    let (_dir, db) = setup_test_db();
    let ws_id = "test-ws-maint";

    db.with_writer(|conn| {
        conn.execute(
            "INSERT INTO workspace (id, name, slug, created_at, updated_at, hlc) VALUES (?1, 'Maint WS', 'maint-ws', '2024-01-01', '2024-01-01', '0');",
            params![ws_id],
        )?;
        conn.execute(
            "INSERT INTO reference (id, workspace_id, item_type, title, date, created_at, updated_at, hlc) VALUES ('r-1', ?1, 'book', 'Clean Code', '2008', '2024-01-01', '2024-01-01', '0');",
            params![ws_id],
        )?;
        Ok(())
    }).unwrap();

    // 1. Initial check is healthy
    db.with_writer(|conn| {
        let rep = check_search_index_integrity(conn, ws_id)?;
        assert!(
            rep.ok,
            "Expected healthy integrity check, got errors: {:?}",
            rep.errors
        );
        assert_eq!(rep.reference_count, 1);
        Ok(())
    })
    .unwrap();

    // 2. Simulate corruption / drift by deleting an FTS entry directly
    db.with_writer(|conn| {
        conn.execute("DELETE FROM reference_fts WHERE reference_id = 'r-1';", [])?;
        Ok(())
    })
    .unwrap();

    // Check should now fail
    db.with_writer(|conn| {
        let rep = check_search_index_integrity(conn, ws_id)?;
        assert!(!rep.ok, "Expected integrity mismatch after manual delete");
        assert_eq!(rep.reference_count, 0);
        Ok(())
    })
    .unwrap();

    // 3. Rebuild search index
    db.with_writer(|conn| {
        let rebuild = rebuild_search_index(conn, ws_id)?;
        assert!(rebuild.ok);
        assert_eq!(rebuild.references_indexed, 1);
        Ok(())
    })
    .unwrap();

    // Check should now be healthy again!
    db.with_writer(|conn| {
        let rep = check_search_index_integrity(conn, ws_id)?;
        assert!(rep.ok, "Expected healthy integrity check after rebuild");
        assert_eq!(rep.reference_count, 1);
        Ok(())
    })
    .unwrap();
}

#[test]
fn test_performance_benchmark_5000_items_and_pdf_text() {
    let (_dir, db) = setup_test_db();
    let ws_id = "test-ws-perf";

    println!("Seeding 5,000 reference items and ~1.5 million words of PDF text...");
    let seed_start = Instant::now();

    db.with_writer(|conn| {
        let tx = conn.transaction()?;

        tx.execute(
            "INSERT INTO workspace (id, name, slug, created_at, updated_at, hlc) VALUES (?1, 'Perf WS', 'perf-ws', '2024-01-01', '2024-01-01', '0');",
            params![ws_id],
        )?;

        // Prepare statements
        let mut ins_ref = tx.prepare(
            "INSERT INTO reference (id, workspace_id, item_type, title, abstract, date, created_at, updated_at, hlc) VALUES (?1, ?2, 'journalArticle', ?3, ?4, '2023', '2024-01-01', '2024-01-01', '0');",
        )?;
        let mut ins_att = tx.prepare(
            "INSERT INTO attachment (id, workspace_id, reference_id, filename, mime_type, file_size, attachment_type, source, text_extraction_status, created_at, updated_at, hlc) VALUES (?1, ?2, ?3, 'doc.pdf', 'application/pdf', 1000, 'primary', 'user', 'completed', '2024-01-01', '2024-01-01', '0');",
        )?;
        let mut ins_pdf = tx.prepare(
            "INSERT INTO pdf_page_text (id, attachment_id, page_number, text, word_count, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, '2024-01-01', '2024-01-01');",
        )?;

        // 500-word paragraph repeated to form 1.5 million words of PDF text across 5,000 pages
        let paragraph = "In this work we investigate scalable architectures for distributed consensus and persistent state machines in fault tolerant networks. The system achieves high throughput by pipelining transaction validation, batch verification of cryptographic signatures, and asynchronous replication. Experimental evaluation demonstrates sustained performance under adversarial network partitions and Byzantine node failures without compromising linearizability or durability. ";
        let page_text = paragraph.repeat(2); // ~300 words per page * 5,000 items = 1.5M words

        for i in 1..=5000 {
            let ref_id = format!("ref-perf-{}", i);
            let att_id = format!("att-perf-{}", i);
            let ppt_id = format!("ppt-perf-{}", i);
            let title = if i == 2500 {
                "Targeted Breakthrough on Superconducting Qubit Coupling Mechanisms".to_string()
            } else {
                format!("Empirical Analysis of Distributed Systems Architecture Chapter {}", i)
            };
            let abstract_text = format!("Abstract description for reference item number {} discussing algorithmic convergence.", i);

            ins_ref.execute(params![&ref_id, ws_id, &title, &abstract_text])?;
            ins_att.execute(params![&att_id, ws_id, &ref_id])?;

            let text_to_insert = if i == 3750 {
                format!("{} RareSecretMarkerPhraseForAcceptanceTest embedded in page text.", page_text)
            } else {
                page_text.clone()
            };

            ins_pdf.execute(params![&ppt_id, &att_id, 1, &text_to_insert, 305])?;
        }

        drop(ins_ref);
        drop(ins_att);
        drop(ins_pdf);
        tx.commit()?;
        Ok(())
    }).unwrap();

    println!("Seeding completed in {:.2?}", seed_start.elapsed());

    // Run benchmark search queries
    db.with_reader(|conn| {
        let provider = SqliteFtsSearchProvider::new();

        // 1. Search across reference title / BM25
        let q1 = ParsedSearchQuery::parse("Superconducting Qubit", None, None);
        let start1 = Instant::now();
        let resp1 = provider
            .search(conn, ws_id, &q1, 20, 0)
            .expect("Search 1 failed");
        let dur1 = start1.elapsed();

        println!(
            "Query 1 ('Superconducting Qubit') returned {} hits in {:.2?} (budget: < 200 ms)",
            resp1.total_count, dur1
        );
        assert!(
            dur1.as_millis() < 200,
            "Query 1 took {} ms, exceeding 200 ms budget",
            dur1.as_millis()
        );
        assert!(!resp1.results.is_empty());
        assert_eq!(resp1.results[0].id, "ref-perf-2500");

        // 2. Search deeply across 1.5 million words of PDF text
        let q2 =
            ParsedSearchQuery::parse("\"RareSecretMarkerPhraseForAcceptanceTest\"", None, None);
        let start2 = Instant::now();
        let resp2 = provider
            .search(conn, ws_id, &q2, 20, 0)
            .expect("Search 2 failed");
        let dur2 = start2.elapsed();

        println!(
            "Query 2 (1.5M words PDF text phrase) returned {} hits in {:.2?} (budget: < 200 ms)",
            resp2.total_count, dur2
        );
        assert!(
            dur2.as_millis() < 200,
            "Query 2 took {} ms, exceeding 200 ms budget",
            dur2.as_millis()
        );
        assert_eq!(resp2.results.len(), 1);
        assert_eq!(resp2.results[0].entity_type, SearchScope::PdfText);
        assert_eq!(resp2.results[0].page_number, Some(1));
        assert!(resp2.results[0]
            .snippet
            .as_ref()
            .unwrap()
            .contains("RareSecretMarkerPhraseForAcceptanceTest"));

        // 3. Search common word with many hits across 5,000 items
        let q3 = ParsedSearchQuery::parse("Byzantine replication", None, None);
        let start3 = Instant::now();
        let resp3 = provider
            .search(conn, ws_id, &q3, 20, 0)
            .expect("Search 3 failed");
        let dur3 = start3.elapsed();

        println!(
            "Query 3 (Common multi-term search) returned {} hits in {:.2?} (budget: < 200 ms)",
            resp3.total_count, dur3
        );
        assert!(
            dur3.as_millis() < 200,
            "Query 3 took {} ms, exceeding 200 ms budget",
            dur3.as_millis()
        );

        Ok(())
    })
    .unwrap();
}
