// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Canvas model: storage, batch writes, soft delete and restore, connectors, nested canvases,
//! source status for every source type, deep duplicate, card text and exact reload.

use notebarn_lib::db::annotations::{create_annotation, delete_annotation};
use notebarn_lib::db::canvas::*;
use notebarn_lib::db::databases::{create_database, delete_database};
use notebarn_lib::db::pages::{create_page, delete_page, restore_page, update_page};
use notebarn_lib::db::references::{create_item, delete_item, set_item_tags};
use notebarn_lib::db::trash::{list_contents, purge_expired, purge_item, restore_reference};
use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::filestore::attach_file;
use notebarn_lib::models::*;
use notebarn_lib::reader::extractor::create_test_pdf_bytes;
use rusqlite::params;
use tempfile::{tempdir, TempDir};

struct Fx {
    db: Db,
    paths: DbPaths,
    dir: TempDir,
    ws: String,
}

fn setup() -> Fx {
    let dir = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(dir.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths.clone()).expect("init db");
    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Canvas".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("workspace")
    .id;
    Fx { db, paths, dir, ws }
}

impl Fx {
    fn canvas(&self, name: &str) -> Canvas {
        create_canvas(
            &self.db,
            CreateCanvasInput {
                workspace_id: self.ws.clone(),
                name: name.to_string(),
                description: None,
                icon: None,
                order_key: None,
            },
        )
        .expect("create canvas")
    }

    fn items(&self, canvas: &Canvas, items: Vec<NewCanvasItem>) -> Vec<CanvasItem> {
        create_canvas_items(
            &self.db,
            CreateCanvasItemsInput {
                workspace_id: self.ws.clone(),
                canvas_id: canvas.id.clone(),
                items,
            },
        )
        .expect("create items")
    }

    fn reference(&self, title: &str) -> String {
        create_item(
            &self.db,
            CreateItemInput {
                workspace_id: self.ws.clone(),
                item_type: "journalArticle".to_string(),
                title: title.to_string(),
                abstract_text: None,
                publication_title: None,
                date: Some("2024-03-01".to_string()),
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
                citation_key: Some("smith2024".to_string()),
                extra_fields: None,
                status: None,
                creators: None,
                collection_ids: None,
                tags: None,
            },
        )
        .expect("create reference")
        .reference
        .id
    }

    fn annotation(&self, reference_id: &str) -> String {
        let pdf = create_test_pdf_bytes("Paper", &["Page 1 text"]).expect("pdf");
        let path = self.dir.path().join(format!("{reference_id}.pdf"));
        std::fs::write(&path, pdf).expect("write pdf");
        let att = self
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
                attachment_id: att.id,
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

    fn page(&self, title: &str) -> String {
        create_page(
            &self.db,
            CreatePageInput {
                workspace_id: self.ws.clone(),
                parent_page_id: None,
                title: title.to_string(),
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
        .id
    }

    fn reference_with_tags(&self, title: &str, tags: &[&str]) -> String {
        let id = self.reference(title);
        let names: Vec<String> = tags.iter().map(|t| t.to_string()).collect();
        set_item_tags(&self.db, &id, &names).expect("tags");
        id
    }

    /// A row in `link` between two entities, as a page that mentions a paper would write.
    fn link(&self, source_type: &str, source_id: &str, target_type: &str, target_id: &str) {
        self.db
            .with_writer(|conn| {
                conn.execute(
                    "INSERT INTO link (id, workspace_id, source_id, source_type, target_id, \
                         target_type, link_type, created_at, updated_at, hlc) \
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'mention', ?7, ?7, ?8)",
                    params![
                        generate_uuidv7(),
                        self.ws,
                        source_id,
                        source_type,
                        target_id,
                        target_type,
                        now_rfc3339(),
                        generate_hlc("node0"),
                    ],
                )?;
                Ok(())
            })
            .expect("link");
    }

    fn relation(&self, source: &str, target: &str) {
        self.db
            .with_writer(|conn| {
                conn.execute(
                    "INSERT INTO reference_relation (id, workspace_id, source_reference_id, \
                         target_reference_id, relation_type, created_at, updated_at, hlc) \
                     VALUES (?1, ?2, ?3, ?4, 'related', ?5, ?5, ?6)",
                    params![
                        generate_uuidv7(),
                        self.ws,
                        source,
                        target,
                        now_rfc3339(),
                        generate_hlc("node0"),
                    ],
                )?;
                Ok(())
            })
            .expect("relation");
    }

    fn raw_item(&self, id: &str) -> CanvasItem {
        get_canvas_item(&self.db, id).expect("item")
    }

    fn status_of(&self, canvas: &Canvas, item_id: &str) -> SourceStatus {
        resolve_canvas_item_sources(&self.db, &canvas.id)
            .expect("resolve")
            .into_iter()
            .find(|s| s.item_id == item_id)
            .expect("state for item")
            .status
    }
}

fn card(x: f64, y: f64) -> NewCanvasItem {
    NewCanvasItem {
        item_type: "card".to_string(),
        x,
        y,
        width: 240.0,
        height: 120.0,
        ..Default::default()
    }
}

fn linked(item_type: &str, source_type: &str, source_id: &str) -> NewCanvasItem {
    NewCanvasItem {
        item_type: item_type.to_string(),
        source_type: Some(source_type.to_string()),
        source_id: Some(source_id.to_string()),
        source_snapshot: Some(r#"{"title":"Snapshot"}"#.to_string()),
        x: 0.0,
        y: 0.0,
        width: 200.0,
        height: 100.0,
        ..Default::default()
    }
}

/// `generate_hlc` has millisecond resolution and no counter yet (Phase 5 builds the real clock),
/// so a test that compares clocks waits for the next millisecond first.
fn tick() {
    std::thread::sleep(std::time::Duration::from_millis(3));
}

fn err_text(e: notebarn_lib::error::AppError) -> String {
    e.to_string()
}

// --- Canvases -------------------------------------------------------------------------------

#[test]
fn creates_lists_renames_and_orders_canvases() {
    let f = setup();
    let a = f.canvas("Reading map");
    let b = f.canvas("Thesis");
    assert!(a.order_key < b.order_key, "a new canvas goes last");
    assert_eq!(a.settings, "{}");
    tick();
    let renamed = update_canvas(
        &f.db,
        &a.id,
        UpdateCanvasInput {
            name: Some("Literature map".into()),
            icon: Some("🗺️".into()),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(renamed.name, "Literature map");
    assert_eq!(renamed.icon.as_deref(), Some("🗺️"));
    assert_ne!(renamed.hlc, a.hlc);
    // Move "Thesis" before "Literature map".
    update_canvas(
        &f.db,
        &b.id,
        UpdateCanvasInput {
            order_key: Some("a".into()),
            ..Default::default()
        },
    )
    .unwrap();
    let names: Vec<String> = list_canvases(&f.db, &f.ws)
        .unwrap()
        .into_iter()
        .map(|c| c.name)
        .collect();
    assert_eq!(names, ["Thesis", "Literature map"]);
}

#[test]
fn refuses_empty_names_bad_viewports_and_bad_settings() {
    let f = setup();
    let c = f.canvas("C");
    let bad = |input: UpdateCanvasInput| update_canvas(&f.db, &c.id, input).is_err();
    assert!(bad(UpdateCanvasInput {
        name: Some("  ".into()),
        ..Default::default()
    }));
    assert!(bad(UpdateCanvasInput {
        viewport: Some(r#"{"x":0,"y":0}"#.into()),
        ..Default::default()
    }));
    assert!(bad(UpdateCanvasInput {
        viewport: Some(r#"{"x":0,"y":0,"zoom":0}"#.into()),
        ..Default::default()
    }));
    assert!(bad(UpdateCanvasInput {
        settings: Some("[1]".into()),
        ..Default::default()
    }));
    assert!(create_canvas(
        &f.db,
        CreateCanvasInput {
            workspace_id: f.ws.clone(),
            name: " ".into(),
            description: None,
            icon: None,
            order_key: None
        }
    )
    .is_err());
}

// --- Items: types, style, batch writes --------------------------------------------------------

#[test]
fn validates_item_types_sources_and_style() {
    let f = setup();
    let c = f.canvas("C");
    let try_create = |item: NewCanvasItem| {
        create_canvas_items(
            &f.db,
            CreateCanvasItemsInput {
                workspace_id: f.ws.clone(),
                canvas_id: c.id.clone(),
                items: vec![item],
            },
        )
    };
    let unknown = try_create(NewCanvasItem {
        item_type: "connector".into(),
        ..card(0.0, 0.0)
    })
    .unwrap_err();
    assert!(err_text(unknown).contains("Unknown canvas item type 'connector'"));
    // A highlight must link to an annotation.
    assert!(try_create(linked("highlight", "reference", "r1")).is_err());
    assert!(try_create(NewCanvasItem {
        item_type: "highlight".into(),
        ..card(0.0, 0.0)
    })
    .is_err());
    // A sticky cannot link to a source.
    assert!(try_create(linked("sticky", "page", "p1")).is_err());
    // Style keys depend on the type.
    let style = |t: &str, s: &str| NewCanvasItem {
        item_type: t.into(),
        style: Some(s.into()),
        ..card(0.0, 0.0)
    };
    assert!(try_create(style("card", r#"{"color":"blue"}"#)).is_ok());
    assert!(try_create(style("card", r#"{"color":"teal"}"#)).is_err());
    assert!(try_create(style("card", r#"{"shape":"ellipse"}"#)).is_err());
    assert!(try_create(style("shape", r#"{"shape":"diamond","color":"red"}"#)).is_ok());
    assert!(try_create(style("shape", r#"{"shape":"star"}"#)).is_err());
    assert!(try_create(style("section", r#"{"collapsed":true,"layout":"grid"}"#)).is_ok());
    assert!(try_create(style("section", r#"{"collapsed":"yes"}"#)).is_err());
    assert!(try_create(style("text", r#"{"textSize":"large"}"#)).is_ok());
    assert!(try_create(style("text", "not json")).is_err());
    // Geometry must be finite and non-empty.
    assert!(try_create(NewCanvasItem {
        width: 0.0,
        ..card(0.0, 0.0)
    })
    .is_err());
    assert!(try_create(NewCanvasItem {
        x: f64::NAN,
        ..card(0.0, 0.0)
    })
    .is_err());
    for t in notebarn_lib::models::canvas::CANVAS_ITEM_TYPES {
        assert!(validate_item_type(t).is_ok());
    }
}

#[test]
fn batch_update_is_one_transaction_with_a_new_hlc_per_row() {
    let f = setup();
    let c = f.canvas("C");
    let items = f.items(&c, vec![card(0.0, 0.0), card(300.0, 0.0), card(600.0, 0.0)]);
    let before: Vec<String> = items.iter().map(|i| i.hlc.clone()).collect();
    tick();
    let updated = update_canvas_items(
        &f.db,
        vec![
            CanvasItemPatch {
                id: items[0].id.clone(),
                x: Some(10.5),
                y: Some(-20.25),
                ..Default::default()
            },
            CanvasItemPatch {
                id: items[1].id.clone(),
                width: Some(321.75),
                is_locked: Some(true),
                group_id: Some("g1".into()),
                ..Default::default()
            },
        ],
    )
    .unwrap();
    assert_eq!(updated.len(), 2);
    assert_eq!(f.raw_item(&items[0].id).x, 10.5);
    assert_eq!(f.raw_item(&items[0].id).y, -20.25);
    let second = f.raw_item(&items[1].id);
    assert_eq!(second.width, 321.75);
    assert!(second.is_locked);
    assert_eq!(second.group_id.as_deref(), Some("g1"));
    assert_ne!(f.raw_item(&items[0].id).hlc, before[0]);
    assert_eq!(
        f.raw_item(&items[2].id).hlc,
        before[2],
        "untouched row keeps its HLC"
    );

    // One bad row fails the whole batch: nothing is half-written.
    let failed = update_canvas_items(
        &f.db,
        vec![
            CanvasItemPatch {
                id: items[2].id.clone(),
                x: Some(999.0),
                ..Default::default()
            },
            CanvasItemPatch {
                id: items[0].id.clone(),
                height: Some(-1.0),
                ..Default::default()
            },
        ],
    );
    assert!(failed.is_err());
    assert_eq!(f.raw_item(&items[2].id).x, 600.0);
    // An empty string clears a nullable field.
    update_canvas_items(
        &f.db,
        vec![CanvasItemPatch {
            id: items[1].id.clone(),
            group_id: Some(String::new()),
            ..Default::default()
        }],
    )
    .unwrap();
    assert_eq!(f.raw_item(&items[1].id).group_id, None);
}

#[test]
fn z_order_uses_order_key_then_id() {
    let f = setup();
    let c = f.canvas("C");
    let created = f.items(&c, vec![card(0.0, 0.0), card(1.0, 1.0), card(2.0, 2.0)]);
    assert!(created[0].order_key < created[1].order_key);
    assert!(created[1].order_key < created[2].order_key);
    // Send the top item to the back.
    let bottom = notebarn_lib::fractional_index::FractionalIndex::midpoint(
        None,
        Some(&created[0].order_key),
    );
    update_canvas_items(
        &f.db,
        vec![CanvasItemPatch {
            id: created[2].id.clone(),
            order_key: Some(bottom),
            ..Default::default()
        }],
    )
    .unwrap();
    let ids: Vec<String> = list_canvas_contents(&f.db, &c.id)
        .unwrap()
        .items
        .into_iter()
        .map(|i| i.id)
        .collect();
    assert_eq!(
        ids,
        [
            created[2].id.clone(),
            created[0].id.clone(),
            created[1].id.clone()
        ]
    );
    // Equal keys tie-break by id.
    let tied = f.items(
        &c,
        vec![
            NewCanvasItem {
                id: Some("zz-tie".into()),
                order_key: Some("t0".into()),
                ..card(0.0, 0.0)
            },
            NewCanvasItem {
                id: Some("aa-tie".into()),
                order_key: Some("t0".into()),
                ..card(0.0, 0.0)
            },
        ],
    );
    assert_eq!(tied.len(), 2);
    let ids: Vec<String> = list_canvas_contents(&f.db, &c.id)
        .unwrap()
        .items
        .into_iter()
        .map(|i| i.id)
        .filter(|id| id.ends_with("-tie"))
        .collect();
    assert_eq!(ids, ["aa-tie", "zz-tie"]);
}

#[test]
fn section_membership_must_point_at_a_section_on_the_same_canvas() {
    let f = setup();
    let c = f.canvas("C");
    let section = f.items(
        &c,
        vec![NewCanvasItem {
            id: Some("sec-1".into()),
            item_type: "section".into(),
            ..card(0.0, 0.0)
        }],
    );
    let member = f.items(
        &c,
        vec![NewCanvasItem {
            parent_item_id: Some(section[0].id.clone()),
            ..card(10.0, 10.0)
        }],
    );
    assert_eq!(member[0].parent_item_id.as_deref(), Some("sec-1"));
    let plain = f.items(&c, vec![card(0.0, 0.0)]);
    let bad = update_canvas_items(
        &f.db,
        vec![CanvasItemPatch {
            id: member[0].id.clone(),
            parent_item_id: Some(plain[0].id.clone()),
            ..Default::default()
        }],
    );
    assert!(bad.is_err(), "only a section can hold items");
}

// --- Sections and layout signals (prompt 4.5) ------------------------------------------------

#[test]
fn a_section_cannot_go_inside_a_section() {
    let f = setup();
    let c = f.canvas("C");
    let outer = f.items(
        &c,
        vec![NewCanvasItem {
            item_type: "section".into(),
            ..card(0.0, 0.0)
        }],
    );
    let inner = f.items(
        &c,
        vec![NewCanvasItem {
            item_type: "section".into(),
            ..card(10.0, 10.0)
        }],
    );
    let nested = update_canvas_items(
        &f.db,
        vec![CanvasItemPatch {
            id: inner[0].id.clone(),
            parent_item_id: Some(outer[0].id.clone()),
            ..Default::default()
        }],
    );
    let message = err_text(nested.expect_err("a section is never a member"));
    assert!(message.contains("another section"), "{message}");
    // Created inside one, it is refused the same way.
    let at_creation = create_canvas_items(
        &f.db,
        CreateCanvasItemsInput {
            workspace_id: f.ws.clone(),
            canvas_id: c.id.clone(),
            items: vec![NewCanvasItem {
                item_type: "section".into(),
                parent_item_id: Some(outer[0].id.clone()),
                ..card(20.0, 20.0)
            }],
        },
    );
    assert!(at_creation.is_err());
    // A card can still be a member.
    let member = f.items(
        &c,
        vec![NewCanvasItem {
            parent_item_id: Some(outer[0].id.clone()),
            ..card(30.0, 30.0)
        }],
    );
    assert_eq!(
        member[0].parent_item_id.as_deref(),
        Some(outer[0].id.as_str())
    );
}

#[test]
fn item_signals_list_tags_and_linked_items_from_one_query() {
    let f = setup();
    let c = f.canvas("Signals");
    let a = f.reference_with_tags("Attention", &["attention", "memory"]);
    let b = f.reference_with_tags("Binding", &["attention"]);
    let plain = f.reference("Plain paper");
    let cited = f.reference_with_tags("Cited", &["memory"]);
    let annotation = f.annotation(&a);
    let page = f.page("Reading notes");

    let items = f.items(
        &c,
        vec![
            linked("reference", "reference", &a),
            linked("reference", "reference", &b),
            linked("reference", "reference", &plain),
            linked("highlight", "annotation", &annotation),
            linked("note", "page", &page),
            linked("reference", "reference", &cited),
            card(0.0, 0.0),
        ],
    );
    let id = |n: usize| items[n].id.clone();
    let (item_a, item_b, item_plain, item_highlight) = (id(0), id(1), id(2), id(3));
    let (item_note, item_cited, item_card) = (id(4), id(5), id(6));
    // The page mentions paper B; paper A is related to the paper "Cited".
    f.link("page", &page, "reference", &b);
    f.relation(&a, &cited);

    let signals = get_canvas_item_signals(&f.db, &c.id).expect("signals");
    let of = |id: &str| signals.iter().find(|s| s.item_id == id);

    // Tags come from the paper, for a paper card and for a highlight on it.
    assert_eq!(of(&item_a).expect("a").tags, vec!["attention", "memory"]);
    assert_eq!(of(&item_b).expect("b").tags, vec!["attention"]);
    assert_eq!(
        of(&item_highlight).expect("highlight").tags,
        vec!["attention", "memory"]
    );
    assert_eq!(of(&item_cited).expect("cited").tags, vec!["memory"]);
    // Two cards on the same paper are not linked by that alone.
    assert!(!of(&item_a)
        .expect("a")
        .linked_item_ids
        .contains(&item_highlight));
    // A `link` row joins the page card and the paper card, both ways.
    assert_eq!(
        of(&item_note).expect("note").linked_item_ids,
        vec![item_b.clone()]
    );
    assert!(of(&item_b).expect("b").linked_item_ids.contains(&item_note));
    // A paper relation joins paper A and the related paper, and so does A's highlight.
    let mut expected = vec![item_cited.clone()];
    expected.sort();
    assert_eq!(of(&item_a).expect("a").linked_item_ids, expected);
    assert!(of(&item_highlight)
        .expect("highlight")
        .linked_item_ids
        .contains(&item_cited));
    assert!(of(&item_cited)
        .expect("cited")
        .linked_item_ids
        .contains(&item_a));
    // No tag and no link: not listed. A plain card has no source at all.
    assert!(of(&item_plain).is_none());
    assert!(of(&item_card).is_none());

    // A trashed tag and a trashed link no longer count.
    f.db.with_writer(|conn| {
        conn.execute(
            "UPDATE tag SET deleted_at = ?1 WHERE name = 'memory'",
            params![now_rfc3339()],
        )?;
        conn.execute("UPDATE link SET deleted_at = ?1", params![now_rfc3339()])?;
        Ok(())
    })
    .expect("trash");
    let after = get_canvas_item_signals(&f.db, &c.id).expect("signals");
    let of_after = |id: &str| after.iter().find(|s| s.item_id == id);
    assert_eq!(of_after(&item_a).expect("a").tags, vec!["attention"]);
    assert!(of_after(&item_note).is_none());
}

// --- Soft delete, connectors ------------------------------------------------------------------

#[test]
fn soft_delete_and_restore_items_hides_and_returns_connectors() {
    let f = setup();
    let c = f.canvas("C");
    let items = f.items(&c, vec![card(0.0, 0.0), card(400.0, 0.0), card(800.0, 0.0)]);
    let connectors = create_canvas_connectors(
        &f.db,
        CreateCanvasConnectorsInput {
            workspace_id: f.ws.clone(),
            canvas_id: c.id.clone(),
            connectors: vec![
                NewCanvasConnector {
                    from_item_id: items[0].id.clone(),
                    to_item_id: items[1].id.clone(),
                    label: Some("supports".into()),
                    route: Some("elbow".into()),
                    ..Default::default()
                },
                NewCanvasConnector {
                    from_item_id: items[1].id.clone(),
                    to_item_id: items[2].id.clone(),
                    arrow_start: Some("dot".into()),
                    line_style: Some("dashed".into()),
                    color: Some("red".into()),
                    ..Default::default()
                },
            ],
        },
    )
    .unwrap();
    assert_eq!(connectors[0].arrow_end, "arrow");
    assert_eq!(connectors[0].from_side, "auto");

    let before = f.raw_item(&items[1].id);
    assert_eq!(
        delete_canvas_items(&f.db, std::slice::from_ref(&items[1].id)).unwrap(),
        1
    );
    let contents = list_canvas_contents(&f.db, &c.id).unwrap();
    assert_eq!(contents.items.len(), 2);
    assert!(
        contents.connectors.is_empty(),
        "both connectors touch the deleted item and are hidden"
    );
    // The row is still there, soft-deleted, with its geometry.
    let trashed = f.raw_item(&items[1].id);
    assert!(trashed.deleted_at.is_some());
    assert_eq!((trashed.x, trashed.y), (before.x, before.y));

    restore_canvas_items(&f.db, std::slice::from_ref(&items[1].id)).unwrap();
    let contents = list_canvas_contents(&f.db, &c.id).unwrap();
    assert_eq!(contents.items.len(), 3);
    assert_eq!(
        contents.connectors.len(),
        2,
        "connectors return with the item"
    );
    let back = f.raw_item(&items[1].id);
    assert_eq!(
        (back.x, back.y, back.width),
        (before.x, before.y, before.width)
    );

    // Connector rules.
    let bad = |from: &str, to: &str| {
        create_canvas_connectors(
            &f.db,
            CreateCanvasConnectorsInput {
                workspace_id: f.ws.clone(),
                canvas_id: c.id.clone(),
                connectors: vec![NewCanvasConnector {
                    from_item_id: from.into(),
                    to_item_id: to.into(),
                    ..Default::default()
                }],
            },
        )
        .is_err()
    };
    assert!(bad(&items[0].id, &items[0].id), "both ends must differ");
    assert!(bad(&items[0].id, "no-such-item"), "both ends are required");
    let other = f.canvas("Other");
    let elsewhere = f.items(&other, vec![card(0.0, 0.0)]);
    assert!(bad(&items[0].id, &elsewhere[0].id), "same canvas only");

    // Updating and deleting a connector.
    update_canvas_connectors(
        &f.db,
        vec![CanvasConnectorPatch {
            id: connectors[0].id.clone(),
            to_item_id: Some(items[2].id.clone()),
            label: Some(String::new()),
            ..Default::default()
        }],
    )
    .unwrap();
    let c0 = list_canvas_contents(&f.db, &c.id)
        .unwrap()
        .connectors
        .into_iter()
        .find(|x| x.id == connectors[0].id)
        .unwrap();
    assert_eq!(c0.to_item_id, items[2].id);
    assert_eq!(c0.label, None);
    assert!(update_canvas_connectors(
        &f.db,
        vec![CanvasConnectorPatch {
            id: connectors[0].id.clone(),
            route: Some("zigzag".into()),
            ..Default::default()
        }]
    )
    .is_err());
    delete_canvas_connectors(&f.db, std::slice::from_ref(&connectors[0].id)).unwrap();
    assert_eq!(
        list_canvas_contents(&f.db, &c.id).unwrap().connectors.len(),
        1
    );
}

// --- Nested canvases --------------------------------------------------------------------------

#[test]
fn nesting_cycles_are_refused() {
    let f = setup();
    let a = f.canvas("A");
    let b = f.canvas("B");
    let c = f.canvas("C");
    // A canvas in itself.
    let own = create_canvas_items(
        &f.db,
        CreateCanvasItemsInput {
            workspace_id: f.ws.clone(),
            canvas_id: a.id.clone(),
            items: vec![linked("canvas", "canvas", &a.id)],
        },
    );
    assert!(err_text(own.unwrap_err()).contains("cannot be placed inside itself"));
    // B in A is fine; A in B is a cycle.
    f.items(&a, vec![linked("canvas", "canvas", &b.id)]);
    assert!(check_canvas_placement(&f.db, &a.id, &b.id).unwrap().allowed);
    let check = check_canvas_placement(&f.db, &b.id, &a.id).unwrap();
    assert!(!check.allowed);
    assert!(check.message.is_some());
    assert!(create_canvas_items(
        &f.db,
        CreateCanvasItemsInput {
            workspace_id: f.ws.clone(),
            canvas_id: b.id.clone(),
            items: vec![linked("canvas", "canvas", &a.id)],
        },
    )
    .is_err());
    // Longer chain: C in B, then A in C would close A > B > C > A.
    f.items(&b, vec![linked("canvas", "canvas", &c.id)]);
    assert!(!check_canvas_placement(&f.db, &c.id, &a.id).unwrap().allowed);
    // Deleting the nested canvas leaves the item, now "in Trash", then "missing" after purge.
    let holder = list_canvas_contents(&f.db, &a.id).unwrap().items[0].clone();
    delete_canvas(&f.db, &b.id).unwrap();
    assert_eq!(f.status_of(&a, &holder.id), SourceStatus::InTrash);
    purge_item(&f.db, "canvas", &b.id).unwrap();
    assert_eq!(f.status_of(&a, &holder.id), SourceStatus::Missing);
    assert_eq!(f.raw_item(&holder.id), holder, "the item row is unchanged");
}

// --- Source status ----------------------------------------------------------------------------

#[test]
fn deleting_a_source_marks_items_and_never_deletes_them() {
    let f = setup();
    let c = f.canvas("Sources");
    let reference = f.reference("Attention is all you need");
    let annotation_ref = f.reference("Paper with highlights");
    let annotation = f.annotation(&annotation_ref);
    let page = f.page("Reading notes");
    let database = create_database(
        &f.db,
        CreateDatabaseInput {
            workspace_id: f.ws.clone(),
            name: "Experiments".into(),
            description: None,
            icon: None,
            page_id: None,
        },
    )
    .unwrap()
    .id;
    let nested = f.canvas("Nested");
    let blob = "blob-1".to_string();
    f.db.with_writer(|conn| {
        conn.execute(
            "INSERT INTO blob (id, workspace_id, sha256, byte_size, mime_type, storage_path, \
             created_at, updated_at, hlc) VALUES (?1, ?2, 'abc', 3, 'image/png', 'x', 't', 't', 'h')",
            params![blob, f.ws],
        )?;
        Ok(())
    })
    .unwrap();

    let items = f.items(
        &c,
        vec![
            linked("reference", "reference", &reference),
            linked("highlight", "annotation", &annotation),
            linked("note", "page", &page),
            linked("database_view", "database", &database),
            linked("canvas", "canvas", &nested.id),
            linked("image", "blob", &blob),
        ],
    );
    // Freshen snapshots once so later checks compare stable rows.
    let first = resolve_canvas_item_sources(&f.db, &c.id).unwrap();
    assert!(first.iter().all(|s| s.status == SourceStatus::Ok));
    let snapshot = |id: &str| f.raw_item(id);
    let rows_before: Vec<CanvasItem> = items.iter().map(|i| snapshot(&i.id)).collect();
    let unchanged = |label: &str| {
        for row in &rows_before {
            assert_eq!(
                &f.raw_item(&row.id),
                row,
                "{label}: item {} must not change",
                row.item_type
            );
        }
        assert_eq!(
            list_canvas_contents(&f.db, &c.id).unwrap().items.len(),
            6,
            "{label}: every item is still returned"
        );
    };

    // Soft delete gives "in Trash".
    delete_item(&f.db, &reference).unwrap();
    delete_annotation(&f.db, &annotation).unwrap();
    delete_page(&f.db, &page).unwrap();
    delete_database(&f.db, &database).unwrap();
    delete_canvas(&f.db, &nested.id).unwrap();
    f.db.with_writer(|conn| {
        conn.execute(
            "UPDATE blob SET deleted_at = 't2' WHERE id = ?1",
            params![blob],
        )?;
        Ok(())
    })
    .unwrap();
    for item in &items {
        // A highlight deleted on its own has no Trash entry and no way back, so it is missing;
        // everything else can be restored from the Trash.
        let expected = if item.item_type == "highlight" {
            SourceStatus::Missing
        } else {
            SourceStatus::InTrash
        };
        assert_eq!(f.status_of(&c, &item.id), expected, "{}", item.item_type);
    }
    // The same highlight of a paper that is in the Trash is restorable, so it is "in Trash".
    delete_item(&f.db, &annotation_ref).unwrap();
    assert_eq!(
        f.status_of(&c, &items[1].id),
        SourceStatus::InTrash,
        "a highlight of a trashed paper"
    );
    restore_reference(&f.db, &annotation_ref).unwrap();
    unchanged("soft delete");

    // Restore gives "ok" again with no write to the canvas.
    restore_reference(&f.db, &reference).unwrap();
    restore_page(&f.db, &page).unwrap();
    restore_canvas(&f.db, &nested.id).unwrap();
    f.db.with_writer(|conn| {
        conn.execute(
            "UPDATE annotation SET deleted_at = NULL WHERE id = ?1",
            params![annotation],
        )?;
        conn.execute(
            "UPDATE database SET deleted_at = NULL WHERE id = ?1",
            params![database],
        )?;
        conn.execute(
            "UPDATE blob SET deleted_at = NULL WHERE id = ?1",
            params![blob],
        )?;
        Ok(())
    })
    .unwrap();
    for item in &items {
        assert_eq!(
            f.status_of(&c, &item.id),
            SourceStatus::Ok,
            "{}",
            item.item_type
        );
    }
    unchanged("restore");

    // Purge gives "missing". The annotation goes with its paper's attachment.
    delete_item(&f.db, &reference).unwrap();
    purge_item(&f.db, "reference", &reference).unwrap();
    delete_item(&f.db, &annotation_ref).unwrap();
    purge_item(&f.db, "reference", &annotation_ref).unwrap();
    delete_page(&f.db, &page).unwrap();
    purge_item(&f.db, "page", &page).unwrap();
    delete_canvas(&f.db, &nested.id).unwrap();
    purge_item(&f.db, "canvas", &nested.id).unwrap();
    f.db.with_writer(|conn| {
        conn.execute("DELETE FROM database WHERE id = ?1", params![database])?;
        conn.execute("DELETE FROM blob WHERE id = ?1", params![blob])?;
        Ok(())
    })
    .unwrap();
    for item in &items {
        assert_eq!(
            f.status_of(&c, &item.id),
            SourceStatus::Missing,
            "{}",
            item.item_type
        );
    }
    unchanged("purge");
    // The snapshot still holds what the card showed.
    let reference_row = f.raw_item(&items[0].id);
    assert!(reference_row
        .source_snapshot
        .unwrap()
        .contains("Attention is all you need"));
}

#[test]
fn a_changed_source_refreshes_the_snapshot_in_one_batch() {
    let f = setup();
    let c = f.canvas("C");
    let page = f.page("Draft title");
    let reference = f.reference("Old title");
    let items = f.items(
        &c,
        vec![
            linked("note", "page", &page),
            linked("reference", "reference", &reference),
        ],
    );
    let first = resolve_canvas_item_sources(&f.db, &c.id).unwrap();
    assert!(first.iter().all(|s| s.snapshot_refreshed));
    let second = resolve_canvas_item_sources(&f.db, &c.id).unwrap();
    assert!(
        second.iter().all(|s| !s.snapshot_refreshed),
        "no write when nothing changed"
    );
    update_page(
        &f.db,
        &page,
        UpdatePageInput {
            title: Some("Final title".into()),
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
    f.db.with_writer(|conn| {
        conn.execute(
            "UPDATE reference SET title = 'New title' WHERE id = ?1",
            params![reference],
        )?;
        Ok(())
    })
    .unwrap();
    let third = resolve_canvas_item_sources(&f.db, &c.id).unwrap();
    assert!(third.iter().all(|s| s.snapshot_refreshed));
    let note = f.raw_item(&items[0].id);
    assert!(note.source_snapshot.unwrap().contains("Final title"));
    let r = f.raw_item(&items[1].id);
    let snap: serde_json::Value = serde_json::from_str(&r.source_snapshot.unwrap()).unwrap();
    assert_eq!(snap["title"], "New title");
    assert_eq!(snap["year"], "2024");
    assert_eq!(snap["citationKey"], "smith2024");
}

// --- Canvas Trash -----------------------------------------------------------------------------

#[test]
fn canvases_go_to_trash_restore_with_items_and_purge_everything_they_own() {
    let f = setup();
    let c = f.canvas("Board");
    let page = f.page("Linked page");
    let items = f.items(&c, vec![card(0.0, 0.0), linked("note", "page", &page)]);
    create_canvas_connectors(
        &f.db,
        CreateCanvasConnectorsInput {
            workspace_id: f.ws.clone(),
            canvas_id: c.id.clone(),
            connectors: vec![NewCanvasConnector {
                from_item_id: items[0].id.clone(),
                to_item_id: items[1].id.clone(),
                ..Default::default()
            }],
        },
    )
    .unwrap();
    save_canvas_item_yjs_update(
        &f.db,
        SaveCanvasItemYjsUpdateInput {
            workspace_id: f.ws.clone(),
            item_id: items[0].id.clone(),
            update_binary: vec![1, 2, 3],
            plain_text: Some("Card text".into()),
        },
    )
    .unwrap();

    delete_canvas(&f.db, &c.id).unwrap();
    assert!(list_canvases(&f.db, &f.ws).unwrap().is_empty());
    let trash = list_contents(&f.db, &f.ws).unwrap();
    assert_eq!(trash.canvases.len(), 1);
    assert_eq!(trash.canvases[0].name, "Board");
    assert_eq!(trash.canvases[0].item_count, 2);

    restore_canvas(&f.db, &c.id).unwrap();
    let back = list_canvas_contents(&f.db, &c.id).unwrap();
    assert_eq!(
        back.items.len(),
        2,
        "a restored canvas comes back with its items"
    );
    assert_eq!(back.connectors.len(), 1);

    // A purge needs the canvas to be in the Trash.
    assert!(purge_item(&f.db, "canvas", &c.id).is_err());
    delete_canvas(&f.db, &c.id).unwrap();
    let backups = || {
        notebarn_lib::backups::list(&f.db.paths().backups_dir)
            .unwrap()
            .len()
    };
    let backups_before = backups();
    let report = purge_item(&f.db, "canvas", &c.id).unwrap();
    assert_eq!(report.canvases, 1);
    assert_eq!(
        backups(),
        backups_before + 1,
        "a backup is taken before the purge"
    );
    let counts =
        f.db.with_reader(|conn| {
            let n = |sql: &str| -> rusqlite::Result<i64> { conn.query_row(sql, [], |r| r.get(0)) };
            Ok((
                n("SELECT COUNT(*) FROM canvas")?,
                n("SELECT COUNT(*) FROM canvas_item")?,
                n("SELECT COUNT(*) FROM canvas_connector")?,
                n("SELECT COUNT(*) FROM canvas_item_yjs_update")?,
                n("SELECT COUNT(*) FROM page WHERE deleted_at IS NULL")?,
            ))
        })
        .unwrap();
    assert_eq!(counts.0, 0);
    assert_eq!(counts.1, 0);
    assert_eq!(counts.2, 0);
    assert_eq!(counts.3, 0);
    assert_eq!(counts.4, 1, "the linked page is not touched");
}

#[test]
fn auto_purge_removes_old_trashed_canvases_after_a_backup() {
    let f = setup();
    let c = f.canvas("Old");
    f.items(&c, vec![card(0.0, 0.0)]);
    delete_canvas(&f.db, &c.id).unwrap();
    f.db.with_writer(|conn| {
        conn.execute(
            "UPDATE canvas SET deleted_at = '2020-01-01T00:00:00Z' WHERE id = ?1",
            params![c.id],
        )?;
        Ok(())
    })
    .unwrap();
    let fresh = f.canvas("Recent");
    delete_canvas(&f.db, &fresh.id).unwrap();
    let backups_before = notebarn_lib::backups::list(&f.db.paths().backups_dir)
        .unwrap()
        .len();
    let report = purge_expired(&f.db, chrono::Utc::now(), 30).unwrap();
    assert_eq!(report.canvases, 1);
    let backups_after = notebarn_lib::backups::list(&f.db.paths().backups_dir)
        .unwrap()
        .len();
    assert_eq!(backups_after, backups_before + 1, "a backup is taken first");
    let trash = list_contents(&f.db, &f.ws).unwrap();
    assert_eq!(trash.canvases.len(), 1);
    assert_eq!(trash.canvases[0].name, "Recent");
}

// --- Duplicate, card text, reload -------------------------------------------------------------

#[test]
fn duplicate_is_deep_with_remapped_ids() {
    let f = setup();
    let c = f.canvas("Original");
    let section = f.items(
        &c,
        vec![NewCanvasItem {
            item_type: "section".into(),
            style: Some(r#"{"color":"green"}"#.into()),
            ..card(0.0, 0.0)
        }],
    );
    let members = f.items(
        &c,
        vec![
            NewCanvasItem {
                parent_item_id: Some(section[0].id.clone()),
                group_id: Some("group-a".into()),
                text_preview: Some("First".into()),
                ..card(10.0, 10.0)
            },
            NewCanvasItem {
                parent_item_id: Some(section[0].id.clone()),
                group_id: Some("group-a".into()),
                ..card(300.0, 10.0)
            },
        ],
    );
    create_canvas_connectors(
        &f.db,
        CreateCanvasConnectorsInput {
            workspace_id: f.ws.clone(),
            canvas_id: c.id.clone(),
            connectors: vec![NewCanvasConnector {
                from_item_id: members[0].id.clone(),
                to_item_id: members[1].id.clone(),
                label: Some("leads to".into()),
                ..Default::default()
            }],
        },
    )
    .unwrap();
    save_canvas_item_yjs_update(
        &f.db,
        SaveCanvasItemYjsUpdateInput {
            workspace_id: f.ws.clone(),
            item_id: members[0].id.clone(),
            update_binary: vec![9, 8, 7],
            plain_text: None,
        },
    )
    .unwrap();

    let copy = duplicate_canvas(&f.db, &c.id).unwrap();
    assert_eq!(copy.name, "Original (copy)");
    assert!(copy.order_key > c.order_key);
    let orig = list_canvas_contents(&f.db, &c.id).unwrap();
    let dup = list_canvas_contents(&f.db, &copy.id).unwrap();
    assert_eq!(dup.items.len(), 3);
    assert_eq!(dup.connectors.len(), 1);
    let orig_ids: std::collections::HashSet<_> = orig.items.iter().map(|i| &i.id).collect();
    assert!(dup.items.iter().all(|i| !orig_ids.contains(&i.id)));
    let dup_section = dup.items.iter().find(|i| i.item_type == "section").unwrap();
    let dup_members: Vec<_> = dup.items.iter().filter(|i| i.item_type == "card").collect();
    assert!(dup_members
        .iter()
        .all(|m| m.parent_item_id.as_deref() == Some(dup_section.id.as_str())));
    assert_eq!(dup_members[0].group_id, dup_members[1].group_id);
    assert_ne!(dup_members[0].group_id.as_deref(), Some("group-a"));
    let conn = &dup.connectors[0];
    assert!(dup_members.iter().any(|m| m.id == conn.from_item_id));
    assert!(dup_members.iter().any(|m| m.id == conn.to_item_id));
    assert_eq!(conn.label.as_deref(), Some("leads to"));
    let first = dup_members
        .iter()
        .find(|m| m.text_preview.as_deref() == Some("First"))
        .unwrap();
    let text = get_canvas_item_yjs_doc(&f.db, &first.id).unwrap();
    assert_eq!(text.updates, vec![vec![9, 8, 7]], "card text is copied");
}

#[test]
fn card_text_round_trips_and_compacts() {
    let f = setup();
    let c = f.canvas("C");
    let item = f.items(&c, vec![card(0.0, 0.0)]).remove(0);
    for (i, bytes) in [vec![1u8, 2], vec![3u8], vec![4u8, 5, 6]]
        .into_iter()
        .enumerate()
    {
        save_canvas_item_yjs_update(
            &f.db,
            SaveCanvasItemYjsUpdateInput {
                workspace_id: f.ws.clone(),
                item_id: item.id.clone(),
                update_binary: bytes,
                plain_text: Some(format!("Text {i}")),
            },
        )
        .unwrap();
    }
    let doc = get_canvas_item_yjs_doc(&f.db, &item.id).unwrap();
    assert_eq!(doc.snapshot, None);
    assert_eq!(doc.updates, vec![vec![1, 2], vec![3], vec![4, 5, 6]]);
    assert_eq!(f.raw_item(&item.id).text_preview.as_deref(), Some("Text 2"));

    compact_canvas_item_yjs_updates(
        &f.db,
        CompactCanvasItemYjsUpdatesInput {
            workspace_id: f.ws.clone(),
            item_id: item.id.clone(),
            doc_binary: vec![42, 42],
            state_vector: Some(vec![1]),
            plain_text: Some("x".repeat(5000)),
        },
    )
    .unwrap();
    let doc = get_canvas_item_yjs_doc(&f.db, &item.id).unwrap();
    assert_eq!(doc.snapshot, Some(vec![42, 42]));
    assert!(doc.updates.is_empty());
    let preview = f.raw_item(&item.id).text_preview.unwrap();
    assert_eq!(
        preview.chars().count(),
        notebarn_lib::models::canvas::TEXT_PREVIEW_MAX_CHARS,
        "the preview is capped"
    );
    // Text saved after a compaction is kept on top of the snapshot.
    save_canvas_item_yjs_update(
        &f.db,
        SaveCanvasItemYjsUpdateInput {
            workspace_id: f.ws.clone(),
            item_id: item.id.clone(),
            update_binary: vec![7],
            plain_text: None,
        },
    )
    .unwrap();
    let doc = get_canvas_item_yjs_doc(&f.db, &item.id).unwrap();
    assert_eq!(doc.snapshot, Some(vec![42, 42]));
    assert_eq!(doc.updates, vec![vec![7]]);
}

#[test]
fn reload_restores_the_exact_layout() {
    let dir = tempdir().unwrap();
    let paths = DbPaths::from_base_dir(dir.path().to_path_buf()).unwrap();
    let (canvas_id, before) = {
        let (db, _) = Db::init(paths.clone()).unwrap();
        let ws = create_workspace(
            &db,
            CreateWorkspaceInput {
                name: "Reload".into(),
                slug: None,
                icon: None,
                description: None,
            },
        )
        .unwrap()
        .id;
        let c = create_canvas(
            &db,
            CreateCanvasInput {
                workspace_id: ws.clone(),
                name: "Exact".into(),
                description: None,
                icon: None,
                order_key: None,
            },
        )
        .unwrap();
        let items = create_canvas_items(
            &db,
            CreateCanvasItemsInput {
                workspace_id: ws.clone(),
                canvas_id: c.id.clone(),
                items: vec![
                    NewCanvasItem {
                        item_type: "section".into(),
                        x: -1234.5678901234,
                        y: 0.1 + 0.2,
                        width: 987.654321,
                        height: 543.21,
                        style: Some(r#"{"collapsed":false,"color":"purple"}"#.into()),
                        order_key: Some("a0V".into()),
                        ..Default::default()
                    },
                    NewCanvasItem {
                        item_type: "card".into(),
                        x: 1e-7,
                        y: -0.000_003_5,
                        width: 240.333_333_333_3,
                        height: 119.999_999_9,
                        order_key: Some("a0k".into()),
                        group_id: Some("g".into()),
                        is_locked: Some(true),
                        text_preview: Some("Ünïcödé text ✓".into()),
                        ..Default::default()
                    },
                ],
            },
        )
        .unwrap();
        update_canvas_items(
            &db,
            vec![CanvasItemPatch {
                id: items[1].id.clone(),
                parent_item_id: Some(items[0].id.clone()),
                ..Default::default()
            }],
        )
        .unwrap();
        create_canvas_connectors(
            &db,
            CreateCanvasConnectorsInput {
                workspace_id: ws.clone(),
                canvas_id: c.id.clone(),
                connectors: vec![NewCanvasConnector {
                    from_item_id: items[0].id.clone(),
                    to_item_id: items[1].id.clone(),
                    from_side: Some("right".into()),
                    to_side: Some("left".into()),
                    route: Some("straight".into()),
                    label: Some("label".into()),
                    ..Default::default()
                }],
            },
        )
        .unwrap();
        save_canvas_item_yjs_update(
            &db,
            SaveCanvasItemYjsUpdateInput {
                workspace_id: ws,
                item_id: items[1].id.clone(),
                update_binary: vec![0, 255, 128],
                plain_text: None,
            },
        )
        .unwrap();
        update_canvas(
            &db,
            &c.id,
            UpdateCanvasInput {
                viewport: Some(r#"{"x":-412.37,"y":96.125,"zoom":0.6180339887}"#.into()),
                ..Default::default()
            },
        )
        .unwrap();
        db.checkpoint().unwrap();
        (c.id.clone(), list_canvas_contents(&db, &c.id).unwrap())
    };

    let (db, _) = Db::init(paths).unwrap();
    let after = list_canvas_contents(&db, &canvas_id).unwrap();
    assert_eq!(
        after, before,
        "every stored value is identical after reopening"
    );
    assert_eq!(
        after.canvas.viewport.as_deref(),
        Some(r#"{"x":-412.37,"y":96.125,"zoom":0.6180339887}"#)
    );
    assert_eq!(after.items[0].y, 0.1 + 0.2);
    let text = get_canvas_item_yjs_doc(&db, &after.items[1].id).unwrap();
    assert_eq!(text.updates, vec![vec![0, 255, 128]]);
}

// --- Browser preview drift --------------------------------------------------------------------

/// The quoted strings of `export const NAME = [...]` in a TypeScript file.
fn ts_list(source: &str, name: &str) -> Vec<String> {
    let start = source
        .find(&format!("export const {name} = ["))
        .unwrap_or_else(|| panic!("{name} is missing from packages/core/src/canvas/model.ts"));
    let body = &source[start..];
    let end = body.find(']').expect("list end");
    body[..end]
        .split('\'')
        .skip(1)
        .step_by(2)
        .map(str::to_string)
        .collect()
}

#[test]
fn the_browser_preview_uses_the_same_canvas_rules_as_the_app() {
    // The browser preview (and every Playwright test) validates canvas items with
    // `packages/core/src/canvas/model.ts`. It must accept exactly what Rust accepts.
    use notebarn_lib::models::canvas::*;
    let ts = include_str!("../../../../packages/core/src/canvas/model.ts");
    let pairs: [(&str, &[&str]); 10] = [
        ("CANVAS_ITEM_TYPES", &CANVAS_ITEM_TYPES),
        ("CANVAS_SOURCE_TYPES", &CANVAS_SOURCE_TYPES),
        ("CANVAS_COLORS", &CANVAS_COLORS),
        ("CANVAS_SHAPES", &CANVAS_SHAPES),
        ("CANVAS_SECTION_LAYOUTS", &CANVAS_SECTION_LAYOUTS),
        ("CANVAS_TEXT_SIZES", &CANVAS_TEXT_SIZES),
        ("CONNECTOR_SIDES", &CONNECTOR_SIDES),
        ("CONNECTOR_ROUTES", &CONNECTOR_ROUTES),
        ("CONNECTOR_ARROWS", &CONNECTOR_ARROWS),
        ("CONNECTOR_LINE_STYLES", &CONNECTOR_LINE_STYLES),
    ];
    for (name, rust) in pairs {
        assert_eq!(
            ts_list(ts, name),
            rust.to_vec(),
            "{name} differs in model.ts"
        );
    }
    assert!(
        ts.contains(&format!(
            "export const TEXT_PREVIEW_MAX_CHARS = {TEXT_PREVIEW_MAX_CHARS};"
        )),
        "TEXT_PREVIEW_MAX_CHARS differs in model.ts"
    );
    // Each linked type needs the same source type on both sides.
    for t in CANVAS_ITEM_TYPES {
        let expected = required_source_type(t);
        let ts_case = format!("case '{t}':\n      return '");
        match expected {
            Some(source) => assert!(
                ts.contains(&format!("{ts_case}{source}';")),
                "requiredSourceType('{t}') must be '{source}' in model.ts"
            ),
            None => assert!(
                !ts.contains(&ts_case),
                "requiredSourceType('{t}') must be null in model.ts"
            ),
        }
    }
    // Style keys per type.
    for key in [
        "key === 'color'",
        "itemType === 'section' && key === 'collapsed'",
        "itemType === 'section' && key === 'layout'",
        "itemType === 'shape' && key === 'shape'",
        "itemType === 'text' && key === 'textSize'",
    ] {
        assert!(
            ts.contains(key),
            "style rule `{key}` is missing from model.ts"
        );
    }
}

// --- Images -----------------------------------------------------------------------------------

#[test]
fn image_items_are_shown_from_the_blob_store_as_data_urls() {
    let f = setup();
    let png: &[u8] = &[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3];
    let blob =
        f.db.with_writer(|conn| {
            notebarn_lib::filestore::store_bytes(
                &f.paths.library_dir,
                conn,
                &f.ws,
                png,
                "picture.png",
                "image/png",
            )
        })
        .unwrap()
        .0;
    let url = canvas_image_data_url(&f.db, &blob.id).unwrap();
    assert_eq!(url, "data:image/png;base64,iVBORw0KGgoBAgM=");

    let pdf =
        f.db.with_writer(|conn| {
            notebarn_lib::filestore::store_bytes(
                &f.paths.library_dir,
                conn,
                &f.ws,
                b"%PDF-1.4",
                "paper.pdf",
                "application/pdf",
            )
        })
        .unwrap()
        .0;
    assert!(err_text(canvas_image_data_url(&f.db, &pdf.id).unwrap_err()).contains("not an image"));
    f.db.with_writer(|conn| {
        conn.execute(
            "UPDATE blob SET byte_size = ?1 WHERE id = ?2",
            params![CANVAS_IMAGE_MAX_BYTES + 1, blob.id],
        )?;
        Ok(())
    })
    .unwrap();
    assert!(err_text(canvas_image_data_url(&f.db, &blob.id).unwrap_err()).contains("5 MB"));
    assert!(canvas_image_data_url(&f.db, "no-such-blob").is_err());
}
