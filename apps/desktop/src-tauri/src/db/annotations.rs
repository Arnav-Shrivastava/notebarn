// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::db::Db;
use crate::error::AppError;
use crate::models::{
    generate_hlc, generate_uuidv7, now_rfc3339, Annotation, CreateAnnotationInput,
    UpdateAnnotationInput,
};
use rusqlite::{params, Row};

fn row_to_annotation(row: &Row) -> rusqlite::Result<Annotation> {
    Ok(Annotation {
        id: row.get(0)?,
        workspace_id: row.get(1)?,
        attachment_id: row.get(2)?,
        page_number: row.get(3)?,
        annotation_type: row.get(4)?,
        text: row.get(5)?,
        comment: row.get(6)?,
        color: row.get(7)?,
        position_data: row.get(8)?,
        created_at: row.get(9)?,
        updated_at: row.get(10)?,
        deleted_at: row.get(11)?,
        hlc: row.get(12)?,
    })
}

pub fn create_annotation(db: &Db, input: CreateAnnotationInput) -> Result<Annotation, AppError> {
    let id = generate_uuidv7();
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    db.with_writer(|conn| {
        conn.execute(
            r#"
            INSERT INTO annotation (
                id, workspace_id, attachment_id, page_number, annotation_type,
                text, comment, color, position_data, created_at, updated_at, deleted_at, hlc
            ) VALUES (
                ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, NULL, ?12
            );
            "#,
            params![
                id,
                input.workspace_id,
                input.attachment_id,
                input.page_number,
                input.annotation_type,
                input.text,
                input.comment,
                input.color,
                input.position_data,
                now,
                now,
                hlc,
            ],
        )?;
        Ok(())
    })?;

    Ok(Annotation {
        id,
        workspace_id: input.workspace_id,
        attachment_id: input.attachment_id,
        page_number: input.page_number,
        annotation_type: input.annotation_type,
        text: input.text,
        comment: input.comment,
        color: input.color,
        position_data: input.position_data,
        created_at: now.clone(),
        updated_at: now,
        deleted_at: None,
        hlc,
    })
}

pub fn list_annotations(db: &Db, attachment_id: &str) -> Result<Vec<Annotation>, AppError> {
    db.with_reader(|conn| {
        let mut stmt = conn.prepare(
            r#"
            SELECT id, workspace_id, attachment_id, page_number, annotation_type,
                   text, comment, color, position_data, created_at, updated_at, deleted_at, hlc
            FROM annotation
            WHERE attachment_id = ?1 AND deleted_at IS NULL
            ORDER BY page_number ASC, created_at ASC;
            "#,
        )?;

        let rows = stmt.query_map(params![attachment_id], row_to_annotation)?;
        let mut annotations = Vec::new();
        for row in rows {
            annotations.push(row?);
        }
        Ok(annotations)
    })
}

pub fn get_annotation(db: &Db, id: &str) -> Result<Annotation, AppError> {
    db.with_reader(|conn| {
        conn.query_row(
            r#"
            SELECT id, workspace_id, attachment_id, page_number, annotation_type,
                   text, comment, color, position_data, created_at, updated_at, deleted_at, hlc
            FROM annotation
            WHERE id = ?1 AND deleted_at IS NULL;
            "#,
            params![id],
            row_to_annotation,
        )
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => AppError::NotFound {
                entity: "annotation",
                id: id.to_string(),
            },
            other => other.into(),
        })
    })
}

pub fn update_annotation(
    db: &Db,
    id: &str,
    input: UpdateAnnotationInput,
) -> Result<Annotation, AppError> {
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    db.with_writer(|conn| {
        let mut current = conn.query_row(
            r#"
            SELECT id, workspace_id, attachment_id, page_number, annotation_type,
                   text, comment, color, position_data, created_at, updated_at, deleted_at, hlc
            FROM annotation
            WHERE id = ?1 AND deleted_at IS NULL;
            "#,
            params![id],
            row_to_annotation,
        )?;

        if let Some(comment) = input.comment {
            current.comment = Some(comment);
        }
        if let Some(color) = input.color {
            current.color = Some(color);
        }
        if let Some(pos) = input.position_data {
            current.position_data = Some(pos);
        }
        current.updated_at = now.clone();
        current.hlc = hlc.clone();

        conn.execute(
            r#"
            UPDATE annotation
            SET comment = ?1, color = ?2, position_data = ?3, updated_at = ?4, hlc = ?5
            WHERE id = ?6;
            "#,
            params![
                current.comment,
                current.color,
                current.position_data,
                current.updated_at,
                current.hlc,
                id,
            ],
        )?;

        Ok(current)
    })
}

pub fn delete_annotation(db: &Db, id: &str) -> Result<(), AppError> {
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    db.with_writer(|conn| {
        let rows = conn.execute(
            "UPDATE annotation SET deleted_at = ?1, hlc = ?2 WHERE id = ?3 AND deleted_at IS NULL;",
            params![now, hlc, id],
        )?;
        if rows == 0 {
            return Err(AppError::NotFound {
                entity: "annotation",
                id: id.to_string(),
            });
        }
        Ok(())
    })
}
