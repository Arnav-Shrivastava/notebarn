// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Reading and writing follows and feed items.

use rusqlite::{params, Connection, OptionalExtension, Row};

use super::types::{
    FeedFilter, FeedItem, FeedState, Filters, Follow, FollowError, FollowKind, NewFollow,
    WORK_TYPES,
};
use super::MIN_INTERVAL_HOURS;
use crate::db::Db;
use crate::discovery::{short_id, DiscoveryWork, WorkAuthor};
use crate::models::{generate_hlc, generate_uuidv7, now_rfc3339};

const FOLLOW_COLUMNS: &str =
    "id, workspace_id, kind, label, openalex_id, query_text, filters_json, \
     enabled, interval_hours, last_checked_at, last_attempt_at, last_result_count, \
     last_error_kind, created_at";

fn follow_from(row: &Row<'_>) -> rusqlite::Result<Option<Follow>> {
    let kind: String = row.get(2)?;
    let filters: String = row.get(6)?;
    let Some(kind) = FollowKind::from_stored(&kind) else {
        return Ok(None);
    };
    Ok(Some(Follow {
        id: row.get(0)?,
        workspace_id: row.get(1)?,
        kind,
        label: row.get(3)?,
        openalex_id: row.get(4)?,
        query_text: row.get(5)?,
        filters: serde_json::from_str(&filters).unwrap_or_default(),
        enabled: row.get::<_, i64>(7)? != 0,
        interval_hours: row.get::<_, u32>(8)?,
        last_checked_at: row.get(9)?,
        last_attempt_at: row.get(10)?,
        last_result_count: row.get(11)?,
        last_error_kind: row.get(12)?,
        created_at: row.get(13)?,
    }))
}

/// Checks a follow before it is saved. A follow of an author, topic or paper needs an id of that
/// kind; a search needs words.
pub fn validate(input: &NewFollow) -> Result<NewFollow, FollowError> {
    let label = input.label.trim().chars().take(200).collect::<String>();
    if label.is_empty() {
        return Err(FollowError::NoLabel);
    }
    let mut clean = NewFollow {
        label,
        openalex_id: None,
        query_text: None,
        ..input.clone()
    };
    match input.kind.id_letter() {
        Some(letter) => {
            let id = input
                .openalex_id
                .as_deref()
                .and_then(short_id)
                .filter(|id| id.starts_with(letter))
                .ok_or(FollowError::BadId)?;
            clean.openalex_id = Some(id);
        }
        None => {
            let words = input
                .query_text
                .as_deref()
                .map(|w| w.split_whitespace().collect::<Vec<_>>().join(" "))
                .filter(|w| !w.is_empty())
                .ok_or(FollowError::NoWords)?;
            clean.query_text = Some(words.chars().take(300).collect());
        }
    }
    if let Some(kind) = input.filters.work_type.as_deref() {
        if !WORK_TYPES.contains(&kind) {
            return Err(FollowError::BadType);
        }
    }
    if input.kind != FollowKind::Search {
        clean.filters = Filters::default();
    }
    Ok(clean)
}

/// Creates a follow, or returns the one that already follows the same thing.
pub fn create(db: &Db, input: &NewFollow) -> Result<Follow, FollowError> {
    let input = validate(input)?;
    let filters =
        serde_json::to_string(&input.filters).map_err(|e| FollowError::Storage(e.to_string()))?;
    db.with_writer(|conn| {
        let existing: Option<String> = conn
            .query_row(
                "SELECT id FROM follow WHERE workspace_id = ?1 AND kind = ?2 AND deleted_at IS NULL \
                 AND coalesce(openalex_id, '') = ?3 AND coalesce(query_text, '') = ?4 \
                 AND filters_json = ?5",
                params![
                    input.workspace_id,
                    input.kind.as_str(),
                    input.openalex_id.clone().unwrap_or_default(),
                    input.query_text.clone().unwrap_or_default(),
                    filters
                ],
                |r| r.get(0),
            )
            .optional()?;
        let id = match existing {
            Some(id) => id,
            None => {
                let id = generate_uuidv7();
                let now = now_rfc3339();
                conn.execute(
                    "INSERT INTO follow (id, workspace_id, kind, label, openalex_id, query_text, \
                     filters_json, created_at, updated_at, hlc) \
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8, ?9)",
                    params![
                        id,
                        input.workspace_id,
                        input.kind.as_str(),
                        input.label,
                        input.openalex_id,
                        input.query_text,
                        filters,
                        now,
                        generate_hlc("node0")
                    ],
                )?;
                id
            }
        };
        Ok(id)
    })
    .map_err(FollowError::from)
    .and_then(|id| get(db, &id))
}

pub fn get(db: &Db, id: &str) -> Result<Follow, FollowError> {
    db.with_reader(|conn| {
        Ok(conn
            .query_row(
                &format!(
                    "SELECT {FOLLOW_COLUMNS} FROM follow WHERE id = ?1 AND deleted_at IS NULL"
                ),
                [id],
                follow_from,
            )
            .optional()?
            .flatten())
    })?
    .ok_or(FollowError::NotFound)
}

pub fn list(db: &Db, workspace_id: &str) -> Result<Vec<Follow>, FollowError> {
    Ok(db.with_reader(|conn| {
        let mut statement = conn.prepare(&format!(
            "SELECT {FOLLOW_COLUMNS} FROM follow WHERE workspace_id = ?1 AND deleted_at IS NULL \
             ORDER BY created_at, id"
        ))?;
        let rows = statement.query_map([workspace_id], follow_from)?;
        let mut out = Vec::new();
        for row in rows {
            if let Some(follow) = row? {
                out.push(follow);
            }
        }
        Ok(out)
    })?)
}

fn touch(
    conn: &Connection,
    id: &str,
    set: &str,
    extra: &[&dyn rusqlite::ToSql],
) -> rusqlite::Result<usize> {
    let sql = format!(
        "UPDATE follow SET {set}, updated_at = ?1, hlc = ?2 WHERE id = ?3 AND deleted_at IS NULL"
    );
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");
    let mut all: Vec<&dyn rusqlite::ToSql> = vec![&now, &hlc, &id];
    all.extend_from_slice(extra);
    conn.execute(&sql, all.as_slice())
}

pub fn set_enabled(db: &Db, id: &str, enabled: bool) -> Result<(), FollowError> {
    let changed =
        db.with_writer(|conn| Ok(touch(conn, id, "enabled = ?4", &[&i64::from(enabled)])?))?;
    if changed == 0 {
        return Err(FollowError::NotFound);
    }
    Ok(())
}

pub fn set_interval(db: &Db, id: &str, hours: u32) -> Result<(), FollowError> {
    if hours < MIN_INTERVAL_HOURS {
        return Err(FollowError::IntervalTooShort);
    }
    let changed = db.with_writer(|conn| Ok(touch(conn, id, "interval_hours = ?4", &[&hours])?))?;
    if changed == 0 {
        return Err(FollowError::NotFound);
    }
    Ok(())
}

/// Deletes a follow and the feed items it found that were not saved. A saved item stays: the
/// person chose to keep it.
pub fn delete(db: &Db, id: &str) -> Result<u32, FollowError> {
    db.with_writer(|conn| {
        let now = now_rfc3339();
        let hlc = generate_hlc("node0");
        let removed = conn.execute(
            "UPDATE feed_item SET deleted_at = ?1, updated_at = ?1, hlc = ?2 \
             WHERE follow_id = ?3 AND deleted_at IS NULL AND state IN ('new', 'seen', 'dismissed')",
            params![now, hlc, id],
        )?;
        let changed = conn.execute(
            "UPDATE follow SET deleted_at = ?1, updated_at = ?1, hlc = ?2 \
             WHERE id = ?3 AND deleted_at IS NULL",
            params![now, hlc, id],
        )?;
        if changed == 0 {
            return Err(crate::error::AppError::Validation(
                FollowError::NotFound.to_string(),
            ));
        }
        Ok(u32::try_from(removed).unwrap_or(u32::MAX))
    })
    .map_err(|e| match e {
        crate::error::AppError::Validation(_) => FollowError::NotFound,
        other => other.into(),
    })
}

/// What one check of a follow came to.
pub enum Outcome<'a> {
    Checked { found: u32 },
    Failed { kind: &'a str },
}

pub fn record_attempt(
    db: &Db,
    id: &str,
    now: &str,
    outcome: &Outcome<'_>,
) -> Result<(), FollowError> {
    db.with_writer(|conn| {
        match outcome {
            Outcome::Checked { found } => touch(
                conn,
                id,
                "last_checked_at = ?4, last_attempt_at = ?4, last_result_count = ?5, last_error_kind = NULL",
                &[&now, found],
            )?,
            Outcome::Failed { kind } => touch(
                conn,
                id,
                "last_attempt_at = ?4, last_error_kind = ?5",
                &[&now, kind],
            )?,
        };
        Ok(())
    })?;
    Ok(())
}

/// A paper a follow found, ready to keep.
pub struct NewItem {
    pub work: DiscoveryWork,
    pub abstract_snippet: Option<String>,
}

/// Saves the papers a check found. A paper the follow already has (in any state) is skipped, which
/// is how a paper never appears twice. Returns how many were new.
pub fn add_items(
    db: &Db,
    follow: &Follow,
    items: &[NewItem],
    now: &str,
) -> Result<u32, FollowError> {
    db.with_writer(|conn| {
        let mut added = 0;
        for item in items {
            let authors = serde_json::to_string(&item.work.authors)
                .unwrap_or_else(|_| "[]".to_string());
            let changed = conn.execute(
                "INSERT INTO feed_item (id, workspace_id, follow_id, openalex_id, doi, title, \
                 authors_json, year, venue, abstract_snippet, first_seen_at, created_at, \
                 updated_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11, ?11, ?12) \
                 ON CONFLICT(follow_id, openalex_id) WHERE deleted_at IS NULL DO NOTHING",
                params![
                    generate_uuidv7(),
                    follow.workspace_id,
                    follow.id,
                    item.work.openalex_id,
                    item.work.doi,
                    item.work.title,
                    authors,
                    item.work.year,
                    item.work.venue,
                    item.abstract_snippet,
                    now,
                    generate_hlc("node0")
                ],
            )?;
            added += u32::try_from(changed).unwrap_or(0);
        }
        Ok(added)
    })
    .map_err(Into::into)
}

/// The works a follow already has, in any state.
pub fn known_works(
    db: &Db,
    follow_id: &str,
) -> Result<std::collections::HashSet<String>, FollowError> {
    Ok(db.with_reader(|conn| {
        let mut statement = conn.prepare(
            "SELECT openalex_id FROM feed_item WHERE follow_id = ?1 AND deleted_at IS NULL",
        )?;
        let rows = statement.query_map([follow_id], |r| r.get::<_, String>(0))?;
        Ok(rows.collect::<Result<_, _>>()?)
    })?)
}

fn item_from(row: &Row<'_>) -> rusqlite::Result<FeedItem> {
    let authors: String = row.get(7)?;
    Ok(FeedItem {
        id: row.get(0)?,
        workspace_id: row.get(1)?,
        follow_id: row.get(2)?,
        follow_label: row
            .get::<_, Option<String>>(3)?
            .unwrap_or_else(|| "A follow you deleted".to_string()),
        openalex_id: row.get(4)?,
        doi: row.get(5)?,
        title: row.get(6)?,
        authors: serde_json::from_str::<Vec<WorkAuthor>>(&authors).unwrap_or_default(),
        year: row.get(8)?,
        venue: row.get(9)?,
        abstract_snippet: row.get(10)?,
        first_seen_at: row.get(11)?,
        state: FeedState::from_stored(&row.get::<_, String>(12)?),
    })
}

/// The feed, newest first. A dismissed item is listed only when asked for.
pub fn feed(
    db: &Db,
    workspace_id: &str,
    filter: &FeedFilter,
) -> Result<Vec<FeedItem>, FollowError> {
    Ok(db.with_reader(|conn| {
        let mut statement = conn.prepare(
            "SELECT i.id, i.workspace_id, i.follow_id, f.label, i.openalex_id, i.doi, i.title, \
             i.authors_json, i.year, i.venue, i.abstract_snippet, i.first_seen_at, i.state \
             FROM feed_item i LEFT JOIN follow f ON f.id = i.follow_id AND f.deleted_at IS NULL \
             WHERE i.workspace_id = ?1 AND i.deleted_at IS NULL \
             AND (?2 IS NULL OR i.follow_id = ?2) \
             AND ((?3 IS NULL AND i.state != 'dismissed') OR i.state = ?3) \
             ORDER BY i.first_seen_at DESC, i.id",
        )?;
        let rows = statement.query_map(
            params![
                workspace_id,
                filter.follow_id,
                filter.state.map(FeedState::as_str)
            ],
            item_from,
        )?;
        Ok(rows.collect::<Result<_, _>>()?)
    })?)
}

pub fn new_count(db: &Db, workspace_id: &str) -> Result<u32, FollowError> {
    Ok(db.with_reader(|conn| {
        Ok(conn.query_row(
            "SELECT count(*) FROM feed_item WHERE workspace_id = ?1 AND deleted_at IS NULL AND state = 'new'",
            [workspace_id],
            |r| r.get(0),
        )?)
    })?)
}

pub fn set_state(db: &Db, item_id: &str, state: FeedState) -> Result<(), FollowError> {
    let changed = db.with_writer(|conn| {
        Ok(conn.execute(
            "UPDATE feed_item SET state = ?1, updated_at = ?2, hlc = ?3 WHERE id = ?4 AND deleted_at IS NULL",
            params![state.as_str(), now_rfc3339(), generate_hlc("node0"), item_id],
        )?)
    })?;
    if changed == 0 {
        return Err(FollowError::NotFound);
    }
    Ok(())
}

/// Turns every new item into a seen one.
pub fn mark_all_seen(db: &Db, workspace_id: &str) -> Result<u32, FollowError> {
    Ok(db.with_writer(|conn| {
        let changed = conn.execute(
            "UPDATE feed_item SET state = 'seen', updated_at = ?1, hlc = ?2 \
             WHERE workspace_id = ?3 AND deleted_at IS NULL AND state = 'new'",
            params![now_rfc3339(), generate_hlc("node0"), workspace_id],
        )?;
        Ok(u32::try_from(changed).unwrap_or(u32::MAX))
    })?)
}
