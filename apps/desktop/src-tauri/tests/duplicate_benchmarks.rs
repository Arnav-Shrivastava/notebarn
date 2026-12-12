// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use std::time::Instant;

use notebarn_lib::db::{self, Db};
use notebarn_lib::models::{generate_hlc, now_rfc3339, CreateWorkspaceInput};
use rusqlite::params;
use tempfile::tempdir;

fn setup_bench_db() -> (Db, tempfile::TempDir) {
    let dir = tempdir().expect("Failed to create tempdir");
    let base_path = dir.path().to_path_buf();
    let paths = db::DbPaths::from_base_dir(base_path).expect("Failed to create paths");
    let (db, _) = Db::init(paths).expect("Failed to init database");
    (db, dir)
}

#[test]
fn test_detect_duplicates_benchmark_20000_items_under_5s() {
    let (db, _dir) = setup_bench_db();
    let ws = db::workspaces::create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Duplicate Benchmark WS".to_string(),
            slug: None,
            description: None,
            icon: None,
        },
    )
    .expect("Failed to create workspace");

    println!("Seeding 20,000 items with planted duplicates...");
    let seed_start = Instant::now();
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    db.with_writer(|conn| {
        let tx = conn.transaction()?;

        // Fast batch insert of 20,000 references
        {
            let mut ref_stmt = tx.prepare(
                r#"
                INSERT INTO reference (
                    id, workspace_id, item_type, title, date, publication_title,
                    doi, created_at, updated_at, hlc
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8, ?9);
                "#,
            )?;

            let mut ident_stmt = tx.prepare(
                r#"
                INSERT INTO reference_identifier (
                    id, workspace_id, reference_id, identifier_type, value,
                    normalized_value, is_canonical, created_at, updated_at, hlc
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, ?7, ?7, ?8);
                "#,
            )?;

            let mut creator_stmt = tx.prepare(
                r#"
                INSERT INTO creator (
                    id, workspace_id, reference_id, creator_type, first_name,
                    last_name, literal_name, position, created_at, updated_at, hlc
                ) VALUES (?1, ?2, ?3, 'author', ?4, ?5, NULL, 0, ?6, ?6, ?7);
                "#,
            )?;

            // 1. Plant 500 identifier duplicate pairs (1,000 items)
            for i in 0..500 {
                let id_a = format!("ref-doi-{i}-a");
                let id_b = format!("ref-doi-{i}-b");
                let doi = format!("10.1038/nature{:05}", i);
                let title_a = format!("High-throughput sequencing analysis of genome region {i}");
                let title_b =
                    format!("High-throughput sequencing analysis of genome region {i} (Preprint)");
                let author_last = format!("Smith{:04}", i);

                ref_stmt.execute(params![
                    id_a,
                    ws.id,
                    "journalArticle",
                    title_a,
                    "2021",
                    "Nature",
                    doi,
                    now,
                    hlc
                ])?;
                ident_stmt.execute(params![
                    format!("ident-{i}-a"),
                    ws.id,
                    id_a,
                    "doi",
                    doi,
                    doi,
                    now,
                    hlc
                ])?;
                creator_stmt.execute(params![
                    format!("cr-{i}-a"),
                    ws.id,
                    id_a,
                    "Alice",
                    author_last,
                    now,
                    hlc
                ])?;

                ref_stmt.execute(params![
                    id_b,
                    ws.id,
                    "journalArticle",
                    title_b,
                    "2021",
                    "Nature",
                    doi,
                    now,
                    hlc
                ])?;
                ident_stmt.execute(params![
                    format!("ident-{i}-b"),
                    ws.id,
                    id_b,
                    "doi",
                    doi,
                    doi,
                    now,
                    hlc
                ])?;
                creator_stmt.execute(params![
                    format!("cr-{i}-b"),
                    ws.id,
                    id_b,
                    "A.",
                    author_last,
                    now,
                    hlc
                ])?;
            }

            // 2. Plant 500 fuzzy title duplicate pairs (1,000 items) with matching author and year
            for i in 0..500 {
                let id_a = format!("ref-fuzzy-{i}-a");
                let id_b = format!("ref-fuzzy-{i}-b");
                let author_last = format!("Silver{:04}", i);
                let title_a =
                    format!("Deep Reinforcement Learning for Robotic Manipulation Task Number {i}");
                let title_b =
                    format!("Deep Reinforcement Learning for Robotic Manipulation Task No {i}");

                ref_stmt.execute(params![
                    id_a,
                    ws.id,
                    "conferencePaper",
                    title_a,
                    "2022",
                    "ICRA",
                    Option::<String>::None,
                    now,
                    hlc
                ])?;
                creator_stmt.execute(params![
                    format!("cr-f-{i}-a"),
                    ws.id,
                    id_a,
                    "David",
                    author_last,
                    now,
                    hlc
                ])?;

                ref_stmt.execute(params![
                    id_b,
                    ws.id,
                    "conferencePaper",
                    title_b,
                    "2022",
                    "ICRA",
                    Option::<String>::None,
                    now,
                    hlc
                ])?;
                creator_stmt.execute(params![
                    format!("cr-f-{i}-b"),
                    ws.id,
                    id_b,
                    "D.",
                    author_last,
                    now,
                    hlc
                ])?;
            }

            // 3. Plant 18,000 unique distinct items
            for i in 0..18000 {
                let id = format!("ref-uniq-{i}");
                let title = format!(
                    "Unique Research Analysis in Academic Field {} Paper {}",
                    i % 100,
                    i
                );
                let year = (1980 + (i % 44)).to_string();
                let last_name = format!("Researcher{:05}", i);

                ref_stmt.execute(params![
                    id,
                    ws.id,
                    "book",
                    title,
                    year,
                    "Academic Press",
                    Option::<String>::None,
                    now,
                    hlc
                ])?;
                creator_stmt.execute(params![
                    format!("cr-u-{i}"),
                    ws.id,
                    id,
                    "John",
                    last_name,
                    now,
                    hlc
                ])?;
            }
        }

        tx.commit()?;
        Ok(())
    })
    .expect("Failed to seed items");

    println!(
        "Seeded 20,000 items in {:.2} ms. Starting duplicate detection benchmark...",
        seed_start.elapsed().as_secs_f64() * 1000.0
    );

    // BENCHMARK: Run duplicate detection on 20,000 items
    let bench_start = Instant::now();
    let groups = db::duplicates::detect_duplicates(&db, &ws.id, Some(0.70))
        .expect("Failed to detect duplicates");
    let bench_elapsed = bench_start.elapsed();

    println!(
        "DETECT DUPLICATES 20,000 ITEMS BENCHMARK RESULT: {:.2} ms (budget: 5,000 ms), found {} duplicate groups",
        bench_elapsed.as_secs_f64() * 1000.0,
        groups.len()
    );

    // Assert accuracy and performance budget
    assert!(
        bench_elapsed.as_secs_f64() < 5.0,
        "Duplicate detection on 20,000 items must finish under 5 s, took {:.2} s",
        bench_elapsed.as_secs_f64()
    );

    assert!(
        groups.len() >= 1000,
        "Should find at least 1,000 duplicate groups (found {})",
        groups.len()
    );

    // With thousands of preprints the preprint and published pass has work to do too.
    db.with_writer(|conn| {
        conn.execute(
            "UPDATE reference SET item_type = 'preprint' WHERE id LIKE 'ref-uniq-1%' \
             OR id LIKE 'ref-fuzzy-%-a'",
            [],
        )?;
        Ok(())
    })
    .expect("Mark preprints");
    let preprint_start = Instant::now();
    let with_preprints = db::duplicates::detect_duplicates(&db, &ws.id, Some(0.70))
        .expect("Failed to detect duplicates");
    let preprint_elapsed = preprint_start.elapsed();
    println!(
        "DETECT DUPLICATES WITH PREPRINTS: {:.2} ms (budget: 5,000 ms), found {} duplicate groups",
        preprint_elapsed.as_secs_f64() * 1000.0,
        with_preprints.len()
    );
    assert!(preprint_elapsed.as_secs_f64() < 5.0);
    assert!(with_preprints.len() >= 1000);

    // Source notes for the whole library, as the Library does in the background when it opens.
    use notebarn_lib::integrity::source_hints::notes;
    let first = Instant::now();
    let written = notes::refresh(&db, &ws.id, None, true).expect("Work out notes");
    println!(
        "SOURCE NOTES, FIRST RUN ON 20,000 ITEMS: {:.2} ms, {written} notes written",
        first.elapsed().as_secs_f64() * 1000.0
    );
    let again = Instant::now();
    let changed = notes::refresh(&db, &ws.id, None, true).expect("Work out notes again");
    println!(
        "SOURCE NOTES, NOTHING CHANGED: {:.2} ms",
        again.elapsed().as_secs_f64() * 1000.0
    );
    assert_eq!(changed, 0);
    let one = Instant::now();
    notes::view(&db, "ref-doi-1-a").expect("One reference");
    println!(
        "SOURCE NOTES, ONE REFERENCE PANEL: {:.2} ms",
        one.elapsed().as_secs_f64() * 1000.0
    );
    assert!(one.elapsed().as_secs_f64() < 0.5);
}
