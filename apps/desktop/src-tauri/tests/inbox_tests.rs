// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The Inbox: capturing, listing, editing, filing and setting aside.

use notebarn_lib::db::inbox::{
    count_new, create_item, dismiss, list_items, mark_filed, restore, update_item,
};
use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::error::AppError;
use notebarn_lib::models::*;
use tempfile::tempdir;

struct Fixture {
    db: Db,
    _dir: tempfile::TempDir,
    workspace_id: String,
}

fn setup() -> Fixture {
    let dir = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(dir.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths).expect("init db");
    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Inbox".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("workspace");
    Fixture {
        db,
        _dir: dir,
        workspace_id: ws.id,
    }
}

impl Fixture {
    fn capture(&self, body: &str, kind: Option<&str>) -> InboxItem {
        create_item(
            &self.db,
            CreateInboxItemInput {
                workspace_id: self.workspace_id.clone(),
                body: body.to_string(),
                kind: kind.map(str::to_string),
            },
        )
        .unwrap_or_else(|e| panic!("capture {body}: {e}"))
    }
}

fn message(err: AppError) -> String {
    match err {
        AppError::Validation(m) => m,
        other => panic!("expected a validation error, got {other}"),
    }
}

#[test]
fn what_is_captured_is_stored_exactly_and_guessed_by_its_shape() {
    let f = setup();
    let note = f.capture("  Ask Dana about the control group  ", None);
    assert_eq!(note.kind, "note");
    assert_eq!(note.body, "Ask Dana about the control group");
    assert_eq!(note.status, "new");
    assert_eq!(f.capture("10.1038/nature14539", None).kind, "doi");
    assert_eq!(f.capture("https://example.org/paper", None).kind, "link");
    assert_eq!(
        f.capture("Email the committee", Some("task")).kind,
        "task",
        "a kind the person chose wins over the guess"
    );
}

#[test]
fn empty_too_long_and_unknown_captures_are_refused_with_a_next_step() {
    let f = setup();
    let empty = create_item(
        &f.db,
        CreateInboxItemInput {
            workspace_id: f.workspace_id.clone(),
            body: "   ".to_string(),
            kind: None,
        },
    )
    .unwrap_err();
    assert!(message(empty).contains("Type or paste something"));

    let long = create_item(
        &f.db,
        CreateInboxItemInput {
            workspace_id: f.workspace_id.clone(),
            body: "x".repeat(10_001),
            kind: None,
        },
    )
    .unwrap_err();
    assert!(message(long).contains("Put it in a page instead"));

    let odd = create_item(
        &f.db,
        CreateInboxItemInput {
            workspace_id: f.workspace_id.clone(),
            body: "hello".to_string(),
            kind: Some("poem".to_string()),
        },
    )
    .unwrap_err();
    assert!(message(odd).contains("Choose one of"));

    let missing = create_item(
        &f.db,
        CreateInboxItemInput {
            workspace_id: "nope".to_string(),
            body: "hello".to_string(),
            kind: None,
        },
    )
    .unwrap_err();
    assert!(matches!(missing, AppError::NotFound { .. }));
}

#[test]
fn the_inbox_lists_new_items_newest_first_and_counts_them() {
    let f = setup();
    f.capture("first", None);
    std::thread::sleep(std::time::Duration::from_millis(5));
    f.capture("second", None);
    std::thread::sleep(std::time::Duration::from_millis(5));
    f.capture("third", None);
    let bodies: Vec<String> = list_items(&f.db, &f.workspace_id, "new")
        .unwrap()
        .into_iter()
        .map(|i| i.body)
        .collect();
    assert_eq!(bodies, ["third", "second", "first"]);
    assert_eq!(count_new(&f.db, &f.workspace_id).unwrap(), 3);
    assert!(list_items(&f.db, &f.workspace_id, "bogus").is_err());
}

#[test]
fn a_new_item_can_be_edited_but_a_filed_one_cannot() {
    let f = setup();
    let item = f.capture("draft thought", None);
    let edited = update_item(
        &f.db,
        &item.id,
        UpdateInboxItemInput {
            body: Some("final thought".to_string()),
            kind: Some("task".to_string()),
        },
    )
    .unwrap();
    assert_eq!(edited.body, "final thought");
    assert_eq!(edited.kind, "task");

    mark_filed(&f.db, &item.id, "task", "row-1").unwrap();
    let err = update_item(
        &f.db,
        &item.id,
        UpdateInboxItemInput {
            body: Some("again".to_string()),
            kind: None,
        },
    )
    .unwrap_err();
    assert!(message(err).contains("already been filed"));
}

#[test]
fn filing_keeps_the_item_and_records_where_it_went() {
    let f = setup();
    let item = f.capture("Read Chapter 4", Some("task"));
    let filed = mark_filed(&f.db, &item.id, "task", "row-42").unwrap();
    assert_eq!(filed.status, "filed");
    assert_eq!(filed.filed_type.as_deref(), Some("task"));
    assert_eq!(filed.filed_id.as_deref(), Some("row-42"));
    assert_eq!(count_new(&f.db, &f.workspace_id).unwrap(), 0);
    assert_eq!(
        list_items(&f.db, &f.workspace_id, "filed").unwrap().len(),
        1
    );
    assert!(mark_filed(&f.db, &item.id, "spaceship", "x").is_err());
}

#[test]
fn a_dismissed_item_is_set_aside_and_can_be_brought_back() {
    let f = setup();
    let item = f.capture("maybe later", None);
    let dismissed = dismiss(&f.db, &item.id).unwrap();
    assert_eq!(dismissed.status, "dismissed");
    assert_eq!(count_new(&f.db, &f.workspace_id).unwrap(), 0);
    assert_eq!(
        list_items(&f.db, &f.workspace_id, "dismissed")
            .unwrap()
            .len(),
        1
    );
    let back = restore(&f.db, &item.id).unwrap();
    assert_eq!(back.status, "new");
    assert_eq!(count_new(&f.db, &f.workspace_id).unwrap(), 1);
}

#[test]
fn capturing_is_fast_enough_to_feel_instant() {
    let f = setup();
    let started = std::time::Instant::now();
    for i in 0..50 {
        f.capture(&format!("thought {i}"), None);
    }
    let per_capture = started.elapsed().as_millis() as f64 / 50.0;
    println!("quick capture storage: {per_capture:.2} ms per capture (50 captures)");
    assert!(
        per_capture < 50.0,
        "storing a capture took {per_capture} ms; the whole round trip budget is 500 ms"
    );
}
