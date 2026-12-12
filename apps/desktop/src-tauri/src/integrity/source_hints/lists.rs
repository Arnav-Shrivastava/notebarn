// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Journal lists, kept as a derived file: `<library>/index/journals.sqlite`.
//!
//! Two kinds: the DOAJ journal list (downloaded on the person's action) and lists the person
//! imported from their own files. Notebarn bundles none. The file is not part of the library
//! database and carries no sync columns (reason in `docs/db-schema.md`); the app starts without it.
//!
//! A journal matches a list by ISSN, or, only when the reference has no ISSN, by the exact
//! normalised journal title, which is called a weak match. Nothing is matched by a similar name.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::issn;
use crate::error::AppError;
use crate::integrity::matching::fold;
use crate::models::{generate_uuidv7, now_rfc3339};

/// The fewest journals a real DOAJ file has. It held more than 20,000 on 2026-12-08.
pub const DOAJ_MIN_ROWS: usize = 5_000;
/// The largest file the person may import.
pub const MAX_IMPORT_BYTES: usize = 8 * 1024 * 1024;

pub fn lists_path(library_dir: &Path) -> PathBuf {
    library_dir.join("index").join("journals.sqlite")
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "JournalListKind")]
pub enum ListKind {
    Doaj,
    Imported,
}

impl ListKind {
    fn as_str(self) -> &'static str {
        match self {
            Self::Doaj => "doaj",
            Self::Imported => "imported",
        }
    }

    fn parse(text: &str) -> Self {
        if text == "doaj" {
            Self::Doaj
        } else {
            Self::Imported
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct JournalList {
    pub id: String,
    pub kind: ListKind,
    pub name: String,
    /// Where the person says the list came from, or the address it was downloaded from.
    pub source_url: String,
    /// `YYYY-MM-DD`: the date of the DOAJ file, or the date the person entered.
    pub list_date: String,
    pub added_at: String,
    pub row_count: u32,
    /// How many of the rows have an ISSN. A list with none can only match by journal name.
    pub rows_with_issn: u32,
}

/// One journal of a list.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Row {
    pub title: Option<String>,
    pub issns: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Parsed {
    pub rows: Vec<Row>,
    /// Lines that could not be used, such as an ISSN with a wrong check digit and no name.
    pub skipped: u32,
}

/// The journal title as it is compared: case, accents, punctuation, "&" and a leading "the" do not
/// matter; every other difference does.
pub fn name_key(title: &str) -> String {
    let folded = fold(title);
    folded.strip_prefix("the ").unwrap_or(&folded).to_string()
}

fn header_column(headers: &[String], wanted: &[&str]) -> Option<usize> {
    headers.iter().position(|h| wanted.contains(&h.as_str()))
}

fn clean(text: &str) -> Option<String> {
    let trimmed = text.trim().trim_matches('"').trim();
    (!trimmed.is_empty() && !name_key(trimmed).is_empty()).then(|| trimmed.to_string())
}

fn push_row(parsed: &mut Parsed, title: Option<String>, issn_text: &str) {
    let issns = issn::find_all(issn_text);
    if title.is_none() && issns.is_empty() {
        parsed.skipped += 1;
    } else {
        parsed.rows.push(Row { title, issns });
    }
}

/// Reads a file the person supplies: a CSV with a header naming an ISSN or a title column, or
/// plain text with one ISSN or journal name per line.
pub fn parse_import(content: &str) -> Parsed {
    let content = content.trim_start_matches('\u{feff}');
    let mut parsed = Parsed::default();
    let first = content.lines().find(|l| !l.trim().is_empty()).unwrap_or("");
    let delimiter = if first.contains('\t') {
        b'\t'
    } else if first.contains(';') && !first.contains(',') {
        b';'
    } else {
        b','
    };
    let headers: Vec<String> = first
        .split(delimiter as char)
        .map(|h| h.trim().trim_matches('"').to_lowercase())
        .collect();
    let title_column = header_column(
        &headers,
        &["title", "journal", "journal title", "journal name", "name"],
    );
    let issn_columns: Vec<usize> = headers
        .iter()
        .enumerate()
        .filter(|(_, h)| h.contains("issn"))
        .map(|(i, _)| i)
        .collect();

    // A header row names its columns and holds no ISSN of its own.
    if (title_column.is_some() || !issn_columns.is_empty()) && issn::find_all(first).is_empty() {
        let mut reader = csv::ReaderBuilder::new()
            .delimiter(delimiter)
            .flexible(true)
            .from_reader(content.as_bytes());
        for record in reader.records() {
            let Ok(record) = record else {
                parsed.skipped += 1;
                continue;
            };
            if record.iter().all(|cell| cell.trim().is_empty()) {
                continue;
            }
            let title = title_column.and_then(|i| record.get(i)).and_then(clean);
            let issn_text: Vec<&str> = issn_columns.iter().filter_map(|&i| record.get(i)).collect();
            push_row(&mut parsed, title, &issn_text.join(" "));
        }
        return parsed;
    }

    for line in content.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let mut rest = line.to_string();
        for written in issn::written_like(line) {
            rest = rest.replace(written, " ");
        }
        let rest = rest
            .replace(['(', ')', '[', ']'], " ")
            .replace("ISSN", " ")
            .replace("issn", " ");
        let title = clean(rest.trim().trim_matches([',', ';', ':', '\t', '-', '|']));
        push_row(&mut parsed, title, line);
    }
    parsed
}

/// Reads the DOAJ journal CSV. An error means the file is not that list.
pub fn parse_doaj(path: &Path) -> Result<Parsed, String> {
    let mut reader = csv::ReaderBuilder::new()
        .flexible(true)
        .from_path(path)
        .map_err(|e| e.to_string())?;
    let headers: Vec<String> = reader
        .headers()
        .map_err(|e| e.to_string())?
        .iter()
        .map(|h| h.trim().trim_start_matches('\u{feff}').to_lowercase())
        .collect();
    let title = header_column(&headers, &["journal title"]);
    let print = header_column(&headers, &["journal issn (print version)"]);
    let online = header_column(&headers, &["journal eissn (online version)"]);
    let (Some(title), Some(print), Some(online)) = (title, print, online) else {
        return Err("The columns of the DOAJ journal list are missing.".into());
    };
    let mut parsed = Parsed::default();
    for record in reader.records() {
        let Ok(record) = record else {
            parsed.skipped += 1;
            continue;
        };
        let name = record.get(title).and_then(clean);
        let issns = format!(
            "{} {}",
            record.get(print).unwrap_or(""),
            record.get(online).unwrap_or("")
        );
        push_row(&mut parsed, name, &issns);
    }
    Ok(parsed)
}

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS list (
    id TEXT PRIMARY KEY NOT NULL,
    kind TEXT NOT NULL,
    name TEXT NOT NULL,
    name_key TEXT NOT NULL UNIQUE,
    source_url TEXT NOT NULL,
    list_date TEXT NOT NULL,
    added_at TEXT NOT NULL,
    row_count INTEGER NOT NULL,
    rows_with_issn INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS journal (
    list_id TEXT NOT NULL,
    issn TEXT,
    name_key TEXT
);
CREATE INDEX IF NOT EXISTS idx_journal_issn ON journal(issn) WHERE issn IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_journal_name ON journal(name_key) WHERE name_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_journal_list ON journal(list_id);
";

fn store_error(e: rusqlite::Error) -> AppError {
    AppError::Internal(format!("The journal lists could not be saved: {e}"))
}

fn open_for_writing(path: &Path) -> Result<Connection, AppError> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)
            .map_err(|e| AppError::Internal(format!("The lists folder could not be made: {e}")))?;
    }
    let conn = Connection::open(path).map_err(store_error)?;
    conn.execute_batch(SCHEMA).map_err(store_error)?;
    Ok(conn)
}

/// What is being added to the file.
pub struct NewList<'a> {
    pub kind: ListKind,
    pub name: &'a str,
    pub source_url: &'a str,
    pub list_date: &'a str,
}

/// The name of the downloaded DOAJ list. A list the person imports cannot take it, so a download
/// never collides with their own list.
pub const DOAJ_LIST_NAME: &str = "DOAJ journal list";

/// Saves a list in one transaction. A new DOAJ list replaces the earlier one; an imported list
/// never replaces another, so a person's list is only removed when they remove it.
pub fn add(path: &Path, new: &NewList<'_>, rows: &[Row]) -> Result<JournalList, AppError> {
    let name = new.name.trim();
    let key = fold(name);
    if key.is_empty() {
        return Err(AppError::Validation("Give the list a name.".into()));
    }
    if new.kind == ListKind::Imported && key == fold(DOAJ_LIST_NAME) {
        return Err(AppError::Validation(
            "That name is used for the DOAJ list you download. Use another name.".into(),
        ));
    }
    if rows.is_empty() {
        return Err(AppError::Validation(
            "No journal names or ISSNs were found in that file.".into(),
        ));
    }
    if chrono::NaiveDate::parse_from_str(new.list_date, "%Y-%m-%d").is_err() {
        return Err(AppError::Validation(
            "Enter the date of the list as YYYY-MM-DD.".into(),
        ));
    }
    let mut conn = open_for_writing(path)?;
    let tx = conn.transaction().map_err(store_error)?;
    if new.kind == ListKind::Doaj {
        tx.execute(
            "DELETE FROM journal WHERE list_id IN (SELECT id FROM list WHERE kind = 'doaj')",
            [],
        )
        .map_err(store_error)?;
        tx.execute("DELETE FROM list WHERE kind = 'doaj'", [])
            .map_err(store_error)?;
    }
    let taken: Option<i64> = tx
        .query_row(
            "SELECT 1 FROM list WHERE name_key = ?1",
            params![key],
            |r| r.get(0),
        )
        .optional()
        .map_err(store_error)?;
    if taken.is_some() {
        return Err(AppError::Validation(
            "You already have a list with this name. Remove it first, or use another name.".into(),
        ));
    }
    let list = JournalList {
        id: generate_uuidv7(),
        kind: new.kind,
        name: name.to_string(),
        source_url: new.source_url.trim().to_string(),
        list_date: new.list_date.to_string(),
        added_at: now_rfc3339(),
        row_count: u32::try_from(rows.len()).unwrap_or(u32::MAX),
        rows_with_issn: u32::try_from(rows.iter().filter(|r| !r.issns.is_empty()).count())
            .unwrap_or(u32::MAX),
    };
    tx.execute(
        "INSERT INTO list (id, kind, name, name_key, source_url, list_date, added_at, row_count, \
         rows_with_issn) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![
            list.id,
            list.kind.as_str(),
            list.name,
            key,
            list.source_url,
            list.list_date,
            list.added_at,
            list.row_count,
            list.rows_with_issn
        ],
    )
    .map_err(store_error)?;
    {
        let mut insert = tx
            .prepare("INSERT INTO journal (list_id, issn, name_key) VALUES (?1, ?2, ?3)")
            .map_err(store_error)?;
        for row in rows {
            if let Some(title) = &row.title {
                insert
                    .execute(params![list.id, None::<String>, name_key(title)])
                    .map_err(store_error)?;
            }
            for issn in &row.issns {
                insert
                    .execute(params![list.id, issn, None::<String>])
                    .map_err(store_error)?;
            }
        }
    }
    tx.commit().map_err(store_error)?;
    Ok(list)
}

/// Removes one list. Notes about it go when the notes are next worked out; dismissals stay.
pub fn remove(path: &Path, id: &str) -> Result<(), AppError> {
    if !path.is_file() {
        return Ok(());
    }
    let mut conn = open_for_writing(path)?;
    let tx = conn.transaction().map_err(store_error)?;
    tx.execute("DELETE FROM journal WHERE list_id = ?1", params![id])
        .map_err(store_error)?;
    tx.execute("DELETE FROM list WHERE id = ?1", params![id])
        .map_err(store_error)?;
    tx.commit().map_err(store_error)
}

/// How a journal was found on a list.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "JournalMatchedBy")]
pub enum MatchedBy {
    /// Strong: the ISSN is the same.
    Issn,
    /// Weak: the reference has no ISSN, and the journal name is the same.
    Name,
}

/// The lists on this computer, open for reading.
pub struct Reader {
    conn: Connection,
    lists: HashMap<String, JournalList>,
}

impl Reader {
    /// `None` when there is no file, or it cannot be read: the app carries on without lists.
    pub fn open(path: &Path) -> Option<Self> {
        if !path.is_file() {
            return None;
        }
        let conn = Connection::open_with_flags(
            path,
            rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX,
        )
        .ok()?;
        let lists = read_lists(&conn).ok()?;
        Some(Self {
            conn,
            lists: lists.into_iter().map(|l| (l.id.clone(), l)).collect(),
        })
    }

    /// The lists a journal is on, each with how it was found.
    pub fn matches(
        &self,
        issns: &[String],
        journal: Option<&str>,
    ) -> Result<Vec<(JournalList, MatchedBy)>, AppError> {
        let (sql, keys, by) = if issns.is_empty() {
            let key = journal.map(name_key).unwrap_or_default();
            if key.is_empty() {
                return Ok(Vec::new());
            }
            (
                "SELECT DISTINCT list_id FROM journal WHERE name_key = ?1",
                vec![key],
                MatchedBy::Name,
            )
        } else {
            (
                "SELECT DISTINCT list_id FROM journal WHERE issn = ?1",
                issns.to_vec(),
                MatchedBy::Issn,
            )
        };
        let mut statement = self.conn.prepare_cached(sql).map_err(store_error)?;
        let mut found: Vec<(JournalList, MatchedBy)> = Vec::new();
        for key in keys {
            let ids = statement
                .query_map(params![key], |r| r.get::<_, String>(0))
                .map_err(store_error)?;
            for id in ids {
                let id = id.map_err(store_error)?;
                if let Some(list) = self.lists.get(&id) {
                    if !found.iter().any(|(l, _)| l.id == list.id) {
                        found.push((list.clone(), by));
                    }
                }
            }
        }
        found.sort_by(|a, b| a.0.name.cmp(&b.0.name));
        Ok(found)
    }
}

fn read_lists(conn: &Connection) -> Result<Vec<JournalList>, rusqlite::Error> {
    let mut statement = conn.prepare(
        "SELECT id, kind, name, source_url, list_date, added_at, row_count, rows_with_issn \
         FROM list ORDER BY kind, name",
    )?;
    let rows = statement.query_map([], |r| {
        Ok(JournalList {
            id: r.get(0)?,
            kind: ListKind::parse(&r.get::<_, String>(1)?),
            name: r.get(2)?,
            source_url: r.get(3)?,
            list_date: r.get(4)?,
            added_at: r.get(5)?,
            row_count: r.get(6)?,
            rows_with_issn: r.get(7)?,
        })
    })?;
    rows.collect()
}

/// Every list on this computer.
pub fn all(path: &Path) -> Vec<JournalList> {
    let Some(reader) = Reader::open(path) else {
        return Vec::new();
    };
    let mut lists: Vec<JournalList> = reader.lists.into_values().collect();
    lists.sort_by(|a, b| a.name.cmp(&b.name));
    lists
}
