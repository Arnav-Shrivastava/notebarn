// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Where an AI-filled cell came from: the passages, the model and whether the person has checked
//! it. The value itself lives in the row as always.
//!
//! A cell shows the "AI-generated, check source" marker only while its value is still the one
//! written here. Typing over it makes the value the person's own and the marker goes without any
//! change in this table, and undoing the edit brings it back.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

use crate::db::databases::NODE_ID;
use crate::db::Db;
use crate::error::AppError;
use crate::models::{generate_hlc, generate_uuidv7, now_rfc3339};

/// W3C TextQuote: the words and a little around them, enough to find them again on the page.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct TextQuote {
    pub exact: String,
    pub prefix: String,
    pub suffix: String,
}

/// A passage a cell was read from.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CellPassage {
    pub attachment_id: String,
    pub reference_id: Option<String>,
    #[ts(type = "number")]
    pub page: i64,
    #[ts(type = "number")]
    pub char_start: i64,
    #[ts(type = "number")]
    pub char_end: i64,
    /// The words the model quoted, found on the page. None when they could not be found, so the
    /// link opens the page and does not pretend to mark a passage.
    pub anchor: Option<TextQuote>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum ProvenanceState {
    Unconfirmed,
    Confirmed,
}

impl ProvenanceState {
    fn as_str(self) -> &'static str {
        match self {
            Self::Unconfirmed => "unconfirmed",
            Self::Confirmed => "confirmed",
        }
    }

    fn parse(text: &str) -> Self {
        if text == "confirmed" {
            Self::Confirmed
        } else {
            Self::Unconfirmed
        }
    }
}

/// What the table shows for one AI-filled cell.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CellProvenance {
    pub id: String,
    pub row_id: String,
    pub property_id: String,
    /// The value the AI wrote (null when the paper does not say). The marker shows only while the
    /// cell still holds this.
    #[ts(type = "unknown")]
    pub value: Value,
    pub passages: Vec<CellPassage>,
    pub model: String,
    pub state: ProvenanceState,
    pub note: Option<String>,
    /// True when the fill replaced a value, which "Undo fill" puts back.
    pub replaced: bool,
    pub updated_at: String,
}

pub struct NewProvenance<'a> {
    pub workspace_id: &'a str,
    pub row_id: &'a str,
    pub property_id: &'a str,
    pub value: &'a Value,
    pub passages: &'a [CellPassage],
    pub model: &'a str,
    pub note: Option<&'a str>,
    pub previous: Option<&'a Value>,
}

const COLUMNS: &str = "id, row_id, property_id, value_json, passages_json, model, state, note, \
     previous_value_json IS NOT NULL, updated_at";

fn from_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<CellProvenance> {
    let value: String = r.get(3)?;
    let passages: String = r.get(4)?;
    let state: String = r.get(6)?;
    Ok(CellProvenance {
        id: r.get(0)?,
        row_id: r.get(1)?,
        property_id: r.get(2)?,
        value: serde_json::from_str(&value).unwrap_or(Value::Null),
        passages: serde_json::from_str(&passages).unwrap_or_default(),
        model: r.get(5)?,
        state: ProvenanceState::parse(&state),
        note: r.get(7)?,
        replaced: r.get(8)?,
        updated_at: r.get(9)?,
    })
}

/// Takes over a cell's record: the earlier one (if any) is removed and the new one starts as
/// unconfirmed. Called before the cell's value is written, so a failure between the two leaves a
/// record that does not match the cell, which shows nothing, and never a value with no marker.
pub fn record(conn: &Connection, new: &NewProvenance<'_>) -> Result<String, AppError> {
    let now = now_rfc3339();
    conn.execute(
        "UPDATE ai_cell_provenance SET deleted_at = ?1, updated_at = ?1 \
         WHERE row_id = ?2 AND property_id = ?3 AND deleted_at IS NULL",
        params![now, new.row_id, new.property_id],
    )?;
    let id = generate_uuidv7();
    conn.execute(
        "INSERT INTO ai_cell_provenance (id, workspace_id, row_id, property_id, value_json, \
         passages_json, model, state, note, previous_value_json, created_at, updated_at, hlc) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'unconfirmed', ?8, ?9, ?10, ?10, ?11)",
        params![
            id,
            new.workspace_id,
            new.row_id,
            new.property_id,
            new.value.to_string(),
            serde_json::to_string(new.passages).map_err(|e| AppError::Internal(e.to_string()))?,
            new.model,
            new.note,
            new.previous.map(Value::to_string),
            now,
            generate_hlc(NODE_ID),
        ],
    )?;
    Ok(id)
}

/// The live records of a database's rows.
pub fn list(db: &Db, database_id: &str) -> Result<Vec<CellProvenance>, AppError> {
    db.with_reader(|conn| {
        let mut statement = conn.prepare(&format!(
            "SELECT {COLUMNS} FROM ai_cell_provenance p \
             WHERE p.deleted_at IS NULL \
               AND p.row_id IN (SELECT id FROM row WHERE database_id = ?1 AND deleted_at IS NULL)"
        ))?;
        let rows = statement
            .query_map(params![database_id], from_row)?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    })
}

pub fn get(conn: &Connection, id: &str) -> Result<Option<CellProvenance>, AppError> {
    Ok(conn
        .query_row(
            &format!(
                "SELECT {COLUMNS} FROM ai_cell_provenance WHERE id = ?1 AND deleted_at IS NULL"
            ),
            params![id],
            from_row,
        )
        .optional()?)
}

/// The live record of one cell.
pub fn for_cell(
    conn: &Connection,
    row_id: &str,
    property_id: &str,
) -> Result<Option<CellProvenance>, AppError> {
    Ok(conn
        .query_row(
            &format!(
                "SELECT {COLUMNS} FROM ai_cell_provenance \
                 WHERE row_id = ?1 AND property_id = ?2 AND deleted_at IS NULL"
            ),
            params![row_id, property_id],
            from_row,
        )
        .optional()?)
}

/// What the cell held before the live record's fill replaced it, if anything.
pub fn previous_value(
    conn: &Connection,
    row_id: &str,
    property_id: &str,
) -> Result<Option<Value>, AppError> {
    let stored: Option<Option<String>> = conn
        .query_row(
            "SELECT previous_value_json FROM ai_cell_provenance \
             WHERE row_id = ?1 AND property_id = ?2 AND deleted_at IS NULL",
            params![row_id, property_id],
            |r| r.get(0),
        )
        .optional()?;
    Ok(stored
        .flatten()
        .and_then(|text| serde_json::from_str(&text).ok()))
}

/// Marks a cell confirmed or unconfirmed (the same call undoes a confirmation).
pub fn set_state(db: &Db, id: &str, state: ProvenanceState) -> Result<CellProvenance, AppError> {
    db.with_writer(|conn| {
        let changed = conn.execute(
            "UPDATE ai_cell_provenance SET state = ?1, updated_at = ?2 \
             WHERE id = ?3 AND deleted_at IS NULL",
            params![state.as_str(), now_rfc3339(), id],
        )?;
        if changed == 0 {
            return Err(AppError::NotFound {
                entity: "ai_cell_provenance",
                id: id.to_string(),
            });
        }
        get(conn, id)?.ok_or_else(|| AppError::NotFound {
            entity: "ai_cell_provenance",
            id: id.to_string(),
        })
    })
}

/// Confirms every unconfirmed cell of a row whose value is still the AI's. Returns the records
/// that changed, so the table can undo it.
pub fn confirm_row(db: &Db, row_id: &str) -> Result<Vec<CellProvenance>, AppError> {
    db.with_writer(|conn| {
        let values: Option<String> = conn
            .query_row(
                "SELECT values_json FROM row WHERE id = ?1 AND deleted_at IS NULL",
                params![row_id],
                |r| r.get(0),
            )
            .optional()?;
        let values: serde_json::Map<String, Value> = values
            .as_deref()
            .and_then(|v| serde_json::from_str(v).ok())
            .ok_or_else(|| AppError::NotFound {
                entity: "row",
                id: row_id.to_string(),
            })?;
        let mut statement = conn.prepare(&format!(
            "SELECT {COLUMNS} FROM ai_cell_provenance \
             WHERE row_id = ?1 AND state = 'unconfirmed' AND deleted_at IS NULL"
        ))?;
        let open = statement
            .query_map(params![row_id], from_row)?
            .collect::<Result<Vec<_>, _>>()?;
        drop(statement);
        let mut confirmed = Vec::new();
        for record in open {
            let current = values.get(&record.property_id).unwrap_or(&Value::Null);
            if !same_value(current, &record.value) || record.value.is_null() {
                continue;
            }
            conn.execute(
                "UPDATE ai_cell_provenance SET state = 'confirmed', updated_at = ?1 WHERE id = ?2",
                params![now_rfc3339(), record.id],
            )?;
            confirmed.push(CellProvenance {
                state: ProvenanceState::Confirmed,
                ..record
            });
        }
        Ok(confirmed)
    })
}

/// Takes an AI fill back: the cell goes back to what it held before (empty, or the value the
/// person chose to replace) and its record is removed. A cell the person has edited since is left
/// as it is, because it is theirs now. Returns the value the cell holds afterwards when it was
/// changed.
pub fn undo_fill(db: &Db, id: &str) -> Result<Option<Value>, AppError> {
    let found = db.with_reader(|conn| {
        let record = get(conn, id)?;
        let Some(record) = record else {
            return Ok(None);
        };
        let previous: Option<String> = conn.query_row(
            "SELECT previous_value_json FROM ai_cell_provenance WHERE id = ?1",
            params![id],
            |r| r.get(0),
        )?;
        let stored: Option<String> = conn
            .query_row(
                "SELECT values_json FROM row WHERE id = ?1 AND deleted_at IS NULL",
                params![record.row_id],
                |r| r.get(0),
            )
            .optional()?;
        Ok(Some((record, previous, stored)))
    })?;
    let Some((record, previous, stored)) = found else {
        return Ok(None);
    };
    let cells: serde_json::Map<String, Value> = stored
        .as_deref()
        .and_then(|v| serde_json::from_str(v).ok())
        .unwrap_or_default();
    let current = cells.get(&record.property_id).unwrap_or(&Value::Null);
    let restored = if same_value(current, &record.value) && !record.value.is_null() {
        let before: Value = previous
            .as_deref()
            .and_then(|p| serde_json::from_str(p).ok())
            .unwrap_or(Value::Null);
        let mut values = serde_json::Map::new();
        values.insert(record.property_id.clone(), before.clone());
        crate::db::databases::update_row(
            db,
            &record.row_id,
            crate::models::UpdateRowInput { values },
        )?;
        Some(before)
    } else {
        None
    };
    db.with_writer(|conn| {
        let now = now_rfc3339();
        conn.execute(
            "UPDATE ai_cell_provenance SET deleted_at = ?1, updated_at = ?1 WHERE id = ?2",
            params![now, id],
        )?;
        Ok(())
    })?;
    Ok(restored)
}

/// Whether two cell values are the same: numbers by value (120 and 120.0), the rest as they are,
/// and empty text the same as nothing.
pub fn same_value(a: &Value, b: &Value) -> bool {
    let empty = |v: &Value| v.is_null() || v.as_str().is_some_and(|s| s.trim().is_empty());
    if empty(a) && empty(b) {
        return true;
    }
    match (a.as_f64(), b.as_f64()) {
        (Some(x), Some(y)) => (x - y).abs() < f64::EPSILON,
        _ => a == b,
    }
}
