// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Working out the notes for references, keeping them, and what a person does with one.
//!
//! Notes about lists, preprints and duplicates are worked out from what is on this computer and
//! rewritten when that changes. A note about a published version comes from a lookup and is kept
//! until the reference's identifiers change. A note is dismissed through `integrity_dismissal`;
//! it stays hidden while the data it is about stays the same.

use std::collections::HashMap;
use std::path::PathBuf;

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use ts_rs::TS;

use super::issn;
use super::lists::{self, ListKind, MatchedBy};
use super::preprint::{self, Because, Published};
use crate::db::Db;
use crate::error::AppError;
use crate::integrity::matching::{fold, normalize_doi};
use crate::models::{generate_hlc, generate_uuidv7, now_rfc3339};

/// The most "same work" notes one reference gets.
const MOST_DUPLICATES: usize = 5;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(rename = "SourceNoteKind")]
pub enum Kind {
    ImportedList,
    Doaj,
    Preprint,
    PublishedVersion,
    Duplicate,
}

impl Kind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::ImportedList => "imported_list",
            Self::Doaj => "doaj",
            Self::Preprint => "preprint",
            Self::PublishedVersion => "published_version",
            Self::Duplicate => "duplicate",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        [
            Self::ImportedList,
            Self::Doaj,
            Self::Preprint,
            Self::PublishedVersion,
            Self::Duplicate,
        ]
        .into_iter()
        .find(|k| k.as_str() == text)
    }
}

/// What a note is based on. Only the fields of its kind are filled.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(rename = "SourceNoteDetails")]
pub struct Details {
    pub list_name: Option<String>,
    pub list_date: Option<String>,
    pub list_source: Option<String>,
    pub matched_by: Option<MatchedBy>,
    pub server: Option<String>,
    pub because: Option<Because>,
    pub published_doi: Option<String>,
    pub journal_ref: Option<String>,
    /// Which service named the published version.
    pub service: Option<String>,
    pub other_reference_id: Option<String>,
    pub other_title: Option<String>,
    pub match_details: Option<String>,
    /// For a published version: the identifiers of the reference when it was looked up.
    pub looked_up_for: Option<String>,
}

/// One note as the interface shows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "SourceNote")]
pub struct Note {
    pub kind: Kind,
    pub key: String,
    pub details: Details,
    pub found_at: String,
    pub dismissed: bool,
    pub dismissal_id: Option<String>,
    /// A reference in the library with the published DOI.
    pub published_reference_id: Option<String>,
    /// The two are linked as a preprint and its published version.
    pub linked: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "SourceNotes")]
pub struct NotesView {
    pub reference_id: String,
    pub notes: Vec<Note>,
    pub is_preprint: bool,
}

/// What a note needs to know about a reference.
#[derive(Debug, Clone, Default)]
pub struct Item {
    pub id: String,
    pub workspace_id: String,
    pub item_type: String,
    pub journal: Option<String>,
    pub doi: Option<String>,
    pub arxiv_id: Option<String>,
    pub issns: Vec<String>,
    /// The last check found the work listed by Crossref as posted content.
    pub crossref_posted: bool,
}

impl Item {
    pub fn preprint(&self) -> Option<preprint::Preprint> {
        preprint::detect(
            &self.item_type,
            self.doi.as_deref(),
            self.arxiv_id.as_deref(),
            self.journal.as_deref(),
            self.crossref_posted,
        )
    }

    /// The identifiers a published-version lookup is made from.
    pub fn identifiers_key(&self) -> String {
        format!(
            "{}|{}",
            self.doi.as_deref().map(normalize_doi).unwrap_or_default(),
            self.arxiv_id.as_deref().map(fold).unwrap_or_default()
        )
    }

    fn journal_parts(&self) -> [String; 2] {
        let mut issns = self.issns.clone();
        issns.sort();
        [
            self.journal.as_deref().map(fold).unwrap_or_default(),
            issns.join(","),
        ]
    }
}

fn hash(parts: &[&str]) -> String {
    let digest = Sha256::digest(parts.join("\u{1f}").as_bytes());
    digest[..16].iter().map(|b| format!("{b:02x}")).collect()
}

fn non_empty(value: Option<String>) -> Option<String> {
    value
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

/// The references of a workspace, or one of them.
pub fn load_items(
    conn: &Connection,
    workspace_id: &str,
    only: Option<&str>,
) -> Result<Vec<Item>, AppError> {
    let mut items = Vec::new();
    let mut by_id: HashMap<String, usize> = HashMap::new();
    let mut statement = conn.prepare(
        "SELECT id, item_type, publication_title, doi, arxiv_id, extra_fields FROM reference \
         WHERE workspace_id = ?1 AND deleted_at IS NULL AND (?2 IS NULL OR id = ?2)",
    )?;
    let mut rows = statement.query(params![workspace_id, only])?;
    while let Some(row) = rows.next()? {
        let extra: Option<String> = row.get(5)?;
        let item = Item {
            id: row.get(0)?,
            workspace_id: workspace_id.to_string(),
            item_type: row.get(1)?,
            journal: non_empty(row.get(2)?),
            doi: non_empty(row.get(3)?),
            arxiv_id: non_empty(row.get(4)?),
            issns: issn::from_extra_fields(extra.as_deref()),
            crossref_posted: false,
        };
        by_id.insert(item.id.clone(), items.len());
        items.push(item);
    }

    let mut statement = conn.prepare(
        "SELECT reference_id, normalized_value FROM reference_identifier \
         WHERE workspace_id = ?1 AND identifier_type = 'issn' AND deleted_at IS NULL \
         AND (?2 IS NULL OR reference_id = ?2)",
    )?;
    let mut rows = statement.query(params![workspace_id, only])?;
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let value: String = row.get(1)?;
        if let (Some(&at), Some(valid)) = (by_id.get(&id), issn::normalize(&value)) {
            if !items[at].issns.contains(&valid) {
                items[at].issns.push(valid);
            }
        }
    }

    let mut statement = conn.prepare(
        "SELECT reference_id FROM reference_verification \
         WHERE workspace_id = ?1 AND deleted_at IS NULL AND (?2 IS NULL OR reference_id = ?2) \
         AND status IN ('verified', 'details_differ') \
         AND json_extract(details_json, '$.found.itemType') = 'preprint' \
         AND json_extract(details_json, '$.found.source') = 'Crossref'",
    )?;
    let mut rows = statement.query(params![workspace_id, only])?;
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        if let Some(&at) = by_id.get(&id) {
            items[at].crossref_posted = true;
        }
    }
    Ok(items)
}

pub fn load_item(conn: &Connection, reference_id: &str) -> Result<Item, AppError> {
    let workspace: Option<String> = conn
        .query_row(
            "SELECT workspace_id FROM reference WHERE id = ?1 AND deleted_at IS NULL",
            params![reference_id],
            |r| r.get(0),
        )
        .optional()?;
    let missing = || AppError::NotFound {
        entity: "reference",
        id: reference_id.to_string(),
    };
    load_items(conn, &workspace.ok_or_else(missing)?, Some(reference_id))?
        .pop()
        .ok_or_else(missing)
}

/// A note that should exist now.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Wanted {
    kind: Kind,
    key: String,
    details: Details,
    fingerprint: String,
}

fn list_notes(item: &Item, reader: Option<&lists::Reader>) -> Result<Vec<Wanted>, AppError> {
    let Some(reader) = reader else {
        return Ok(Vec::new());
    };
    let [journal, issns] = item.journal_parts();
    Ok(reader
        .matches(&item.issns, item.journal.as_deref())?
        .into_iter()
        .map(|(list, matched_by)| {
            let (kind, key) = match list.kind {
                ListKind::Doaj => (Kind::Doaj, "doaj".to_string()),
                ListKind::Imported => (Kind::ImportedList, fold(&list.name)),
            };
            Wanted {
                kind,
                key,
                fingerprint: hash(&[&journal, &issns, &list.list_date]),
                details: Details {
                    list_name: Some(list.name),
                    list_date: Some(list.list_date),
                    list_source: non_empty(Some(list.source_url)),
                    matched_by: Some(matched_by),
                    ..Details::default()
                },
            }
        })
        .collect())
}

fn preprint_note(item: &Item) -> Option<Wanted> {
    let found = item.preprint()?;
    let [journal, _] = item.journal_parts();
    Some(Wanted {
        kind: Kind::Preprint,
        key: String::new(),
        fingerprint: hash(&[&item.identifiers_key(), &journal]),
        details: Details {
            server: found.server,
            because: Some(found.because),
            ..Details::default()
        },
    })
}

/// For each reference that looks like another, the others and why.
fn duplicate_notes(db: &Db, workspace_id: &str) -> Result<HashMap<String, Vec<Wanted>>, AppError> {
    let mut found: HashMap<String, Vec<Wanted>> = HashMap::new();
    for group in crate::db::duplicates::detect_duplicates(db, workspace_id, None)? {
        for item in &group.items {
            let others = group
                .items
                .iter()
                .filter(|other| other.id != item.id)
                .take(MOST_DUPLICATES);
            for other in others {
                found.entry(item.id.clone()).or_default().push(Wanted {
                    kind: Kind::Duplicate,
                    key: other.id.clone(),
                    fingerprint: hash(&[&other.id]),
                    details: Details {
                        other_reference_id: Some(other.id.clone()),
                        other_title: Some(other.title.clone()),
                        match_details: Some(group.match_details.clone()),
                        ..Details::default()
                    },
                });
            }
        }
    }
    Ok(found)
}

struct Kept {
    id: String,
    reference_id: String,
    kind: Kind,
    key: String,
    details: Details,
    fingerprint: String,
}

fn kept(conn: &Connection, workspace_id: &str, only: Option<&str>) -> Result<Vec<Kept>, AppError> {
    let mut statement = conn.prepare(
        "SELECT id, reference_id, kind, subject_key, details_json, fingerprint \
         FROM reference_source_note \
         WHERE workspace_id = ?1 AND deleted_at IS NULL AND (?2 IS NULL OR reference_id = ?2)",
    )?;
    let mut rows = statement.query(params![workspace_id, only])?;
    let mut all = Vec::new();
    while let Some(row) = rows.next()? {
        let Some(kind) = Kind::parse(&row.get::<_, String>(2)?) else {
            continue;
        };
        all.push(Kept {
            id: row.get(0)?,
            reference_id: row.get(1)?,
            kind,
            key: row.get(3)?,
            details: serde_json::from_str(&row.get::<_, String>(4)?).unwrap_or_default(),
            fingerprint: row.get(5)?,
        });
    }
    Ok(all)
}

fn to_json(details: &Details) -> Result<String, AppError> {
    serde_json::to_string(details)
        .map_err(|e| AppError::Internal(format!("A source note could not be saved: {e}")))
}

fn insert(conn: &Connection, item: &Item, wanted: &Wanted) -> Result<(), AppError> {
    let now = now_rfc3339();
    conn.execute(
        "INSERT INTO reference_source_note (id, workspace_id, reference_id, kind, subject_key, \
         details_json, fingerprint, found_at, created_at, updated_at, hlc) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8, ?8, ?9)",
        params![
            generate_uuidv7(),
            item.workspace_id,
            item.id,
            wanted.kind.as_str(),
            wanted.key,
            to_json(&wanted.details)?,
            wanted.fingerprint,
            now,
            generate_hlc("node0")
        ],
    )?;
    Ok(())
}

fn update(conn: &Connection, id: &str, wanted: &Wanted) -> Result<(), AppError> {
    let now = now_rfc3339();
    conn.execute(
        "UPDATE reference_source_note SET details_json = ?1, fingerprint = ?2, found_at = ?3, \
         updated_at = ?3, hlc = ?4 WHERE id = ?5",
        params![
            to_json(&wanted.details)?,
            wanted.fingerprint,
            now,
            generate_hlc("node0"),
            id
        ],
    )?;
    Ok(())
}

fn delete(conn: &Connection, id: &str) -> Result<(), AppError> {
    let now = now_rfc3339();
    conn.execute(
        "UPDATE reference_source_note SET deleted_at = ?1, updated_at = ?1, hlc = ?2 \
         WHERE id = ?3",
        params![now, generate_hlc("node0"), id],
    )?;
    Ok(())
}

/// Works the notes out again for a workspace, or one reference, and writes only what changed.
/// Duplicate notes are compared only when asked, because that reads the whole library.
pub fn refresh(
    db: &Db,
    workspace_id: &str,
    only: Option<&str>,
    with_duplicates: bool,
) -> Result<u32, AppError> {
    let path: PathBuf = lists::lists_path(&db.paths().library_dir);
    let reader = lists::Reader::open(&path);
    let mut duplicates = if with_duplicates {
        duplicate_notes(db, workspace_id)?
    } else {
        HashMap::new()
    };
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let items = load_items(&tx, workspace_id, only)?;
        let mut existing: HashMap<String, Vec<Kept>> = HashMap::new();
        for row in kept(&tx, workspace_id, only)? {
            existing
                .entry(row.reference_id.clone())
                .or_default()
                .push(row);
        }
        let mut changed = 0u32;
        for item in &items {
            let mut wanted = list_notes(item, reader.as_ref())?;
            wanted.extend(preprint_note(item));
            wanted.extend(duplicates.remove(&item.id).unwrap_or_default());
            let mut old = existing.remove(&item.id).unwrap_or_default();
            for want in &wanted {
                match old
                    .iter()
                    .position(|o| o.kind == want.kind && o.key == want.key)
                {
                    Some(at) => {
                        let current = old.swap_remove(at);
                        if current.details != want.details
                            || current.fingerprint != want.fingerprint
                        {
                            update(&tx, &current.id, want)?;
                            changed += 1;
                        }
                    }
                    None => {
                        insert(&tx, item, want)?;
                        changed += 1;
                    }
                }
            }
            // What is left is no longer true, unless it is a kind that was not looked at.
            for stale in old {
                let gone = match stale.kind {
                    Kind::Duplicate => with_duplicates,
                    Kind::PublishedVersion => {
                        item.preprint().is_none()
                            || stale.details.looked_up_for.as_deref()
                                != Some(item.identifiers_key().as_str())
                    }
                    _ => true,
                };
                if gone {
                    delete(&tx, &stale.id)?;
                    changed += 1;
                }
            }
        }
        tx.commit()?;
        Ok(changed)
    })
}

/// Keeps what a lookup said about a published version. It changes no reference.
pub fn record_published(
    conn: &Connection,
    item: &Item,
    published: &Published,
) -> Result<(), AppError> {
    let key = published.doi.clone().unwrap_or_else(|| {
        format!(
            "ref:{}",
            published
                .journal_ref
                .as_deref()
                .map(fold)
                .unwrap_or_default()
        )
    });
    let wanted = Wanted {
        kind: Kind::PublishedVersion,
        fingerprint: hash(&[&key]),
        key,
        details: Details {
            published_doi: published.doi.clone(),
            journal_ref: published.journal_ref.clone(),
            service: Some(published.service.clone()),
            looked_up_for: Some(item.identifiers_key()),
            ..Details::default()
        },
    };
    let existing = kept(conn, &item.workspace_id, Some(&item.id))?
        .into_iter()
        .find(|k| k.kind == wanted.kind && k.key == wanted.key);
    match existing {
        Some(current) => update(conn, &current.id, &wanted),
        None => insert(conn, item, &wanted),
    }
}

/// The check kind under which a note's dismissal is kept.
pub fn check_kind(kind: Kind, key: &str) -> String {
    format!("source:{}:{key}", kind.as_str())
}

fn active_dismissal(
    conn: &Connection,
    reference_id: &str,
    kind: Kind,
    key: &str,
    fingerprint: &str,
) -> Result<Option<String>, AppError> {
    Ok(conn
        .query_row(
            "SELECT id FROM integrity_dismissal WHERE subject_type = 'reference' \
             AND subject_id = ?1 AND check_kind = ?2 AND fingerprint = ?3 AND deleted_at IS NULL",
            params![reference_id, check_kind(kind, key), fingerprint],
            |r| r.get(0),
        )
        .optional()?)
}

fn reference_with_doi(
    conn: &Connection,
    workspace_id: &str,
    doi: &str,
) -> Result<Option<String>, AppError> {
    Ok(conn
        .query_row(
            "SELECT r.id FROM reference_identifier i JOIN reference r ON r.id = i.reference_id \
             WHERE i.workspace_id = ?1 AND i.identifier_type = 'doi' AND i.normalized_value = ?2 \
             AND i.deleted_at IS NULL AND r.deleted_at IS NULL LIMIT 1",
            params![workspace_id, normalize_doi(doi)],
            |r| r.get(0),
        )
        .optional()?)
}

fn is_linked(conn: &Connection, preprint_id: &str, published_id: &str) -> Result<bool, AppError> {
    Ok(conn
        .query_row(
            "SELECT 1 FROM reference_relation WHERE source_reference_id = ?1 \
             AND target_reference_id = ?2 AND relation_type = 'preprint-of' AND deleted_at IS NULL",
            params![preprint_id, published_id],
            |_| Ok(()),
        )
        .optional()?
        .is_some())
}

const ORDER: [Kind; 5] = [
    Kind::ImportedList,
    Kind::Preprint,
    Kind::PublishedVersion,
    Kind::Duplicate,
    Kind::Doaj,
];

fn exists(conn: &Connection, reference_id: &str) -> Result<bool, AppError> {
    Ok(conn
        .query_row(
            "SELECT 1 FROM reference WHERE id = ?1 AND deleted_at IS NULL",
            params![reference_id],
            |_| Ok(()),
        )
        .optional()?
        .is_some())
}

/// The notes of one reference. Its own notes are worked out again first; duplicates are compared
/// by [`refresh`] with the whole library, which is too slow to do on every open.
pub fn view(db: &Db, reference_id: &str) -> Result<NotesView, AppError> {
    let item = db.with_reader(|conn| load_item(conn, reference_id))?;
    refresh(db, &item.workspace_id, Some(reference_id), false)?;
    db.with_reader(|conn| {
        let mut notes = Vec::new();
        for row in kept(conn, &item.workspace_id, Some(reference_id))? {
            if let Some(other) = &row.details.other_reference_id {
                if !exists(conn, other)? {
                    continue;
                }
            }
            let dismissal_id =
                active_dismissal(conn, reference_id, row.kind, &row.key, &row.fingerprint)?;
            let published_reference_id = match &row.details.published_doi {
                Some(doi) => reference_with_doi(conn, &item.workspace_id, doi)?,
                None => None,
            }
            .filter(|id| id != reference_id);
            let linked = match &published_reference_id {
                Some(other) => is_linked(conn, reference_id, other)?,
                None => false,
            };
            let found_at: String = conn.query_row(
                "SELECT found_at FROM reference_source_note WHERE id = ?1",
                params![row.id],
                |r| r.get(0),
            )?;
            notes.push(Note {
                kind: row.kind,
                key: row.key,
                details: row.details,
                found_at,
                dismissed: dismissal_id.is_some(),
                dismissal_id,
                published_reference_id,
                linked,
            });
        }
        notes.sort_by_key(|n| (ORDER.iter().position(|k| *k == n.kind), n.key.clone()));
        Ok(NotesView {
            reference_id: reference_id.to_string(),
            notes,
            is_preprint: item.preprint().is_some(),
        })
    })
}

/// Dismisses one note for the data it is about now, and returns the id that undoes it.
pub fn dismiss(
    conn: &Connection,
    reference_id: &str,
    kind: Kind,
    key: &str,
) -> Result<String, AppError> {
    let (workspace_id, fingerprint): (String, String) = conn
        .query_row(
            "SELECT workspace_id, fingerprint FROM reference_source_note \
             WHERE reference_id = ?1 AND kind = ?2 AND subject_key = ?3 AND deleted_at IS NULL",
            params![reference_id, kind.as_str(), key],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?
        .ok_or_else(|| AppError::Validation("This note is no longer there.".into()))?;
    if let Some(existing) = active_dismissal(conn, reference_id, kind, key, &fingerprint)? {
        return Ok(existing);
    }
    crate::integrity::store::insert_dismissal(
        conn,
        &workspace_id,
        "reference",
        reference_id,
        &check_kind(kind, key),
        &fingerprint,
    )
}

/// Links a preprint and its published version. Neither reference changes.
pub fn link(db: &Db, preprint_id: &str, published_id: &str) -> Result<(), AppError> {
    if preprint_id == published_id {
        return Err(AppError::Validation(
            "A reference cannot be linked to itself.".into(),
        ));
    }
    db.with_writer(|conn| {
        let workspace_of = |id: &str| {
            conn.query_row(
                "SELECT workspace_id FROM reference WHERE id = ?1 AND deleted_at IS NULL",
                params![id],
                |r| r.get::<_, String>(0),
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound {
                entity: "reference",
                id: id.to_string(),
            })
        };
        let workspace = workspace_of(preprint_id)?;
        if workspace_of(published_id)? != workspace {
            return Err(AppError::Validation(
                "Both references must be in the same workspace.".into(),
            ));
        }
        let now = now_rfc3339();
        conn.execute(
            "INSERT INTO reference_relation (id, workspace_id, source_reference_id, \
             target_reference_id, relation_type, created_at, updated_at, hlc) \
             VALUES (?1, ?2, ?3, ?4, 'preprint-of', ?5, ?5, ?6) \
             ON CONFLICT(source_reference_id, target_reference_id, relation_type) \
             DO UPDATE SET deleted_at = NULL, updated_at = ?5, hlc = ?6",
            params![
                generate_uuidv7(),
                workspace,
                preprint_id,
                published_id,
                now,
                generate_hlc("node0")
            ],
        )?;
        Ok(())
    })
}

/// Takes the link away again.
pub fn unlink(db: &Db, preprint_id: &str, published_id: &str) -> Result<(), AppError> {
    db.with_writer(|conn| {
        let now = now_rfc3339();
        conn.execute(
            "UPDATE reference_relation SET deleted_at = ?1, updated_at = ?1, hlc = ?2 \
             WHERE source_reference_id = ?3 AND target_reference_id = ?4 \
             AND relation_type = 'preprint-of' AND deleted_at IS NULL",
            params![now, generate_hlc("node0"), preprint_id, published_id],
        )?;
        Ok(())
    })
}

/// Works the notes out again in every workspace, after a list was added or removed.
pub fn refresh_all(db: &Db) -> Result<(), AppError> {
    let workspaces: Vec<String> = db.with_reader(|conn| {
        let mut statement = conn.prepare("SELECT id FROM workspace")?;
        let ids = statement
            .query_map([], |r| r.get(0))?
            .collect::<Result<_, _>>()?;
        Ok(ids)
    })?;
    for workspace in workspaces {
        refresh(db, &workspace, None, false)?;
    }
    Ok(())
}
