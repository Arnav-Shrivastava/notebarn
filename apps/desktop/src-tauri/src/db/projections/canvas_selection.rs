// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! A read-only table of some items of a canvas (prompt 4.6, R1).
//!
//! "Open selection as table" makes a hidden database for the session, a built-in one like the
//! References database, whose rows are the canvas items that were selected. It copies nothing: each
//! query reads the items and their sources again, so a rename or a move on the canvas shows the next
//! time the table is read. The set of item ids lives in memory for the session; closing the table (or
//! the next start of the app) removes the hidden database.

use crate::db::canvas::{item_title, item_type_label, live_items, read_canvas, source_summary};
use crate::db::database_query::{run_query_on, CellMap, DatabaseProvider, RowSource};
use crate::db::databases::{fetch_database, insert_property, load_properties, NODE_ID};
use crate::db::property_types::PropertyKind;
use crate::db::Db;
use crate::error::AppError;
use crate::models::{
    generate_hlc, generate_uuidv7, now_rfc3339, CanvasItem, Database, Property, QueryResult,
    QuerySpec,
};
use rusqlite::{params, Connection};
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};

pub const DATABASE_ID_PREFIX: &str = "db-canvas-selection-";
const READ_ONLY_CONFIG: &str = r#"{"readOnly":true}"#;
/// The most items one table can show.
const MAX_ITEMS: usize = 20_000;

/// The properties of a selection table, in order: name and kind.
pub const FIELDS: [(&str, PropertyKind); 8] = [
    ("Type", PropertyKind::Text),
    ("Title or text", PropertyKind::Title),
    ("Source", PropertyKind::Text),
    ("Source status", PropertyKind::Text),
    ("Section", PropertyKind::Text),
    ("Colour", PropertyKind::Text),
    ("Page", PropertyKind::Number),
    ("Updated", PropertyKind::Text),
];

struct Selection {
    canvas_id: String,
    item_ids: Vec<String>,
}

/// Open selection tables by database id. Session state: it is not stored.
static SELECTIONS: LazyLock<Mutex<HashMap<String, Selection>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

pub fn is_selection_database(id: &str) -> bool {
    id.starts_with(DATABASE_ID_PREFIX)
}

/// The rows of a selection table in the shape the query engine reads: the canvas, the ids and the
/// computed cell values.
pub struct CanvasSource<'a> {
    pub canvas_id: &'a str,
    pub ids_json: String,
    pub cells: &'a CellMap,
}

fn snapshot_field(item: &CanvasItem, key: &str) -> Option<Value> {
    let value: Value = serde_json::from_str(item.source_snapshot.as_deref()?).ok()?;
    value.get(key).cloned().filter(|v| !v.is_null())
}

/// The values shown for each item of the selection, by item id then property id.
fn cells_for(
    conn: &Connection,
    properties: &[Property],
    canvas_id: &str,
    ids: &[String],
) -> Result<CellMap, AppError> {
    let property = |name: &str| {
        properties
            .iter()
            .find(|p| p.name == name)
            .map(|p| p.id.clone())
    };
    let items = live_items(conn, canvas_id)?;
    let by_id: HashMap<&str, &CanvasItem> = items.iter().map(|i| (i.id.as_str(), i)).collect();
    let mut cells = CellMap::new();
    for id in ids {
        let Some(item) = by_id.get(id.as_str()) else {
            continue;
        };
        let mut row = Map::new();
        let mut put = |name: &str, value: Value| {
            if let Some(pid) = property(name) {
                row.insert(pid, value);
            }
        };
        put("Type", json!(item_type_label(&item.item_type)));
        put("Title or text", json!(item_title(item)));
        let (source, status) = source_summary(conn, item)?;
        put("Source", json!(source));
        put("Source status", json!(status));
        let section = item
            .parent_item_id
            .as_deref()
            .and_then(|p| by_id.get(p))
            .and_then(|s| s.content.clone())
            .unwrap_or_default();
        put("Section", json!(section));
        let color = item
            .style
            .as_deref()
            .and_then(|s| serde_json::from_str::<Value>(s).ok())
            .and_then(|v| v.get("color").and_then(|c| c.as_str().map(str::to_string)))
            .unwrap_or_default();
        put("Colour", json!(color));
        put(
            "Page",
            snapshot_field(item, "pageNumber").unwrap_or(Value::Null),
        );
        put("Updated", json!(item.updated_at));
        cells.insert(item.id.clone(), row);
    }
    Ok(cells)
}

/// The provider the query engine asks for databases whose id starts with the selection prefix.
pub struct CanvasSelectionProjection;

impl DatabaseProvider for CanvasSelectionProjection {
    fn handles(&self, database: &Database) -> bool {
        is_selection_database(&database.id)
    }

    fn query(
        &self,
        conn: &Connection,
        database: &Database,
        spec: &QuerySpec,
    ) -> Result<QueryResult, AppError> {
        let (canvas_id, ids) = {
            let selections = SELECTIONS.lock().expect("selection lock");
            let selection = selections.get(&database.id).ok_or_else(|| {
                AppError::Validation(
                    "This selection was closed. Select the items on the canvas and open it again."
                        .into(),
                )
            })?;
            (selection.canvas_id.clone(), selection.item_ids.clone())
        };
        let properties = load_properties(conn, &database.id)?;
        let cells = cells_for(conn, &properties, &canvas_id, &ids)?;
        let source = CanvasSource {
            canvas_id: &canvas_id,
            ids_json: Value::from(ids).to_string(),
            cells: &cells,
        };
        run_query_on(
            conn,
            RowSource::Canvas(&source),
            &database.id,
            &properties,
            spec,
        )
    }
}

/// Makes the hidden database for a selection and returns it. A canvas that is not on the
/// workspace, or no items, is refused. Leftovers from an earlier session are removed first.
pub fn open_selection_table(
    db: &Db,
    workspace_id: &str,
    canvas_id: &str,
    item_ids: Vec<String>,
) -> Result<Database, AppError> {
    if item_ids.is_empty() {
        return Err(AppError::Validation(
            "Select at least one item on the canvas first.".into(),
        ));
    }
    if item_ids.len() > MAX_ITEMS {
        return Err(AppError::Validation(format!(
            "A table can show up to {MAX_ITEMS} items. Select fewer."
        )));
    }
    let database = db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let canvas = read_canvas(&tx, canvas_id)?;
        if canvas.workspace_id != workspace_id || canvas.deleted_at.is_some() {
            return Err(AppError::Validation(
                "That canvas is not available. Open it from the sidebar and try again.".into(),
            ));
        }
        purge_stale(&tx)?;
        let id = format!("{DATABASE_ID_PREFIX}{}", generate_uuidv7());
        let now = now_rfc3339();
        tx.execute(
            "INSERT INTO database (id, workspace_id, name, description, is_builtin, icon, \
                 created_at, updated_at, hlc) VALUES (?1, ?2, ?3, NULL, 1, 'layout-grid', ?4, ?4, ?5)",
            params![
                id,
                workspace_id,
                format!("Selection from {}", canvas.name),
                now,
                generate_hlc(NODE_ID)
            ],
        )?;
        let database = fetch_database(&tx, &id)?;
        for (name, kind) in FIELDS {
            insert_property(
                &tx,
                &database,
                name,
                kind,
                Some(READ_ONLY_CONFIG.to_string()),
                true,
                None,
            )?;
        }
        tx.execute(
            "INSERT INTO view (id, workspace_id, database_id, name, view_type, position, \
                 created_at, updated_at, hlc) VALUES (?1, ?2, ?3, 'Selection', 'table', 1.0, ?4, ?4, ?5)",
            params![
                generate_uuidv7(),
                workspace_id,
                id,
                now,
                generate_hlc(NODE_ID)
            ],
        )?;
        tx.commit()?;
        Ok(database)
    })?;
    SELECTIONS.lock().expect("selection lock").insert(
        database.id.clone(),
        Selection {
            canvas_id: canvas_id.to_string(),
            item_ids,
        },
    );
    Ok(database)
}

/// Removes hidden selection databases that are not open in this session.
fn purge_stale(conn: &Connection) -> Result<(), AppError> {
    let open: Vec<String> = SELECTIONS
        .lock()
        .expect("selection lock")
        .keys()
        .cloned()
        .collect();
    let mut stmt = conn.prepare("SELECT id FROM database WHERE id LIKE 'db-canvas-selection-%'")?;
    let stale: Vec<String> = stmt
        .query_map([], |r| r.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?
        .into_iter()
        .filter(|id| !open.contains(id))
        .collect();
    for id in stale {
        remove_database(conn, &id)?;
    }
    Ok(())
}

fn remove_database(conn: &Connection, id: &str) -> Result<(), AppError> {
    conn.execute("DELETE FROM view WHERE database_id = ?1", params![id])?;
    conn.execute("DELETE FROM property WHERE database_id = ?1", params![id])?;
    conn.execute("DELETE FROM database WHERE id = ?1", params![id])?;
    Ok(())
}

/// Closes a selection table: its set is forgotten and its hidden database removed. Nothing a
/// person wrote is lost, because the table holds only what was derived from the canvas.
pub fn close_selection_table(db: &Db, database_id: &str) -> Result<(), AppError> {
    if !is_selection_database(database_id) {
        return Err(AppError::Validation(
            "Only a selection table can be closed this way.".into(),
        ));
    }
    SELECTIONS
        .lock()
        .expect("selection lock")
        .remove(database_id);
    db.with_writer(|conn| remove_database(conn, database_id))
}
