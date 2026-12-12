// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

mod common;

use common::*;
use notebarn_lib::db::database_query::{query_rows, query_rows_with, DatabaseProvider};
use notebarn_lib::db::databases::{
    create_database, create_property, create_row, delete_property, delete_row, get_row,
    update_property, update_row,
};
use notebarn_lib::error::AppError;
use notebarn_lib::models::*;
use rusqlite::Connection;
use serde_json::{json, Map, Value};

#[test]
fn text_filters_ignore_case_and_treat_wildcards_literally() {
    let f = setup();
    let t = f.title_id();
    for title in [
        "Deep Learning",
        "deep sea biology",
        "100% sure",
        "a_b",
        "Shallow",
    ] {
        f.row(&[(&t, json!(title))]);
    }

    let contains = |needle: &str| {
        let r = f.query(spec_with(cond(
            &t,
            FilterOperator::Contains,
            Some(json!(needle)),
        )));
        let mut titles = f.titles(&r);
        titles.sort();
        titles
    };
    assert_eq!(contains("DEEP"), ["Deep Learning", "deep sea biology"]);
    assert_eq!(
        contains("%"),
        ["100% sure"],
        "% is a literal, not a wildcard"
    );
    assert_eq!(contains("_"), ["a_b"], "_ is a literal, not a wildcard");

    let starts = f.query(spec_with(cond(
        &t,
        FilterOperator::StartsWith,
        Some(json!("deep")),
    )));
    assert_eq!(starts.total, 2);
    let ends = f.query(spec_with(cond(
        &t,
        FilterOperator::EndsWith,
        Some(json!("LOW")),
    )));
    assert_eq!(f.titles(&ends), ["Shallow"]);
    let equals = f.query(spec_with(cond(
        &t,
        FilterOperator::Equals,
        Some(json!("SHALLOW")),
    )));
    assert_eq!(equals.total, 1);
    let not_equals = f.query(spec_with(cond(
        &t,
        FilterOperator::NotEquals,
        Some(json!("shallow")),
    )));
    assert_eq!(not_equals.total, 4);
}

#[test]
fn empty_filters_cover_missing_and_cleared_cells() {
    let f = setup();
    let t = f.title_id();
    let notes = f.prop("Notes", "text", None);
    f.row(&[(&t, json!("has notes")), (&notes.id, json!("hello"))]);
    f.row(&[(&t, json!("blank notes")), (&notes.id, json!(""))]);
    f.row(&[(&t, json!("no notes"))]);

    let empty = f.query(spec_with(cond(&notes.id, FilterOperator::IsEmpty, None)));
    assert_eq!(empty.total, 2);
    let filled = f.query(spec_with(cond(&notes.id, FilterOperator::IsNotEmpty, None)));
    assert_eq!(f.titles(&filled), ["has notes"]);
}

#[test]
fn number_filters_ranges_and_sorting_put_empty_cells_last() {
    let f = setup();
    let t = f.title_id();
    let year = f.prop("Year", "number", None);
    for (title, y) in [
        ("a", Some(2019)),
        ("b", Some(2021)),
        ("c", None),
        ("d", Some(2023)),
    ] {
        let mut cells = vec![(t.as_str(), json!(title))];
        if let Some(y) = y {
            cells.push((year.id.as_str(), json!(y)));
        }
        f.row(&cells);
    }

    let between = f.query(spec_with(cond(
        &year.id,
        FilterOperator::IsBetween,
        Some(json!([2020, 2023])),
    )));
    assert_eq!(f.titles(&between).len(), 2);
    let gt = f.query(spec_with(cond(
        &year.id,
        FilterOperator::GreaterThan,
        Some(json!(2019)),
    )));
    assert_eq!(gt.total, 2);

    let asc = f.query(QuerySpec {
        sorts: vec![sort(&year.id, SortDirection::Asc)],
        ..Default::default()
    });
    assert_eq!(f.titles(&asc), ["a", "b", "d", "c"]);
    let desc = f.query(QuerySpec {
        sorts: vec![sort(&year.id, SortDirection::Desc)],
        ..Default::default()
    });
    assert_eq!(
        f.titles(&desc),
        ["d", "b", "a", "c"],
        "empty cells stay last when descending"
    );
}

#[test]
fn select_sorts_by_option_order_and_groups_with_counts() {
    let f = setup();
    let t = f.title_id();
    let status = f.prop(
        "Priority",
        "select",
        Some(json!({"options": [
            {"id": "z-high", "name": "High", "color": "red"},
            {"id": "m-mid", "name": "Medium", "color": "yellow"},
            {"id": "a-low", "name": "Low", "color": "green"},
        ]})),
    );
    for (title, p) in [
        ("one", Some("a-low")),
        ("two", Some("z-high")),
        ("three", Some("m-mid")),
        ("four", Some("z-high")),
        ("five", None),
    ] {
        let mut cells = vec![(t.as_str(), json!(title))];
        if let Some(p) = p {
            cells.push((status.id.as_str(), json!(p)));
        }
        f.row(&cells);
    }

    let sorted = f.query(QuerySpec {
        sorts: vec![
            sort(&status.id, SortDirection::Asc),
            sort(&t, SortDirection::Asc),
        ],
        ..Default::default()
    });
    assert_eq!(
        f.titles(&sorted),
        ["four", "two", "three", "one", "five"],
        "option order is High, Medium, Low, then empty"
    );

    let grouped = f.query(QuerySpec {
        group_by: Some(GroupSpec {
            property_id: status.id.clone(),
            direction: SortDirection::Asc,
        }),
        ..Default::default()
    });
    let summary: Vec<(Value, i64)> = grouped
        .groups
        .iter()
        .map(|g| (g.key.clone(), g.count))
        .collect();
    assert_eq!(
        summary,
        [
            (json!("z-high"), 2),
            (json!("m-mid"), 1),
            (json!("a-low"), 1),
            (Value::Null, 1)
        ]
    );
    assert_eq!(grouped.rows.len(), 5);
    assert_eq!(
        f.titles(&grouped)[4],
        "five",
        "the no-value group comes last"
    );
}

#[test]
fn multi_select_dates_and_checkboxes_filter() {
    let f = setup();
    let t = f.title_id();
    let tags = f.prop(
        "Tags",
        "multi_select",
        Some(json!({"options": [{"id": "ml", "name": "ML"}, {"id": "bio", "name": "Bio"}]})),
    );
    let due = f.prop("Due", "date", None);
    let read = f.prop("Read", "checkbox", None);
    f.row(&[
        (&t, json!("p1")),
        (&tags.id, json!(["ml", "bio"])),
        (&due.id, json!("2026-11-18T09:30")),
        (&read.id, json!(true)),
    ]);
    f.row(&[
        (&t, json!("p2")),
        (&tags.id, json!(["bio"])),
        (&due.id, json!({"start": "2026-12-01", "end": "2026-12-03"})),
    ]);
    f.row(&[(&t, json!("p3")), (&tags.id, json!([]))]);

    let ml = f.query(spec_with(cond(
        &tags.id,
        FilterOperator::Contains,
        Some(json!("ml")),
    )));
    assert_eq!(f.titles(&ml), ["p1"]);
    let not_ml = f.query(spec_with(cond(
        &tags.id,
        FilterOperator::NotContains,
        Some(json!("ml")),
    )));
    assert_eq!(not_ml.total, 2);
    let no_tags = f.query(spec_with(cond(&tags.id, FilterOperator::IsEmpty, None)));
    assert_eq!(f.titles(&no_tags), ["p3"]);

    let on_day = f.query(spec_with(cond(
        &due.id,
        FilterOperator::Equals,
        Some(json!("2026-11-18")),
    )));
    assert_eq!(
        f.titles(&on_day),
        ["p1"],
        "a day matches any time on that day"
    );
    let in_december = f.query(spec_with(cond(
        &due.id,
        FilterOperator::IsBetween,
        Some(json!(["2026-12-01", "2026-12-31"])),
    )));
    assert_eq!(f.titles(&in_december), ["p2"]);
    let after = f.query(spec_with(cond(
        &due.id,
        FilterOperator::GreaterThan,
        Some(json!("2026-11-30")),
    )));
    assert_eq!(f.titles(&after), ["p2"]);

    let checked = f.query(spec_with(cond(
        &read.id,
        FilterOperator::Equals,
        Some(json!(true)),
    )));
    assert_eq!(f.titles(&checked), ["p1"]);
    let unchecked = f.query(spec_with(cond(
        &read.id,
        FilterOperator::Equals,
        Some(json!(false)),
    )));
    assert_eq!(
        unchecked.total, 2,
        "a never-set checkbox counts as unchecked"
    );
}

#[test]
fn nested_and_or_groups_combine() {
    let f = setup();
    let t = f.title_id();
    let year = f.prop("Year", "number", None);
    for (title, y) in [
        ("alpha", 2018),
        ("alpine", 2022),
        ("beta", 2022),
        ("gamma", 2024),
    ] {
        f.row(&[(&t, json!(title)), (&year.id, json!(y))]);
    }
    // year >= 2020 AND (title contains "alp" OR title contains "gam")
    let filter = FilterNode::Group {
        logic: FilterLogic::And,
        filters: vec![
            cond(
                &year.id,
                FilterOperator::GreaterThanOrEqual,
                Some(json!(2020)),
            ),
            FilterNode::Group {
                logic: FilterLogic::Or,
                filters: vec![
                    cond(&t, FilterOperator::Contains, Some(json!("alp"))),
                    cond(&t, FilterOperator::Contains, Some(json!("gam"))),
                ],
            },
        ],
    };
    let result = f.query(QuerySpec {
        filter: Some(filter),
        sorts: vec![sort(&t, SortDirection::Asc)],
        ..Default::default()
    });
    assert_eq!(f.titles(&result), ["alpine", "gamma"]);

    let empty_group = f.query(spec_with(FilterNode::Group {
        logic: FilterLogic::Or,
        filters: vec![],
    }));
    assert_eq!(empty_group.total, 4, "an empty group filters nothing");
}

#[test]
fn pagination_is_stable_and_reports_the_full_total() {
    let f = setup();
    let t = f.title_id();
    for i in 0..25 {
        f.row(&[(&t, json!(format!("row {i:02}")))]);
    }
    let sorts = vec![sort(&t, SortDirection::Asc)];
    let page = |offset| {
        f.query(QuerySpec {
            sorts: sorts.clone(),
            limit: Some(10),
            offset: Some(offset),
            ..Default::default()
        })
    };
    let (p1, p2, p3) = (page(0), page(10), page(20));
    assert_eq!((p1.total, p2.total, p3.total), (25, 25, 25));
    assert_eq!((p1.rows.len(), p2.rows.len(), p3.rows.len()), (10, 10, 5));
    let mut all = f.titles(&p1);
    all.extend(f.titles(&p2));
    all.extend(f.titles(&p3));
    let mut expected = all.clone();
    expected.sort();
    expected.dedup();
    assert_eq!(all, expected, "pages are in order with no repeats or gaps");
}

#[test]
fn aggregates_cover_numbers_checkboxes_and_emptiness() {
    let f = setup();
    let t = f.title_id();
    let cites = f.prop("Citations", "number", None);
    let read = f.prop("Read", "checkbox", None);
    for (title, c, r) in [
        ("a", Some(10), true),
        ("b", Some(20), false),
        ("c", None, true),
        ("d", Some(10), true),
    ] {
        let mut cells = vec![(t.as_str(), json!(title)), (read.id.as_str(), json!(r))];
        if let Some(c) = c {
            cells.push((cites.id.as_str(), json!(c)));
        }
        f.row(&cells);
    }
    let agg = |property: &Property, op| AggregateSpec {
        property_id: property.id.clone(),
        op,
    };
    let result = f.query(QuerySpec {
        aggregates: vec![
            agg(&cites, AggregateOp::Sum),
            agg(&cites, AggregateOp::Average),
            agg(&cites, AggregateOp::Min),
            agg(&cites, AggregateOp::Max),
            agg(&cites, AggregateOp::CountEmpty),
            agg(&cites, AggregateOp::CountNotEmpty),
            agg(&cites, AggregateOp::CountUnique),
            agg(&read, AggregateOp::PercentChecked),
            agg(&read, AggregateOp::Count),
        ],
        ..Default::default()
    });
    let values: Vec<Value> = result.aggregates.iter().map(|a| a.value.clone()).collect();
    assert_eq!(values[0], json!(40));
    assert!((values[1].as_f64().unwrap() - 13.333_333).abs() < 1e-3);
    assert_eq!(values[2], json!(10));
    assert_eq!(values[3], json!(20));
    assert_eq!(values[4], json!(1));
    assert_eq!(values[5], json!(3));
    assert_eq!(values[6], json!(2));
    assert_eq!(values[7], json!(75.0));
    assert_eq!(values[8], json!(4));

    let filtered = f.query(QuerySpec {
        filter: Some(cond(&read.id, FilterOperator::Equals, Some(json!(true)))),
        aggregates: vec![agg(&cites, AggregateOp::Sum)],
        ..Default::default()
    });
    assert_eq!(
        filtered.aggregates[0].value,
        json!(20),
        "aggregates cover the filtered rows only"
    );

    let bad = query_rows(
        &f.db,
        &f.database.id,
        &QuerySpec {
            aggregates: vec![agg(&read, AggregateOp::Sum)],
            ..Default::default()
        },
    )
    .unwrap_err();
    assert!(validation_message(bad).contains("does not support that calculation"));
}

#[test]
fn hostile_input_is_data_never_sql() {
    let f = setup();
    let t = f.title_id();
    f.row(&[(&t, json!("normal"))]);
    f.row(&[(&t, json!("it's quoted"))]);
    f.row(&[(&t, json!("x' OR '1'='1"))]);

    for payload in [
        "x' OR '1'='1",
        "'; DROP TABLE row; --",
        "\" OR 1=1 --",
        "%' UNION SELECT * FROM workspace --",
    ] {
        let r = f.query(spec_with(cond(
            &t,
            FilterOperator::Equals,
            Some(json!(payload)),
        )));
        let expected = usize::from(payload == "x' OR '1'='1");
        assert_eq!(r.total as usize, expected, "payload {payload:?}");
        let c = f.query(spec_with(cond(
            &t,
            FilterOperator::Contains,
            Some(json!(payload)),
        )));
        assert_eq!(c.total as usize, expected, "payload {payload:?}");
    }
    let all = f.query(QuerySpec::default());
    assert_eq!(all.total, 3, "the row table survived");

    // A property id is only accepted if it belongs to this database.
    for bad_id in ["' OR 1=1 --", "x\"; DROP TABLE row; --", "$.a", ""] {
        let err = query_rows(
            &f.db,
            &f.database.id,
            &spec_with(cond(bad_id, FilterOperator::IsEmpty, None)),
        )
        .unwrap_err();
        assert!(
            validation_message(err).contains("no longer exists"),
            "id {bad_id:?}"
        );
        let err = query_rows(
            &f.db,
            &f.database.id,
            &QuerySpec {
                sorts: vec![sort(bad_id, SortDirection::Asc)],
                ..Default::default()
            },
        )
        .unwrap_err();
        assert!(validation_message(err).contains("no longer exists"));
    }

    // A database id is bound, not concatenated.
    let err = query_rows(&f.db, "x' OR '1'='1", &QuerySpec::default()).unwrap_err();
    assert!(matches!(err, AppError::NotFound { .. }));

    // Property names with SQL syntax are just names.
    let odd = f.prop("Robert'); DROP TABLE row;--", "text", None);
    f.row(&[(&odd.id, json!("ok"))]);
    assert_eq!(f.query(QuerySpec::default()).total, 4);
}

#[test]
fn unsupported_and_malformed_requests_give_clear_errors() {
    let f = setup();
    let t = f.title_id();
    let year = f.prop("Year", "number", None);
    let tags = f.prop(
        "Tags",
        "multi_select",
        Some(json!({"options": [{"name": "A"}]})),
    );
    let run =
        |spec: QuerySpec| validation_message(query_rows(&f.db, &f.database.id, &spec).unwrap_err());

    assert!(run(spec_with(cond(&t, FilterOperator::Contains, None))).contains("needs a value"));
    assert!(run(spec_with(cond(
        &year.id,
        FilterOperator::Contains,
        Some(json!("1"))
    )))
    .contains("does not support that filter"));
    assert!(run(spec_with(cond(
        &year.id,
        FilterOperator::GreaterThan,
        Some(json!("x"))
    )))
    .contains("needs a number"));
    assert!(run(spec_with(cond(
        &year.id,
        FilterOperator::IsBetween,
        Some(json!([1]))
    )))
    .contains("start and an end"));
    assert!(run(spec_with(cond(
        &t,
        FilterOperator::StartsWith,
        Some(json!(""))
    )))
    .contains("needs some text"));
    assert!(run(QuerySpec {
        sorts: vec![sort(&tags.id, SortDirection::Asc)],
        ..Default::default()
    })
    .contains("several values"));
    assert!(run(QuerySpec {
        limit: Some(0),
        ..Default::default()
    })
    .contains("between 1 and"));
    assert!(run(QuerySpec {
        offset: Some(-1),
        ..Default::default()
    })
    .contains("cannot be negative"));

    let mut deep = cond(&t, FilterOperator::IsEmpty, None);
    for _ in 0..12 {
        deep = FilterNode::Group {
            logic: FilterLogic::And,
            filters: vec![deep],
        };
    }
    assert!(run(spec_with(deep)).contains("nested at most"));

    let many = FilterNode::Group {
        logic: FilterLogic::And,
        filters: (0..101)
            .map(|_| cond(&t, FilterOperator::IsEmpty, None))
            .collect(),
    };
    assert!(run(spec_with(many)).contains("at most 100 filter conditions"));
}

#[test]
fn deleted_rows_and_properties_drop_out_of_queries() {
    let f = setup();
    let t = f.title_id();
    let year = f.prop("Year", "number", None);
    let keep = f.row(&[(&t, json!("keep")), (&year.id, json!(1))]);
    let gone = f.row(&[(&t, json!("gone")), (&year.id, json!(2))]);
    delete_row(&f.db, &gone.id).expect("delete row");
    assert_eq!(f.query(QuerySpec::default()).total, 1);
    assert!(matches!(
        get_row(&f.db, &gone.id),
        Err(AppError::NotFound { .. })
    ));

    delete_property(&f.db, &year.id).expect("delete property");
    let err = query_rows(
        &f.db,
        &f.database.id,
        &spec_with(cond(&year.id, FilterOperator::IsEmpty, None)),
    )
    .unwrap_err();
    assert!(validation_message(err).contains("no longer exists"));
    let still = get_row(&f.db, &keep.id).expect("row");
    assert!(
        still.values_json.contains(&year.id),
        "deleting a property keeps the stored cell values"
    );
}

#[test]
fn rows_are_validated_against_their_properties() {
    let f = setup();
    let t = f.title_id();
    let status = f.prop("Stage", "status", None);
    let doi = f.prop("DOI", "doi", None);
    let rating = f.prop("Rating", "rating", None);
    let citation = f.prop("Cites", "citation", None);
    let auto = f.prop("No.", "id", None);

    let create = |cells: &[(&str, Value)]| {
        let mut values = Map::new();
        for (k, v) in cells {
            values.insert((*k).to_string(), v.clone());
        }
        create_row(
            &f.db,
            CreateRowInput {
                database_id: f.database.id.clone(),
                values: Some(values),
            },
        )
    };

    assert!(
        validation_message(create(&[(&status.id, json!("nope"))]).unwrap_err())
            .contains("not an option")
    );
    assert!(
        validation_message(create(&[(&doi.id, json!("junk"))]).unwrap_err()).contains("valid DOI")
    );
    assert!(validation_message(create(&[(&rating.id, json!(9))]).unwrap_err()).contains("1 to 5"));
    assert!(
        validation_message(create(&[(&citation.id, json!("missing-ref"))]).unwrap_err())
            .contains("does not exist")
    );
    assert!(matches!(
        create(&[("not-a-property", json!(1))]).unwrap_err(),
        AppError::NotFound { .. }
    ));
    assert!(
        validation_message(create(&[(&auto.id, json!(5))]).unwrap_err())
            .contains("calculated automatically")
    );

    let a = create(&[
        (&t, json!("first")),
        (&doi.id, json!("https://doi.org/10.1000/ABC")),
    ])
    .expect("row a");
    let b = create(&[(&t, json!("second"))]).expect("row b");
    let a_values: Value = serde_json::from_str(&a.values_json).unwrap();
    let b_values: Value = serde_json::from_str(&b.values_json).unwrap();
    assert_eq!(
        a_values[&doi.id],
        json!("10.1000/abc"),
        "DOIs are normalised"
    );
    assert_eq!(
        (a_values[&auto.id].as_i64(), b_values[&auto.id].as_i64()),
        (Some(1), Some(2))
    );

    let mut changes = Map::new();
    changes.insert(doi.id.clone(), Value::Null);
    changes.insert(rating.id.clone(), json!(4));
    let updated = update_row(&f.db, &a.id, UpdateRowInput { values: changes }).expect("update");
    let values: Value = serde_json::from_str(&updated.values_json).unwrap();
    assert!(values.get(&doi.id).is_none(), "null clears a cell");
    assert_eq!(values[&rating.id], json!(4));
    assert_eq!(values[&t], json!("first"), "other cells are untouched");
}

#[test]
fn property_management_protects_the_title_and_rejects_duplicates() {
    let f = setup();
    let t = f.title_id();
    f.prop("Year", "number", None);

    let duplicate = create_property(
        &f.db,
        CreatePropertyInput {
            database_id: f.database.id.clone(),
            name: "year".to_string(),
            property_type: "text".to_string(),
            config: None,
            description: None,
        },
    )
    .unwrap_err();
    assert!(validation_message(duplicate).contains("already has a property named"));

    let second_title = create_property(
        &f.db,
        CreatePropertyInput {
            database_id: f.database.id.clone(),
            name: "Other title".to_string(),
            property_type: "title".to_string(),
            config: None,
            description: None,
        },
    )
    .unwrap_err();
    assert!(validation_message(second_title).contains("exactly one title"));

    assert!(validation_message(delete_property(&f.db, &t).unwrap_err())
        .contains("title property cannot be deleted"));

    let unknown = create_property(
        &f.db,
        CreatePropertyInput {
            database_id: f.database.id.clone(),
            name: "Mood".to_string(),
            property_type: "emoji".to_string(),
            config: None,
            description: None,
        },
    )
    .unwrap_err();
    assert!(validation_message(unknown).contains("Unknown property type"));

    let renamed = update_property(
        &f.db,
        &t,
        UpdatePropertyInput {
            name: Some("Paper".to_string()),
            config: None,
            description: None,
            position: None,
        },
    )
    .expect("rename title");
    assert_eq!(renamed.name, "Paper");
}

struct FakeProvider;

impl DatabaseProvider for FakeProvider {
    fn handles(&self, database: &Database) -> bool {
        database.name == "Virtual"
    }
    fn query(
        &self,
        _conn: &Connection,
        _database: &Database,
        _spec: &QuerySpec,
    ) -> Result<QueryResult, AppError> {
        Ok(QueryResult {
            rows: Vec::new(),
            total: 42,
            groups: Vec::new(),
            aggregates: Vec::new(),
        })
    }
}

#[test]
fn providers_answer_for_their_virtual_databases_only() {
    let f = setup();
    let virtual_database = create_database(
        &f.db,
        CreateDatabaseInput {
            workspace_id: f.database.workspace_id.clone(),
            name: "Virtual".to_string(),
            description: None,
            icon: None,
            page_id: None,
        },
    )
    .expect("virtual database");
    let providers: [&dyn DatabaseProvider; 1] = [&FakeProvider];
    let virtual_result = query_rows_with(
        &f.db,
        &virtual_database.id,
        &QuerySpec::default(),
        &providers,
    )
    .expect("virtual");
    assert_eq!(virtual_result.total, 42);

    f.row(&[(&f.title_id(), json!("real"))]);
    let real =
        query_rows_with(&f.db, &f.database.id, &QuerySpec::default(), &providers).expect("real");
    assert_eq!(real.total, 1, "ordinary databases still use the row table");

    assert!(matches!(
        query_rows(&f.db, "db-missing", &QuerySpec::default()),
        Err(AppError::NotFound { .. })
    ));
}
