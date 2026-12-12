// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The literature-review matrix: a database with one row per paper and a column for each thing a
//! review compares, created from a collection of the library in one step.
//!
//! The matrix is an ordinary database. Each row links to its paper through a citation property,
//! so authors, year and the rest are always read from the library and never copied. The row's own
//! title starts as the paper's title so the matrix is readable; it belongs to the row from then on.

use crate::db::databases::{fetch_database, insert_property, NODE_ID};
use crate::db::property_types::PropertyKind;
use crate::db::Db;
use crate::error::AppError;
use crate::models::{generate_hlc, generate_uuidv7, now_rfc3339, LiteratureReview};
use rusqlite::{params, OptionalExtension};
use serde_json::{json, Map, Value};

/// The columns of the matrix after the paper itself: name, property type.
const MATRIX_COLUMNS: [(&str, PropertyKind); 7] = [
    ("Reference", PropertyKind::Citation),
    ("Research question", PropertyKind::Text),
    ("Methodology", PropertyKind::Text),
    ("Sample size", PropertyKind::Number),
    ("Key findings", PropertyKind::Text),
    ("Limitations", PropertyKind::Text),
    ("Relevance", PropertyKind::Rating),
];

/// Creates a literature-review database. With a collection, it gets a row for every reference in
/// it (references in the trash are left out); without one, it is an empty matrix to fill in.
pub fn create_literature_review(
    db: &Db,
    workspace_id: &str,
    collection_id: Option<&str>,
) -> Result<LiteratureReview, AppError> {
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let workspace_exists: bool = tx
            .prepare("SELECT 1 FROM workspace WHERE id = ?1 AND deleted_at IS NULL")?
            .exists(params![workspace_id])?;
        if !workspace_exists {
            return Err(AppError::NotFound {
                entity: "workspace",
                id: workspace_id.to_string(),
            });
        }

        let collection_name = match collection_id {
            Some(id) => Some(
                tx.query_row(
                    "SELECT name FROM collection WHERE id = ?1 AND workspace_id = ?2 \
                     AND deleted_at IS NULL",
                    params![id, workspace_id],
                    |r| r.get::<_, String>(0),
                )
                .optional()?
                .ok_or_else(|| AppError::NotFound {
                    entity: "collection",
                    id: id.to_string(),
                })?,
            ),
            None => None,
        };
        let name = match &collection_name {
            Some(c) => format!("Literature review: {c}"),
            None => "Literature review".to_string(),
        };

        let database_id = generate_uuidv7();
        let now = now_rfc3339();
        tx.execute(
            "INSERT INTO database (id, workspace_id, name, description, icon, created_at, \
             updated_at, hlc) VALUES (?1, ?2, ?3, ?4, 'book-open', ?5, ?5, ?6)",
            params![
                database_id,
                workspace_id,
                name,
                "Compare the papers of a review side by side.",
                now,
                generate_hlc(NODE_ID)
            ],
        )?;
        let database = fetch_database(&tx, &database_id)?;
        let title = insert_property(
            &tx,
            &database,
            "Paper",
            PropertyKind::Title,
            None,
            false,
            None,
        )?;
        let mut citation_id = String::new();
        for (name, kind) in MATRIX_COLUMNS {
            let property = insert_property(&tx, &database, name, kind, None, false, None)?;
            if kind == PropertyKind::Citation {
                citation_id = property.id;
            }
        }

        // One table view, in alphabetical order of the papers so the matrix reads the same every
        // time it is opened.
        let view_id = generate_uuidv7();
        tx.execute(
            "INSERT INTO view (id, workspace_id, database_id, name, view_type, sort_query, \
             position, created_at, updated_at, hlc) \
             VALUES (?1, ?2, ?3, 'Matrix', 'table', ?4, 1.0, ?5, ?5, ?6)",
            params![
                view_id,
                workspace_id,
                database_id,
                json!([{ "propertyId": title.id, "direction": "asc" }]).to_string(),
                now,
                generate_hlc(NODE_ID)
            ],
        )?;

        let mut row_count: i64 = 0;
        if let Some(collection_id) = collection_id {
            let papers: Vec<(String, String)> = {
                let mut stmt = tx.prepare(
                    "SELECT r.id, r.title FROM reference r \
                     JOIN collection_item ci ON ci.reference_id = r.id \
                     WHERE ci.collection_id = ?1 AND ci.deleted_at IS NULL \
                       AND r.workspace_id = ?2 AND r.deleted_at IS NULL \
                     ORDER BY r.title COLLATE NOCASE, r.id",
                )?;
                let rows = stmt.query_map(params![collection_id, workspace_id], |r| {
                    Ok((r.get(0)?, r.get(1)?))
                })?;
                rows.collect::<Result<_, _>>()?
            };
            let mut insert = tx.prepare(
                "INSERT INTO row (id, workspace_id, database_id, values_json, created_at, \
                 updated_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6)",
            )?;
            for (reference_id, paper_title) in papers {
                let mut cells = Map::new();
                cells.insert(title.id.clone(), Value::String(paper_title));
                cells.insert(citation_id.clone(), Value::String(reference_id));
                insert.execute(params![
                    generate_uuidv7(),
                    workspace_id,
                    database_id,
                    Value::Object(cells).to_string(),
                    now,
                    generate_hlc(NODE_ID)
                ])?;
                row_count += 1;
            }
        }
        tx.commit()?;
        Ok(LiteratureReview {
            database: fetch_database(conn, &database_id)?,
            row_count,
        })
    })
}
