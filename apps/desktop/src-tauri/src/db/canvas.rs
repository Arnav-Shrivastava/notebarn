// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Canvas storage: canvases, their items and connectors, card text, source status and the
//! nested-canvas rules. See `docs/canvas-model.md`.
//!
//! Rules this module keeps:
//! * Every write is row-level and carries a new HLC per row. Batch writes are one transaction.
//! * Deleting is a soft delete. Nothing is removed for good except by a purge from the Trash.
//! * A source (reference, annotation, page, database, canvas, blob) is never a foreign key of an
//!   item: deleting, trashing or purging a source never changes or removes a canvas item. The
//!   item's status is computed on read.

use crate::db::Db;
use crate::error::AppError;
use crate::fractional_index::{FractionalIndex, START_KEY};
use crate::models::canvas::{
    CANVAS_COLORS, CANVAS_ITEM_TYPES, CANVAS_SECTION_LAYOUTS, CANVAS_SHAPES, CANVAS_SOURCE_TYPES,
    CANVAS_TEXT_SIZES, CONNECTOR_ARROWS, CONNECTOR_LINE_STYLES, CONNECTOR_ROUTES, CONNECTOR_SIDES,
    TEXT_PREVIEW_MAX_CHARS,
};
use crate::models::{
    generate_hlc, generate_uuidv7, now_rfc3339, ApplyCanvasChangesInput, ApplyCanvasChangesResult,
    Canvas, CanvasConnector, CanvasConnectorPatch, CanvasContents, CanvasFromCollection,
    CanvasFromCollectionInput, CanvasItem, CanvasItemPatch, CanvasItemSignals,
    CanvasItemSourceState, CanvasItemYjsDocResponse, CanvasPlacementCheck,
    CompactCanvasItemYjsUpdatesInput, CreateCanvasConnectorsInput, CreateCanvasInput,
    CreateCanvasItemsInput, GraphData, GraphEdge, GraphNode, NewCanvasConnector, NewCanvasItem,
    SaveCanvasItemYjsUpdateInput, SourceStatus, StoreCanvasImageInput, StoredCanvasImage,
    TrashedCanvas, TrashedCanvasItems, UpdateCanvasInput,
};
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde_json::{Map, Value};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

const NODE_ID: &str = "node0";

const CANVAS_COLUMNS: &str = "id, workspace_id, name, description, viewport, icon, order_key, \
     settings, created_at, updated_at, deleted_at, hlc";

const ITEM_COLUMNS: &str = "id, workspace_id, canvas_id, item_type, source_id, source_type, \
     source_snapshot, x, y, width, height, content, style, order_key, parent_item_id, group_id, \
     is_locked, text_preview, created_at, updated_at, deleted_at, hlc";

const CONNECTOR_COLUMNS: &str = "id, workspace_id, canvas_id, from_item_id, to_item_id, \
     from_side, to_side, route, label, arrow_start, arrow_end, line_style, color, created_at, \
     updated_at, deleted_at, hlc";

fn map_canvas(row: &Row) -> rusqlite::Result<Canvas> {
    Ok(Canvas {
        id: row.get(0)?,
        workspace_id: row.get(1)?,
        name: row.get(2)?,
        description: row.get(3)?,
        viewport: row.get(4)?,
        icon: row.get(5)?,
        order_key: row.get(6)?,
        settings: row.get(7)?,
        created_at: row.get(8)?,
        updated_at: row.get(9)?,
        deleted_at: row.get(10)?,
        hlc: row.get(11)?,
    })
}

fn map_item(row: &Row) -> rusqlite::Result<CanvasItem> {
    Ok(CanvasItem {
        id: row.get(0)?,
        workspace_id: row.get(1)?,
        canvas_id: row.get(2)?,
        item_type: row.get(3)?,
        source_id: row.get(4)?,
        source_type: row.get(5)?,
        source_snapshot: row.get(6)?,
        x: row.get(7)?,
        y: row.get(8)?,
        width: row.get(9)?,
        height: row.get(10)?,
        content: row.get(11)?,
        style: row.get(12)?,
        order_key: row.get(13)?,
        parent_item_id: row.get(14)?,
        group_id: row.get(15)?,
        is_locked: row.get::<_, i64>(16)? != 0,
        text_preview: row.get(17)?,
        created_at: row.get(18)?,
        updated_at: row.get(19)?,
        deleted_at: row.get(20)?,
        hlc: row.get(21)?,
    })
}

fn map_connector(row: &Row) -> rusqlite::Result<CanvasConnector> {
    Ok(CanvasConnector {
        id: row.get(0)?,
        workspace_id: row.get(1)?,
        canvas_id: row.get(2)?,
        from_item_id: row.get(3)?,
        to_item_id: row.get(4)?,
        from_side: row.get(5)?,
        to_side: row.get(6)?,
        route: row.get(7)?,
        label: row.get(8)?,
        arrow_start: row.get(9)?,
        arrow_end: row.get(10)?,
        line_style: row.get(11)?,
        color: row.get(12)?,
        created_at: row.get(13)?,
        updated_at: row.get(14)?,
        deleted_at: row.get(15)?,
        hlc: row.get(16)?,
    })
}

fn not_found(entity: &'static str, id: &str) -> AppError {
    AppError::NotFound {
        entity,
        id: id.to_string(),
    }
}

fn invalid(msg: impl Into<String>) -> AppError {
    AppError::Validation(msg.into())
}

/// An empty string means "clear"; `None` means "leave as is".
fn patch_nullable(input: Option<String>, existing: Option<String>) -> Option<String> {
    match input {
        Some(v) if v.is_empty() => None,
        Some(v) => Some(v),
        None => existing,
    }
}

// --- Validation -------------------------------------------------------------------------------

fn one_of(value: &str, allowed: &[&str], what: &str) -> Result<(), AppError> {
    if allowed.contains(&value) {
        Ok(())
    } else {
        Err(invalid(format!(
            "'{value}' is not a valid {what}. Choose one of: {}.",
            allowed.join(", ")
        )))
    }
}

pub fn validate_item_type(item_type: &str) -> Result<(), AppError> {
    if CANVAS_ITEM_TYPES.contains(&item_type) {
        Ok(())
    } else {
        Err(invalid(format!(
            "Unknown canvas item type '{item_type}'. Choose one of: {}.",
            CANVAS_ITEM_TYPES.join(", ")
        )))
    }
}

/// The source type an item type must link to, if it links to one.
pub fn required_source_type(item_type: &str) -> Option<&'static str> {
    match item_type {
        "note" => Some("page"),
        "reference" => Some("reference"),
        "highlight" => Some("annotation"),
        "image" => Some("blob"),
        "database_view" => Some("database"),
        "canvas" => Some("canvas"),
        _ => None,
    }
}

fn validate_source(
    item_type: &str,
    source_type: Option<&str>,
    source_id: Option<&str>,
) -> Result<(), AppError> {
    if let Some(st) = source_type {
        if !CANVAS_SOURCE_TYPES.contains(&st) {
            return Err(invalid(format!(
                "Unknown source type '{st}'. Choose one of: {}.",
                CANVAS_SOURCE_TYPES.join(", ")
            )));
        }
    }
    let has_id = source_id.is_some_and(|s| !s.trim().is_empty());
    if source_type.is_some() != has_id {
        return Err(invalid(
            "A source needs both a type and an id, or neither.".to_string(),
        ));
    }
    match required_source_type(item_type) {
        Some(expected) => {
            if source_type != Some(expected) {
                return Err(invalid(format!(
                    "A {item_type} item must link to a {expected}."
                )));
            }
        }
        None => {
            // A card can carry the annotation it was made from (an area capture); other
            // canvas-native items have no source.
            let allowed = item_type == "card" && matches!(source_type, None | Some("annotation"));
            if !allowed && source_type.is_some() {
                return Err(invalid(format!(
                    "A {item_type} item cannot link to a source."
                )));
            }
        }
    }
    Ok(())
}

/// `style` is a JSON object whose keys depend on the item type. Unknown keys are refused so a
/// typo cannot be stored and silently ignored.
pub fn validate_style(item_type: &str, style: Option<&str>) -> Result<(), AppError> {
    let Some(raw) = style else {
        return Ok(());
    };
    let value: Value = serde_json::from_str(raw)
        .map_err(|_| invalid("The item style is not valid JSON.".to_string()))?;
    let Value::Object(map) = value else {
        return Err(invalid("The item style must be a JSON object.".to_string()));
    };
    for (key, v) in &map {
        let text = || {
            v.as_str()
                .ok_or_else(|| invalid(format!("Style '{key}' must be text.")))
        };
        match (item_type, key.as_str()) {
            (_, "color") => one_of(text()?, &CANVAS_COLORS, "colour")?,
            ("section", "collapsed") => {
                if !v.is_boolean() {
                    return Err(invalid("Style 'collapsed' must be true or false."));
                }
            }
            ("section", "layout") => one_of(text()?, &CANVAS_SECTION_LAYOUTS, "section layout")?,
            ("shape", "shape") => one_of(text()?, &CANVAS_SHAPES, "shape")?,
            ("text", "textSize") => one_of(text()?, &CANVAS_TEXT_SIZES, "text size")?,
            _ => {
                return Err(invalid(format!(
                    "A {item_type} item has no style setting called '{key}'."
                )))
            }
        }
    }
    Ok(())
}

fn validate_geometry(x: f64, y: f64, width: f64, height: f64) -> Result<(), AppError> {
    if !(x.is_finite() && y.is_finite() && width.is_finite() && height.is_finite()) {
        return Err(invalid("Item position and size must be numbers."));
    }
    if width <= 0.0 || height <= 0.0 {
        return Err(invalid("Item width and height must be greater than zero."));
    }
    Ok(())
}

fn validate_json_object(raw: &str, what: &str) -> Result<(), AppError> {
    match serde_json::from_str::<Value>(raw) {
        Ok(Value::Object(_)) => Ok(()),
        _ => Err(invalid(format!("The {what} must be a JSON object."))),
    }
}

pub fn validate_viewport(raw: &str) -> Result<(), AppError> {
    let value: Value =
        serde_json::from_str(raw).map_err(|_| invalid("The saved view is not valid JSON."))?;
    let num = |k: &str| {
        value
            .get(k)
            .and_then(Value::as_f64)
            .filter(|n| n.is_finite())
    };
    match (num("x"), num("y"), num("zoom")) {
        (Some(_), Some(_), Some(z)) if z > 0.0 => Ok(()),
        _ => Err(invalid(
            "The saved view needs numbers for x, y and a zoom above zero.",
        )),
    }
}

fn cap_preview(text: Option<String>) -> Option<String> {
    text.map(|t| {
        if t.chars().count() > TEXT_PREVIEW_MAX_CHARS {
            t.chars().take(TEXT_PREVIEW_MAX_CHARS).collect()
        } else {
            t
        }
    })
}

fn validate_connector_fields(
    from_side: &str,
    to_side: &str,
    route: &str,
    arrow_start: &str,
    arrow_end: &str,
    line_style: &str,
    color: Option<&str>,
) -> Result<(), AppError> {
    one_of(from_side, &CONNECTOR_SIDES, "connector side")?;
    one_of(to_side, &CONNECTOR_SIDES, "connector side")?;
    one_of(route, &CONNECTOR_ROUTES, "connector route")?;
    one_of(arrow_start, &CONNECTOR_ARROWS, "arrow end")?;
    one_of(arrow_end, &CONNECTOR_ARROWS, "arrow end")?;
    one_of(line_style, &CONNECTOR_LINE_STYLES, "line style")?;
    if let Some(c) = color {
        one_of(c, &CANVAS_COLORS, "colour")?;
    }
    Ok(())
}

// --- Canvases ---------------------------------------------------------------------------------

pub(crate) fn read_canvas(conn: &Connection, id: &str) -> Result<Canvas, AppError> {
    conn.query_row(
        &format!("SELECT {CANVAS_COLUMNS} FROM canvas WHERE id = ?1"),
        params![id],
        map_canvas,
    )
    .optional()?
    .ok_or_else(|| not_found("canvas", id))
}

pub fn create_canvas(db: &Db, input: CreateCanvasInput) -> Result<Canvas, AppError> {
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err(invalid("Give the canvas a name."));
    }
    let id = generate_uuidv7();
    let now = now_rfc3339();
    let hlc = generate_hlc(NODE_ID);
    db.with_writer(|conn| {
        let order_key = match input.order_key.filter(|k| !k.is_empty()) {
            Some(k) => k,
            None => {
                let last: Option<String> = conn
                    .query_row(
                        "SELECT order_key FROM canvas WHERE workspace_id = ?1 AND deleted_at IS NULL \
                         ORDER BY order_key DESC, id DESC LIMIT 1",
                        params![input.workspace_id],
                        |r| r.get(0),
                    )
                    .optional()?;
                match last {
                    Some(prev) => FractionalIndex::midpoint(Some(&prev), None),
                    None => START_KEY.to_string(),
                }
            }
        };
        conn.execute(
            "INSERT INTO canvas (id, workspace_id, name, description, viewport, icon, order_key, \
                 settings, created_at, updated_at, deleted_at, hlc) \
             VALUES (?1, ?2, ?3, ?4, NULL, ?5, ?6, '{}', ?7, ?7, NULL, ?8)",
            params![
                id,
                input.workspace_id,
                name,
                input.description,
                input.icon,
                order_key,
                now,
                hlc
            ],
        )?;
        read_canvas(conn, &id)
    })
}

/// Live canvases of a workspace in sidebar order.
pub fn list_canvases(db: &Db, workspace_id: &str) -> Result<Vec<Canvas>, AppError> {
    db.with_reader(|conn| {
        let mut stmt = conn.prepare(&format!(
            "SELECT {CANVAS_COLUMNS} FROM canvas WHERE workspace_id = ?1 AND deleted_at IS NULL \
             ORDER BY order_key ASC, id ASC"
        ))?;
        let rows = stmt.query_map(params![workspace_id], map_canvas)?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    })
}

/// A canvas by id, including one that is in the Trash.
pub fn get_canvas(db: &Db, id: &str) -> Result<Canvas, AppError> {
    db.with_reader(|conn| read_canvas(conn, id))
}

pub fn update_canvas(db: &Db, id: &str, input: UpdateCanvasInput) -> Result<Canvas, AppError> {
    if let Some(name) = &input.name {
        if name.trim().is_empty() {
            return Err(invalid("Give the canvas a name."));
        }
    }
    if let Some(v) = &input.viewport {
        validate_viewport(v)?;
    }
    if let Some(s) = &input.settings {
        validate_json_object(s, "canvas settings")?;
    }
    if let Some(k) = &input.order_key {
        if k.is_empty() {
            return Err(invalid("The canvas order cannot be empty."));
        }
    }
    db.with_writer(|conn| {
        let existing = read_canvas(conn, id)?;
        let name = input
            .name
            .map(|n| n.trim().to_string())
            .unwrap_or(existing.name);
        let description = patch_nullable(input.description, existing.description);
        let icon = patch_nullable(input.icon, existing.icon);
        let viewport = input.viewport.or(existing.viewport);
        let order_key = input.order_key.unwrap_or(existing.order_key);
        let settings = input.settings.unwrap_or(existing.settings);
        conn.execute(
            "UPDATE canvas SET name = ?1, description = ?2, icon = ?3, viewport = ?4, \
                 order_key = ?5, settings = ?6, updated_at = ?7, hlc = ?8 \
             WHERE id = ?9",
            params![
                name,
                description,
                icon,
                viewport,
                order_key,
                settings,
                now_rfc3339(),
                generate_hlc(NODE_ID),
                id
            ],
        )?;
        read_canvas(conn, id)
    })
}

/// Moves a canvas to the Trash. Its items are untouched, so restoring brings them back.
pub fn delete_canvas(db: &Db, id: &str) -> Result<(), AppError> {
    db.with_writer(|conn| {
        let now = now_rfc3339();
        let changed = conn.execute(
            "UPDATE canvas SET deleted_at = ?1, updated_at = ?1, hlc = ?2 \
             WHERE id = ?3 AND deleted_at IS NULL",
            params![now, generate_hlc(NODE_ID), id],
        )?;
        if changed == 0 {
            read_canvas(conn, id)?;
        }
        Ok(())
    })
}

pub fn restore_canvas(db: &Db, id: &str) -> Result<Canvas, AppError> {
    db.with_writer(|conn| {
        let changed = conn.execute(
            "UPDATE canvas SET deleted_at = NULL, updated_at = ?1, hlc = ?2 \
             WHERE id = ?3 AND deleted_at IS NOT NULL",
            params![now_rfc3339(), generate_hlc(NODE_ID), id],
        )?;
        if changed == 0 {
            let canvas = read_canvas(conn, id)?;
            if canvas.deleted_at.is_none() {
                return Err(invalid("That canvas is not in the Trash."));
            }
        }
        read_canvas(conn, id)
    })
}

/// Copies a canvas with its live items, the connectors between them and card text. Every id is
/// new; groups, sections and connector ends point at the copies.
pub fn duplicate_canvas(db: &Db, id: &str) -> Result<Canvas, AppError> {
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let source = read_canvas(&tx, id)?;
        let now = now_rfc3339();
        let new_id = generate_uuidv7();
        let next_key: Option<String> = tx
            .query_row(
                "SELECT order_key FROM canvas WHERE workspace_id = ?1 AND deleted_at IS NULL \
                   AND (order_key > ?2 OR (order_key = ?2 AND id > ?3)) \
                 ORDER BY order_key ASC, id ASC LIMIT 1",
                params![source.workspace_id, source.order_key, source.id],
                |r| r.get(0),
            )
            .optional()?;
        let order_key = FractionalIndex::midpoint(Some(&source.order_key), next_key.as_deref());
        tx.execute(
            "INSERT INTO canvas (id, workspace_id, name, description, viewport, icon, order_key, \
                 settings, created_at, updated_at, deleted_at, hlc) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9, NULL, ?10)",
            params![
                new_id,
                source.workspace_id,
                format!("{} (copy)", source.name),
                source.description,
                source.viewport,
                source.icon,
                order_key,
                source.settings,
                now,
                generate_hlc(NODE_ID)
            ],
        )?;

        let items = live_items(&tx, id)?;
        let mut item_map: HashMap<String, String> = HashMap::new();
        let mut group_map: HashMap<String, String> = HashMap::new();
        for item in &items {
            item_map.insert(item.id.clone(), generate_uuidv7());
            if let Some(g) = &item.group_id {
                group_map.entry(g.clone()).or_insert_with(generate_uuidv7);
            }
        }
        for item in &items {
            let mut copy = item.clone();
            copy.id = item_map[&item.id].clone();
            copy.canvas_id = new_id.clone();
            copy.parent_item_id = item
                .parent_item_id
                .as_ref()
                .and_then(|p| item_map.get(p).cloned());
            copy.group_id = item.group_id.as_ref().map(|g| group_map[g].clone());
            copy.created_at = now.clone();
            copy.updated_at = now.clone();
            copy.hlc = generate_hlc(NODE_ID);
            insert_item_row(&tx, &copy)?;
            copy_card_text(&tx, &item.id, &copy.id)?;
        }
        for c in live_connectors(&tx, id)? {
            let (Some(from), Some(to)) =
                (item_map.get(&c.from_item_id), item_map.get(&c.to_item_id))
            else {
                continue;
            };
            let copy = CanvasConnector {
                id: generate_uuidv7(),
                canvas_id: new_id.clone(),
                from_item_id: from.clone(),
                to_item_id: to.clone(),
                created_at: now.clone(),
                updated_at: now.clone(),
                hlc: generate_hlc(NODE_ID),
                ..c
            };
            insert_connector_row(&tx, &copy)?;
        }
        let canvas = read_canvas(&tx, &new_id)?;
        tx.commit()?;
        Ok(canvas)
    })
}

fn copy_card_text(conn: &Connection, from: &str, to: &str) -> Result<(), AppError> {
    conn.execute(
        "INSERT INTO canvas_item_yjs_snapshot (id, workspace_id, item_id, doc_binary, state_vector, \
             created_at, hlc) \
         SELECT ?1, workspace_id, ?2, doc_binary, state_vector, created_at, ?3 \
         FROM canvas_item_yjs_snapshot WHERE item_id = ?4 ORDER BY created_at DESC LIMIT 1",
        params![generate_uuidv7(), to, generate_hlc(NODE_ID), from],
    )?;
    let updates: Vec<(String, Vec<u8>, String)> = {
        let mut stmt = conn.prepare_cached(
            "SELECT workspace_id, update_binary, created_at FROM canvas_item_yjs_update \
             WHERE item_id = ?1 ORDER BY created_at ASC, rowid ASC",
        )?;
        let rows = stmt.query_map(params![from], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
        rows.collect::<Result<Vec<_>, _>>()?
    };
    for (ws, bin, created) in updates {
        conn.execute(
            "INSERT INTO canvas_item_yjs_update (id, workspace_id, item_id, update_binary, \
                 created_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                generate_uuidv7(),
                ws,
                to,
                bin,
                created,
                generate_hlc(NODE_ID)
            ],
        )?;
    }
    Ok(())
}

// --- Items and connectors ---------------------------------------------------------------------

pub(crate) fn live_items(conn: &Connection, canvas_id: &str) -> Result<Vec<CanvasItem>, AppError> {
    let mut stmt = conn.prepare_cached(&format!(
        "SELECT {ITEM_COLUMNS} FROM canvas_item WHERE canvas_id = ?1 AND deleted_at IS NULL \
         ORDER BY order_key ASC, id ASC"
    ))?;
    let rows = stmt.query_map(params![canvas_id], map_item)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

/// Live connectors whose two items are live. A connector to an item in the Trash is hidden.
fn live_connectors(conn: &Connection, canvas_id: &str) -> Result<Vec<CanvasConnector>, AppError> {
    let cols = CONNECTOR_COLUMNS
        .split(", ")
        .map(|c| format!("c.{}", c.trim()))
        .collect::<Vec<_>>()
        .join(", ");
    let mut stmt = conn.prepare_cached(&format!(
        "SELECT {cols} FROM canvas_connector c \
         JOIN canvas_item f ON f.id = c.from_item_id AND f.deleted_at IS NULL \
         JOIN canvas_item t ON t.id = c.to_item_id AND t.deleted_at IS NULL \
         WHERE c.canvas_id = ?1 AND c.deleted_at IS NULL \
         ORDER BY c.id ASC"
    ))?;
    let rows = stmt.query_map(params![canvas_id], map_connector)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

/// Everything on one canvas, in one call.
pub fn list_canvas_contents(db: &Db, canvas_id: &str) -> Result<CanvasContents, AppError> {
    db.with_reader(|conn| {
        let canvas = read_canvas(conn, canvas_id)?;
        let items = live_items(conn, canvas_id)?;
        let connectors = live_connectors(conn, canvas_id)?;
        Ok(CanvasContents {
            canvas,
            items,
            connectors,
        })
    })
}

fn read_item(conn: &Connection, id: &str) -> Result<CanvasItem, AppError> {
    let mut stmt = conn.prepare_cached(&format!(
        "SELECT {ITEM_COLUMNS} FROM canvas_item WHERE id = ?1"
    ))?;
    stmt.query_row(params![id], map_item)
        .optional()?
        .ok_or_else(|| not_found("canvas item", id))
}

/// An item by id, including one that is in the Trash.
pub fn get_canvas_item(db: &Db, id: &str) -> Result<CanvasItem, AppError> {
    db.with_reader(|conn| read_item(conn, id))
}

fn insert_item_row(conn: &Connection, item: &CanvasItem) -> Result<(), AppError> {
    let mut stmt = conn.prepare_cached(&format!(
        "INSERT INTO canvas_item ({ITEM_COLUMNS}) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, \
         ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22)"
    ))?;
    stmt.execute(params![
        item.id,
        item.workspace_id,
        item.canvas_id,
        item.item_type,
        item.source_id,
        item.source_type,
        item.source_snapshot,
        item.x,
        item.y,
        item.width,
        item.height,
        item.content,
        item.style,
        item.order_key,
        item.parent_item_id,
        item.group_id,
        item.is_locked as i64,
        item.text_preview,
        item.created_at,
        item.updated_at,
        item.deleted_at,
        item.hlc,
    ])?;
    Ok(())
}

fn insert_connector_row(conn: &Connection, c: &CanvasConnector) -> Result<(), AppError> {
    let mut stmt = conn.prepare_cached(&format!(
        "INSERT INTO canvas_connector ({CONNECTOR_COLUMNS}) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, \
         ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)"
    ))?;
    stmt.execute(params![
        c.id,
        c.workspace_id,
        c.canvas_id,
        c.from_item_id,
        c.to_item_id,
        c.from_side,
        c.to_side,
        c.route,
        c.label,
        c.arrow_start,
        c.arrow_end,
        c.line_style,
        c.color,
        c.created_at,
        c.updated_at,
        c.deleted_at,
        c.hlc,
    ])?;
    Ok(())
}

/// True when putting `child` inside `parent` would make a canvas contain itself.
fn would_create_cycle(conn: &Connection, parent: &str, child: &str) -> Result<bool, AppError> {
    if parent == child {
        return Ok(true);
    }
    let mut stmt = conn.prepare_cached(
        "WITH RECURSIVE inside(id) AS ( \
             SELECT ?1 \
             UNION \
             SELECT ci.source_id FROM canvas_item ci JOIN inside i ON ci.canvas_id = i.id \
             WHERE ci.item_type = 'canvas' AND ci.source_type = 'canvas' \
               AND ci.deleted_at IS NULL AND ci.source_id IS NOT NULL) \
         SELECT 1 FROM inside WHERE id = ?2 LIMIT 1",
    )?;
    Ok(stmt.exists(params![child, parent])?)
}

const CYCLE_MESSAGE: &str =
    "A canvas cannot be placed inside itself or inside a canvas it already contains.";

/// Whether `child_canvas_id` can be placed on `parent_canvas_id`.
pub fn check_canvas_placement(
    db: &Db,
    parent_canvas_id: &str,
    child_canvas_id: &str,
) -> Result<CanvasPlacementCheck, AppError> {
    db.with_reader(|conn| {
        read_canvas(conn, parent_canvas_id)?;
        let cycle = would_create_cycle(conn, parent_canvas_id, child_canvas_id)?;
        Ok(CanvasPlacementCheck {
            allowed: !cycle,
            message: cycle.then(|| CYCLE_MESSAGE.to_string()),
        })
    })
}

fn check_parent_section(
    conn: &Connection,
    canvas_id: &str,
    item_id: &str,
    parent: Option<&str>,
) -> Result<(), AppError> {
    let Some(parent) = parent else {
        return Ok(());
    };
    if parent == item_id {
        return Err(invalid("An item cannot be inside itself."));
    }
    let item_kind: Option<String> = conn
        .prepare_cached("SELECT item_type FROM canvas_item WHERE id = ?1")?
        .query_row(params![item_id], |r| r.get(0))
        .optional()?;
    if item_kind.as_deref() == Some("section") {
        return Err(invalid(
            "A section cannot go inside another section. Move it somewhere clear.",
        ));
    }
    let mut stmt = conn.prepare_cached(
        "SELECT item_type FROM canvas_item WHERE id = ?1 AND canvas_id = ?2 AND deleted_at IS NULL",
    )?;
    let kind: Option<String> = stmt
        .query_row(params![parent, canvas_id], |r| r.get(0))
        .optional()?;
    match kind.as_deref() {
        Some("section") => Ok(()),
        Some(_) => Err(invalid("Items can only be placed inside a section.")),
        None => Err(invalid("That section is not on this canvas.")),
    }
}

/// Creates items in one transaction. Items with no `order_key` go on top, in input order.
pub fn create_canvas_items(
    db: &Db,
    input: CreateCanvasItemsInput,
) -> Result<Vec<CanvasItem>, AppError> {
    for item in &input.items {
        validate_new_item(item)?;
    }
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let canvas = read_canvas(&tx, &input.canvas_id)?;
        if canvas.workspace_id != input.workspace_id {
            return Err(invalid("That canvas belongs to another workspace."));
        }
        if canvas.deleted_at.is_some() {
            return Err(invalid("That canvas is in the Trash. Restore it first."));
        }
        let mut top: Option<String> = tx
            .query_row(
                "SELECT order_key FROM canvas_item WHERE canvas_id = ?1 AND deleted_at IS NULL \
                 ORDER BY order_key DESC, id DESC LIMIT 1",
                params![input.canvas_id],
                |r| r.get(0),
            )
            .optional()?;
        let now = now_rfc3339();
        let mut created = Vec::with_capacity(input.items.len());
        for new in input.items {
            let id = new
                .id
                .clone()
                .filter(|s| !s.is_empty())
                .unwrap_or_else(generate_uuidv7);
            if new.item_type == "canvas" {
                let child = new.source_id.as_deref().unwrap_or_default();
                if would_create_cycle(&tx, &input.canvas_id, child)? {
                    return Err(invalid(CYCLE_MESSAGE));
                }
            }
            let order_key = match new.order_key.filter(|k| !k.is_empty()) {
                Some(k) => k,
                None => {
                    let k = FractionalIndex::midpoint(top.as_deref(), None);
                    top = Some(k.clone());
                    k
                }
            };
            let item = CanvasItem {
                id,
                workspace_id: input.workspace_id.clone(),
                canvas_id: input.canvas_id.clone(),
                item_type: new.item_type,
                source_id: new.source_id,
                source_type: new.source_type,
                source_snapshot: new.source_snapshot,
                x: new.x,
                y: new.y,
                width: new.width,
                height: new.height,
                content: new.content,
                style: new.style,
                order_key,
                parent_item_id: new.parent_item_id.filter(|s| !s.is_empty()),
                group_id: new.group_id.filter(|s| !s.is_empty()),
                is_locked: new.is_locked.unwrap_or(false),
                text_preview: cap_preview(new.text_preview),
                created_at: now.clone(),
                updated_at: now.clone(),
                deleted_at: None,
                hlc: generate_hlc(NODE_ID),
            };
            insert_item_row(&tx, &item)?;
            created.push(item);
        }
        // Sections may be created in the same batch as their members, so membership is checked
        // once every row exists.
        for item in &created {
            check_parent_section(
                &tx,
                &item.canvas_id,
                &item.id,
                item.parent_item_id.as_deref(),
            )?;
        }
        tx.commit()?;
        Ok(created)
    })
}

fn validate_new_item(item: &NewCanvasItem) -> Result<(), AppError> {
    validate_item_type(&item.item_type)?;
    validate_source(
        &item.item_type,
        item.source_type.as_deref(),
        item.source_id.as_deref(),
    )?;
    validate_style(&item.item_type, item.style.as_deref())?;
    validate_geometry(item.x, item.y, item.width, item.height)?;
    if let Some(s) = &item.source_snapshot {
        validate_json_object(s, "source snapshot")?;
    }
    Ok(())
}

/// Applies many item changes in one transaction; each changed row gets a new HLC. Fails as a
/// whole if any row is missing, in the Trash or invalid, so nothing is half-written.
pub fn update_canvas_items(
    db: &Db,
    patches: Vec<CanvasItemPatch>,
) -> Result<Vec<CanvasItem>, AppError> {
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let now = now_rfc3339();
        let mut updated = Vec::with_capacity(patches.len());
        for patch in patches {
            let existing = read_item(&tx, &patch.id)?;
            if existing.deleted_at.is_some() {
                return Err(invalid(
                    "That item is in the Trash. Restore it before changing it.",
                ));
            }
            let mut item = existing;
            item.x = patch.x.unwrap_or(item.x);
            item.y = patch.y.unwrap_or(item.y);
            item.width = patch.width.unwrap_or(item.width);
            item.height = patch.height.unwrap_or(item.height);
            validate_geometry(item.x, item.y, item.width, item.height)?;
            if let Some(k) = patch.order_key {
                if k.is_empty() {
                    return Err(invalid("An item's order cannot be empty."));
                }
                item.order_key = k;
            }
            let parent_changed = patch.parent_item_id.is_some();
            item.parent_item_id = patch_nullable(patch.parent_item_id, item.parent_item_id);
            if parent_changed {
                check_parent_section(
                    &tx,
                    &item.canvas_id,
                    &item.id,
                    item.parent_item_id.as_deref(),
                )?;
            }
            item.group_id = patch_nullable(patch.group_id, item.group_id);
            item.is_locked = patch.is_locked.unwrap_or(item.is_locked);
            item.style = patch_nullable(patch.style, item.style);
            validate_style(&item.item_type, item.style.as_deref())?;
            item.content = patch_nullable(patch.content, item.content);
            item.text_preview = cap_preview(patch_nullable(patch.text_preview, item.text_preview));
            item.source_snapshot = patch_nullable(patch.source_snapshot, item.source_snapshot);
            if let Some(s) = &item.source_snapshot {
                validate_json_object(s, "source snapshot")?;
            }
            item.updated_at = now.clone();
            item.hlc = generate_hlc(NODE_ID);
            let mut stmt = tx.prepare_cached(
                "UPDATE canvas_item SET x = ?1, y = ?2, width = ?3, height = ?4, order_key = ?5, \
                     parent_item_id = ?6, group_id = ?7, is_locked = ?8, style = ?9, content = ?10, \
                     text_preview = ?11, source_snapshot = ?12, updated_at = ?13, hlc = ?14 \
                 WHERE id = ?15",
            )?;
            stmt.execute(params![
                item.x,
                item.y,
                item.width,
                item.height,
                item.order_key,
                item.parent_item_id,
                item.group_id,
                item.is_locked as i64,
                item.style,
                item.content,
                item.text_preview,
                item.source_snapshot,
                item.updated_at,
                item.hlc,
                item.id,
            ])?;
            updated.push(item);
        }
        tx.commit()?;
        Ok(updated)
    })
}

/// Soft-deletes items. Their connectors are hidden (not deleted) until the items come back.
pub fn delete_canvas_items(db: &Db, ids: &[String]) -> Result<i64, AppError> {
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let now = now_rfc3339();
        let mut count = 0;
        for id in ids {
            read_item(&tx, id)?;
            count += tx.execute(
                "UPDATE canvas_item SET deleted_at = ?1, updated_at = ?1, hlc = ?2 \
                 WHERE id = ?3 AND deleted_at IS NULL",
                params![now, generate_hlc(NODE_ID), id],
            )? as i64;
        }
        tx.commit()?;
        Ok(count)
    })
}

/// Brings items back from the Trash at their stored positions.
pub fn restore_canvas_items(db: &Db, ids: &[String]) -> Result<Vec<CanvasItem>, AppError> {
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let now = now_rfc3339();
        let mut restored = Vec::with_capacity(ids.len());
        for id in ids {
            let item = read_item(&tx, id)?;
            if item.deleted_at.is_none() {
                restored.push(item);
                continue;
            }
            if item.item_type == "canvas" {
                if let Some(child) = item.source_id.as_deref() {
                    if would_create_cycle(&tx, &item.canvas_id, child)? {
                        return Err(invalid(CYCLE_MESSAGE));
                    }
                }
            }
            tx.execute(
                "UPDATE canvas_item SET deleted_at = NULL, delete_kind = NULL, updated_at = ?1, \
                     hlc = ?2 WHERE id = ?3",
                params![now, generate_hlc(NODE_ID), id],
            )?;
            restored.push(read_item(&tx, id)?);
        }
        tx.commit()?;
        Ok(restored)
    })
}

fn read_connector(conn: &Connection, id: &str) -> Result<CanvasConnector, AppError> {
    let mut stmt = conn.prepare_cached(&format!(
        "SELECT {CONNECTOR_COLUMNS} FROM canvas_connector WHERE id = ?1"
    ))?;
    stmt.query_row(params![id], map_connector)
        .optional()?
        .ok_or_else(|| not_found("connector", id))
}

fn check_endpoints(
    conn: &Connection,
    canvas_id: &str,
    from: &str,
    to: &str,
) -> Result<(), AppError> {
    if from == to {
        return Err(invalid("A connector joins two different items."));
    }
    for end in [from, to] {
        let item = read_item(conn, end)?;
        if item.canvas_id != canvas_id {
            return Err(invalid(
                "A connector can only join items on the same canvas.",
            ));
        }
        if item.deleted_at.is_some() {
            return Err(invalid(
                "A connector cannot join an item that is in the Trash.",
            ));
        }
    }
    Ok(())
}

pub fn create_canvas_connectors(
    db: &Db,
    input: CreateCanvasConnectorsInput,
) -> Result<Vec<CanvasConnector>, AppError> {
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let canvas = read_canvas(&tx, &input.canvas_id)?;
        if canvas.workspace_id != input.workspace_id {
            return Err(invalid("That canvas belongs to another workspace."));
        }
        let now = now_rfc3339();
        let mut created = Vec::with_capacity(input.connectors.len());
        for new in input.connectors {
            let NewCanvasConnector {
                id,
                from_item_id,
                to_item_id,
                from_side,
                to_side,
                route,
                label,
                arrow_start,
                arrow_end,
                line_style,
                color,
            } = new;
            let c = CanvasConnector {
                id: id.filter(|s| !s.is_empty()).unwrap_or_else(generate_uuidv7),
                workspace_id: input.workspace_id.clone(),
                canvas_id: input.canvas_id.clone(),
                from_item_id,
                to_item_id,
                from_side: from_side.unwrap_or_else(|| "auto".into()),
                to_side: to_side.unwrap_or_else(|| "auto".into()),
                route: route.unwrap_or_else(|| "curve".into()),
                label: label.filter(|s| !s.is_empty()),
                arrow_start: arrow_start.unwrap_or_else(|| "none".into()),
                arrow_end: arrow_end.unwrap_or_else(|| "arrow".into()),
                line_style: line_style.unwrap_or_else(|| "solid".into()),
                color: color.filter(|s| !s.is_empty()),
                created_at: now.clone(),
                updated_at: now.clone(),
                deleted_at: None,
                hlc: generate_hlc(NODE_ID),
            };
            validate_connector_fields(
                &c.from_side,
                &c.to_side,
                &c.route,
                &c.arrow_start,
                &c.arrow_end,
                &c.line_style,
                c.color.as_deref(),
            )?;
            check_endpoints(&tx, &c.canvas_id, &c.from_item_id, &c.to_item_id)?;
            insert_connector_row(&tx, &c)?;
            created.push(c);
        }
        tx.commit()?;
        Ok(created)
    })
}

pub fn update_canvas_connectors(
    db: &Db,
    patches: Vec<CanvasConnectorPatch>,
) -> Result<Vec<CanvasConnector>, AppError> {
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let now = now_rfc3339();
        let mut updated = Vec::with_capacity(patches.len());
        for p in patches {
            let mut c = read_connector(&tx, &p.id)?;
            if c.deleted_at.is_some() {
                return Err(invalid("That connector was deleted."));
            }
            let ends_changed = p.from_item_id.is_some() || p.to_item_id.is_some();
            c.from_item_id = p.from_item_id.unwrap_or(c.from_item_id);
            c.to_item_id = p.to_item_id.unwrap_or(c.to_item_id);
            c.from_side = p.from_side.unwrap_or(c.from_side);
            c.to_side = p.to_side.unwrap_or(c.to_side);
            c.route = p.route.unwrap_or(c.route);
            c.label = patch_nullable(p.label, c.label);
            c.arrow_start = p.arrow_start.unwrap_or(c.arrow_start);
            c.arrow_end = p.arrow_end.unwrap_or(c.arrow_end);
            c.line_style = p.line_style.unwrap_or(c.line_style);
            c.color = patch_nullable(p.color, c.color);
            validate_connector_fields(
                &c.from_side,
                &c.to_side,
                &c.route,
                &c.arrow_start,
                &c.arrow_end,
                &c.line_style,
                c.color.as_deref(),
            )?;
            if ends_changed {
                check_endpoints(&tx, &c.canvas_id, &c.from_item_id, &c.to_item_id)?;
            }
            c.updated_at = now.clone();
            c.hlc = generate_hlc(NODE_ID);
            tx.execute(
                "UPDATE canvas_connector SET from_item_id = ?1, to_item_id = ?2, from_side = ?3, \
                     to_side = ?4, route = ?5, label = ?6, arrow_start = ?7, arrow_end = ?8, \
                     line_style = ?9, color = ?10, updated_at = ?11, hlc = ?12 WHERE id = ?13",
                params![
                    c.from_item_id,
                    c.to_item_id,
                    c.from_side,
                    c.to_side,
                    c.route,
                    c.label,
                    c.arrow_start,
                    c.arrow_end,
                    c.line_style,
                    c.color,
                    c.updated_at,
                    c.hlc,
                    c.id
                ],
            )?;
            updated.push(c);
        }
        tx.commit()?;
        Ok(updated)
    })
}

pub fn delete_canvas_connectors(db: &Db, ids: &[String]) -> Result<i64, AppError> {
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let now = now_rfc3339();
        let mut count = 0;
        for id in ids {
            read_connector(&tx, id)?;
            count += tx.execute(
                "UPDATE canvas_connector SET deleted_at = ?1, updated_at = ?1, hlc = ?2 \
                 WHERE id = ?3 AND deleted_at IS NULL",
                params![now, generate_hlc(NODE_ID), id],
            )? as i64;
        }
        tx.commit()?;
        Ok(count)
    })
}

// --- Card text (Yjs) --------------------------------------------------------------------------

pub fn save_canvas_item_yjs_update(
    db: &Db,
    input: SaveCanvasItemYjsUpdateInput,
) -> Result<(), AppError> {
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        save_yjs_update(&tx, input)?;
        tx.commit()?;
        Ok(())
    })
}

/// Stores one Yjs update for a card and refreshes its plain-text preview, inside the caller's
/// transaction.
fn save_yjs_update(conn: &Connection, input: SaveCanvasItemYjsUpdateInput) -> Result<(), AppError> {
    read_item(conn, &input.item_id)?;
    let now = now_rfc3339();
    let hlc = generate_hlc(NODE_ID);
    conn.execute(
        "INSERT INTO canvas_item_yjs_update (id, workspace_id, item_id, update_binary,              created_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            generate_uuidv7(),
            input.workspace_id,
            input.item_id,
            input.update_binary,
            now,
            hlc
        ],
    )?;
    touch_text(conn, &input.item_id, input.plain_text, &now, &hlc)
}

fn touch_text(
    conn: &Connection,
    item_id: &str,
    plain_text: Option<String>,
    now: &str,
    hlc: &str,
) -> Result<(), AppError> {
    match cap_preview(plain_text) {
        Some(text) => conn.execute(
            "UPDATE canvas_item SET text_preview = ?1, updated_at = ?2, hlc = ?3 WHERE id = ?4",
            params![text, now, hlc, item_id],
        )?,
        None => conn.execute(
            "UPDATE canvas_item SET updated_at = ?1, hlc = ?2 WHERE id = ?3",
            params![now, hlc, item_id],
        )?,
    };
    Ok(())
}

pub fn get_canvas_item_yjs_doc(
    db: &Db,
    item_id: &str,
) -> Result<CanvasItemYjsDocResponse, AppError> {
    db.with_reader(|conn| {
        let snapshot: Option<(Vec<u8>, String)> = conn
            .query_row(
                "SELECT doc_binary, created_at FROM canvas_item_yjs_snapshot WHERE item_id = ?1 \
                 ORDER BY created_at DESC LIMIT 1",
                params![item_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        // Updates are kept until a compaction folds them into the snapshot, which deletes them,
        // so every update still stored is newer than the snapshot.
        let mut stmt = conn.prepare(
            "SELECT update_binary FROM canvas_item_yjs_update WHERE item_id = ?1 \
             ORDER BY created_at ASC, rowid ASC",
        )?;
        let updates = stmt
            .query_map(params![item_id], |r| r.get(0))?
            .collect::<Result<Vec<Vec<u8>>, _>>()?;
        Ok(CanvasItemYjsDocResponse {
            item_id: item_id.to_string(),
            snapshot: snapshot.map(|(bin, _)| bin),
            updates,
        })
    })
}

/// Replaces the stored snapshot and updates with one merged snapshot, in one transaction.
pub fn compact_canvas_item_yjs_updates(
    db: &Db,
    input: CompactCanvasItemYjsUpdatesInput,
) -> Result<(), AppError> {
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        read_item(&tx, &input.item_id)?;
        let now = now_rfc3339();
        let hlc = generate_hlc(NODE_ID);
        tx.execute(
            "DELETE FROM canvas_item_yjs_snapshot WHERE item_id = ?1",
            params![input.item_id],
        )?;
        tx.execute(
            "INSERT INTO canvas_item_yjs_snapshot (id, workspace_id, item_id, doc_binary, \
                 state_vector, created_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                generate_uuidv7(),
                input.workspace_id,
                input.item_id,
                input.doc_binary,
                input.state_vector,
                now,
                hlc
            ],
        )?;
        tx.execute(
            "DELETE FROM canvas_item_yjs_update WHERE item_id = ?1",
            params![input.item_id],
        )?;
        touch_text(&tx, &input.item_id, input.plain_text, &now, &hlc)?;
        tx.commit()?;
        Ok(())
    })
}

// --- Source status ----------------------------------------------------------------------------

/// `deleted_at`, `title`, `date` and `citation_key` of a reference.
type ReferenceRow = (Option<String>, String, Option<String>, Option<String>);

/// The live state of one source and the fields a card shows from it.
fn source_state(
    conn: &Connection,
    source_type: &str,
    source_id: &str,
) -> Result<(SourceStatus, Map<String, Value>), AppError> {
    fn status(deleted: Option<Option<String>>) -> SourceStatus {
        match deleted {
            None => SourceStatus::Missing,
            Some(Some(_)) => SourceStatus::InTrash,
            Some(None) => SourceStatus::Ok,
        }
    }
    let mut fresh = Map::new();
    let state = match source_type {
        "reference" => {
            let mut stmt = conn.prepare_cached(
                "SELECT deleted_at, title, date, citation_key FROM reference WHERE id = ?1",
            )?;
            let row: Option<ReferenceRow> = stmt
                .query_row(params![source_id], |r| {
                    Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
                })
                .optional()?;
            if let Some((_, title, date, key)) = &row {
                fresh.insert("title".into(), Value::String(title.clone()));
                if let Some(year) = date.as_deref().and_then(|d| d.get(0..4)) {
                    if year.chars().all(|c| c.is_ascii_digit()) {
                        fresh.insert("year".into(), Value::String(year.to_string()));
                    }
                }
                if let Some(k) = key {
                    fresh.insert("citationKey".into(), Value::String(k.clone()));
                }
            }
            status(row.map(|r| r.0))
        }
        "annotation" => {
            // The same join `db/cards.rs` uses. An annotation of a paper in the Trash is in the
            // Trash with it; one deleted on its own is missing.
            let mut stmt = conn.prepare_cached(
                "SELECT a.deleted_at, r.deleted_at, a.text, a.color, a.page_number, \
                        at.reference_id, a.attachment_id \
                 FROM annotation a \
                 LEFT JOIN attachment at ON at.id = a.attachment_id \
                 LEFT JOIN reference r ON r.id = at.reference_id \
                 WHERE a.id = ?1",
            )?;
            type AnnotationRow = (
                Option<String>,
                Option<String>,
                Option<String>,
                Option<String>,
                i64,
                Option<String>,
                String,
            );
            let row: Option<AnnotationRow> = stmt
                .query_row(params![source_id], |r| {
                    Ok((
                        r.get(0)?,
                        r.get(1)?,
                        r.get(2)?,
                        r.get(3)?,
                        r.get(4)?,
                        r.get(5)?,
                        r.get(6)?,
                    ))
                })
                .optional()?;
            match row {
                None => SourceStatus::Missing,
                Some((a_del, r_del, text, color, page, reference_id, attachment_id)) => {
                    if let Some(t) = text {
                        fresh.insert("quote".into(), Value::String(t));
                    }
                    if let Some(c) = color {
                        fresh.insert("color".into(), Value::String(c));
                    }
                    fresh.insert("pageNumber".into(), Value::from(page));
                    if let Some(r) = reference_id {
                        fresh.insert("referenceId".into(), Value::String(r));
                    }
                    fresh.insert("attachmentId".into(), Value::String(attachment_id));
                    // A paper in the Trash can be restored from there, so its highlights are "in
                    // Trash". A highlight deleted on its own has no Trash entry and no way back, so
                    // its card says the source is missing; the card keeps its quote either way.
                    if r_del.is_some() {
                        SourceStatus::InTrash
                    } else if a_del.is_some() {
                        SourceStatus::Missing
                    } else {
                        SourceStatus::Ok
                    }
                }
            }
        }
        "page" | "database" | "canvas" => {
            let (table, field) = match source_type {
                "page" => ("page", "title"),
                "database" => ("database", "name"),
                _ => ("canvas", "name"),
            };
            let mut stmt = conn.prepare_cached(&format!(
                "SELECT deleted_at, {field} FROM {table} WHERE id = ?1"
            ))?;
            let row: Option<(Option<String>, String)> = stmt
                .query_row(params![source_id], |r| Ok((r.get(0)?, r.get(1)?)))
                .optional()?;
            if let Some((_, title)) = &row {
                fresh.insert("title".into(), Value::String(title.clone()));
            }
            status(row.map(|r| r.0))
        }
        "blob" => {
            let mut stmt = conn.prepare_cached("SELECT deleted_at FROM blob WHERE id = ?1")?;
            let row: Option<Option<String>> = stmt
                .query_row(params![source_id], |r| r.get(0))
                .optional()?;
            status(row)
        }
        _ => SourceStatus::Missing,
    };
    Ok((state, fresh))
}

/// The snapshot with `fresh` merged in, or `None` when nothing changed.
fn merged_snapshot(stored: Option<&str>, fresh: &Map<String, Value>) -> Option<String> {
    let mut map = stored
        .and_then(|s| serde_json::from_str::<Value>(s).ok())
        .and_then(|v| match v {
            Value::Object(m) => Some(m),
            _ => None,
        })
        .unwrap_or_default();
    let mut changed = false;
    for (k, v) in fresh {
        if map.get(k) != Some(v) {
            map.insert(k.clone(), v.clone());
            changed = true;
        }
    }
    changed.then(|| Value::Object(map).to_string())
}

/// Status of every linked item on a canvas. When a live source changed (a renamed page, an
/// edited quote) the stored snapshot is refreshed in one batched write. A source in the Trash or
/// gone never causes a write.
pub fn resolve_canvas_item_sources(
    db: &Db,
    canvas_id: &str,
) -> Result<Vec<CanvasItemSourceState>, AppError> {
    let (mut states, refresh) = db.with_reader(|conn| {
        read_canvas(conn, canvas_id)?;
        let mut stmt = conn.prepare(
            "SELECT id, source_type, source_id, source_snapshot FROM canvas_item \
             WHERE canvas_id = ?1 AND deleted_at IS NULL AND source_id IS NOT NULL \
               AND source_type IS NOT NULL \
             ORDER BY order_key ASC, id ASC",
        )?;
        let rows = stmt
            .query_map(params![canvas_id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, Option<String>>(3)?,
                ))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        let mut states = Vec::with_capacity(rows.len());
        let mut refresh: Vec<(String, String)> = Vec::new();
        for (item_id, st, sid, snapshot) in rows {
            let (status, fresh) = source_state(conn, &st, &sid)?;
            let next = if status == SourceStatus::Ok {
                merged_snapshot(snapshot.as_deref(), &fresh)
            } else {
                None
            };
            if let Some(n) = &next {
                refresh.push((item_id.clone(), n.clone()));
            }
            states.push(CanvasItemSourceState {
                item_id,
                status,
                snapshot_refreshed: next.is_some(),
                source_snapshot: next.or(snapshot),
            });
        }
        Ok((states, refresh))
    })?;
    if !refresh.is_empty() {
        db.with_writer(|conn| {
            let tx = conn.transaction()?;
            let now = now_rfc3339();
            for (id, snap) in &refresh {
                tx.execute(
                    "UPDATE canvas_item SET source_snapshot = ?1, updated_at = ?2, hlc = ?3 \
                     WHERE id = ?4",
                    params![snap, now, generate_hlc(NODE_ID), id],
                )?;
            }
            tx.commit()?;
            Ok(())
        })?;
    }
    states.sort_by(|a, b| a.item_id.cmp(&b.item_id));
    Ok(states)
}

// --- Images -----------------------------------------------------------------------------------

/// Largest image a canvas shows (founder decision P-12).
pub const CANVAS_IMAGE_MAX_BYTES: i64 = 5 * 1024 * 1024;

/// Image types a canvas accepts and the extension each is stored under. SVG is left out on
/// purpose: it can carry script.
const CANVAS_IMAGE_TYPES: [(&str, &str); 4] = [
    ("image/png", "png"),
    ("image/jpeg", "jpg"),
    ("image/gif", "gif"),
    ("image/webp", "webp"),
];

/// Stores an image in the content-addressed blob store for a canvas item to link to. Refuses
/// anything that is not a PNG, JPEG, GIF or WebP, and anything over 5 MB (founder decision P-12).
pub fn store_canvas_image(
    db: &Db,
    input: StoreCanvasImageInput,
) -> Result<StoredCanvasImage, AppError> {
    let Some((_, ext)) = CANVAS_IMAGE_TYPES
        .iter()
        .find(|(mime, _)| *mime == input.mime_type)
    else {
        return Err(invalid(
            "Choose a PNG, JPEG, GIF or WebP image. Other file types cannot go on a canvas.",
        ));
    };
    if input.bytes.is_empty() {
        return Err(invalid("That image file is empty."));
    }
    if input.bytes.len() as i64 > CANVAS_IMAGE_MAX_BYTES {
        return Err(invalid(
            "That image is larger than 5 MB. Choose a smaller one.",
        ));
    }
    let filename = format!("canvas-image.{ext}");
    db.with_writer(|conn| {
        let (blob, _, already_stored) = crate::filestore::store_bytes(
            &db.paths().library_dir,
            conn,
            &input.workspace_id,
            &input.bytes,
            &filename,
            &input.mime_type,
        )?;
        Ok(StoredCanvasImage {
            blob_id: blob.id,
            mime_type: blob.mime_type,
            byte_size: blob.byte_size,
            already_stored,
        })
    })
}

/// An image from the content-addressed blob store as a `data:` URL, the way the app already
/// shows local images (the content security policy allows `data:`, not `blob:`).
pub fn canvas_image_data_url(db: &Db, blob_id: &str) -> Result<String, AppError> {
    use base64::Engine;
    let (mime, size, rel, deleted): (String, i64, String, Option<String>) =
        db.with_reader(|conn| {
            conn.query_row(
                "SELECT mime_type, byte_size, storage_path, deleted_at FROM blob WHERE id = ?1",
                params![blob_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()?
            .ok_or_else(|| not_found("image", blob_id))
        })?;
    if deleted.is_some() {
        return Err(not_found("image", blob_id));
    }
    if !mime.starts_with("image/") {
        return Err(invalid("That file is not an image."));
    }
    if size > CANVAS_IMAGE_MAX_BYTES {
        return Err(invalid(
            "That image is larger than 5 MB, so the canvas does not show it.",
        ));
    }
    let bytes = std::fs::read(crate::filestore::library_path(
        &db.paths().library_dir,
        &rel,
    )?)?;
    let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
    Ok(format!("data:{mime};base64,{encoded}"))
}

// --- Trash ------------------------------------------------------------------------------------

/// Canvases in the Trash of a workspace, newest first.
pub fn trashed_canvases(
    conn: &Connection,
    workspace_id: &str,
) -> Result<Vec<TrashedCanvas>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT c.id, c.name, c.icon, c.deleted_at, \
                (SELECT COUNT(*) FROM canvas_item i WHERE i.canvas_id = c.id AND i.deleted_at IS NULL) \
         FROM canvas c WHERE c.workspace_id = ?1 AND c.deleted_at IS NOT NULL \
         ORDER BY c.deleted_at DESC, c.name",
    )?;
    let rows = stmt.query_map(params![workspace_id], |r| {
        Ok(TrashedCanvas {
            id: r.get(0)?,
            name: r.get(1)?,
            icon: r.get(2)?,
            deleted_at: r.get(3)?,
            item_count: r.get(4)?,
        })
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

/// Permanently removes a canvas that is in the Trash, with its items, connectors and card text.
/// Runs inside the caller's transaction. Nothing the canvas links to is touched.
pub fn purge_canvas(conn: &Connection, id: &str) -> Result<(), AppError> {
    let deleted: Option<Option<String>> = conn
        .query_row(
            "SELECT deleted_at FROM canvas WHERE id = ?1",
            params![id],
            |r| r.get(0),
        )
        .optional()?;
    match deleted {
        None => return Err(not_found("canvas", id)),
        Some(None) => {
            return Err(invalid(
                "That canvas is not in the Trash, so it cannot be deleted for good.",
            ))
        }
        Some(Some(_)) => {}
    }
    for table in ["canvas_item_yjs_snapshot", "canvas_item_yjs_update"] {
        conn.execute(
            &format!(
                "DELETE FROM {table} WHERE item_id IN (SELECT id FROM canvas_item WHERE canvas_id = ?1)"
            ),
            params![id],
        )?;
    }
    conn.execute(
        "DELETE FROM canvas_connector WHERE canvas_id = ?1",
        params![id],
    )?;
    conn.execute("DELETE FROM canvas_item WHERE canvas_id = ?1", params![id])?;
    conn.execute("DELETE FROM canvas WHERE id = ?1", params![id])?;
    Ok(())
}

// --- Signals for layout suggestions -----------------------------------------------------------

/// Every live item of a canvas that stands for a paper or a page, with that entity's id: the
/// paper of a paper card or of a highlight, the page of a page card.
const SIGNAL_ENTITIES: &str = "SELECT ci.id, \
         CASE WHEN ci.source_type = 'page' THEN 'page' ELSE 'reference' END, \
         CASE ci.source_type \
              WHEN 'annotation' THEN (SELECT at.reference_id FROM annotation a \
                  JOIN attachment at ON at.id = a.attachment_id \
                  WHERE a.id = ci.source_id AND a.deleted_at IS NULL) \
              ELSE ci.source_id END \
     FROM canvas_item ci \
     WHERE ci.canvas_id = ?1 AND ci.deleted_at IS NULL AND ci.source_id IS NOT NULL \
       AND ci.source_type IN ('reference', 'annotation', 'page')";

/// The ids of those entities, for narrowing a read of `reference_tag`, `link` or
/// `reference_relation` to what is on the canvas (each is read through its index on that id).
const SIGNAL_ENTITY_IDS: &str = "SELECT ci.source_id FROM canvas_item ci \
         WHERE ci.canvas_id = ?1 AND ci.deleted_at IS NULL AND ci.source_type IN ('reference', 'page') \
     UNION \
     SELECT at.reference_id FROM canvas_item ci \
         JOIN annotation a ON a.id = ci.source_id AND a.deleted_at IS NULL \
         JOIN attachment at ON at.id = a.attachment_id \
         WHERE ci.canvas_id = ?1 AND ci.deleted_at IS NULL AND ci.source_type = 'annotation' \
           AND at.reference_id IS NOT NULL";

/// For layout suggestions: per item, the names of the tags on its paper and the ids of the other
/// items on the canvas whose sources are linked to it (through `link` or `reference_relation`).
/// Two cards on the same paper are not "linked" by that alone. Trashed tags, links and relations
/// are ignored. Four reads, each narrowed to what is on the canvas; the pairing is done in memory.
/// Items with no tag and no link are not listed. Sorted by item id.
pub fn get_canvas_item_signals(
    db: &Db,
    canvas_id: &str,
) -> Result<Vec<CanvasItemSignals>, AppError> {
    db.with_reader(|conn| {
        read_canvas(conn, canvas_id)?;
        // The entity of each item, and the items of each entity.
        let mut entity_of: HashMap<String, (&'static str, String)> = HashMap::new();
        let mut items_of: HashMap<(&'static str, String), Vec<String>> = HashMap::new();
        {
            let mut stmt = conn.prepare(SIGNAL_ENTITIES)?;
            let rows = stmt.query_map(params![canvas_id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, Option<String>>(2)?,
                ))
            })?;
            for row in rows {
                let (item, kind, entity) = row?;
                let Some(entity) = entity else { continue };
                let kind: &'static str = if kind == "page" { "page" } else { "reference" };
                entity_of.insert(item.clone(), (kind, entity.clone()));
                items_of.entry((kind, entity)).or_default().push(item);
            }
        }
        // Tags of each paper.
        let mut tags_of: HashMap<String, BTreeSet<String>> = HashMap::new();
        {
            let mut stmt = conn.prepare(&format!(
                "SELECT rt.reference_id, t.name FROM reference_tag rt \
                 JOIN tag t ON t.id = rt.tag_id AND t.deleted_at IS NULL \
                 WHERE rt.deleted_at IS NULL AND rt.reference_id IN ({SIGNAL_ENTITY_IDS})"
            ))?;
            let rows = stmt.query_map(params![canvas_id], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            })?;
            for row in rows {
                let (reference, name) = row?;
                tags_of.entry(reference).or_default().insert(name);
            }
        }
        let mut tags: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
        for (item, (kind, entity)) in &entity_of {
            if *kind != "reference" {
                continue;
            }
            if let Some(names) = tags_of.get(entity) {
                tags.insert(item.clone(), names.clone());
            }
        }
        // Links between two entities that are both on the canvas, in either direction.
        let mut links: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
        let mut join = |from: (&'static str, &str), to: (&'static str, &str)| {
            if from == to {
                return;
            }
            let (Some(a), Some(b)) = (
                items_of.get(&(from.0, from.1.to_string())),
                items_of.get(&(to.0, to.1.to_string())),
            ) else {
                return;
            };
            for x in a {
                for y in b {
                    if x != y {
                        links.entry(x.clone()).or_default().insert(y.clone());
                        links.entry(y.clone()).or_default().insert(x.clone());
                    }
                }
            }
        };
        {
            let mut stmt = conn.prepare(&format!(
                "SELECT source_type, source_id, target_type, target_id FROM link \
                 WHERE deleted_at IS NULL AND source_id IN ({SIGNAL_ENTITY_IDS})"
            ))?;
            let rows = stmt.query_map(params![canvas_id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                ))
            })?;
            for row in rows {
                let (source_type, source_id, target_type, target_id) = row?;
                let kind = |t: &str| match t {
                    "page" => Some("page"),
                    "reference" => Some("reference"),
                    _ => None,
                };
                if let (Some(a), Some(b)) = (kind(&source_type), kind(&target_type)) {
                    join((a, &source_id), (b, &target_id));
                }
            }
        }
        {
            let mut stmt = conn.prepare(&format!(
                "SELECT source_reference_id, target_reference_id FROM reference_relation \
                 WHERE deleted_at IS NULL AND source_reference_id IN ({SIGNAL_ENTITY_IDS})"
            ))?;
            let rows = stmt.query_map(params![canvas_id], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            })?;
            for row in rows {
                let (source, target) = row?;
                join(("reference", &source), ("reference", &target));
            }
        }
        let mut ids: BTreeSet<String> = tags.keys().cloned().collect();
        ids.extend(links.keys().cloned());
        Ok(ids
            .into_iter()
            .map(|item_id| CanvasItemSignals {
                tags: tags
                    .get(&item_id)
                    .map(|s| s.iter().cloned().collect())
                    .unwrap_or_default(),
                linked_item_ids: links
                    .get(&item_id)
                    .map(|s| s.iter().cloned().collect())
                    .unwrap_or_default(),
                item_id,
            })
            .collect())
    })
}

// --- Reading items for views of a canvas (prompt 4.6) -----------------------------------------

/// What a table shows about the source of an item: the title of what it stands for and whether
/// it can still be found, in words. An item with no source gives two empty strings.
pub(crate) fn source_summary(
    conn: &Connection,
    item: &CanvasItem,
) -> Result<(String, String), AppError> {
    let (Some(source_type), Some(source_id)) =
        (item.source_type.as_deref(), item.source_id.as_deref())
    else {
        return Ok((String::new(), String::new()));
    };
    let (status, fresh) = source_state(conn, source_type, source_id)?;
    let snapshot: Option<Value> = item
        .source_snapshot
        .as_deref()
        .and_then(|s| serde_json::from_str(s).ok());
    let from_snapshot = |key: &str| {
        snapshot
            .as_ref()
            .and_then(|v| v.get(key))
            .and_then(|v| v.as_str())
            .map(str::to_string)
    };
    let title = match source_type {
        // A highlight stands for a passage; the source shown is its paper.
        "annotation" => from_snapshot("referenceId")
            .and_then(|id| {
                conn.query_row(
                    "SELECT title FROM reference WHERE id = ?1",
                    params![id],
                    |r| r.get::<_, String>(0),
                )
                .optional()
                .ok()
                .flatten()
            })
            .or_else(|| from_snapshot("citationKey"))
            .unwrap_or_default(),
        _ => fresh
            .get("title")
            .and_then(|v| v.as_str())
            .map(str::to_string)
            .or_else(|| from_snapshot("title"))
            .unwrap_or_default(),
    };
    let words = match status {
        SourceStatus::Ok => "Linked",
        SourceStatus::InTrash => "In Trash",
        SourceStatus::Missing => "Source missing",
    };
    Ok((title, words.to_string()))
}

/// The words for an item type, as the canvas shows them.
pub fn item_type_label(item_type: &str) -> &'static str {
    match item_type {
        "card" => "Card",
        "note" => "Page",
        "reference" => "Paper",
        "highlight" => "Highlight",
        "image" => "Image",
        "database_view" => "Database",
        "section" => "Section",
        "sticky" => "Sticky note",
        "shape" => "Shape",
        "text" => "Text",
        "canvas" => "Canvas",
        _ => "Item",
    }
}

/// A one-line title for an item: its quote, its source's title or its own text.
pub(crate) fn item_title(item: &CanvasItem) -> String {
    let snapshot: Option<Value> = item
        .source_snapshot
        .as_deref()
        .and_then(|s| serde_json::from_str(s).ok());
    let from_snapshot = |key: &str| {
        snapshot
            .as_ref()
            .and_then(|v| v.get(key))
            .and_then(|v| v.as_str())
            .map(str::to_string)
    };
    let own = item
        .text_preview
        .as_deref()
        .or(item.content.as_deref())
        .unwrap_or("");
    let raw = match item.item_type.as_str() {
        "highlight" => from_snapshot("quote").unwrap_or_else(|| own.to_string()),
        "section" => item.content.clone().unwrap_or_default(),
        _ => from_snapshot("title").unwrap_or_else(|| own.to_string()),
    };
    let line: String = raw
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .unwrap_or("")
        .chars()
        .take(200)
        .collect();
    if line.is_empty() {
        "Untitled".to_string()
    } else {
        line
    }
}

/// The nodes and edges of some items of a canvas (prompt 4.6, R2). Nodes are the chosen items;
/// edges are the connectors between two of them (`connector`) and the links between their sources
/// (`link`, from `get_canvas_item_signals`). Nothing is stored.
pub fn get_canvas_selection_graph(
    db: &Db,
    canvas_id: &str,
    item_ids: &[String],
) -> Result<GraphData, AppError> {
    let signals = get_canvas_item_signals(db, canvas_id)?;
    db.with_reader(|conn| {
        read_canvas(conn, canvas_id)?;
        let wanted: HashSet<&str> = item_ids.iter().map(String::as_str).collect();
        let items = live_items(conn, canvas_id)?;
        let chosen: Vec<&CanvasItem> = items
            .iter()
            .filter(|i| wanted.contains(i.id.as_str()))
            .collect();
        let present: HashSet<&str> = chosen.iter().map(|i| i.id.as_str()).collect();
        let mut edges: Vec<GraphEdge> = Vec::new();
        for c in live_connectors(conn, canvas_id)? {
            if present.contains(c.from_item_id.as_str()) && present.contains(c.to_item_id.as_str())
            {
                edges.push(GraphEdge {
                    source: c.from_item_id,
                    target: c.to_item_id,
                    edge_type: "connector".to_string(),
                });
            }
        }
        for s in &signals {
            if !present.contains(s.item_id.as_str()) {
                continue;
            }
            for other in &s.linked_item_ids {
                // Each pair once, from the smaller id.
                if s.item_id.as_str() < other.as_str() && present.contains(other.as_str()) {
                    edges.push(GraphEdge {
                        source: s.item_id.clone(),
                        target: other.clone(),
                        edge_type: "link".to_string(),
                    });
                }
            }
        }
        let mut degree: HashMap<&str, u32> = HashMap::new();
        for e in &edges {
            *degree.entry(e.source.as_str()).or_default() += 1;
            *degree.entry(e.target.as_str()).or_default() += 1;
        }
        let nodes = chosen
            .iter()
            .map(|i| GraphNode {
                id: i.id.clone(),
                node_type: "canvas_item".to_string(),
                label: item_title(i),
                group: Some(item_type_label(&i.item_type).to_string()),
                degree: degree.get(i.id.as_str()).copied().unwrap_or(0),
            })
            .collect();
        Ok(GraphData { nodes, edges })
    })
}

// --- Canvas from a collection (prompt 4.6, R3) ------------------------------------------------

/// Cards laid out by the collection builder, in world units.
const BUILD_CARD_W: f64 = 260.0;
const BUILD_CARD_H: f64 = 130.0;
const BUILD_GAP: f64 = 24.0;
/// A paper's section holds its cards in this many columns.
const BUILD_SECTION_COLUMNS: usize = 3;
const BUILD_HEADER: f64 = 40.0;
const BUILD_PAD: f64 = 24.0;

struct BuildPaper {
    id: String,
    title: String,
    authors: String,
    year: Option<String>,
    citation_key: Option<String>,
}

struct BuildHighlight {
    id: String,
    attachment_id: String,
    page: i64,
    text: Option<String>,
    color: Option<String>,
    kind: String,
}

/// Makes one new canvas from a collection in one transaction: a `reference` item for every live
/// paper (papers in the Trash are skipped) in a deterministic grid, in alphabetical order. With
/// `include_highlights` every paper gets a titled section holding its card and its highlights.
/// References, collections and links are only read, never written, and an existing canvas is
/// never touched: running it again makes another canvas.
pub fn create_canvas_from_collection(
    db: &Db,
    input: CanvasFromCollectionInput,
) -> Result<CanvasFromCollection, AppError> {
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let name: String = tx
            .query_row(
                "SELECT name FROM collection WHERE id = ?1 AND workspace_id = ?2 \
                 AND deleted_at IS NULL",
                params![input.collection_id, input.workspace_id],
                |r| r.get(0),
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound {
                entity: "collection",
                id: input.collection_id.clone(),
            })?;

        // The collections whose papers are included.
        let cte = if input.include_subcollections {
            "WITH RECURSIVE sub(id) AS ( \
                 SELECT ?1 UNION \
                 SELECT c.id FROM collection c JOIN sub ON c.parent_id = sub.id \
                 WHERE c.deleted_at IS NULL)"
        } else {
            "WITH sub(id) AS (SELECT ?1)"
        };
        let papers: Vec<BuildPaper> = {
            let mut stmt = tx.prepare(&format!(
                "{} \
                 SELECT DISTINCT r.id, r.title, r.date, r.citation_key, \
                     coalesce((SELECT group_concat(coalesce(c.literal_name, \
                         trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))), ', ') \
                         FROM creator c WHERE c.reference_id = r.id AND c.deleted_at IS NULL), '') \
                 FROM reference r JOIN collection_item ci ON ci.reference_id = r.id \
                 WHERE ci.collection_id IN (SELECT id FROM sub) AND ci.deleted_at IS NULL \
                   AND r.workspace_id = ?2 AND r.deleted_at IS NULL \
                 ORDER BY r.title COLLATE NOCASE, r.id",
                cte
            ))?;
            let rows = stmt.query_map(params![input.collection_id, input.workspace_id], |r| {
                let date: Option<String> = r.get(2)?;
                let year = date
                    .as_deref()
                    .and_then(|d| d.get(0..4))
                    .filter(|y| y.chars().all(|c| c.is_ascii_digit()))
                    .map(str::to_string);
                Ok(BuildPaper {
                    id: r.get(0)?,
                    title: r.get(1)?,
                    year,
                    citation_key: r.get(3)?,
                    authors: r.get(4)?,
                })
            })?;
            rows.collect::<Result<_, _>>()?
        };

        // Highlights of those papers, in page order, grouped by paper.
        let mut highlights: HashMap<String, Vec<BuildHighlight>> = HashMap::new();
        let mut highlight_count: i64 = 0;
        if input.include_highlights && !papers.is_empty() {
            let mut stmt = tx.prepare(&format!(
                "{} \
                 SELECT at.reference_id, a.id, a.attachment_id, a.page_number, a.text, a.color, \
                     a.annotation_type \
                 FROM annotation a JOIN attachment at ON at.id = a.attachment_id \
                 WHERE at.deleted_at IS NULL AND a.deleted_at IS NULL \
                   AND at.reference_id IN ( \
                       SELECT DISTINCT ci.reference_id FROM collection_item ci \
                       WHERE ci.collection_id IN (SELECT id FROM sub) AND ci.deleted_at IS NULL) \
                 ORDER BY at.reference_id, a.page_number, a.created_at, a.id",
                cte
            ))?;
            let rows = stmt.query_map(params![input.collection_id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    BuildHighlight {
                        id: r.get(1)?,
                        attachment_id: r.get(2)?,
                        page: r.get(3)?,
                        text: r.get(4)?,
                        color: r.get(5)?,
                        kind: r.get(6)?,
                    },
                ))
            })?;
            for row in rows {
                let (reference_id, highlight) = row?;
                highlight_count += 1;
                highlights.entry(reference_id).or_default().push(highlight);
            }
        }

        let canvas_id = generate_uuidv7();
        let now = now_rfc3339();
        let order_key = {
            let last: Option<String> = tx
                .query_row(
                    "SELECT order_key FROM canvas WHERE workspace_id = ?1 AND deleted_at IS NULL \
                     ORDER BY order_key DESC, id DESC LIMIT 1",
                    params![input.workspace_id],
                    |r| r.get(0),
                )
                .optional()?;
            match last {
                Some(prev) => FractionalIndex::midpoint(Some(&prev), None),
                None => START_KEY.to_string(),
            }
        };
        tx.execute(
            "INSERT INTO canvas (id, workspace_id, name, description, viewport, icon, order_key, \
                 settings, created_at, updated_at, deleted_at, hlc) \
             VALUES (?1, ?2, ?3, NULL, NULL, NULL, ?4, '{}', ?5, ?5, NULL, ?6)",
            params![
                canvas_id,
                input.workspace_id,
                name.trim(),
                order_key,
                now,
                generate_hlc(NODE_ID)
            ],
        )?;

        let mut key: Option<String> = None;
        let mut next_key = || {
            let k = FractionalIndex::midpoint(key.as_deref(), None);
            key = Some(k.clone());
            k
        };
        let base = |item_type: &str, x: f64, y: f64, w: f64, h: f64, order_key: String| CanvasItem {
            id: generate_uuidv7(),
            workspace_id: input.workspace_id.clone(),
            canvas_id: canvas_id.clone(),
            item_type: item_type.to_string(),
            source_id: None,
            source_type: None,
            source_snapshot: None,
            x,
            y,
            width: w,
            height: h,
            content: None,
            style: None,
            order_key,
            parent_item_id: None,
            group_id: None,
            is_locked: false,
            text_preview: None,
            created_at: now.clone(),
            updated_at: now.clone(),
            deleted_at: None,
            hlc: generate_hlc(NODE_ID),
        };
        let reference_item = |p: &BuildPaper, item: CanvasItem| {
            let mut snapshot = Map::new();
            snapshot.insert("title".into(), Value::String(p.title.clone()));
            snapshot.insert("referenceId".into(), Value::String(p.id.clone()));
            if !p.authors.is_empty() {
                snapshot.insert("authors".into(), Value::String(p.authors.clone()));
            }
            if let Some(year) = &p.year {
                snapshot.insert("year".into(), Value::String(year.clone()));
            }
            if let Some(k) = &p.citation_key {
                snapshot.insert("citationKey".into(), Value::String(k.clone()));
            }
            CanvasItem {
                source_id: Some(p.id.clone()),
                source_type: Some("reference".into()),
                source_snapshot: Some(Value::Object(snapshot).to_string()),
                ..item
            }
        };

        let count = papers.len();
        let columns = ((count as f64).sqrt().ceil() as usize).clamp(1, 60);
        if !input.include_highlights {
            for (n, paper) in papers.iter().enumerate() {
                let x = (n % columns) as f64 * (BUILD_CARD_W + BUILD_GAP);
                let y = (n / columns) as f64 * (BUILD_CARD_H + BUILD_GAP);
                let item = reference_item(
                    paper,
                    base("reference", x, y, BUILD_CARD_W, BUILD_CARD_H, next_key()),
                );
                insert_item_row(&tx, &item)?;
            }
        } else {
            // One section per paper, laid out in rows; a row is as tall as its tallest section.
            let section_w = BUILD_PAD * 2.0
                + BUILD_SECTION_COLUMNS as f64 * BUILD_CARD_W
                + (BUILD_SECTION_COLUMNS as f64 - 1.0) * BUILD_GAP;
            let section_h = |highlights: usize| {
                let cells = 1 + highlights;
                let rows = cells.div_ceil(BUILD_SECTION_COLUMNS);
                BUILD_HEADER + BUILD_PAD * 2.0 + rows as f64 * BUILD_CARD_H
                    + (rows as f64 - 1.0) * BUILD_GAP
            };
            let section_columns = ((count as f64).sqrt().ceil() as usize).clamp(1, 12);
            let mut row_top = 0.0;
            let mut row_height = 0.0_f64;
            for (n, paper) in papers.iter().enumerate() {
                let col = n % section_columns;
                if col == 0 && n > 0 {
                    row_top += row_height + BUILD_GAP * 2.0;
                    row_height = 0.0;
                }
                let mine = highlights.get(&paper.id).map(Vec::as_slice).unwrap_or(&[]);
                let h = section_h(mine.len());
                row_height = row_height.max(h);
                let sx = col as f64 * (section_w + BUILD_GAP * 2.0);
                let mut section = base("section", sx, row_top, section_w, h, next_key());
                section.content = Some(paper.title.clone());
                section.style = Some(r#"{"layout":"grid"}"#.to_string());
                insert_item_row(&tx, &section)?;
                let cell = |i: usize| {
                    (
                        sx + BUILD_PAD + (i % BUILD_SECTION_COLUMNS) as f64 * (BUILD_CARD_W + BUILD_GAP),
                        row_top
                            + BUILD_HEADER
                            + BUILD_PAD
                            + (i / BUILD_SECTION_COLUMNS) as f64 * (BUILD_CARD_H + BUILD_GAP),
                    )
                };
                let (rx, ry) = cell(0);
                let mut card = reference_item(
                    paper,
                    base("reference", rx, ry, BUILD_CARD_W, BUILD_CARD_H, next_key()),
                );
                card.parent_item_id = Some(section.id.clone());
                insert_item_row(&tx, &card)?;
                for (i, hl) in mine.iter().enumerate() {
                    let (hx, hy) = cell(i + 1);
                    let mut snapshot = Map::new();
                    let quote = hl.text.clone().unwrap_or_default();
                    snapshot.insert("quote".into(), Value::String(quote.clone()));
                    snapshot.insert("pageNumber".into(), Value::from(hl.page));
                    snapshot.insert("referenceId".into(), Value::String(paper.id.clone()));
                    snapshot.insert("attachmentId".into(), Value::String(hl.attachment_id.clone()));
                    snapshot.insert("annotationType".into(), Value::String(hl.kind.clone()));
                    if let Some(color) = &hl.color {
                        snapshot.insert("color".into(), Value::String(color.clone()));
                    }
                    if let Some(k) = &paper.citation_key {
                        snapshot.insert("citationKey".into(), Value::String(k.clone()));
                    }
                    let mut item = base("highlight", hx, hy, BUILD_CARD_W, BUILD_CARD_H, next_key());
                    item.source_id = Some(hl.id.clone());
                    item.source_type = Some("annotation".into());
                    item.source_snapshot = Some(Value::Object(snapshot).to_string());
                    item.text_preview = cap_preview(Some(quote));
                    item.parent_item_id = Some(section.id.clone());
                    insert_item_row(&tx, &item)?;
                }
            }
        }
        tx.commit()?;
        let canvas = read_canvas(conn, &canvas_id)?;
        Ok(CanvasFromCollection {
            canvas,
            paper_count: count as i64,
            highlight_count,
        })
    })
}

// --- One step, one transaction ----------------------------------------------------------------

const DELETE_KIND_USER: &str = "user";
const DELETE_KIND_UNDO: &str = "undo";

fn read_item_opt(conn: &Connection, id: &str) -> Result<Option<CanvasItem>, AppError> {
    let mut stmt = conn.prepare_cached(&format!(
        "SELECT {ITEM_COLUMNS} FROM canvas_item WHERE id = ?1"
    ))?;
    Ok(stmt.query_row(params![id], map_item).optional()?)
}

fn read_connector_opt(conn: &Connection, id: &str) -> Result<Option<CanvasConnector>, AppError> {
    let mut stmt = conn.prepare_cached(&format!(
        "SELECT {CONNECTOR_COLUMNS} FROM canvas_connector WHERE id = ?1"
    ))?;
    Ok(stmt.query_row(params![id], map_connector).optional()?)
}

fn require_id(id: &Option<String>, what: &str) -> Result<String, AppError> {
    match id.as_deref().filter(|s| !s.is_empty()) {
        Some(id) => Ok(id.to_string()),
        None => Err(invalid(format!("Every {what} in a step needs an id."))),
    }
}

/// Writes one step of the canvas in one transaction: items and connectors created, restored or
/// overwritten, others deleted (soft), card text stored. Used for paste, duplicate, delete, and
/// for every undo and redo, so a step is never half written. Each written row gets a new HLC.
pub fn apply_canvas_changes(
    db: &Db,
    input: ApplyCanvasChangesInput,
) -> Result<ApplyCanvasChangesResult, AppError> {
    let kind = match input.delete_kind.as_deref() {
        None | Some("") | Some(DELETE_KIND_USER) => DELETE_KIND_USER,
        Some(DELETE_KIND_UNDO) => DELETE_KIND_UNDO,
        Some(other) => {
            return Err(invalid(format!(
                "Unknown delete kind '{other}'. Choose user or undo."
            )))
        }
    };
    for item in &input.put_items {
        require_id(&item.id, "item")?;
        validate_new_item(item)?;
    }
    for c in &input.put_connectors {
        require_id(&c.id, "connector")?;
    }
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let canvas = read_canvas(&tx, &input.canvas_id)?;
        if canvas.workspace_id != input.workspace_id {
            return Err(invalid("That canvas belongs to another workspace."));
        }
        if canvas.deleted_at.is_some() {
            return Err(invalid("That canvas is in the Trash. Restore it first."));
        }
        let now = now_rfc3339();
        let mut top: Option<String> = tx
            .query_row(
                "SELECT order_key FROM canvas_item WHERE canvas_id = ?1 AND deleted_at IS NULL \
                 ORDER BY order_key DESC, id DESC LIMIT 1",
                params![input.canvas_id],
                |r| r.get(0),
            )
            .optional()?;

        let mut item_ids: Vec<String> = Vec::with_capacity(input.put_items.len());
        for new in input.put_items {
            let id = require_id(&new.id, "item")?;
            if new.item_type == "canvas" {
                let child = new.source_id.as_deref().unwrap_or_default();
                if would_create_cycle(&tx, &input.canvas_id, child)? {
                    return Err(invalid(CYCLE_MESSAGE));
                }
            }
            let order_key = match new.order_key.clone().filter(|k| !k.is_empty()) {
                Some(k) => k,
                None => {
                    let k = FractionalIndex::midpoint(top.as_deref(), None);
                    top = Some(k.clone());
                    k
                }
            };
            match read_item_opt(&tx, &id)? {
                Some(existing) => {
                    if existing.canvas_id != input.canvas_id {
                        return Err(invalid("That item belongs to another canvas."));
                    }
                    if existing.item_type != new.item_type {
                        return Err(invalid("An item's type cannot change."));
                    }
                    tx.execute(
                        "UPDATE canvas_item SET source_snapshot = ?1, x = ?2, y = ?3, width = ?4, \
                             height = ?5, content = ?6, style = ?7, order_key = ?8, \
                             parent_item_id = ?9, group_id = ?10, is_locked = ?11, \
                             text_preview = ?12, deleted_at = NULL, delete_kind = NULL, \
                             updated_at = ?13, hlc = ?14 WHERE id = ?15",
                        params![
                            new.source_snapshot,
                            new.x,
                            new.y,
                            new.width,
                            new.height,
                            new.content,
                            new.style,
                            order_key,
                            new.parent_item_id.filter(|s| !s.is_empty()),
                            new.group_id.filter(|s| !s.is_empty()),
                            new.is_locked.unwrap_or(false) as i64,
                            cap_preview(new.text_preview),
                            now,
                            generate_hlc(NODE_ID),
                            id,
                        ],
                    )?;
                }
                None => {
                    let item = CanvasItem {
                        id: id.clone(),
                        workspace_id: input.workspace_id.clone(),
                        canvas_id: input.canvas_id.clone(),
                        item_type: new.item_type,
                        source_id: new.source_id,
                        source_type: new.source_type,
                        source_snapshot: new.source_snapshot,
                        x: new.x,
                        y: new.y,
                        width: new.width,
                        height: new.height,
                        content: new.content,
                        style: new.style,
                        order_key,
                        parent_item_id: new.parent_item_id.filter(|s| !s.is_empty()),
                        group_id: new.group_id.filter(|s| !s.is_empty()),
                        is_locked: new.is_locked.unwrap_or(false),
                        text_preview: cap_preview(new.text_preview),
                        created_at: now.clone(),
                        updated_at: now.clone(),
                        deleted_at: None,
                        hlc: generate_hlc(NODE_ID),
                    };
                    insert_item_row(&tx, &item)?;
                }
            }
            item_ids.push(id);
        }
        // Sections may be written in the same step as their members, so membership is checked
        // once every row exists.
        let mut items = Vec::with_capacity(item_ids.len());
        for id in &item_ids {
            let item = read_item(&tx, id)?;
            check_parent_section(
                &tx,
                &item.canvas_id,
                &item.id,
                item.parent_item_id.as_deref(),
            )?;
            items.push(item);
        }

        let mut connectors = Vec::with_capacity(input.put_connectors.len());
        for new in input.put_connectors {
            let id = require_id(&new.id, "connector")?;
            let from_side = new.from_side.unwrap_or_else(|| "auto".into());
            let to_side = new.to_side.unwrap_or_else(|| "auto".into());
            let route = new.route.unwrap_or_else(|| "curve".into());
            let arrow_start = new.arrow_start.unwrap_or_else(|| "none".into());
            let arrow_end = new.arrow_end.unwrap_or_else(|| "arrow".into());
            let line_style = new.line_style.unwrap_or_else(|| "solid".into());
            let label = new.label.filter(|s| !s.is_empty());
            let color = new.color.filter(|s| !s.is_empty());
            validate_connector_fields(
                &from_side,
                &to_side,
                &route,
                &arrow_start,
                &arrow_end,
                &line_style,
                color.as_deref(),
            )?;
            check_endpoints(&tx, &input.canvas_id, &new.from_item_id, &new.to_item_id)?;
            if read_connector_opt(&tx, &id)?.is_some() {
                tx.execute(
                    "UPDATE canvas_connector SET from_item_id = ?1, to_item_id = ?2, \
                         from_side = ?3, to_side = ?4, route = ?5, label = ?6, arrow_start = ?7, \
                         arrow_end = ?8, line_style = ?9, color = ?10, deleted_at = NULL, \
                         delete_kind = NULL, updated_at = ?11, hlc = ?12 WHERE id = ?13",
                    params![
                        new.from_item_id,
                        new.to_item_id,
                        from_side,
                        to_side,
                        route,
                        label,
                        arrow_start,
                        arrow_end,
                        line_style,
                        color,
                        now,
                        generate_hlc(NODE_ID),
                        id,
                    ],
                )?;
            } else {
                insert_connector_row(
                    &tx,
                    &CanvasConnector {
                        id: id.clone(),
                        workspace_id: input.workspace_id.clone(),
                        canvas_id: input.canvas_id.clone(),
                        from_item_id: new.from_item_id,
                        to_item_id: new.to_item_id,
                        from_side,
                        to_side,
                        route,
                        label,
                        arrow_start,
                        arrow_end,
                        line_style,
                        color,
                        created_at: now.clone(),
                        updated_at: now.clone(),
                        deleted_at: None,
                        hlc: generate_hlc(NODE_ID),
                    },
                )?;
            }
            connectors.push(read_connector(&tx, &id)?);
        }

        for id in &input.delete_connector_ids {
            read_connector(&tx, id)?;
            tx.execute(
                "UPDATE canvas_connector SET deleted_at = ?1, delete_kind = ?2, updated_at = ?1, \
                     hlc = ?3 WHERE id = ?4 AND deleted_at IS NULL",
                params![now, kind, generate_hlc(NODE_ID), id],
            )?;
        }
        for id in &input.delete_item_ids {
            let existing = read_item(&tx, id)?;
            if existing.canvas_id != input.canvas_id {
                return Err(invalid("That item belongs to another canvas."));
            }
            tx.execute(
                "UPDATE canvas_item SET deleted_at = ?1, delete_kind = ?2, updated_at = ?1, \
                     hlc = ?3 WHERE id = ?4 AND deleted_at IS NULL",
                params![now, kind, generate_hlc(NODE_ID), id],
            )?;
        }
        for text in input.card_text {
            save_yjs_update(&tx, text)?;
        }
        tx.commit()?;
        Ok(ApplyCanvasChangesResult { items, connectors })
    })
}

// --- Trash entries for deleted items ----------------------------------------------------------

/// A short description of an item for the Trash list.
fn trash_title(text_preview: Option<String>, item_type: &str) -> String {
    let first = text_preview
        .as_deref()
        .and_then(|t| t.lines().map(str::trim).find(|l| !l.is_empty()))
        .map(|l| l.chars().take(60).collect::<String>());
    first.unwrap_or_else(|| item_type.replace('_', " "))
}

/// What was deleted from live canvases, one entry per delete step, newest first. Rows hidden
/// because their creation was undone (`delete_kind = 'undo'`) are not listed.
pub fn trashed_canvas_items(
    conn: &Connection,
    workspace_id: &str,
) -> Result<Vec<TrashedCanvasItems>, AppError> {
    let mut entries: std::collections::BTreeMap<(String, String), TrashedCanvasItems> =
        std::collections::BTreeMap::new();
    let mut stmt = conn.prepare(
        "SELECT i.canvas_id, c.name, i.deleted_at, i.text_preview, i.item_type \
         FROM canvas_item i JOIN canvas c ON c.id = i.canvas_id \
         WHERE i.workspace_id = ?1 AND i.deleted_at IS NOT NULL AND c.deleted_at IS NULL \
           AND COALESCE(i.delete_kind, 'user') = 'user' \
         ORDER BY i.deleted_at DESC, i.id",
    )?;
    let rows = stmt.query_map(params![workspace_id], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, Option<String>>(3)?,
            r.get::<_, String>(4)?,
        ))
    })?;
    for row in rows {
        let (canvas_id, canvas_name, deleted_at, preview, item_type) = row?;
        let entry = entries
            .entry((canvas_id.clone(), deleted_at.clone()))
            .or_insert_with(|| TrashedCanvasItems {
                canvas_id,
                canvas_name,
                deleted_at,
                item_count: 0,
                connector_count: 0,
                titles: Vec::new(),
            });
        entry.item_count += 1;
        if entry.titles.len() < 3 {
            entry.titles.push(trash_title(preview, &item_type));
        }
    }
    let mut stmt = conn.prepare(
        "SELECT k.canvas_id, c.name, k.deleted_at FROM canvas_connector k \
         JOIN canvas c ON c.id = k.canvas_id \
         WHERE k.workspace_id = ?1 AND k.deleted_at IS NOT NULL AND c.deleted_at IS NULL \
           AND COALESCE(k.delete_kind, 'user') = 'user'",
    )?;
    let rows = stmt.query_map(params![workspace_id], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
        ))
    })?;
    for row in rows {
        let (canvas_id, canvas_name, deleted_at) = row?;
        entries
            .entry((canvas_id.clone(), deleted_at.clone()))
            .or_insert_with(|| TrashedCanvasItems {
                canvas_id,
                canvas_name,
                deleted_at,
                item_count: 0,
                connector_count: 0,
                titles: Vec::new(),
            })
            .connector_count += 1;
    }
    let mut list: Vec<TrashedCanvasItems> = entries.into_values().collect();
    list.sort_by(|a, b| b.deleted_at.cmp(&a.deleted_at));
    Ok(list)
}

/// Puts back everything one delete step took, at the stored positions, in one transaction.
/// Returns how many items came back.
pub fn restore_canvas_trash_entry(
    db: &Db,
    canvas_id: &str,
    deleted_at: &str,
) -> Result<i64, AppError> {
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let canvas = read_canvas(&tx, canvas_id)?;
        if canvas.deleted_at.is_some() {
            return Err(invalid("That canvas is in the Trash. Restore it first."));
        }
        let now = now_rfc3339();
        let mut stmt = tx.prepare(
            "SELECT id, item_type, source_id FROM canvas_item \
             WHERE canvas_id = ?1 AND deleted_at = ?2 AND COALESCE(delete_kind, 'user') = 'user'",
        )?;
        let rows: Vec<(String, String, Option<String>)> = stmt
            .query_map(params![canvas_id, deleted_at], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?))
            })?
            .collect::<Result<_, _>>()?;
        drop(stmt);
        if rows.is_empty() {
            let any_connector: bool = tx
                .prepare(
                    "SELECT 1 FROM canvas_connector WHERE canvas_id = ?1 AND deleted_at = ?2 \
                     AND COALESCE(delete_kind, 'user') = 'user'",
                )?
                .exists(params![canvas_id, deleted_at])?;
            if !any_connector {
                return Err(not_found("Trash entry", deleted_at));
            }
        }
        for (id, item_type, source_id) in &rows {
            if item_type == "canvas" {
                if let Some(child) = source_id {
                    if would_create_cycle(&tx, canvas_id, child)? {
                        return Err(invalid(CYCLE_MESSAGE));
                    }
                }
            }
            tx.execute(
                "UPDATE canvas_item SET deleted_at = NULL, delete_kind = NULL, updated_at = ?1, \
                     hlc = ?2 WHERE id = ?3",
                params![now, generate_hlc(NODE_ID), id],
            )?;
        }
        tx.execute(
            "UPDATE canvas_connector SET deleted_at = NULL, delete_kind = NULL, updated_at = ?1, \
                 hlc = ?2 WHERE canvas_id = ?3 AND deleted_at = ?4 \
                 AND COALESCE(delete_kind, 'user') = 'user'",
            params![now, generate_hlc(NODE_ID), canvas_id, deleted_at],
        )?;
        tx.commit()?;
        Ok(rows.len() as i64)
    })
}

/// Removes rows from the database for good, with their card text. `ids` are items in the Trash.
fn remove_item_rows(conn: &Connection, ids: &[String]) -> Result<(), AppError> {
    for id in ids {
        for table in ["canvas_item_yjs_snapshot", "canvas_item_yjs_update"] {
            conn.execute(
                &format!("DELETE FROM {table} WHERE item_id = ?1"),
                params![id],
            )?;
        }
        conn.execute(
            "DELETE FROM canvas_connector WHERE from_item_id = ?1 OR to_item_id = ?1",
            params![id],
        )?;
        conn.execute("DELETE FROM canvas_item WHERE id = ?1", params![id])?;
    }
    Ok(())
}

/// Permanently removes one Trash entry (the items and connectors one delete step took), inside
/// the caller's transaction. Refuses anything that is not in the Trash. Returns the item count.
pub fn purge_canvas_trash_entry(
    conn: &Connection,
    canvas_id: &str,
    deleted_at: &str,
) -> Result<i64, AppError> {
    let mut stmt = conn.prepare(
        "SELECT id FROM canvas_item WHERE canvas_id = ?1 AND deleted_at = ?2 \
         AND COALESCE(delete_kind, 'user') = 'user'",
    )?;
    let ids: Vec<String> = stmt
        .query_map(params![canvas_id, deleted_at], |r| r.get(0))?
        .collect::<Result<_, _>>()?;
    drop(stmt);
    let connectors = conn.execute(
        "DELETE FROM canvas_connector WHERE canvas_id = ?1 AND deleted_at = ?2 \
         AND COALESCE(delete_kind, 'user') = 'user'",
        params![canvas_id, deleted_at],
    )?;
    if ids.is_empty() && connectors == 0 {
        return Err(not_found("Trash entry", deleted_at));
    }
    remove_item_rows(conn, &ids)?;
    Ok(ids.len() as i64)
}

/// Removes items that have been hidden longer than `cutoff` allows, whether the person deleted
/// them or undid their creation. Returns how many items were removed. Canvases in the Trash are
/// handled with the canvas.
pub fn purge_expired_canvas_items(conn: &Connection, cutoff: &str) -> Result<i64, AppError> {
    let mut stmt = conn.prepare(
        "SELECT i.id FROM canvas_item i JOIN canvas c ON c.id = i.canvas_id \
         WHERE i.deleted_at IS NOT NULL AND i.deleted_at < ?1 AND c.deleted_at IS NULL",
    )?;
    let ids: Vec<String> = stmt
        .query_map(params![cutoff], |r| r.get(0))?
        .collect::<Result<_, _>>()?;
    drop(stmt);
    conn.execute(
        "DELETE FROM canvas_connector WHERE deleted_at IS NOT NULL AND deleted_at < ?1",
        params![cutoff],
    )?;
    remove_item_rows(conn, &ids)?;
    Ok(ids.len() as i64)
}

/// How many items are old enough for `purge_expired_canvas_items`.
pub fn count_expired_canvas_items(conn: &Connection, cutoff: &str) -> Result<i64, AppError> {
    Ok(conn.query_row(
        "SELECT COUNT(*) FROM canvas_item i JOIN canvas c ON c.id = i.canvas_id \
         WHERE i.deleted_at IS NOT NULL AND i.deleted_at < ?1 AND c.deleted_at IS NULL",
        params![cutoff],
        |r| r.get(0),
    )?)
}
