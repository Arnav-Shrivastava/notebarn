// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Canvas steps: `apply_canvas_changes` (one transaction for paste, delete, undo and redo) and
//! the Trash entries for deleted canvas items (prompt 4.3).

use notebarn_lib::db::canvas::*;
use notebarn_lib::db::trash::{list_contents, purge_expired, purge_item};
use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::models::*;
use tempfile::{tempdir, TempDir};

struct Fx {
    db: Db,
    _dir: TempDir,
    ws: String,
}

fn setup() -> Fx {
    let dir = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(dir.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths).expect("init db");
    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Steps".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("workspace")
    .id;
    Fx { db, _dir: dir, ws }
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
        .expect("canvas")
    }

    fn apply(
        &self,
        canvas: &Canvas,
        f: impl FnOnce(&mut ApplyCanvasChangesInput),
    ) -> ApplyCanvasChangesResult {
        self.try_apply(canvas, f).expect("apply")
    }

    fn try_apply(
        &self,
        canvas: &Canvas,
        f: impl FnOnce(&mut ApplyCanvasChangesInput),
    ) -> Result<ApplyCanvasChangesResult, notebarn_lib::error::AppError> {
        let mut input = ApplyCanvasChangesInput {
            workspace_id: self.ws.clone(),
            canvas_id: canvas.id.clone(),
            ..Default::default()
        };
        f(&mut input);
        apply_canvas_changes(&self.db, input)
    }

    fn live(&self, canvas: &Canvas) -> CanvasContents {
        list_canvas_contents(&self.db, &canvas.id).expect("contents")
    }

    fn trash(&self) -> TrashContents {
        list_contents(&self.db, &self.ws).expect("trash")
    }

    fn backups(&self) -> usize {
        notebarn_lib::backups::list(&self.db.paths().backups_dir)
            .expect("backups")
            .len()
    }
}

fn card(id: &str, x: f64, y: f64) -> NewCanvasItem {
    NewCanvasItem {
        id: Some(id.to_string()),
        item_type: "card".to_string(),
        x,
        y,
        width: 240.0,
        height: 120.0,
        order_key: Some(format!("a{id}")),
        text_preview: Some(format!("Card {id}")),
        ..Default::default()
    }
}

fn link(id: &str, from: &str, to: &str) -> NewCanvasConnector {
    NewCanvasConnector {
        id: Some(id.to_string()),
        from_item_id: from.to_string(),
        to_item_id: to.to_string(),
        ..Default::default()
    }
}

fn tick() {
    std::thread::sleep(std::time::Duration::from_millis(3));
}

#[test]
fn a_step_creates_rows_under_the_given_ids_in_one_transaction() {
    let f = setup();
    let c = f.canvas("Steps");
    let result = f.apply(&c, |i| {
        i.put_items = vec![card("p1", 10.0, 20.0), card("p2", 300.0, 20.0)];
        i.put_connectors = vec![link("k1", "p1", "p2")];
    });
    assert_eq!(result.items.len(), 2);
    assert_eq!(result.connectors.len(), 1);
    let live = f.live(&c);
    assert_eq!(live.items.len(), 2);
    assert_eq!(live.connectors.len(), 1);
    assert_eq!(live.items[0].id, "p1");
    assert_eq!((live.items[0].x, live.items[0].y), (10.0, 20.0));
}

#[test]
fn one_bad_part_writes_nothing() {
    let f = setup();
    let c = f.canvas("Atomic");
    f.apply(&c, |i| i.put_items = vec![card("keep", 0.0, 0.0)]);
    let before = f.live(&c);

    let failed = f.try_apply(&c, |i| {
        i.put_items = vec![card("new", 50.0, 50.0), {
            let mut moved = card("keep", 999.0, 999.0);
            moved.order_key = Some("a-moved".to_string());
            moved
        }];
        // The second connector points at an item that is not on the canvas.
        i.put_connectors = vec![link("k1", "new", "keep"), link("k2", "new", "ghost")];
    });
    assert!(failed.is_err());
    assert_eq!(
        f.live(&c),
        before,
        "nothing was written, not even the valid rows"
    );
}

#[test]
fn a_put_creates_restores_and_overwrites_every_stored_field() {
    let f = setup();
    let c = f.canvas("Undo");
    let created = f
        .apply(&c, |i| i.put_items = vec![card("a", 5.0, 6.0)])
        .items;
    let original = created[0].clone();

    // A move, as the "after" state of a step.
    tick();
    let mut moved = card("a", 105.0, -6.0);
    moved.order_key = Some("a0z".to_string());
    moved.group_id = Some("g1".to_string());
    moved.is_locked = Some(true);
    let after = f.apply(&c, |i| i.put_items = vec![moved]).items.remove(0);
    assert_eq!((after.x, after.y), (105.0, -6.0));
    assert_eq!(after.order_key, "a0z");
    assert_eq!(after.group_id.as_deref(), Some("g1"));
    assert!(after.is_locked);
    assert_eq!(
        after.created_at, original.created_at,
        "creation time is kept"
    );
    assert_ne!(after.hlc, original.hlc, "every write gets a new clock");

    // The inverse step puts the original back, clearing what the move set.
    tick();
    let back = NewCanvasItem {
        id: Some(original.id.clone()),
        item_type: original.item_type.clone(),
        x: original.x,
        y: original.y,
        width: original.width,
        height: original.height,
        order_key: Some(original.order_key.clone()),
        group_id: original.group_id.clone(),
        is_locked: Some(original.is_locked),
        text_preview: original.text_preview.clone(),
        ..Default::default()
    };
    let undone = f.apply(&c, |i| i.put_items = vec![back]).items.remove(0);
    assert_eq!(undone.group_id, None);
    assert!(!undone.is_locked);
    assert_eq!(undone.order_key, original.order_key);
    assert_eq!((undone.x, undone.y), (original.x, original.y));
    assert_ne!(undone.hlc, after.hlc);
}

#[test]
fn deleted_rows_come_back_with_a_put_and_a_changed_type_is_refused() {
    let f = setup();
    let c = f.canvas("Restore");
    f.apply(&c, |i| i.put_items = vec![card("a", 1.0, 2.0)]);
    f.apply(&c, |i| i.delete_item_ids = vec!["a".to_string()]);
    assert!(f.live(&c).items.is_empty());

    let back = f
        .apply(&c, |i| i.put_items = vec![card("a", 1.0, 2.0)])
        .items
        .remove(0);
    assert_eq!(back.deleted_at, None);
    assert_eq!(f.live(&c).items.len(), 1);

    let mut other = card("a", 1.0, 2.0);
    other.item_type = "sticky".to_string();
    let err = f.try_apply(&c, |i| i.put_items = vec![other]).unwrap_err();
    assert!(err.to_string().contains("type cannot change"));
}

#[test]
fn a_step_cannot_touch_another_canvas_or_workspace() {
    let f = setup();
    let a = f.canvas("A");
    let b = f.canvas("B");
    f.apply(&a, |i| i.put_items = vec![card("a1", 0.0, 0.0)]);
    // Putting A's item id into B must not move it across canvases.
    assert!(f
        .try_apply(&b, |i| i.put_items = vec![card("a1", 0.0, 0.0)])
        .is_err());
    assert!(f
        .try_apply(&b, |i| i.delete_item_ids = vec!["a1".to_string()])
        .is_err());
    let mut wrong = ApplyCanvasChangesInput {
        workspace_id: "someone-else".to_string(),
        canvas_id: a.id.clone(),
        ..Default::default()
    };
    wrong.put_items = vec![card("x", 0.0, 0.0)];
    assert!(apply_canvas_changes(&f.db, wrong).is_err());
}

#[test]
fn a_canvas_cannot_be_placed_inside_itself_by_a_step() {
    let f = setup();
    let c = f.canvas("Loop");
    let nested = NewCanvasItem {
        id: Some("self".to_string()),
        item_type: "canvas".to_string(),
        source_type: Some("canvas".to_string()),
        source_id: Some(c.id.clone()),
        width: 200.0,
        height: 100.0,
        order_key: Some("a1".to_string()),
        ..Default::default()
    };
    assert!(f.try_apply(&c, |i| i.put_items = vec![nested]).is_err());
    assert!(f.live(&c).items.is_empty());
}

#[test]
fn card_text_is_stored_in_the_same_step_or_not_at_all() {
    let f = setup();
    let c = f.canvas("Text");
    let text = |item: &str| SaveCanvasItemYjsUpdateInput {
        workspace_id: f.ws.clone(),
        item_id: item.to_string(),
        update_binary: vec![1, 2, 3],
        plain_text: Some("Pasted words".to_string()),
    };
    f.apply(&c, |i| {
        i.put_items = vec![card("t1", 0.0, 0.0)];
        i.card_text = vec![text("t1")];
    });
    let doc = get_canvas_item_yjs_doc(&f.db, "t1").unwrap();
    assert_eq!(doc.updates, vec![vec![1u8, 2, 3]]);
    assert_eq!(
        f.live(&c).items[0].text_preview.as_deref(),
        Some("Pasted words")
    );

    // A text for an item that does not exist fails the whole step.
    let before = f.live(&c);
    let failed = f.try_apply(&c, |i| {
        i.put_items = vec![card("t2", 10.0, 10.0)];
        i.card_text = vec![text("ghost")];
    });
    assert!(failed.is_err());
    assert_eq!(f.live(&c), before);
}

#[test]
fn one_delete_is_one_trash_entry_and_restores_at_the_stored_positions() {
    let f = setup();
    let c = f.canvas("Twenty");
    let ids: Vec<String> = (0..20).map(|n| format!("c{n:02}")).collect();
    f.apply(&c, |i| {
        i.put_items = ids
            .iter()
            .enumerate()
            .map(|(n, id)| card(id, n as f64 * 31.5, n as f64 * -7.25))
            .collect();
        i.put_connectors = vec![link("k1", "c00", "c01")];
    });
    let stored = f.live(&c).items;

    tick();
    f.apply(&c, |i| {
        i.delete_item_ids = ids.clone();
        i.delete_connector_ids = vec!["k1".to_string()];
    });
    assert!(f.live(&c).items.is_empty());

    let entries = f.trash().canvas_items;
    assert_eq!(
        entries.len(),
        1,
        "twenty items deleted together are one entry"
    );
    assert_eq!(entries[0].canvas_name, "Twenty");
    assert_eq!(entries[0].item_count, 20);
    assert_eq!(entries[0].connector_count, 1);
    assert_eq!(entries[0].titles.len(), 3);
    assert!(entries[0].titles[0].starts_with("Card c"));

    let restored =
        restore_canvas_trash_entry(&f.db, &entries[0].canvas_id, &entries[0].deleted_at).unwrap();
    assert_eq!(restored, 20);
    let live = f.live(&c);
    assert_eq!(live.connectors.len(), 1);
    assert_eq!(live.items.len(), 20);
    for before in &stored {
        let now = live
            .items
            .iter()
            .find(|i| i.id == before.id)
            .expect("item is back");
        assert_eq!(
            (now.x, now.y, now.width, now.height, &now.order_key),
            (
                before.x,
                before.y,
                before.width,
                before.height,
                &before.order_key
            )
        );
    }
    assert!(
        f.trash().canvas_items.is_empty(),
        "the entry is gone once restored"
    );
    assert!(
        restore_canvas_trash_entry(&f.db, &c.id, &entries[0].deleted_at).is_err(),
        "an entry restores once"
    );
}

#[test]
fn a_connector_deleted_on_its_own_is_its_own_trash_entry() {
    let f = setup();
    let c = f.canvas("Link");
    f.apply(&c, |i| {
        i.put_items = vec![card("a", 0.0, 0.0), card("b", 400.0, 0.0)];
        i.put_connectors = vec![link("k1", "a", "b")];
    });
    f.apply(&c, |i| i.delete_connector_ids = vec!["k1".to_string()]);
    let entries = f.trash().canvas_items;
    assert_eq!((entries[0].item_count, entries[0].connector_count), (0, 1));
    assert!(f.live(&c).connectors.is_empty());
    restore_canvas_trash_entry(&f.db, &c.id, &entries[0].deleted_at).unwrap();
    assert_eq!(f.live(&c).connectors.len(), 1);
}

#[test]
fn undoing_a_creation_hides_the_rows_without_a_trash_entry_and_redo_brings_them_back() {
    let f = setup();
    let c = f.canvas("Quiet");
    f.apply(&c, |i| i.put_items = vec![card("n", 0.0, 0.0)]);
    f.apply(&c, |i| {
        i.delete_item_ids = vec!["n".to_string()];
        i.delete_kind = Some("undo".to_string());
    });
    assert!(f.live(&c).items.is_empty());
    assert!(
        f.trash().canvas_items.is_empty(),
        "Undo does not fill the Trash"
    );

    // Redo restores it.
    f.apply(&c, |i| i.put_items = vec![card("n", 0.0, 0.0)]);
    assert_eq!(f.live(&c).items.len(), 1);

    assert!(f
        .try_apply(&c, |i| {
            i.delete_item_ids = vec!["n".to_string()];
            i.delete_kind = Some("whatever".to_string());
        })
        .is_err());
}

#[test]
fn a_trash_entry_is_deleted_for_good_only_from_the_trash_after_a_backup() {
    let f = setup();
    let c = f.canvas("Purge");
    f.apply(&c, |i| {
        i.put_items = vec![
            card("a", 0.0, 0.0),
            card("b", 300.0, 0.0),
            card("keep", 600.0, 0.0),
        ];
        i.put_connectors = vec![link("k1", "a", "b")];
    });
    f.apply(&c, |i| {
        i.delete_item_ids = vec!["a".to_string(), "b".to_string()]
    });
    let entry = f.trash().canvas_items.remove(0);
    let id = format!("{}|{}", entry.canvas_id, entry.deleted_at);

    // A live item is not in the Trash, so it cannot be purged.
    assert!(purge_item(
        &f.db,
        "canvas_items",
        &format!("{}|2000-01-01T00:00:00.000Z", c.id)
    )
    .is_err());
    assert!(purge_item(&f.db, "canvas_items", "no-separator").is_err());

    let before = f.backups();
    let report = purge_item(&f.db, "canvas_items", &id).unwrap();
    assert_eq!(report.canvas_items, 2);
    assert_eq!(f.backups(), before + 1, "a backup is taken first");
    assert!(f.trash().canvas_items.is_empty());
    assert!(get_canvas_item(&f.db, "a").is_err());
    assert!(
        get_canvas_item(&f.db, "keep").is_ok(),
        "other items are not touched"
    );
}

#[test]
fn old_deleted_items_are_removed_by_the_automatic_purge_and_recent_ones_are_not() {
    let f = setup();
    let c = f.canvas("Old");
    f.apply(&c, |i| {
        i.put_items = vec![card("a", 0.0, 0.0), card("b", 300.0, 0.0)]
    });
    f.apply(&c, |i| i.delete_item_ids = vec!["a".to_string()]);
    f.apply(&c, |i| {
        i.delete_item_ids = vec!["b".to_string()];
        i.delete_kind = Some("undo".to_string());
    });

    let report = purge_expired(&f.db, chrono::Utc::now(), 30).unwrap();
    assert_eq!(report.canvas_items, 0, "nothing is 30 days old yet");
    assert!(get_canvas_item(&f.db, "a").is_ok());

    let later = chrono::Utc::now() + chrono::Duration::days(31);
    let report = purge_expired(&f.db, later, 30).unwrap();
    assert_eq!(report.canvas_items, 2, "deleted and undone rows both go");
    assert!(get_canvas_item(&f.db, "a").is_err());
    assert!(get_canvas_item(&f.db, "b").is_err());
}

#[test]
fn a_canvas_in_the_trash_keeps_its_items_out_of_the_entry_list() {
    let f = setup();
    let c = f.canvas("Gone");
    f.apply(&c, |i| i.put_items = vec![card("a", 0.0, 0.0)]);
    f.apply(&c, |i| i.delete_item_ids = vec!["a".to_string()]);
    assert_eq!(f.trash().canvas_items.len(), 1);
    delete_canvas(&f.db, &c.id).unwrap();
    assert!(
        f.trash().canvas_items.is_empty(),
        "the canvas is listed as a whole instead"
    );
    assert!(f
        .try_apply(&c, |i| i.put_items = vec![card("b", 0.0, 0.0)])
        .is_err());
}

// A 1 by 1 PNG.
const TINY_PNG: [u8; 67] = [
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
    0x89, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0xf8, 0xff, 0xff, 0x3f,
    0x00, 0x05, 0xfe, 0x02, 0xfe, 0xa7, 0x35, 0x81, 0x84, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
    0x44, 0xae, 0x42,
];

#[test]
fn an_image_is_stored_once_in_the_blob_store_and_big_or_unsafe_files_are_refused() {
    let f = setup();
    let image = |mime: &str, bytes: Vec<u8>| StoreCanvasImageInput {
        workspace_id: f.ws.clone(),
        filename: "pasted.png".to_string(),
        mime_type: mime.to_string(),
        bytes,
    };
    let first = store_canvas_image(&f.db, image("image/png", TINY_PNG.to_vec())).unwrap();
    assert!(!first.already_stored);
    let again = store_canvas_image(&f.db, image("image/png", TINY_PNG.to_vec())).unwrap();
    assert_eq!(
        again.blob_id, first.blob_id,
        "the same bytes are never stored twice"
    );
    assert!(again.already_stored);
    assert!(canvas_image_data_url(&f.db, &first.blob_id)
        .unwrap()
        .starts_with("data:image/png;base64,"));

    let svg = store_canvas_image(&f.db, image("image/svg+xml", b"<svg/>".to_vec()));
    assert!(svg
        .unwrap_err()
        .to_string()
        .contains("PNG, JPEG, GIF or WebP"));
    let big = store_canvas_image(&f.db, image("image/png", vec![0; 5 * 1024 * 1024 + 1]));
    assert!(big.unwrap_err().to_string().contains("larger than 5 MB"));
    assert!(store_canvas_image(&f.db, image("image/png", vec![])).is_err());
}
