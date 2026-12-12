// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Daily notes: one page per day, kept together under one parent.

use notebarn_lib::db::daily_notes::{get_or_create, list_days};
use notebarn_lib::db::pages::{delete_page, get_page, list_pages};
use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::error::AppError;
use notebarn_lib::models::*;
use std::sync::Arc;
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
            name: "Journal".to_string(),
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

#[test]
fn the_first_call_creates_the_note_and_later_calls_return_the_same_page() {
    let f = setup();
    let first = get_or_create(
        &f.db,
        &f.workspace_id,
        "2026-11-20",
        Some("Friday, 20 November 2026"),
    )
    .unwrap();
    assert!(first.created);
    assert_eq!(first.date, "2026-11-20");
    assert_eq!(first.page.title, "Friday, 20 November 2026");

    let again = get_or_create(&f.db, &f.workspace_id, "2026-11-20", None).unwrap();
    assert!(!again.created);
    assert_eq!(again.page.id, first.page.id);
}

#[test]
fn the_title_defaults_to_the_date() {
    let f = setup();
    let note = get_or_create(&f.db, &f.workspace_id, "2026-11-21", Some("  ")).unwrap();
    assert_eq!(note.page.title, "2026-11-21");
}

#[test]
fn every_day_gets_its_own_page_under_one_daily_notes_parent() {
    let f = setup();
    let a = get_or_create(&f.db, &f.workspace_id, "2026-11-20", None).unwrap();
    let b = get_or_create(&f.db, &f.workspace_id, "2026-11-21", None).unwrap();
    assert_ne!(a.page.id, b.page.id);
    assert_eq!(a.page.parent_page_id, b.page.parent_page_id);
    let parent = get_page(&f.db, a.page.parent_page_id.as_deref().unwrap()).unwrap();
    assert_eq!(parent.title, "Daily notes");
    let parents = list_pages(&f.db, &f.workspace_id)
        .unwrap()
        .into_iter()
        .filter(|p| p.title == "Daily notes")
        .count();
    assert_eq!(parents, 1, "there is exactly one Daily notes page");
}

#[test]
fn a_date_that_is_not_a_date_is_refused() {
    let f = setup();
    for bad in ["", "yesterday", "2026-13-01", "2026-02-30", "20-11-2026"] {
        let err = get_or_create(&f.db, &f.workspace_id, bad, None).unwrap_err();
        assert!(
            matches!(&err, AppError::Validation(m) if m.contains("like 2026-11-20")),
            "{bad}: {err}"
        );
    }
}

#[test]
fn two_calls_at_once_still_make_one_page() {
    let f = setup();
    let db = Arc::new(f.db.clone());
    let handles: Vec<_> = (0..6)
        .map(|_| {
            let db = Arc::clone(&db);
            let ws = f.workspace_id.clone();
            std::thread::spawn(move || get_or_create(&db, &ws, "2026-11-22", None).unwrap())
        })
        .collect();
    let results: Vec<DailyNoteResult> = handles.into_iter().map(|h| h.join().unwrap()).collect();
    assert_eq!(results.iter().filter(|r| r.created).count(), 1);
    let ids: std::collections::HashSet<_> = results.iter().map(|r| r.page.id.clone()).collect();
    assert_eq!(ids.len(), 1);
}

#[test]
fn a_deleted_note_is_replaced_and_the_old_page_stays_in_the_trash() {
    let f = setup();
    let first = get_or_create(&f.db, &f.workspace_id, "2026-11-20", None).unwrap();
    delete_page(&f.db, &first.page.id).unwrap();
    let second = get_or_create(&f.db, &f.workspace_id, "2026-11-20", None).unwrap();
    assert!(second.created);
    assert_ne!(second.page.id, first.page.id);
    let old = get_page(&f.db, &first.page.id).unwrap();
    assert!(
        old.deleted_at.is_some(),
        "the old page is still in the Trash"
    );
}

#[test]
fn if_the_daily_notes_page_is_deleted_new_notes_are_not_hidden_in_the_trash() {
    let f = setup();
    let first = get_or_create(&f.db, &f.workspace_id, "2026-11-20", None).unwrap();
    delete_page(&f.db, first.page.parent_page_id.as_deref().unwrap()).unwrap();
    let next = get_or_create(&f.db, &f.workspace_id, "2026-11-21", None).unwrap();
    let parent = get_page(&f.db, next.page.parent_page_id.as_deref().unwrap()).unwrap();
    assert!(parent.deleted_at.is_none());
    assert_ne!(Some(parent.id), first.page.parent_page_id);
}

#[test]
fn the_calendar_lists_the_days_in_a_range_that_have_a_note() {
    let f = setup();
    for day in ["2026-10-31", "2026-11-02", "2026-11-20", "2026-12-01"] {
        get_or_create(&f.db, &f.workspace_id, day, None).unwrap();
    }
    let gone = get_or_create(&f.db, &f.workspace_id, "2026-11-10", None).unwrap();
    delete_page(&f.db, &gone.page.id).unwrap();

    let days: Vec<String> = list_days(&f.db, &f.workspace_id, "2026-11-01", "2026-11-30")
        .unwrap()
        .into_iter()
        .map(|d| d.date)
        .collect();
    assert_eq!(days, ["2026-11-02", "2026-11-20"]);
    assert!(list_days(&f.db, &f.workspace_id, "nope", "2026-11-30").is_err());
}
