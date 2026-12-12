// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! A manuscript's settings, kept per page in the settings table.

use rusqlite::{params, Connection, OptionalExtension};

use super::model::ManuscriptSettings;
use crate::error::AppError;
use crate::models::{generate_hlc, generate_uuidv7, now_rfc3339};

fn key(page_id: &str) -> String {
    format!("manuscript.{page_id}")
}

/// `None` when the page has not been set up as a manuscript.
pub fn load(
    conn: &Connection,
    workspace_id: &str,
    page_id: &str,
) -> Result<Option<ManuscriptSettings>, AppError> {
    let raw: Option<String> = conn
        .query_row(
            "SELECT value_json FROM settings \
             WHERE workspace_id = ?1 AND key = ?2 AND deleted_at IS NULL",
            params![workspace_id, key(page_id)],
            |row| row.get(0),
        )
        .optional()?;
    Ok(raw.and_then(|text| serde_json::from_str(&text).ok()))
}

pub fn save(
    conn: &Connection,
    workspace_id: &str,
    page_id: &str,
    settings: &ManuscriptSettings,
) -> Result<(), AppError> {
    let json = serde_json::to_string(settings)
        .map_err(|e| AppError::Internal(format!("Failed to serialize a setting: {e}")))?;
    let now = now_rfc3339();
    conn.execute(
        "INSERT INTO settings (id, workspace_id, key, value_json, created_at, updated_at, hlc) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6) \
         ON CONFLICT(coalesce(workspace_id, '__GLOBAL__'), key) DO UPDATE SET \
         value_json = excluded.value_json, updated_at = excluded.updated_at, \
         hlc = excluded.hlc, deleted_at = NULL",
        params![
            generate_uuidv7(),
            workspace_id,
            key(page_id),
            json,
            now,
            generate_hlc("node0"),
        ],
    )?;
    Ok(())
}
