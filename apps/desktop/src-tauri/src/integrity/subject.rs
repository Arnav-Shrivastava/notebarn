// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! A reference as the checks see it: the fields that are compared, read from the library, and a
//! fingerprint of them.

use rusqlite::{params, Connection, OptionalExtension};
use sha2::{Digest, Sha256};

use super::matching::{fold, normalize_doi, Person, Record};
use crate::db::duplicates::extract_year_int;
use crate::error::AppError;
use crate::identifiers::normalize_identifier;
use crate::resolvers::types::ResolvedMetadata;

/// One reference to be checked.
#[derive(Debug, Clone)]
pub struct Subject {
    pub reference_id: String,
    pub workspace_id: String,
    pub record: Record,
    pub language: Option<String>,
}

impl Subject {
    /// The DOI, normalised, when the reference has one.
    pub fn doi(&self) -> Option<String> {
        self.record
            .doi
            .as_deref()
            .map(|d| normalize_identifier("doi", d))
            .filter(|d| !d.is_empty())
    }

    pub fn arxiv_id(&self) -> Option<String> {
        self.record
            .arxiv_id
            .as_deref()
            .map(|a| normalize_identifier("arxiv", a))
            .filter(|a| !a.is_empty())
    }

    pub fn pmid(&self) -> Option<String> {
        self.record
            .pmid
            .as_deref()
            .map(|p| normalize_identifier("pmid", p))
            .filter(|p| !p.is_empty())
    }

    /// The first author's family name, for a title search.
    pub fn first_author_family(&self) -> Option<String> {
        self.record.authors.first().and_then(|a| {
            a.family
                .clone()
                .or_else(|| a.literal.clone())
                .filter(|f| !f.trim().is_empty())
        })
    }
}

fn non_empty(value: Option<String>) -> Option<String> {
    value
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

/// Reads a reference and its authors from the library.
pub fn load(conn: &Connection, reference_id: &str) -> Result<Subject, AppError> {
    let row = conn
        .query_row(
            "SELECT workspace_id, item_type, title, publication_title, date, volume, issue, pages, \
                    language, doi, arxiv_id, pmid \
             FROM reference WHERE id = ?1 AND deleted_at IS NULL",
            params![reference_id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, Option<String>>(3)?,
                    r.get::<_, Option<String>>(4)?,
                    r.get::<_, Option<String>>(5)?,
                    r.get::<_, Option<String>>(6)?,
                    r.get::<_, Option<String>>(7)?,
                    r.get::<_, Option<String>>(8)?,
                    r.get::<_, Option<String>>(9)?,
                    r.get::<_, Option<String>>(10)?,
                    r.get::<_, Option<String>>(11)?,
                ))
            },
        )
        .optional()?;
    let Some((
        workspace_id,
        item_type,
        title,
        venue,
        date,
        volume,
        issue,
        pages,
        language,
        doi,
        arxiv,
        pmid,
    )) = row
    else {
        return Err(AppError::NotFound {
            entity: "reference",
            id: reference_id.to_string(),
        });
    };

    let mut statement = conn.prepare(
        "SELECT first_name, last_name, literal_name FROM creator \
         WHERE reference_id = ?1 AND deleted_at IS NULL AND creator_type = 'author' \
         ORDER BY position",
    )?;
    let mut authors = Vec::new();
    let mut truncated = false;
    let rows = statement.query_map(params![reference_id], |r| {
        Ok((
            r.get::<_, Option<String>>(0)?,
            r.get::<_, Option<String>>(1)?,
            r.get::<_, Option<String>>(2)?,
        ))
    })?;
    for row in rows {
        let (given, family, literal) = row?;
        let (given, family, literal) = (non_empty(given), non_empty(family), non_empty(literal));
        if literal
            .as_deref()
            .is_some_and(|l| matches!(fold(l).as_str(), "et al" | "others"))
        {
            truncated = true;
            continue;
        }
        if given.is_none() && family.is_none() && literal.is_none() {
            continue;
        }
        authors.push(Person {
            family,
            given,
            literal,
        });
    }

    let year = extract_year_int(date.as_deref(), None);
    Ok(Subject {
        reference_id: reference_id.to_string(),
        workspace_id,
        language: non_empty(language),
        record: Record {
            title: title.trim().to_string(),
            authors,
            authors_truncated: truncated,
            year,
            venue: non_empty(venue),
            volume: non_empty(volume),
            issue: non_empty(issue),
            pages: non_empty(pages),
            doi: non_empty(doi),
            arxiv_id: non_empty(arxiv),
            pmid: non_empty(pmid),
            issns: Vec::new(),
            item_type: non_empty(Some(item_type)),
            source: String::new(),
        },
    })
}

/// A short hash of every field that is compared. When one of them changes the hash changes, and a
/// dismissed flag about the reference comes back.
pub fn fingerprint(record: &Record) -> String {
    let mut text = String::new();
    let mut add = |part: &str| {
        text.push_str(part);
        text.push('\u{1f}');
    };
    add(&fold(&record.title));
    for author in &record.authors {
        add(&fold(&author.display()));
    }
    add(&record.authors_truncated.to_string());
    add(&record.year.map(|y| y.to_string()).unwrap_or_default());
    add(&fold(record.venue.as_deref().unwrap_or("")));
    add(&fold(record.volume.as_deref().unwrap_or("")));
    add(&fold(record.issue.as_deref().unwrap_or("")));
    add(&fold(record.pages.as_deref().unwrap_or("")));
    add(&record.doi.as_deref().map(normalize_doi).unwrap_or_default());
    add(&fold(record.arxiv_id.as_deref().unwrap_or("")));
    add(&fold(record.pmid.as_deref().unwrap_or("")));
    add(&fold(record.item_type.as_deref().unwrap_or("")));
    let digest = Sha256::digest(text.as_bytes());
    digest[..16].iter().map(|b| format!("{b:02x}")).collect()
}

/// What a service said, as a record for comparison.
pub fn record_from_resolved(meta: &ResolvedMetadata, source: &str) -> Record {
    let authors: Vec<Person> = meta
        .creators
        .iter()
        .filter(|c| c.creator_type == "author")
        .map(|c| Person {
            family: non_empty(c.last_name.clone()),
            given: non_empty(c.first_name.clone()),
            literal: non_empty(c.literal_name.clone()),
        })
        .filter(|p| p.family.is_some() || p.given.is_some() || p.literal.is_some())
        .collect();
    Record {
        title: meta.title.trim().to_string(),
        authors,
        authors_truncated: false,
        year: extract_year_int(meta.date.as_deref(), None),
        venue: non_empty(meta.publication_title.clone()),
        volume: non_empty(meta.volume.clone()),
        issue: non_empty(meta.issue.clone()),
        pages: non_empty(meta.pages.clone()),
        doi: non_empty(meta.doi.clone()),
        arxiv_id: non_empty(meta.arxiv_id.clone()),
        pmid: non_empty(meta.pmid.clone()),
        issns: meta.issns.clone(),
        item_type: non_empty(Some(meta.item_type.clone())),
        source: source.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn base() -> Record {
        Record {
            title: "Sleep and memory".into(),
            authors: vec![Person {
                family: Some("Walker".into()),
                given: Some("M".into()),
                literal: None,
            }],
            year: Some(2019),
            venue: Some("Nature".into()),
            ..Record::default()
        }
    }

    #[test]
    fn the_fingerprint_ignores_case_and_punctuation_but_not_a_changed_word() {
        let a = base();
        let mut b = base();
        b.title = "SLEEP, and memory!".into();
        assert_eq!(fingerprint(&a), fingerprint(&b));
        b.title = "Sleep and learning".into();
        assert_ne!(fingerprint(&a), fingerprint(&b));
        let mut c = base();
        c.year = Some(2018);
        assert_ne!(fingerprint(&a), fingerprint(&c));
        let mut d = base();
        d.doi = Some("10.1/x".into());
        assert_ne!(fingerprint(&a), fingerprint(&d));
        assert_eq!(fingerprint(&a).len(), 32);
    }
}
