// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Query engine benchmarks on 10,000 generated rows. Run with `--nocapture` to see the numbers.

mod common;

use common::*;
use notebarn_lib::db::database_query::query_rows;
use notebarn_lib::db::databases::{create_database, create_property};
use notebarn_lib::db::relations::create_relation_property;
use notebarn_lib::db::rollups::create_rollup_property;
use notebarn_lib::models::*;
use rusqlite::params;
use serde_json::json;
use std::time::Instant;

const ROWS: usize = 10_000;
const RUNS: usize = 5;
/// Budget from the Stage C acceptance criteria, which is about the shipped (optimised) app.
/// Debug builds and busy CI machines only guard against gross regressions; run
/// `cargo test --release --test database_benchmarks -- --nocapture` to verify the real budget.
const BUDGET_MS: f64 = if cfg!(debug_assertions) { 500.0 } else { 100.0 };
/// Looser bound for the formula and rollup paths, which do more work per row.
const CALCULATED_BUDGET_MS: f64 = if cfg!(debug_assertions) {
    1500.0
} else {
    250.0
};

struct Bench {
    f: Fixture,
    title: String,
    year: Property,
    status: Property,
    cites: Property,
    done: Property,
    option_ids: Vec<String>,
}

fn add(f: &Fixture, name: &str, kind: &str, config: Option<serde_json::Value>) -> Property {
    f.prop(name, kind, config)
}

fn seeded() -> Bench {
    let f = setup();
    let title = f.title_id();
    let year = add(&f, "Year", "number", None);
    let cites = add(&f, "Citations", "number", None);
    let done = add(&f, "Read", "checkbox", None);
    let options = ["Inbox", "Reading", "Done", "Rejected", "Later"];
    let status = add(
        &f,
        "Status",
        "select",
        Some(
            json!({"options": options.iter().enumerate().map(|(i, n)| json!({"id": format!("opt-{i}"), "name": n})).collect::<Vec<_>>()}),
        ),
    );
    let option_ids: Vec<String> = (0..options.len()).map(|i| format!("opt-{i}")).collect();

    let words = [
        "neural", "protein", "climate", "graph", "quantum", "survey", "language", "ocean",
        "market", "genome", "vision", "policy",
    ];
    let mut rng = fastrand::Rng::with_seed(10_000);
    let workspace = f.database.workspace_id.clone();
    let database = f.database.id.clone();
    f.db.with_writer(|conn| {
        let tx = conn.transaction()?;
        {
            let mut insert = tx.prepare(
                "INSERT INTO row (id, workspace_id, database_id, values_json, created_at, updated_at, hlc) \
                 VALUES (?1, ?2, ?3, ?4, ?5, ?5, 'hlc0')",
            )?;
            for i in 0..ROWS {
                let name = format!(
                    "{} {} {}",
                    words[rng.usize(..words.len())],
                    words[rng.usize(..words.len())],
                    i
                );
                let values = json!({
                    title.clone(): name,
                    year.id.clone(): rng.i32(1995..2026),
                    cites.id.clone(): rng.i32(0..5000),
                    done.id.clone(): rng.bool(),
                    status.id.clone(): option_ids[rng.usize(..option_ids.len())],
                });
                insert.execute(params![
                    format!("row-{i:06}"),
                    workspace,
                    database,
                    values.to_string(),
                    format!("2026-01-01T00:{:02}:{:02}.000Z", (i / 60) % 60, i % 60)
                ])?;
            }
        }
        tx.commit()?;
        Ok(())
    })
    .expect("seed rows");
    Bench {
        f,
        title,
        year,
        status,
        cites,
        done,
        option_ids,
    }
}

/// Runs a query several times and returns (worst, best) in milliseconds.
fn measure(bench: &Bench, spec: &QuerySpec) -> (f64, f64, QueryResult) {
    let mut times = Vec::new();
    let mut last = None;
    for _ in 0..RUNS {
        let start = Instant::now();
        let result = query_rows(&bench.f.db, &bench.f.database.id, spec).expect("query");
        times.push(start.elapsed().as_secs_f64() * 1000.0);
        last = Some(result);
    }
    let worst = times.iter().copied().fold(0.0, f64::max);
    let best = times.iter().copied().fold(f64::INFINITY, f64::min);
    (worst, best, last.unwrap())
}

#[test]
fn ten_thousand_rows_with_three_filters_sort_and_grouping_stay_under_the_budget() {
    let b = seeded();
    let spec = QuerySpec {
        filter: Some(FilterNode::Group {
            logic: FilterLogic::And,
            filters: vec![
                cond(
                    &b.year.id,
                    FilterOperator::IsBetween,
                    Some(json!([2005, 2024])),
                ),
                cond(
                    &b.status.id,
                    FilterOperator::NotEquals,
                    Some(json!(b.option_ids[3])),
                ),
                cond(&b.title, FilterOperator::Contains, Some(json!("a"))),
            ],
        }),
        sorts: vec![
            sort(&b.year.id, SortDirection::Desc),
            sort(&b.title, SortDirection::Asc),
        ],
        group_by: Some(GroupSpec {
            property_id: b.status.id.clone(),
            direction: SortDirection::Asc,
        }),
        limit: Some(100),
        ..Default::default()
    };
    let (worst, best, result) = measure(&b, &spec);
    println!(
        "BENCH 10k rows, 3 filters + 2 sorts + group, page of 100: worst {worst:.1} ms, best {best:.1} ms (matched {} rows, {} groups)",
        result.total,
        result.groups.len()
    );
    assert!(
        result.total > 1_000 && result.total < ROWS as i64,
        "the filters should be selective but not empty"
    );
    assert_eq!(
        result.groups.len(),
        4,
        "the rejected status is filtered out"
    );
    assert_eq!(
        result.groups.iter().map(|g| g.count).sum::<i64>(),
        result.total
    );
    assert!(
        worst < BUDGET_MS,
        "worst run {worst:.1} ms exceeds {BUDGET_MS} ms"
    );

    // Aggregates over the whole filtered set cost one extra pass.
    let with_aggregates = QuerySpec {
        aggregates: vec![
            AggregateSpec {
                property_id: b.cites.id.clone(),
                op: AggregateOp::Sum,
            },
            AggregateSpec {
                property_id: b.cites.id.clone(),
                op: AggregateOp::Average,
            },
            AggregateSpec {
                property_id: b.done.id.clone(),
                op: AggregateOp::PercentChecked,
            },
        ],
        ..spec.clone()
    };
    let (worst, best, result) = measure(&b, &with_aggregates);
    println!("BENCH same query plus 3 aggregates: worst {worst:.1} ms, best {best:.1} ms");
    assert_eq!(result.aggregates.len(), 3);
    assert!(
        worst < BUDGET_MS,
        "worst run {worst:.1} ms exceeds {BUDGET_MS} ms"
    );
}

#[test]
fn query_time_grows_roughly_with_the_number_of_rows() {
    // A guard against accidental quadratic behaviour that does not depend on machine speed:
    // the same query over 10x the rows must not take more than ~30x as long.
    let b = seeded();
    let small_filter = QuerySpec {
        filter: Some(cond(
            &b.cites.id,
            FilterOperator::LessThan,
            Some(json!(2500)),
        )),
        sorts: vec![sort(&b.year.id, SortDirection::Asc)],
        limit: Some(50),
        ..Default::default()
    };
    let (_, big_best, _) = measure(&b, &small_filter);

    let tiny = setup();
    let year = tiny.prop("Year", "number", None);
    let cites = tiny.prop("Citations", "number", None);
    for i in 0..1000 {
        tiny.row(&[
            (&year.id, json!(1995 + i % 30)),
            (&cites.id, json!(i * 5 % 5000)),
        ]);
    }
    let spec = QuerySpec {
        filter: Some(cond(&cites.id, FilterOperator::LessThan, Some(json!(2500)))),
        sorts: vec![sort(&year.id, SortDirection::Asc)],
        limit: Some(50),
        ..Default::default()
    };
    let mut small_best = f64::INFINITY;
    for _ in 0..RUNS {
        let start = Instant::now();
        query_rows(&tiny.db, &tiny.database.id, &spec).unwrap();
        small_best = small_best.min(start.elapsed().as_secs_f64() * 1000.0);
    }
    println!(
        "BENCH scaling: 1,000 rows best {small_best:.2} ms, 10,000 rows best {big_best:.2} ms"
    );
    assert!(
        big_best < small_best.max(0.2) * 30.0,
        "10,000 rows took {big_best:.2} ms vs {small_best:.2} ms for 1,000"
    );
}

#[test]
fn formula_and_rollup_queries_over_ten_thousand_rows() {
    let b = seeded();
    let ratio = add(
        &b.f,
        "Per year",
        "formula",
        Some(json!({"expression": "round(prop(\"Citations\") / (2026 - prop(\"Year\") + 1), 1)"})),
    );
    let spec = QuerySpec {
        filter: Some(cond(
            &ratio.id,
            FilterOperator::GreaterThan,
            Some(json!(100)),
        )),
        sorts: vec![sort(&ratio.id, SortDirection::Desc)],
        limit: Some(100),
        ..Default::default()
    };
    let (worst, best, result) = measure(&b, &spec);
    println!(
        "BENCH formula filter + sort over 10k rows: worst {worst:.1} ms, best {best:.1} ms ({} matches)",
        result.total
    );
    assert!(result.total > 0);
    // Every returned value is above the filter and in descending order.
    let values: Vec<f64> = result
        .rows
        .iter()
        .map(|r| {
            serde_json::from_str::<serde_json::Value>(&r.values_json).unwrap()[&ratio.id]
                .as_f64()
                .unwrap()
        })
        .collect();
    assert!(values.iter().all(|v| *v > 100.0));
    assert!(values.windows(2).all(|w| w[0] >= w[1]));
    assert!(
        worst < CALCULATED_BUDGET_MS,
        "formula query took {worst:.1} ms"
    );

    // Page of rows without any formula in the spec: only the page is evaluated.
    let (worst, best, _) = measure(
        &b,
        &QuerySpec {
            limit: Some(100),
            ..Default::default()
        },
    );
    println!("BENCH plain page of 100 with a formula column present: worst {worst:.1} ms, best {best:.1} ms");
    assert!(worst < BUDGET_MS);
}

#[test]
fn rollups_over_ten_thousand_rows_are_cached() {
    let f = setup();
    let grants = create_database(
        &f.db,
        CreateDatabaseInput {
            workspace_id: f.database.workspace_id.clone(),
            name: "Grants".to_string(),
            description: None,
            icon: None,
            page_id: None,
        },
    )
    .unwrap();
    let amount = create_property(
        &f.db,
        CreatePropertyInput {
            database_id: grants.id.clone(),
            name: "Amount".to_string(),
            property_type: "number".to_string(),
            config: None,
            description: None,
        },
    )
    .unwrap();
    let link = create_relation_property(
        &f.db,
        CreateRelationPropertyInput {
            database_id: f.database.id.clone(),
            name: "Grants".to_string(),
            target_database_id: grants.id.clone(),
            two_way: false,
            two_way_name: None,
            description: None,
        },
    )
    .unwrap();
    let total = create_rollup_property(
        &f.db,
        CreateRollupPropertyInput {
            database_id: f.database.id.clone(),
            name: "Total".to_string(),
            relation_property_id: link.id.clone(),
            target_property_id: amount.id.clone(),
            calculation: RollupCalculation::Sum,
            description: None,
        },
    )
    .unwrap();

    // 10,000 projects, 2,000 grants, 3 links per project, inserted directly for speed.
    let workspace = f.database.workspace_id.clone();
    let (project_db, grant_db, link_id, amount_id) = (
        f.database.id.clone(),
        grants.id.clone(),
        link.id.clone(),
        amount.id.clone(),
    );
    f.db.with_writer(|conn| {
        let tx = conn.transaction()?;
        for i in 0..2_000 {
            tx.execute(
                "INSERT INTO row (id, workspace_id, database_id, values_json, created_at, updated_at, hlc) \
                 VALUES (?1, ?2, ?3, ?4, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 'h')",
                params![format!("g-{i:05}"), workspace, grant_db, json!({ amount_id.clone(): i }).to_string()],
            )?;
        }
        for p in 0..10_000 {
            tx.execute(
                "INSERT INTO row (id, workspace_id, database_id, values_json, created_at, updated_at, hlc) \
                 VALUES (?1, ?2, ?3, '{}', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 'h')",
                params![format!("p-{p:05}"), workspace, project_db],
            )?;
            for k in 0..3 {
                tx.execute(
                    "INSERT INTO row_relation (id, workspace_id, property_id, source_row_id, target_row_id, created_at, updated_at, hlc) \
                     VALUES (?1, ?2, ?3, ?4, ?5, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 'h')",
                    params![format!("l-{p}-{k}"), workspace, link_id, format!("p-{p:05}"), format!("g-{:05}", (p * 7 + k * 13) % 2000)],
                )?;
            }
        }
        tx.commit()?;
        Ok(())
    })
    .unwrap();

    let spec = QuerySpec {
        filter: Some(cond(
            &total.id,
            FilterOperator::GreaterThan,
            Some(json!(3000)),
        )),
        sorts: vec![sort(&total.id, SortDirection::Desc)],
        limit: Some(100),
        ..Default::default()
    };
    let start = Instant::now();
    let cold = query_rows(&f.db, &f.database.id, &spec).unwrap();
    let cold_ms = start.elapsed().as_secs_f64() * 1000.0;
    let mut warm_worst: f64 = 0.0;
    let mut warm_best = f64::INFINITY;
    for _ in 0..RUNS {
        let start = Instant::now();
        let warm = query_rows(&f.db, &f.database.id, &spec).unwrap();
        let ms = start.elapsed().as_secs_f64() * 1000.0;
        warm_worst = warm_worst.max(ms);
        warm_best = warm_best.min(ms);
        assert_eq!(warm.total, cold.total);
    }
    println!(
        "BENCH rollup filter + sort over 10k rows (30k links): cold {cold_ms:.1} ms, warm worst {warm_worst:.1} ms, warm best {warm_best:.1} ms ({} matches)",
        cold.total
    );
    assert!(cold.total > 0);
    assert!(
        warm_worst < CALCULATED_BUDGET_MS,
        "warm rollup query took {warm_worst:.1} ms"
    );
    let ids: usize =
        f.db.with_reader(|c| {
            Ok(c.query_row("SELECT COUNT(*) FROM rollup_cache", [], |r| {
                r.get::<_, i64>(0)
            })? as usize)
        })
        .unwrap();
    assert_eq!(
        ids, 10_000,
        "every project's rollup is cached after the first read"
    );
}
