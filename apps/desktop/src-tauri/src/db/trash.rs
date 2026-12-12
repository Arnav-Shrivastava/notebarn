// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The Trash: pages, references, databases, database rows and canvases that were deleted and can
//! still be restored.
//!
//! Deleting only marks things (`deleted_at`); nothing leaves the database until it is purged,
//! which is a separate, deliberate step:
//!
//! * a person purges an item by hand (the app asks first), or
//! * the automatic purge removes items deleted more than N days ago (30 by default, or off).
//!   It takes a backup first and only ever touches items that are already in the Trash.
//!
//! A purge refuses an item that is not in the Trash, so a stray call cannot delete live data.

use crate::db::databases::NODE_ID;
use crate::db::Db;
use crate::error::AppError;
use crate::models::{
    generate_hlc, generate_uuidv7, now_rfc3339, Page, PurgeReport, TrashContents, TrashedDatabase,
    TrashedPage, TrashedReference, TrashedRow,
};
use chrono::{DateTime, Duration, Utc};
use rusqlite::{params, Connection, OptionalExtension};

pub const DEFAULT_AUTO_PURGE_DAYS: i64 = 30;
const SETTING_KEY: &str = "trash.auto_purge_days";
/// The choices the app offers. Anything else is refused, so a typo cannot mean "delete
/// everything older than a day".
pub const ALLOWED_PURGE_DAYS: [i64; 4] = [7, 30, 60, 90];

fn not_found(entity: &'static str, id: &str) -> AppError {
    AppError::NotFound {
        entity,
        id: id.to_string(),
    }
}

/// Trashed pages that are not row pages, with the sub-pages deleted along with each.
fn trashed_pages(conn: &Connection, workspace_id: &str) -> Result<Vec<TrashedPage>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT id, workspace_id, parent_page_id, title, icon, cover_url, is_favorite, position, \
                order_key, page_font, width, is_locked, created_at, updated_at, deleted_at, hlc \
         FROM page p \
         WHERE p.workspace_id = ?1 AND p.deleted_at IS NOT NULL \
           AND p.id NOT IN (SELECT page_id FROM row WHERE page_id IS NOT NULL) \
           AND NOT EXISTS ( \
               SELECT 1 FROM page parent \
               WHERE parent.id = p.parent_page_id AND parent.deleted_at = p.deleted_at) \
         ORDER BY p.deleted_at DESC, p.title",
    )?;
    let pages = stmt
        .query_map(params![workspace_id], |row| {
            Ok(Page {
                id: row.get(0)?,
                workspace_id: row.get(1)?,
                parent_page_id: row.get(2)?,
                title: row.get(3)?,
                icon: row.get(4)?,
                cover_url: row.get(5)?,
                is_favorite: row.get::<_, i32>(6)? != 0,
                position: row.get(7)?,
                order_key: row.get(8)?,
                page_font: row.get(9)?,
                width: row.get(10)?,
                is_locked: row.get::<_, i32>(11)? != 0,
                created_at: row.get(12)?,
                updated_at: row.get(13)?,
                deleted_at: row.get(14)?,
                hlc: row.get(15)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    pages
        .into_iter()
        .map(|page| {
            let descendants: i64 = conn.query_row(
                "WITH RECURSIVE below(id) AS ( \
                     SELECT id FROM page WHERE parent_page_id = ?1 AND deleted_at = ?2 \
                     UNION ALL \
                     SELECT c.id FROM page c JOIN below b ON c.parent_page_id = b.id \
                     WHERE c.deleted_at = ?2) \
                 SELECT COUNT(*) FROM below",
                params![page.id, page.deleted_at],
                |r| r.get(0),
            )?;
            Ok(TrashedPage { page, descendants })
        })
        .collect()
}

pub fn list_contents(db: &Db, workspace_id: &str) -> Result<TrashContents, AppError> {
    db.with_reader(|conn| {
        let pages = trashed_pages(conn, workspace_id)?;

        let mut stmt = conn.prepare(
            "SELECT id, title, item_type, deleted_at FROM reference \
             WHERE workspace_id = ?1 AND deleted_at IS NOT NULL \
             ORDER BY deleted_at DESC, title",
        )?;
        let references = stmt
            .query_map(params![workspace_id], |r| {
                Ok(TrashedReference {
                    id: r.get(0)?,
                    title: r.get(1)?,
                    item_type: r.get(2)?,
                    deleted_at: r.get(3)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        let mut stmt = conn.prepare(
            "SELECT d.id, d.name, \
                    (SELECT COUNT(*) FROM row r WHERE r.database_id = d.id AND r.deleted_at IS NULL), \
                    d.deleted_at \
             FROM database d \
             WHERE d.workspace_id = ?1 AND d.deleted_at IS NOT NULL AND d.is_builtin = 0 \
             ORDER BY d.deleted_at DESC, d.name",
        )?;
        let databases = stmt
            .query_map(params![workspace_id], |r| {
                Ok(TrashedDatabase {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    row_count: r.get(2)?,
                    deleted_at: r.get(3)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        // The title of a row is the cell of its database's title property.
        let mut stmt = conn.prepare(
            "SELECT r.id, r.database_id, d.name, \
                    COALESCE(json_extract(r.values_json, '$.\"' || p.id || '\"'), ''), \
                    r.deleted_at \
             FROM row r \
             JOIN database d ON d.id = r.database_id \
             LEFT JOIN property p ON p.database_id = r.database_id AND p.property_type = 'title' \
                  AND p.deleted_at IS NULL \
             WHERE r.workspace_id = ?1 AND r.deleted_at IS NOT NULL AND d.deleted_at IS NULL \
             ORDER BY r.deleted_at DESC",
        )?;
        let rows = stmt
            .query_map(params![workspace_id], |r| {
                Ok(TrashedRow {
                    id: r.get(0)?,
                    database_id: r.get(1)?,
                    database_name: r.get(2)?,
                    title: r.get::<_, String>(3)?,
                    deleted_at: r.get(4)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        let canvases = crate::db::canvas::trashed_canvases(conn, workspace_id)?;
        let canvas_items = crate::db::canvas::trashed_canvas_items(conn, workspace_id)?;
        Ok(TrashContents {
            pages,
            references,
            rows,
            databases,
            canvases,
            canvas_items,
        })
    })
}

pub fn restore_reference(db: &Db, id: &str) -> Result<(), AppError> {
    db.with_writer(|conn| {
        let restored = conn.execute(
            "UPDATE reference SET deleted_at = NULL, hlc = ?1 WHERE id = ?2 AND deleted_at IS NOT NULL",
            params![generate_hlc(NODE_ID), id],
        )?;
        if restored == 0 {
            return Err(not_found("trashed reference", id));
        }
        Ok(())
    })
}

pub fn restore_database(db: &Db, id: &str) -> Result<(), AppError> {
    db.with_writer(|conn| {
        let restored = conn.execute(
            "UPDATE database SET deleted_at = NULL, updated_at = ?1, hlc = ?2 \
             WHERE id = ?3 AND deleted_at IS NOT NULL",
            params![now_rfc3339(), generate_hlc(NODE_ID), id],
        )?;
        if restored == 0 {
            return Err(not_found("trashed database", id));
        }
        Ok(())
    })
}

pub fn restore_row(db: &Db, id: &str) -> Result<(), AppError> {
    db.with_writer(|conn| {
        let now = now_rfc3339();
        let restored = conn.execute(
            "UPDATE row SET deleted_at = NULL, updated_at = ?1, hlc = ?2 \
             WHERE id = ?3 AND deleted_at IS NOT NULL",
            params![now, generate_hlc(NODE_ID), id],
        )?;
        if restored == 0 {
            return Err(not_found("trashed row", id));
        }
        Ok(())
    })
}

/// Permanently removes a page and the sub-pages that were deleted along with it. Sub-pages that
/// were deleted separately, earlier, stay in the Trash with no parent.
fn purge_page_branch(conn: &Connection, id: &str) -> Result<i64, AppError> {
    let deleted_at: Option<String> = conn
        .query_row(
            "SELECT deleted_at FROM page WHERE id = ?1",
            params![id],
            |r| r.get(0),
        )
        .optional()?
        .ok_or_else(|| not_found("page", id))?;
    let Some(deleted_at) = deleted_at else {
        return Err(AppError::Validation(
            "That page is not in the Trash, so it cannot be deleted for good.".to_string(),
        ));
    };
    let mut ids: Vec<String> = Vec::new();
    {
        let mut stmt = conn.prepare(
            "WITH RECURSIVE branch(id) AS ( \
                 SELECT ?1 \
                 UNION ALL \
                 SELECT c.id FROM page c JOIN branch b ON c.parent_page_id = b.id \
                 WHERE c.deleted_at = ?2) \
             SELECT id FROM branch",
        )?;
        let rows = stmt.query_map(params![id, deleted_at], |r| r.get::<_, String>(0))?;
        for row in rows {
            ids.push(row?);
        }
    }
    for page_id in &ids {
        conn.execute("DELETE FROM page WHERE id = ?1", params![page_id])?;
    }
    Ok(ids.len() as i64)
}

fn purge_reference_row(conn: &Connection, id: &str) -> Result<(), AppError> {
    let trashed: Option<bool> = conn
        .query_row(
            "SELECT deleted_at IS NOT NULL FROM reference WHERE id = ?1",
            params![id],
            |r| r.get(0),
        )
        .optional()?;
    match trashed {
        None => return Err(not_found("reference", id)),
        Some(false) => {
            return Err(AppError::Validation(
                "That paper is not in the Trash, so it cannot be deleted for good.".to_string(),
            ))
        }
        Some(true) => {}
    }
    // The attachment rows would otherwise be left pointing at nothing. The stored files are
    // shared by content and are kept.
    conn.execute(
        "DELETE FROM attachment WHERE reference_id = ?1",
        params![id],
    )?;
    conn.execute("DELETE FROM reference WHERE id = ?1", params![id])?;
    Ok(())
}

fn purge_row_row(conn: &Connection, id: &str) -> Result<(), AppError> {
    let state: Option<(bool, Option<String>)> = conn
        .query_row(
            "SELECT deleted_at IS NOT NULL, page_id FROM row WHERE id = ?1",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let Some((trashed, page_id)) = state else {
        return Err(not_found("row", id));
    };
    if !trashed {
        return Err(AppError::Validation(
            "That row is not in the Trash, so it cannot be deleted for good.".to_string(),
        ));
    }
    conn.execute("DELETE FROM row WHERE id = ?1", params![id])?;
    if let Some(page_id) = page_id {
        conn.execute("DELETE FROM page WHERE id = ?1", params![page_id])?;
    }
    Ok(())
}

/// Permanently removes a database with its rows, their pages and its views. Columns in other
/// databases that link to it, and rollups through them, would be left broken, so they go too.
fn purge_database_row(conn: &Connection, id: &str) -> Result<(), AppError> {
    let state: Option<(bool, bool)> = conn
        .query_row(
            "SELECT deleted_at IS NOT NULL, is_builtin FROM database WHERE id = ?1",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    match state {
        None => return Err(not_found("database", id)),
        Some((false, _)) | Some((_, true)) => {
            return Err(AppError::Validation(
                "That database is not in the Trash, so it cannot be deleted for good.".to_string(),
            ))
        }
        Some((true, false)) => {}
    }
    // Rollups first: they are found through the relation columns removed next.
    conn.execute(
        "DELETE FROM property WHERE id IN (SELECT o.property_id FROM property_rollup_config o \
           JOIN property_relation_config c ON c.property_id = o.relation_property_id \
           WHERE c.target_database_id = ?1)",
        params![id],
    )?;
    conn.execute(
        "DELETE FROM property WHERE id IN \
           (SELECT property_id FROM property_relation_config WHERE target_database_id = ?1)",
        params![id],
    )?;
    // The pages of the rows would otherwise appear in the sidebar as ordinary pages.
    let pages: Vec<String> = conn
        .prepare("SELECT page_id FROM row WHERE database_id = ?1 AND page_id IS NOT NULL")?
        .query_map(params![id], |r| r.get(0))?
        .collect::<Result<_, _>>()?;
    conn.execute("DELETE FROM row WHERE database_id = ?1", params![id])?;
    for page_id in pages {
        conn.execute("DELETE FROM page WHERE id = ?1", params![page_id])?;
    }
    conn.execute("DELETE FROM database WHERE id = ?1", params![id])?;
    Ok(())
}

/// A Trash entry for deleted canvas items is named `<canvas id>|<deleted at>`.
fn split_entry_id(id: &str) -> Result<(&str, &str), AppError> {
    id.split_once('|')
        .ok_or_else(|| AppError::Validation("That Trash entry is not named correctly.".to_string()))
}

/// Permanently deletes one item that is in the Trash. `kind` is `page`, `reference`, `row`,
/// `database`, `canvas` or `canvas_items` (the id is then `<canvas id>|<deleted at>`).
pub fn purge_item(db: &Db, kind: &str, id: &str) -> Result<PurgeReport, AppError> {
    // A canvas takes its items, connectors and card text with it, so a backup is taken first.
    // The check that it is in the Trash runs before the backup so a refused purge writes nothing.
    if kind == "canvas_items" {
        let (canvas_id, deleted_at) = split_entry_id(id)?;
        db.with_reader(|conn| {
            let present: bool = conn
                .prepare(
                    "SELECT 1 FROM canvas_item WHERE canvas_id = ?1 AND deleted_at = ?2 \
                     UNION SELECT 1 FROM canvas_connector WHERE canvas_id = ?1 AND deleted_at = ?2",
                )?
                .exists(params![canvas_id, deleted_at])?;
            if !present {
                return Err(not_found("Trash entry", id));
            }
            Ok(())
        })?;
        db.create_backup()?;
    }
    if kind == "canvas" || kind == "database" {
        let trashed: Option<bool> = db.with_reader(|conn| {
            Ok(conn
                .query_row(
                    &format!("SELECT deleted_at IS NOT NULL FROM {kind} WHERE id = ?1"),
                    params![id],
                    |r| r.get(0),
                )
                .optional()?)
        })?;
        if trashed == Some(true) {
            db.create_backup()?;
        }
    }
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let mut report = PurgeReport::default();
        match kind {
            "page" => report.pages = purge_page_branch(&tx, id)?,
            "reference" => {
                purge_reference_row(&tx, id)?;
                report.references = 1;
            }
            "row" => {
                purge_row_row(&tx, id)?;
                report.rows = 1;
            }
            "database" => {
                purge_database_row(&tx, id)?;
                report.databases = 1;
            }
            "canvas" => {
                crate::db::canvas::purge_canvas(&tx, id)?;
                report.canvases = 1;
            }
            "canvas_items" => {
                let (canvas_id, deleted_at) = split_entry_id(id)?;
                report.canvas_items =
                    crate::db::canvas::purge_canvas_trash_entry(&tx, canvas_id, deleted_at)?;
            }
            other => {
                return Err(AppError::Validation(format!(
                    "Unknown item type '{other}'. Choose page, reference, row, database, \
                     canvas or canvas_items."
                )))
            }
        }
        tx.commit()?;
        Ok(report)
    })
}

fn read_days(conn: &Connection) -> Result<Option<i64>, AppError> {
    let raw: Option<String> = conn
        .query_row(
            "SELECT value_json FROM settings \
             WHERE workspace_id IS NULL AND key = ?1 AND deleted_at IS NULL",
            params![SETTING_KEY],
            |r| r.get(0),
        )
        .optional()?;
    Ok(match raw {
        None => Some(DEFAULT_AUTO_PURGE_DAYS),
        Some(text) => serde_json::from_str::<Option<i64>>(&text)
            .ok()
            .flatten()
            .filter(|d| ALLOWED_PURGE_DAYS.contains(d)),
    })
}

/// How many days items stay in the Trash before they are removed automatically, or `None` when
/// automatic removal is off.
pub fn get_auto_purge_days(db: &Db) -> Result<Option<i64>, AppError> {
    db.with_reader(read_days)
}

pub fn set_auto_purge_days(db: &Db, days: Option<i64>) -> Result<(), AppError> {
    if let Some(d) = days {
        if !ALLOWED_PURGE_DAYS.contains(&d) {
            return Err(AppError::Validation(format!(
                "Choose 7, 30, 60 or 90 days, or turn automatic removal off. (Got {d}.)"
            )));
        }
    }
    db.with_writer(|conn| {
        let now = now_rfc3339();
        conn.execute(
            "INSERT INTO settings (id, workspace_id, key, value_json, created_at, updated_at, hlc) \
             VALUES (?1, NULL, ?2, ?3, ?4, ?4, ?5) \
             ON CONFLICT(coalesce(workspace_id, '__GLOBAL__'), key) DO UPDATE SET \
                 value_json = excluded.value_json, updated_at = excluded.updated_at, \
                 deleted_at = NULL, hlc = excluded.hlc",
            params![
                generate_uuidv7(),
                SETTING_KEY,
                serde_json::to_string(&days).unwrap_or_else(|_| "null".to_string()),
                now,
                generate_hlc(NODE_ID)
            ],
        )?;
        Ok(())
    })
}

/// The ids of what is old enough to be removed.
struct Expired {
    pages: Vec<String>,
    references: Vec<String>,
    rows: Vec<String>,
    databases: Vec<String>,
    canvases: Vec<String>,
    canvas_items: i64,
}

/// What is old enough to be removed, without removing it.
fn expired(conn: &Connection, cutoff: &str) -> Result<Expired, AppError> {
    let ids = |sql: &str| -> Result<Vec<String>, AppError> {
        let mut stmt = conn.prepare(sql)?;
        let rows = stmt.query_map(params![cutoff], |r| r.get::<_, String>(0))?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    };
    Ok(Expired {
        pages: ids(
            "SELECT id FROM page WHERE deleted_at IS NOT NULL AND deleted_at < ?1              AND id NOT IN (SELECT page_id FROM row WHERE page_id IS NOT NULL)",
        )?,
        references: ids("SELECT id FROM reference WHERE deleted_at IS NOT NULL AND deleted_at < ?1")?,
        rows: ids("SELECT id FROM row WHERE deleted_at IS NOT NULL AND deleted_at < ?1")?,
        databases: ids(
            "SELECT id FROM database WHERE deleted_at IS NOT NULL AND deleted_at < ?1 \
             AND is_builtin = 0",
        )?,
        canvases: ids("SELECT id FROM canvas WHERE deleted_at IS NOT NULL AND deleted_at < ?1")?,
        canvas_items: crate::db::canvas::count_expired_canvas_items(conn, cutoff)?,
    })
}

/// Removes everything that has been in the Trash longer than `days`. Takes a backup first, and
/// does nothing (no backup either) when there is nothing to remove.
pub fn purge_expired(db: &Db, now: DateTime<Utc>, days: i64) -> Result<PurgeReport, AppError> {
    if !ALLOWED_PURGE_DAYS.contains(&days) {
        return Err(AppError::Validation(
            "Automatic removal needs 7, 30, 60 or 90 days.".to_string(),
        ));
    }
    let cutoff = (now - Duration::days(days)).to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
    let Expired {
        pages,
        references,
        rows,
        databases,
        canvases,
        canvas_items,
    } = db.with_reader(|conn| expired(conn, &cutoff))?;
    if pages.is_empty()
        && references.is_empty()
        && rows.is_empty()
        && databases.is_empty()
        && canvases.is_empty()
        && canvas_items == 0
    {
        return Ok(PurgeReport::default());
    }
    db.create_backup()?;
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let mut report = PurgeReport::default();
        for id in &pages {
            // A page already removed as part of an earlier branch in this loop is skipped.
            if tx
                .query_row("SELECT 1 FROM page WHERE id = ?1", params![id], |_| Ok(()))
                .optional()?
                .is_some()
            {
                report.pages += purge_page_branch(&tx, id)?;
            }
        }
        for id in &references {
            purge_reference_row(&tx, id)?;
            report.references += 1;
        }
        for id in &rows {
            purge_row_row(&tx, id)?;
            report.rows += 1;
        }
        // After the rows, so that one deleted before its database is not looked for again.
        for id in &databases {
            purge_database_row(&tx, id)?;
            report.databases += 1;
        }
        for id in &canvases {
            crate::db::canvas::purge_canvas(&tx, id)?;
            report.canvases += 1;
        }
        report.canvas_items = crate::db::canvas::purge_expired_canvas_items(&tx, &cutoff)?;
        tx.commit()?;
        Ok(report)
    })
}
