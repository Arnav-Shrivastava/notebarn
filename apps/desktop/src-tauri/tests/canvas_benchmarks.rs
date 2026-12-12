// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Opening a 5,000-item, 3,500-connector canvas: the load the webview waits for before it builds
//! its spatial index. Founder decision P-8 sets the target at 300 ms in a release build. Run
//! `cargo test --release --test canvas_benchmarks -- --nocapture` for the real numbers; debug
//! builds only guard against gross regressions.

mod common;

use common::canvas_seed::{generate, seed_canvas, Mulberry32, BENCH_SEED};
use notebarn_lib::db::canvas::{
    apply_canvas_changes, create_canvas, create_canvas_from_collection, create_canvas_items,
    get_canvas_item_signals, list_canvas_contents, resolve_canvas_item_sources,
};
use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::models::{
    generate_hlc, generate_uuidv7, now_rfc3339, ApplyCanvasChangesInput, CanvasFromCollectionInput,
    CanvasItem, CreateCanvasInput, CreateCanvasItemsInput, CreateWorkspaceInput, NewCanvasItem,
};
use std::time::Instant;
use tempfile::tempdir;

const ITEMS: usize = 5_000;
const CONNECTORS: usize = 3_500;
const RUNS: usize = 5;
const OPEN_BUDGET_MS: f64 = if cfg!(debug_assertions) {
    3_000.0
} else {
    300.0
};

/// One step over every item must feel instant: well under one frame of a slow screen.
const APPLY_BUDGET_MS: f64 = if cfg!(debug_assertions) {
    5_000.0
} else {
    500.0
};

fn median(mut v: Vec<f64>) -> f64 {
    v.sort_by(|a, b| a.partial_cmp(b).unwrap());
    v[v.len() / 2]
}

#[test]
fn generator_matches_the_typescript_golden_values() {
    // The same numbers are asserted in packages/core/src/canvas/bench-data.test.ts.
    let mut rng = Mulberry32::new(1);
    let first: Vec<f64> = (0..3).map(|_| rng.next_f64()).collect();
    assert_eq!(
        first,
        [0.6270739405881613, 0.002735721180215478, 0.5274470399599522]
    );
    let (items, links) = generate(BENCH_SEED, 5_000, 3_500);
    assert_eq!(items.len(), 5_000);
    assert_eq!(links.len(), 3_500);
    let images = items.iter().filter(|i| i.image).count();
    assert_eq!(images, 1_232, "about a quarter are images");
    assert_eq!(
        (items[0].x, items[0].y, items[0].height, items[0].image),
        (28.0, 14.0, 180.0, false)
    );
    assert_eq!(items[0].text.split(' ').count(), 36);
    assert_eq!((links[0].from, links[0].to), (3_823, 3_936));
    assert_eq!((links[3_499].from, links[3_499].to), (454, 490));
}

#[test]
fn opening_a_5000_item_canvas_is_within_budget() {
    let dir = tempdir().unwrap();
    let paths = DbPaths::from_base_dir(dir.path().to_path_buf()).unwrap();
    let (db, _) = Db::init(paths).unwrap();
    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Bench".into(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .unwrap()
    .id;
    let seed_start = Instant::now();
    let canvas_id = seed_canvas(&db, &ws, ITEMS, CONNECTORS);
    let seed_ms = seed_start.elapsed().as_secs_f64() * 1000.0;

    let mut open = Vec::new();
    for _ in 0..RUNS {
        let t = Instant::now();
        let contents = list_canvas_contents(&db, &canvas_id).unwrap();
        open.push(t.elapsed().as_secs_f64() * 1000.0);
        assert_eq!(contents.items.len(), ITEMS);
        assert_eq!(contents.connectors.len(), CONNECTORS);
    }
    let mut resolve = Vec::new();
    for _ in 0..RUNS {
        let t = Instant::now();
        let states = resolve_canvas_item_sources(&db, &canvas_id).unwrap();
        resolve.push(t.elapsed().as_secs_f64() * 1000.0);
        assert!(!states.is_empty());
    }
    let build = if cfg!(debug_assertions) {
        "debug"
    } else {
        "release"
    };
    let open_ms = median(open.clone());
    println!(
        "canvas_benchmarks ({build}): seed {ITEMS} items + {CONNECTORS} connectors in {seed_ms:.0} ms; \
         list_canvas_contents median {open_ms:.1} ms (runs {open:.1?}); \
         resolve_canvas_item_sources median {:.1} ms; budget {OPEN_BUDGET_MS} ms",
        median(resolve)
    );
    assert!(
        open_ms < OPEN_BUDGET_MS,
        "opening a {ITEMS}-item canvas took {open_ms:.1} ms (budget {OPEN_BUDGET_MS} ms)"
    );
}

fn as_new(i: &CanvasItem, dx: f64) -> NewCanvasItem {
    NewCanvasItem {
        id: Some(i.id.clone()),
        item_type: i.item_type.clone(),
        source_id: i.source_id.clone(),
        source_type: i.source_type.clone(),
        source_snapshot: i.source_snapshot.clone(),
        x: i.x + dx,
        y: i.y,
        width: i.width,
        height: i.height,
        content: i.content.clone(),
        style: i.style.clone(),
        order_key: Some(i.order_key.clone()),
        parent_item_id: i.parent_item_id.clone(),
        group_id: i.group_id.clone(),
        is_locked: Some(i.is_locked),
        text_preview: i.text_preview.clone(),
    }
}

/// Prompt 4.3 R11: a step that touches every item (Ctrl+A, then a move, a delete or an undo) is
/// one transaction. Reports the time to write 5,000 rows each way.
#[test]
fn a_step_over_5000_items_is_one_transaction_within_budget() {
    let dir = tempdir().unwrap();
    let paths = DbPaths::from_base_dir(dir.path().to_path_buf()).unwrap();
    let (db, _) = Db::init(paths).unwrap();
    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Bench".into(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .unwrap()
    .id;
    let canvas_id = seed_canvas(&db, &ws, ITEMS, CONNECTORS);
    let contents = list_canvas_contents(&db, &canvas_id).unwrap();
    let ids: Vec<String> = contents.items.iter().map(|i| i.id.clone()).collect();

    let mut moves = Vec::new();
    let mut deletes = Vec::new();
    let mut restores = Vec::new();
    for run in 0..RUNS {
        let dx = 10.0 * (run + 1) as f64;
        let t = Instant::now();
        apply_canvas_changes(
            &db,
            ApplyCanvasChangesInput {
                workspace_id: ws.clone(),
                canvas_id: canvas_id.clone(),
                put_items: contents.items.iter().map(|i| as_new(i, dx)).collect(),
                ..Default::default()
            },
        )
        .unwrap();
        moves.push(t.elapsed().as_secs_f64() * 1000.0);

        let t = Instant::now();
        apply_canvas_changes(
            &db,
            ApplyCanvasChangesInput {
                workspace_id: ws.clone(),
                canvas_id: canvas_id.clone(),
                delete_item_ids: ids.clone(),
                ..Default::default()
            },
        )
        .unwrap();
        deletes.push(t.elapsed().as_secs_f64() * 1000.0);

        let t = Instant::now();
        apply_canvas_changes(
            &db,
            ApplyCanvasChangesInput {
                workspace_id: ws.clone(),
                canvas_id: canvas_id.clone(),
                put_items: contents.items.iter().map(|i| as_new(i, dx)).collect(),
                ..Default::default()
            },
        )
        .unwrap();
        restores.push(t.elapsed().as_secs_f64() * 1000.0);
    }
    let after = list_canvas_contents(&db, &canvas_id).unwrap();
    assert_eq!(
        after.items.len(),
        ITEMS,
        "every item is back after the last restore"
    );
    assert_eq!(after.connectors.len(), CONNECTORS);
    let build = if cfg!(debug_assertions) {
        "debug"
    } else {
        "release"
    };
    let (mv, del, res) = (
        median(moves.clone()),
        median(deletes.clone()),
        median(restores.clone()),
    );
    println!(
        "canvas_benchmarks ({build}): apply_canvas_changes over {ITEMS} items: move median {mv:.1} ms          (runs {moves:.1?}); delete median {del:.1} ms; restore (undo) median {res:.1} ms; budget {APPLY_BUDGET_MS} ms"
    );
    for (what, ms) in [("move", mv), ("delete", del), ("restore", res)] {
        assert!(
            ms < APPLY_BUDGET_MS,
            "a {what} step over {ITEMS} items took {ms:.1} ms (budget {APPLY_BUDGET_MS} ms)"
        );
    }
}

/// Writes benchmark canvases (500, 2,000 and 5,000 cards) into the library at
/// `NOTEBARN_DATA_DIR`, for timing the real desktop app. Refuses to run without that variable so
/// it can never touch a real library. Run:
/// `NOTEBARN_DATA_DIR=<empty folder> cargo test --release --test canvas_benchmarks -- --ignored seed_a_benchmark_library`
#[test]
#[ignore]
fn seed_a_benchmark_library_for_real_app_runs() {
    let dir = std::env::var_os(notebarn_lib::db::paths::DATA_DIR_VARIABLE)
        .filter(|d| !d.is_empty())
        .expect("Set NOTEBARN_DATA_DIR to an empty, throwaway folder first.");
    let paths = DbPaths::from_base_dir(std::path::PathBuf::from(dir)).unwrap();
    let (db, _) = Db::init(paths).unwrap();
    let ws = match notebarn_lib::db::workspaces::list_workspaces(&db)
        .unwrap()
        .into_iter()
        .next()
    {
        Some(ws) => ws.id,
        None => {
            create_workspace(
                &db,
                CreateWorkspaceInput {
                    name: "Benchmark".into(),
                    slug: None,
                    icon: None,
                    description: None,
                },
            )
            .unwrap()
            .id
        }
    };
    for (items, connectors) in [(500, 350), (2_000, 1_400), (ITEMS, CONNECTORS)] {
        let id = seed_canvas(&db, &ws, items, connectors);
        println!("seeded canvas {id} with {items} cards and {connectors} connectors");
    }
    db.checkpoint().unwrap();
}

/// Prompt 4.5 R4: the tags and links of 5,000 canvas items come from one query. 5,000 paper cards
/// sit on 5,000 papers; every paper has two of 80 tags; 3,500 `link` rows and 1,500 paper relations
/// join papers. Reports the time and what came back.
#[test]
fn item_signals_for_5000_items_are_read_in_one_query() {
    let dir = tempdir().unwrap();
    let paths = DbPaths::from_base_dir(dir.path().to_path_buf()).unwrap();
    let (db, _) = Db::init(paths).unwrap();
    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Signals".into(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .unwrap()
    .id;
    let seed_start = Instant::now();
    let papers: Vec<String> = (0..ITEMS).map(|_| generate_uuidv7()).collect();
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let stamp = now_rfc3339();
        let tags: Vec<String> = (0..80).map(|_| generate_uuidv7()).collect();
        for (n, tag) in tags.iter().enumerate() {
            tx.execute(
                "INSERT INTO tag (id, workspace_id, name, created_at, updated_at, hlc)                  VALUES (?1, ?2, ?3, ?4, ?4, ?5)",
                rusqlite::params![tag, ws, format!("tag{n}"), stamp, generate_hlc("node0")],
            )?;
        }
        for (n, id) in papers.iter().enumerate() {
            tx.execute(
                "INSERT INTO reference (id, workspace_id, item_type, title, created_at,                      updated_at, hlc) VALUES (?1, ?2, 'journalArticle', ?3, ?4, ?4, ?5)",
                rusqlite::params![id, ws, format!("Paper {n}"), stamp, generate_hlc("node0")],
            )?;
            for tag in [&tags[n % 80], &tags[(n * 7 + 3) % 80]] {
                tx.execute(
                    "INSERT OR IGNORE INTO reference_tag (id, workspace_id, reference_id, tag_id,                          created_at, updated_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6)",
                    rusqlite::params![
                        generate_uuidv7(),
                        ws,
                        id,
                        tag,
                        stamp,
                        generate_hlc("node0")
                    ],
                )?;
            }
        }
        for n in 0..3_500usize {
            tx.execute(
                "INSERT INTO link (id, workspace_id, source_id, source_type, target_id,                      target_type, link_type, created_at, updated_at, hlc)                  VALUES (?1, ?2, ?3, 'reference', ?4, 'reference', 'cites', ?5, ?5, ?6)",
                rusqlite::params![
                    generate_uuidv7(),
                    ws,
                    papers[n % ITEMS],
                    papers[(n * 13 + 1) % ITEMS],
                    stamp,
                    generate_hlc("node0"),
                ],
            )?;
        }
        for n in 0..1_500usize {
            tx.execute(
                "INSERT OR IGNORE INTO reference_relation (id, workspace_id, source_reference_id,                      target_reference_id, relation_type, created_at, updated_at, hlc)                  VALUES (?1, ?2, ?3, ?4, 'related', ?5, ?5, ?6)",
                rusqlite::params![
                    generate_uuidv7(),
                    ws,
                    papers[(n * 3) % ITEMS],
                    papers[(n * 11 + 2) % ITEMS],
                    stamp,
                    generate_hlc("node0"),
                ],
            )?;
        }
        tx.commit()?;
        Ok(())
    })
    .unwrap();
    let canvas = create_canvas(
        &db,
        CreateCanvasInput {
            workspace_id: ws.clone(),
            name: "Signals".into(),
            description: None,
            icon: None,
            order_key: None,
        },
    )
    .unwrap();
    let items: Vec<NewCanvasItem> = (0..ITEMS)
        .map(|n| NewCanvasItem {
            item_type: "reference".into(),
            source_type: Some("reference".into()),
            source_id: Some(papers[n].clone()),
            source_snapshot: Some(r#"{"title":"Paper"}"#.into()),
            x: (n % 100) as f64 * 320.0,
            y: (n / 100) as f64 * 260.0,
            width: 240.0,
            height: 120.0,
            ..Default::default()
        })
        .collect();
    create_canvas_items(
        &db,
        CreateCanvasItemsInput {
            workspace_id: ws.clone(),
            canvas_id: canvas.id.clone(),
            items,
        },
    )
    .unwrap();
    let seed_ms = seed_start.elapsed().as_secs_f64() * 1000.0;

    let mut times = Vec::new();
    let mut last = Vec::new();
    for _ in 0..RUNS {
        let t = Instant::now();
        last = get_canvas_item_signals(&db, &canvas.id).unwrap();
        times.push(t.elapsed().as_secs_f64() * 1000.0);
    }
    let with_tags = last.iter().filter(|s| !s.tags.is_empty()).count();
    let with_links = last
        .iter()
        .filter(|s| !s.linked_item_ids.is_empty())
        .count();
    let pairs: usize = last.iter().map(|s| s.linked_item_ids.len()).sum();
    let build = if cfg!(debug_assertions) {
        "debug"
    } else {
        "release"
    };
    let ms = median(times.clone());
    println!(
        "canvas_benchmarks ({build}): seed {ITEMS} papers and paper cards in {seed_ms:.0} ms;          get_canvas_item_signals median {ms:.1} ms (runs {times:.1?}); {} items listed,          {with_tags} with tags, {with_links} with links, {pairs} directed link pairs; budget {OPEN_BUDGET_MS} ms",
        last.len()
    );
    assert_eq!(with_tags, ITEMS, "every card sits on a tagged paper");
    assert!(with_links > 0);
    assert!(
        ms < OPEN_BUDGET_MS,
        "reading signals for {ITEMS} items took {ms:.1} ms (budget {OPEN_BUDGET_MS} ms)"
    );
}

/// Prompt 4.6 R3: "Canvas from collection" on a collection of 5,000 papers, with and without their
/// highlights, is one transaction. Reports both times and what was made.
#[test]
fn a_canvas_from_a_5000_paper_collection_is_made_in_one_transaction() {
    let dir = tempdir().unwrap();
    let paths = DbPaths::from_base_dir(dir.path().to_path_buf()).unwrap();
    let (db, _) = Db::init(paths).unwrap();
    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Collection".into(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .unwrap()
    .id;
    let seed_start = Instant::now();
    let collection = generate_uuidv7();
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let stamp = now_rfc3339();
        tx.execute(
            "INSERT INTO collection (id, workspace_id, name, created_at, updated_at, hlc)              VALUES (?1, ?2, 'Five thousand', ?3, ?3, ?4)",
            rusqlite::params![collection, ws, stamp, generate_hlc("node0")],
        )?;
        for n in 0..ITEMS {
            let paper = generate_uuidv7();
            tx.execute(
                "INSERT INTO reference (id, workspace_id, item_type, title, date, created_at,                      updated_at, hlc) VALUES (?1, ?2, 'journalArticle', ?3, '2020-01-01', ?4, ?4, ?5)",
                rusqlite::params![paper, ws, format!("Paper {n:05}"), stamp, generate_hlc("node0")],
            )?;
            tx.execute(
                "INSERT INTO collection_item (id, workspace_id, collection_id, reference_id,                      created_at, updated_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6)",
                rusqlite::params![
                    generate_uuidv7(),
                    ws,
                    collection,
                    paper,
                    stamp,
                    generate_hlc("node0")
                ],
            )?;
            let attachment = generate_uuidv7();
            tx.execute(
                "INSERT INTO attachment (id, workspace_id, reference_id, filename, mime_type,                      file_size, created_at, updated_at, hlc)                  VALUES (?1, ?2, ?3, 'paper.pdf', 'application/pdf', 1, ?4, ?4, ?5)",
                rusqlite::params![attachment, ws, paper, stamp, generate_hlc("node0")],
            )?;
            for page in 1..=2 {
                tx.execute(
                    "INSERT INTO annotation (id, workspace_id, attachment_id, page_number,                          annotation_type, text, color, created_at, updated_at, hlc)                      VALUES (?1, ?2, ?3, ?4, 'highlight', 'A quoted passage', 'yellow', ?5, ?5, ?6)",
                    rusqlite::params![
                        generate_uuidv7(),
                        ws,
                        attachment,
                        page,
                        stamp,
                        generate_hlc("node0")
                    ],
                )?;
            }
        }
        tx.commit()?;
        Ok(())
    })
    .unwrap();
    let seed_ms = seed_start.elapsed().as_secs_f64() * 1000.0;

    let plain_start = Instant::now();
    let plain = create_canvas_from_collection(
        &db,
        CanvasFromCollectionInput {
            workspace_id: ws.clone(),
            collection_id: collection.clone(),
            include_subcollections: false,
            include_highlights: false,
        },
    )
    .unwrap();
    let plain_ms = plain_start.elapsed().as_secs_f64() * 1000.0;
    let with_start = Instant::now();
    let with = create_canvas_from_collection(
        &db,
        CanvasFromCollectionInput {
            workspace_id: ws.clone(),
            collection_id: collection,
            include_subcollections: false,
            include_highlights: true,
        },
    )
    .unwrap();
    let with_ms = with_start.elapsed().as_secs_f64() * 1000.0;
    let build = if cfg!(debug_assertions) {
        "debug"
    } else {
        "release"
    };
    println!(
        "canvas_benchmarks ({build}): seeded {ITEMS} papers with {} highlights in {seed_ms:.0} ms;          canvas from collection: {plain_ms:.0} ms for {} cards; with highlights {with_ms:.0} ms for          {} papers and {} highlight cards",
        ITEMS * 2,
        plain.paper_count,
        with.paper_count,
        with.highlight_count
    );
    assert_eq!(plain.paper_count as usize, ITEMS);
    assert_eq!(with.highlight_count as usize, ITEMS * 2);
    assert_eq!(
        list_canvas_contents(&db, &plain.canvas.id)
            .unwrap()
            .items
            .len(),
        ITEMS
    );
    // 5,000 sections, 5,000 paper cards and 10,000 highlight cards.
    assert_eq!(
        list_canvas_contents(&db, &with.canvas.id)
            .unwrap()
            .items
            .len(),
        ITEMS * 4
    );
    let budget = if cfg!(debug_assertions) {
        60_000.0
    } else {
        5_000.0
    };
    assert!(plain_ms < budget && with_ms < budget, "took too long");
}
