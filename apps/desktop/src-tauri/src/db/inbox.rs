// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The Inbox: things captured quickly (a thought, a task, a link, a DOI) and not yet filed.
//!
//! Capture has to be instant and cannot fail for a reason the person can't fix, so it only
//! stores text. Turning an item into a page, a task or a reference happens later, in the Inbox
//! screen, where the person chooses; those steps are done by the app with the ordinary commands
//! and then recorded here with [`mark_filed`].

use crate::db::databases::NODE_ID;
use crate::db::Db;
use crate::error::AppError;
use crate::identifiers::parse_doi;
use crate::models::{
    generate_hlc, generate_uuidv7, now_rfc3339, CreateInboxItemInput, InboxItem,
    UpdateInboxItemInput, INBOX_KINDS,
};
use rusqlite::{params, Connection, OptionalExtension};

const MAX_BODY_CHARS: usize = 10_000;

const COLUMNS: &str = "id, workspace_id, kind, body, status, filed_type, filed_id, created_at, \
     updated_at";

fn from_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<InboxItem> {
    Ok(InboxItem {
        id: r.get(0)?,
        workspace_id: r.get(1)?,
        kind: r.get(2)?,
        body: r.get(3)?,
        status: r.get(4)?,
        filed_type: r.get(5)?,
        filed_id: r.get(6)?,
        created_at: r.get(7)?,
        updated_at: r.get(8)?,
    })
}

fn invalid(message: &str) -> AppError {
    AppError::Validation(message.to_string())
}

fn clean_body(raw: &str) -> Result<String, AppError> {
    let body = raw.trim();
    if body.is_empty() {
        return Err(invalid(
            "There is nothing to capture. Type or paste something.",
        ));
    }
    if body.chars().count() > MAX_BODY_CHARS {
        return Err(invalid(
            "That is too long for a quick capture (limit 10,000 characters). Put it in a page instead.",
        ));
    }
    Ok(body.to_string())
}

fn check_kind(kind: &str) -> Result<(), AppError> {
    if INBOX_KINDS.contains(&kind) {
        Ok(())
    } else {
        Err(AppError::Validation(format!(
            "Unknown capture type '{kind}'. Choose one of: {}.",
            INBOX_KINDS.join(", ")
        )))
    }
}

/// Guesses what a capture is: a DOI, a link, or a note. A DOI or link must be the whole text;
/// a sentence that happens to contain one is a note.
pub fn classify(body: &str) -> &'static str {
    let text = body.trim();
    if text.chars().any(char::is_whitespace) {
        return "note";
    }
    if parse_doi(text).is_some() {
        return "doi";
    }
    let lower = text.to_ascii_lowercase();
    if (lower.starts_with("http://") || lower.starts_with("https://")) && lower.len() > 8 {
        return "link";
    }
    "note"
}

fn fetch(conn: &Connection, id: &str) -> Result<InboxItem, AppError> {
    conn.query_row(
        &format!("SELECT {COLUMNS} FROM inbox_item WHERE id = ?1 AND deleted_at IS NULL"),
        params![id],
        from_row,
    )
    .optional()?
    .ok_or(AppError::NotFound {
        entity: "inbox item",
        id: id.to_string(),
    })
}

pub fn create_item(db: &Db, input: CreateInboxItemInput) -> Result<InboxItem, AppError> {
    let body = clean_body(&input.body)?;
    let kind = match input.kind.as_deref() {
        Some(kind) => {
            check_kind(kind)?;
            kind.to_string()
        }
        None => classify(&body).to_string(),
    };
    db.with_writer(|conn| {
        let exists: bool = conn
            .prepare("SELECT 1 FROM workspace WHERE id = ?1 AND deleted_at IS NULL")?
            .exists(params![input.workspace_id])?;
        if !exists {
            return Err(AppError::NotFound {
                entity: "workspace",
                id: input.workspace_id.clone(),
            });
        }
        let id = generate_uuidv7();
        let now = now_rfc3339();
        conn.execute(
            "INSERT INTO inbox_item (id, workspace_id, kind, body, created_at, updated_at, hlc) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6)",
            params![
                id,
                input.workspace_id,
                kind,
                body,
                now,
                generate_hlc(NODE_ID)
            ],
        )?;
        fetch(conn, &id)
    })
}

/// Items of a workspace, newest first. `status` is `new`, `filed` or `dismissed`.
pub fn list_items(db: &Db, workspace_id: &str, status: &str) -> Result<Vec<InboxItem>, AppError> {
    if !["new", "filed", "dismissed"].contains(&status) {
        return Err(invalid(
            "Unknown Inbox filter. Choose new, filed or dismissed.",
        ));
    }
    db.with_reader(|conn| {
        let mut stmt = conn.prepare(&format!(
            "SELECT {COLUMNS} FROM inbox_item \
             WHERE workspace_id = ?1 AND status = ?2 AND deleted_at IS NULL \
             ORDER BY created_at DESC, id DESC"
        ))?;
        let rows = stmt.query_map(params![workspace_id, status], from_row)?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    })
}

pub fn count_new(db: &Db, workspace_id: &str) -> Result<i64, AppError> {
    db.with_reader(|conn| {
        Ok(conn.query_row(
            "SELECT COUNT(*) FROM inbox_item \
             WHERE workspace_id = ?1 AND status = 'new' AND deleted_at IS NULL",
            params![workspace_id],
            |r| r.get(0),
        )?)
    })
}

pub fn update_item(db: &Db, id: &str, input: UpdateInboxItemInput) -> Result<InboxItem, AppError> {
    db.with_writer(|conn| {
        let existing = fetch(conn, id)?;
        if existing.status != "new" {
            return Err(invalid(
                "This item has already been filed or dismissed, so it can't be edited.",
            ));
        }
        let body = match &input.body {
            Some(b) => clean_body(b)?,
            None => existing.body.clone(),
        };
        let kind = match &input.kind {
            Some(k) => {
                check_kind(k)?;
                k.clone()
            }
            None => existing.kind.clone(),
        };
        conn.execute(
            "UPDATE inbox_item SET body = ?1, kind = ?2, updated_at = ?3, hlc = ?4 WHERE id = ?5",
            params![body, kind, now_rfc3339(), generate_hlc(NODE_ID), id],
        )?;
        fetch(conn, id)
    })
}

/// Records where an item went. The item stays, marked filed, so the Inbox can show history and
/// nothing is lost if the filing step is undone elsewhere.
pub fn mark_filed(
    db: &Db,
    id: &str,
    filed_type: &str,
    filed_id: &str,
) -> Result<InboxItem, AppError> {
    if !["page", "task", "reference"].contains(&filed_type) {
        return Err(invalid(
            "An item can be filed as a page, a task or a reference.",
        ));
    }
    db.with_writer(|conn| {
        fetch(conn, id)?;
        conn.execute(
            "UPDATE inbox_item SET status = 'filed', filed_type = ?1, filed_id = ?2, \
             updated_at = ?3, hlc = ?4 WHERE id = ?5",
            params![
                filed_type,
                filed_id,
                now_rfc3339(),
                generate_hlc(NODE_ID),
                id
            ],
        )?;
        fetch(conn, id)
    })
}

/// Sets an item aside. It is not deleted: it can be brought back with [`restore`].
pub fn dismiss(db: &Db, id: &str) -> Result<InboxItem, AppError> {
    set_status(db, id, "dismissed")
}

pub fn restore(db: &Db, id: &str) -> Result<InboxItem, AppError> {
    set_status(db, id, "new")
}

fn set_status(db: &Db, id: &str, status: &str) -> Result<InboxItem, AppError> {
    db.with_writer(|conn| {
        fetch(conn, id)?;
        conn.execute(
            "UPDATE inbox_item SET status = ?1, filed_type = NULL, filed_id = NULL, \
             updated_at = ?2, hlc = ?3 WHERE id = ?4",
            params![status, now_rfc3339(), generate_hlc(NODE_ID), id],
        )?;
        fetch(conn, id)
    })
}

#[cfg(test)]
mod tests {
    use super::classify;

    #[test]
    fn a_whole_doi_or_link_is_recognised() {
        assert_eq!(classify("10.1038/nature14539"), "doi");
        assert_eq!(classify("https://doi.org/10.1038/nature14539"), "doi");
        assert_eq!(classify("https://example.org/paper"), "link");
        assert_eq!(classify("  http://example.org  "), "link");
    }

    #[test]
    fn a_sentence_containing_a_doi_or_link_is_a_note() {
        assert_eq!(classify("read 10.1038/nature14539 before Friday"), "note");
        assert_eq!(
            classify("see https://example.org/paper for the data"),
            "note"
        );
        assert_eq!(classify("email the committee"), "note");
        assert_eq!(classify("https://"), "note");
    }
}
