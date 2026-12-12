// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The candidates database: an ordinary database a run fills with proposals, and the two things a
//! person does with them, "Add to library" and "Dismiss".
//!
//! Nothing here touches the library except `add`, which only runs when the person asks. A run
//! writes rows in whole batches (see `job.rs`); the person sorts, filters and edits them like any
//! other table.

use std::collections::HashMap;

use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Map, Value};

use super::answer::Ranked;
use super::types::{AddOutcome, AddedCandidate};
use crate::ai::matrix::provenance::{self, NewProvenance};
use crate::ai::safety;
use crate::cited;
use crate::db::databases::{self, fetch_database, insert_property, NODE_ID};
use crate::db::property_types::{self, PropertyKind};
use crate::db::Db;
use crate::error::AppError;
use crate::models::{
    generate_hlc, generate_uuidv7, now_rfc3339, AddCreatorInput, CreateItemInput, UpdateRowInput,
};
use crate::resolvers::search::Candidate;
use crate::resolvers::transport::Transport;

/// The columns of a candidates database, in order.
pub const TITLE: &str = "Title";
pub const AUTHORS: &str = "Authors";
pub const YEAR: &str = "Year";
pub const VENUE: &str = "Venue";
pub const DOI: &str = "DOI";
pub const SOURCE: &str = "Source";
pub const WHY: &str = "Why suggested";
pub const STATUS: &str = "Status";
pub const IN_LIBRARY: &str = "In library";

pub const PROPOSED: &str = "proposed";
pub const ADDED: &str = "added";
pub const DISMISSED: &str = "dismissed";

/// The longest database name, in characters.
const NAME_CHARS: usize = 70;

fn status_options() -> String {
    json!({"options": [
        {"id": PROPOSED, "name": "Proposed", "color": "blue", "group": "todo"},
        {"id": ADDED, "name": "Added", "color": "green", "group": "done"},
        {"id": DISMISSED, "name": "Dismissed", "color": "gray", "group": "done"},
    ]})
    .to_string()
}

/// "Candidates: <the request>", cut to a readable length.
pub fn database_name(prompt: &str) -> String {
    let words: String = prompt.split_whitespace().collect::<Vec<_>>().join(" ");
    let short: String = words.chars().take(NAME_CHARS).collect();
    if words.chars().count() > NAME_CHARS {
        format!("Candidates: {short}…")
    } else {
        format!("Candidates: {short}")
    }
}

/// Makes the candidates database of a run, with its columns and a table view.
pub fn create_database(db: &Db, workspace_id: &str, prompt: &str) -> Result<String, AppError> {
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let id = generate_uuidv7();
        let now = now_rfc3339();
        tx.execute(
            "INSERT INTO database (id, workspace_id, name, description, icon, created_at, \
             updated_at, hlc) VALUES (?1, ?2, ?3, ?4, 'search', ?5, ?5, ?6)",
            params![
                id,
                workspace_id,
                database_name(prompt),
                "Papers an AI search proposed. Nothing here is in your library until you add it.",
                now,
                generate_hlc(NODE_ID)
            ],
        )?;
        let database = fetch_database(&tx, &id)?;
        let title = insert_property(
            &tx,
            &database,
            TITLE,
            PropertyKind::Title,
            None,
            false,
            None,
        )?;
        for (name, kind, config) in [
            (AUTHORS, PropertyKind::Text, None),
            (YEAR, PropertyKind::Number, None),
            (VENUE, PropertyKind::Text, None),
            (DOI, PropertyKind::Doi, None),
            (SOURCE, PropertyKind::Url, None),
            (WHY, PropertyKind::Text, None),
            (STATUS, PropertyKind::Status, Some(status_options())),
            (IN_LIBRARY, PropertyKind::Checkbox, None),
        ] {
            let config = property_types::normalize_config(kind, config.as_deref())?;
            insert_property(&tx, &database, name, kind, config, false, None)?;
        }
        tx.execute(
            "INSERT INTO view (id, workspace_id, database_id, name, view_type, sort_query, \
             position, created_at, updated_at, hlc) \
             VALUES (?1, ?2, ?3, 'Candidates', 'table', ?4, 1.0, ?5, ?5, ?6)",
            params![
                generate_uuidv7(),
                workspace_id,
                id,
                json!([{ "propertyId": title.id, "direction": "asc" }]).to_string(),
                now,
                generate_hlc(NODE_ID)
            ],
        )?;
        tx.commit()?;
        Ok(id)
    })
}

/// A column of the database: its id, kind and settings.
struct Column {
    id: String,
    config: Option<String>,
}

fn columns(conn: &Connection, database_id: &str) -> Result<HashMap<String, Column>, AppError> {
    let mut statement = conn.prepare(
        "SELECT id, name, property_type, config FROM property \
         WHERE database_id = ?1 AND deleted_at IS NULL",
    )?;
    let rows = statement.query_map(params![database_id], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, Option<String>>(3)?,
        ))
    })?;
    let mut found = HashMap::new();
    for row in rows {
        let (id, name, _kind, config) = row?;
        found.insert(name, Column { id, config });
    }
    Ok(found)
}

fn column<'a>(columns: &'a HashMap<String, Column>, name: &str) -> Result<&'a Column, AppError> {
    columns
        .get(name)
        .ok_or_else(|| AppError::Validation(format!("This table has no \"{name}\" column.")))
}

/// What a row of the candidates database holds, read back.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StagedRow {
    pub row_id: String,
    pub title: String,
    pub authors: Vec<String>,
    pub year: Option<i32>,
    pub venue: Option<String>,
    pub doi: Option<String>,
    pub status: String,
    pub in_library: bool,
}

/// Puts one ranked batch in the database inside the caller's transaction. Each candidate the
/// library already has is marked. The reason is marked as AI-generated, like any AI-filled cell.
/// Returns how many rows were added.
pub fn stage_batch(
    conn: &Connection,
    workspace_id: &str,
    database_id: &str,
    batch: &[(Candidate, Ranked)],
    model: &str,
) -> Result<u32, AppError> {
    let columns = columns(conn, database_id)?;
    let (title, authors, year, venue, doi, source, why, status, in_library) = (
        column(&columns, TITLE)?,
        column(&columns, AUTHORS)?,
        column(&columns, YEAR)?,
        column(&columns, VENUE)?,
        column(&columns, DOI)?,
        column(&columns, SOURCE)?,
        column(&columns, WHY)?,
        column(&columns, STATUS)?,
        column(&columns, IN_LIBRARY)?,
    );
    let mut added = 0;
    for (candidate, ranked) in batch {
        let known = cited::find_existing(conn, workspace_id, &as_cited(candidate))?.is_some();
        let mut cells = Map::new();
        cells.insert(title.id.clone(), Value::String(candidate.title.clone()));
        if !candidate.authors.is_empty() {
            cells.insert(authors.id.clone(), json!(candidate.authors.join(", ")));
        }
        if let Some(y) = candidate.year {
            cells.insert(year.id.clone(), json!(y));
        }
        if let Some(v) = &candidate.venue {
            cells.insert(venue.id.clone(), json!(v));
        }
        if let Some(d) = &candidate.doi {
            // A DOI the database would not accept is left out rather than stored wrong.
            if let Ok(clean) = property_types::normalize_cell(
                PropertyKind::Doi,
                doi.config.as_deref(),
                DOI,
                &json!(d),
            ) {
                cells.insert(doi.id.clone(), clean);
            }
        }
        cells.insert(
            source.id.clone(),
            json!(format!("https://openalex.org/{}", candidate.openalex_id)),
        );
        cells.insert(why.id.clone(), json!(ranked.reason));
        cells.insert(status.id.clone(), json!(PROPOSED));
        cells.insert(in_library.id.clone(), json!(known));

        let row_id = generate_uuidv7();
        let now = now_rfc3339();
        conn.execute(
            "INSERT INTO row (id, workspace_id, database_id, values_json, created_at, updated_at, \
             hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6)",
            params![
                row_id,
                workspace_id,
                database_id,
                Value::Object(cells).to_string(),
                now,
                generate_hlc(NODE_ID)
            ],
        )?;
        provenance::record(
            conn,
            &NewProvenance {
                workspace_id,
                row_id: &row_id,
                property_id: &why.id,
                value: &json!(ranked.reason),
                passages: &[],
                model,
                note: Some("Written by AI from the details OpenAlex gave"),
                previous: None,
            },
        )?;
        added += 1;
    }
    Ok(added)
}

fn as_cited(candidate: &Candidate) -> cited::CitedWork {
    cited::CitedWork {
        key: candidate.openalex_id.clone(),
        title: candidate.title.clone(),
        authors: candidate.authors.clone(),
        year: candidate.year,
        doi: candidate.doi.clone(),
        from: cited::CitedFrom::OpenAlex,
    }
}

fn read_row(
    conn: &Connection,
    columns: &HashMap<String, Column>,
    row_id: &str,
    database_id: &str,
) -> Result<Option<StagedRow>, AppError> {
    let stored: Option<String> = conn
        .query_row(
            "SELECT values_json FROM row WHERE id = ?1 AND database_id = ?2 AND deleted_at IS NULL",
            params![row_id, database_id],
            |r| r.get(0),
        )
        .optional()?;
    let Some(stored) = stored else {
        return Ok(None);
    };
    let values: Map<String, Value> = serde_json::from_str(&stored).unwrap_or_default();
    let text = |name: &str| -> Result<Option<String>, AppError> {
        Ok(values
            .get(&column(columns, name)?.id)
            .and_then(Value::as_str)
            .map(str::to_string)
            .filter(|t| !t.trim().is_empty()))
    };
    Ok(Some(StagedRow {
        row_id: row_id.to_string(),
        title: text(TITLE)?.unwrap_or_default(),
        authors: text(AUTHORS)?
            .map(|a| a.split(", ").map(str::to_string).collect())
            .unwrap_or_default(),
        year: values
            .get(&column(columns, YEAR)?.id)
            .and_then(Value::as_i64)
            .and_then(|y| i32::try_from(y).ok()),
        venue: text(VENUE)?,
        doi: text(DOI)?,
        status: text(STATUS)?.unwrap_or_else(|| PROPOSED.to_string()),
        in_library: values
            .get(&column(columns, IN_LIBRARY)?.id)
            .and_then(Value::as_bool)
            .unwrap_or(false),
    }))
}

fn set_cells(
    db: &Db,
    row_id: &str,
    columns: &HashMap<String, Column>,
    status: &str,
    in_library: bool,
) -> Result<(), AppError> {
    let mut values = Map::new();
    values.insert(column(columns, STATUS)?.id.clone(), json!(status));
    values.insert(column(columns, IN_LIBRARY)?.id.clone(), json!(in_library));
    databases::update_row(db, row_id, UpdateRowInput { values })?;
    Ok(())
}

/// Adds the chosen candidates to the library, one at a time, only because the person asked.
///
/// A candidate the library has already (by DOI, then by title) is not added again. One with a DOI
/// goes through the usual add-by-identifier flow, which fills in the details from the scholarly
/// services and, offline, saves it with the lookup queued. One without a DOI is saved with what the
/// row holds.
pub async fn add(
    db: &Db,
    transport: &dyn Transport,
    workspace_id: &str,
    database_id: &str,
    row_ids: &[String],
) -> Result<Vec<AddedCandidate>, AppError> {
    let columns = db.with_reader(|conn| columns(conn, database_id))?;
    let mut results = Vec::with_capacity(row_ids.len());
    for row_id in row_ids {
        let row = db.with_reader(|conn| read_row(conn, &columns, row_id, database_id))?;
        let Some(row) = row else {
            results.push(failed(
                row_id,
                "This candidate is not in the table any more.",
            ));
            continue;
        };
        let work = cited::CitedWork {
            key: row.row_id.clone(),
            title: row.title.clone(),
            authors: row.authors.clone(),
            year: row.year,
            doi: row.doi.clone(),
            from: cited::CitedFrom::OpenAlex,
        };
        let existing = db.with_reader(|conn| cited::find_existing(conn, workspace_id, &work))?;
        if let Some((reference_id, _)) = existing {
            set_cells(db, row_id, &columns, ADDED, true)?;
            results.push(AddedCandidate {
                row_id: row_id.clone(),
                outcome: AddOutcome::AlreadyInLibrary,
                reference_id: Some(reference_id),
                message: Some("Already in your library, so nothing was added.".to_string()),
            });
            continue;
        }
        let made = match &row.doi {
            Some(doi) => {
                crate::queue::add_item_by_identifier(db, workspace_id, doi, None, transport)
                    .await
                    .map(|added| added.item.reference.id)
            }
            None => crate::db::references::create_item(db, item_from(workspace_id, &row))
                .map(|item| item.reference.id),
        };
        match made {
            Ok(reference_id) => {
                set_cells(db, row_id, &columns, ADDED, true)?;
                results.push(AddedCandidate {
                    row_id: row_id.clone(),
                    outcome: AddOutcome::Added,
                    reference_id: Some(reference_id),
                    message: None,
                });
            }
            Err(error) => {
                log::warn!("Adding a candidate failed: {}", safety::kind_of(&error));
                results.push(failed(
                    row_id,
                    "Notebarn could not add this paper. Check the connection and try again.",
                ));
            }
        }
    }
    Ok(results)
}

fn failed(row_id: &str, message: &str) -> AddedCandidate {
    AddedCandidate {
        row_id: row_id.to_string(),
        outcome: AddOutcome::Failed,
        reference_id: None,
        message: Some(message.to_string()),
    }
}

fn item_from(workspace_id: &str, row: &StagedRow) -> CreateItemInput {
    CreateItemInput {
        workspace_id: workspace_id.to_string(),
        item_type: "journalArticle".to_string(),
        title: row.title.clone(),
        abstract_text: None,
        publication_title: row.venue.clone(),
        date: row.year.map(|y| y.to_string()),
        volume: None,
        issue: None,
        pages: None,
        publisher: None,
        language: None,
        doi: row.doi.clone(),
        isbn: None,
        arxiv_id: None,
        pmid: None,
        url: None,
        citation_key: None,
        extra_fields: Some(json!({ "addedFrom": "openalex" }).to_string()),
        status: None,
        creators: Some(
            row.authors
                .iter()
                .enumerate()
                .map(|(i, name)| creator(name, i))
                .collect(),
        ),
        collection_ids: None,
        tags: None,
    }
}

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

/// Marks the chosen candidates "Dismissed". Nothing is deleted; the row stays and can be changed
/// back by editing its status.
pub fn dismiss(db: &Db, database_id: &str, row_ids: &[String]) -> Result<u32, AppError> {
    let columns = db.with_reader(|conn| columns(conn, database_id))?;
    let mut changed = 0;
    for row_id in row_ids {
        let Some(row) = db.with_reader(|conn| read_row(conn, &columns, row_id, database_id))?
        else {
            continue;
        };
        // An added candidate stays added: dismissing it would only hide that it is in the library.
        if row.status == ADDED {
            continue;
        }
        set_cells(db, row_id, &columns, DISMISSED, row.in_library)?;
        changed += 1;
    }
    Ok(changed)
}

/// The staged rows of a database, for the tests and the status line.
pub fn rows(db: &Db, database_id: &str) -> Result<Vec<StagedRow>, AppError> {
    db.with_reader(|conn| {
        let columns = columns(conn, database_id)?;
        let mut statement = conn.prepare(
            "SELECT id FROM row WHERE database_id = ?1 AND deleted_at IS NULL \
             ORDER BY created_at, id",
        )?;
        let ids: Vec<String> = statement
            .query_map(params![database_id], |r| r.get(0))?
            .collect::<Result<_, _>>()?;
        let mut found = Vec::new();
        for id in ids {
            if let Some(row) = read_row(conn, &columns, &id, database_id)? {
                found.push(row);
            }
        }
        Ok(found)
    })
}
