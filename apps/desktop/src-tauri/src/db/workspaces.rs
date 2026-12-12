// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::db::Db;
use crate::error::AppError;
use crate::models::{
    generate_hlc, generate_uuidv7, now_rfc3339, CreateWorkspaceInput, UpdateWorkspaceInput,
    Workspace,
};
use rusqlite::params;

pub fn create_workspace(db: &Db, input: CreateWorkspaceInput) -> Result<Workspace, AppError> {
    let id = generate_uuidv7();
    let slug = input
        .slug
        .unwrap_or_else(|| input.name.to_lowercase().trim().replace(' ', "-"));
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    let workspace = Workspace {
        id: id.clone(),
        name: input.name,
        slug,
        icon: input.icon,
        description: input.description,
        created_at: now.clone(),
        updated_at: now,
        deleted_at: None,
        hlc,
    };

    db.with_writer(|conn| {
        conn.execute(
            r#"
            INSERT INTO workspace (id, name, slug, icon, description, created_at, updated_at, deleted_at, hlc)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9);
            "#,
            params![
                workspace.id,
                workspace.name,
                workspace.slug,
                workspace.icon,
                workspace.description,
                workspace.created_at,
                workspace.updated_at,
                workspace.deleted_at,
                workspace.hlc,
            ],
        )?;
        crate::db::projections::references::ensure_references_database(conn, &workspace.id)?;
        crate::db::workflow::ensure_workflow_databases(conn, &workspace.id)?;
        Ok(())
    })?;

    Ok(workspace)
}

pub fn list_workspaces(db: &Db) -> Result<Vec<Workspace>, AppError> {
    db.with_reader(|conn| {
        let mut stmt = conn.prepare(
            r#"
            SELECT id, name, slug, icon, description, created_at, updated_at, deleted_at, hlc
            FROM workspace
            WHERE deleted_at IS NULL
            ORDER BY created_at ASC;
            "#,
        )?;

        let rows = stmt.query_map([], |row| {
            Ok(Workspace {
                id: row.get(0)?,
                name: row.get(1)?,
                slug: row.get(2)?,
                icon: row.get(3)?,
                description: row.get(4)?,
                created_at: row.get(5)?,
                updated_at: row.get(6)?,
                deleted_at: row.get(7)?,
                hlc: row.get(8)?,
            })
        })?;

        let mut list = Vec::new();
        for r in rows {
            list.push(r?);
        }
        Ok(list)
    })
}

pub fn get_workspace(db: &Db, id: &str) -> Result<Workspace, AppError> {
    db.with_reader(|conn| {
        let mut stmt = conn.prepare(
            r#"
            SELECT id, name, slug, icon, description, created_at, updated_at, deleted_at, hlc
            FROM workspace
            WHERE id = ?1 AND deleted_at IS NULL;
            "#,
        )?;

        stmt.query_row(params![id], |row| {
            Ok(Workspace {
                id: row.get(0)?,
                name: row.get(1)?,
                slug: row.get(2)?,
                icon: row.get(3)?,
                description: row.get(4)?,
                created_at: row.get(5)?,
                updated_at: row.get(6)?,
                deleted_at: row.get(7)?,
                hlc: row.get(8)?,
            })
        })
        .map_err(|err| match err {
            rusqlite::Error::QueryReturnedNoRows => AppError::NotFound {
                entity: "workspace",
                id: id.to_string(),
            },
            other => AppError::Sqlite(other),
        })
    })
}

pub fn update_workspace(
    db: &Db,
    id: &str,
    input: UpdateWorkspaceInput,
) -> Result<Workspace, AppError> {
    let existing = get_workspace(db, id)?;

    let name = input.name.unwrap_or(existing.name);
    let slug = input.slug.unwrap_or(existing.slug);
    let icon = input.icon.or(existing.icon);
    let description = input.description.or(existing.description);
    let updated_at = now_rfc3339();
    let hlc = generate_hlc("node0");

    db.with_writer(|conn| {
        let affected = conn.execute(
            r#"
            UPDATE workspace
            SET name = ?1, slug = ?2, icon = ?3, description = ?4, updated_at = ?5, hlc = ?6
            WHERE id = ?7 AND deleted_at IS NULL;
            "#,
            params![name, slug, icon, description, updated_at, hlc, id],
        )?;

        if affected == 0 {
            return Err(AppError::NotFound {
                entity: "workspace",
                id: id.to_string(),
            });
        }
        Ok(())
    })?;

    get_workspace(db, id)
}

pub fn delete_workspace(db: &Db, id: &str) -> Result<(), AppError> {
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    db.with_writer(|conn| {
        let affected = conn.execute(
            r#"
            UPDATE workspace
            SET deleted_at = ?1, updated_at = ?1, hlc = ?2
            WHERE id = ?3 AND deleted_at IS NULL;
            "#,
            params![now, hlc, id],
        )?;

        if affected == 0 {
            return Err(AppError::NotFound {
                entity: "workspace",
                id: id.to_string(),
            });
        }
        Ok(())
    })
}
