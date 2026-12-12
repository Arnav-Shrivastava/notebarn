// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The built-in Projects and Tasks databases.
//!
//! Both are ordinary databases (rows, properties, views, relations) that the engine treats like
//! any other; they are only "built in" in that they exist from the start and cannot be deleted.
//! Their ids are derived from the workspace id, like the References database, and every
//! property id is the database id, a colon and a fixed key, so other code (quick capture, the
//! sample workspace) can write to them without looking anything up.
//!
//! Seeding is idempotent and never changes what is already there, so a user who renamed a
//! property, added a status or edited a view keeps those edits. The properties are ordinary
//! (not `is_system`) so people can reshape them; code that reads them by id therefore has to
//! cope with one being gone.

use crate::db::databases::{fetch_database, NODE_ID};
use crate::db::Db;
use crate::error::AppError;
use crate::models::{generate_hlc, generate_uuidv7, now_rfc3339, Database, WorkflowDatabases};
use rusqlite::{params, Connection};
use serde_json::{json, Value};

pub fn projects_database_id(workspace_id: &str) -> String {
    format!("db-projects-builtin-{workspace_id}")
}

pub fn tasks_database_id(workspace_id: &str) -> String {
    format!("db-tasks-builtin-{workspace_id}")
}

/// The property id of a built-in database field.
pub fn field_id(database_id: &str, key: &str) -> String {
    format!("{database_id}:{key}")
}

pub fn is_tasks_database(database: &Database) -> bool {
    database.is_builtin && database.id == tasks_database_id(&database.workspace_id)
}

fn option(id: &str, name: &str, color: &str, group: Option<&str>) -> Value {
    match group {
        Some(g) => json!({"id": id, "name": name, "color": color, "group": g}),
        None => json!({"id": id, "name": name, "color": color}),
    }
}

fn project_status() -> Value {
    json!({"options": [
        option("planning", "Planning", "gray", Some("todo")),
        option("active", "Active", "blue", Some("in_progress")),
        option("paused", "Paused", "yellow", Some("in_progress")),
        option("completed", "Completed", "green", Some("done")),
    ]})
}

fn task_status() -> Value {
    json!({"options": [
        option("todo", "To do", "gray", Some("todo")),
        option("doing", "Doing", "blue", Some("in_progress")),
        option("done", "Done", "green", Some("done")),
    ]})
}

fn priority() -> Value {
    json!({"options": [
        option("low", "Low", "gray", None),
        option("medium", "Medium", "yellow", None),
        option("high", "High", "red", None),
    ]})
}

struct Field {
    key: &'static str,
    name: &'static str,
    kind: &'static str,
    config: Option<Value>,
}

fn project_fields() -> Vec<Field> {
    vec![
        Field {
            key: "title",
            name: "Name",
            kind: "title",
            config: None,
        },
        Field {
            key: "status",
            name: "Status",
            kind: "status",
            config: Some(project_status()),
        },
        Field {
            key: "priority",
            name: "Priority",
            kind: "select",
            config: Some(priority()),
        },
        Field {
            key: "target_date",
            name: "Target date",
            kind: "date",
            config: None,
        },
        Field {
            key: "reference",
            name: "Related reference",
            kind: "citation",
            config: None,
        },
        Field {
            key: "notes",
            name: "Notes",
            kind: "text",
            config: None,
        },
    ]
}

fn task_fields() -> Vec<Field> {
    vec![
        Field {
            key: "title",
            name: "Task name",
            kind: "title",
            config: None,
        },
        Field {
            key: "status",
            name: "Status",
            kind: "status",
            config: Some(task_status()),
        },
        Field {
            key: "due",
            name: "Due date",
            kind: "date",
            config: None,
        },
        Field {
            key: "priority",
            name: "Priority",
            kind: "select",
            config: Some(priority()),
        },
        Field {
            key: "reference",
            name: "Reference",
            kind: "citation",
            config: None,
        },
    ]
}

fn insert_database(
    conn: &Connection,
    workspace_id: &str,
    id: &str,
    name: &str,
    description: &str,
    icon: &str,
) -> Result<bool, AppError> {
    let now = now_rfc3339();
    Ok(conn.execute(
        "INSERT OR IGNORE INTO database \
         (id, workspace_id, name, description, is_builtin, icon, created_at, updated_at, hlc) \
         VALUES (?1, ?2, ?3, ?4, 1, ?5, ?6, ?6, ?7)",
        params![
            id,
            workspace_id,
            name,
            description,
            icon,
            now,
            generate_hlc(NODE_ID)
        ],
    )? > 0)
}

fn insert_fields(
    conn: &Connection,
    workspace_id: &str,
    database_id: &str,
    fields: &[Field],
) -> Result<(), AppError> {
    let now = now_rfc3339();
    for (index, f) in fields.iter().enumerate() {
        conn.execute(
            "INSERT OR IGNORE INTO property \
             (id, workspace_id, database_id, name, property_type, config, is_system, position, \
              created_at, updated_at, hlc) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, ?7, ?8, ?8, ?9)",
            params![
                field_id(database_id, f.key),
                workspace_id,
                database_id,
                f.name,
                f.kind,
                f.config.as_ref().map(Value::to_string),
                (index + 1) as f64,
                now,
                generate_hlc(NODE_ID)
            ],
        )?;
    }
    Ok(())
}

/// Adds the two-way link between a task and its project. The mirror is the "Tasks" property
/// of Projects, so a project lists its tasks and a task names its project.
fn insert_task_project_relation(
    conn: &Connection,
    workspace_id: &str,
    projects: &str,
    tasks: &str,
) -> Result<(), AppError> {
    let now = now_rfc3339();
    let primary = field_id(tasks, "project");
    let mirror = field_id(projects, "tasks");
    let settings = |target: &str, other: &str| {
        json!({"targetDatabaseId": target, "isTwoWay": true, "twoWayPropertyId": other}).to_string()
    };
    for (id, database, name, config, position) in [
        (&primary, tasks, "Project", settings(projects, &mirror), 6.0),
        (&mirror, projects, "Tasks", settings(tasks, &primary), 7.0),
    ] {
        conn.execute(
            "INSERT OR IGNORE INTO property \
             (id, workspace_id, database_id, name, property_type, config, is_system, position, \
              created_at, updated_at, hlc) \
             VALUES (?1, ?2, ?3, ?4, 'relation', ?5, 0, ?6, ?7, ?7, ?8)",
            params![
                id,
                workspace_id,
                database,
                name,
                config,
                position,
                now,
                generate_hlc(NODE_ID)
            ],
        )?;
    }
    for (property, target, other) in [(&primary, projects, &mirror), (&mirror, tasks, &primary)] {
        conn.execute(
            "INSERT OR IGNORE INTO property_relation_config \
             (id, property_id, target_database_id, is_two_way, two_way_property_id, created_at, \
              hlc) VALUES (?1, ?2, ?3, 1, ?4, ?5, ?6)",
            params![
                generate_uuidv7(),
                property,
                target,
                other,
                now,
                generate_hlc(NODE_ID)
            ],
        )?;
    }
    Ok(())
}

struct ViewSpec {
    slug: &'static str,
    name: &'static str,
    view_type: &'static str,
    filter: Option<Value>,
    sort: Value,
    group: Option<Value>,
    layout: Value,
}

fn condition(property: &str, operator: &str, value: Value) -> Value {
    json!({"kind": "condition", "propertyId": property, "operator": operator, "value": value})
}

fn and(filters: Vec<Value>) -> Value {
    json!({"kind": "group", "logic": "and", "filters": filters})
}

fn task_views(tasks: &str) -> Vec<ViewSpec> {
    let due = field_id(tasks, "due");
    let status = field_id(tasks, "status");
    let title = field_id(tasks, "title");
    let priority = field_id(tasks, "priority");
    let not_done = || condition(&status, "not_equals", json!("done"));
    let by_due = json!([{"propertyId": due, "direction": "asc"}]);
    let mut widths = serde_json::Map::new();
    widths.insert(title.clone(), json!(320));
    let table_layout = json!({
        "order": [title, status, due, priority, field_id(tasks, "project"),
                  field_id(tasks, "reference")],
        "widths": widths,
    });
    vec![
        ViewSpec {
            slug: "today",
            name: "Today",
            view_type: "table",
            // Due today or overdue, and not finished.
            filter: Some(and(vec![
                condition(&due, "less_than_or_equal", json!("@today")),
                not_done(),
            ])),
            sort: by_due.clone(),
            group: None,
            layout: table_layout.clone(),
        },
        ViewSpec {
            slug: "this-week",
            name: "This week",
            view_type: "table",
            filter: Some(and(vec![
                condition(&due, "is_between", json!(["@week_start", "@week_end"])),
                not_done(),
            ])),
            sort: by_due.clone(),
            group: None,
            layout: table_layout,
        },
        ViewSpec {
            slug: "kanban",
            name: "Kanban by status",
            view_type: "board",
            filter: None,
            sort: by_due.clone(),
            group: Some(json!({"propertyId": status, "direction": "asc"})),
            layout: json!({"hidden": [], "order": [title, due, priority]}),
        },
        ViewSpec {
            slug: "timeline",
            name: "Timeline",
            view_type: "timeline",
            filter: Some(and(vec![condition(&due, "is_not_empty", Value::Null)])),
            sort: by_due,
            group: None,
            layout: json!({"dateProperty": due, "timelineZoom": "weeks"}),
        },
    ]
}

fn project_views(projects: &str) -> Vec<ViewSpec> {
    let status = field_id(projects, "status");
    let target = field_id(projects, "target_date");
    vec![
        ViewSpec {
            slug: "all",
            name: "All projects",
            view_type: "table",
            filter: None,
            sort: json!([{"propertyId": target, "direction": "asc"}]),
            group: None,
            layout: json!({}),
        },
        ViewSpec {
            slug: "by-status",
            name: "By status",
            view_type: "board",
            filter: None,
            sort: json!([]),
            group: Some(json!({"propertyId": status, "direction": "asc"})),
            layout: json!({}),
        },
    ]
}

fn insert_views(
    conn: &Connection,
    workspace_id: &str,
    database_id: &str,
    views: &[ViewSpec],
) -> Result<(), AppError> {
    let now = now_rfc3339();
    for (index, v) in views.iter().enumerate() {
        conn.execute(
            "INSERT OR IGNORE INTO view \
             (id, workspace_id, database_id, name, view_type, filter_query, sort_query, \
              group_by, layout_config, position, created_at, updated_at, hlc) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11, ?12)",
            params![
                format!("{database_id}:{}", v.slug),
                workspace_id,
                database_id,
                v.name,
                v.view_type,
                v.filter.as_ref().map(Value::to_string),
                v.sort.to_string(),
                v.group.as_ref().map(Value::to_string),
                v.layout.to_string(),
                (index + 1) as f64,
                now,
                generate_hlc(NODE_ID)
            ],
        )?;
    }
    Ok(())
}

/// Creates the Projects and Tasks databases of a workspace if they do not exist yet. Safe to
/// call again: it never changes what is already there.
pub fn ensure_workflow_databases(
    conn: &Connection,
    workspace_id: &str,
) -> Result<WorkflowDatabases, AppError> {
    let workspace_exists: bool = conn
        .prepare("SELECT 1 FROM workspace WHERE id = ?1 AND deleted_at IS NULL")?
        .exists(params![workspace_id])?;
    if !workspace_exists {
        return Err(AppError::NotFound {
            entity: "workspace",
            id: workspace_id.to_string(),
        });
    }
    let projects = projects_database_id(workspace_id);
    let tasks = tasks_database_id(workspace_id);

    let projects_new = insert_database(
        conn,
        workspace_id,
        &projects,
        "Projects",
        "Research projects, papers and theses you are working on",
        "folder-kanban",
    )?;
    let tasks_new = insert_database(
        conn,
        workspace_id,
        &tasks,
        "Tasks",
        "Things to do, with due dates and reminders",
        "check-square",
    )?;
    insert_fields(conn, workspace_id, &projects, &project_fields())?;
    insert_fields(conn, workspace_id, &tasks, &task_fields())?;
    insert_task_project_relation(conn, workspace_id, &projects, &tasks)?;
    if projects_new {
        insert_views(conn, workspace_id, &projects, &project_views(&projects))?;
    }
    if tasks_new {
        insert_views(conn, workspace_id, &tasks, &task_views(&tasks))?;
    }
    Ok(WorkflowDatabases {
        projects: fetch_database(conn, &projects)?,
        tasks: fetch_database(conn, &tasks)?,
    })
}

/// The Projects and Tasks databases of a workspace, created if they are missing.
pub fn get_workflow_databases(db: &Db, workspace_id: &str) -> Result<WorkflowDatabases, AppError> {
    db.with_writer(|conn| ensure_workflow_databases(conn, workspace_id))
}

/// Makes sure every workspace has its workflow databases. Runs when the app starts, so
/// workspaces that existed before migration 14 get them without the user doing anything.
pub fn ensure_for_all_workspaces(db: &Db) -> Result<(), AppError> {
    db.with_writer(|conn| {
        let ids: Vec<String> = {
            let mut stmt = conn.prepare("SELECT id FROM workspace WHERE deleted_at IS NULL")?;
            let rows = stmt.query_map([], |r| r.get(0))?;
            rows.collect::<Result<Vec<_>, _>>()?
        };
        for id in ids {
            let tx = conn.transaction()?;
            ensure_workflow_databases(&tx, &id)?;
            tx.commit()?;
        }
        Ok(())
    })
}
