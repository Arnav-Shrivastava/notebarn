// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! "What this paper cites that I don't have": the references of a paper that are not in the
//! library yet.
//!
//! This half needs no AI, key or account (P-18): it asks OpenAlex for the paper's
//! reference list by its DOI, on the person's action, through the same transport and provider
//! switch as adding a paper by DOI, and compares the list with the library by DOI and then by
//! normalised title. Nothing here is AI. When a paper has no DOI, or OpenAlex has no list for it,
//! the answer says so, and the reading-help panel offers the AI route (`ai::reading::references`),
//! which reads the paper's own reference list behind the usual AI checks and the preview, and hands its entries to
//! [`compare`], so both routes end in the same list and the same "Add to library".

use std::collections::HashSet;
use std::sync::Mutex;

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

use crate::db::duplicates::normalize_title;
use crate::db::Db;
use crate::error::AppError;
use crate::identifiers::normalize_identifier;
use crate::models::{AddCreatorInput, CreateItemInput};
use crate::resolvers::transport::{Transport, TransportError};
use crate::resolvers::types::ResolverSettings;

/// OpenAlex takes at most this many ids in one filter.
const BATCH: usize = 50;

/// A paper cites at most this many works that are looked up. A longer list is cut, and the answer
/// says how many there were.
const MAX_REFERENCES: usize = 400;

/// A title this short is too common to match on by itself.
pub(crate) const SHORTEST_MATCHED_TITLE: usize = 12;

/// Where an entry came from. An entry from the paper's own list was read by AI and is unchecked.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum CitedFrom {
    OpenAlex,
    PaperList,
}

/// One work a paper cites.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CitedWork {
    /// Stable within one answer, so a screen can tell entries apart.
    pub key: String,
    pub title: String,
    pub authors: Vec<String>,
    pub year: Option<i32>,
    pub doi: Option<String>,
    pub from: CitedFrom,
}

/// Why there is no list, or that there is one.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum LookupStatus {
    Found,
    /// The paper has no DOI, so OpenAlex cannot be asked.
    NoDoi,
    /// OpenAlex does not know the paper, or lists no references for it.
    NoOpenAlexData,
    /// The person switched OpenAlex off in Settings.
    OpenAlexOff,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CitedLookup {
    pub status: LookupStatus,
    pub from: Option<CitedFrom>,
    /// How many works the paper cites.
    pub total: u32,
    /// How many of them are already in the library.
    pub in_library: u32,
    /// The ones that are not, in the order the paper lists them.
    pub missing: Vec<CitedWork>,
    /// How many references were left out because the list was longer than the limit.
    pub left_out: u32,
}

impl CitedLookup {
    fn without_list(status: LookupStatus) -> Self {
        Self {
            status,
            from: None,
            total: 0,
            in_library: 0,
            missing: Vec::new(),
            left_out: 0,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum AddStatus {
    Added,
    /// It was already in the library (by DOI or title), so nothing was made.
    AlreadyInLibrary,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AddCitedResult {
    pub status: AddStatus,
    pub reference_id: String,
    pub title: String,
}

fn network_problem() -> AppError {
    AppError::Validation(
        "Notebarn could not reach OpenAlex. Check the connection and try again.".to_string(),
    )
}

/// Asks OpenAlex for what the paper cites and compares it with the library.
pub async fn find(
    db: &Db,
    transport: &dyn Transport,
    settings: &ResolverSettings,
    reference_id: &str,
) -> Result<CitedLookup, AppError> {
    let paper: Option<(String, Option<String>)> = db.with_reader(|conn| {
        Ok(conn
            .query_row(
                "SELECT workspace_id, doi FROM reference WHERE id = ?1 AND deleted_at IS NULL",
                params![reference_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?)
    })?;
    let Some((workspace_id, doi)) = paper else {
        return Err(AppError::NotFound {
            entity: "reference",
            id: reference_id.to_string(),
        });
    };
    let doi = doi
        .map(|d| normalize_identifier("doi", &d))
        .filter(|d| !d.is_empty());
    let Some(doi) = doi else {
        return Ok(CitedLookup::without_list(LookupStatus::NoDoi));
    };
    if !settings.is_enabled("openalex") {
        return Ok(CitedLookup::without_list(LookupStatus::OpenAlexOff));
    }

    let ids = match referenced_ids(transport, &doi).await? {
        Some(ids) if !ids.is_empty() => ids,
        _ => return Ok(CitedLookup::without_list(LookupStatus::NoOpenAlexData)),
    };
    let total = ids.len();
    let looked_up = &ids[..total.min(MAX_REFERENCES)];

    let mut works = Vec::new();
    for batch in looked_up.chunks(BATCH) {
        works.extend(fetch_batch(transport, batch).await?);
    }
    // OpenAlex returns a batch in its own order; the paper's order is the one the person knows.
    works.sort_by_key(|work| {
        looked_up
            .iter()
            .position(|id| work.key.ends_with(id.as_str()))
            .unwrap_or(usize::MAX)
    });

    let mut lookup = db.with_reader(|conn| compare(conn, &workspace_id, works))?;
    lookup.total = u32::try_from(total).unwrap_or(u32::MAX);
    lookup.left_out = u32::try_from(total - looked_up.len()).unwrap_or(0);
    lookup.status = LookupStatus::Found;
    lookup.from = Some(CitedFrom::OpenAlex);
    Ok(lookup)
}

/// The OpenAlex ids ("W123") of the works a paper cites. None when OpenAlex does not know it.
async fn referenced_ids(
    transport: &dyn Transport,
    doi: &str,
) -> Result<Option<Vec<String>>, AppError> {
    let url =
        format!("https://api.openalex.org/works/https://doi.org/{doi}?select=referenced_works");
    let response = match transport
        .fetch("openalex", &url, &[("Accept", "application/json")])
        .await
    {
        Ok(response) => response,
        Err(TransportError::NotFound) => return Ok(None),
        Err(_) => return Err(network_problem()),
    };
    let body: Value = serde_json::from_str(&response.body).map_err(|_| network_problem())?;
    let ids = body
        .get("referenced_works")
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .filter_map(Value::as_str)
                .filter_map(|url| url.rsplit('/').next())
                .map(str::to_string)
                .collect()
        });
    Ok(ids)
}

async fn fetch_batch(
    transport: &dyn Transport,
    ids: &[String],
) -> Result<Vec<CitedWork>, AppError> {
    let url = format!(
        "https://api.openalex.org/works?filter=openalex:{}&per-page={BATCH}&select=id,doi,title,publication_year,authorships",
        ids.join("|")
    );
    let response = transport
        .fetch("openalex", &url, &[("Accept", "application/json")])
        .await
        .map_err(|_| network_problem())?;
    let body: Value = serde_json::from_str(&response.body).map_err(|_| network_problem())?;
    let results = body
        .get("results")
        .and_then(Value::as_array)
        .map_or(&[][..], Vec::as_slice);
    Ok(results.iter().filter_map(parse_work).collect())
}

fn parse_work(work: &Value) -> Option<CitedWork> {
    let id = work.get("id")?.as_str()?;
    let title = work
        .get("title")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|t| !t.is_empty())?;
    let authors = work
        .get("authorships")
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .filter_map(|a| a.pointer("/author/display_name")?.as_str())
                .take(12)
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default();
    Some(CitedWork {
        key: id.to_string(),
        title: title.to_string(),
        authors,
        year: work
            .get("publication_year")
            .and_then(Value::as_i64)
            .and_then(|y| i32::try_from(y).ok()),
        doi: work
            .get("doi")
            .and_then(Value::as_str)
            .map(|d| normalize_identifier("doi", d))
            .filter(|d| !d.is_empty()),
        from: CitedFrom::OpenAlex,
    })
}

/// Splits works into the ones the library has (by DOI, then by normalised title) and the ones it
/// does not. Used for both routes.
pub fn compare(
    conn: &Connection,
    workspace_id: &str,
    works: Vec<CitedWork>,
) -> Result<CitedLookup, AppError> {
    let (dois, titles) = library_keys(conn, workspace_id)?;
    let total = works.len();
    let mut missing = Vec::new();
    for work in works {
        if is_in(&dois, &titles, &work) {
            continue;
        }
        missing.push(work);
    }
    Ok(CitedLookup {
        status: LookupStatus::Found,
        from: missing.first().map(|w| w.from),
        total: u32::try_from(total).unwrap_or(u32::MAX),
        in_library: u32::try_from(total - missing.len()).unwrap_or(0),
        missing,
        left_out: 0,
    })
}

fn library_keys(
    conn: &Connection,
    workspace_id: &str,
) -> Result<(HashSet<String>, HashSet<String>), AppError> {
    let mut statement = conn.prepare(
        "SELECT title, doi FROM reference WHERE workspace_id = ?1 AND deleted_at IS NULL",
    )?;
    let rows = statement.query_map(params![workspace_id], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?))
    })?;
    let mut dois = HashSet::new();
    let mut titles = HashSet::new();
    for row in rows {
        let (title, doi) = row?;
        if let Some(doi) = doi.map(|d| normalize_identifier("doi", &d)) {
            if !doi.is_empty() {
                dois.insert(doi);
            }
        }
        let normalised = normalize_title(&title);
        if normalised.len() >= SHORTEST_MATCHED_TITLE {
            titles.insert(normalised);
        }
    }
    Ok((dois, titles))
}

fn is_in(dois: &HashSet<String>, titles: &HashSet<String>, work: &CitedWork) -> bool {
    if work
        .doi
        .as_deref()
        .is_some_and(|doi| dois.contains(&normalize_identifier("doi", doi)))
    {
        return true;
    }
    let title = normalize_title(&work.title);
    title.len() >= SHORTEST_MATCHED_TITLE && titles.contains(&title)
}

/// One add at a time, so two quick clicks cannot both find the paper missing and make it twice.
static ADD_LOCK: Mutex<()> = Mutex::new(());

/// Adds a cited work to the library, unless it is already there (by DOI or title), in which case
/// nothing is made and the existing paper is named.
pub fn add(db: &Db, workspace_id: &str, work: &CitedWork) -> Result<AddCitedResult, AppError> {
    let title = work.title.trim();
    if title.is_empty() {
        return Err(AppError::Validation(
            "This entry has no title, so it cannot be added.".to_string(),
        ));
    }
    let _guard = ADD_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(existing) = db.with_reader(|conn| find_existing(conn, workspace_id, work))? {
        return Ok(AddCitedResult {
            status: AddStatus::AlreadyInLibrary,
            reference_id: existing.0,
            title: existing.1,
        });
    }
    let provenance = match work.from {
        CitedFrom::OpenAlex => "openalex",
        CitedFrom::PaperList => "paper_reference_list_unchecked",
    };
    let item = crate::db::references::create_item(
        db,
        CreateItemInput {
            workspace_id: workspace_id.to_string(),
            item_type: "journalArticle".to_string(),
            title: title.to_string(),
            abstract_text: None,
            publication_title: None,
            date: work.year.map(|y| y.to_string()),
            volume: None,
            issue: None,
            pages: None,
            publisher: None,
            language: None,
            doi: work.doi.clone(),
            isbn: None,
            arxiv_id: None,
            pmid: None,
            url: None,
            citation_key: None,
            extra_fields: Some(extra_fields(provenance, work)),
            status: None,
            creators: Some(
                work.authors
                    .iter()
                    .enumerate()
                    .map(|(i, name)| creator(name, i))
                    .collect(),
            ),
            collection_ids: None,
            tags: None,
        },
    )?;
    Ok(AddCitedResult {
        status: AddStatus::Added,
        reference_id: item.reference.id,
        title: item.reference.title,
    })
}

/// What is kept about where a paper came from. A paper that came from OpenAlex also keeps its
/// OpenAlex id, so a later list can tell the library has it even when the DOI differs.
fn extra_fields(provenance: &str, work: &CitedWork) -> String {
    let mut fields = serde_json::json!({ "addedFrom": provenance });
    if work.from == CitedFrom::OpenAlex {
        if let Some(id) = crate::discovery::short_id(&work.key) {
            fields["openalexId"] = serde_json::Value::String(id);
        }
    }
    fields.to_string()
}

pub(crate) fn find_existing(
    conn: &Connection,
    workspace_id: &str,
    work: &CitedWork,
) -> Result<Option<(String, String)>, AppError> {
    let wanted_doi = work
        .doi
        .as_deref()
        .map(|d| normalize_identifier("doi", d))
        .filter(|d| !d.is_empty());
    let wanted_title = normalize_title(&work.title);
    let mut statement = conn.prepare(
        "SELECT id, title, doi FROM reference WHERE workspace_id = ?1 AND deleted_at IS NULL",
    )?;
    let rows = statement.query_map(params![workspace_id], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, Option<String>>(2)?,
        ))
    })?;
    let mut by_title = None;
    for row in rows {
        let (id, title, doi) = row?;
        let doi = doi.map(|d| normalize_identifier("doi", &d));
        if wanted_doi.is_some() && doi == wanted_doi {
            return Ok(Some((id, title)));
        }
        if by_title.is_none()
            && wanted_title.len() >= SHORTEST_MATCHED_TITLE
            && normalize_title(&title) == wanted_title
        {
            by_title = Some((id, title));
        }
    }
    Ok(by_title)
}

/// "Ada Lovelace" becomes first name "Ada", last name "Lovelace"; one word is kept whole.
fn creator(name: &str, position: usize) -> AddCreatorInput {
    let name = name.trim();
    let (first_name, last_name, literal_name) = match name.rsplit_once(' ') {
        Some((first, last)) => (
            Some(first.trim().to_string()),
            Some(last.trim().to_string()),
            None,
        ),
        None => (None, None, Some(name.to_string())),
    };
    AddCreatorInput {
        creator_type: "author".to_string(),
        first_name,
        last_name,
        literal_name,
        orcid: None,
        position: i32::try_from(position).ok(),
    }
}

#[cfg(test)]
mod tests;
