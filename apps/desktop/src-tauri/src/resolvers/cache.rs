// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::error::AppError;
use chrono::{Duration, Utc};
use rusqlite::{params, Connection};
use uuid::Uuid;

pub struct CacheEntry {
    pub status_code: u16,
    pub response_body: String,
}

pub fn get_cache(
    conn: &Connection,
    provider: &str,
    identifier_type: &str,
    identifier_value: &str,
) -> Result<Option<CacheEntry>, AppError> {
    let now = Utc::now().to_rfc3339();
    let mut stmt = conn.prepare(
        r#"
        SELECT status_code, response_body
        FROM metadata_cache
        WHERE provider = ?1
          AND identifier_type = ?2
          AND identifier_value = ?3
          AND expires_at > ?4
        ORDER BY created_at DESC
        LIMIT 1;
        "#,
    )?;

    let mut rows = stmt.query(params![provider, identifier_type, identifier_value, now])?;
    if let Some(row) = rows.next()? {
        let status_code: u16 = row.get(0)?;
        let response_body: String = row.get(1)?;
        Ok(Some(CacheEntry {
            status_code,
            response_body,
        }))
    } else {
        Ok(None)
    }
}

#[allow(clippy::too_many_arguments)]
pub fn set_cache(
    conn: &Connection,
    provider: &str,
    identifier_type: &str,
    identifier_value: &str,
    status_code: u16,
    body: &str,
    headers: Option<&str>,
    ttl_seconds: u64,
) -> Result<(), AppError> {
    let now = Utc::now();
    let expires = now + Duration::seconds(ttl_seconds as i64);
    let id = Uuid::now_v7().to_string();

    conn.execute(
        r#"
        INSERT INTO metadata_cache (
            id, provider, identifier_type, identifier_value, status_code, response_body, headers_json, created_at, expires_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9);
        "#,
        params![
            id,
            provider,
            identifier_type,
            identifier_value,
            status_code,
            body,
            headers,
            now.to_rfc3339(),
            expires.to_rfc3339(),
        ],
    )?;

    Ok(())
}

/// A saved answer together with the time it was saved.
pub struct DatedEntry {
    pub status_code: u16,
    pub response_body: String,
    /// When the answer was saved, an RFC 3339 time.
    pub saved_at: String,
    /// The time-to-live has passed. An expired answer is still returned when the caller asks for
    /// it, so a person who is offline can read it with its date.
    pub expired: bool,
}

/// The newest saved answer for the key, expired or not, with its date.
pub fn get_dated(
    conn: &Connection,
    provider: &str,
    identifier_type: &str,
    identifier_value: &str,
) -> Result<Option<DatedEntry>, AppError> {
    let now = Utc::now().to_rfc3339();
    let mut stmt = conn.prepare(
        r#"
        SELECT status_code, response_body, created_at, expires_at <= ?4
        FROM metadata_cache
        WHERE provider = ?1 AND identifier_type = ?2 AND identifier_value = ?3
        ORDER BY created_at DESC
        LIMIT 1;
        "#,
    )?;
    let mut rows = stmt.query(params![provider, identifier_type, identifier_value, now])?;
    match rows.next()? {
        Some(row) => Ok(Some(DatedEntry {
            status_code: row.get(0)?,
            response_body: row.get(1)?,
            saved_at: row.get(2)?,
            expired: row.get(3)?,
        })),
        None => Ok(None),
    }
}

/// Replaces the saved answer for the key with a new one, so a key never collects old copies.
#[allow(clippy::too_many_arguments)]
pub fn replace_cache(
    conn: &Connection,
    provider: &str,
    identifier_type: &str,
    identifier_value: &str,
    status_code: u16,
    body: &str,
    ttl_seconds: u64,
) -> Result<(), AppError> {
    conn.execute(
        "DELETE FROM metadata_cache WHERE provider = ?1 AND identifier_type = ?2 AND identifier_value = ?3;",
        params![provider, identifier_type, identifier_value],
    )?;
    set_cache(
        conn,
        provider,
        identifier_type,
        identifier_value,
        status_code,
        body,
        None,
        ttl_seconds,
    )
}

pub fn prune_expired_cache(conn: &Connection) -> Result<usize, AppError> {
    let now = Utc::now().to_rfc3339();
    let removed = conn.execute(
        "DELETE FROM metadata_cache WHERE expires_at <= ?1;",
        params![now],
    )?;
    Ok(removed)
}
