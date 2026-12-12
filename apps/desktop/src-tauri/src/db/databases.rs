// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Databases, their properties and rows: creation, editing and soft deletion.
//!
//! Every value written to a row is validated against its property (`property_types`), so the
//! query engine can rely on cells having the shape their property type promises.

use crate::db::computed::{rewrite_references, validate_formula};
use crate::db::database_query::builtin_providers;
use crate::db::projections::references;
use crate::db::property_types::{normalize_cell, normalize_config, PropertyKind};
use crate::db::relations::{apply_relation, invalidate_rollups_for_row};
use crate::db::Db;
use crate::error::AppError;
use crate::models::{
    generate_hlc, generate_uuidv7, now_rfc3339, CreateDatabaseInput, CreatePropertyInput,
    CreateRowInput, Database, DatabaseRow, Property, UpdateDatabaseInput, UpdatePropertyInput,
    UpdateRowInput,
};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{Map, Value};

pub(crate) const NODE_ID: &str = "node0";

const DATABASE_COLUMNS: &str = "id, workspace_id, page_id, name, description, is_builtin, icon, \
     cover_url, created_at, updated_at, deleted_at, hlc";

const PROPERTY_COLUMNS: &str = "id, workspace_id, database_id, name, property_type, config, \
     is_system, description, position, created_at, updated_at, deleted_at, hlc";

const ROW_COLUMNS: &str =
    "id, workspace_id, database_id, page_id, values_json, created_at, updated_at, deleted_at, hlc";

fn database_from_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<Database> {
    Ok(Database {
        id: r.get(0)?,
        workspace_id: r.get(1)?,
        page_id: r.get(2)?,
        name: r.get(3)?,
        description: r.get(4)?,
        is_builtin: r.get(5)?,
        icon: r.get(6)?,
        cover_url: r.get(7)?,
        created_at: r.get(8)?,
        updated_at: r.get(9)?,
        deleted_at: r.get(10)?,
        hlc: r.get(11)?,
    })
}

pub(crate) fn property_from_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<Property> {
    Ok(Property {
        id: r.get(0)?,
        workspace_id: r.get(1)?,
        database_id: r.get(2)?,
        name: r.get(3)?,
        property_type: r.get(4)?,
        config: r.get(5)?,
        is_system: r.get(6)?,
        description: r.get(7)?,
        position: r.get(8)?,
        created_at: r.get(9)?,
        updated_at: r.get(10)?,
        deleted_at: r.get(11)?,
        hlc: r.get(12)?,
    })
}

pub(crate) fn row_from_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<DatabaseRow> {
    Ok(DatabaseRow {
        id: r.get(0)?,
        workspace_id: r.get(1)?,
        database_id: r.get(2)?,
        page_id: r.get(3)?,
        values_json: r.get(4)?,
        created_at: r.get(5)?,
        updated_at: r.get(6)?,
        deleted_at: r.get(7)?,
        hlc: r.get(8)?,
    })
}

fn not_found(entity: &'static str, id: &str) -> AppError {
    AppError::NotFound {
        entity,
        id: id.to_string(),
    }
}

pub(crate) fn clean_name(raw: &str, what: &str) -> Result<String, AppError> {
    let name = raw.trim();
    if name.is_empty() {
        return Err(AppError::Validation(format!("{what} cannot be empty.")));
    }
    if name.chars().count() > 200 {
        return Err(AppError::Validation(format!(
            "{what} is too long (limit 200 characters)."
        )));
    }
    Ok(name.to_string())
}

pub(crate) fn fetch_database(conn: &Connection, id: &str) -> Result<Database, AppError> {
    conn.query_row(
        &format!("SELECT {DATABASE_COLUMNS} FROM database WHERE id = ?1 AND deleted_at IS NULL"),
        params![id],
        database_from_row,
    )
    .optional()?
    .ok_or_else(|| not_found("database", id))
}

pub(crate) fn fetch_property(conn: &Connection, id: &str) -> Result<Property, AppError> {
    conn.query_row(
        &format!("SELECT {PROPERTY_COLUMNS} FROM property WHERE id = ?1 AND deleted_at IS NULL"),
        params![id],
        property_from_row,
    )
    .optional()?
    .ok_or_else(|| not_found("property", id))
}

pub(crate) fn load_properties(
    conn: &Connection,
    database_id: &str,
) -> Result<Vec<Property>, AppError> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {PROPERTY_COLUMNS} FROM property \
         WHERE database_id = ?1 AND deleted_at IS NULL ORDER BY position, id"
    ))?;
    let rows = stmt.query_map(params![database_id], property_from_row)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub(crate) fn insert_property(
    conn: &Connection,
    database: &Database,
    name: &str,
    kind: PropertyKind,
    config: Option<String>,
    is_system: bool,
    description: Option<String>,
) -> Result<Property, AppError> {
    let position: f64 = conn.query_row(
        "SELECT COALESCE(MAX(position), 0.0) + 1.0 FROM property WHERE database_id = ?1",
        params![database.id],
        |r| r.get(0),
    )?;
    let now = now_rfc3339();
    let id = generate_uuidv7();
    let hlc = generate_hlc(NODE_ID);
    conn.execute(
        r#"INSERT INTO property (id, workspace_id, database_id, name, property_type, config,
               is_system, description, position, created_at, updated_at, hlc)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10, ?11)"#,
        params![
            id,
            database.workspace_id,
            database.id,
            name,
            kind.as_str(),
            config,
            is_system,
            description,
            position,
            now,
            hlc
        ],
    )?;
    conn.query_row(
        &format!("SELECT {PROPERTY_COLUMNS} FROM property WHERE id = ?1"),
        params![id],
        property_from_row,
    )
    .map_err(Into::into)
}

/// Creates a database with its title property ("Name"), which every database needs.
pub fn create_database(db: &Db, input: CreateDatabaseInput) -> Result<Database, AppError> {
    let name = clean_name(&input.name, "The database name")?;
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let workspace_exists: bool = tx
            .prepare("SELECT 1 FROM workspace WHERE id = ?1 AND deleted_at IS NULL")?
            .exists(params![input.workspace_id])?;
        if !workspace_exists {
            return Err(not_found("workspace", &input.workspace_id));
        }
        let id = generate_uuidv7();
        let now = now_rfc3339();
        tx.execute(
            r#"INSERT INTO database (id, workspace_id, page_id, name, description, icon,
                   created_at, updated_at, hlc)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7, ?8)"#,
            params![
                id,
                input.workspace_id,
                input.page_id,
                name,
                input.description,
                input.icon,
                now,
                generate_hlc(NODE_ID)
            ],
        )?;
        let database = fetch_database(&tx, &id)?;
        insert_property(
            &tx,
            &database,
            "Name",
            PropertyKind::Title,
            None,
            false,
            None,
        )?;
        crate::db::database_views::insert_view(
            &tx,
            &database.workspace_id,
            &database.id,
            "Table",
            "table",
        )?;
        tx.commit()?;
        Ok(database)
    })
}

/// The built-in References database of a workspace. Workspaces get theirs when they are
/// created; this also covers workspaces that came from a backup or an older version.
pub fn get_references_database(db: &Db, workspace_id: &str) -> Result<Database, AppError> {
    db.with_writer(|conn| references::ensure_references_database(conn, workspace_id))
}

pub fn get_database(db: &Db, id: &str) -> Result<Database, AppError> {
    db.with_reader(|conn| fetch_database(conn, id))
}

pub fn list_databases(db: &Db, workspace_id: &str) -> Result<Vec<Database>, AppError> {
    db.with_reader(|conn| {
        let mut stmt = conn.prepare(&format!(
            "SELECT {DATABASE_COLUMNS} FROM database \
             WHERE workspace_id = ?1 AND deleted_at IS NULL                AND id NOT LIKE 'db-canvas-selection-%' ORDER BY is_builtin DESC, name"
        ))?;
        let rows = stmt.query_map(params![workspace_id], database_from_row)?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    })
}

pub fn update_database(
    db: &Db,
    id: &str,
    input: UpdateDatabaseInput,
) -> Result<Database, AppError> {
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let existing = fetch_database(&tx, id)?;
        let name = match &input.name {
            Some(n) => clean_name(n, "The database name")?,
            None => existing.name.clone(),
        };
        tx.execute(
            r#"UPDATE database SET name = ?1, description = ?2, icon = ?3, cover_url = ?4,
                   updated_at = ?5, hlc = ?6
               WHERE id = ?7"#,
            params![
                name,
                input.description.or(existing.description),
                input.icon.or(existing.icon),
                input.cover_url.or(existing.cover_url),
                now_rfc3339(),
                generate_hlc(NODE_ID),
                id
            ],
        )?;
        let updated = fetch_database(&tx, id)?;
        tx.commit()?;
        Ok(updated)
    })
}

/// Soft-deletes a database. Built-in databases cannot be deleted.
pub fn delete_database(db: &Db, id: &str) -> Result<(), AppError> {
    db.with_writer(|conn| {
        let existing = fetch_database(conn, id)?;
        if existing.is_builtin {
            return Err(AppError::Validation(
                "Built-in databases cannot be deleted.".to_string(),
            ));
        }
        let now = now_rfc3339();
        conn.execute(
            "UPDATE database SET deleted_at = ?1, updated_at = ?1, hlc = ?2 WHERE id = ?3",
            params![now, generate_hlc(NODE_ID), id],
        )?;
        Ok(())
    })
}

pub fn list_properties(db: &Db, database_id: &str) -> Result<Vec<Property>, AppError> {
    db.with_reader(|conn| {
        let database = fetch_database(conn, database_id)?;
        let mut properties = load_properties(conn, database_id)?;
        if let Some(provider) = builtin_providers().iter().find(|p| p.handles(&database)) {
            provider.decorate_properties(conn, &database, &mut properties)?;
        }
        Ok(properties)
    })
}

pub fn create_property(db: &Db, input: CreatePropertyInput) -> Result<Property, AppError> {
    let name = clean_name(&input.name, "The property name")?;
    let kind = PropertyKind::parse(&input.property_type)?;
    if matches!(kind, PropertyKind::Relation | PropertyKind::Rollup) {
        return Err(AppError::Validation(format!(
            "Create {} properties with the dedicated {} option, which asks for what they link to.",
            kind.as_str(),
            kind.as_str()
        )));
    }
    if kind == PropertyKind::Title {
        return Err(AppError::Validation(
            "A database has exactly one title property, and it already exists.".to_string(),
        ));
    }
    let config = normalize_config(kind, input.config.as_deref())?;
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let database = fetch_database(&tx, &input.database_id)?;
        references::check_new_property_kind(&database, kind)?;
        ensure_unique_name(&tx, &database.id, &name, None)?;
        let created = insert_property(
            &tx,
            &database,
            &name,
            kind,
            config,
            false,
            input.description,
        )?;
        if kind == PropertyKind::Formula {
            let properties = load_properties(&tx, &database.id)?;
            validate_formula(&properties, &created.id)?;
        }
        tx.commit()?;
        Ok(created)
    })
}

pub(crate) fn ensure_unique_name(
    conn: &Connection,
    database_id: &str,
    name: &str,
    except_id: Option<&str>,
) -> Result<(), AppError> {
    let taken: bool = conn
        .prepare(
            "SELECT 1 FROM property WHERE database_id = ?1 AND deleted_at IS NULL \
             AND lower(name) = lower(?2) AND id != ?3",
        )?
        .exists(params![database_id, name, except_id.unwrap_or("")])?;
    if taken {
        return Err(AppError::Validation(format!(
            "This database already has a property named '{name}'. Choose a different name."
        )));
    }
    Ok(())
}

pub fn update_property(
    db: &Db,
    property_id: &str,
    input: UpdatePropertyInput,
) -> Result<Property, AppError> {
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let existing: Property = tx
            .query_row(
                &format!(
                    "SELECT {PROPERTY_COLUMNS} FROM property WHERE id = ?1 AND deleted_at IS NULL"
                ),
                params![property_id],
                property_from_row,
            )
            .optional()?
            .ok_or_else(|| not_found("property", property_id))?;
        let kind = PropertyKind::parse(&existing.property_type)?;

        if matches!(kind, PropertyKind::Relation | PropertyKind::Rollup) && input.config.is_some() {
            return Err(AppError::Validation(format!(
                "The settings of a {} property cannot be changed. Create a new property instead.",
                kind.as_str()
            )));
        }
        if existing.is_system && (input.name.is_some() || input.config.is_some()) {
            return Err(AppError::Validation(
                "Built-in properties cannot be renamed or reconfigured.".to_string(),
            ));
        }
        let name = match &input.name {
            Some(n) => {
                let cleaned = clean_name(n, "The property name")?;
                ensure_unique_name(&tx, &existing.database_id, &cleaned, Some(property_id))?;
                cleaned
            }
            None => existing.name.clone(),
        };
        let config = match &input.config {
            Some(c) => normalize_config(kind, Some(c))?,
            None => existing.config.clone(),
        };
        tx.execute(
            r#"UPDATE property SET name = ?1, config = ?2, description = ?3, position = ?4,
                   updated_at = ?5, hlc = ?6
               WHERE id = ?7"#,
            params![
                name,
                config,
                input.description.or(existing.description),
                input.position.unwrap_or(existing.position),
                now_rfc3339(),
                generate_hlc(NODE_ID),
                property_id
            ],
        )?;
        if name != existing.name {
            // Formulas refer to properties by name, so keep them pointing at the renamed one.
            let siblings = load_properties(&tx, &existing.database_id)?;
            for (id, new_config) in rewrite_references(&siblings, &existing.name, &name) {
                tx.execute(
                    "UPDATE property SET config = ?1, updated_at = ?2, hlc = ?3 WHERE id = ?4",
                    params![new_config, now_rfc3339(), generate_hlc(NODE_ID), id],
                )?;
            }
        }
        let updated = tx.query_row(
            &format!("SELECT {PROPERTY_COLUMNS} FROM property WHERE id = ?1"),
            params![property_id],
            property_from_row,
        )?;
        if kind == PropertyKind::Formula && input.config.is_some() {
            let properties = load_properties(&tx, &existing.database_id)?;
            validate_formula(&properties, property_id)?;
        }
        tx.commit()?;
        Ok(updated)
    })
}

/// Soft-deletes a property. Cell values stay in the rows so nothing is lost.
pub fn delete_property(db: &Db, property_id: &str) -> Result<(), AppError> {
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let existing: Property = tx
            .query_row(
                &format!(
                    "SELECT {PROPERTY_COLUMNS} FROM property WHERE id = ?1 AND deleted_at IS NULL"
                ),
                params![property_id],
                property_from_row,
            )
            .optional()?
            .ok_or_else(|| not_found("property", property_id))?;
        if existing.is_system {
            return Err(AppError::Validation(
                "Built-in properties cannot be deleted.".to_string(),
            ));
        }
        if existing.property_type == "title" {
            return Err(AppError::Validation(
                "The title property cannot be deleted.".to_string(),
            ));
        }
        let now = now_rfc3339();
        tx.execute(
            "UPDATE property SET deleted_at = ?1, updated_at = ?1, hlc = ?2 WHERE id = ?3",
            params![now, generate_hlc(NODE_ID), property_id],
        )?;
        // A two-way relation loses its other side: the mirror keeps its links as a one-way
        // relation. Rollups that read this property can no longer be calculated, so their
        // cached values go.
        tx.execute(
            "UPDATE property_relation_config SET is_two_way = 0, two_way_property_id = NULL \
             WHERE two_way_property_id = ?1",
            params![property_id],
        )?;
        tx.execute(
            "DELETE FROM rollup_cache WHERE property_id = ?1 OR property_id IN \
               (SELECT property_id FROM property_rollup_config \
                WHERE relation_property_id = ?1 OR target_property_id = ?1)",
            params![property_id],
        )?;
        tx.commit()?;
        Ok(())
    })
}

/// Ordinary cells, and the relation entries (property and linked row ids) split from them.
type SplitValues = (Map<String, Value>, Vec<(Property, Vec<String>)>);

/// Separates relation entries (lists of row ids, stored as links) from ordinary cells.
fn split_relation_values(
    properties: &[Property],
    values: &Map<String, Value>,
) -> Result<SplitValues, AppError> {
    let mut cells = Map::new();
    let mut relations = Vec::new();
    for (property_id, value) in values {
        let relation = properties
            .iter()
            .find(|p| &p.id == property_id && p.property_type == "relation");
        let Some(property) = relation else {
            cells.insert(property_id.clone(), value.clone());
            continue;
        };
        let ids = match value {
            Value::Null => Vec::new(),
            Value::Array(items) => items
                .iter()
                .map(|i| i.as_str().map(str::to_string))
                .collect::<Option<Vec<_>>>()
                .ok_or_else(|| {
                    AppError::Validation(format!("'{}' must be a list of row ids.", property.name))
                })?,
            _ => {
                return Err(AppError::Validation(format!(
                    "'{}' must be a list of row ids.",
                    property.name
                )))
            }
        };
        relations.push((property.clone(), ids));
    }
    Ok((cells, relations))
}

/// Checks cells against their properties. Unknown property ids are rejected, `null` clears.
pub(crate) fn validate_values(
    conn: &Connection,
    workspace_id: &str,
    properties: &[Property],
    values: &Map<String, Value>,
) -> Result<Map<String, Value>, AppError> {
    let mut out = Map::new();
    for (property_id, value) in values {
        let property = properties
            .iter()
            .find(|p| &p.id == property_id)
            .ok_or_else(|| not_found("property", property_id))?;
        let kind = PropertyKind::parse(&property.property_type)?;
        let normalized = normalize_cell(kind, property.config.as_deref(), &property.name, value)?;
        if kind == PropertyKind::Citation {
            if let Value::String(reference_id) = &normalized {
                let exists: bool = conn
                    .prepare(
                        "SELECT 1 FROM reference WHERE id = ?1 AND workspace_id = ?2 \
                         AND deleted_at IS NULL",
                    )?
                    .exists(params![reference_id, workspace_id])?;
                if !exists {
                    return Err(AppError::Validation(format!(
                        "'{}' points to a reference that does not exist.",
                        property.name
                    )));
                }
            }
        }
        out.insert(property_id.clone(), normalized);
    }
    Ok(out)
}

fn next_auto_id(conn: &Connection, database_id: &str, property_id: &str) -> Result<i64, AppError> {
    let path = format!("$.\"{property_id}\"");
    let current: i64 = conn.query_row(
        "SELECT COALESCE(MAX(json_extract(values_json, ?2)), 0) FROM row WHERE database_id = ?1",
        params![database_id, path],
        |r| r.get(0),
    )?;
    Ok(current + 1)
}

pub fn create_row(db: &Db, input: CreateRowInput) -> Result<DatabaseRow, AppError> {
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let database = fetch_database(&tx, &input.database_id)?;
        if references::is_references_database(&database) {
            let row = references::create_row(&tx, &database, &input.values.unwrap_or_default())?;
            tx.commit()?;
            return Ok(row);
        }
        let properties = load_properties(&tx, &database.id)?;
        let supplied = input.values.unwrap_or_default();
        let (cells, relations) = split_relation_values(&properties, &supplied)?;
        let mut values = validate_values(&tx, &database.workspace_id, &properties, &cells)?;

        for property in &properties {
            if property.property_type == "id" {
                let next = next_auto_id(&tx, &database.id, &property.id)?;
                values.insert(property.id.clone(), Value::from(next));
            }
        }

        let id = generate_uuidv7();
        let now = now_rfc3339();
        tx.execute(
            r#"INSERT INTO row (id, workspace_id, database_id, values_json, created_at,
                   updated_at, hlc)
               VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6)"#,
            params![
                id,
                database.workspace_id,
                database.id,
                Value::Object(values).to_string(),
                now,
                generate_hlc(NODE_ID)
            ],
        )?;
        let row = tx.query_row(
            &format!("SELECT {ROW_COLUMNS} FROM row WHERE id = ?1"),
            params![id],
            row_from_row,
        )?;
        for (property, targets) in &relations {
            apply_relation(&tx, property, &row, targets)?;
        }
        tx.commit()?;
        Ok(row)
    })
}

pub fn get_row(db: &Db, row_id: &str) -> Result<DatabaseRow, AppError> {
    db.with_reader(|conn| {
        if let Some(database) = references::database_of_reference(conn, row_id)? {
            return references::get_row(conn, &database, row_id);
        }
        fetch_row(conn, row_id)
    })
}

pub(crate) fn fetch_row(conn: &Connection, row_id: &str) -> Result<DatabaseRow, AppError> {
    conn.query_row(
        &format!("SELECT {ROW_COLUMNS} FROM row WHERE id = ?1 AND deleted_at IS NULL"),
        params![row_id],
        row_from_row,
    )
    .optional()?
    .ok_or_else(|| not_found("row", row_id))
}

pub fn update_row(db: &Db, row_id: &str, input: UpdateRowInput) -> Result<DatabaseRow, AppError> {
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        if let Some(database) = references::database_of_reference(&tx, row_id)? {
            let row = references::update_row(&tx, &database, row_id, &input.values)?;
            tx.commit()?;
            return Ok(row);
        }
        let existing = fetch_row(&tx, row_id)?;
        let properties = load_properties(&tx, &existing.database_id)?;
        let (cells, relations) = split_relation_values(&properties, &input.values)?;
        let changes = validate_values(&tx, &existing.workspace_id, &properties, &cells)?;
        let changed_ids: Vec<String> = changes.keys().cloned().collect();

        let mut current: Map<String, Value> = serde_json::from_str(&existing.values_json)
            .map_err(|_| AppError::Internal("A row holds unreadable values.".to_string()))?;
        for (property_id, value) in changes {
            if value.is_null() {
                current.remove(&property_id);
            } else {
                current.insert(property_id, value);
            }
        }
        tx.execute(
            "UPDATE row SET values_json = ?1, updated_at = ?2, hlc = ?3 WHERE id = ?4",
            params![
                Value::Object(current).to_string(),
                now_rfc3339(),
                generate_hlc(NODE_ID),
                row_id
            ],
        )?;
        // Only the rollups of rows linking to this one, and only those reading a property that
        // changed, are dropped from the cache.
        invalidate_rollups_for_row(&tx, row_id, Some(&changed_ids))?;
        let updated = fetch_row(&tx, row_id)?;
        sync_row_page_title(&tx, &properties, &updated, &changed_ids)?;
        for (property, targets) in &relations {
            apply_relation(&tx, property, &updated, targets)?;
        }
        tx.commit()?;
        Ok(updated)
    })
}

/// Keeps the title of a row's page equal to the row's title cell.
fn sync_row_page_title(
    conn: &Connection,
    properties: &[Property],
    row: &DatabaseRow,
    changed: &[String],
) -> Result<(), AppError> {
    let (Some(page_id), Some(title)) = (
        &row.page_id,
        properties.iter().find(|p| p.property_type == "title"),
    ) else {
        return Ok(());
    };
    if !changed.contains(&title.id) {
        return Ok(());
    }
    let text = serde_json::from_str::<Value>(&row.values_json)
        .ok()
        .and_then(|v| v.get(&title.id)?.as_str().map(str::to_string))
        .filter(|t| !t.trim().is_empty())
        .unwrap_or_else(|| "Untitled".to_string());
    conn.execute(
        "UPDATE page SET title = ?1, updated_at = ?2, hlc = ?3 WHERE id = ?4",
        params![text, now_rfc3339(), generate_hlc(NODE_ID), page_id],
    )?;
    Ok(())
}

/// Soft-deletes a row. Links to it stay recorded but are ignored while it is deleted.
pub fn delete_row(db: &Db, row_id: &str) -> Result<(), AppError> {
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        if references::database_of_reference(&tx, row_id)?.is_some() {
            references::delete_row(&tx, row_id)?;
            tx.commit()?;
            return Ok(());
        }
        fetch_row(&tx, row_id)?;
        let now = now_rfc3339();
        tx.execute(
            "UPDATE row SET deleted_at = ?1, updated_at = ?1, hlc = ?2 WHERE id = ?3",
            params![now, generate_hlc(NODE_ID), row_id],
        )?;
        invalidate_rollups_for_row(&tx, row_id, None)?;
        tx.commit()?;
        Ok(())
    })
}
