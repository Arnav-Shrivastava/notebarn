// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Saving, reading and dismissing verification results, and accepting a service's value for one
//! field.
//!
//! One active result per reference. A result is replaced by a newer one, except that "Could not
//! check" never replaces a real result: a service that was off or offline must not erase what the
//! last good check found. Dismissals live in `integrity_dismissal` and are shared with every later
//! check.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::matching::{Field, Record};
use super::subject::{fingerprint, Subject};
use super::verify::{Status, Verdict};
use crate::db::Db;
use crate::error::AppError;
use crate::models::{generate_hlc, generate_uuidv7, now_rfc3339};

/// The check id used in `integrity_dismissal.check_kind` for a verification flag.
pub const CHECK_KIND: &str = "verification";

/// The reasons offered when a flag is dismissed. The text is in `locales/en.ts`.
pub const REASON_CODES: &[&str] = &[
    "i_checked_it",
    "not_in_these_services",
    "my_own_source",
    "other",
];

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct StoredVerification {
    pub reference_id: String,
    pub status: Status,
    pub similarity: Option<f64>,
    pub summary: String,
    pub details: Verdict,
    pub checked_at: String,
    /// A compared field of the reference has changed since this result was made.
    pub out_of_date: bool,
    /// The flag was dismissed and the data it was about is unchanged.
    pub dismissed: bool,
    pub dismissal_id: Option<String>,
}

/// A stored row: status, similarity, summary, verdict, fingerprint and when it was checked.
type StoredRow = (Status, Option<f64>, String, Verdict, String, String);

fn read_row(conn: &Connection, reference_id: &str) -> Result<Option<StoredRow>, AppError> {
    let row = conn
        .query_row(
            "SELECT status, similarity, summary_text, details_json, fingerprint, checked_at \
             FROM reference_verification WHERE reference_id = ?1 AND deleted_at IS NULL",
            params![reference_id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, Option<f64>>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, String>(5)?,
                ))
            },
        )
        .optional()?;
    let Some((status, similarity, summary, details, fp, checked_at)) = row else {
        return Ok(None);
    };
    let Some(status) = Status::parse(&status) else {
        return Ok(None);
    };
    let details: Verdict = serde_json::from_str(&details)
        .map_err(|e| AppError::Internal(format!("A saved check could not be read: {e}")))?;
    Ok(Some((status, similarity, summary, details, fp, checked_at)))
}

/// The status of the last result, if there is one.
pub fn last_status(conn: &Connection, reference_id: &str) -> Result<Option<Status>, AppError> {
    Ok(read_row(conn, reference_id)?.map(|r| r.0))
}

/// Saves the result of a check. Returns false when it was not saved because a "Could not check"
/// would have replaced a real result.
pub fn save(conn: &Connection, subject: &Subject, verdict: &Verdict) -> Result<bool, AppError> {
    if verdict.status == Status::CouldNotCheck
        && last_status(conn, &subject.reference_id)?.is_some()
    {
        return Ok(false);
    }
    let now = now_rfc3339();
    let details = serde_json::to_string(verdict)
        .map_err(|e| AppError::Internal(format!("A check result could not be saved: {e}")))?;
    let fp = fingerprint(&subject.record);
    let updated = conn.execute(
        "UPDATE reference_verification SET status = ?1, similarity = ?2, summary_text = ?3, \
         details_json = ?4, fingerprint = ?5, checked_at = ?6, updated_at = ?6, hlc = ?7 \
         WHERE reference_id = ?8 AND deleted_at IS NULL",
        params![
            verdict.status.as_str(),
            verdict.similarity,
            verdict.summary,
            details,
            fp,
            now,
            generate_hlc("node0"),
            subject.reference_id
        ],
    )?;
    if updated == 0 {
        conn.execute(
            "INSERT INTO reference_verification (id, workspace_id, reference_id, status, similarity, \
             summary_text, details_json, fingerprint, checked_at, created_at, updated_at, hlc) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9, ?9, ?10)",
            params![
                generate_uuidv7(),
                subject.workspace_id,
                subject.reference_id,
                verdict.status.as_str(),
                verdict.similarity,
                verdict.summary,
                details,
                fp,
                now,
                generate_hlc("node0")
            ],
        )?;
    }
    Ok(true)
}

/// The id of the active dismissal for this exact data, if any.
fn active_dismissal(
    conn: &Connection,
    reference_id: &str,
    fingerprint: &str,
) -> Result<Option<String>, AppError> {
    Ok(conn
        .query_row(
            "SELECT id FROM integrity_dismissal WHERE subject_type = 'reference' AND subject_id = ?1 \
             AND check_kind = ?2 AND fingerprint = ?3 AND deleted_at IS NULL",
            params![reference_id, CHECK_KIND, fingerprint],
            |r| r.get(0),
        )
        .optional()?)
}

/// The saved result for one reference, as the interface shows it.
pub fn get(conn: &Connection, reference_id: &str) -> Result<Option<StoredVerification>, AppError> {
    let Some((status, similarity, summary, details, saved_fp, checked_at)) =
        read_row(conn, reference_id)?
    else {
        return Ok(None);
    };
    let current = super::subject::load(conn, reference_id)?;
    let current_fp = fingerprint(&current.record);
    let out_of_date = current_fp != saved_fp;
    let dismissal_id = if status.is_flag() {
        active_dismissal(conn, reference_id, &current_fp)?
    } else {
        None
    };
    Ok(Some(StoredVerification {
        reference_id: reference_id.to_string(),
        status,
        similarity,
        summary,
        details,
        checked_at,
        out_of_date,
        dismissed: dismissal_id.is_some() && !out_of_date,
        dismissal_id,
    }))
}

/// The saved result of every reference in a workspace that has one.
pub fn list(conn: &Connection, workspace_id: &str) -> Result<Vec<StoredVerification>, AppError> {
    let mut statement = conn.prepare(
        "SELECT reference_id FROM reference_verification \
         WHERE workspace_id = ?1 AND deleted_at IS NULL",
    )?;
    let ids: Vec<String> = statement
        .query_map(params![workspace_id], |r| r.get(0))?
        .collect::<Result<_, _>>()?;
    let mut all = Vec::new();
    for id in ids {
        if let Some(stored) = get(conn, &id)? {
            all.push(stored);
        }
    }
    all.sort_by_key(|s| (status_rank(s.status), s.reference_id.clone()));
    Ok(all)
}

/// Worst first: what needs a person's eyes comes before what is fine.
fn status_rank(status: Status) -> u8 {
    match status {
        Status::PossiblyHallucinated => 0,
        Status::NotFound => 1,
        Status::DetailsDiffer => 2,
        Status::CouldNotCheck => 3,
        Status::Verified => 4,
    }
}

/// Dismisses the flag on a reference for the data it is about now. The same data stays dismissed;
/// changed data brings the flag back.
pub fn dismiss(
    conn: &Connection,
    reference_id: &str,
    reason_code: &str,
    reason_text: Option<&str>,
) -> Result<String, AppError> {
    if !REASON_CODES.contains(&reason_code) {
        return Err(AppError::Validation(
            "Choose one of the reasons in the list, or leave the reason empty.".into(),
        ));
    }
    let subject = super::subject::load(conn, reference_id)?;
    let fp = fingerprint(&subject.record);
    if let Some(existing) = active_dismissal(conn, reference_id, &fp)? {
        return Ok(existing);
    }
    let id = insert_dismissal(
        conn,
        &subject.workspace_id,
        "reference",
        reference_id,
        CHECK_KIND,
        &fp,
    )?;
    set_dismissal_reason(conn, &id, reason_code, reason_text)?;
    Ok(id)
}

/// Records that one flag of any check was dismissed for the data it is about, with no reason yet.
pub fn insert_dismissal(
    conn: &Connection,
    workspace_id: &str,
    subject_type: &str,
    subject_id: &str,
    check_kind: &str,
    fingerprint: &str,
) -> Result<String, AppError> {
    let id = generate_uuidv7();
    let now = now_rfc3339();
    conn.execute(
        "INSERT INTO integrity_dismissal (id, workspace_id, subject_type, subject_id, check_kind, \
         fingerprint, reason_code, created_at, updated_at, hlc) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'other', ?7, ?7, ?8)",
        params![
            id,
            workspace_id,
            subject_type,
            subject_id,
            check_kind,
            fingerprint,
            now,
            generate_hlc("node0")
        ],
    )?;
    Ok(id)
}

/// Remembers why a flag was dismissed. Giving a reason is always optional.
pub fn set_dismissal_reason(
    conn: &Connection,
    dismissal_id: &str,
    reason_code: &str,
    reason_text: Option<&str>,
) -> Result<(), AppError> {
    if !REASON_CODES.contains(&reason_code) {
        return Err(AppError::Validation(
            "Choose one of the reasons in the list, or leave the reason empty.".into(),
        ));
    }
    let note = reason_text
        .map(|t| t.trim().chars().take(500).collect::<String>())
        .filter(|t| !t.is_empty());
    conn.execute(
        "UPDATE integrity_dismissal SET reason_code = ?1, reason_text = ?2, updated_at = ?3, \
         hlc = ?4 WHERE id = ?5 AND deleted_at IS NULL",
        params![
            reason_code,
            note,
            now_rfc3339(),
            generate_hlc("node0"),
            dismissal_id
        ],
    )?;
    Ok(())
}

/// Brings a dismissed flag back.
pub fn undo_dismissal(conn: &Connection, dismissal_id: &str) -> Result<(), AppError> {
    let now = now_rfc3339();
    let changed = conn.execute(
        "UPDATE integrity_dismissal SET deleted_at = ?1, updated_at = ?1, hlc = ?2 \
         WHERE id = ?3 AND deleted_at IS NULL",
        params![now, generate_hlc("node0"), dismissal_id],
    )?;
    if changed == 0 {
        return Err(AppError::NotFound {
            entity: "integrity_dismissal",
            id: dismissal_id.to_string(),
        });
    }
    Ok(())
}

/// What was there before a value was accepted, so it can be put back exactly.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AcceptReceipt {
    pub reference_id: String,
    pub field: Field,
    pub previous_value: Option<String>,
    pub previous_extra_fields: Option<String>,
}

/// The column a field is kept in, and the value a record gives for it. Authors are not
/// acceptable here: they live in their own table.
fn column_and_value(field: Field, theirs: &Record) -> Option<(&'static str, String)> {
    match field {
        Field::Title => Some(("title", theirs.title.trim().to_string())),
        Field::Year => theirs.year.map(|y| ("date", y.to_string())),
        Field::Venue => theirs.venue.clone().map(|v| ("publication_title", v)),
        Field::Volume => theirs.volume.clone().map(|v| ("volume", v)),
        Field::Issue => theirs.issue.clone().map(|v| ("issue", v)),
        Field::Pages => theirs.pages.clone().map(|v| ("pages", v)),
        Field::Doi => theirs.doi.clone().map(|v| ("doi", v)),
        Field::Authors | Field::ItemType => None,
    }
    .filter(|(_, value)| !value.trim().is_empty())
}

/// Takes the service's value for one field, from the record the saved result found (never from
/// the interface), and notes where it came from in `extra_fields`.
pub fn accept_value(db: &Db, reference_id: &str, field: Field) -> Result<AcceptReceipt, AppError> {
    let (theirs, source) = db.with_reader(|conn| {
        let stored = read_row(conn, reference_id)?.ok_or_else(|| {
            AppError::Validation("Check this reference first, then accept a value.".into())
        })?;
        let record = stored.3.found.ok_or_else(|| {
            AppError::Validation(
                "No public record was found, so there is no value to accept.".into(),
            )
        })?;
        Ok((record.clone(), record.source))
    })?;
    let (column, value) = column_and_value(field, &theirs).ok_or_else(|| {
        AppError::Validation(
            "This field cannot be accepted from a service. Edit it by hand.".into(),
        )
    })?;

    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let (previous_value, previous_extra): (Option<String>, Option<String>) = tx
            .query_row(
                &format!("SELECT {column}, extra_fields FROM reference WHERE id = ?1 AND deleted_at IS NULL"),
                params![reference_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound {
                entity: "reference",
                id: reference_id.to_string(),
            })?;
        let extra = with_provenance(previous_extra.as_deref(), column, &source);
        tx.execute(
            &format!(
                "UPDATE reference SET {column} = ?1, extra_fields = ?2, updated_at = ?3, hlc = ?4 WHERE id = ?5"
            ),
            params![value, extra, now_rfc3339(), generate_hlc("node0"), reference_id],
        )?;
        tx.commit()?;
        Ok(AcceptReceipt {
            reference_id: reference_id.to_string(),
            field,
            previous_value,
            previous_extra_fields: previous_extra,
        })
    })
}

/// Puts back what an accepted value replaced.
pub fn undo_accept(db: &Db, receipt: &AcceptReceipt) -> Result<(), AppError> {
    let column = match receipt.field {
        Field::Title => "title",
        Field::Year => "date",
        Field::Venue => "publication_title",
        Field::Volume => "volume",
        Field::Issue => "issue",
        Field::Pages => "pages",
        Field::Doi => "doi",
        Field::Authors | Field::ItemType => {
            return Err(AppError::Validation(
                "Nothing was accepted for this field.".into(),
            ))
        }
    };
    db.with_writer(|conn| {
        conn.execute(
            &format!(
                "UPDATE reference SET {column} = ?1, extra_fields = ?2, updated_at = ?3, hlc = ?4 \
                 WHERE id = ?5 AND deleted_at IS NULL"
            ),
            params![
                receipt.previous_value,
                receipt.previous_extra_fields,
                now_rfc3339(),
                generate_hlc("node0"),
                receipt.reference_id
            ],
        )?;
        Ok(())
    })
}

/// `extra_fields` with a note of where one column's value came from. Text that is not a JSON
/// object is kept under `text`.
fn with_provenance(previous: Option<&str>, column: &str, source: &str) -> String {
    let mut object = match previous.map(serde_json::from_str::<serde_json::Value>) {
        Some(Ok(serde_json::Value::Object(map))) => map,
        Some(_) => {
            let mut map = serde_json::Map::new();
            map.insert(
                "text".into(),
                serde_json::Value::String(previous.unwrap_or_default().to_string()),
            );
            map
        }
        None => serde_json::Map::new(),
    };
    let provenance = object
        .entry("provenance")
        .or_insert_with(|| serde_json::Value::Object(serde_json::Map::new()));
    if let serde_json::Value::Object(map) = provenance {
        map.insert(
            column.to_string(),
            serde_json::json!({ "source": source, "acceptedAt": now_rfc3339() }),
        );
    }
    serde_json::Value::Object(object).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn provenance_is_added_and_older_text_is_kept() {
        let none = with_provenance(None, "title", "Crossref");
        assert!(none.contains("\"provenance\"") && none.contains("Crossref"));
        let json = with_provenance(Some(r#"{"addedFrom":"openalex"}"#), "pages", "PubMed");
        assert!(json.contains("addedFrom") && json.contains("PubMed"));
        let text = with_provenance(Some("my own note"), "doi", "Crossref");
        assert!(text.contains("my own note") && text.contains("provenance"));
    }

    #[test]
    fn authors_and_item_type_cannot_be_accepted() {
        let theirs = Record::default();
        assert!(column_and_value(Field::Authors, &theirs).is_none());
        assert!(column_and_value(Field::ItemType, &theirs).is_none());
        assert!(column_and_value(Field::Year, &theirs).is_none());
    }
}
