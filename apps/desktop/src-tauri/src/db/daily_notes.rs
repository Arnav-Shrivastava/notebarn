// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Daily notes: one page per workspace and calendar day.
//!
//! The page content (today's tasks, the reading list) is built by the app, because page
//! documents are written by the editor's own format; this module owns the bookkeeping, which is
//! which page is the note of which day, and that those pages sit together under one parent.

use crate::db::pages::{create_page, get_page};
use crate::db::Db;
use crate::error::AppError;
use crate::models::{
    generate_hlc, generate_uuidv7, now_rfc3339, CreatePageInput, DailyNoteDay, DailyNoteResult,
    Page,
};
use chrono::NaiveDate;
use rusqlite::{params, Connection, OptionalExtension};
use std::sync::Mutex;

const PARENT_KEY: &str = "daily_notes.parent_page_id";
const PARENT_TITLE: &str = "Daily notes";

/// Two quick calls for the same day must not create two pages.
static CREATE_LOCK: Mutex<()> = Mutex::new(());

fn parse_date(date: &str) -> Result<NaiveDate, AppError> {
    NaiveDate::parse_from_str(date, "%Y-%m-%d")
        .map_err(|_| AppError::Validation("A daily note needs a date like 2026-11-20.".to_string()))
}

/// The page, unless it is gone or in the Trash.
fn live_page(db: &Db, page_id: &str) -> Result<Option<Page>, AppError> {
    match get_page(db, page_id) {
        Ok(page) if page.deleted_at.is_none() => Ok(Some(page)),
        Ok(_) | Err(AppError::NotFound { .. }) => Ok(None),
        Err(other) => Err(other),
    }
}

fn stored_parent(conn: &Connection, workspace_id: &str) -> Result<Option<String>, AppError> {
    let raw: Option<String> = conn
        .query_row(
            "SELECT value_json FROM settings \
             WHERE workspace_id = ?1 AND key = ?2 AND deleted_at IS NULL",
            params![workspace_id, PARENT_KEY],
            |r| r.get(0),
        )
        .optional()?;
    Ok(raw.and_then(|v| serde_json::from_str::<String>(&v).ok()))
}

fn remember_parent(db: &Db, workspace_id: &str, page_id: &str) -> Result<(), AppError> {
    db.with_writer(|conn| {
        let now = now_rfc3339();
        conn.execute(
            "INSERT INTO settings (id, workspace_id, key, value_json, created_at, updated_at, hlc) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6) \
             ON CONFLICT(coalesce(workspace_id, '__GLOBAL__'), key) DO UPDATE SET \
                 value_json = excluded.value_json, updated_at = excluded.updated_at, \
                 deleted_at = NULL, hlc = excluded.hlc",
            params![
                generate_uuidv7(),
                workspace_id,
                PARENT_KEY,
                serde_json::to_string(page_id).unwrap_or_default(),
                now,
                generate_hlc("node0")
            ],
        )?;
        Ok(())
    })
}

/// The page that holds the daily notes, created the first time one is needed. If the person
/// deleted it, a new one is made, so new notes are never hidden in the Trash.
fn ensure_parent(db: &Db, workspace_id: &str) -> Result<String, AppError> {
    let stored = db.with_reader(|conn| stored_parent(conn, workspace_id))?;
    if let Some(id) = stored {
        if let Some(page) = live_page(db, &id)? {
            return Ok(page.id);
        }
    }
    let parent = create_page(
        db,
        CreatePageInput {
            workspace_id: workspace_id.to_string(),
            parent_page_id: None,
            title: PARENT_TITLE.to_string(),
            icon: Some("📅".to_string()),
            cover_url: None,
            position: None,
            order_key: None,
            page_font: None,
            width: None,
            is_locked: None,
        },
    )?;
    remember_parent(db, workspace_id, &parent.id)?;
    Ok(parent.id)
}

/// The note of a day, created if it does not exist. `title` is what the page is called (the
/// app passes a date in the person's language); it defaults to the ISO date.
pub fn get_or_create(
    db: &Db,
    workspace_id: &str,
    date: &str,
    title: Option<&str>,
) -> Result<DailyNoteResult, AppError> {
    parse_date(date)?;
    let _guard = CREATE_LOCK
        .lock()
        .map_err(|_| AppError::Internal("Daily note lock poisoned".to_string()))?;

    let known: Option<String> = db.with_reader(|conn| {
        Ok(conn
            .query_row(
                "SELECT page_id FROM daily_note WHERE workspace_id = ?1 AND note_date = ?2",
                params![workspace_id, date],
                |r| r.get(0),
            )
            .optional()?)
    })?;
    if let Some(page_id) = known {
        if let Some(page) = live_page(db, &page_id)? {
            return Ok(DailyNoteResult {
                page,
                date: date.to_string(),
                created: false,
            });
        }
    }

    let parent_id = ensure_parent(db, workspace_id)?;
    let page = create_page(
        db,
        CreatePageInput {
            workspace_id: workspace_id.to_string(),
            parent_page_id: Some(parent_id),
            title: title
                .map(str::trim)
                .filter(|t| !t.is_empty())
                .unwrap_or(date)
                .to_string(),
            icon: Some("🗓️".to_string()),
            cover_url: None,
            position: None,
            order_key: None,
            page_font: None,
            width: None,
            is_locked: None,
        },
    )?;
    db.with_writer(|conn| {
        // A note whose page was deleted is replaced; the old page stays in the Trash.
        conn.execute(
            "INSERT INTO daily_note (workspace_id, note_date, page_id, created_at) \
             VALUES (?1, ?2, ?3, ?4) \
             ON CONFLICT(workspace_id, note_date) DO UPDATE SET page_id = excluded.page_id",
            params![workspace_id, date, page.id, now_rfc3339()],
        )?;
        Ok(())
    })?;
    Ok(DailyNoteResult {
        page,
        date: date.to_string(),
        created: true,
    })
}

/// The days between `from` and `to` (inclusive) that have a note, for the calendar picker.
pub fn list_days(
    db: &Db,
    workspace_id: &str,
    from: &str,
    to: &str,
) -> Result<Vec<DailyNoteDay>, AppError> {
    parse_date(from)?;
    parse_date(to)?;
    db.with_reader(|conn| {
        let mut stmt = conn.prepare(
            "SELECT d.note_date, d.page_id FROM daily_note d \
             JOIN page p ON p.id = d.page_id AND p.deleted_at IS NULL \
             WHERE d.workspace_id = ?1 AND d.note_date BETWEEN ?2 AND ?3 \
             ORDER BY d.note_date",
        )?;
        let rows = stmt.query_map(params![workspace_id, from, to], |r| {
            Ok(DailyNoteDay {
                date: r.get(0)?,
                page_id: r.get(1)?,
            })
        })?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    })
}
