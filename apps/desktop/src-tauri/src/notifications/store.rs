// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Creating, listing and changing notifications.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::error::AppError;
use crate::models::{generate_hlc, generate_uuidv7, now_rfc3339};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(rename = "NotificationKind")]
pub enum Kind {
    Retraction,
    FollowFeed,
    Integrity,
    System,
}

impl Kind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Retraction => "retraction",
            Self::FollowFeed => "follow_feed",
            Self::Integrity => "integrity",
            Self::System => "system",
        }
    }
    fn from_stored(text: &str) -> Self {
        match text {
            "retraction" => Self::Retraction,
            "follow_feed" => Self::FollowFeed,
            "integrity" => Self::Integrity,
            _ => Self::System,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(rename = "NotificationSeverity")]
pub enum Severity {
    Info,
    Warning,
}

impl Severity {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Info => "info",
            Self::Warning => "warning",
        }
    }
    fn from_stored(text: &str) -> Self {
        if text == "warning" {
            Self::Warning
        } else {
            Self::Info
        }
    }
}

/// A link from a notification to something in the library.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "NotificationLink")]
pub struct Link {
    /// `reference` or `page`.
    #[serde(rename = "type")]
    #[ts(rename = "type")]
    pub kind: String,
    pub id: String,
    pub label: String,
    /// For a page: the reference whose citation to open the page at.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub reference_id: Option<String>,
}

pub struct NewNotification {
    pub workspace_id: String,
    pub kind: Kind,
    pub severity: Severity,
    pub title: String,
    pub body: String,
    pub links: Vec<Link>,
    /// Names the thing the notification is about. The same key never creates a second row.
    pub source_key: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "AppNotification")]
pub struct Notification {
    pub id: String,
    pub workspace_id: String,
    pub kind: Kind,
    pub severity: Severity,
    pub title: String,
    pub body: String,
    pub links: Vec<Link>,
    pub created_at: String,
    #[ts(optional)]
    pub read_at: Option<String>,
}

/// Creates the notification unless one with this key exists (read, unread or dismissed). Returns
/// whether a new one was created.
pub fn create(conn: &Connection, n: &NewNotification) -> Result<bool, AppError> {
    let now = now_rfc3339();
    let links = serde_json::to_string(&n.links)
        .map_err(|e| AppError::Internal(format!("Could not save notification links: {e}")))?;
    let changed = conn.execute(
        "INSERT INTO app_notification (id, workspace_id, kind, severity, title, body, links_json, \
         source_key, created_at, updated_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9, ?10) \
         ON CONFLICT(workspace_id, source_key) WHERE deleted_at IS NULL DO NOTHING",
        params![
            generate_uuidv7(),
            n.workspace_id,
            n.kind.as_str(),
            n.severity.as_str(),
            n.title,
            n.body,
            links,
            n.source_key,
            now,
            generate_hlc("node0")
        ],
    )?;
    Ok(changed > 0)
}

fn from_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<Notification> {
    let links: String = r.get(6)?;
    Ok(Notification {
        id: r.get(0)?,
        workspace_id: r.get(1)?,
        kind: Kind::from_stored(&r.get::<_, String>(2)?),
        severity: Severity::from_stored(&r.get::<_, String>(3)?),
        title: r.get(4)?,
        body: r.get(5)?,
        links: serde_json::from_str(&links).unwrap_or_default(),
        created_at: r.get(7)?,
        read_at: r.get(8)?,
    })
}

/// The notifications of a workspace that were not dismissed, newest first.
pub fn list(
    conn: &Connection,
    workspace_id: &str,
    limit: u32,
) -> Result<Vec<Notification>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT id, workspace_id, kind, severity, title, body, links_json, created_at, read_at \
         FROM app_notification \
         WHERE workspace_id = ?1 AND deleted_at IS NULL AND dismissed_at IS NULL \
         ORDER BY created_at DESC, id DESC LIMIT ?2",
    )?;
    let rows = stmt.query_map(params![workspace_id, limit], from_row)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn unread_count(conn: &Connection, workspace_id: &str) -> Result<u32, AppError> {
    Ok(conn.query_row(
        "SELECT count(*) FROM app_notification WHERE workspace_id = ?1 AND deleted_at IS NULL \
         AND dismissed_at IS NULL AND read_at IS NULL",
        params![workspace_id],
        |r| r.get(0),
    )?)
}

fn touch(conn: &Connection, id: &str, column: &str, value: Option<&str>) -> Result<(), AppError> {
    let sql = format!(
        "UPDATE app_notification SET {column} = ?1, updated_at = ?2, hlc = ?3 \
         WHERE id = ?4 AND deleted_at IS NULL"
    );
    let changed = conn.execute(
        &sql,
        params![value, now_rfc3339(), generate_hlc("node0"), id],
    )?;
    if changed == 0 {
        return Err(AppError::NotFound {
            entity: "app_notification",
            id: id.to_string(),
        });
    }
    Ok(())
}

pub fn mark_read(conn: &Connection, id: &str, read: bool) -> Result<(), AppError> {
    let now = now_rfc3339();
    touch(conn, id, "read_at", read.then_some(now.as_str()))
}

pub fn mark_all_read(conn: &Connection, workspace_id: &str) -> Result<u32, AppError> {
    let now = now_rfc3339();
    let changed = conn.execute(
        "UPDATE app_notification SET read_at = ?1, updated_at = ?1, hlc = ?2 \
         WHERE workspace_id = ?3 AND deleted_at IS NULL AND dismissed_at IS NULL AND read_at IS NULL",
        params![now, generate_hlc("node0"), workspace_id],
    )?;
    Ok(u32::try_from(changed).unwrap_or(u32::MAX))
}

/// Hides the notification from the panel. The row stays, so the same thing is not announced again.
pub fn dismiss(conn: &Connection, id: &str) -> Result<(), AppError> {
    let now = now_rfc3339();
    touch(conn, id, "dismissed_at", Some(&now))
}

pub fn exists(conn: &Connection, workspace_id: &str, source_key: &str) -> Result<bool, AppError> {
    Ok(conn
        .query_row(
            "SELECT 1 FROM app_notification WHERE workspace_id = ?1 AND source_key = ?2 \
             AND deleted_at IS NULL",
            params![workspace_id, source_key],
            |_| Ok(()),
        )
        .optional()?
        .is_some())
}
