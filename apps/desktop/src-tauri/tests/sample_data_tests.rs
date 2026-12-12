// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! "Clear sample data" removes exactly the sample records and nothing the person made.

use notebarn_lib::db::database_views::ensure_row_page;
use notebarn_lib::db::databases::{create_row, list_properties};
use notebarn_lib::db::pages::{create_page, get_page};
use notebarn_lib::db::references::{create_collection, create_item, list_items};
use notebarn_lib::db::sample_data::{clear, mark, summary};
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
            name: "Sample".to_string(),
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
    fn reference(&self, title: &str) -> String {
        create_item(
            &self.db,
            CreateItemInput {
                workspace_id: self.workspace_id.clone(),
                item_type: "journalArticle".to_string(),
                title: title.to_string(),
                abstract_text: None,
                publication_title: None,
                date: Some("2017".to_string()),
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
                status: Some("to_read".to_string()),
                creators: None,
                collection_ids: None,
                tags: None,
            },
        )
        .expect("reference")
        .reference
        .id
    }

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

    fn task(&self, title: &str) -> DatabaseRow {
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
    }

    fn mark(&self, kind: &str, id: &str) {
        mark(
            &self.db,
            &self.workspace_id,
            &[SampleRecordInput {
                entity_type: kind.to_string(),
                entity_id: id.to_string(),
            }],
        )
        .expect("mark");
    }
}

#[test]
fn clearing_removes_the_sample_records_and_keeps_everything_else() {
    let f = setup();

    // Sample data: two papers, a collection, a page with a sub-page, and a task with its page.
    let sample_paper = f.reference("Attention Is All You Need");
    let other_sample_paper = f.reference("Deep learning");
    let sample_collection =
        create_collection(&f.db, &f.workspace_id, "Sample: deep learning", None)
            .expect("collection");
    let sample_page = f.page("Welcome to Notebarn", None);
    let sample_child = f.page("Reading plan", Some(&sample_page.id));
    let sample_task = f.task("Read the sample paper");
    let sample_task_page = ensure_row_page(&f.db, &sample_task.id).expect("row page");
    f.mark("reference", &sample_paper);
    f.mark("reference", &other_sample_paper);
    f.mark("collection", &sample_collection.id);
    f.mark("page", &sample_page.id);
    f.mark("page", &sample_child.id);
    f.mark("row", &sample_task.id);

    // The person's own work, including a page made inside a sample page.
    let my_paper = f.reference("My thesis reading");
    let my_page = f.page("My notes", None);
    let my_subpage_in_sample = f.page("My idea", Some(&sample_page.id));
    let my_task = f.task("Write chapter 2");

    let before = summary(&f.db, &f.workspace_id).unwrap();
    assert_eq!(
        before,
        SampleDataSummary {
            pages: 2,
            references: 2,
            collections: 1,
            rows: 1
        }
    );

    let removed = clear(&f.db, &f.workspace_id).unwrap();
    assert_eq!(removed, before, "it reports exactly what it removed");

    // Sample records are gone for good.
    for id in [&sample_page.id, &sample_child.id, &sample_task_page.id] {
        assert!(
            matches!(get_page(&f.db, id), Err(AppError::NotFound { .. })),
            "page {id} was removed"
        );
    }
    let titles: Vec<String> = list_items(&f.db, &f.workspace_id)
        .unwrap()
        .into_iter()
        .map(|i| i.title)
        .collect();
    assert_eq!(titles, ["My thesis reading"]);
    assert_eq!(
        summary(&f.db, &f.workspace_id).unwrap(),
        SampleDataSummary::default()
    );

    // The person's records are untouched, and the sub-page they made is now top level.
    assert_eq!(get_page(&f.db, &my_page.id).unwrap().title, "My notes");
    let kept = get_page(&f.db, &my_subpage_in_sample.id).unwrap();
    assert_eq!(kept.title, "My idea");
    assert!(kept.deleted_at.is_none());
    assert_eq!(kept.parent_page_id, None);
    assert!(titles.contains(&"My thesis reading".to_string()));
    let _ = my_paper;
    let tasks = tasks_database_id(&f.workspace_id);
    let remaining: i64 =
        f.db.with_reader(|conn| {
            Ok(conn.query_row(
                "SELECT COUNT(*) FROM row WHERE database_id = ?1 AND deleted_at IS NULL",
                params![tasks],
                |r| r.get(0),
            )?)
        })
        .unwrap();
    assert_eq!(remaining, 1);
    let still_there: String =
        f.db.with_reader(|conn| {
            Ok(conn.query_row(
                "SELECT values_json FROM row WHERE id = ?1",
                params![my_task.id],
                |r| r.get(0),
            )?)
        })
        .unwrap();
    assert!(still_there.contains("Write chapter 2"));
    assert_eq!(list_properties(&f.db, &tasks).unwrap().len(), 6);
}

#[test]
fn the_search_indexes_stay_consistent_after_clearing() {
    let f = setup();
    let paper = f.reference("Molecular structure of nucleic acids");
    let page = f.page("Sample walkthrough", None);
    f.mark("reference", &paper);
    f.mark("page", &page.id);
    f.reference("A paper I added");

    clear(&f.db, &f.workspace_id).unwrap();

    let report =
        f.db.with_writer(|conn| check_search_index_integrity(conn, &f.workspace_id))
            .unwrap();
    assert!(report.ok, "search index errors: {:?}", report.errors);
    assert_eq!(report.reference_count, 1);
}

#[test]
fn clearing_twice_or_with_nothing_marked_is_harmless() {
    let f = setup();
    let mine = f.reference("Mine");
    assert_eq!(
        clear(&f.db, &f.workspace_id).unwrap(),
        SampleDataSummary::default()
    );
    let paper = f.reference("Sample");
    f.mark("reference", &paper);
    clear(&f.db, &f.workspace_id).unwrap();
    clear(&f.db, &f.workspace_id).unwrap();
    let titles: Vec<String> = list_items(&f.db, &f.workspace_id)
        .unwrap()
        .into_iter()
        .map(|i| i.title)
        .collect();
    assert_eq!(titles, ["Mine"]);
    let _ = mine;
}

#[test]
fn only_the_named_workspace_is_cleared() {
    let f = setup();
    let other = create_workspace(
        &f.db,
        CreateWorkspaceInput {
            name: "Other".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .unwrap();
    let mine = f.page("Sample in the first workspace", None);
    f.mark("page", &mine.id);
    let theirs = create_page(
        &f.db,
        CreatePageInput {
            workspace_id: other.id.clone(),
            parent_page_id: None,
            title: "Sample in the other workspace".to_string(),
            icon: None,
            cover_url: None,
            position: None,
            order_key: None,
            page_font: None,
            width: None,
            is_locked: None,
        },
    )
    .unwrap();
    mark(
        &f.db,
        &other.id,
        &[SampleRecordInput {
            entity_type: "page".to_string(),
            entity_id: theirs.id.clone(),
        }],
    )
    .unwrap();

    clear(&f.db, &f.workspace_id).unwrap();
    assert!(get_page(&f.db, &theirs.id).is_ok());
    assert_eq!(summary(&f.db, &other.id).unwrap().pages, 1);
}

#[test]
fn an_unknown_record_type_is_refused_and_nothing_is_recorded() {
    let f = setup();
    let page = f.page("x", None);
    let err = mark(
        &f.db,
        &f.workspace_id,
        &[
            SampleRecordInput {
                entity_type: "page".to_string(),
                entity_id: page.id.clone(),
            },
            SampleRecordInput {
                entity_type: "database".to_string(),
                entity_id: "d".to_string(),
            },
        ],
    )
    .unwrap_err();
    assert!(matches!(err, AppError::Validation(m) if m.contains("Choose one of")));
    assert_eq!(
        summary(&f.db, &f.workspace_id).unwrap(),
        SampleDataSummary::default()
    );
}
