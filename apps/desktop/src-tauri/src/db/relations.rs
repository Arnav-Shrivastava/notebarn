// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Relations between database rows, and the rollup-cache invalidation they drive.
//!
//! A relation links rows of one database to rows of another (or the same) database. The links
//! live in `row_relation`, indexed in both directions. A two-way relation owns a mirror
//! property on the target database; both sides are written in one transaction so they can
//! never disagree.

use crate::db::databases::{
    clean_name, ensure_unique_name, fetch_database, fetch_property, fetch_row, insert_property,
    NODE_ID,
};
use crate::db::property_types::PropertyKind;
use crate::db::Db;
use crate::error::AppError;
use crate::models::{
    generate_hlc, generate_uuidv7, now_rfc3339, CreateRelationPropertyInput, DatabaseRow, Property,
};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};

pub(crate) const MAX_LINKS_PER_CELL: usize = 5_000;

pub(crate) struct RelationConfig {
    pub target_database_id: String,
    pub two_way_property_id: Option<String>,
}

pub(crate) fn relation_config(
    conn: &Connection,
    property_id: &str,
) -> Result<Option<RelationConfig>, AppError> {
    Ok(conn
        .query_row(
            "SELECT target_database_id, is_two_way, two_way_property_id \
             FROM property_relation_config WHERE property_id = ?1",
            params![property_id],
            |r| {
                let two_way: bool = r.get(1)?;
                Ok(RelationConfig {
                    target_database_id: r.get(0)?,
                    two_way_property_id: if two_way { r.get(2)? } else { None },
                })
            },
        )
        .optional()?)
}

fn mirrored_settings(target_database_id: &str, two_way_property_id: Option<&str>) -> String {
    json!({
        "targetDatabaseId": target_database_id,
        "isTwoWay": two_way_property_id.is_some(),
        "twoWayPropertyId": two_way_property_id,
    })
    .to_string()
}

/// Creates a relation property, and its mirror on the target database for two-way relations.
pub fn create_relation_property(
    db: &Db,
    input: CreateRelationPropertyInput,
) -> Result<Property, AppError> {
    let name = clean_name(&input.name, "The property name")?;
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let source = fetch_database(&tx, &input.database_id)?;
        let target = fetch_database(&tx, &input.target_database_id)?;
        if source.workspace_id != target.workspace_id {
            return Err(AppError::Validation(
                "A relation can only link databases in the same workspace.".to_string(),
            ));
        }
        ensure_unique_name(&tx, &source.id, &name, None)?;
        let now = now_rfc3339();

        let primary = insert_property(
            &tx,
            &source,
            &name,
            PropertyKind::Relation,
            Some(mirrored_settings(&target.id, None)),
            false,
            input.description,
        )?;
        tx.execute(
            "INSERT INTO property_relation_config \
             (id, property_id, target_database_id, is_two_way, created_at, hlc) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                generate_uuidv7(),
                primary.id,
                target.id,
                input.two_way,
                now,
                generate_hlc(NODE_ID)
            ],
        )?;

        if input.two_way {
            let mirror_name = match &input.two_way_name {
                Some(n) => clean_name(n, "The name of the linked property")?,
                None => source.name.clone(),
            };
            ensure_unique_name(&tx, &target.id, &mirror_name, None).map_err(|_| {
                AppError::Validation(format!(
                    "The target database already has a property named '{mirror_name}'. \
                     Give the linked property a different name."
                ))
            })?;
            let mirror = insert_property(
                &tx,
                &target,
                &mirror_name,
                PropertyKind::Relation,
                Some(mirrored_settings(&source.id, Some(&primary.id))),
                false,
                None,
            )?;
            tx.execute(
                "INSERT INTO property_relation_config \
                 (id, property_id, target_database_id, is_two_way, two_way_property_id, \
                  created_at, hlc) VALUES (?1, ?2, ?3, 1, ?4, ?5, ?6)",
                params![
                    generate_uuidv7(),
                    mirror.id,
                    source.id,
                    primary.id,
                    now,
                    generate_hlc(NODE_ID)
                ],
            )?;
            tx.execute(
                "UPDATE property_relation_config SET is_two_way = 1, two_way_property_id = ?1 \
                 WHERE property_id = ?2",
                params![mirror.id, primary.id],
            )?;
            tx.execute(
                "UPDATE property SET config = ?1 WHERE id = ?2",
                params![mirrored_settings(&target.id, Some(&mirror.id)), primary.id],
            )?;
        }
        let created = fetch_property(&tx, &primary.id)?;
        tx.commit()?;
        Ok(created)
    })
}

fn link(
    conn: &Connection,
    workspace_id: &str,
    property_id: &str,
    source: &str,
    target: &str,
) -> Result<(), AppError> {
    let now = now_rfc3339();
    let revived = conn.execute(
        "UPDATE row_relation SET deleted_at = NULL, updated_at = ?1, hlc = ?2 \
         WHERE property_id = ?3 AND source_row_id = ?4 AND target_row_id = ?5",
        params![now, generate_hlc(NODE_ID), property_id, source, target],
    )?;
    if revived == 0 {
        conn.execute(
            "INSERT INTO row_relation \
             (id, workspace_id, property_id, source_row_id, target_row_id, created_at, \
              updated_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6, ?7)",
            params![
                generate_uuidv7(),
                workspace_id,
                property_id,
                source,
                target,
                now,
                generate_hlc(NODE_ID)
            ],
        )?;
    }
    Ok(())
}

fn unlink(
    conn: &Connection,
    property_id: &str,
    source: &str,
    target: &str,
) -> Result<(), AppError> {
    let now = now_rfc3339();
    conn.execute(
        "UPDATE row_relation SET deleted_at = ?1, updated_at = ?1, hlc = ?2 \
         WHERE property_id = ?3 AND source_row_id = ?4 AND target_row_id = ?5 \
         AND deleted_at IS NULL",
        params![now, generate_hlc(NODE_ID), property_id, source, target],
    )?;
    Ok(())
}

/// Drops cached rollups of the given rows that follow `relation_property_id`.
pub(crate) fn invalidate_rollups_for_sources(
    conn: &Connection,
    relation_property_id: &str,
    source_row_ids: &[String],
) -> Result<usize, AppError> {
    if source_row_ids.is_empty() {
        return Ok(0);
    }
    Ok(conn.execute(
        "DELETE FROM rollup_cache WHERE property_id IN \
           (SELECT property_id FROM property_rollup_config WHERE relation_property_id = ?1) \
         AND row_id IN (SELECT value FROM json_each(?2))",
        params![relation_property_id, json!(source_row_ids).to_string()],
    )?)
}

/// Drops cached rollups that read `row_id`: those of the rows linking to it. With `changed`,
/// only rollups over one of those properties are dropped; without it, all of them.
pub(crate) fn invalidate_rollups_for_row(
    conn: &Connection,
    row_id: &str,
    changed: Option<&[String]>,
) -> Result<usize, AppError> {
    let changed_json = changed.map(|c| json!(c).to_string());
    Ok(conn.execute(
        "DELETE FROM rollup_cache WHERE (property_id, row_id) IN ( \
           SELECT c.property_id, rr.source_row_id \
           FROM property_rollup_config c \
           JOIN row_relation rr ON rr.property_id = c.relation_property_id \
             AND rr.target_row_id = ?1 AND rr.deleted_at IS NULL \
           WHERE ?2 IS NULL \
              OR c.target_property_id IN (SELECT value FROM json_each(?2)) \
              OR c.target_property_id IN \
                 (SELECT id FROM property WHERE property_type = 'last_edited_time'))",
        params![row_id, changed_json],
    )?)
}

/// Replaces the rows a row is linked to through `property`, on both sides for two-way
/// relations, and drops the rollups that depended on the old links. Runs inside the caller's
/// transaction.
pub(crate) fn apply_relation(
    conn: &Connection,
    property: &Property,
    row: &DatabaseRow,
    targets: &[String],
) -> Result<(), AppError> {
    let config = relation_config(conn, &property.id)?.ok_or_else(|| {
        AppError::Internal(format!("Relation '{}' has no settings.", property.name))
    })?;
    if targets.len() > MAX_LINKS_PER_CELL {
        return Err(AppError::Validation(format!(
            "A row can link to at most {MAX_LINKS_PER_CELL} other rows through one property."
        )));
    }
    let mut wanted: Vec<String> = Vec::with_capacity(targets.len());
    let mut seen = HashSet::new();
    for target in targets {
        if seen.insert(target.as_str()) {
            wanted.push(target.clone());
        }
    }

    let live_targets: HashSet<String> = {
        let mut stmt = conn.prepare(
            "SELECT id FROM row WHERE database_id = ?1 AND deleted_at IS NULL \
             AND id IN (SELECT value FROM json_each(?2))",
        )?;
        let rows = stmt.query_map(
            params![config.target_database_id, json!(wanted).to_string()],
            |r| r.get::<_, String>(0),
        )?;
        rows.collect::<Result<_, _>>()?
    };
    if live_targets.len() != wanted.len() {
        return Err(AppError::Validation(format!(
            "'{}' can only link to rows of its target database, and each linked row must still exist.",
            property.name
        )));
    }

    let current: HashSet<String> = {
        let mut stmt = conn.prepare(
            "SELECT target_row_id FROM row_relation \
             WHERE property_id = ?1 AND source_row_id = ?2 AND deleted_at IS NULL",
        )?;
        let rows = stmt.query_map(params![property.id, row.id], |r| r.get::<_, String>(0))?;
        rows.collect::<Result<_, _>>()?
    };
    let wanted_set: HashSet<&String> = wanted.iter().collect();
    let to_add: Vec<&String> = wanted.iter().filter(|t| !current.contains(*t)).collect();
    let to_remove: Vec<&String> = current.iter().filter(|t| !wanted_set.contains(t)).collect();

    for target in &to_add {
        link(conn, &row.workspace_id, &property.id, &row.id, target)?;
        if let Some(mirror) = &config.two_way_property_id {
            link(conn, &row.workspace_id, mirror, target, &row.id)?;
        }
    }
    for target in &to_remove {
        unlink(conn, &property.id, &row.id, target)?;
        if let Some(mirror) = &config.two_way_property_id {
            unlink(conn, mirror, target, &row.id)?;
        }
    }

    if !to_add.is_empty() || !to_remove.is_empty() {
        invalidate_rollups_for_sources(conn, &property.id, std::slice::from_ref(&row.id))?;
        if let Some(mirror) = &config.two_way_property_id {
            let touched: Vec<String> = to_add
                .iter()
                .chain(to_remove.iter())
                .map(|t| (*t).clone())
                .collect();
            invalidate_rollups_for_sources(conn, mirror, &touched)?;
        }
    }
    Ok(())
}

/// Replaces the rows a row links to through one relation property.
pub fn set_row_relation(
    db: &Db,
    row_id: &str,
    property_id: &str,
    target_row_ids: Vec<String>,
) -> Result<DatabaseRow, AppError> {
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let row = fetch_row(&tx, row_id)?;
        let property = fetch_property(&tx, property_id)?;
        if property.property_type != "relation" || property.database_id != row.database_id {
            return Err(AppError::Validation(
                "That property is not a relation of this row's database.".to_string(),
            ));
        }
        apply_relation(&tx, &property, &row, &target_row_ids)?;
        let mut rows = [fetch_row(&tx, row_id)?];
        let relation_properties = [property];
        attach_relation_ids(&tx, &relation_properties, &mut rows)?;
        tx.commit()?;
        let [row] = rows;
        Ok(row)
    })
}

/// Links of the given rows through the given relation properties, in the order they were made.
/// Links to deleted rows are left out.
pub(crate) fn load_relation_ids(
    conn: &Connection,
    property_ids: &[String],
    row_ids: &[String],
) -> Result<HashMap<(String, String), Vec<String>>, AppError> {
    let mut out: HashMap<(String, String), Vec<String>> = HashMap::new();
    if property_ids.is_empty() || row_ids.is_empty() {
        return Ok(out);
    }
    let mut stmt = conn.prepare(
        "SELECT rr.property_id, rr.source_row_id, rr.target_row_id \
         FROM row_relation rr \
         JOIN row t ON t.id = rr.target_row_id AND t.deleted_at IS NULL \
         WHERE rr.deleted_at IS NULL \
           AND rr.property_id IN (SELECT value FROM json_each(?1)) \
           AND rr.source_row_id IN (SELECT value FROM json_each(?2)) \
         ORDER BY rr.created_at, rr.id",
    )?;
    let rows = stmt.query_map(
        params![json!(property_ids).to_string(), json!(row_ids).to_string()],
        |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        },
    )?;
    for item in rows {
        let (property, source, target) = item?;
        out.entry((property, source)).or_default().push(target);
    }
    Ok(out)
}

/// Writes the links of each relation property into the rows' `values_json` as lists of row ids,
/// so callers see every property of a row in one place. Links are never stored in the cells.
pub(crate) fn attach_relation_ids(
    conn: &Connection,
    properties: &[Property],
    rows: &mut [DatabaseRow],
) -> Result<(), AppError> {
    let relation_ids: Vec<String> = properties
        .iter()
        .filter(|p| p.property_type == "relation")
        .map(|p| p.id.clone())
        .collect();
    if relation_ids.is_empty() || rows.is_empty() {
        return Ok(());
    }
    let row_ids: Vec<String> = rows.iter().map(|r| r.id.clone()).collect();
    let links = load_relation_ids(conn, &relation_ids, &row_ids)?;
    for row in rows {
        let mut values = match serde_json::from_str::<Value>(&row.values_json) {
            Ok(Value::Object(map)) => map,
            _ => Map::new(),
        };
        for property_id in &relation_ids {
            let ids = links
                .get(&(property_id.clone(), row.id.clone()))
                .cloned()
                .unwrap_or_default();
            values.insert(property_id.clone(), json!(ids));
        }
        row.values_json = Value::Object(values).to_string();
    }
    Ok(())
}
