// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::db::Db;
use crate::error::AppError;
use crate::models::{
    generate_hlc, generate_uuidv7, now_rfc3339, CreateHighlightCardInput, HighlightCard,
    LibraryHighlightItem,
};
use rusqlite::{params, Row};

fn row_to_card(row: &Row) -> rusqlite::Result<HighlightCard> {
    let is_missing: i64 = row.get(16)?;
    Ok(HighlightCard {
        id: row.get(0)?,
        workspace_id: row.get(1)?,
        reference_id: row.get(2)?,
        attachment_id: row.get(3)?,
        page_id: row.get(4)?,
        annotation_id: row.get(5)?,
        page_number: row.get(6)?,
        quote: row.get(7)?,
        comment: row.get(8)?,
        color: row.get(9)?,
        citation_chip: row.get(10)?,
        tags: row.get(11)?,
        created_at: row.get(12)?,
        updated_at: row.get(13)?,
        deleted_at: row.get(14)?,
        hlc: row.get(15)?,
        is_source_missing: is_missing != 0,
    })
}

pub fn create_card(db: &Db, input: CreateHighlightCardInput) -> Result<HighlightCard, AppError> {
    let id = generate_uuidv7();
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    db.with_writer(|conn| {
        conn.execute(
            r#"
            INSERT INTO highlight_card (
                id, workspace_id, reference_id, attachment_id, page_id,
                annotation_id, page_number, quote, comment, color,
                citation_chip, tags, created_at, updated_at, deleted_at, hlc
            ) VALUES (
                ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, NULL, ?15
            );
            "#,
            params![
                id,
                input.workspace_id,
                input.reference_id,
                input.attachment_id,
                input.page_id,
                input.annotation_id,
                input.page_number,
                input.quote,
                input.comment,
                input.color,
                input.citation_chip,
                input.tags,
                now,
                now,
                hlc,
            ],
        )?;
        Ok(())
    })?;

    // Check if annotation exists
    let is_source_missing = if let Some(ref ann_id) = input.annotation_id {
        db.with_reader(|conn| {
            let count: i64 = conn.query_row(
                "SELECT COUNT(*) FROM annotation WHERE id = ?1 AND deleted_at IS NULL;",
                params![ann_id],
                |row| row.get(0),
            )?;
            Ok(count == 0)
        })?
    } else {
        false
    };

    Ok(HighlightCard {
        id,
        workspace_id: input.workspace_id,
        reference_id: input.reference_id,
        attachment_id: input.attachment_id,
        page_id: input.page_id,
        annotation_id: input.annotation_id,
        page_number: input.page_number,
        quote: input.quote,
        comment: input.comment,
        color: input.color,
        citation_chip: input.citation_chip,
        tags: input.tags,
        is_source_missing,
        created_at: now.clone(),
        updated_at: now,
        deleted_at: None,
        hlc,
    })
}

pub fn list_cards(
    db: &Db,
    reference_id: Option<&str>,
    page_id: Option<&str>,
) -> Result<Vec<HighlightCard>, AppError> {
    db.with_reader(|conn| {
        let mut sql = String::from(
            r#"
            SELECT
                c.id, c.workspace_id, c.reference_id, c.attachment_id, c.page_id,
                c.annotation_id, c.page_number, c.quote, c.comment, c.color,
                c.citation_chip, c.tags, c.created_at, c.updated_at, c.deleted_at, c.hlc,
                CASE WHEN c.annotation_id IS NOT NULL AND a.id IS NULL THEN 1 ELSE 0 END AS is_source_missing
            FROM highlight_card c
            LEFT JOIN annotation a ON a.id = c.annotation_id AND a.deleted_at IS NULL
            WHERE c.deleted_at IS NULL
            "#,
        );

        let mut conditions = Vec::new();
        let mut params_vec: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();

        if let Some(r_id) = reference_id {
            conditions.push("c.reference_id = ?");
            params_vec.push(Box::new(r_id.to_string()));
        }

        if let Some(p_id) = page_id {
            conditions.push("c.page_id = ?");
            params_vec.push(Box::new(p_id.to_string()));
        }

        for cond in conditions {
            sql.push_str(" AND ");
            sql.push_str(cond);
        }

        sql.push_str(" ORDER BY c.created_at DESC;");

        let mut stmt = conn.prepare(&sql)?;
        let rusqlite_params: Vec<&dyn rusqlite::ToSql> =
            params_vec.iter().map(|p| p.as_ref()).collect();
        let rows = stmt.query_map(&rusqlite_params[..], row_to_card)?;

        let mut cards = Vec::new();
        for row in rows {
            cards.push(row?);
        }
        Ok(cards)
    })
}

pub fn get_card(db: &Db, id: &str) -> Result<HighlightCard, AppError> {
    db.with_reader(|conn| {
        conn.query_row(
            r#"
            SELECT
                c.id, c.workspace_id, c.reference_id, c.attachment_id, c.page_id,
                c.annotation_id, c.page_number, c.quote, c.comment, c.color,
                c.citation_chip, c.tags, c.created_at, c.updated_at, c.deleted_at, c.hlc,
                CASE WHEN c.annotation_id IS NOT NULL AND a.id IS NULL THEN 1 ELSE 0 END AS is_source_missing
            FROM highlight_card c
            LEFT JOIN annotation a ON a.id = c.annotation_id AND a.deleted_at IS NULL
            WHERE c.id = ?1 AND c.deleted_at IS NULL;
            "#,
            params![id],
            row_to_card,
        )
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => AppError::NotFound {
                entity: "HighlightCard",
                id: id.to_string(),
            },
            other => AppError::from(other),
        })
    })
}

pub fn delete_card(db: &Db, id: &str) -> Result<(), AppError> {
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    db.with_writer(|conn| {
        let rows_affected = conn.execute(
            "UPDATE highlight_card SET deleted_at = ?1, hlc = ?2 WHERE id = ?3 AND deleted_at IS NULL;",
            params![now, hlc, id],
        )?;
        if rows_affected == 0 {
            return Err(AppError::NotFound {
                entity: "HighlightCard",
                id: id.to_string(),
            });
        }
        Ok(())
    })
}

pub fn list_all_annotations(db: &Db) -> Result<Vec<LibraryHighlightItem>, AppError> {
    db.with_reader(|conn| {
        let mut stmt = conn.prepare(
            r#"
            SELECT
                a.id, a.id AS annotation_id, a.workspace_id,
                att.reference_id,
                r.title AS reference_title,
                r.citation_key,
                a.attachment_id,
                a.page_number,
                a.annotation_type,
                a.text,
                a.comment,
                a.color,
                a.position_data,
                (
                    SELECT group_concat(t.name, ',')
                    FROM reference_tag rt
                    JOIN tag t ON t.id = rt.tag_id AND t.deleted_at IS NULL
                    WHERE rt.reference_id = att.reference_id AND rt.deleted_at IS NULL
                ) AS tags,
                (
                    SELECT c.id
                    FROM highlight_card c
                    WHERE c.annotation_id = a.id AND c.deleted_at IS NULL
                    LIMIT 1
                ) AS card_id,
                a.created_at
            FROM annotation a
            JOIN attachment att ON att.id = a.attachment_id
            LEFT JOIN reference r ON r.id = att.reference_id
            WHERE a.deleted_at IS NULL
            ORDER BY a.created_at DESC;
            "#,
        )?;

        let rows = stmt.query_map([], |row| {
            Ok(LibraryHighlightItem {
                id: row.get(0)?,
                annotation_id: row.get(1)?,
                workspace_id: row.get(2)?,
                reference_id: row.get(3)?,
                reference_title: row.get(4)?,
                citation_key: row.get(5)?,
                attachment_id: row.get(6)?,
                page_number: row.get(7)?,
                annotation_type: row.get(8)?,
                text: row.get(9)?,
                comment: row.get(10)?,
                color: row.get(11)?,
                position_data: row.get(12)?,
                tags: row.get(13)?,
                card_id: row.get(14)?,
                created_at: row.get(15)?,
            })
        })?;

        let mut items = Vec::new();
        for row in rows {
            items.push(row?);
        }
        Ok(items)
    })
}
