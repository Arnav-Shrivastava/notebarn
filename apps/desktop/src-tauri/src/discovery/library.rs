// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Whether a work OpenAlex lists is already in the library.
//!
//! The rules, in order: the DOI, then OpenAlex's own id (kept on papers that were added from
//! OpenAlex), then the normalised title. The title rule is the one `cited::compare` uses: the
//! whole title must be equal after case, accents and punctuation are set aside, and a short title
//! never matches by itself. A title that differs by a word is a different paper.

use std::collections::HashMap;

use rusqlite::{params, Connection};
use serde::Serialize;
use ts_rs::TS;

use super::types::DiscoveryWork;
use crate::cited::SHORTEST_MATCHED_TITLE;
use crate::db::duplicates::normalize_title;
use crate::error::AppError;
use crate::identifiers::normalize_identifier;

/// Which rule found the paper, so the badge can say why.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(rename = "LibraryMatchBy")]
pub enum MatchedBy {
    Doi,
    OpenAlexId,
    Title,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "LibraryMatch")]
pub struct Match {
    pub reference_id: String,
    pub by: MatchedBy,
}

/// The identifiers of every paper in a workspace, read once so a long list is not a long series of
/// queries.
#[derive(Debug, Default)]
pub struct LibraryIndex {
    dois: HashMap<String, String>,
    openalex: HashMap<String, String>,
    titles: HashMap<String, String>,
}

impl LibraryIndex {
    pub fn load(conn: &Connection, workspace_id: &str) -> Result<Self, AppError> {
        let mut statement = conn.prepare(
            "SELECT id, title, doi, \
             CASE WHEN json_valid(extra_fields) THEN json_extract(extra_fields, '$.openalexId') END \
             FROM reference WHERE workspace_id = ?1 AND deleted_at IS NULL",
        )?;
        let rows = statement.query_map(params![workspace_id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, Option<String>>(2)?,
                r.get::<_, Option<String>>(3)?,
            ))
        })?;
        let mut index = Self::default();
        for row in rows {
            let (id, title, doi, openalex) = row?;
            if let Some(doi) = doi
                .map(|d| normalize_identifier("doi", &d))
                .filter(|d| !d.is_empty())
            {
                index.dois.entry(doi).or_insert_with(|| id.clone());
            }
            if let Some(openalex) = openalex.filter(|o| !o.is_empty()) {
                index.openalex.entry(openalex).or_insert_with(|| id.clone());
            }
            let title = normalize_title(&title);
            if title.len() >= SHORTEST_MATCHED_TITLE {
                index.titles.entry(title).or_insert(id);
            }
        }
        Ok(index)
    }

    pub fn find(&self, work: &DiscoveryWork) -> Option<Match> {
        let found = |reference_id: &String, by| Match {
            reference_id: reference_id.clone(),
            by,
        };
        if let Some(id) = work.doi.as_ref().and_then(|d| self.dois.get(d)) {
            return Some(found(id, MatchedBy::Doi));
        }
        if let Some(id) = self.openalex.get(&work.openalex_id) {
            return Some(found(id, MatchedBy::OpenAlexId));
        }
        let title = normalize_title(&work.title);
        if title.len() >= SHORTEST_MATCHED_TITLE {
            if let Some(id) = self.titles.get(&title) {
                return Some(found(id, MatchedBy::Title));
            }
        }
        None
    }

    /// True when the library holds a paper that was added under this OpenAlex id.
    pub fn holds_openalex_id(&self, openalex_id: &str) -> bool {
        self.openalex.contains_key(openalex_id)
    }

    /// True when the library holds the work by any rule.
    pub fn has(&self, work: &DiscoveryWork) -> bool {
        self.find(work).is_some()
    }
}
