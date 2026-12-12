// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

mod common;

use common::*;
use notebarn_lib::db::database_query::query_rows;
use notebarn_lib::db::databases::{
    create_property, delete_property, get_row, list_properties, update_property, update_row,
};
use notebarn_lib::models::*;
use serde_json::{json, Map, Value};

impl Fixture {
    fn formula(&self, name: &str, expression: &str) -> Property {
        self.prop(name, "formula", Some(json!({ "expression": expression })))
    }

    fn try_formula(
        &self,
        name: &str,
        expression: &str,
    ) -> Result<Property, notebarn_lib::error::AppError> {
        create_property(
            &self.db,
            CreatePropertyInput {
                database_id: self.database.id.clone(),
                name: name.to_string(),
                property_type: "formula".to_string(),
                config: Some(json!({ "expression": expression }).to_string()),
                description: None,
            },
        )
    }

    fn cell(&self, row: &DatabaseRow, property: &Property) -> Value {
        let values: Value = serde_json::from_str(&row.values_json).unwrap();
        values.get(&property.id).cloned().unwrap_or(Value::Null)
    }
}

const GRANT: &str = "if(prop(\"Amount\") > 100000, \"Major Grant\", \"Standard Grant\")";

fn grants() -> (Fixture, Property, Property) {
    let f = setup();
    let t = f.title_id();
    let amount = f.prop("Amount", "number", None);
    let kind = f.formula("Kind", GRANT);
    for (title, a) in [
        ("Wellcome", 250_000),
        ("Small fund", 40_000),
        ("EU", 100_001),
        ("Seed", 100_000),
    ] {
        f.row(&[(&t, json!(title)), (&amount.id, json!(a))]);
    }
    (f, amount, kind)
}

#[test]
fn formula_values_appear_in_results_but_are_never_stored() {
    let (f, _, kind) = grants();
    let result = f.query(QuerySpec {
        sorts: vec![sort(&f.title_id(), SortDirection::Asc)],
        ..Default::default()
    });
    let kinds: Vec<Value> = result.rows.iter().map(|r| f.cell(r, &kind)).collect();
    assert_eq!(
        kinds,
        [
            json!("Major Grant"),
            json!("Standard Grant"),
            json!("Standard Grant"),
            json!("Major Grant")
        ],
        "in title order: EU, Seed, Small fund, Wellcome"
    );

    let stored = get_row(&f.db, &result.rows[0].id).unwrap();
    assert!(
        !stored.values_json.contains(&kind.id),
        "calculated cells are not written to the row"
    );

    let mut writes = Map::new();
    writes.insert(kind.id.clone(), json!("hacked"));
    let err = update_row(&f.db, &result.rows[0].id, UpdateRowInput { values: writes }).unwrap_err();
    assert!(validation_message(err).contains("calculated automatically"));
}

#[test]
fn formulas_can_filter_group_sort_and_aggregate() {
    let (f, amount, kind) = grants();
    let t = f.title_id();
    let double = f.formula("Double", "prop(\"Amount\") * 2");

    let major = f.query(spec_with(cond(
        &kind.id,
        FilterOperator::Equals,
        Some(json!("Major Grant")),
    )));
    assert_eq!(major.total, 2);
    let not_major = f.query(spec_with(cond(
        &kind.id,
        FilterOperator::Contains,
        Some(json!("standard")),
    )));
    assert_eq!(not_major.total, 2);

    let grouped = f.query(QuerySpec {
        group_by: Some(GroupSpec {
            property_id: kind.id.clone(),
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
        [(json!("Major Grant"), 2), (json!("Standard Grant"), 2)]
    );

    let sorted = f.query(QuerySpec {
        sorts: vec![sort(&double.id, SortDirection::Desc)],
        ..Default::default()
    });
    assert_eq!(f.titles(&sorted), ["Wellcome", "EU", "Seed", "Small fund"]);

    let above = f.query(spec_with(cond(
        &double.id,
        FilterOperator::GreaterThan,
        Some(json!(200_000)),
    )));
    assert_eq!(above.total, 2, "only 500000 and 200002 are above 200000");

    let agg = f.query(QuerySpec {
        filter: Some(cond(
            &kind.id,
            FilterOperator::Equals,
            Some(json!("Major Grant")),
        )),
        aggregates: vec![
            AggregateSpec {
                property_id: double.id.clone(),
                op: AggregateOp::Sum,
            },
            AggregateSpec {
                property_id: amount.id.clone(),
                op: AggregateOp::Max,
            },
        ],
        ..Default::default()
    });
    assert_eq!(agg.aggregates[0].value, json!(700_002));
    assert_eq!(agg.aggregates[1].value, json!(250_000));

    // Pages of a formula-sorted query carry formula values too.
    let page = f.query(QuerySpec {
        sorts: vec![
            sort(&double.id, SortDirection::Asc),
            sort(&t, SortDirection::Asc),
        ],
        limit: Some(1),
        offset: Some(1),
        ..Default::default()
    });
    assert_eq!(page.total, 4);
    assert_eq!(f.cell(&page.rows[0], &double), json!(200_000));
}

#[test]
fn formulas_can_read_stored_properties_of_every_kind() {
    let f = setup();
    let t = f.title_id();
    let status = f.prop(
        "Stage",
        "status",
        Some(json!({"options": [{"id": "s1", "name": "Drafting", "group": "in_progress"}]})),
    );
    let tags = f.prop(
        "Tags",
        "multi_select",
        Some(json!({"options": [{"id": "t1", "name": "ML"}, {"id": "t2", "name": "Bio"}]})),
    );
    let due = f.prop("Deadline", "date", None);
    let done = f.prop("Done", "checkbox", None);
    let rating = f.prop("Rating", "rating", None);
    let summary = f.formula(
        "Summary",
        "concat(prop(\"Name\"), \" [\", prop(\"Stage\"), \"] \", join(prop(\"Tags\"), \"+\"), \" \", formatDate(prop(\"Deadline\"), \"YYYY-MM-DD\"), \" \", if(prop(\"Done\"), \"done\", \"open\"), \" \", prop(\"Rating\"))",
    );
    f.row(&[
        (&t, json!("Paper")),
        (&status.id, json!("s1")),
        (&tags.id, json!(["t1", "t2"])),
        (&due.id, json!("2026-12-24T10:00")),
        (&done.id, json!(true)),
        (&rating.id, json!(4)),
    ]);
    f.row(&[(&t, json!("Bare"))]);

    let result = f.query(QuerySpec {
        sorts: vec![sort(&t, SortDirection::Asc)],
        ..Default::default()
    });
    assert_eq!(f.cell(&result.rows[0], &summary), json!("Bare []   open "));
    assert_eq!(
        f.cell(&result.rows[1], &summary),
        json!("Paper [Drafting] ML+Bio 2026-12-24 done 4")
    );
}

#[test]
fn formulas_can_read_other_formulas_in_any_order() {
    let (f, _, _) = grants();
    let base = f.formula("Base", "prop(\"Amount\") / 1000");
    let label = f.formula(
        "Label",
        "concat(prop(\"Name\"), \": \", round(prop(\"Base\")), \"k\")",
    );
    let result = f.query(spec_with(cond(
        &label.id,
        FilterOperator::StartsWith,
        Some(json!("Wellcome")),
    )));
    assert_eq!(f.cell(&result.rows[0], &base), json!(250));
    assert_eq!(f.cell(&result.rows[0], &label), json!("Wellcome: 250k"));
}

#[test]
fn bad_formulas_are_rejected_when_saved_with_position_and_reason() {
    let (f, _, _) = grants();
    let message = |expr: &str| validation_message(f.try_formula("Bad", expr).unwrap_err());

    let m = message("1 +");
    assert!(
        m.contains("Add a value after '+'") && m.contains("characters"),
        "{m}"
    );
    assert!(message("prop(\"Nope\")").contains("no property named \"Nope\""));
    assert!(message("prop(\"amount\")").contains("Did you mean \"Amount\"?"));
    assert!(message("rond(1)").contains("Did you mean 'round'?"));
    assert!(message("prop(\"Amount\") + \"x\"").contains("cannot be used with a number and text"));
    assert!(message("eval(\"1\")").contains("Unknown function"));
    assert!(
        message(&format!("{}1{}", "(".repeat(4000), ")".repeat(4000)))
            .contains("nested too deeply")
    );
    assert!(message(&format!("{}1{}", "(".repeat(6000), ")".repeat(6000))).contains("too long"));
    assert!(
        message(&format!("{}1{}", "abs(".repeat(1500), ")".repeat(1500)))
            .contains("nested too deeply")
    );
    assert_eq!(
        list_properties(&f.db, &f.database.id).unwrap().len(),
        3,
        "nothing was saved"
    );

    let empty = create_property(
        &f.db,
        CreatePropertyInput {
            database_id: f.database.id.clone(),
            name: "Empty".to_string(),
            property_type: "formula".to_string(),
            config: None,
            description: None,
        },
    )
    .unwrap_err();
    assert!(validation_message(empty).contains("needs an expression"));
}

#[test]
fn formulas_that_depend_on_each_other_are_rejected() {
    let f = setup();
    let a = f.formula("A", "length(prop(\"Name\"))");
    f.formula("B", "prop(\"A\") + 1");

    let err = update_property(
        &f.db,
        &a.id,
        UpdatePropertyInput {
            name: None,
            config: Some(json!({"expression": "prop(\"B\") + 1"}).to_string()),
            description: None,
            position: None,
        },
    )
    .unwrap_err();
    let m = validation_message(err);
    assert!(
        m.contains("depend on each other") && m.contains("A \u{2192} B \u{2192} A"),
        "{m}"
    );

    let own = update_property(
        &f.db,
        &a.id,
        UpdatePropertyInput {
            name: None,
            config: Some(json!({"expression": "prop(\"A\")"}).to_string()),
            description: None,
            position: None,
        },
    )
    .unwrap_err();
    assert!(validation_message(own).contains("depend on each other"));

    let ok = update_property(
        &f.db,
        &a.id,
        UpdatePropertyInput {
            name: None,
            config: Some(json!({"expression": "length(prop(\"Name\")) * 2"}).to_string()),
            description: None,
            position: None,
        },
    )
    .expect("a valid edit still works");
    assert!(ok.config.unwrap().contains("* 2"));
}

#[test]
fn renaming_a_property_keeps_formulas_working() {
    let (f, amount, kind) = grants();
    update_property(
        &f.db,
        &amount.id,
        UpdatePropertyInput {
            name: Some("Budget \"EUR\"".to_string()),
            config: None,
            description: None,
            position: None,
        },
    )
    .expect("rename");

    let properties = list_properties(&f.db, &f.database.id).unwrap();
    let kind_now = properties.iter().find(|p| p.id == kind.id).unwrap();
    assert!(
        kind_now.config.as_deref().unwrap().contains("Budget"),
        "{:?}",
        kind_now.config
    );

    let major = f.query(spec_with(cond(
        &kind.id,
        FilterOperator::Equals,
        Some(json!("Major Grant")),
    )));
    assert_eq!(
        major.total, 2,
        "the formula still reads the renamed property"
    );
}

#[test]
fn a_deleted_property_breaks_only_the_formulas_that_read_it() {
    let (f, amount, kind) = grants();
    let t = f.title_id();
    let upper = f.formula("Upper", "upper(prop(\"Name\"))");
    delete_property(&f.db, &amount.id).expect("delete");

    let result = f.query(QuerySpec {
        sorts: vec![sort(&t, SortDirection::Asc)],
        ..Default::default()
    });
    let broken = f.cell(&result.rows[0], &kind);
    assert!(
        broken["error"]
            .as_str()
            .unwrap()
            .contains("no property named \"Amount\""),
        "{broken}"
    );
    assert_eq!(
        f.cell(&result.rows[0], &upper),
        json!("EU"),
        "unrelated formulas keep working"
    );

    let err = query_rows(
        &f.db,
        &f.database.id,
        &spec_with(cond(&kind.id, FilterOperator::IsEmpty, None)),
    )
    .unwrap_err();
    assert!(validation_message(err).contains("formula has a problem"));

    // A broken formula does not block creating an unrelated one.
    f.formula("Another", "length(prop(\"Name\"))");
}

#[test]
fn a_row_level_error_is_shown_in_that_row_only() {
    let f = setup();
    let t = f.title_id();
    let divisor = f.prop("Divisor", "number", None);
    let ratio = f.formula("Ratio", "100 / prop(\"Divisor\")");
    f.row(&[(&t, json!("ok")), (&divisor.id, json!(4))]);
    f.row(&[(&t, json!("zero")), (&divisor.id, json!(0))]);
    f.row(&[(&t, json!("empty"))]);
    let downstream = f.formula("Plus one", "prop(\"Ratio\") + 1");

    let result = f.query(QuerySpec {
        sorts: vec![sort(&t, SortDirection::Asc)],
        ..Default::default()
    });
    let by_title = |title: &str| {
        let i = f.titles(&result).iter().position(|x| x == title).unwrap();
        &result.rows[i]
    };
    assert_eq!(f.cell(by_title("ok"), &ratio), json!(25));
    assert_eq!(
        f.cell(by_title("zero"), &ratio)["error"],
        json!("Cannot divide by zero.")
    );
    assert_eq!(
        f.cell(by_title("empty"), &ratio)["error"],
        json!("Cannot divide by zero.")
    );
    assert!(f.cell(by_title("zero"), &downstream)["error"]
        .as_str()
        .unwrap()
        .contains("\"Ratio\" has an error in this row"));
    assert_eq!(f.cell(by_title("ok"), &downstream), json!(26));

    let filtered = f.query(spec_with(cond(
        &ratio.id,
        FilterOperator::GreaterThan,
        Some(json!(10)),
    )));
    assert_eq!(
        f.titles(&filtered),
        ["ok"],
        "rows with errors never match a filter"
    );
    assert_eq!(filtered.total, 1);
}

#[test]
fn repeated_queries_leave_no_temporary_state_behind() {
    let (f, _, kind) = grants();
    let spec = spec_with(cond(
        &kind.id,
        FilterOperator::Equals,
        Some(json!("Major Grant")),
    ));
    for _ in 0..20 {
        assert_eq!(query_rows(&f.db, &f.database.id, &spec).unwrap().total, 2);
    }
    // A failing query must release its temporary table as well.
    let failing = QuerySpec {
        filter: Some(cond(
            &kind.id,
            FilterOperator::Equals,
            Some(json!("Major Grant")),
        )),
        limit: Some(0),
        ..Default::default()
    };
    assert!(query_rows(&f.db, &f.database.id, &failing).is_err());
    let bad_op = spec_with(cond(&kind.id, FilterOperator::GreaterThan, Some(json!(1))));
    assert!(query_rows(&f.db, &f.database.id, &bad_op).is_err());
    for _ in 0..20 {
        assert_eq!(query_rows(&f.db, &f.database.id, &spec).unwrap().total, 2);
    }
}
