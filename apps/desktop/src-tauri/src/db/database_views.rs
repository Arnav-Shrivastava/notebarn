// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Saved views of a database (table, board, list, gallery, calendar, timeline) and the pages
//! that back database rows.

use crate::db::databases::{fetch_database, fetch_row, load_properties, NODE_ID};
use crate::db::relations::invalidate_rollups_for_row;
use crate::db::Db;
use crate::error::AppError;
use crate::models::{
    generate_hlc, generate_uuidv7, now_rfc3339, CreatePageInput, CreateViewInput, DatabaseView,
    FilterNode, GroupSpec, Page, SortSpec, UpdateViewInput, VIEW_TYPES,
};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{Map, Value};

const VIEW_COLUMNS: &str = "id, workspace_id, database_id, name, view_type, filter_query, \
     sort_query, group_by, layout_config, position, created_at, updated_at, deleted_at, hlc";

fn view_from_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<DatabaseView> {
    Ok(DatabaseView {
        id: r.get(0)?,
        workspace_id: r.get(1)?,
        database_id: r.get(2)?,
        name: r.get(3)?,
        view_type: r.get(4)?,
        filter_query: r.get(5)?,
        sort_query: r.get(6)?,
        group_by: r.get(7)?,
        layout_config: r.get(8)?,
        position: r.get(9)?,
        created_at: r.get(10)?,
        updated_at: r.get(11)?,
        deleted_at: r.get(12)?,
        hlc: r.get(13)?,
    })
}

fn invalid(message: impl Into<String>) -> AppError {
    AppError::Validation(message.into())
}

fn fetch_view(conn: &Connection, view_id: &str) -> Result<DatabaseView, AppError> {
    conn.query_row(
        &format!("SELECT {VIEW_COLUMNS} FROM view WHERE id = ?1 AND deleted_at IS NULL"),
        params![view_id],
        view_from_row,
    )
    .optional()?
    .ok_or(AppError::NotFound {
        entity: "view",
        id: view_id.to_string(),
    })
}

fn check_view_type(view_type: &str) -> Result<(), AppError> {
    if VIEW_TYPES.contains(&view_type) {
        Ok(())
    } else {
        Err(invalid(format!(
            "Unknown view type '{view_type}'. Choose one of: {}.",
            VIEW_TYPES.join(", ")
        )))
    }
}

/// Parses the stored JSON of a view part and returns it normalised, or `None` when empty.
fn check_json<T: serde::de::DeserializeOwned + serde::Serialize>(
    raw: &Option<String>,
    what: &str,
) -> Result<Option<String>, AppError> {
    let Some(text) = raw.as_deref().map(str::trim).filter(|t| !t.is_empty()) else {
        return Ok(None);
    };
    let parsed: T = serde_json::from_str(text).map_err(|_| {
        invalid(format!(
            "The {what} of this view could not be read. Reset it and try again."
        ))
    })?;
    Ok(Some(serde_json::to_string(&parsed).map_err(|_| {
        invalid(format!("The {what} could not be saved."))
    })?))
}

fn check_layout(raw: &Option<String>) -> Result<Option<String>, AppError> {
    let Some(text) = raw.as_deref().map(str::trim).filter(|t| !t.is_empty()) else {
        return Ok(None);
    };
    match serde_json::from_str::<Value>(text) {
        Ok(Value::Object(map)) if text.len() <= 200_000 => Ok(Some(Value::Object(map).to_string())),
        _ => Err(invalid(
            "The layout settings of this view must be a JSON object.",
        )),
    }
}

pub(crate) fn insert_view(
    conn: &Connection,
    workspace_id: &str,
    database_id: &str,
    name: &str,
    view_type: &str,
) -> Result<DatabaseView, AppError> {
    let position: f64 = conn.query_row(
        "SELECT COALESCE(MAX(position), 0.0) + 1.0 FROM view WHERE database_id = ?1",
        params![database_id],
        |r| r.get(0),
    )?;
    let id = generate_uuidv7();
    let now = now_rfc3339();
    conn.execute(
        "INSERT INTO view (id, workspace_id, database_id, name, view_type, position, \
         created_at, updated_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7, ?8)",
        params![
            id,
            workspace_id,
            database_id,
            name,
            view_type,
            position,
            now,
            generate_hlc(NODE_ID)
        ],
    )?;
    fetch_view(conn, &id)
}

pub fn list_views(db: &Db, database_id: &str) -> Result<Vec<DatabaseView>, AppError> {
    db.with_reader(|conn| {
        fetch_database(conn, database_id)?;
        let mut stmt = conn.prepare(&format!(
            "SELECT {VIEW_COLUMNS} FROM view WHERE database_id = ?1 AND deleted_at IS NULL \
             ORDER BY position, id"
        ))?;
        let rows = stmt.query_map(params![database_id], view_from_row)?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    })
}

pub fn create_view(db: &Db, input: CreateViewInput) -> Result<DatabaseView, AppError> {
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err(invalid("The view name cannot be empty."));
    }
    check_view_type(&input.view_type)?;
    let filter = check_json::<FilterNode>(&input.filter_query, "filter")?;
    let sorts = check_json::<Vec<SortSpec>>(&input.sort_query, "sorts")?;
    let group = check_json::<GroupSpec>(&input.group_by, "grouping")?;
    let layout = check_layout(&input.layout_config)?;
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let database = fetch_database(&tx, &input.database_id)?;
        let view = insert_view(
            &tx,
            &database.workspace_id,
            &database.id,
            &name,
            &input.view_type,
        )?;
        tx.execute(
            "UPDATE view SET filter_query = ?1, sort_query = ?2, group_by = ?3, layout_config = ?4 \
             WHERE id = ?5",
            params![filter, sorts, group, layout, view.id],
        )?;
        let created = fetch_view(&tx, &view.id)?;
        tx.commit()?;
        Ok(created)
    })
}

pub fn update_view(
    db: &Db,
    view_id: &str,
    input: UpdateViewInput,
) -> Result<DatabaseView, AppError> {
    if let Some(t) = &input.view_type {
        check_view_type(t)?;
    }
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let existing = fetch_view(&tx, view_id)?;
        let name = match &input.name {
            Some(n) if n.trim().is_empty() => {
                return Err(invalid("The view name cannot be empty."))
            }
            Some(n) => n.trim().to_string(),
            None => existing.name.clone(),
        };
        // Only the parts that were sent change; an empty string clears a part.
        let filter = match &input.filter_query {
            Some(_) => check_json::<FilterNode>(&input.filter_query, "filter")?,
            None => existing.filter_query.clone(),
        };
        let sorts = match &input.sort_query {
            Some(_) => check_json::<Vec<SortSpec>>(&input.sort_query, "sorts")?,
            None => existing.sort_query.clone(),
        };
        let group = match &input.group_by {
            Some(_) => check_json::<GroupSpec>(&input.group_by, "grouping")?,
            None => existing.group_by.clone(),
        };
        let layout = match &input.layout_config {
            Some(_) => check_layout(&input.layout_config)?,
            None => existing.layout_config.clone(),
        };
        tx.execute(
            "UPDATE view SET name = ?1, view_type = ?2, filter_query = ?3, sort_query = ?4, \
             group_by = ?5, layout_config = ?6, position = ?7, updated_at = ?8, hlc = ?9 \
             WHERE id = ?10",
            params![
                name,
                input.view_type.unwrap_or(existing.view_type),
                filter,
                sorts,
                group,
                layout,
                input.position.unwrap_or(existing.position),
                now_rfc3339(),
                generate_hlc(NODE_ID),
                view_id
            ],
        )?;
        let updated = fetch_view(&tx, view_id)?;
        tx.commit()?;
        Ok(updated)
    })
}

/// Soft-deletes a view. A database always keeps at least one view.
pub fn delete_view(db: &Db, view_id: &str) -> Result<(), AppError> {
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let view = fetch_view(&tx, view_id)?;
        let remaining: i64 = tx.query_row(
            "SELECT COUNT(*) FROM view WHERE database_id = ?1 AND deleted_at IS NULL",
            params![view.database_id],
            |r| r.get(0),
        )?;
        if remaining <= 1 {
            return Err(invalid(
                "A database needs at least one view, so this one cannot be deleted.",
            ));
        }
        let now = now_rfc3339();
        tx.execute(
            "UPDATE view SET deleted_at = ?1, updated_at = ?1, hlc = ?2 WHERE id = ?3",
            params![now, generate_hlc(NODE_ID), view_id],
        )?;
        tx.commit()?;
        Ok(())
    })
}

pub fn duplicate_view(db: &Db, view_id: &str) -> Result<DatabaseView, AppError> {
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let source = fetch_view(&tx, view_id)?;
        let copy = insert_view(
            &tx,
            &source.workspace_id,
            &source.database_id,
            &format!("{} copy", source.name),
            &source.view_type,
        )?;
        tx.execute(
            "UPDATE view SET filter_query = ?1, sort_query = ?2, group_by = ?3, layout_config = ?4 \
             WHERE id = ?5",
            params![source.filter_query, source.sort_query, source.group_by, source.layout_config, copy.id],
        )?;
        let created = fetch_view(&tx, &copy.id)?;
        tx.commit()?;
        Ok(created)
    })
}

/// The page behind a database row: created the first time the row is opened, titled after the
/// row, and kept out of the sidebar page tree.
pub fn ensure_row_page(db: &Db, row_id: &str) -> Result<Page, AppError> {
    let row = db.with_reader(|conn| fetch_row(conn, row_id))?;
    if let Some(page_id) = &row.page_id {
        if let Ok(page) = crate::db::pages::get_page(db, page_id) {
            return Ok(page);
        }
    }
    let (title_property, database_page) = db.with_reader(|conn| {
        let title = load_properties(conn, &row.database_id)?
            .into_iter()
            .find(|p| p.property_type == "title")
            .map(|p| p.id);
        let database = fetch_database(conn, &row.database_id)?;
        Ok((title, database.page_id))
    })?;
    let title = title_property
        .and_then(|id| {
            serde_json::from_str::<Value>(&row.values_json)
                .ok()?
                .get(&id)?
                .as_str()
                .map(str::to_string)
        })
        .filter(|t| !t.trim().is_empty())
        .unwrap_or_else(|| "Untitled".to_string());

    let page = crate::db::pages::create_page(
        db,
        CreatePageInput {
            workspace_id: row.workspace_id.clone(),
            parent_page_id: database_page,
            title,
            icon: None,
            cover_url: None,
            position: None,
            order_key: None,
            page_font: None,
            width: None,
            is_locked: None,
        },
    )?;
    db.with_writer(|conn| {
        conn.execute(
            "UPDATE row SET page_id = ?1, updated_at = ?2, hlc = ?3 WHERE id = ?4 AND page_id IS NULL",
            params![page.id, now_rfc3339(), generate_hlc(NODE_ID), row_id],
        )?;
        Ok(())
    })?;
    // Two openers racing: the row keeps the page that was stored first.
    let stored = db.with_reader(|conn| fetch_row(conn, row_id))?;
    match stored.page_id {
        Some(id) if id != page.id => crate::db::pages::get_page(db, &id),
        _ => Ok(page),
    }
}

/// Renames the row a page belongs to when the page is renamed, so the page and its row never
/// show different titles. Does nothing for ordinary pages.
pub(crate) fn sync_page_title_to_row(
    conn: &Connection,
    page_id: &str,
    title: &str,
) -> Result<(), AppError> {
    let found: Option<(String, String, String)> = conn
        .query_row(
            "SELECT r.id, r.values_json, p.id FROM row r              JOIN property p ON p.database_id = r.database_id                AND p.property_type = 'title' AND p.deleted_at IS NULL              WHERE r.page_id = ?1 AND r.deleted_at IS NULL",
            params![page_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;
    let Some((row_id, values_json, title_id)) = found else {
        return Ok(());
    };
    let mut values: Map<String, Value> = match serde_json::from_str(&values_json) {
        Ok(Value::Object(map)) => map,
        _ => Map::new(),
    };
    let new_title = title.trim();
    let current = values.get(&title_id).and_then(Value::as_str).unwrap_or("");
    if current == new_title {
        return Ok(());
    }
    if new_title.is_empty() {
        values.remove(&title_id);
    } else {
        values.insert(title_id.clone(), Value::String(new_title.to_string()));
    }
    conn.execute(
        "UPDATE row SET values_json = ?1, updated_at = ?2, hlc = ?3 WHERE id = ?4",
        params![
            Value::Object(values).to_string(),
            now_rfc3339(),
            generate_hlc(NODE_ID),
            row_id
        ],
    )?;
    invalidate_rollups_for_row(conn, &row_id, Some(&[title_id]))?;
    Ok(())
}
