// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The downloaded Retraction Watch list, kept as a derived file: `<library>/index/retractions.sqlite`.
//!
//! It is rebuilt from the CSV and can always be downloaded again, so it is not part of the library
//! database and carries no sync columns (reason in `docs/db-schema.md`). A new list replaces the
//! old one only when it is whole: the header row was right and the row count is plausible. Until
//! then the old file is untouched, so a failed refresh never leaves the app without a list.

use std::fs;
use std::path::{Path, PathBuf};

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::notice::{self, Nature, Notice, ParseError};
use crate::error::AppError;

/// The fewest rows a real list has. The list had about 60,000 rows when this was written
/// (2026-12-04); a file with fewer than this is cut short or is not the list.
pub const PLAUSIBLE_MIN_ROWS: usize = 10_000;

pub fn list_path(library_dir: &Path) -> PathBuf {
    library_dir.join("index").join("retractions.sqlite")
}

/// Where the list came from, written next to the rows.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Source {
    pub url: String,
    pub etag: Option<String>,
    pub last_modified: Option<String>,
    pub size_bytes: u64,
    /// The moment the file was downloaded, RFC 3339.
    pub downloaded_at: String,
}

/// What the person sees about the list on this computer.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "RetractionListInfo")]
pub struct ListInfo {
    pub downloaded_at: String,
    pub row_count: u32,
    pub source_url: String,
    pub size_bytes: f64,
    #[ts(optional)]
    pub etag: Option<String>,
    #[ts(optional)]
    pub last_modified: Option<String>,
}

#[derive(Debug, thiserror::Error)]
pub enum BuildError {
    #[error(transparent)]
    Parse(#[from] ParseError),
    #[error("The file has only {found} usable rows; the real list has tens of thousands.")]
    TooFewRows { found: usize },
    #[error("The list could not be saved on this computer: {0}")]
    Store(String),
}

impl From<rusqlite::Error> for BuildError {
    fn from(e: rusqlite::Error) -> Self {
        Self::Store(e.to_string())
    }
}

impl From<std::io::Error> for BuildError {
    fn from(e: std::io::Error) -> Self {
        Self::Store(e.to_string())
    }
}

const SCHEMA: &str = "
CREATE TABLE notice (
    record_id TEXT NOT NULL,
    nature TEXT NOT NULL,
    original_doi TEXT,
    original_pmid TEXT,
    notice_doi TEXT,
    notice_date TEXT,
    reasons TEXT NOT NULL
);
CREATE INDEX idx_notice_doi ON notice(original_doi) WHERE original_doi IS NOT NULL;
CREATE INDEX idx_notice_pmid ON notice(original_pmid) WHERE original_pmid IS NOT NULL;
CREATE TABLE meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
";

/// Builds the list from a downloaded CSV into a temporary file and moves it into place only when
/// it is whole. `min_rows` is [`PLAUSIBLE_MIN_ROWS`] outside tests.
pub fn build(
    csv_path: &Path,
    dest: &Path,
    source: &Source,
    min_rows: usize,
) -> Result<ListInfo, BuildError> {
    if let Some(dir) = dest.parent() {
        fs::create_dir_all(dir)?;
    }
    let temp = dest.with_extension("sqlite.part");
    let _ = fs::remove_file(&temp);
    let result = build_into(csv_path, &temp, source, min_rows);
    if result.is_err() {
        let _ = fs::remove_file(&temp);
        return result;
    }
    // On Windows the old file can be replaced in one step only when nothing has it open.
    fs::rename(&temp, dest).map_err(|e| {
        let _ = fs::remove_file(&temp);
        BuildError::Store(e.to_string())
    })?;
    result
}

fn build_into(
    csv_path: &Path,
    temp: &Path,
    source: &Source,
    min_rows: usize,
) -> Result<ListInfo, BuildError> {
    let mut conn = Connection::open(temp)?;
    conn.execute_batch("PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF;")?;
    conn.execute_batch(SCHEMA)?;
    let tx = conn.transaction()?;
    let summary = {
        let mut insert = tx.prepare(
            "INSERT INTO notice (record_id, nature, original_doi, original_pmid, notice_doi, \
             notice_date, reasons) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        )?;
        let file = fs::File::open(csv_path)?;
        notice::read::<_, BuildError>(std::io::BufReader::new(file), |n| {
            insert.execute(params![
                n.record_id,
                n.nature.as_str(),
                n.original_doi,
                n.original_pmid,
                n.notice_doi,
                n.notice_date,
                n.reasons
            ])?;
            Ok(())
        })?
    };
    if summary.kept < min_rows {
        return Err(BuildError::TooFewRows {
            found: summary.kept,
        });
    }
    let info = ListInfo {
        downloaded_at: source.downloaded_at.clone(),
        row_count: u32::try_from(summary.kept).unwrap_or(u32::MAX),
        source_url: source.url.clone(),
        size_bytes: source.size_bytes as f64,
        etag: source.etag.clone(),
        last_modified: source.last_modified.clone(),
    };
    let meta = serde_json::to_string(&info).map_err(|e| BuildError::Store(e.to_string()))?;
    tx.execute(
        "INSERT INTO meta (key, value) VALUES ('info', ?1)",
        params![meta],
    )?;
    tx.commit()?;
    drop(conn);
    Ok(info)
}

/// A downloaded list, open for reading.
pub struct ListReader {
    conn: Connection,
}

impl ListReader {
    /// The list, or `None` when none was downloaded (or the file is not a list any more).
    pub fn open(path: &Path) -> Option<Self> {
        if !path.is_file() {
            return None;
        }
        let conn = Connection::open_with_flags(
            path,
            rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX,
        )
        .ok()?;
        let reader = Self { conn };
        reader.info()?;
        Some(reader)
    }

    pub fn info(&self) -> Option<ListInfo> {
        self.conn
            .query_row("SELECT value FROM meta WHERE key = 'info'", [], |r| {
                r.get::<_, String>(0)
            })
            .optional()
            .ok()
            .flatten()
            .and_then(|text| serde_json::from_str(&text).ok())
    }

    /// Every notice for a paper, by DOI first and then by PubMed id. `doi` must already be
    /// normalised (see `integrity::matching::normalize_doi`). A paper with neither has none.
    pub fn notices_for(
        &self,
        doi: Option<&str>,
        pmid: Option<&str>,
    ) -> Result<Vec<Notice>, AppError> {
        let mut found: Vec<Notice> = Vec::new();
        let mut run = |column: &str, value: &str| -> Result<(), AppError> {
            let sql = format!(
                "SELECT record_id, nature, original_doi, original_pmid, notice_doi, notice_date, \
                 reasons FROM notice WHERE {column} = ?1"
            );
            let mut stmt = self.conn.prepare_cached(&sql)?;
            let rows = stmt.query_map(params![value], |r| {
                Ok((
                    Notice {
                        record_id: r.get(0)?,
                        nature: Nature::Retraction,
                        original_doi: r.get(2)?,
                        original_pmid: r.get(3)?,
                        notice_doi: r.get(4)?,
                        notice_date: r.get(5)?,
                        reasons: r.get(6)?,
                    },
                    r.get::<_, String>(1)?,
                ))
            })?;
            for row in rows {
                let (mut notice, nature) = row?;
                let Some(nature) = Nature::from_stored(&nature) else {
                    continue;
                };
                notice.nature = nature;
                if !found.iter().any(|n| n.record_id == notice.record_id) {
                    found.push(notice);
                }
            }
            Ok(())
        };
        if let Some(doi) = doi.filter(|d| !d.is_empty()) {
            run("original_doi", doi)?;
        }
        if let Some(pmid) = pmid.filter(|p| !p.is_empty()) {
            run("original_pmid", pmid)?;
        }
        Ok(found)
    }
}

/// Deletes the list. The app works without one.
pub fn remove(path: &Path) -> Result<(), AppError> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.into()),
    }
}

#[cfg(test)]
pub(crate) mod test_support {
    use super::*;

    pub const HEADER: &str = "Record ID,Title,Subject,Institution,Journal,Publisher,Country,Author,URLS,ArticleType,RetractionDate,RetractionDOI,RetractionPubMedID,OriginalPaperDate,OriginalPaperDOI,OriginalPaperPubMedID,RetractionNature,Reason,Paywalled,Notes,";

    /// Writes a small list and builds it. Each row is `(record id, original DOI, PMID, nature, date)`.
    pub fn build_list(dir: &Path, rows: &[(&str, &str, &str, &str, &str)]) -> PathBuf {
        let csv = dir.join("list.csv");
        let mut text = format!("{HEADER}\n");
        for (id, doi, pmid, nature, date) in rows {
            text.push_str(&format!(
                "{id},\"Title {id}\",,,J,P,,A,,,{date},10.9999/notice-{id},0,1/1/2020 0:00,{doi},{pmid},{nature},Error in Data;,No,,\n"
            ));
        }
        fs::write(&csv, text).unwrap();
        let dest = list_path(dir);
        build(
            &csv,
            &dest,
            &Source {
                url: "https://example.test/list.csv".into(),
                downloaded_at: "2026-12-04T10:00:00Z".into(),
                ..Source::default()
            },
            1,
        )
        .unwrap();
        dest
    }
}

#[cfg(test)]
mod tests {
    use super::test_support::*;
    use super::*;

    #[test]
    fn the_list_finds_a_paper_by_doi_then_by_pubmed_id_and_not_by_title() {
        let tmp = tempfile::tempdir().unwrap();
        let path = build_list(
            tmp.path(),
            &[
                ("1", "10.1000/a", "0", "Retraction", "2/3/2024 0:00"),
                ("2", "unavailable", "555", "Correction", "2/4/2024 0:00"),
            ],
        );
        let list = ListReader::open(&path).unwrap();
        let by_doi = list.notices_for(Some("10.1000/a"), None).unwrap();
        assert_eq!(by_doi.len(), 1);
        assert_eq!(by_doi[0].nature, Nature::Retraction);
        assert_eq!(by_doi[0].notice_date.as_deref(), Some("2024-02-03"));
        let by_pmid = list.notices_for(None, Some("555")).unwrap();
        assert_eq!(by_pmid[0].nature, Nature::Correction);
        assert!(list
            .notices_for(Some("10.1000/other"), None)
            .unwrap()
            .is_empty());
        assert!(list.notices_for(None, None).unwrap().is_empty());
        assert!(list.notices_for(Some(""), Some("")).unwrap().is_empty());
    }

    #[test]
    fn a_paper_found_by_both_doi_and_pubmed_id_is_listed_once() {
        let tmp = tempfile::tempdir().unwrap();
        let path = build_list(
            tmp.path(),
            &[("1", "10.1000/a", "77", "Retraction", "1/1/2024 0:00")],
        );
        let list = ListReader::open(&path).unwrap();
        assert_eq!(
            list.notices_for(Some("10.1000/a"), Some("77"))
                .unwrap()
                .len(),
            1
        );
    }

    #[test]
    fn a_list_with_too_few_rows_is_refused_and_the_old_list_stays() {
        let tmp = tempfile::tempdir().unwrap();
        let dest = build_list(tmp.path(), &[("1", "10.1000/a", "0", "Retraction", "")]);
        let before = fs::read(&dest).unwrap();
        let csv = tmp.path().join("short.csv");
        fs::write(
            &csv,
            format!("{HEADER}\n2,T,,,,,,,,,,,,,10.1/b,0,Retraction,,,,\n"),
        )
        .unwrap();
        let result = build(&csv, &dest, &Source::default(), PLAUSIBLE_MIN_ROWS);
        assert!(matches!(result, Err(BuildError::TooFewRows { found: 1 })));
        assert_eq!(fs::read(&dest).unwrap(), before);
        assert!(!dest.with_extension("sqlite.part").exists());
    }

    #[test]
    fn a_file_with_the_wrong_header_is_refused_and_the_old_list_stays() {
        let tmp = tempfile::tempdir().unwrap();
        let dest = build_list(tmp.path(), &[("1", "10.1000/a", "0", "Retraction", "")]);
        let before = fs::read(&dest).unwrap();
        let csv = tmp.path().join("html.csv");
        fs::write(&csv, "<html><body>Sign in</body></html>\n").unwrap();
        let result = build(&csv, &dest, &Source::default(), 1);
        assert!(matches!(result, Err(BuildError::Parse(_))));
        assert_eq!(fs::read(&dest).unwrap(), before);
    }

    #[test]
    fn a_new_whole_list_replaces_the_old_one_and_says_where_it_came_from() {
        let tmp = tempfile::tempdir().unwrap();
        let dest = build_list(tmp.path(), &[("1", "10.1000/a", "0", "Retraction", "")]);
        let csv = tmp.path().join("new.csv");
        fs::write(
            &csv,
            format!("{HEADER}\n2,T,,,,,,,,,,,,,10.1/b,0,Retraction,,,,\n3,T,,,,,,,,,,,,,10.1/c,0,Correction,,,,\n"),
        )
        .unwrap();
        let info = build(
            &csv,
            &dest,
            &Source {
                url: "https://example.test/new.csv".into(),
                etag: Some("\"abc\"".into()),
                size_bytes: 123,
                downloaded_at: "2026-12-05T00:00:00Z".into(),
                ..Source::default()
            },
            2,
        )
        .unwrap();
        assert_eq!(info.row_count, 2);
        let list = ListReader::open(&dest).unwrap();
        assert_eq!(list.info().unwrap().etag.as_deref(), Some("\"abc\""));
        assert!(list
            .notices_for(Some("10.1000/a"), None)
            .unwrap()
            .is_empty());
        assert_eq!(list.notices_for(Some("10.1/b"), None).unwrap().len(), 1);
    }

    #[test]
    fn with_no_file_there_is_no_list_and_removing_is_not_an_error() {
        let tmp = tempfile::tempdir().unwrap();
        let path = list_path(tmp.path());
        assert!(ListReader::open(&path).is_none());
        remove(&path).unwrap();
        let built = build_list(tmp.path(), &[("1", "10.1000/a", "0", "Retraction", "")]);
        assert!(ListReader::open(&built).is_some());
        remove(&built).unwrap();
        assert!(ListReader::open(&built).is_none());
    }
}
