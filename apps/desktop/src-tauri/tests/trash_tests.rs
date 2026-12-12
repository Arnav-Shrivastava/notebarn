// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The Trash: restoring with the right descendants, purging only what is trashed, and the
//! automatic removal of old items.

use chrono::{Duration, Utc};
use notebarn_lib::db::database_views::ensure_row_page;
use notebarn_lib::db::databases::{
    create_database, create_row, delete_database, delete_row, get_database, list_properties,
};
use notebarn_lib::db::pages::{create_page, delete_page, get_page, restore_page};
use notebarn_lib::db::references::{create_item, delete_item};
use notebarn_lib::db::relations::create_relation_property;
use notebarn_lib::db::trash::{
    get_auto_purge_days, list_contents, purge_expired, purge_item, restore_database,
    restore_reference, restore_row, set_auto_purge_days,
};
use notebarn_lib::db::workflow::{field_id, tasks_database_id};
use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::error::AppError;
use notebarn_lib::models::*;
use notebarn_lib::search::maintenance::check_search_index_integrity;
use rusqlite::params;
use serde_json::{json, Map};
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
            name: "Trash".to_string(),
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
    fn page(&self, title: &str, parent: Option<&str>) -> Page {
        create_page(
            &self.db,
            CreatePageInput {
                workspace_id: self.workspace_id.clone(),
                parent_page_id: parent.map(str::to_string),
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
    }

    fn reference(&self, title: &str) -> String {
        create_item(
            &self.db,
            CreateItemInput {
                workspace_id: self.workspace_id.clone(),
                item_type: "journalArticle".to_string(),
                title: title.to_string(),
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
                creators: None,
                collection_ids: None,
                tags: None,
            },
        )
        .expect("reference")
        .reference
        .id
    }

    fn task(&self, title: &str) -> String {
        let tasks = tasks_database_id(&self.workspace_id);
        let mut values = Map::new();
        values.insert(field_id(&tasks, "title"), json!(title));
        create_row(
            &self.db,
            CreateRowInput {
                database_id: tasks,
                values: Some(values),
            },
        )
        .expect("task")
        .id
    }

    fn contents(&self) -> TrashContents {
        list_contents(&self.db, &self.workspace_id).expect("trash")
    }

    /// Pretends an item was deleted `days` ago.
    fn backdate(&self, table: &str, id: &str, days: i64) {
        let when =
            (Utc::now() - Duration::days(days)).to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
        self.db
            .with_writer(|conn| {
                conn.execute(
                    &format!("UPDATE {table} SET deleted_at = ?1 WHERE id = ?2"),
                    params![when, id],
                )?;
                Ok(())
            })
            .expect("backdate");
    }
}

fn message(err: AppError) -> String {
    match err {
        AppError::Validation(m) => m,
        other => panic!("expected a validation error, got {other}"),
    }
}

#[test]
fn a_deleted_branch_shows_as_one_page_with_its_sub_pages_counted() {
    let f = setup();
    let parent = f.page("Chapter 1", None);
    let child = f.page("Notes", Some(&parent.id));
    f.page("Sketch", Some(&child.id));
    f.page("Unrelated", None);
    delete_page(&f.db, &parent.id).unwrap();

    let trash = f.contents();
    assert_eq!(trash.pages.len(), 1, "only the top of the branch is listed");
    assert_eq!(trash.pages[0].page.title, "Chapter 1");
    assert_eq!(trash.pages[0].descendants, 2);
}

#[test]
fn restoring_a_page_brings_back_what_was_deleted_with_it_and_nothing_else() {
    let f = setup();
    let parent = f.page("Thesis", None);
    let early = f.page("Old draft", Some(&parent.id));
    let kept = f.page("Methods", Some(&parent.id));
    delete_page(&f.db, &early.id).unwrap(); // deleted on its own first
    std::thread::sleep(std::time::Duration::from_millis(1100)); // a later second
    delete_page(&f.db, &parent.id).unwrap(); // then the whole branch

    restore_page(&f.db, &parent.id).unwrap();

    assert!(get_page(&f.db, &parent.id).unwrap().deleted_at.is_none());
    assert!(
        get_page(&f.db, &kept.id).unwrap().deleted_at.is_none(),
        "deleted along with the parent, so it comes back"
    );
    assert!(
        get_page(&f.db, &early.id).unwrap().deleted_at.is_some(),
        "deleted separately, so it stays in the Trash"
    );
}

#[test]
fn restoring_a_child_whose_parent_is_still_trashed_puts_it_at_the_top_level() {
    let f = setup();
    let parent = f.page("Parent", None);
    let child = f.page("Child", Some(&parent.id));
    delete_page(&f.db, &parent.id).unwrap();
    let restored = restore_page(&f.db, &child.id).unwrap();
    assert_eq!(restored.parent_page_id, None);
    assert!(restored.deleted_at.is_none());
}

#[test]
fn row_pages_are_listed_with_their_row_not_as_pages() {
    let f = setup();
    let task = f.task("Write abstract");
    let row_page = ensure_row_page(&f.db, &task).unwrap();
    delete_row(&f.db, &task).unwrap();
    delete_page(&f.db, &row_page.id).unwrap();

    let trash = f.contents();
    assert!(
        trash.pages.is_empty(),
        "the row's page is not a page of its own here"
    );
    assert_eq!(trash.rows.len(), 1);
    assert_eq!(trash.rows[0].title, "Write abstract");
    assert_eq!(trash.rows[0].database_name, "Tasks");
}

#[test]
fn references_and_rows_can_be_restored() {
    let f = setup();
    let paper = f.reference("A paper");
    let task = f.task("A task");
    delete_item(&f.db, &paper).unwrap();
    delete_row(&f.db, &task).unwrap();
    let trash = f.contents();
    assert_eq!(trash.references.len(), 1);
    assert_eq!(trash.references[0].title, "A paper");
    assert_eq!(trash.rows.len(), 1);

    restore_reference(&f.db, &paper).unwrap();
    restore_row(&f.db, &task).unwrap();
    let after = f.contents();
    assert!(after.references.is_empty() && after.rows.is_empty());
    assert!(
        restore_reference(&f.db, &paper).is_err(),
        "a live paper is not in the Trash"
    );
}

#[test]
fn nothing_can_be_purged_unless_it_is_in_the_trash() {
    let f = setup();
    let page = f.page("Live page", None);
    let paper = f.reference("Live paper");
    let task = f.task("Live task");
    for (kind, id) in [("page", &page.id), ("reference", &paper), ("row", &task)] {
        let err = purge_item(&f.db, kind, id).unwrap_err();
        assert!(
            message(err).contains("not in the Trash"),
            "{kind} was refused with a clear message"
        );
    }
    assert!(get_page(&f.db, &page.id).is_ok());
    assert!(message(purge_item(&f.db, "poem", "x").unwrap_err()).contains("Choose page"));
}

#[test]
fn purging_a_branch_removes_what_was_deleted_with_it_and_keeps_separate_deletions() {
    let f = setup();
    let parent = f.page("Parent", None);
    let separate = f.page("Deleted earlier", Some(&parent.id));
    let together = f.page("Deleted together", Some(&parent.id));
    delete_page(&f.db, &separate.id).unwrap();
    std::thread::sleep(std::time::Duration::from_millis(1100));
    delete_page(&f.db, &parent.id).unwrap();

    let report = purge_item(&f.db, "page", &parent.id).unwrap();
    assert_eq!(report.pages, 2);
    assert!(matches!(
        get_page(&f.db, &parent.id),
        Err(AppError::NotFound { .. })
    ));
    assert!(matches!(
        get_page(&f.db, &together.id),
        Err(AppError::NotFound { .. })
    ));
    let survivor = get_page(&f.db, &separate.id).unwrap();
    assert!(survivor.deleted_at.is_some(), "still in the Trash");
    assert_eq!(survivor.parent_page_id, None);
}

#[test]
fn purging_a_paper_and_a_row_removes_them_and_keeps_the_search_index_sound() {
    let f = setup();
    let paper = f.reference("Gone for good");
    let task = f.task("Gone too");
    let task_page = ensure_row_page(&f.db, &task).unwrap();
    f.reference("Stays");
    delete_item(&f.db, &paper).unwrap();
    delete_row(&f.db, &task).unwrap();

    assert_eq!(
        purge_item(&f.db, "reference", &paper).unwrap().references,
        1
    );
    assert_eq!(purge_item(&f.db, "row", &task).unwrap().rows, 1);
    assert!(matches!(
        get_page(&f.db, &task_page.id),
        Err(AppError::NotFound { .. })
    ));

    let report =
        f.db.with_writer(|conn| check_search_index_integrity(conn, &f.workspace_id))
            .unwrap();
    assert!(report.ok, "{:?}", report.errors);
    assert_eq!(report.reference_count, 1);
}

#[test]
fn the_auto_purge_setting_defaults_to_30_days_and_only_accepts_sensible_values() {
    let f = setup();
    assert_eq!(get_auto_purge_days(&f.db).unwrap(), Some(30));
    set_auto_purge_days(&f.db, Some(60)).unwrap();
    assert_eq!(get_auto_purge_days(&f.db).unwrap(), Some(60));
    set_auto_purge_days(&f.db, None).unwrap();
    assert_eq!(get_auto_purge_days(&f.db).unwrap(), None, "off stays off");
    for bad in [0, 1, 5, 365] {
        assert!(
            set_auto_purge_days(&f.db, Some(bad)).is_err(),
            "{bad} days is refused"
        );
    }
    assert_eq!(get_auto_purge_days(&f.db).unwrap(), None);
}

#[test]
fn automatic_removal_takes_old_trash_only_and_makes_a_backup_first() {
    let f = setup();
    let old_page = f.page("Old page", None);
    let recent_page = f.page("Recent page", None);
    let live_page = f.page("Live page", None);
    let old_paper = f.reference("Old paper");
    let recent_paper = f.reference("Recent paper");
    let old_task = f.task("Old task");
    for id in [&old_page.id, &recent_page.id] {
        delete_page(&f.db, id).unwrap();
    }
    delete_item(&f.db, &old_paper).unwrap();
    delete_item(&f.db, &recent_paper).unwrap();
    delete_row(&f.db, &old_task).unwrap();
    f.backdate("page", &old_page.id, 45);
    f.backdate("page", &recent_page.id, 10);
    f.backdate("reference", &old_paper, 45);
    f.backdate("reference", &recent_paper, 10);
    f.backdate("row", &old_task, 45);

    let backups_before = notebarn_lib::backups::list(&f.db.paths().backups_dir)
        .unwrap()
        .len();
    let report = purge_expired(&f.db, Utc::now(), 30).unwrap();
    assert_eq!(
        report,
        PurgeReport {
            pages: 1,
            references: 1,
            rows: 1,
            databases: 0,
            canvases: 0,
            canvas_items: 0
        }
    );
    let backups_after = notebarn_lib::backups::list(&f.db.paths().backups_dir)
        .unwrap()
        .len();
    assert_eq!(
        backups_after,
        backups_before + 1,
        "a backup was taken first"
    );

    let trash = f.contents();
    assert_eq!(trash.pages.len(), 1);
    assert_eq!(trash.pages[0].page.title, "Recent page");
    assert_eq!(trash.references.len(), 1);
    assert_eq!(trash.references[0].title, "Recent paper");
    assert!(trash.rows.is_empty());
    assert!(get_page(&f.db, &live_page.id).unwrap().deleted_at.is_none());
}

#[test]
fn automatic_removal_with_nothing_old_changes_nothing_and_takes_no_backup() {
    let f = setup();
    let page = f.page("Recent", None);
    delete_page(&f.db, &page.id).unwrap();
    let before = notebarn_lib::backups::list(&f.db.paths().backups_dir)
        .unwrap()
        .len();
    assert_eq!(
        purge_expired(&f.db, Utc::now(), 30).unwrap(),
        PurgeReport::default()
    );
    let after = notebarn_lib::backups::list(&f.db.paths().backups_dir)
        .unwrap()
        .len();
    assert_eq!(before, after);
    assert_eq!(f.contents().pages.len(), 1);
    assert!(
        purge_expired(&f.db, Utc::now(), 1).is_err(),
        "1 day is not an allowed setting"
    );
}

/// A database with one row that has a page, linked to from the Tasks database.
fn linked_database(f: &Fixture) -> (Database, DatabaseRow, String) {
    let database = create_database(
        &f.db,
        CreateDatabaseInput {
            workspace_id: f.workspace_id.clone(),
            name: "Grants".to_string(),
            description: None,
            icon: None,
            page_id: None,
        },
    )
    .expect("database");
    let row = create_row(
        &f.db,
        CreateRowInput {
            database_id: database.id.clone(),
            values: None,
        },
    )
    .expect("row");
    let page = ensure_row_page(&f.db, &row.id).expect("row page");
    let link = create_relation_property(
        &f.db,
        CreateRelationPropertyInput {
            database_id: tasks_database_id(&f.workspace_id),
            name: "Grant".to_string(),
            target_database_id: database.id.clone(),
            two_way: false,
            two_way_name: None,
            description: None,
        },
    )
    .expect("relation");
    assert_eq!(link.name, "Grant");
    (database, row, page.id)
}

fn has_property(f: &Fixture, name: &str) -> bool {
    list_properties(&f.db, &tasks_database_id(&f.workspace_id))
        .expect("properties")
        .iter()
        .any(|p| p.name == name)
}

#[test]
fn a_deleted_database_waits_in_the_trash_and_comes_back_with_its_rows() {
    let f = setup();
    let (database, _, page_id) = linked_database(&f);

    delete_database(&f.db, &database.id).expect("delete");
    let trash = f.contents();
    assert_eq!(trash.databases.len(), 1);
    assert_eq!(trash.databases[0].name, "Grants");
    assert_eq!(trash.databases[0].row_count, 1);
    assert!(get_database(&f.db, &database.id).is_err());
    assert!(trash.pages.iter().all(|p| p.page.id != page_id));

    restore_database(&f.db, &database.id).expect("restore");
    assert_eq!(
        get_database(&f.db, &database.id).expect("back").name,
        "Grants"
    );
    assert!(f.contents().databases.is_empty());
    assert!(has_property(&f, "Grant"));
    assert!(restore_database(&f.db, &database.id).is_err());
}

#[test]
fn deleting_a_database_for_good_takes_its_row_pages_and_the_columns_that_link_to_it() {
    let f = setup();
    let (database, _, page_id) = linked_database(&f);
    assert!(message(purge_item(&f.db, "database", &database.id).unwrap_err()).contains("Trash"));
    assert!(message(
        purge_item(&f.db, "database", &tasks_database_id(&f.workspace_id)).unwrap_err()
    )
    .contains("Trash"));

    delete_database(&f.db, &database.id).expect("delete");
    let before = notebarn_lib::backups::list(&f.db.paths().backups_dir)
        .unwrap()
        .len();
    assert_eq!(
        purge_item(&f.db, "database", &database.id)
            .expect("purge")
            .databases,
        1
    );

    assert_eq!(
        notebarn_lib::backups::list(&f.db.paths().backups_dir)
            .unwrap()
            .len(),
        before + 1,
        "a backup was taken first"
    );
    assert!(f.contents().databases.is_empty());
    assert!(get_page(&f.db, &page_id).is_err(), "no loose page is left");
    assert!(!has_property(&f, "Grant"), "no column points at nothing");
    let report =
        f.db.with_writer(|conn| check_search_index_integrity(conn, &f.workspace_id))
            .unwrap();
    assert!(report.ok, "{:?}", report.errors);
}

#[test]
fn automatic_removal_takes_an_old_database_with_a_row_deleted_before_it() {
    let f = setup();
    let (database, row, _) = linked_database(&f);
    delete_row(&f.db, &row.id).unwrap();
    delete_database(&f.db, &database.id).unwrap();
    f.backdate("row", &row.id, 45);
    f.backdate("database", &database.id, 45);

    let report = purge_expired(&f.db, Utc::now(), 30).expect("purge");
    assert_eq!((report.rows, report.databases), (1, 1));
}
