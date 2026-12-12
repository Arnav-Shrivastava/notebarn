// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

mod common;

use common::*;
use notebarn_lib::db::database_query::query_rows;
use notebarn_lib::db::databases::{
    create_database, create_property, create_row, delete_property, delete_row, update_property,
    update_row,
};
use notebarn_lib::db::relations::{create_relation_property, set_row_relation};
use notebarn_lib::db::rollups::create_rollup_property;
use notebarn_lib::models::*;
use serde_json::{json, Map, Value};
use std::collections::BTreeSet;

/// Projects (the fixture database) linked to Grants through a two-way relation.
struct World {
    f: Fixture,
    grants: Database,
    grant_title: String,
    amount: Property,
    funded: Property,
    awarded: Property,
    link: Property,
    mirror: Property,
    projects: Vec<DatabaseRow>,
    grant_rows: Vec<DatabaseRow>,
}

fn grant_database(f: &Fixture) -> Database {
    create_database(
        &f.db,
        CreateDatabaseInput {
            workspace_id: f.database.workspace_id.clone(),
            name: "Grants".to_string(),
            description: None,
            icon: None,
            page_id: None,
        },
    )
    .expect("grants database")
}

fn add_property(f: &Fixture, database: &Database, name: &str, kind: &str) -> Property {
    create_property(
        &f.db,
        CreatePropertyInput {
            database_id: database.id.clone(),
            name: name.to_string(),
            property_type: kind.to_string(),
            config: None,
            description: None,
        },
    )
    .unwrap_or_else(|e| panic!("property {name}: {e}"))
}

fn add_row(f: &Fixture, database: &Database, cells: &[(&str, Value)]) -> DatabaseRow {
    let mut values = Map::new();
    for (id, v) in cells {
        values.insert((*id).to_string(), v.clone());
    }
    create_row(
        &f.db,
        CreateRowInput {
            database_id: database.id.clone(),
            values: Some(values),
        },
    )
    .expect("row")
}

fn title_of(f: &Fixture, database: &Database) -> String {
    notebarn_lib::db::databases::list_properties(&f.db, &database.id)
        .unwrap()
        .into_iter()
        .find(|p| p.property_type == "title")
        .unwrap()
        .id
}

fn world() -> World {
    let f = setup();
    let grants = grant_database(&f);
    let grant_title = title_of(&f, &grants);
    let amount = add_property(&f, &grants, "Amount", "number");
    let funded = add_property(&f, &grants, "Funded", "checkbox");
    let awarded = add_property(&f, &grants, "Awarded", "date");

    let link = create_relation_property(
        &f.db,
        CreateRelationPropertyInput {
            database_id: f.database.id.clone(),
            name: "Grants".to_string(),
            target_database_id: grants.id.clone(),
            two_way: true,
            two_way_name: Some("Project".to_string()),
            description: None,
        },
    )
    .expect("relation");
    let mirror = notebarn_lib::db::databases::list_properties(&f.db, &grants.id)
        .unwrap()
        .into_iter()
        .find(|p| p.name == "Project")
        .expect("mirror property");

    let t = f.title_id();
    let projects = ["Alpha", "Beta", "Gamma"]
        .iter()
        .map(|n| f.row(&[(&t, json!(n))]))
        .collect();
    let grant_rows = vec![
        add_row(
            &f,
            &grants,
            &[
                (&grant_title, json!("G1")),
                (&amount.id, json!(100)),
                (&funded.id, json!(true)),
                (&awarded.id, json!("2026-03-01")),
            ],
        ),
        add_row(
            &f,
            &grants,
            &[
                (&grant_title, json!("G2")),
                (&amount.id, json!(250)),
                (&funded.id, json!(false)),
                (&awarded.id, json!("2026-01-15")),
            ],
        ),
        add_row(
            &f,
            &grants,
            &[
                (&grant_title, json!("G3")),
                (&amount.id, json!(50)),
                (&funded.id, json!(true)),
                (&awarded.id, json!("2026-02-10T09:00")),
            ],
        ),
        add_row(
            &f,
            &grants,
            &[
                (&grant_title, json!("G4")),
                (&amount.id, json!(400)),
                (&funded.id, json!(true)),
            ],
        ),
    ];
    World {
        f,
        grants,
        grant_title,
        amount,
        funded,
        awarded,
        link,
        mirror,
        projects,
        grant_rows,
    }
}

impl World {
    fn link_all(&self) {
        let ids = |rows: &[&DatabaseRow]| rows.iter().map(|r| r.id.clone()).collect::<Vec<_>>();
        let g = &self.grant_rows;
        set_row_relation(
            &self.f.db,
            &self.projects[0].id,
            &self.link.id,
            ids(&[&g[0], &g[1], &g[2]]),
        )
        .unwrap();
        set_row_relation(
            &self.f.db,
            &self.projects[1].id,
            &self.link.id,
            ids(&[&g[3]]),
        )
        .unwrap();
    }

    fn rollup(&self, name: &str, target: &Property, calculation: RollupCalculation) -> Property {
        create_rollup_property(
            &self.f.db,
            CreateRollupPropertyInput {
                database_id: self.f.database.id.clone(),
                name: name.to_string(),
                relation_property_id: self.link.id.clone(),
                target_property_id: target.id.clone(),
                calculation,
                description: None,
            },
        )
        .unwrap_or_else(|e| panic!("rollup {name}: {e}"))
    }

    /// Cell values of every project, by project title.
    fn project_cells(&self, property: &Property) -> Vec<(String, Value)> {
        let result = self.f.query(QuerySpec {
            sorts: vec![sort(&self.f.title_id(), SortDirection::Asc)],
            ..Default::default()
        });
        let t = self.f.title_id();
        result
            .rows
            .iter()
            .map(|r| {
                let v: Value = serde_json::from_str(&r.values_json).unwrap();
                (
                    v[&t].as_str().unwrap().to_string(),
                    v.get(&property.id).cloned().unwrap_or(Value::Null),
                )
            })
            .collect()
    }

    fn cached(&self, property: &Property) -> BTreeSet<String> {
        self.f
            .db
            .with_reader(|conn| {
                let mut stmt =
                    conn.prepare("SELECT row_id FROM rollup_cache WHERE property_id = ?1")?;
                let rows = stmt.query_map([&property.id], |r| r.get::<_, String>(0))?;
                Ok(rows.collect::<Result<BTreeSet<_>, _>>()?)
            })
            .unwrap()
    }

    fn ids(&self, rows: &[usize]) -> BTreeSet<String> {
        rows.iter().map(|i| self.projects[*i].id.clone()).collect()
    }
}

fn cell_at(cells: &[(String, Value)], title: &str) -> Value {
    cells.iter().find(|(t, _)| t == title).unwrap().1.clone()
}

#[test]
fn two_way_relations_stay_in_sync_from_either_side() {
    let w = world();
    w.link_all();
    let g = &w.grant_rows;

    let project_links = |index: usize| -> Vec<String> {
        let row = w.f.query(spec_with(cond(
            &w.f.title_id(),
            FilterOperator::Equals,
            Some(json!(["Alpha", "Beta", "Gamma"][index])),
        )));
        let v: Value = serde_json::from_str(&row.rows[0].values_json).unwrap();
        serde_json::from_value(v[&w.link.id].clone()).unwrap()
    };
    assert_eq!(
        project_links(0),
        [g[0].id.clone(), g[1].id.clone(), g[2].id.clone()]
    );
    assert_eq!(
        project_links(2),
        Vec::<String>::new(),
        "an unlinked row shows an empty list"
    );

    // The grant side sees the same links through the mirror property.
    let grant_side = query_rows(
        &w.f.db,
        &w.grants.id,
        &spec_with(cond(
            &w.grant_title,
            FilterOperator::Equals,
            Some(json!("G2")),
        )),
    )
    .unwrap();
    let v: Value = serde_json::from_str(&grant_side.rows[0].values_json).unwrap();
    assert_eq!(v[&w.mirror.id], json!([w.projects[0].id]));

    // Editing from the grant side updates the project side.
    set_row_relation(
        &w.f.db,
        &g[1].id,
        &w.mirror.id,
        vec![w.projects[1].id.clone(), w.projects[2].id.clone()],
    )
    .unwrap();
    assert!(!project_links(0).contains(&g[1].id));
    assert!(project_links(1).contains(&g[1].id));
    assert_eq!(project_links(2), [g[1].id.clone()]);

    // Config and mirror properties are recorded.
    let config: Value = serde_json::from_str(w.link.config.as_deref().unwrap()).unwrap();
    assert_eq!(config["isTwoWay"], json!(true));
    assert_eq!(config["twoWayPropertyId"], json!(w.mirror.id));
    assert_eq!(w.mirror.property_type, "relation");
}

#[test]
fn one_way_relations_have_no_mirror() {
    let w = world();
    let before = notebarn_lib::db::databases::list_properties(&w.f.db, &w.grants.id)
        .unwrap()
        .len();
    create_relation_property(
        &w.f.db,
        CreateRelationPropertyInput {
            database_id: w.f.database.id.clone(),
            name: "Also funded by".to_string(),
            target_database_id: w.grants.id.clone(),
            two_way: false,
            two_way_name: None,
            description: None,
        },
    )
    .unwrap();
    assert_eq!(
        notebarn_lib::db::databases::list_properties(&w.f.db, &w.grants.id)
            .unwrap()
            .len(),
        before
    );
}

#[test]
fn relations_can_be_set_while_creating_and_updating_rows() {
    let w = world();
    let t = w.f.title_id();
    let mut values = Map::new();
    values.insert(t.clone(), json!("Delta"));
    values.insert(
        w.link.id.clone(),
        json!([w.grant_rows[0].id, w.grant_rows[3].id]),
    );
    let created = create_row(
        &w.f.db,
        CreateRowInput {
            database_id: w.f.database.id.clone(),
            values: Some(values),
        },
    )
    .unwrap();

    let result = w.f.query(spec_with(cond(
        &w.link.id,
        FilterOperator::Contains,
        Some(json!(w.grant_rows[3].id)),
    )));
    assert_eq!(result.rows.len(), 1);
    assert_eq!(result.rows[0].id, created.id);

    let mut changes = Map::new();
    changes.insert(w.link.id.clone(), json!([w.grant_rows[1].id]));
    update_row(&w.f.db, &created.id, UpdateRowInput { values: changes }).unwrap();
    let again = w.f.query(spec_with(cond(
        &w.link.id,
        FilterOperator::Contains,
        Some(json!(w.grant_rows[1].id)),
    )));
    assert_eq!(again.rows[0].id, created.id);
    let none = w.f.query(spec_with(cond(
        &w.link.id,
        FilterOperator::Contains,
        Some(json!(w.grant_rows[3].id)),
    )));
    assert_eq!(none.total, 0);
}

#[test]
fn relation_filters() {
    let w = world();
    w.link_all();
    let names = |r: &QueryResult| {
        let mut v = w.f.titles(r);
        v.sort();
        v
    };
    assert_eq!(
        names(&w.f.query(spec_with(cond(&w.link.id, FilterOperator::IsEmpty, None)))),
        ["Gamma"]
    );
    assert_eq!(
        names(&w.f.query(spec_with(cond(
            &w.link.id,
            FilterOperator::IsNotEmpty,
            None
        )))),
        ["Alpha", "Beta"]
    );
    let g4 = &w.grant_rows[3].id;
    assert_eq!(
        names(&w.f.query(spec_with(cond(
            &w.link.id,
            FilterOperator::Contains,
            Some(json!(g4))
        )))),
        ["Beta"]
    );
    assert_eq!(
        names(&w.f.query(spec_with(cond(
            &w.link.id,
            FilterOperator::NotContains,
            Some(json!(g4))
        )))),
        ["Alpha", "Gamma"]
    );

    let sort_err = query_rows(
        &w.f.db,
        &w.f.database.id,
        &QuerySpec {
            sorts: vec![sort(&w.link.id, SortDirection::Asc)],
            ..Default::default()
        },
    )
    .unwrap_err();
    assert!(validation_message(sort_err).contains("links to other rows"));
    let eq_err = query_rows(
        &w.f.db,
        &w.f.database.id,
        &spec_with(cond(&w.link.id, FilterOperator::Equals, Some(json!("x")))),
    )
    .unwrap_err();
    assert!(validation_message(eq_err).contains("does not support that filter"));
}

#[test]
fn links_are_validated() {
    let w = world();
    let bad = |target: &str| {
        validation_message(
            set_row_relation(
                &w.f.db,
                &w.projects[0].id,
                &w.link.id,
                vec![target.to_string()],
            )
            .unwrap_err(),
        )
    };
    assert!(
        bad(&w.projects[1].id).contains("can only link to rows of its target database"),
        "a row of the wrong database"
    );
    assert!(bad("no-such-row").contains("must still exist"));

    delete_row(&w.f.db, &w.grant_rows[0].id).unwrap();
    assert!(
        bad(&w.grant_rows[0].id).contains("must still exist"),
        "a deleted row"
    );

    let not_relation =
        set_row_relation(&w.f.db, &w.projects[0].id, &w.f.title_id(), vec![]).unwrap_err();
    assert!(validation_message(not_relation).contains("not a relation"));
    let wrong_side =
        set_row_relation(&w.f.db, &w.grant_rows[1].id, &w.link.id, vec![]).unwrap_err();
    assert!(validation_message(wrong_side).contains("not a relation of this row's database"));

    // Linking the same row twice in one list is harmless.
    let ids = vec![w.grant_rows[1].id.clone(), w.grant_rows[1].id.clone()];
    set_row_relation(&w.f.db, &w.projects[0].id, &w.link.id, ids).unwrap();
    let row = w.f.query(spec_with(cond(
        &w.link.id,
        FilterOperator::IsNotEmpty,
        None,
    )));
    let v: Value = serde_json::from_str(&row.rows[0].values_json).unwrap();
    assert_eq!(v[&w.link.id].as_array().unwrap().len(), 1);
}

#[test]
fn relation_and_rollup_creation_is_validated() {
    let w = world();
    let make = |input: CreateRelationPropertyInput| {
        validation_message(create_relation_property(&w.f.db, input).unwrap_err())
    };
    let base = |name: &str| CreateRelationPropertyInput {
        database_id: w.f.database.id.clone(),
        name: name.to_string(),
        target_database_id: w.grants.id.clone(),
        two_way: true,
        two_way_name: None,
        description: None,
    };
    // The mirror would be called "Projects"? No: it defaults to this database's name, which is
    // fine here, but a clash on either side is explained.
    let mut clash = base("Second link");
    clash.two_way_name = Some("Amount".to_string());
    assert!(make(clash).contains("Give the linked property a different name"));
    assert!(make(base("Grants")).contains("already has a property named"));

    let other_ws = notebarn_lib::db::workspaces::create_workspace(
        &w.f.db,
        CreateWorkspaceInput {
            name: "Other".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .unwrap();
    let foreign = create_database(
        &w.f.db,
        CreateDatabaseInput {
            workspace_id: other_ws.id,
            name: "Foreign".to_string(),
            description: None,
            icon: None,
            page_id: None,
        },
    )
    .unwrap();
    let mut cross = base("Cross");
    cross.target_database_id = foreign.id;
    assert!(make(cross).contains("same workspace"));

    let generic = create_property(
        &w.f.db,
        CreatePropertyInput {
            database_id: w.f.database.id.clone(),
            name: "Sneaky".to_string(),
            property_type: "relation".to_string(),
            config: None,
            description: None,
        },
    )
    .unwrap_err();
    assert!(validation_message(generic).contains("dedicated relation option"));

    let rollup_err = |target: &Property, calculation| {
        validation_message(
            create_rollup_property(
                &w.f.db,
                CreateRollupPropertyInput {
                    database_id: w.f.database.id.clone(),
                    name: "Bad".to_string(),
                    relation_property_id: w.link.id.clone(),
                    target_property_id: target.id.clone(),
                    calculation,
                    description: None,
                },
            )
            .unwrap_err(),
        )
    };
    assert!(rollup_err(&w.funded, RollupCalculation::Sum).contains("needs a number, rating or ID"));
    assert!(rollup_err(&w.amount, RollupCalculation::PercentChecked).contains("needs a checkbox"));
    assert!(rollup_err(&w.amount, RollupCalculation::Earliest).contains("needs a date"));
    let tags = add_property_in_grants(&w, "Tags", "multi_select");
    assert!(rollup_err(&tags, RollupCalculation::Unique).contains("not supported"));
    let own_property = w.f.prop("Year", "number", None);
    assert!(rollup_err(&own_property, RollupCalculation::Sum)
        .contains("Choose a property of the database that 'Grants' links to"));
    let not_relation = create_rollup_property(
        &w.f.db,
        CreateRollupPropertyInput {
            database_id: w.f.database.id.clone(),
            name: "Bad".to_string(),
            relation_property_id: own_property.id.clone(),
            target_property_id: w.amount.id.clone(),
            calculation: RollupCalculation::Sum,
            description: None,
        },
    )
    .unwrap_err();
    assert!(validation_message(not_relation).contains("Choose a relation property"));

    let edit = update_property(
        &w.f.db,
        &w.link.id,
        UpdatePropertyInput {
            name: None,
            config: Some("{}".to_string()),
            description: None,
            position: None,
        },
    )
    .unwrap_err();
    assert!(validation_message(edit).contains("cannot be changed"));
}

fn add_property_in_grants(w: &World, name: &str, kind: &str) -> Property {
    add_property(&w.f, &w.grants, name, kind)
}

#[test]
fn rollups_calculate_every_kind_of_summary() {
    let w = world();
    w.link_all();
    let title = w.grant_title.clone();
    let title_property = notebarn_lib::db::databases::list_properties(&w.f.db, &w.grants.id)
        .unwrap()
        .into_iter()
        .find(|p| p.id == title)
        .unwrap();

    let total = w.rollup("Total", &w.amount, RollupCalculation::Sum);
    let count = w.rollup("Count", &title_property, RollupCalculation::Count);
    let average = w.rollup("Average", &w.amount, RollupCalculation::Average);
    let smallest = w.rollup("Smallest", &w.amount, RollupCalculation::Min);
    let largest = w.rollup("Largest", &w.amount, RollupCalculation::Max);
    let share = w.rollup("Share funded", &w.funded, RollupCalculation::PercentChecked);
    let first = w.rollup("First award", &w.awarded, RollupCalculation::Earliest);
    let last = w.rollup("Last award", &w.awarded, RollupCalculation::Latest);
    let amounts = w.rollup("Amounts", &w.amount, RollupCalculation::Unique);

    let at = |p: &Property, who: &str| cell_at(&w.project_cells(p), who);
    assert_eq!(
        (at(&total, "Alpha"), at(&total, "Beta"), at(&total, "Gamma")),
        (json!(400), json!(400), json!(0))
    );
    assert_eq!(
        (at(&count, "Alpha"), at(&count, "Beta"), at(&count, "Gamma")),
        (json!(3), json!(1), json!(0))
    );
    assert!((at(&average, "Alpha").as_f64().unwrap() - 133.333_333).abs() < 1e-3);
    assert_eq!(
        (at(&average, "Beta"), at(&average, "Gamma")),
        (json!(400), Value::Null)
    );
    assert_eq!(
        (at(&smallest, "Alpha"), at(&largest, "Alpha")),
        (json!(50), json!(250))
    );
    assert_eq!(
        (at(&smallest, "Gamma"), at(&largest, "Gamma")),
        (Value::Null, Value::Null)
    );
    assert!((at(&share, "Alpha").as_f64().unwrap() - 66.666_666).abs() < 1e-3);
    assert_eq!(
        (at(&share, "Beta"), at(&share, "Gamma")),
        (json!(100), json!(0))
    );
    assert_eq!(
        (at(&first, "Alpha"), at(&last, "Alpha")),
        (json!("2026-01-15"), json!("2026-03-01"))
    );
    assert_eq!(
        at(&first, "Beta"),
        Value::Null,
        "a related row without a date adds nothing"
    );
    assert_eq!(
        at(&amounts, "Alpha"),
        json!([50, 100, 250]),
        "numbers sort as numbers"
    );
    assert_eq!(at(&amounts, "Gamma"), json!([]));
}

#[test]
fn rollups_work_in_filters_sorts_groups_and_calculations() {
    let w = world();
    w.link_all();
    let total = w.rollup("Total", &w.amount, RollupCalculation::Sum);
    let latest = w.rollup("Last award", &w.awarded, RollupCalculation::Latest);

    // Alpha and Beta both total 400; Gamma 0.
    let big = w.f.query(spec_with(cond(
        &total.id,
        FilterOperator::GreaterThanOrEqual,
        Some(json!(400)),
    )));
    let mut names = w.f.titles(&big);
    names.sort();
    assert_eq!(names, ["Alpha", "Beta"]);

    let t = w.f.title_id();
    let sorted = w.f.query(QuerySpec {
        sorts: vec![
            sort(&total.id, SortDirection::Desc),
            sort(&t, SortDirection::Desc),
        ],
        ..Default::default()
    });
    assert_eq!(w.f.titles(&sorted), ["Beta", "Alpha", "Gamma"]);

    let grouped = w.f.query(QuerySpec {
        group_by: Some(GroupSpec {
            property_id: total.id.clone(),
            direction: SortDirection::Desc,
        }),
        ..Default::default()
    });
    let summary: Vec<(Value, i64)> = grouped
        .groups
        .iter()
        .map(|g| (g.key.clone(), g.count))
        .collect();
    assert_eq!(summary, [(json!(400), 2), (json!(0), 1)]);

    let agg = w.f.query(QuerySpec {
        aggregates: vec![AggregateSpec {
            property_id: total.id.clone(),
            op: AggregateOp::Sum,
        }],
        ..Default::default()
    });
    assert_eq!(agg.aggregates[0].value, json!(800));

    let recent = w.f.query(spec_with(cond(
        &latest.id,
        FilterOperator::GreaterThan,
        Some(json!("2026-02-01")),
    )));
    assert_eq!(w.f.titles(&recent), ["Alpha"]);

    // Returned rows carry their rollups even when nothing filters on them.
    let plain = w.f.query(QuerySpec {
        limit: Some(1),
        ..Default::default()
    });
    assert!(serde_json::from_str::<Value>(&plain.rows[0].values_json)
        .unwrap()
        .get(&total.id)
        .is_some());
}

#[test]
fn rollup_caching_is_incremental() {
    let w = world();
    w.link_all();
    let title_property = notebarn_lib::db::databases::list_properties(&w.f.db, &w.grants.id)
        .unwrap()
        .into_iter()
        .find(|p| p.id == w.grant_title)
        .unwrap();
    let total = w.rollup("Total", &w.amount, RollupCalculation::Sum);
    let count = w.rollup("Count", &title_property, RollupCalculation::Count);
    let (alpha, beta, gamma) = (0, 1, 2);
    let notes = w.f.prop("Notes", "text", None);

    assert!(
        w.cached(&total).is_empty(),
        "nothing is cached before the first read"
    );
    w.f.query(QuerySpec::default());
    assert_eq!(w.cached(&total), w.ids(&[alpha, beta, gamma]));
    assert_eq!(w.cached(&count), w.ids(&[alpha, beta, gamma]));

    // Editing a value only drops the rollups that read that property of that row.
    let mut change = Map::new();
    change.insert(w.amount.id.clone(), json!(1000));
    update_row(
        &w.f.db,
        &w.grant_rows[0].id,
        UpdateRowInput { values: change },
    )
    .unwrap();
    assert_eq!(
        w.cached(&total),
        w.ids(&[beta, gamma]),
        "only Alpha's total reads G1's amount"
    );
    assert_eq!(
        w.cached(&count),
        w.ids(&[alpha, beta, gamma]),
        "a count does not read the amount"
    );
    assert_eq!(cell_at(&w.project_cells(&total), "Alpha"), json!(1300));
    assert_eq!(
        w.cached(&total),
        w.ids(&[alpha, beta, gamma]),
        "recomputed and cached again"
    );

    // Editing a property no rollup reads drops nothing.
    let mut other = Map::new();
    other.insert(notes.id.clone(), json!("scribble"));
    update_row(&w.f.db, &w.projects[0].id, UpdateRowInput { values: other }).unwrap();
    assert_eq!(w.cached(&total).len(), 3);

    // Linking a row drops only the rollups of the rows whose links changed.
    set_row_relation(
        &w.f.db,
        &w.projects[2].id,
        &w.link.id,
        vec![w.grant_rows[0].id.clone()],
    )
    .unwrap();
    assert_eq!(w.cached(&total), w.ids(&[alpha, beta]));
    assert_eq!(w.cached(&count), w.ids(&[alpha, beta]));
    assert_eq!(cell_at(&w.project_cells(&total), "Gamma"), json!(1000));
    assert_eq!(cell_at(&w.project_cells(&count), "Gamma"), json!(1));

    // Setting the links a row already has changes nothing.
    set_row_relation(
        &w.f.db,
        &w.projects[2].id,
        &w.link.id,
        vec![w.grant_rows[0].id.clone()],
    )
    .unwrap();
    assert_eq!(w.cached(&total).len(), 3);

    // Editing from the grant side drops the rollups of every project that gained or lost a link.
    set_row_relation(
        &w.f.db,
        &w.grant_rows[1].id,
        &w.mirror.id,
        vec![w.projects[1].id.clone()],
    )
    .unwrap();
    assert_eq!(
        w.cached(&total),
        w.ids(&[gamma]),
        "G2 moved from Alpha to Beta"
    );
    assert_eq!(cell_at(&w.project_cells(&total), "Alpha"), json!(1050));
    assert_eq!(cell_at(&w.project_cells(&total), "Beta"), json!(650));

    // Deleting a linked row drops the rollups of the rows that linked to it, and only those.
    w.f.query(QuerySpec::default());
    delete_row(&w.f.db, &w.grant_rows[3].id).unwrap();
    assert_eq!(w.cached(&total), w.ids(&[alpha, gamma]));
    assert_eq!(cell_at(&w.project_cells(&total), "Beta"), json!(250));
    assert_eq!(cell_at(&w.project_cells(&count), "Beta"), json!(1));
}

#[test]
fn deleted_rows_vanish_from_links_and_rollups() {
    let w = world();
    w.link_all();
    let total = w.rollup("Total", &w.amount, RollupCalculation::Sum);
    assert_eq!(cell_at(&w.project_cells(&total), "Alpha"), json!(400));
    delete_row(&w.f.db, &w.grant_rows[1].id).unwrap();
    assert_eq!(cell_at(&w.project_cells(&total), "Alpha"), json!(150));
    let result = w.f.query(spec_with(cond(
        &w.f.title_id(),
        FilterOperator::Equals,
        Some(json!("Alpha")),
    )));
    let v: Value = serde_json::from_str(&result.rows[0].values_json).unwrap();
    assert_eq!(
        v[&w.link.id].as_array().unwrap().len(),
        2,
        "links to deleted rows are not shown"
    );
}

#[test]
fn deleting_a_relation_breaks_its_rollups_without_losing_the_other_side() {
    let w = world();
    w.link_all();
    let total = w.rollup("Total", &w.amount, RollupCalculation::Sum);
    w.f.query(QuerySpec::default());
    assert!(!w.cached(&total).is_empty());

    delete_property(&w.f.db, &w.link.id).unwrap();
    assert!(
        w.cached(&total).is_empty(),
        "cached values of broken rollups are dropped"
    );
    let broken = cell_at(&w.project_cells(&total), "Alpha");
    assert!(
        broken["error"]
            .as_str()
            .unwrap()
            .contains("relation this rollup follows was deleted"),
        "{broken}"
    );

    // The mirror stays as a one-way relation and keeps its links.
    let grant_side = query_rows(
        &w.f.db,
        &w.grants.id,
        &spec_with(cond(&w.mirror.id, FilterOperator::IsNotEmpty, None)),
    )
    .unwrap();
    assert_eq!(grant_side.total, 4);
    set_row_relation(&w.f.db, &w.grant_rows[0].id, &w.mirror.id, vec![]).unwrap();

    // A broken rollup holds an error in each row, so nothing matches a filter on it.
    let filtered = query_rows(
        &w.f.db,
        &w.f.database.id,
        &spec_with(cond(&total.id, FilterOperator::GreaterThan, Some(json!(1)))),
    )
    .unwrap();
    assert_eq!(filtered.total, 0);
}

#[test]
fn deleting_the_rolled_up_property_breaks_the_rollup_only() {
    let w = world();
    w.link_all();
    let total = w.rollup("Total", &w.amount, RollupCalculation::Sum);
    let count = w.rollup(
        "Count",
        &add_property_in_grants(&w, "Notes", "text"),
        RollupCalculation::Count,
    );
    w.f.query(QuerySpec::default());
    delete_property(&w.f.db, &w.amount.id).unwrap();
    let broken = cell_at(&w.project_cells(&total), "Alpha");
    assert!(
        broken["error"]
            .as_str()
            .unwrap()
            .contains("property this rollup calculates was deleted"),
        "{broken}"
    );
    assert_eq!(
        cell_at(&w.project_cells(&count), "Alpha"),
        json!(3),
        "other rollups are unaffected"
    );
}

#[test]
fn many_links_stay_fast_and_correct() {
    // 300 projects x 20 grants each: one read computes every rollup in a single query.
    let f = setup();
    let grants = grant_database(&f);
    let grant_title = title_of(&f, &grants);
    let amount = add_property(&f, &grants, "Amount", "number");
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
    let rollup = create_rollup_property(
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
    let grant_ids: Vec<String> = (0..400)
        .map(|i| {
            add_row(
                &f,
                &grants,
                &[
                    (&grant_title, json!(format!("g{i}"))),
                    (&amount.id, json!(i)),
                ],
            )
            .id
        })
        .collect();
    let t = f.title_id();
    let mut expected = Vec::new();
    for p in 0..300usize {
        let ids: Vec<String> = (0..20).map(|k| grant_ids[(p + k) % 400].clone()).collect();
        expected.push((p..p + 20).map(|i| (i % 400) as i64).sum::<i64>());
        let mut values = Map::new();
        values.insert(t.clone(), json!(format!("p{p:03}")));
        values.insert(link.id.clone(), json!(ids));
        create_row(
            &f.db,
            CreateRowInput {
                database_id: f.database.id.clone(),
                values: Some(values),
            },
        )
        .unwrap();
    }
    let result = f.query(QuerySpec {
        sorts: vec![sort(&t, SortDirection::Asc)],
        limit: Some(300),
        ..Default::default()
    });
    let totals: Vec<i64> = result
        .rows
        .iter()
        .map(|r| {
            serde_json::from_str::<Value>(&r.values_json).unwrap()[&rollup.id]
                .as_i64()
                .unwrap()
        })
        .collect();
    assert_eq!(totals, expected);
}

#[test]
fn a_custom_database_combines_a_relation_a_rollup_and_a_formula() {
    // The "Grant Applications" database from the Stage C guide, with reviews as the related rows.
    let f = setup();
    let reviews = grant_database(&f);
    let score = add_property(&f, &reviews, "Score", "number");
    let review_title = title_of(&f, &reviews);

    let funder = f.prop(
        "Funder",
        "select",
        Some(json!({"options": [{"id": "erc", "name": "ERC", "color": "blue"}]})),
    );
    let amount = f.prop("Amount", "number", None);
    let deadline = f.prop("Deadline", "date", None);
    let status = f.prop("Status", "status", None);
    let kind = f.prop(
        "Kind",
        "formula",
        Some(json!({"expression": "if(prop(\"Amount\") > 100000, \"Major Grant\", \"Standard Grant\")"})),
    );
    let relation = create_relation_property(
        &f.db,
        CreateRelationPropertyInput {
            database_id: f.database.id.clone(),
            name: "Reviews".to_string(),
            target_database_id: reviews.id.clone(),
            two_way: true,
            two_way_name: Some("Application".to_string()),
            description: None,
        },
    )
    .unwrap();
    let average = create_rollup_property(
        &f.db,
        CreateRollupPropertyInput {
            database_id: f.database.id.clone(),
            name: "Average score".to_string(),
            relation_property_id: relation.id.clone(),
            target_property_id: score.id.clone(),
            calculation: RollupCalculation::Average,
            description: None,
        },
    )
    .unwrap();

    let t = f.title_id();
    let review_a = add_row(
        &f,
        &reviews,
        &[(&review_title, json!("Review A")), (&score.id, json!(4))],
    );
    let review_b = add_row(
        &f,
        &reviews,
        &[(&review_title, json!("Review B")), (&score.id, json!(5))],
    );
    let mut values = Map::new();
    values.insert(t.clone(), json!("Climate fellowship"));
    values.insert(funder.id.clone(), json!("erc"));
    values.insert(amount.id.clone(), json!(250_000));
    values.insert(
        deadline.id.clone(),
        json!({"start": "2027-03-31", "reminderMinutes": 1440}),
    );
    values.insert(status.id.clone(), json!("in-progress"));
    values.insert(relation.id.clone(), json!([review_a.id, review_b.id]));
    let row = create_row(
        &f.db,
        CreateRowInput {
            database_id: f.database.id.clone(),
            values: Some(values),
        },
    )
    .unwrap();

    let result = f.query(spec_with(cond(
        &kind.id,
        FilterOperator::Equals,
        Some(json!("Major Grant")),
    )));
    assert_eq!(result.total, 1);
    assert_eq!(result.rows[0].id, row.id);
    let cells: Value = serde_json::from_str(&result.rows[0].values_json).unwrap();
    assert_eq!(cells[&kind.id], json!("Major Grant"));
    assert_eq!(cells[&average.id], json!(4.5));
    assert_eq!(cells[&relation.id], json!([review_a.id, review_b.id]));
    assert_eq!(cells[&deadline.id]["reminderMinutes"], json!(1440));
}
