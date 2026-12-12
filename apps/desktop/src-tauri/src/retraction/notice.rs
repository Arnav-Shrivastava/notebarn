// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! One line of the Retraction Watch list, read from the CSV.
//!
//! The list is comma-separated with quoted fields that can hold new lines; lists inside a field
//! are separated by semicolons. A DOI that is blank, `unavailable` or `Unavailable`, and a PubMed
//! id that is blank or `0`, mean "none" and never match anything (README of the dataset, read on
//! 2026-12-04). Titles are read but are never used to match.

use std::io::Read;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::integrity::matching::normalize_doi;

/// What kind of notice a row is. These are the four values of `RetractionNature`; Crossref notes
/// that corrections and expressions of concern are "not as comprehensive" as retractions.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(rename = "NoticeNature")]
pub enum Nature {
    Retraction,
    Correction,
    ExpressionOfConcern,
    Reinstatement,
}

impl Nature {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Retraction => "retraction",
            Self::Correction => "correction",
            Self::ExpressionOfConcern => "expression_of_concern",
            Self::Reinstatement => "reinstatement",
        }
    }

    pub fn from_stored(text: &str) -> Option<Self> {
        match text {
            "retraction" => Some(Self::Retraction),
            "correction" => Some(Self::Correction),
            "expression_of_concern" => Some(Self::ExpressionOfConcern),
            "reinstatement" => Some(Self::Reinstatement),
            _ => None,
        }
    }

    /// The word used in the list (`RetractionNature`), compared without regard to case.
    fn from_list(text: &str) -> Option<Self> {
        match text.trim().to_ascii_lowercase().as_str() {
            "retraction" => Some(Self::Retraction),
            "correction" => Some(Self::Correction),
            "expression of concern" => Some(Self::ExpressionOfConcern),
            "reinstatement" => Some(Self::Reinstatement),
            _ => None,
        }
    }
}

/// A notice about one paper.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Notice {
    /// Retraction Watch's own id for the row.
    pub record_id: String,
    pub nature: Nature,
    pub original_doi: Option<String>,
    pub original_pmid: Option<String>,
    pub notice_doi: Option<String>,
    /// `YYYY-MM-DD`, empty when the list gives none or a date that cannot be read.
    pub notice_date: Option<String>,
    /// The reasons as the list gives them, joined with "; " (a controlled vocabulary).
    pub reasons: String,
}

/// What reading a file found.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct ParseSummary {
    /// Rows kept: they name a paper by DOI or PubMed id and have a known kind of notice.
    pub kept: usize,
    /// Rows left out: no DOI and no PubMed id for the paper, or a kind of notice not in the list.
    pub skipped: usize,
}

#[derive(Debug, thiserror::Error)]
pub enum ParseError {
    #[error("The file does not look like the Retraction Watch list: the column {0} is missing.")]
    MissingColumn(&'static str),
    #[error("The file could not be read as a table: {0}")]
    Unreadable(String),
}

/// The columns this app needs. The list's first row names them.
const NEEDED: [&str; 6] = [
    "Record ID",
    "OriginalPaperDOI",
    "OriginalPaperPubMedID",
    "RetractionNature",
    "RetractionDOI",
    "RetractionDate",
];

fn doi_or_none(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("unavailable") {
        return None;
    }
    let doi = normalize_doi(trimmed);
    // A real DOI is "10.<digits>/<something>".
    let looks_like_one = doi.strip_prefix("10.").is_some_and(|rest| {
        rest.split_once('/').is_some_and(|(registrant, suffix)| {
            !registrant.is_empty()
                && registrant.chars().all(|c| c.is_ascii_digit() || c == '.')
                && !suffix.is_empty()
        })
    });
    looks_like_one.then_some(doi)
}

fn pmid_or_none(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    let digits_only = !trimmed.is_empty() && trimmed.chars().all(|c| c.is_ascii_digit());
    let id = trimmed.trim_start_matches('0');
    (digits_only && !id.is_empty()).then(|| id.to_string())
}

/// `4/11/2024 0:00` (month, day, year) as `2024-04-11`.
fn date_or_none(raw: &str) -> Option<String> {
    let day_part = raw.split_whitespace().next()?;
    let mut parts = day_part.split('/');
    let month: u32 = parts.next()?.parse().ok()?;
    let day: u32 = parts.next()?.parse().ok()?;
    let year: i32 = parts.next()?.parse().ok()?;
    if parts.next().is_some() {
        return None;
    }
    chrono::NaiveDate::from_ymd_opt(year, month, day).map(|d| d.format("%Y-%m-%d").to_string())
}

fn reasons_text(raw: &str) -> String {
    raw.split(';')
        .map(str::trim)
        .filter(|r| !r.is_empty())
        .collect::<Vec<_>>()
        .join("; ")
}

/// Reads the whole list, calling `each` for every kept row. A row that cannot be read is skipped,
/// never fatal; a file without the needed columns is refused.
pub fn read<R: Read, E: From<ParseError>>(
    input: R,
    mut each: impl FnMut(Notice) -> Result<(), E>,
) -> Result<ParseSummary, E> {
    let mut reader = csv::ReaderBuilder::new()
        .has_headers(true)
        .flexible(true)
        .from_reader(input);
    let headers = reader
        .byte_headers()
        .map_err(|e| ParseError::Unreadable(e.to_string()))?
        .clone();
    let name_of = |i: usize| {
        let text = String::from_utf8_lossy(headers.get(i).unwrap_or_default()).into_owned();
        text.trim_start_matches('\u{feff}').trim().to_string()
    };
    let position = |wanted: &str| (0..headers.len()).find(|i| name_of(*i) == wanted);
    let mut columns = [0usize; NEEDED.len()];
    for (slot, wanted) in columns.iter_mut().zip(NEEDED) {
        *slot = position(wanted).ok_or(ParseError::MissingColumn(wanted))?;
    }
    let reason_column = position("Reason");

    let mut summary = ParseSummary::default();
    let mut record = csv::ByteRecord::new();
    loop {
        match reader.read_byte_record(&mut record) {
            Ok(true) => {}
            Ok(false) => break,
            Err(_) => {
                summary.skipped += 1;
                continue;
            }
        }
        let field =
            |i: usize| String::from_utf8_lossy(record.get(i).unwrap_or_default()).into_owned();
        let [id, odoi, opmid, nature, ndoi, ndate] = columns.map(field);
        let notice = Nature::from_list(&nature).and_then(|nature| {
            let original_doi = doi_or_none(&odoi);
            let original_pmid = pmid_or_none(&opmid);
            if original_doi.is_none() && original_pmid.is_none() {
                return None;
            }
            Some(Notice {
                record_id: id.trim().to_string(),
                nature,
                original_doi,
                original_pmid,
                notice_doi: doi_or_none(&ndoi),
                notice_date: date_or_none(&ndate),
                reasons: reason_column
                    .map(|i| reasons_text(&field(i)))
                    .unwrap_or_default(),
            })
        });
        match notice {
            Some(notice) => {
                each(notice)?;
                summary.kept += 1;
            }
            None => summary.skipped += 1,
        }
    }
    Ok(summary)
}

#[cfg(test)]
mod tests {
    use super::*;

    const HEADER: &str = "Record ID,Title,Subject,Institution,Journal,Publisher,Country,Author,URLS,ArticleType,RetractionDate,RetractionDOI,RetractionPubMedID,OriginalPaperDate,OriginalPaperDOI,OriginalPaperPubMedID,RetractionNature,Reason,Paywalled,Notes,";

    fn rows(body: &str) -> (Vec<Notice>, ParseSummary) {
        let text = format!("{HEADER}\n{body}");
        let mut out = Vec::new();
        let summary = read::<_, ParseError>(text.as_bytes(), |n| {
            out.push(n);
            Ok(())
        })
        .unwrap();
        (out, summary)
    }

    #[test]
    fn a_quoted_field_with_a_new_line_and_a_semicolon_list_is_one_row() {
        let (notices, summary) = rows(
            "1,\"A title, with a comma\nand a new line\",(PHY) Physics;,\"Dept, Univ;\",J,P,India,A;B,,Research Article;,\
             4/11/2024 0:00,10.5555/RW-TEST-00,0,3/2/2022 0:00,10.5555/RW-TEST-00,99000001,\
             Retraction,\"Error in Data;Concerns/Issues about Article;\",No,\"a note, with a comma\",\n",
        );
        assert_eq!(
            summary,
            ParseSummary {
                kept: 1,
                skipped: 0
            }
        );
        let n = &notices[0];
        assert_eq!(n.nature, Nature::Retraction);
        assert_eq!(n.original_doi.as_deref(), Some("10.5555/rw-test-00"));
        assert_eq!(n.original_pmid.as_deref(), Some("99000001"));
        assert_eq!(n.notice_date.as_deref(), Some("2024-04-11"));
        assert_eq!(n.reasons, "Error in Data; Concerns/Issues about Article");
    }

    #[test]
    fn blank_unavailable_and_zero_values_mean_none() {
        let (notices, _) = rows(
            "2,T,,,,,,,,,1/2/2023 0:00,unavailable,0,1/1/2020 0:00,10.1000/x1,0,Correction,,No,,\n\
             3,T,,,,,,,,,,Unavailable,,,,77,Expression of concern,,No,,\n",
        );
        assert_eq!(notices[0].notice_doi, None);
        assert_eq!(notices[0].original_pmid, None);
        assert_eq!(notices[0].nature, Nature::Correction);
        assert_eq!(notices[1].original_doi, None);
        assert_eq!(notices[1].original_pmid.as_deref(), Some("77"));
        assert_eq!(notices[1].nature, Nature::ExpressionOfConcern);
        assert_eq!(notices[1].notice_date, None);
    }

    #[test]
    fn every_nature_is_read_and_an_unknown_one_is_skipped() {
        let (notices, summary) = rows(
            "4,T,,,,,,,,,,,,,10.1/a,0,Retraction,,,,\n\
             5,T,,,,,,,,,,,,,10.1/b,0,Correction,,,,\n\
             6,T,,,,,,,,,,,,,10.1/c,0,Expression of concern,,,,\n\
             7,T,,,,,,,,,,,,,10.1/d,0,Reinstatement,,,,\n\
             8,T,,,,,,,,,,,,,10.1/e,0,Something new,,,,\n",
        );
        let natures: Vec<_> = notices.iter().map(|n| n.nature).collect();
        assert_eq!(
            natures,
            [
                Nature::Retraction,
                Nature::Correction,
                Nature::ExpressionOfConcern,
                Nature::Reinstatement
            ]
        );
        assert_eq!(
            summary,
            ParseSummary {
                kept: 4,
                skipped: 1
            }
        );
    }

    #[test]
    fn a_row_that_names_no_paper_is_skipped() {
        let (notices, summary) = rows("9,T,,,,,,,,,,,,,unavailable,0,Retraction,,,,\n");
        assert!(notices.is_empty());
        assert_eq!(summary.skipped, 1);
    }

    #[test]
    fn a_doi_in_any_written_form_is_normalised() {
        assert_eq!(
            doi_or_none("https://doi.org/10.1038/NATURE12373").as_deref(),
            Some("10.1038/nature12373")
        );
        assert_eq!(doi_or_none("doi:10.1/AbC").as_deref(), Some("10.1/abc"));
        assert_eq!(doi_or_none("not a doi"), None);
        assert_eq!(doi_or_none("10.1234/"), None);
    }

    #[test]
    fn a_file_without_the_needed_columns_is_refused() {
        let result = read::<_, ParseError>("Name,Age\nx,1\n".as_bytes(), |_| Ok(()));
        assert!(matches!(result, Err(ParseError::MissingColumn(_))));
    }

    #[test]
    fn a_byte_order_mark_and_bad_utf8_do_not_stop_the_read() {
        let mut bytes = b"\xEF\xBB\xBF".to_vec();
        bytes.extend_from_slice(HEADER.as_bytes());
        bytes.extend_from_slice(b"\n10,T\xFF,,,,,,,,,,,,,10.1/z,0,Retraction,,,,\n");
        let mut count = 0;
        let summary = read::<_, ParseError>(bytes.as_slice(), |_| {
            count += 1;
            Ok(())
        })
        .unwrap();
        assert_eq!((count, summary.kept), (1, 1));
    }

    #[test]
    fn dates_are_read_month_first_and_a_bad_date_is_none() {
        assert_eq!(
            date_or_none("4/11/2024 0:00").as_deref(),
            Some("2024-04-11")
        );
        assert_eq!(date_or_none("13/40/2024 0:00"), None);
        assert_eq!(date_or_none(""), None);
    }
}
