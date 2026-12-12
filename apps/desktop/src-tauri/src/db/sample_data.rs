// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The first-run sample workspace.
//!
//! The app fills a new workspace with example papers, notes and tasks so a person can try
//! Notebarn on something real. Every record it creates is listed in `sample_record`, and
//! "Clear sample data" removes exactly those, in one transaction, and nothing else.
//!
//! What the person added themselves is never touched: a page they made inside a sample page
//! keeps existing (page children are detached, not deleted), and records are matched by id,
//! never by title or by looking similar.

use crate::db::Db;
use crate::error::AppError;
use crate::models::{now_rfc3339, SampleDataSummary, SampleRecordInput};
use rusqlite::{params, Connection};

const TYPES: [&str; 4] = ["page", "reference", "collection", "row"];

/// Records that these entities belong to the sample workspace.
pub fn mark(db: &Db, workspace_id: &str, records: &[SampleRecordInput]) -> Result<(), AppError> {
    for record in records {
        if !TYPES.contains(&record.entity_type.as_str()) {
            return Err(AppError::Validation(format!(
                "Unknown sample record type '{}'. Choose one of: {}.",
                record.entity_type,
                TYPES.join(", ")
            )));
        }
    }
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let now = now_rfc3339();
        for record in records {
            tx.execute(
                "INSERT OR IGNORE INTO sample_record (workspace_id, entity_type, entity_id, created_at) \
                 VALUES (?1, ?2, ?3, ?4)",
                params![workspace_id, record.entity_type, record.entity_id, now],
            )?;
        }
        tx.commit()?;
        Ok(())
    })
}

fn ids_of(conn: &Connection, workspace_id: &str, kind: &str) -> Result<Vec<String>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT entity_id FROM sample_record WHERE workspace_id = ?1 AND entity_type = ?2",
    )?;
    let ids = stmt
        .query_map(params![workspace_id, kind], |r| r.get(0))?
        .collect::<Result<Vec<String>, _>>()?;
    Ok(ids)
}

/// How much sample data a workspace still has. Records that were already removed by hand (a
/// page the person deleted) are not counted.
pub fn summary(db: &Db, workspace_id: &str) -> Result<SampleDataSummary, AppError> {
    db.with_reader(|conn| {
        let count = |table: &str, kind: &str| -> Result<i64, AppError> {
            Ok(conn.query_row(
                &format!(
                    "SELECT COUNT(*) FROM sample_record s JOIN {table} t ON t.id = s.entity_id \
                     WHERE s.workspace_id = ?1 AND s.entity_type = ?2"
                ),
                params![workspace_id, kind],
                |r| r.get(0),
            )?)
        };
        Ok(SampleDataSummary {
            pages: count("page", "page")?,
            references: count("reference", "reference")?,
            collections: count("collection", "collection")?,
            rows: count("row", "row")?,
        })
    })
}

fn delete_all(conn: &Connection, table: &str, ids: &[String]) -> Result<i64, AppError> {
    let mut removed = 0;
    for id in ids {
        removed += conn.execute(&format!("DELETE FROM {table} WHERE id = ?1"), params![id])? as i64;
    }
    Ok(removed)
}

/// Removes every sample record of a workspace, for good, in one transaction. Returns what was
/// removed.
pub fn clear(db: &Db, workspace_id: &str) -> Result<SampleDataSummary, AppError> {
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let pages = ids_of(&tx, workspace_id, "page")?;
        let references = ids_of(&tx, workspace_id, "reference")?;
        let collections = ids_of(&tx, workspace_id, "collection")?;
        let rows = ids_of(&tx, workspace_id, "row")?;

        // Rows can have a page of their own; it goes with the row.
        let mut row_pages = Vec::new();
        for id in &rows {
            let page: Option<String> = tx
                .query_row("SELECT page_id FROM row WHERE id = ?1", params![id], |r| {
                    r.get(0)
                })
                .ok()
                .flatten();
            row_pages.extend(page);
        }

        // Pages a person made inside a sample page are kept: their parent link is cleared by
        // the foreign key (ON DELETE SET NULL), so they become top-level pages.
        let removed_pages = delete_all(&tx, "page", &pages)?;
        delete_all(&tx, "page", &row_pages)?;
        let removed_rows = delete_all(&tx, "row", &rows)?;
        let removed_references = delete_all(&tx, "reference", &references)?;
        let removed_collections = delete_all(&tx, "collection", &collections)?;
        tx.execute(
            "DELETE FROM sample_record WHERE workspace_id = ?1",
            params![workspace_id],
        )?;
        tx.commit()?;
        Ok(SampleDataSummary {
            pages: removed_pages,
            references: removed_references,
            collections: removed_collections,
            rows: removed_rows,
        })
    })
}
