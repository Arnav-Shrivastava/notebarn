// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Projects and Tasks databases, their views and relative-date filters.

mod common;

use chrono::{Datelike, Duration, Local};
use common::with_words;
use notebarn_lib::db::database_query::query_rows;
use notebarn_lib::db::database_views::list_views;
use notebarn_lib::db::databases::{create_row, list_properties, update_property};
use notebarn_lib::db::relations::set_row_relation;
use notebarn_lib::db::workflow::{
    ensure_workflow_databases, field_id, get_workflow_databases, projects_database_id,
    tasks_database_id,
};
use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::migrations::MIGRATIONS;
use notebarn_lib::models::*;
use rusqlite::{params, Connection};
use serde_json::{json, Map, Value};
use tempfile::tempdir;

struct Workflow {
    db: Db,
    _dir: tempfile::TempDir,
    workspace_id: String,
}

fn setup() -> Workflow {
    let dir = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(dir.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths).expect("init db");
    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Thesis".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("workspace");
    Workflow {
        db,
        _dir: dir,
        workspace_id: ws.id,
    }
}

fn task(w: &Workflow, title: &str, status: &str, due: Option<Value>) -> DatabaseRow {
    let tasks = tasks_database_id(&w.workspace_id);
    let mut values = Map::new();
    values.insert(field_id(&tasks, "title"), json!(title));
    values.insert(field_id(&tasks, "status"), json!(status));
    if let Some(due) = due {
        values.insert(field_id(&tasks, "due"), due);
    }
    create_row(
        &w.db,
        CreateRowInput {
            database_id: tasks,
            values: Some(values),
        },
    )
    .unwrap_or_else(|e| panic!("create task {title}: {e}"))
}

fn titles(w: &Workflow, rows: &[DatabaseRow]) -> Vec<String> {
    let key = field_id(&tasks_database_id(&w.workspace_id), "title");
    rows.iter()
        .map(|r| {
            let v: Value = serde_json::from_str(&r.values_json).unwrap();
            v[&key].as_str().unwrap_or("").to_string()
        })
        .collect()
}

fn spec_of(view: &DatabaseView) -> QuerySpec {
    QuerySpec {
        filter: view
            .filter_query
            .as_deref()
            .map(|f| serde_json::from_str(f).expect("view filter")),
        sorts: view
            .sort_query
            .as_deref()
            .map(|s| serde_json::from_str(s).expect("view sort"))
            .unwrap_or_default(),
        group_by: view
            .group_by
            .as_deref()
            .map(|g| serde_json::from_str(g).expect("view group")),
        ..Default::default()
    }
}

fn view_named(w: &Workflow, database_id: &str, name: &str) -> DatabaseView {
    list_views(&w.db, database_id)
        .expect("views")
        .into_iter()
        .find(|v| v.name == name)
        .unwrap_or_else(|| panic!("view {name}"))
}

fn date_in(days: i64) -> String {
    (Local::now().date_naive() + Duration::days(days))
        .format("%Y-%m-%d")
        .to_string()
}

#[test]
fn a_new_workspace_gets_projects_and_tasks_with_their_properties_and_views() {
    let w = setup();
    let both = get_workflow_databases(&w.db, &w.workspace_id).expect("workflow");
    assert_eq!(both.projects.name, "Projects");
    assert_eq!(both.tasks.name, "Tasks");
    assert!(both.projects.is_builtin && both.tasks.is_builtin);
    assert_eq!(both.projects.id, projects_database_id(&w.workspace_id));
    assert_eq!(both.tasks.id, tasks_database_id(&w.workspace_id));

    let project_props: Vec<String> = list_properties(&w.db, &both.projects.id)
        .unwrap()
        .into_iter()
        .map(|p| p.name)
        .collect();
    assert_eq!(
        project_props,
        [
            "Name",
            "Status",
            "Priority",
            "Target date",
            "Related reference",
            "Notes",
            "Tasks"
        ]
    );
    let task_props = list_properties(&w.db, &both.tasks.id).unwrap();
    let names: Vec<&str> = task_props.iter().map(|p| p.name.as_str()).collect();
    assert_eq!(
        names,
        [
            "Task name",
            "Status",
            "Due date",
            "Priority",
            "Reference",
            "Project"
        ]
    );

    let status = task_props.iter().find(|p| p.name == "Status").unwrap();
    let config: Value = serde_json::from_str(status.config.as_deref().unwrap()).unwrap();
    let options: Vec<&str> = config["options"]
        .as_array()
        .unwrap()
        .iter()
        .map(|o| o["name"].as_str().unwrap())
        .collect();
    assert_eq!(options, ["To do", "Doing", "Done"]);

    let project_status = list_properties(&w.db, &both.projects.id)
        .unwrap()
        .into_iter()
        .find(|p| p.name == "Status")
        .unwrap();
    let config: Value = serde_json::from_str(project_status.config.as_deref().unwrap()).unwrap();
    let options: Vec<&str> = config["options"]
        .as_array()
        .unwrap()
        .iter()
        .map(|o| o["name"].as_str().unwrap())
        .collect();
    assert_eq!(options, ["Planning", "Active", "Paused", "Completed"]);

    let task_views: Vec<(String, String)> = list_views(&w.db, &both.tasks.id)
        .unwrap()
        .into_iter()
        .map(|v| (v.name, v.view_type))
        .collect();
    assert_eq!(
        task_views,
        [
            ("Today".to_string(), "table".to_string()),
            ("This week".to_string(), "table".to_string()),
            ("Kanban by status".to_string(), "board".to_string()),
            ("Timeline".to_string(), "timeline".to_string()),
        ]
    );
}

#[test]
fn seeding_again_changes_nothing_and_keeps_edits() {
    let w = setup();
    let tasks = tasks_database_id(&w.workspace_id);
    update_property(
        &w.db,
        &field_id(&tasks, "priority"),
        UpdatePropertyInput {
            name: Some("Urgency".to_string()),
            config: None,
            description: None,
            position: None,
        },
    )
    .expect("rename");
    let before = list_views(&w.db, &tasks).unwrap().len();

    w.db.with_writer(|conn| {
        ensure_workflow_databases(conn, &w.workspace_id)?;
        ensure_workflow_databases(conn, &w.workspace_id)?;
        Ok(())
    })
    .expect("seed again");

    let props = list_properties(&w.db, &tasks).unwrap();
    assert_eq!(props.len(), 6, "no property is added twice");
    assert!(
        props.iter().any(|p| p.name == "Urgency"),
        "a renamed property keeps its name"
    );
    assert_eq!(list_views(&w.db, &tasks).unwrap().len(), before);
}

#[test]
fn a_task_and_its_project_link_in_both_directions() {
    let w = setup();
    let projects = projects_database_id(&w.workspace_id);
    let tasks = tasks_database_id(&w.workspace_id);
    let mut p = Map::new();
    p.insert(field_id(&projects, "title"), json!("Chapter 3 revision"));
    let project = create_row(
        &w.db,
        CreateRowInput {
            database_id: projects.clone(),
            values: Some(p),
        },
    )
    .expect("project");
    let t = task(&w, "Rerun the regression", "todo", None);

    set_row_relation(
        &w.db,
        &t.id,
        &field_id(&tasks, "project"),
        vec![project.id.clone()],
    )
    .expect("link");

    let tasks_after = query_rows(&w.db, &tasks, &QuerySpec::default()).expect("tasks");
    let project_after = query_rows(&w.db, &projects, &QuerySpec::default()).expect("projects");
    let task_after = &tasks_after.rows[0];
    let task_values: Value = serde_json::from_str(&task_after.values_json).unwrap();
    assert_eq!(
        task_values[field_id(&tasks, "project")],
        json!([project.id]),
        "the task names its project"
    );
    let project_values: Value = serde_json::from_str(&project_after.rows[0].values_json).unwrap();
    assert_eq!(
        project_values[field_id(&projects, "tasks")],
        json!([t.id]),
        "the project lists its task"
    );
}

#[test]
fn the_today_view_shows_what_is_due_or_overdue_and_not_done() {
    let w = setup();
    let tasks = tasks_database_id(&w.workspace_id);
    task(&w, "Overdue", "todo", Some(json!(date_in(-3))));
    task(&w, "Due today", "doing", Some(json!(date_in(0))));
    task(
        &w,
        "Due today at noon",
        "todo",
        Some(json!({"start": format!("{}T12:00", date_in(0)), "reminderMinutes": 15})),
    );
    task(&w, "Done today", "done", Some(json!(date_in(0))));
    task(&w, "Tomorrow", "todo", Some(json!(date_in(1))));
    task(&w, "No date", "todo", None);

    let view = view_named(&w, &tasks, "Today");
    let result = query_rows(&w.db, &tasks, &spec_of(&view)).expect("today");
    let mut found = titles(&w, &result.rows);
    found.sort();
    assert_eq!(found, ["Due today", "Due today at noon", "Overdue"]);
}

#[test]
fn this_week_runs_monday_to_sunday_and_hides_finished_tasks() {
    let w = setup();
    let tasks = tasks_database_id(&w.workspace_id);
    let monday_offset = -i64::from(Local::now().date_naive().weekday().num_days_from_monday());
    let monday = monday_offset;
    let sunday = monday_offset + 6;
    task(&w, "Last Sunday", "todo", Some(json!(date_in(monday - 1))));
    task(&w, "This Monday", "todo", Some(json!(date_in(monday))));
    task(&w, "This Sunday", "doing", Some(json!(date_in(sunday))));
    task(&w, "Next Monday", "todo", Some(json!(date_in(sunday + 1))));
    task(
        &w,
        "Finished this week",
        "done",
        Some(json!(date_in(monday))),
    );

    let view = view_named(&w, &tasks, "This week");
    let result = query_rows(&w.db, &tasks, &spec_of(&view)).expect("this week");
    assert_eq!(titles(&w, &result.rows), ["This Monday", "This Sunday"]);
}

#[test]
fn the_kanban_view_groups_by_status_and_the_timeline_needs_a_due_date() {
    let w = setup();
    let tasks = tasks_database_id(&w.workspace_id);
    task(&w, "A", "todo", Some(json!(date_in(2))));
    task(&w, "B", "doing", Some(json!(date_in(3))));
    task(&w, "C", "doing", None);
    task(&w, "D", "done", Some(json!(date_in(1))));

    let board = view_named(&w, &tasks, "Kanban by status");
    let result = query_rows(&w.db, &tasks, &spec_of(&board)).expect("board");
    let counts: Vec<(Value, i64)> = result
        .groups
        .iter()
        .map(|g| (g.key.clone(), g.count))
        .collect();
    assert_eq!(
        counts,
        [(json!("todo"), 1), (json!("doing"), 2), (json!("done"), 1)]
    );

    let timeline = view_named(&w, &tasks, "Timeline");
    let layout: Value = serde_json::from_str(timeline.layout_config.as_deref().unwrap()).unwrap();
    assert_eq!(layout["dateProperty"], json!(field_id(&tasks, "due")));
    let result = query_rows(&w.db, &tasks, &spec_of(&timeline)).expect("timeline");
    assert_eq!(titles(&w, &result.rows), ["D", "A", "B"]);
}

#[test]
fn an_unknown_date_token_matches_nothing() {
    let w = setup();
    let tasks = tasks_database_id(&w.workspace_id);
    let spec = QuerySpec {
        filter: Some(FilterNode::Condition {
            property_id: field_id(&tasks, "due"),
            operator: FilterOperator::Equals,
            value: Some(json!("@someday")),
        }),
        ..Default::default()
    };
    task(&w, "x", "todo", Some(json!(date_in(0))));
    let result = query_rows(&w.db, &tasks, &spec).expect("query");
    assert_eq!(result.total, 0, "@someday matches no date");
}

/// Builds a database as it was after migration 13, with a workspace and some user data.
fn database_at_version_13(paths: &DbPaths) {
    let mut conn = Connection::open(&paths.db_path).expect("open");
    conn.execute_batch(
        r#"
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;
        CREATE TABLE schema_migrations (
            version INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            applied_at TEXT NOT NULL
        );
        "#,
    )
    .expect("migrations table");
    for m in &MIGRATIONS[0..13] {
        let tx = conn.transaction().expect("tx");
        tx.execute_batch(m.sql).expect("apply");
        tx.execute(
            "INSERT INTO schema_migrations (version, name, applied_at) \
             VALUES (?1, ?2, '2026-11-18T00:00:00Z')",
            params![m.version, m.name],
        )
        .expect("record");
        tx.commit().expect("commit");
    }
    conn.execute(
        "INSERT INTO workspace (id, name, slug, created_at, updated_at, hlc) \
         VALUES ('ws-old', 'Old', 'old', '2026-11-18T00:00:00Z', '2026-11-18T00:00:00Z', 'h')",
        [],
    )
    .expect("workspace");
    conn.execute(
        "INSERT INTO page (id, workspace_id, title, position, order_key, created_at, updated_at, hlc) \
         VALUES ('page-old', 'ws-old', 'Kept page', 1.0, 'a0', '2026-11-18T00:00:00Z', \
         '2026-11-18T00:00:00Z', 'h')",
        [],
    )
    .expect("page");
}

#[test]
fn migration_14_adds_the_workflow_tables_and_databases_without_touching_data() {
    let dir = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(dir.path().to_path_buf()).expect("paths");
    paths.ensure_dirs().expect("dirs");
    database_at_version_13(&paths);

    let (db, report) = Db::init(paths.clone()).expect("migrate");
    assert_eq!(report.initial_version, 13);
    // Migration 14 and every later one apply (15: canvas model, 16: canvas Trash, 17: AI
    // settings).
    assert_eq!(
        report.current_version,
        notebarn_lib::migrations::max_known_version()
    );
    assert!(
        report.backup_created.is_some(),
        "a backup is taken before the migration"
    );

    db.with_reader(|conn| {
        for table in [
            "inbox_item",
            "daily_note",
            "sample_record",
            "task_reminder_fired",
        ] {
            let exists = conn
                .query_row(
                    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1",
                    params![table],
                    |_| Ok(true),
                )
                .unwrap_or(false);
            assert!(exists, "table {table} exists");
        }
        let title: String =
            conn.query_row("SELECT title FROM page WHERE id = 'page-old'", [], |r| {
                r.get(0)
            })?;
        assert_eq!(title, "Kept page");
        for id in ["db-projects-builtin-ws-old", "db-tasks-builtin-ws-old"] {
            let found: i64 = conn.query_row(
                "SELECT COUNT(*) FROM database WHERE id = ?1 AND is_builtin = 1",
                params![id],
                |r| r.get(0),
            )?;
            assert_eq!(found, 1, "{id} exists for the existing workspace");
        }
        Ok(())
    })
    .expect("verify");
}

#[test]
fn the_browser_preview_describes_the_same_workflow_fields_as_the_app() {
    // The browser preview (used by the Playwright tests) builds Projects and Tasks from
    // `workflowFields.ts`. It must name the same fields, kinds and views as the app, except
    // relations, which the preview cannot create.
    let whole = with_words(include_str!("../../src/lib/database/workflowFields.ts"));
    // The two databases both have a "title" field, so each is checked in its own list.
    let (projects_part, rest) = whole
        .split_once("export const TASK_FIELDS")
        .expect("TASK_FIELDS in workflowFields.ts");
    let (tasks_part, _) = rest
        .split_once("export interface WorkflowViewDef")
        .expect("WorkflowViewDef in workflowFields.ts");
    let w = setup();
    let both = get_workflow_databases(&w.db, &w.workspace_id).expect("workflow");
    for (database, ts) in [(&both.projects, projects_part), (&both.tasks, tasks_part)] {
        for property in list_properties(&w.db, &database.id).unwrap() {
            if property.property_type == "relation" {
                continue;
            }
            let key = property
                .id
                .strip_prefix(&format!("{}:", database.id))
                .expect("field id");
            let marker = format!("key: '{key}'");
            let at = ts
                .find(&marker)
                .unwrap_or_else(|| panic!("workflowFields.ts is missing '{key}'"));
            let entry = &ts[at..(at + 200).min(ts.len())];
            let entry = entry.split("},").next().unwrap_or(entry);
            for expected in [
                format!("name: '{}'", property.name),
                format!("kind: '{}'", property.property_type),
            ] {
                assert!(
                    entry.contains(&expected),
                    "'{key}' differs in workflowFields.ts: expected {expected} in {entry}"
                );
            }
        }
        for view in list_views(&w.db, &database.id).unwrap() {
            assert!(
                whole.contains(&format!("name: '{}'", view.name)),
                "workflowFields.ts is missing the view '{}'",
                view.name
            );
        }
    }
}
