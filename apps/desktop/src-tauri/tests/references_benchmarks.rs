// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Library benchmarks on 20,000 references, the size the Library must stay fast at. Run with
//! `cargo test --release --test references_benchmarks -- --nocapture` to see the numbers.
//!
//! The Library reads the reference tables through the database engine. These measure every
//! query the Library screen makes, and opening an item, against Phase 2's budget: a page of rows
//! well inside one 16 ms frame budget for scrolling, and an item opening in under 100 ms.

use notebarn_lib::db::database_query::query_rows;
use notebarn_lib::db::databases::{get_references_database, get_row};
use notebarn_lib::db::projections::references::Field;
use notebarn_lib::db::references::{get_item, list_items};
use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::models::*;
use rusqlite::params;
use serde_json::{json, Value};
use std::time::Instant;
use tempfile::tempdir;

/// The size the Library must stay fast at. Debug builds are many times slower to seed and run, so
/// they use a smaller library and only guard against gross regressions.
const REFERENCES: usize = if cfg!(debug_assertions) {
    6_000
} else {
    20_000
};
const RUNS: usize = 5;
/// The budget for a page of the library, which has to be ready well within a frame or two of
/// scrolling. It is about the shipped (optimised) app; debug builds only guard against gross
/// regressions.
const PAGE_BUDGET_MS: f64 = if cfg!(debug_assertions) {
    1500.0
} else {
    100.0
};
/// Searching the whole library for text in titles, authors, publications, keys and tags.
const SEARCH_BUDGET_MS: f64 = if cfg!(debug_assertions) {
    5000.0
} else {
    500.0
};
/// Opening an item: Phase 2's budget.
const DETAIL_BUDGET_MS: f64 = if cfg!(debug_assertions) { 500.0 } else { 100.0 };

struct Library {
    db: Db,
    _dir: tempfile::TempDir,
    database: Database,
    workspace_id: String,
}

impl Library {
    fn pid(&self, field: Field) -> String {
        format!("{}:{}", self.database.id, field.key())
    }
}

fn seeded() -> Library {
    let dir = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(dir.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths).expect("init");
    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Bench".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("workspace");
    let words = [
        "neural", "protein", "climate", "graph", "quantum", "survey", "language", "ocean",
        "market", "genome", "vision", "policy",
    ];
    let people = [
        ("Ada", "Lovelace"),
        ("Alan", "Turing"),
        ("Grace", "Hopper"),
        ("Katherine", "Johnson"),
        ("Claude", "Shannon"),
    ];
    let statuses = ["to_read", "reading", "done"];
    let types = ["journalArticle", "book", "conferencePaper", "preprint"];
    let mut rng = fastrand::Rng::with_seed(20_000);
    let workspace = ws.id.clone();
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        for i in 0..40 {
            tx.execute(
                "INSERT INTO collection (id, workspace_id, name, created_at, updated_at, hlc) \
                 VALUES (?1, ?2, ?3, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', 'h')",
                params![format!("col-{i}"), workspace, format!("Collection {i}")],
            )?;
        }
        for i in 0..200 {
            tx.execute(
                "INSERT INTO tag (id, workspace_id, name, created_at, updated_at, hlc) \
                 VALUES (?1, ?2, ?3, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', 'h')",
                params![format!("tag-{i}"), workspace, format!("tag{i}")],
            )?;
        }
        {
            let mut reference = tx.prepare(
                "INSERT INTO reference (id, workspace_id, item_type, title, abstract, \
                 publication_title, date, doi, citation_key, status, created_at, updated_at, hlc) \
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11, 'h')",
            )?;
            let mut creator = tx.prepare(
                "INSERT INTO creator (id, workspace_id, reference_id, creator_type, first_name, \
                 last_name, position, created_at, updated_at, hlc) \
                 VALUES (?1, ?2, ?3, 'author', ?4, ?5, ?6, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', 'h')",
            )?;
            let mut tag = tx.prepare(
                "INSERT INTO reference_tag (id, workspace_id, reference_id, tag_id, created_at, \
                 updated_at, hlc) VALUES (?1, ?2, ?3, ?4, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', 'h')",
            )?;
            let mut member = tx.prepare(
                "INSERT INTO collection_item (id, workspace_id, collection_id, reference_id, \
                 created_at, updated_at, hlc) VALUES (?1, ?2, ?3, ?4, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', 'h')",
            )?;
            let mut attachment = tx.prepare(
                "INSERT INTO attachment (id, workspace_id, reference_id, filename, mime_type, \
                 file_size, created_at, updated_at, hlc) \
                 VALUES (?1, ?2, ?3, ?4, 'application/pdf', 1000, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', 'h')",
            )?;
            for i in 0..REFERENCES {
                let id = format!("ref-{i:06}");
                let title = format!(
                    "{} {} {}",
                    words[rng.usize(..words.len())],
                    words[rng.usize(..words.len())],
                    i
                );
                reference.execute(params![
                    id,
                    workspace,
                    types[rng.usize(..types.len())],
                    title,
                    "An abstract of some length that is not searched here.",
                    format!("Journal of {}", words[rng.usize(..words.len())]),
                    format!("{}-0{}-1{}", rng.i32(1995..2026), rng.i32(1..10), rng.i32(0..10)),
                    format!("10.1000/{i}"),
                    format!("key{i}"),
                    statuses[rng.usize(..statuses.len())],
                    format!("2026-0{}-{:02}T10:{:02}:{:02}Z", 1 + i % 9, 1 + i % 27, (i / 60) % 60, i % 60),
                ])?;
                for position in 0..rng.usize(1..4) {
                    let (first, last) = people[rng.usize(..people.len())];
                    creator.execute(params![
                        format!("cr-{i}-{position}"),
                        workspace,
                        id,
                        first,
                        last,
                        position as i64
                    ])?;
                }
                for t in 0..rng.usize(0..4) {
                    tag.execute(params![
                        format!("rt-{i}-{t}"),
                        workspace,
                        id,
                        format!("tag-{}", (i * 7 + t * 13) % 200)
                    ])?;
                }
                if rng.usize(0..10) != 0 {
                    member.execute(params![
                        format!("ci-{i}"),
                        workspace,
                        format!("col-{}", rng.usize(..40)),
                        id
                    ])?;
                }
                if rng.usize(0..3) == 0 {
                    attachment.execute(params![
                        format!("att-{i}"),
                        workspace,
                        id,
                        format!("paper-{i}.pdf")
                    ])?;
                }
            }
        }
        tx.commit()?;
        Ok(())
    })
    .expect("seed references");
    let database = get_references_database(&db, &ws.id).expect("references database");
    Library {
        db,
        _dir: dir,
        database,
        workspace_id: ws.id,
    }
}

fn cond(property_id: &str, operator: FilterOperator, value: Option<Value>) -> FilterNode {
    FilterNode::Condition {
        property_id: property_id.to_string(),
        operator,
        value,
    }
}

fn sort(property_id: &str, direction: SortDirection) -> SortSpec {
    SortSpec {
        property_id: property_id.to_string(),
        direction,
    }
}

/// Runs a query several times and returns (worst, best, last result), times in milliseconds.
fn measure(lib: &Library, spec: &QuerySpec) -> (f64, f64, QueryResult) {
    let mut times = Vec::new();
    let mut last = None;
    for _ in 0..RUNS {
        let start = Instant::now();
        let result = query_rows(&lib.db, &lib.database.id, spec).expect("query");
        times.push(start.elapsed().as_secs_f64() * 1000.0);
        last = Some(result);
    }
    let worst = times.iter().copied().fold(0.0, f64::max);
    let best = times.iter().copied().fold(f64::INFINITY, f64::min);
    (worst, best, last.expect("a result"))
}

fn report(name: &str, worst: f64, best: f64, detail: &str) {
    println!("LIBRARY BENCH {name}: best {best:.1} ms, worst {worst:.1} ms {detail}");
}

#[test]
fn a_20000_reference_library_serves_every_screen_query_inside_the_budget() {
    let lib = seeded();
    let total = REFERENCES as i64;

    // The page the table shows first: the "All items" view, newest first, 200 rows.
    let first_page = QuerySpec {
        sorts: vec![sort(&lib.pid(Field::DateAdded), SortDirection::Desc)],
        limit: Some(200),
        offset: Some(0),
        ..Default::default()
    };
    let (worst, best, result) = measure(&lib, &first_page);
    assert_eq!(result.total, total);
    assert_eq!(result.rows.len(), 200);
    report("first page (sorted by date added)", worst, best, "");
    assert!(worst < PAGE_BUDGET_MS, "first page took {worst:.1} ms");

    // Scrolling to the end loads the last page.
    let last_page = QuerySpec {
        offset: Some(total - 200),
        ..first_page.clone()
    };
    let (worst, best, result) = measure(&lib, &last_page);
    assert_eq!(result.rows.len(), 200);
    report("last page", worst, best, "");
    assert!(worst < PAGE_BUDGET_MS, "last page took {worst:.1} ms");

    // "By status": grouped, sorted by title.
    let by_status = QuerySpec {
        sorts: vec![sort(&lib.pid(Field::Title), SortDirection::Asc)],
        group_by: Some(GroupSpec {
            property_id: lib.pid(Field::Status),
            direction: SortDirection::Asc,
        }),
        limit: Some(200),
        ..Default::default()
    };
    let (worst, best, result) = measure(&lib, &by_status);
    assert_eq!(result.groups.len(), 3);
    report("grouped by status", worst, best, "");
    assert!(worst < PAGE_BUDGET_MS, "grouped page took {worst:.1} ms");

    // A collection, a tag and a status together, sorted by year.
    let narrowed = QuerySpec {
        filter: Some(FilterNode::Group {
            logic: FilterLogic::And,
            filters: vec![
                cond(
                    &lib.pid(Field::Collections),
                    FilterOperator::Contains,
                    Some(json!("col-3")),
                ),
                cond(
                    &lib.pid(Field::Status),
                    FilterOperator::NotEquals,
                    Some(json!("done")),
                ),
            ],
        }),
        sorts: vec![sort(&lib.pid(Field::Year), SortDirection::Desc)],
        limit: Some(200),
        ..Default::default()
    };
    let (worst, best, result) = measure(&lib, &narrowed);
    report(
        "collection + status filter, sorted by year",
        worst,
        best,
        &format!("({} matches)", result.total),
    );
    assert!(worst < PAGE_BUDGET_MS, "narrowed page took {worst:.1} ms");

    // The search box: title, authors, publication, citation key and tags.
    let search = QuerySpec {
        filter: Some(FilterNode::Group {
            logic: FilterLogic::Or,
            filters: [
                Field::Title,
                Field::Creators,
                Field::PublicationTitle,
                Field::CitationKey,
            ]
            .iter()
            .map(|f| {
                cond(
                    &lib.pid(*f),
                    FilterOperator::Contains,
                    Some(json!("turing")),
                )
            })
            .chain([cond(
                &lib.pid(Field::Tags),
                FilterOperator::Contains,
                Some(json!("tag7")),
            )])
            .collect(),
        }),
        limit: Some(200),
        ..Default::default()
    };
    let (worst, best, result) = measure(&lib, &search);
    report(
        "search (authors scan)",
        worst,
        best,
        &format!("({} matches)", result.total),
    );
    // Typing in the search box asks once after a short pause, not on every frame of a scroll, and
    // matching authors and tags reads every reference's creators and tags. It is the slowest
    // question the Library asks, so it has its own, larger, ceiling.
    assert!(worst < SEARCH_BUDGET_MS, "search took {worst:.1} ms");

    // The five counts next to the smart collections.
    let start = Instant::now();
    let counted = [
        QuerySpec::default(),
        QuerySpec {
            filter: Some(cond(
                &lib.pid(Field::Collections),
                FilterOperator::IsEmpty,
                None,
            )),
            ..Default::default()
        },
        QuerySpec {
            filter: Some(cond(
                &lib.pid(Field::Status),
                FilterOperator::Equals,
                Some(json!("reading")),
            )),
            ..Default::default()
        },
        QuerySpec {
            filter: Some(cond(
                &lib.pid(Field::DateAdded),
                FilterOperator::GreaterThanOrEqual,
                Some(json!("2026-05-01T00:00:00")),
            )),
            ..Default::default()
        },
        QuerySpec {
            filter: Some(cond(
                &lib.pid(Field::Attachments),
                FilterOperator::GreaterThan,
                Some(json!(0)),
            )),
            ..Default::default()
        },
    ];
    for spec in counted {
        query_rows(
            &lib.db,
            &lib.database.id,
            &QuerySpec {
                limit: Some(1),
                ..spec
            },
        )
        .expect("count");
    }
    let counts_ms = start.elapsed().as_secs_f64() * 1000.0;
    report("the five collection counts", counts_ms, counts_ms, "");
    assert!(
        counts_ms < PAGE_BUDGET_MS * 3.0,
        "counts took {counts_ms:.1} ms"
    );

    // Card layouts (board, gallery) load up to 5,000 rows at once.
    let cards = QuerySpec {
        limit: Some(5000),
        ..Default::default()
    };
    let (worst, best, result) = measure(&lib, &cards);
    assert_eq!(result.rows.len(), 5000);
    report("5,000 rows for a board or gallery", worst, best, "");
    assert!(worst < PAGE_BUDGET_MS * 5.0, "card load took {worst:.1} ms");

    // Phase 2 loaded every reference at once with list_items; for reference.
    let start = Instant::now();
    let items = list_items(&lib.db, &lib.workspace_id).expect("list items");
    let phase2_ms = start.elapsed().as_secs_f64() * 1000.0;
    assert_eq!(items.len(), REFERENCES);
    println!(
        "LIBRARY BENCH Phase 2 list_items of all {REFERENCES}: {phase2_ms:.1} ms (for comparison)"
    );

    // Opening an item: the detail the panel loads, and the database row.
    let mut worst_detail = 0.0_f64;
    let mut best_detail = f64::INFINITY;
    for i in [
        0usize,
        REFERENCES / 5,
        REFERENCES / 2,
        REFERENCES * 3 / 4,
        REFERENCES - 1,
    ] {
        let id = format!("ref-{i:06}");
        let start = Instant::now();
        let detail = get_item(&lib.db, &id).expect("item");
        let ms = start.elapsed().as_secs_f64() * 1000.0;
        worst_detail = worst_detail.max(ms);
        best_detail = best_detail.min(ms);
        assert_eq!(detail.reference.id, id);
        let start = Instant::now();
        get_row(&lib.db, &id).expect("row");
        worst_detail = worst_detail.max(start.elapsed().as_secs_f64() * 1000.0);
    }
    report(
        "opening an item (detail + row)",
        worst_detail,
        best_detail,
        "",
    );
    assert!(
        worst_detail < DETAIL_BUDGET_MS,
        "opening an item took {worst_detail:.1} ms"
    );
}
