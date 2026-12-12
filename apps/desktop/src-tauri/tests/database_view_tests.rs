// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

mod common;

use common::*;
use notebarn_lib::db::database_views::{
    create_view, delete_view, duplicate_view, ensure_row_page, list_views, update_view,
};
use notebarn_lib::db::databases::update_row;
use notebarn_lib::db::pages::{get_page, list_pages};
use notebarn_lib::models::*;
use serde_json::{json, Map};

fn new_view(f: &Fixture, name: &str, kind: &str) -> DatabaseView {
    create_view(
        &f.db,
        CreateViewInput {
            database_id: f.database.id.clone(),
            name: name.to_string(),
            view_type: kind.to_string(),
            filter_query: None,
            sort_query: None,
            group_by: None,
            layout_config: None,
        },
    )
    .unwrap_or_else(|e| panic!("view {name}: {e}"))
}

#[test]
fn every_database_starts_with_a_table_view() {
    let f = setup();
    let views = list_views(&f.db, &f.database.id).unwrap();
    assert_eq!(views.len(), 1);
    assert_eq!(
        (views[0].name.as_str(), views[0].view_type.as_str()),
        ("Table", "table")
    );
}

#[test]
fn views_store_filters_sorts_grouping_and_layout() {
    let f = setup();
    let t = f.title_id();
    let status = f.prop("Status", "status", None);
    let filter = json!({"kind": "group", "logic": "and", "filters": [
        {"kind": "condition", "propertyId": t, "operator": "contains", "value": "deep"}
    ]});
    let sorts = json!([{"propertyId": t, "direction": "asc"}]);
    let group = json!({"propertyId": status.id, "direction": "asc"});
    let created = create_view(
        &f.db,
        CreateViewInput {
            database_id: f.database.id.clone(),
            name: "Board".to_string(),
            view_type: "board".to_string(),
            filter_query: Some(filter.to_string()),
            sort_query: Some(sorts.to_string()),
            group_by: Some(group.to_string()),
            layout_config: Some(json!({"hidden": ["x"], "cardSize": "large"}).to_string()),
        },
    )
    .unwrap();

    // What was stored can be run as a query unchanged.
    let spec = QuerySpec {
        filter: serde_json::from_str(created.filter_query.as_deref().unwrap()).unwrap(),
        sorts: serde_json::from_str(created.sort_query.as_deref().unwrap()).unwrap(),
        group_by: serde_json::from_str(created.group_by.as_deref().unwrap()).unwrap(),
        ..Default::default()
    };
    f.row(&[(&t, json!("Deep learning"))]);
    f.row(&[(&t, json!("Shallow"))]);
    assert_eq!(f.query(spec).total, 1);
    assert!(created.layout_config.unwrap().contains("cardSize"));
    assert_eq!(list_views(&f.db, &f.database.id).unwrap().len(), 2);
}

#[test]
fn view_input_is_validated() {
    let f = setup();
    let make = |name: &str, kind: &str, filter: Option<&str>, layout: Option<&str>| {
        create_view(
            &f.db,
            CreateViewInput {
                database_id: f.database.id.clone(),
                name: name.to_string(),
                view_type: kind.to_string(),
                filter_query: filter.map(str::to_string),
                sort_query: None,
                group_by: None,
                layout_config: layout.map(str::to_string),
            },
        )
        .unwrap_err()
    };
    assert!(validation_message(make("  ", "table", None, None)).contains("cannot be empty"));
    assert!(validation_message(make("X", "kanban", None, None)).contains("Unknown view type"));
    assert!(validation_message(make("X", "table", Some("{not json"), None)).contains("filter"));
    assert!(
        validation_message(make("X", "table", Some("{\"kind\":\"nope\"}"), None))
            .contains("could not be read")
    );
    assert!(
        validation_message(make("X", "table", None, Some("[1]"))).contains("must be a JSON object")
    );
    assert_eq!(
        list_views(&f.db, &f.database.id).unwrap().len(),
        1,
        "nothing was saved"
    );
}

#[test]
fn updating_changes_only_what_is_sent_and_empty_clears() {
    let f = setup();
    let t = f.title_id();
    let view = create_view(
        &f.db,
        CreateViewInput {
            database_id: f.database.id.clone(),
            name: "Mine".to_string(),
            view_type: "table".to_string(),
            filter_query: None,
            sort_query: Some(json!([{"propertyId": t, "direction": "desc"}]).to_string()),
            group_by: None,
            layout_config: Some(json!({"a": 1}).to_string()),
        },
    )
    .unwrap();
    let blank = UpdateViewInput {
        name: None,
        view_type: None,
        filter_query: None,
        sort_query: None,
        group_by: None,
        layout_config: None,
        position: None,
    };
    let renamed = update_view(
        &f.db,
        &view.id,
        UpdateViewInput {
            name: Some("Renamed".to_string()),
            view_type: Some("gallery".to_string()),
            ..blank.clone()
        },
    )
    .unwrap();
    assert_eq!(
        (renamed.name.as_str(), renamed.view_type.as_str()),
        ("Renamed", "gallery")
    );
    assert!(
        renamed.sort_query.is_some(),
        "sorts were not sent so they stay"
    );
    assert!(renamed.layout_config.is_some());

    let cleared = update_view(
        &f.db,
        &view.id,
        UpdateViewInput {
            sort_query: Some(String::new()),
            ..blank.clone()
        },
    )
    .unwrap();
    assert!(cleared.sort_query.is_none());
    assert!(cleared.layout_config.is_some());

    assert!(validation_message(
        update_view(
            &f.db,
            &view.id,
            UpdateViewInput {
                name: Some(" ".into()),
                ..blank.clone()
            }
        )
        .unwrap_err()
    )
    .contains("cannot be empty"));
    assert!(validation_message(
        update_view(
            &f.db,
            &view.id,
            UpdateViewInput {
                view_type: Some("x".into()),
                ..blank
            }
        )
        .unwrap_err()
    )
    .contains("Unknown view type"));
}

#[test]
fn views_can_be_duplicated_ordered_and_deleted_but_never_all_deleted() {
    let f = setup();
    let first = list_views(&f.db, &f.database.id).unwrap().remove(0);
    let board = new_view(&f, "Board", "board");
    let copy = duplicate_view(&f.db, &board.id).unwrap();
    assert_eq!(copy.name, "Board copy");
    assert_eq!(copy.view_type, "board");

    let names: Vec<String> = list_views(&f.db, &f.database.id)
        .unwrap()
        .into_iter()
        .map(|v| v.name)
        .collect();
    assert_eq!(
        names,
        ["Table", "Board", "Board copy"],
        "views keep their creation order"
    );

    delete_view(&f.db, &board.id).unwrap();
    delete_view(&f.db, &copy.id).unwrap();
    let err = delete_view(&f.db, &first.id).unwrap_err();
    assert!(validation_message(err).contains("at least one view"));
    assert_eq!(list_views(&f.db, &f.database.id).unwrap().len(), 1);
}

#[test]
fn a_row_gets_a_page_once_and_it_stays_out_of_the_sidebar() {
    let f = setup();
    let t = f.title_id();
    let row = f.row(&[(&t, json!("Grant proposal"))]);
    let workspace = f.database.workspace_id.clone();
    let before = list_pages(&f.db, &workspace).unwrap().len();

    let page = ensure_row_page(&f.db, &row.id).unwrap();
    assert_eq!(page.title, "Grant proposal");
    assert_eq!(
        ensure_row_page(&f.db, &row.id).unwrap().id,
        page.id,
        "opening again reuses the page"
    );
    assert_eq!(
        list_pages(&f.db, &workspace).unwrap().len(),
        before,
        "row pages are not listed with ordinary pages"
    );
    assert!(
        get_page(&f.db, &page.id).is_ok(),
        "but the page itself exists"
    );

    // Renaming the row renames the page.
    let mut changes = Map::new();
    changes.insert(t, json!("Grant proposal v2"));
    update_row(&f.db, &row.id, UpdateRowInput { values: changes }).unwrap();
    assert_eq!(
        get_page(&f.db, &page.id).unwrap().title,
        "Grant proposal v2"
    );

    // And renaming the page renames the row, so the two never disagree.
    notebarn_lib::db::pages::update_page(
        &f.db,
        &page.id,
        UpdatePageInput {
            title: Some("Renamed from the page".to_string()),
            parent_page_id: None,
            icon: None,
            cover_url: None,
            is_favorite: None,
            position: None,
            order_key: None,
            page_font: None,
            width: None,
            is_locked: None,
        },
    )
    .unwrap();
    let after = notebarn_lib::db::databases::get_row(&f.db, &row.id).unwrap();
    let values: serde_json::Value = serde_json::from_str(&after.values_json).unwrap();
    assert_eq!(values[&f.title_id()], json!("Renamed from the page"));

    // A row without a title still gets a usable page.
    let blank = f.row(&[]);
    assert_eq!(ensure_row_page(&f.db, &blank.id).unwrap().title, "Untitled");
}
