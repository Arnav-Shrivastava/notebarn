// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::db::Db;
use crate::error::AppError;
use crate::fractional_index::{FractionalIndex, START_KEY};
use crate::models::{
    generate_hlc, generate_uuidv7, now_rfc3339, CompactPageYjsUpdatesInput,
    CreatePageFromTemplateInput, CreatePageInput, CreatePageVersionInput, Page, PageVersion,
    PageVersionSummary, PageYjsDocResponse, SavePageYjsUpdateInput, UpdatePageInput,
};
use rusqlite::params;

pub fn create_page(db: &Db, input: CreatePageInput) -> Result<Page, AppError> {
    let id = generate_uuidv7();
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");
    let position = input.position.unwrap_or(0.0);

    // Compute order_key if not provided: place after latest sibling
    let order_key = match input.order_key {
        Some(k) if !k.is_empty() => k,
        _ => {
            let last_sibling_key: Option<String> = db.with_reader(|conn| {
                let mut stmt = conn.prepare(
                    r#"
                    SELECT order_key FROM page
                    WHERE workspace_id = ?1 AND parent_page_id IS ?2 AND deleted_at IS NULL
                    ORDER BY order_key DESC, id DESC
                    LIMIT 1;
                    "#,
                )?;
                let mut rows = stmt.query(params![input.workspace_id, input.parent_page_id])?;
                if let Some(r) = rows.next()? {
                    Ok(Some(r.get(0)?))
                } else {
                    Ok(None)
                }
            })?;

            match last_sibling_key {
                Some(prev) => FractionalIndex::midpoint(Some(&prev), None),
                None => START_KEY.to_string(),
            }
        }
    };

    let page_font = input.page_font.unwrap_or_else(|| "sans".to_string());
    let width = input.width.unwrap_or_else(|| "default".to_string());
    let is_locked = input.is_locked.unwrap_or(false);

    let page = Page {
        id: id.clone(),
        workspace_id: input.workspace_id,
        parent_page_id: input.parent_page_id,
        title: input.title,
        icon: input.icon,
        cover_url: input.cover_url,
        is_favorite: false,
        position,
        order_key,
        page_font,
        width,
        is_locked,
        created_at: now.clone(),
        updated_at: now,
        deleted_at: None,
        hlc,
    };

    db.with_writer(|conn| {
        conn.execute(
            r#"
            INSERT INTO page (id, workspace_id, parent_page_id, title, icon, cover_url, is_favorite, position, order_key, page_font, width, is_locked, created_at, updated_at, deleted_at, hlc)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16);
            "#,
            params![
                page.id,
                page.workspace_id,
                page.parent_page_id,
                page.title,
                page.icon,
                page.cover_url,
                page.is_favorite as i32,
                page.position,
                page.order_key,
                page.page_font,
                page.width,
                page.is_locked as i32,
                page.created_at,
                page.updated_at,
                page.deleted_at,
                page.hlc,
            ],
        )?;
        Ok(())
    })?;

    Ok(page)
}

pub fn list_pages(db: &Db, workspace_id: &str) -> Result<Vec<Page>, AppError> {
    db.with_reader(|conn| {
        let mut stmt = conn.prepare(
            r#"
            SELECT id, workspace_id, parent_page_id, title, icon, cover_url, is_favorite, position, order_key, page_font, width, is_locked, created_at, updated_at, deleted_at, hlc
            FROM page
            WHERE workspace_id = ?1 AND deleted_at IS NULL
              AND id NOT IN (SELECT page_id FROM row WHERE page_id IS NOT NULL AND deleted_at IS NULL)
            ORDER BY order_key ASC, id ASC;
            "#,
        )?;

        let rows = stmt.query_map(params![workspace_id], |row| {
            let is_favorite_int: i32 = row.get(6)?;
            let is_locked_int: i32 = row.get(11)?;
            Ok(Page {
                id: row.get(0)?,
                workspace_id: row.get(1)?,
                parent_page_id: row.get(2)?,
                title: row.get(3)?,
                icon: row.get(4)?,
                cover_url: row.get(5)?,
                is_favorite: is_favorite_int != 0,
                position: row.get(7)?,
                order_key: row.get(8)?,
                page_font: row.get(9)?,
                width: row.get(10)?,
                is_locked: is_locked_int != 0,
                created_at: row.get(12)?,
                updated_at: row.get(13)?,
                deleted_at: row.get(14)?,
                hlc: row.get(15)?,
            })
        })?;

        let mut list = Vec::new();
        for r in rows {
            list.push(r?);
        }
        Ok(list)
    })
}

pub fn get_page(db: &Db, id: &str) -> Result<Page, AppError> {
    db.with_reader(|conn| {
        let mut stmt = conn.prepare(
            r#"
            SELECT id, workspace_id, parent_page_id, title, icon, cover_url, is_favorite, position, order_key, page_font, width, is_locked, created_at, updated_at, deleted_at, hlc
            FROM page
            WHERE id = ?1;
            "#,
        )?;

        stmt.query_row(params![id], |row| {
            let is_favorite_int: i32 = row.get(6)?;
            let is_locked_int: i32 = row.get(11)?;
            Ok(Page {
                id: row.get(0)?,
                workspace_id: row.get(1)?,
                parent_page_id: row.get(2)?,
                title: row.get(3)?,
                icon: row.get(4)?,
                cover_url: row.get(5)?,
                is_favorite: is_favorite_int != 0,
                position: row.get(7)?,
                order_key: row.get(8)?,
                page_font: row.get(9)?,
                width: row.get(10)?,
                is_locked: is_locked_int != 0,
                created_at: row.get(12)?,
                updated_at: row.get(13)?,
                deleted_at: row.get(14)?,
                hlc: row.get(15)?,
            })
        })
        .map_err(|err| match err {
            rusqlite::Error::QueryReturnedNoRows => AppError::NotFound {
                entity: "page",
                id: id.to_string(),
            },
            other => AppError::Sqlite(other),
        })
    })
}

pub fn update_page(db: &Db, id: &str, input: UpdatePageInput) -> Result<Page, AppError> {
    let existing = get_page(db, id)?;
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    let title = input.title.unwrap_or(existing.title);
    let parent_page_id = match input.parent_page_id {
        Some(ref p) if p.is_empty() => None,
        Some(p) => Some(p),
        None => existing.parent_page_id,
    };

    // Cycle prevention validation:
    // A page cannot be its own parent, nor can it have a descendant as its parent.
    if let Some(ref new_parent) = parent_page_id {
        if new_parent == id {
            return Err(AppError::Validation(
                "A page cannot be its own parent".to_string(),
            ));
        }

        let is_descendant: bool = db.with_reader(|conn| {
            let mut stmt = conn.prepare(
                r#"
                WITH RECURSIVE descendants(id) AS (
                    SELECT id FROM page WHERE parent_page_id = ?1 AND deleted_at IS NULL
                    UNION ALL
                    SELECT p.id FROM page p
                    JOIN descendants d ON p.parent_page_id = d.id
                    WHERE p.deleted_at IS NULL
                )
                SELECT 1 FROM descendants WHERE id = ?2 LIMIT 1;
                "#,
            )?;
            let res = stmt.exists(params![id, new_parent])?;
            Ok(res)
        })?;

        if is_descendant {
            return Err(AppError::Validation(
                "Cannot set parent: target page is a descendant of this page, which would create a cycle".to_string(),
            ));
        }
    }

    let icon = match input.icon {
        Some(ref i) if i.is_empty() => None,
        Some(i) => Some(i),
        None => existing.icon,
    };
    let cover_url = match input.cover_url {
        Some(ref c) if c.is_empty() => None,
        Some(c) => Some(c),
        None => existing.cover_url,
    };
    let is_favorite = input.is_favorite.unwrap_or(existing.is_favorite);
    let position = input.position.unwrap_or(existing.position);
    let order_key = input.order_key.unwrap_or(existing.order_key);
    let page_font = input.page_font.unwrap_or(existing.page_font);
    let width = input.width.unwrap_or(existing.width);
    let is_locked = input.is_locked.unwrap_or(existing.is_locked);

    db.with_writer(|conn| {
        conn.execute(
            r#"
            UPDATE page
            SET title = ?1, parent_page_id = ?2, icon = ?3, cover_url = ?4, is_favorite = ?5,
                position = ?6, order_key = ?7, page_font = ?8, width = ?9, is_locked = ?10,
                updated_at = ?11, hlc = ?12
            WHERE id = ?13;
            "#,
            params![
                title,
                parent_page_id,
                icon,
                cover_url,
                is_favorite as i32,
                position,
                order_key,
                page_font,
                width,
                is_locked as i32,
                now,
                hlc,
                id,
            ],
        )?;
        crate::db::database_views::sync_page_title_to_row(conn, id, &title)?;
        Ok(())
    })?;

    get_page(db, id)
}

pub fn delete_page(db: &Db, id: &str) -> Result<(), AppError> {
    let _ = get_page(db, id)?;
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    db.with_writer(|conn| {
        // Cascading soft-delete: recursively soft-delete all descendant child pages with the same tombstone HLC
        conn.execute(
            r#"
            WITH RECURSIVE descendants(id) AS (
                SELECT id FROM page WHERE id = ?1 AND deleted_at IS NULL
                UNION ALL
                SELECT p.id FROM page p
                JOIN descendants d ON p.parent_page_id = d.id
                WHERE p.deleted_at IS NULL
            )
            UPDATE page
            SET deleted_at = ?2, updated_at = ?2, hlc = ?3
            WHERE id IN (SELECT id FROM descendants);
            "#,
            params![id, now, hlc],
        )?;
        Ok(())
    })
}

pub fn restore_page(db: &Db, id: &str) -> Result<Page, AppError> {
    let page = get_page(db, id)?;
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    db.with_writer(|conn| {
        // If parent is trashed or no longer exists, re-parent to workspace root (None)
        if let Some(ref pid) = page.parent_page_id {
            let parent_is_trashed: bool = conn
                .query_row(
                    "SELECT 1 FROM page WHERE id = ?1 AND deleted_at IS NOT NULL;",
                    params![pid],
                    |_| Ok(true),
                )
                .unwrap_or(false);

            let parent_exists: bool = conn
                .query_row("SELECT 1 FROM page WHERE id = ?1;", params![pid], |_| {
                    Ok(true)
                })
                .unwrap_or(false);

            if parent_is_trashed || !parent_exists {
                conn.execute(
                    "UPDATE page SET parent_page_id = NULL WHERE id = ?1;",
                    params![id],
                )?;
            }
        }

        // Restore the page and the sub-pages that were deleted along with it. A sub-page that
        // was deleted on its own, earlier, has a different deletion time and stays in the
        // Trash: the person chose to delete it separately.
        conn.execute(
            r#"
            WITH RECURSIVE descendants(id) AS (
                SELECT id FROM page WHERE id = ?1
                UNION ALL
                SELECT p.id FROM page p
                JOIN descendants d ON p.parent_page_id = d.id
                WHERE p.deleted_at = ?4
            )
            UPDATE page
            SET deleted_at = NULL, updated_at = ?2, hlc = ?3
            WHERE id IN (SELECT id FROM descendants) AND deleted_at IS NOT NULL;
            "#,
            params![id, now, hlc, page.deleted_at],
        )?;
        Ok(())
    })?;

    get_page(db, id)
}

pub fn list_trash(db: &Db, workspace_id: &str) -> Result<Vec<Page>, AppError> {
    db.with_reader(|conn| {
        let mut stmt = conn.prepare(
            r#"
            SELECT id, workspace_id, parent_page_id, title, icon, cover_url, is_favorite, position, order_key, page_font, width, is_locked, created_at, updated_at, deleted_at, hlc
            FROM page
            WHERE workspace_id = ?1 AND deleted_at IS NOT NULL
            ORDER BY deleted_at DESC;
            "#,
        )?;

        let rows = stmt.query_map(params![workspace_id], |row| {
            let is_favorite_int: i32 = row.get(6)?;
            let is_locked_int: i32 = row.get(11)?;
            Ok(Page {
                id: row.get(0)?,
                workspace_id: row.get(1)?,
                parent_page_id: row.get(2)?,
                title: row.get(3)?,
                icon: row.get(4)?,
                cover_url: row.get(5)?,
                is_favorite: is_favorite_int != 0,
                position: row.get(7)?,
                order_key: row.get(8)?,
                page_font: row.get(9)?,
                width: row.get(10)?,
                is_locked: is_locked_int != 0,
                created_at: row.get(12)?,
                updated_at: row.get(13)?,
                deleted_at: row.get(14)?,
                hlc: row.get(15)?,
            })
        })?;

        let mut list = Vec::new();
        for r in rows {
            list.push(r?);
        }
        Ok(list)
    })
}

pub fn delete_page_permanent(db: &Db, id: &str) -> Result<(), AppError> {
    db.with_writer(|conn| {
        conn.execute("DELETE FROM page WHERE id = ?1;", params![id])?;
        Ok(())
    })
}

// --- Yjs Document Persistence ---

pub fn save_page_yjs_update(db: &Db, input: SavePageYjsUpdateInput) -> Result<(), AppError> {
    let id = generate_uuidv7();
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    db.with_writer(|conn| {
        let tx = conn.transaction()?;

        tx.execute(
            r#"
            INSERT INTO page_yjs_update (id, workspace_id, page_id, update_binary, created_at, hlc)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6);
            "#,
            params![
                id,
                input.workspace_id,
                input.page_id,
                input.update_binary,
                now,
                hlc
            ],
        )?;

        // Update page updated_at and hlc
        tx.execute(
            "UPDATE page SET updated_at = ?1, hlc = ?2 WHERE id = ?3;",
            params![now, hlc, input.page_id],
        )?;

        // Update plain_text in page_fts if provided
        if let Some(ref text) = input.plain_text {
            let updated = tx.execute(
                "UPDATE page_fts SET body = ?1 WHERE page_id = ?2;",
                params![text, input.page_id],
            )?;
            if updated == 0 {
                tx.execute(
                    r#"
                    INSERT INTO page_fts(rowid, page_id, title, body)
                    SELECT rowid, id, coalesce(title, ''), ?1
                    FROM page WHERE id = ?2;
                    "#,
                    params![text, input.page_id],
                )?;
            }
        }

        tx.commit()?;
        Ok(())
    })
}

pub fn get_page_yjs_doc(db: &Db, page_id: &str) -> Result<PageYjsDocResponse, AppError> {
    db.with_reader(|conn| {
        // 1. Fetch latest snapshot
        let mut snapshot_stmt = conn.prepare(
            r#"
            SELECT doc_binary, created_at
            FROM page_yjs_snapshot
            WHERE page_id = ?1
            ORDER BY created_at DESC
            LIMIT 1;
            "#,
        )?;

        let mut snapshot = None;
        let mut snapshot_time = String::new();
        let mut rows = snapshot_stmt.query(params![page_id])?;
        if let Some(row) = rows.next()? {
            snapshot = Some(row.get(0)?);
            snapshot_time = row.get(1)?;
        }

        // 2. Fetch updates created after snapshot (or all updates if no snapshot)
        let mut updates = Vec::new();
        if snapshot.is_some() {
            let mut stmt = conn.prepare(
                r#"
                SELECT update_binary
                FROM page_yjs_update
                WHERE page_id = ?1 AND created_at >= ?2
                ORDER BY created_at ASC;
                "#,
            )?;
            let rows = stmt.query_map(params![page_id, snapshot_time], |row| row.get(0))?;
            for u in rows {
                updates.push(u?);
            }
        } else {
            let mut stmt = conn.prepare(
                r#"
                SELECT update_binary
                FROM page_yjs_update
                WHERE page_id = ?1
                ORDER BY created_at ASC;
                "#,
            )?;
            let rows = stmt.query_map(params![page_id], |row| row.get(0))?;
            for u in rows {
                updates.push(u?);
            }
        }

        Ok(PageYjsDocResponse {
            page_id: page_id.to_string(),
            snapshot,
            updates,
        })
    })
}

pub fn compact_page_yjs_updates(
    db: &Db,
    input: CompactPageYjsUpdatesInput,
) -> Result<(), AppError> {
    let id = generate_uuidv7();
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    db.with_writer(|conn| {
        let tx = conn.transaction()?;

        // Delete old snapshots for this page
        tx.execute(
            "DELETE FROM page_yjs_snapshot WHERE page_id = ?1;",
            params![input.page_id],
        )?;

        // Insert new full snapshot
        tx.execute(
            r#"
            INSERT INTO page_yjs_snapshot (id, workspace_id, page_id, doc_binary, state_vector, created_at, hlc)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7);
            "#,
            params![
                id,
                input.workspace_id,
                input.page_id,
                input.doc_binary,
                input.state_vector,
                now,
                hlc
            ],
        )?;

        // Delete all compacted incremental updates
        tx.execute(
            "DELETE FROM page_yjs_update WHERE page_id = ?1;",
            params![input.page_id],
        )?;

        // Update plain text in page_fts if provided
        if let Some(ref text) = input.plain_text {
            let updated = tx.execute(
                "UPDATE page_fts SET body = ?1 WHERE page_id = ?2;",
                params![text, input.page_id],
            )?;
            if updated == 0 {
                tx.execute(
                    r#"
                    INSERT INTO page_fts(rowid, page_id, title, body)
                    SELECT rowid, id, coalesce(title, ''), ?1
                    FROM page WHERE id = ?2;
                    "#,
                    params![text, input.page_id],
                )?;
            }
        }

        tx.commit()?;
        Ok(())
    })
}

// --- Local Version History ---

pub fn create_page_version(
    db: &Db,
    input: CreatePageVersionInput,
) -> Result<PageVersion, AppError> {
    let id = generate_uuidv7();
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");
    let word_count = input.word_count.unwrap_or(0);
    let snapshot_reason = input.snapshot_reason.unwrap_or_else(|| "auto".to_string());

    let version = PageVersion {
        id: id.clone(),
        workspace_id: input.workspace_id,
        page_id: input.page_id,
        title: input.title,
        doc_binary: input.doc_binary,
        word_count,
        snapshot_reason,
        created_at: now,
        hlc,
    };

    db.with_writer(|conn| {
        let tx = conn.transaction()?;

        tx.execute(
            r#"
            INSERT INTO page_version (id, workspace_id, page_id, title, doc_binary, word_count, snapshot_reason, created_at, hlc)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9);
            "#,
            params![
                version.id,
                version.workspace_id,
                version.page_id,
                version.title,
                version.doc_binary,
                version.word_count,
                version.snapshot_reason,
                version.created_at,
                version.hlc,
            ],
        )?;

        // Retention policy: Keep last 50 versions per page
        tx.execute(
            r#"
            DELETE FROM page_version
            WHERE page_id = ?1 AND id NOT IN (
                SELECT id FROM page_version
                WHERE page_id = ?1
                ORDER BY created_at DESC
                LIMIT 50
            );
            "#,
            params![version.page_id],
        )?;

        tx.commit()?;
        Ok(())
    })?;

    Ok(version)
}

pub fn list_page_versions(db: &Db, page_id: &str) -> Result<Vec<PageVersionSummary>, AppError> {
    db.with_reader(|conn| {
        let mut stmt = conn.prepare(
            r#"
            SELECT id, page_id, title, word_count, snapshot_reason, created_at
            FROM page_version
            WHERE page_id = ?1
            ORDER BY created_at DESC, rowid DESC;
            "#,
        )?;

        let rows = stmt.query_map(params![page_id], |row| {
            Ok(PageVersionSummary {
                id: row.get(0)?,
                page_id: row.get(1)?,
                title: row.get(2)?,
                word_count: row.get(3)?,
                snapshot_reason: row.get(4)?,
                created_at: row.get(5)?,
            })
        })?;

        let mut list = Vec::new();
        for r in rows {
            list.push(r?);
        }
        Ok(list)
    })
}

pub fn get_page_version(db: &Db, version_id: &str) -> Result<PageVersion, AppError> {
    db.with_reader(|conn| {
        let mut stmt = conn.prepare(
            r#"
            SELECT id, workspace_id, page_id, title, doc_binary, word_count, snapshot_reason, created_at, hlc
            FROM page_version
            WHERE id = ?1;
            "#,
        )?;

        stmt.query_row(params![version_id], |row| {
            Ok(PageVersion {
                id: row.get(0)?,
                workspace_id: row.get(1)?,
                page_id: row.get(2)?,
                title: row.get(3)?,
                doc_binary: row.get(4)?,
                word_count: row.get(5)?,
                snapshot_reason: row.get(6)?,
                created_at: row.get(7)?,
                hlc: row.get(8)?,
            })
        })
        .map_err(|err| match err {
            rusqlite::Error::QueryReturnedNoRows => AppError::NotFound {
                entity: "page_version",
                id: version_id.to_string(),
            },
            other => AppError::Sqlite(other),
        })
    })
}

pub fn restore_page_version(db: &Db, version_id: &str) -> Result<Page, AppError> {
    let target_version = get_page_version(db, version_id)?;
    let page_id = target_version.page_id.clone();
    let current_page = get_page(db, &page_id)?;

    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    db.with_writer(|conn| {
        let tx = conn.transaction()?;

        // 1. Take a pre-restore version snapshot of the current state so nothing is ever lost
        let current_doc_binary: Option<Vec<u8>> = tx
            .query_row(
                "SELECT doc_binary FROM page_yjs_snapshot WHERE page_id = ?1 ORDER BY created_at DESC LIMIT 1;",
                params![page_id],
                |r| r.get(0),
            )
            .ok();

        if let Some(current_doc) = current_doc_binary {
            let pre_restore_id = generate_uuidv7();
            tx.execute(
                r#"
                INSERT INTO page_version (id, workspace_id, page_id, title, doc_binary, word_count, snapshot_reason, created_at, hlc)
                VALUES (?1, ?2, ?3, ?4, ?5, 0, 'pre-restore', ?6, ?7);
                "#,
                params![
                    pre_restore_id,
                    current_page.workspace_id,
                    page_id,
                    current_page.title,
                    current_doc,
                    now,
                    hlc,
                ],
            )?;
        }

        // 2. Set restored binary as current snapshot
        let new_snapshot_id = generate_uuidv7();
        tx.execute(
            "DELETE FROM page_yjs_snapshot WHERE page_id = ?1;",
            params![page_id],
        )?;

        tx.execute(
            r#"
            INSERT INTO page_yjs_snapshot (id, workspace_id, page_id, doc_binary, state_vector, created_at, hlc)
            VALUES (?1, ?2, ?3, ?4, NULL, ?5, ?6);
            "#,
            params![
                new_snapshot_id,
                current_page.workspace_id,
                page_id,
                target_version.doc_binary,
                now,
                hlc,
            ],
        )?;

        // 3. Clear pending updates
        tx.execute(
            "DELETE FROM page_yjs_update WHERE page_id = ?1;",
            params![page_id],
        )?;

        // 4. Update page title if version had a title, plus updated_at and hlc
        tx.execute(
            "UPDATE page SET title = ?1, updated_at = ?2, hlc = ?3 WHERE id = ?4;",
            params![target_version.title, now, hlc, page_id],
        )?;

        // 5. Create a 'restore' record in version history
        let restore_ver_id = generate_uuidv7();
        tx.execute(
            r#"
            INSERT INTO page_version (id, workspace_id, page_id, title, doc_binary, word_count, snapshot_reason, created_at, hlc)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'restore', ?7, ?8);
            "#,
            params![
                restore_ver_id,
                current_page.workspace_id,
                page_id,
                target_version.title,
                target_version.doc_binary,
                target_version.word_count,
                now,
                hlc,
            ],
        )?;

        tx.commit()?;
        Ok(())
    })?;

    get_page(db, &page_id)
}

// --- Deep Duplication and Templates ---

pub fn duplicate_page(
    db: &Db,
    page_id: &str,
    target_parent_page_id: Option<String>,
) -> Result<Page, AppError> {
    let source = get_page(db, page_id)?;
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    let new_title = if source.title.ends_with("(Copy)") {
        source.title.clone()
    } else {
        format!("{} (Copy)", source.title)
    };

    let parent_id = match target_parent_page_id {
        Some(p) => Some(p),
        None => source.parent_page_id.clone(),
    };

    let new_order_key = FractionalIndex::midpoint(Some(&source.order_key), None);

    let new_page_input = CreatePageInput {
        workspace_id: source.workspace_id.clone(),
        parent_page_id: parent_id,
        title: new_title,
        icon: source.icon.clone(),
        cover_url: source.cover_url.clone(),
        position: Some(source.position + 1.0),
        order_key: Some(new_order_key),
        page_font: Some(source.page_font.clone()),
        width: Some(source.width.clone()),
        is_locked: Some(source.is_locked),
    };

    let cloned_page = create_page(db, new_page_input)?;

    // Duplicate Yjs snapshot and updates if any
    let yjs_doc = get_page_yjs_doc(db, page_id)?;
    if let Some(snapshot) = yjs_doc.snapshot {
        let snapshot_id = generate_uuidv7();
        db.with_writer(|conn| {
            conn.execute(
                r#"
                INSERT INTO page_yjs_snapshot (id, workspace_id, page_id, doc_binary, state_vector, created_at, hlc)
                VALUES (?1, ?2, ?3, ?4, NULL, ?5, ?6);
                "#,
                params![
                    snapshot_id,
                    cloned_page.workspace_id,
                    cloned_page.id,
                    snapshot,
                    now,
                    hlc
                ],
            )?;
            Ok(())
        })?;
    }

    for update in yjs_doc.updates {
        let update_id = generate_uuidv7();
        db.with_writer(|conn| {
            conn.execute(
                r#"
                INSERT INTO page_yjs_update (id, workspace_id, page_id, update_binary, created_at, hlc)
                VALUES (?1, ?2, ?3, ?4, ?5, ?6);
                "#,
                params![
                    update_id,
                    cloned_page.workspace_id,
                    cloned_page.id,
                    update,
                    now,
                    hlc
                ],
            )?;
            Ok(())
        })?;
    }

    // Recursively duplicate child pages
    let child_ids: Vec<String> = db.with_reader(|conn| {
        let mut stmt = conn.prepare(
            "SELECT id FROM page WHERE parent_page_id = ?1 AND deleted_at IS NULL ORDER BY order_key ASC, id ASC;",
        )?;
        let rows = stmt.query_map(params![page_id], |row| row.get(0))?;
        let mut ids: Vec<String> = Vec::new();
        for r in rows {
            ids.push(r?);
        }
        Ok(ids)
    })?;

    for cid in child_ids {
        let _ = duplicate_page(db, &cid, Some(cloned_page.id.clone()))?;
    }

    Ok(cloned_page)
}

pub fn create_page_from_template(
    db: &Db,
    input: CreatePageFromTemplateInput,
) -> Result<Page, AppError> {
    let title = input
        .title
        .unwrap_or_else(|| match input.template_name.as_str() {
            "literature_note" => "Literature Review Note".to_string(),
            "experiment_log" => "Experiment Log".to_string(),
            "meeting_notes" => "Meeting Notes".to_string(),
            "thesis_outline" => "Thesis Outline".to_string(),
            _ => "Untitled Page".to_string(),
        });

    let (icon, page_font, width) = match input.template_name.as_str() {
        "literature_note" => (
            Some("📚".to_string()),
            "serif".to_string(),
            "wide".to_string(),
        ),
        "experiment_log" => (
            Some("🧪".to_string()),
            "mono".to_string(),
            "wide".to_string(),
        ),
        "meeting_notes" => (
            Some("👥".to_string()),
            "sans".to_string(),
            "default".to_string(),
        ),
        "thesis_outline" => (
            Some("🎓".to_string()),
            "serif".to_string(),
            "wide".to_string(),
        ),
        _ => (
            Some("📄".to_string()),
            "sans".to_string(),
            "default".to_string(),
        ),
    };

    let page = create_page(
        db,
        CreatePageInput {
            workspace_id: input.workspace_id,
            parent_page_id: input.parent_page_id,
            title,
            icon,
            cover_url: None,
            position: None,
            order_key: None,
            page_font: Some(page_font),
            width: Some(width),
            is_locked: Some(false),
        },
    )?;

    Ok(page)
}
