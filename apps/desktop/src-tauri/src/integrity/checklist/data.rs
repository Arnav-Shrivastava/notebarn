// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! What the checklist reads and remembers: the cited references, the reading list, the choices made
//! for a page and the items the person dismissed. Nothing here uses the network.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use std::collections::BTreeSet;

use crate::cite::sources::resolve;
use crate::db::databases::NODE_ID;
use crate::db::duplicates::detect_duplicates;
use crate::db::Db;
use crate::error::AppError;
use crate::integrity::store::{self, insert_dismissal};
use crate::integrity::verify::Status;
use crate::models::{generate_hlc, generate_uuidv7, now_rfc3339};
use crate::retraction::alerts::open_notices;
use crate::retraction::notice::Nature;

/// What `integrity_dismissal` is told a checklist item is about.
const SUBJECT_TYPE: &str = "page";
const CHECK_KIND: &str = "checklist";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ChecklistCreator {
    pub family: Option<String>,
    pub given: Option<String>,
    pub literal: Option<String>,
}

/// What the last verification of a reference says about it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum ReferenceCheck {
    Verified,
    /// The saved details differ from what a lookup service has.
    Altered,
    /// No lookup service found it.
    NotFound,
    /// It was flagged and the person dismissed the flag.
    Accepted,
    /// Never checked, or changed since it was.
    Unchecked,
}

/// The fields of a cited reference the checks look at.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ChecklistReferenceData {
    /// The id the document cites.
    pub id: String,
    /// The reference it stands for now: another one when it was merged into it as a duplicate.
    pub work_id: String,
    pub check_state: ReferenceCheck,
    /// A retraction notice is open for it.
    pub retracted: bool,
    pub item_type: String,
    pub title: String,
    pub creators: Vec<ChecklistCreator>,
    pub publication_title: Option<String>,
    pub date: Option<String>,
    pub volume: Option<String>,
    pub issue: Option<String>,
    pub pages: Option<String>,
    pub publisher: Option<String>,
    pub doi: Option<String>,
    pub url: Option<String>,
    pub arxiv_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ReadingListEntry {
    pub id: String,
    pub title: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ChecklistData {
    /// The cited references still in the library. An id that is missing here has been deleted.
    pub references: Vec<ChecklistReferenceData>,
    /// The references of the reading list, when one was asked for and still exists.
    pub reading_list: Option<Vec<ReadingListEntry>>,
    /// Cited and listed references that look like the same work saved twice.
    pub duplicates: Vec<ChecklistDuplicate>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ChecklistDuplicate {
    /// The work ids, two or more.
    pub ids: Vec<String>,
    /// Why they look like one work.
    pub reason: String,
    /// They share an identifier, such as a DOI.
    pub certain: bool,
}

/// What the person chose for one page, remembered for the next run.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
pub struct ChecklistPageSettings {
    pub reading_list_id: Option<String>,
    pub include_subpages: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ChecklistDismissal {
    pub id: String,
    pub page_id: String,
    pub fingerprint: String,
    pub reason_code: String,
    pub reason_text: Option<String>,
}

fn reference(
    conn: &Connection,
    workspace_id: &str,
    id: &str,
) -> Result<Option<ChecklistReferenceData>, AppError> {
    let found = conn
        .prepare_cached(
            "SELECT item_type, title, publication_title, date, volume, issue, pages, publisher, \
             doi, url, arxiv_id FROM reference \
             WHERE id = ?1 AND workspace_id = ?2 AND deleted_at IS NULL",
        )?
        .query_row(params![id, workspace_id], |row| {
            Ok(ChecklistReferenceData {
                id: id.to_string(),
                work_id: id.to_string(),
                check_state: ReferenceCheck::Unchecked,
                retracted: false,
                item_type: row.get(0)?,
                title: row.get(1)?,
                creators: Vec::new(),
                publication_title: row.get(2)?,
                date: row.get(3)?,
                volume: row.get(4)?,
                issue: row.get(5)?,
                pages: row.get(6)?,
                publisher: row.get(7)?,
                doi: row.get(8)?,
                url: row.get(9)?,
                arxiv_id: row.get(10)?,
            })
        })
        .optional()?;
    let Some(mut found) = found else {
        return Ok(None);
    };
    found.creators = conn
        .prepare_cached(
            "SELECT last_name, first_name, literal_name FROM creator \
             WHERE reference_id = ?1 AND deleted_at IS NULL \
             AND creator_type IN ('author', 'editor') ORDER BY position, created_at",
        )?
        .query_map(params![id], |row| {
            Ok(ChecklistCreator {
                family: row.get(0)?,
                given: row.get(1)?,
                literal: row.get(2)?,
            })
        })?
        .collect::<Result<_, _>>()?;
    Ok(Some(found))
}

/// The references of a collection and its sub-collections, or `None` when it no longer exists.
fn reading_list(
    conn: &Connection,
    workspace_id: &str,
    collection_id: &str,
) -> Result<Option<Vec<ReadingListEntry>>, AppError> {
    let exists = conn
        .query_row(
            "SELECT 1 FROM collection WHERE id = ?1 AND workspace_id = ?2 AND deleted_at IS NULL",
            params![collection_id, workspace_id],
            |_| Ok(()),
        )
        .optional()?
        .is_some();
    if !exists {
        return Ok(None);
    }
    let entries = conn
        .prepare(
            "WITH RECURSIVE tree(id) AS ( \
                 SELECT ?1 \
                 UNION SELECT c.id FROM collection c JOIN tree ON c.parent_id = tree.id \
                 WHERE c.deleted_at IS NULL) \
             SELECT r.id, r.title FROM reference r \
             WHERE r.deleted_at IS NULL AND r.workspace_id = ?2 AND r.id IN ( \
                 SELECT ci.reference_id FROM collection_item ci \
                 WHERE ci.deleted_at IS NULL AND ci.collection_id IN (SELECT id FROM tree)) \
             ORDER BY r.title COLLATE NOCASE, r.id",
        )?
        .query_map(params![collection_id, workspace_id], |row| {
            Ok(ReadingListEntry {
                id: row.get(0)?,
                title: row.get(1)?,
            })
        })?
        .collect::<Result<_, _>>()?;
    Ok(Some(entries))
}

fn check_state(conn: &Connection, reference_id: &str) -> Result<ReferenceCheck, AppError> {
    let Some(stored) = store::get(conn, reference_id)? else {
        return Ok(ReferenceCheck::Unchecked);
    };
    // A result about details that have since changed says nothing about them now.
    if stored.out_of_date {
        return Ok(ReferenceCheck::Unchecked);
    }
    Ok(match stored.status {
        Status::Verified => ReferenceCheck::Verified,
        Status::CouldNotCheck => ReferenceCheck::Unchecked,
        _ if stored.dismissed => ReferenceCheck::Accepted,
        Status::DetailsDiffer => ReferenceCheck::Altered,
        Status::NotFound | Status::PossiblyHallucinated => ReferenceCheck::NotFound,
    })
}

fn load_references(
    conn: &Connection,
    workspace_id: &str,
    reference_ids: &[String],
    reading_list_id: Option<&str>,
) -> Result<ChecklistData, AppError> {
    let notices = open_notices(conn, workspace_id)?;
    let mut references = Vec::new();
    for id in reference_ids {
        let Some(work_id) = resolve(conn, workspace_id, id)? else {
            continue;
        };
        if let Some(mut found) = reference(conn, workspace_id, &work_id)? {
            found.check_state = check_state(conn, &work_id)?;
            found.retracted = notices.get(&work_id) == Some(&Nature::Retraction);
            found.id = id.clone();
            references.push(found);
        }
    }
    Ok(ChecklistData {
        references,
        reading_list: match reading_list_id {
            Some(id) => reading_list(conn, workspace_id, id)?,
            None => None,
        },
        duplicates: Vec::new(),
    })
}

/// The groups of likely duplicates that have two or more members among `works`. Pairs the person
/// said are different works stay out.
fn duplicates(
    db: &Db,
    workspace_id: &str,
    works: &BTreeSet<&str>,
) -> Result<Vec<ChecklistDuplicate>, AppError> {
    if works.len() < 2 {
        return Ok(Vec::new());
    }
    let mut out: Vec<ChecklistDuplicate> = detect_duplicates(db, workspace_id, None)?
        .into_iter()
        .filter_map(|group| {
            let mut ids: Vec<String> = group
                .items
                .into_iter()
                .map(|item| item.id)
                .filter(|id| works.contains(id.as_str()))
                .collect();
            ids.sort();
            (ids.len() > 1).then(|| ChecklistDuplicate {
                certain: group.match_type == "identifier",
                reason: group.match_details,
                ids,
            })
        })
        .collect();
    out.sort_by(|a, b| a.ids.cmp(&b.ids));
    Ok(out)
}

/// Everything the checks need about the cited references and the reading list.
pub fn load(
    db: &Db,
    workspace_id: &str,
    reference_ids: &[String],
    reading_list_id: Option<&str>,
) -> Result<ChecklistData, AppError> {
    let mut data =
        db.with_reader(|conn| load_references(conn, workspace_id, reference_ids, reading_list_id))?;
    let works: BTreeSet<&str> = data
        .references
        .iter()
        .map(|r| r.work_id.as_str())
        .chain(data.reading_list.iter().flatten().map(|e| e.id.as_str()))
        .collect();
    let found = duplicates(db, workspace_id, &works)?;
    data.duplicates = found;
    Ok(data)
}

fn settings_key(page_id: &str) -> String {
    format!("checklist.page.{page_id}")
}

pub fn page_settings(
    conn: &Connection,
    workspace_id: &str,
    page_id: &str,
) -> Result<ChecklistPageSettings, AppError> {
    let raw: Option<String> = conn
        .query_row(
            "SELECT value_json FROM settings \
             WHERE workspace_id = ?1 AND key = ?2 AND deleted_at IS NULL",
            params![workspace_id, settings_key(page_id)],
            |row| row.get(0),
        )
        .optional()?;
    Ok(raw
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default())
}

pub fn save_page_settings(
    conn: &Connection,
    workspace_id: &str,
    page_id: &str,
    settings: &ChecklistPageSettings,
) -> Result<(), AppError> {
    let json = serde_json::to_string(settings)
        .map_err(|e| AppError::Internal(format!("Failed to serialize a setting: {e}")))?;
    let now = now_rfc3339();
    conn.execute(
        "INSERT INTO settings (id, workspace_id, key, value_json, created_at, updated_at, hlc) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6) \
         ON CONFLICT(coalesce(workspace_id, '__GLOBAL__'), key) DO UPDATE SET \
             value_json = excluded.value_json, updated_at = excluded.updated_at, \
             deleted_at = NULL, hlc = excluded.hlc",
        params![
            generate_uuidv7(),
            workspace_id,
            settings_key(page_id),
            json,
            now,
            generate_hlc(NODE_ID)
        ],
    )?;
    Ok(())
}

/// The checklist items dismissed on these pages.
pub fn dismissals(
    conn: &Connection,
    workspace_id: &str,
    page_ids: &[String],
) -> Result<Vec<ChecklistDismissal>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT id, subject_id, fingerprint, reason_code, reason_text FROM integrity_dismissal \
         WHERE workspace_id = ?1 AND subject_type = ?2 AND subject_id = ?3 AND check_kind = ?4 \
         AND deleted_at IS NULL",
    )?;
    let mut found = Vec::new();
    for page_id in page_ids {
        let rows = stmt.query_map(
            params![workspace_id, SUBJECT_TYPE, page_id, CHECK_KIND],
            |row| {
                Ok(ChecklistDismissal {
                    id: row.get(0)?,
                    page_id: row.get(1)?,
                    fingerprint: row.get(2)?,
                    reason_code: row.get(3)?,
                    reason_text: row.get(4)?,
                })
            },
        )?;
        for row in rows {
            found.push(row?);
        }
    }
    Ok(found)
}

/// Hides one item. Dismissing it twice gives the same dismissal.
pub fn dismiss(
    conn: &Connection,
    workspace_id: &str,
    page_id: &str,
    fingerprint: &str,
) -> Result<String, AppError> {
    let existing: Option<String> = conn
        .query_row(
            "SELECT id FROM integrity_dismissal WHERE subject_type = ?1 AND subject_id = ?2 \
             AND check_kind = ?3 AND fingerprint = ?4 AND deleted_at IS NULL",
            params![SUBJECT_TYPE, page_id, CHECK_KIND, fingerprint],
            |row| row.get(0),
        )
        .optional()?;
    match existing {
        Some(id) => Ok(id),
        None => insert_dismissal(
            conn,
            workspace_id,
            SUBJECT_TYPE,
            page_id,
            CHECK_KIND,
            fingerprint,
        ),
    }
}
