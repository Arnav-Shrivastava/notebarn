// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Views of canvas items (prompt 4.6): the read-only table of a selection, and the graph of a
//! selection. Nothing is copied: every read comes from the canvas and its sources.

mod common;

use common::{cond, sort, spec_with};
use notebarn_lib::db::annotations::{create_annotation, delete_annotation};
use notebarn_lib::db::canvas::{
    create_canvas, create_canvas_connectors, create_canvas_items, get_canvas_selection_graph,
    update_canvas_items,
};
use notebarn_lib::db::database_query::query_rows;
use notebarn_lib::db::databases::{list_databases, list_properties};
use notebarn_lib::db::pages::create_page;
use notebarn_lib::db::projections::canvas_selection::{
    close_selection_table, open_selection_table,
};
use notebarn_lib::db::references::{create_item, delete_item, update_item};
use notebarn_lib::db::trash::restore_reference;
use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::filestore::attach_file;
use notebarn_lib::models::*;
use notebarn_lib::reader::extractor::create_test_pdf_bytes;
use serde_json::{json, Value};
use tempfile::{tempdir, TempDir};

struct Fx {
    db: Db,
    paths: DbPaths,
    dir: TempDir,
    ws: String,
    canvas: Canvas,
}

fn setup() -> Fx {
    let dir = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(dir.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths.clone()).expect("init db");
    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Views".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("workspace")
    .id;
    let canvas = create_canvas(
        &db,
        CreateCanvasInput {
            workspace_id: ws.clone(),
            name: "Thinking".to_string(),
            description: None,
            icon: None,
            order_key: None,
        },
    )
    .expect("canvas");
    Fx {
        db,
        paths,
        dir,
        ws,
        canvas,
    }
}

impl Fx {
    fn paper(&self, title: &str) -> String {
        create_item(
            &self.db,
            CreateItemInput {
                workspace_id: self.ws.clone(),
                item_type: "journalArticle".to_string(),
                title: title.to_string(),
                abstract_text: None,
                publication_title: None,
                date: Some("2021".to_string()),
                volume: None,
                issue: None,
                pages: None,
                publisher: None,
                language: None,
                doi: None,
                isbn: None,
                arxiv_id: None,
                pmid: None,
                url: None,
                citation_key: Some("key2021".to_string()),
                extra_fields: None,
                status: None,
                creators: None,
                collection_ids: None,
                tags: None,
            },
        )
        .expect("paper")
        .reference
        .id
    }

    fn annotation(&self, reference_id: &str) -> String {
        let pdf = create_test_pdf_bytes("Paper", &["Page 1 text"]).expect("pdf");
        let path = self.dir.path().join(format!("{reference_id}.pdf"));
        std::fs::write(&path, pdf).expect("write pdf");
        let attachment = self
            .db
            .with_writer(|conn| {
                attach_file(
                    conn,
                    &self.paths.library_dir,
                    &self.ws,
                    Some(reference_id),
                    &path,
                    "copy",
                )
            })
            .expect("attach");
        create_annotation(
            &self.db,
            CreateAnnotationInput {
                workspace_id: self.ws.clone(),
                attachment_id: attachment.id,
                page_number: 14,
                annotation_type: "highlight".to_string(),
                text: Some("A quoted passage".to_string()),
                comment: None,
                color: Some("yellow".to_string()),
                position_data: None,
            },
        )
        .expect("annotation")
        .id
    }

    fn items(&self, items: Vec<NewCanvasItem>) -> Vec<CanvasItem> {
        create_canvas_items(
            &self.db,
            CreateCanvasItemsInput {
                workspace_id: self.ws.clone(),
                canvas_id: self.canvas.id.clone(),
                items,
            },
        )
        .expect("items")
    }

    fn connect(&self, pairs: &[(&str, &str)]) {
        create_canvas_connectors(
            &self.db,
            CreateCanvasConnectorsInput {
                workspace_id: self.ws.clone(),
                canvas_id: self.canvas.id.clone(),
                connectors: pairs
                    .iter()
                    .map(|(a, b)| NewCanvasConnector {
                        id: None,
                        from_item_id: a.to_string(),
                        to_item_id: b.to_string(),
                        from_side: None,
                        to_side: None,
                        route: None,
                        label: None,
                        arrow_start: None,
                        arrow_end: None,
                        line_style: None,
                        color: None,
                    })
                    .collect(),
            },
        )
        .expect("connectors");
    }

    fn query(&self, database: &str, spec: QuerySpec) -> QueryResult {
        query_rows(&self.db, database, &spec).expect("query")
    }
}

fn card(text: &str, x: f64) -> NewCanvasItem {
    NewCanvasItem {
        item_type: "card".into(),
        text_preview: Some(text.into()),
        x,
        y: 0.0,
        width: 240.0,
        height: 120.0,
        ..Default::default()
    }
}

fn linked(item_type: &str, source_type: &str, source_id: &str, snapshot: &str) -> NewCanvasItem {
    NewCanvasItem {
        item_type: item_type.into(),
        source_type: Some(source_type.into()),
        source_id: Some(source_id.into()),
        source_snapshot: Some(snapshot.into()),
        width: 240.0,
        height: 120.0,
        ..Default::default()
    }
}

fn property<'a>(properties: &'a [Property], name: &str) -> &'a Property {
    properties
        .iter()
        .find(|p| p.name == name)
        .unwrap_or_else(|| panic!("no property {name}"))
}

fn cell(row: &DatabaseRow, property: &Property) -> Value {
    let values: Value = serde_json::from_str(&row.values_json).unwrap();
    values.get(&property.id).cloned().unwrap_or(Value::Null)
}

#[test]
fn a_selection_table_shows_exactly_the_selected_items_with_live_values() {
    let f = setup();
    let paper = f.paper("Attention");
    let annotation = f.annotation(&paper);
    let page = create_page(
        &f.db,
        CreatePageInput {
            workspace_id: f.ws.clone(),
            parent_page_id: None,
            title: "Reading notes".to_string(),
            icon: None,
            cover_url: None,
            position: None,
            order_key: None,
            page_font: None,
            width: None,
            is_locked: None,
        },
    )
    .expect("page")
    .id;
    let made = f.items(vec![
        NewCanvasItem {
            id: Some("sec".into()),
            item_type: "section".into(),
            content: Some("Methods".into()),
            style: Some(r#"{"color":"green"}"#.into()),
            width: 600.0,
            height: 400.0,
            ..Default::default()
        },
        NewCanvasItem {
            parent_item_id: Some("sec".into()),
            ..card("Zebra card", 10.0)
        },
        linked(
            "reference",
            "reference",
            &paper,
            r#"{"title":"Attention","referenceId":"r"}"#,
        ),
        linked(
            "highlight",
            "annotation",
            &annotation,
            &format!(r#"{{"quote":"A quoted passage","pageNumber":14,"referenceId":"{paper}"}}"#),
        ),
        linked("note", "page", &page, r#"{"title":"Reading notes"}"#),
        card("Not selected", 900.0),
    ]);
    let ids: Vec<String> = made.iter().take(5).map(|i| i.id.clone()).collect();
    let database = open_selection_table(&f.db, &f.ws, &f.canvas.id, ids.clone()).unwrap();
    assert_eq!(database.name, "Selection from Thinking");
    // A hidden table: it is not in the list of databases.
    assert!(list_databases(&f.db, &f.ws)
        .unwrap()
        .iter()
        .all(|d| d.id != database.id));
    let props = list_properties(&f.db, &database.id).unwrap();
    assert_eq!(
        props.iter().map(|p| p.name.as_str()).collect::<Vec<_>>(),
        [
            "Type",
            "Title or text",
            "Source",
            "Source status",
            "Section",
            "Colour",
            "Page",
            "Updated"
        ]
    );
    let (ty, title, source, status, section, colour, page_no) = (
        property(&props, "Type"),
        property(&props, "Title or text"),
        property(&props, "Source"),
        property(&props, "Source status"),
        property(&props, "Section"),
        property(&props, "Colour"),
        property(&props, "Page"),
    );

    // Exactly the five selected items, with correct values.
    let all = f.query(&database.id, QuerySpec::default());
    assert_eq!(all.total, 5);
    let by_title = |name: &str| {
        all.rows
            .iter()
            .find(|r| cell(r, title) == json!(name))
            .unwrap_or_else(|| panic!("no row titled {name}"))
    };
    assert_eq!(cell(by_title("Zebra card"), ty), json!("Card"));
    assert_eq!(cell(by_title("Zebra card"), section), json!("Methods"));
    assert_eq!(cell(by_title("Methods"), colour), json!("green"));
    assert_eq!(cell(by_title("Methods"), ty), json!("Section"));
    assert_eq!(cell(by_title("Attention"), source), json!("Attention"));
    assert_eq!(cell(by_title("Attention"), status), json!("Linked"));
    let highlight = by_title("A quoted passage");
    assert_eq!(cell(highlight, ty), json!("Highlight"));
    assert_eq!(cell(highlight, source), json!("Attention"));
    assert_eq!(cell(highlight, page_no), json!(14));
    assert_eq!(cell(by_title("Reading notes"), ty), json!("Page"));
    assert!(all
        .rows
        .iter()
        .all(|r| cell(r, title) != json!("Not selected")));

    // Filter, sort and group work on the calculated values.
    let cards = f.query(
        &database.id,
        spec_with(cond(&ty.id, FilterOperator::Equals, Some(json!("Card")))),
    );
    assert_eq!(cards.total, 1);
    let sorted = QuerySpec {
        sorts: vec![sort(&title.id, SortDirection::Desc)],
        ..Default::default()
    };
    let order: Vec<Value> = f
        .query(&database.id, sorted)
        .rows
        .iter()
        .map(|r| cell(r, title))
        .collect();
    assert_eq!(
        order,
        [
            json!("Zebra card"),
            json!("Reading notes"),
            json!("Methods"),
            json!("Attention"),
            json!("A quoted passage")
        ]
    );
    let grouped = QuerySpec {
        group_by: Some(GroupSpec {
            property_id: ty.id.clone(),
            direction: SortDirection::Asc,
        }),
        ..Default::default()
    };
    let groups = f.query(&database.id, grouped).groups;
    assert_eq!(groups.iter().map(|g| g.count).sum::<i64>(), 5);
    assert_eq!(groups.len(), 5);

    // Live: a rename of the paper shows at the next read, without reopening the table.
    update_item(
        &f.db,
        &paper,
        UpdateItemInput {
            item_type: None,
            title: Some("Attention is all".into()),
            abstract_text: None,
            publication_title: None,
            date: None,
            volume: None,
            issue: None,
            pages: None,
            publisher: None,
            language: None,
            doi: None,
            isbn: None,
            arxiv_id: None,
            pmid: None,
            url: None,
            citation_key: None,
            extra_fields: None,
            status: None,
        },
    )
    .unwrap();
    // A move and a rename on the canvas show too.
    update_canvas_items(
        &f.db,
        vec![CanvasItemPatch {
            id: made[1].id.clone(),
            text_preview: Some("Renamed card".into()),
            ..Default::default()
        }],
    )
    .unwrap();
    let again = f.query(&database.id, QuerySpec::default());
    assert!(again
        .rows
        .iter()
        .any(|r| cell(r, source) == json!("Attention is all")));
    assert!(again
        .rows
        .iter()
        .any(|r| cell(r, title) == json!("Renamed card")));

    // Source states follow the sources and never remove a row.
    delete_item(&f.db, &paper).unwrap();
    let trashed = f.query(&database.id, QuerySpec::default());
    assert_eq!(trashed.total, 5);
    assert!(trashed
        .rows
        .iter()
        .any(|r| cell(r, status) == json!("In Trash")));
    restore_reference(&f.db, &paper).unwrap();
    delete_annotation(&f.db, &annotation).unwrap();
    let missing = f.query(&database.id, QuerySpec::default());
    assert_eq!(missing.total, 5, "a deleted source never removes the row");
    assert!(missing
        .rows
        .iter()
        .any(|r| cell(r, status) == json!("Source missing")));

    // Closing discards it: the hidden database goes and the table can no longer be read.
    close_selection_table(&f.db, &database.id).unwrap();
    assert!(query_rows(&f.db, &database.id, &QuerySpec::default()).is_err());
    // The canvas and its items are as they were.
    assert_eq!(
        notebarn_lib::db::canvas::list_canvas_contents(&f.db, &f.canvas.id)
            .unwrap()
            .items
            .len(),
        6
    );
}

#[test]
fn an_empty_selection_or_a_foreign_canvas_is_refused() {
    let f = setup();
    assert!(open_selection_table(&f.db, &f.ws, &f.canvas.id, vec![]).is_err());
    assert!(
        open_selection_table(&f.db, "another-workspace", &f.canvas.id, vec!["x".into()]).is_err()
    );
    assert!(open_selection_table(&f.db, &f.ws, "no-canvas", vec!["x".into()]).is_err());
    assert!(close_selection_table(&f.db, "not-a-selection").is_err());
}

#[test]
fn the_graph_of_a_selection_has_the_chosen_items_their_connectors_and_source_links() {
    let f = setup();
    let a = f.paper("Paper A");
    let b = f.paper("Paper B");
    let c = f.paper("Paper C");
    let made = f.items(vec![
        linked("reference", "reference", &a, r#"{"title":"Paper A"}"#),
        linked("reference", "reference", &b, r#"{"title":"Paper B"}"#),
        linked("reference", "reference", &c, r#"{"title":"Paper C"}"#),
        card("A free card", 0.0),
        card("Not chosen", 500.0),
    ]);
    let id = |n: usize| made[n].id.as_str();
    // Connectors: A to the free card, B to the free card, and one to the card that is not chosen.
    f.connect(&[(id(0), id(3)), (id(1), id(3)), (id(0), id(4))]);
    // Sources linked: paper A is related to paper B.
    f.db.with_writer(|conn| {
        conn.execute(
            "INSERT INTO reference_relation (id, workspace_id, source_reference_id, \
                 target_reference_id, relation_type, created_at, updated_at, hlc) \
             VALUES ('rel-1', ?1, ?2, ?3, 'related', '2024-01-01', '2024-01-01', '0')",
            rusqlite::params![f.ws, a, b],
        )?;
        Ok(())
    })
    .unwrap();

    let chosen: Vec<String> = (0..4).map(|n| id(n).to_string()).collect();
    let graph = get_canvas_selection_graph(&f.db, &f.canvas.id, &chosen).unwrap();
    assert_eq!(graph.nodes.len(), 4);
    assert!(graph.nodes.iter().all(|n| n.node_type == "canvas_item"));
    let connectors = graph
        .edges
        .iter()
        .filter(|e| e.edge_type == "connector")
        .count();
    let links = graph.edges.iter().filter(|e| e.edge_type == "link").count();
    assert_eq!(
        connectors, 2,
        "the connector to the card that is not chosen is left out"
    );
    assert_eq!(links, 1, "paper A and paper B are related");
    let degree = |item: &str| graph.nodes.iter().find(|n| n.id == item).unwrap().degree;
    assert_eq!(degree(id(0)), 2);
    assert_eq!(degree(id(1)), 2);
    assert_eq!(degree(id(2)), 0);
    assert_eq!(degree(id(3)), 2);
    assert_eq!(
        graph.nodes.iter().find(|n| n.id == id(3)).unwrap().label,
        "A free card"
    );

    // One item, or items with no edges: nodes and no edges.
    let lonely = get_canvas_selection_graph(&f.db, &f.canvas.id, &[id(2).to_string()]).unwrap();
    assert_eq!((lonely.nodes.len(), lonely.edges.len()), (1, 0));
    // Nothing selected: nothing to draw.
    let none = get_canvas_selection_graph(&f.db, &f.canvas.id, &[]).unwrap();
    assert!(none.nodes.is_empty() && none.edges.is_empty());
}

/// The browser preview twins the selection table in TypeScript. This fails if its columns, its
/// words for an item type or its source states drift from the app's.
#[test]
fn the_browser_preview_shows_the_same_selection_table_as_the_app() {
    use notebarn_lib::db::canvas::item_type_label;
    use notebarn_lib::db::projections::canvas_selection::FIELDS;
    let database_ts =
        std::fs::read_to_string("../src/lib/database/mockDatabase.ts").expect("mockDatabase.ts");
    let canvas_ts =
        std::fs::read_to_string("../src/lib/canvas/mockCanvas.ts").expect("mockCanvas.ts");

    // The columns: name and kind, in order.
    let start = database_ts
        .find("const SELECTION_FIELDS")
        .expect("SELECTION_FIELDS in the mock");
    let block = &database_ts[start..];
    let block = &block[..block.find("];").expect("end of SELECTION_FIELDS")];
    let mut mock: Vec<(String, String)> = Vec::new();
    for part in block.split("name: '").skip(1) {
        let name = part.split('\'').next().unwrap().to_string();
        let kind = part
            .split("kind: '")
            .nth(1)
            .and_then(|k| k.split('\'').next())
            .unwrap()
            .to_string();
        mock.push((name, kind));
    }
    let app: Vec<(String, String)> = FIELDS
        .iter()
        .map(|(name, kind)| (name.to_string(), kind.as_str().to_string()))
        .collect();
    assert_eq!(
        mock, app,
        "the preview's selection columns differ from the app's"
    );

    // The words for each item type.
    let start = canvas_ts
        .find("const TYPE_LABELS")
        .expect("TYPE_LABELS in the mock");
    let block = &canvas_ts[start..];
    let block = &block[..block.find("};").expect("end of TYPE_LABELS")];
    let mut seen = 0;
    for line in block.lines().skip(1) {
        let Some((key, label)) = line.trim().trim_end_matches(',').split_once(": '") else {
            continue;
        };
        let label = label.trim_end_matches('\'');
        assert_eq!(item_type_label(key), label, "the word for {key}");
        seen += 1;
    }
    assert_eq!(seen, 11, "every item type has a word");

    // The words for a source that is linked, in the Trash or missing.
    for words in ["Linked", "In Trash", "Source missing"] {
        assert!(
            canvas_ts.contains(&format!("'{words}'")),
            "{words} in the mock"
        );
    }
}
