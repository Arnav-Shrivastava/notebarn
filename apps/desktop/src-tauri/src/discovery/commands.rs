// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The commands the interface calls for discovery. A request is made only by a command the person
//! started with a button, after the plan was shown; none of them runs on a timer.

use std::collections::HashMap;

use rusqlite::OptionalExtension;
use serde::{Deserialize, Serialize};
use tauri::State;
use ts_rs::TS;

use super::library::{LibraryIndex, Match};
use super::missing::{self, Report};
use super::plan::{self, Plan, PlanKind};
use super::relations::{self, Direction};
use super::seeds::{self, Expansion, Seed};
use super::types::{CitedBySort, DiscoveryError, DiscoveryWork, WorkList, WorkRef};
use super::Discovery;
use crate::cited::AddCitedResult;
use crate::db::Db;
use crate::error::{AppError, UserSafeError};
use crate::identifiers::normalize_identifier;
use crate::models::BackgroundJob;
use crate::resolvers::credentials;
use crate::resolvers::transport::ReqwestTransport;

impl From<DiscoveryError> for UserSafeError {
    fn from(error: DiscoveryError) -> Self {
        let (code, recoverable, suggestion) = match &error {
            DiscoveryError::Off => (
                "DISCOVERY_OFF",
                true,
                Some("Turn OpenAlex on under Settings, Online lookups."),
            ),
            DiscoveryError::NotKnown => ("DISCOVERY_NOT_KNOWN", false, None),
            DiscoveryError::NoIdentifier => (
                "DISCOVERY_NO_DOI",
                true,
                Some("Add a DOI to this paper, or check it under Check references."),
            ),
            DiscoveryError::DailyLimit { .. } => (
                "DISCOVERY_DAILY_LIMIT",
                true,
                Some("Try again after the free allowance resets. Saved answers stay open."),
            ),
            DiscoveryError::SlowDown { .. } => (
                "DISCOVERY_SLOW_DOWN",
                true,
                Some("Wait a few minutes and try again."),
            ),
            DiscoveryError::Offline => (
                "DISCOVERY_OFFLINE",
                true,
                Some("Check the connection and try again."),
            ),
            DiscoveryError::BadReply => ("DISCOVERY_BAD_REPLY", true, None),
            DiscoveryError::Storage(_) => ("DISCOVERY_STORAGE", true, None),
        };
        Self {
            code: code.to_string(),
            message: error.to_string(),
            recoverable,
            suggestion: suggestion.map(str::to_string),
        }
    }
}

/// A paper to ask about: one of the library's (by its id) or a work found by discovery (by its
/// OpenAlex id).
#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "DiscoveryTarget")]
pub struct Target {
    #[serde(default)]
    #[ts(optional)]
    pub reference_id: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub openalex_id: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(rename = "DiscoverySection")]
pub enum Section {
    Cites,
    CitedBy,
    Related,
}

/// A list with the library's flag for each work in it.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "DiscoveryAnswer")]
pub struct Answer {
    pub list: WorkList,
    /// OpenAlex id to the paper of the library it is.
    pub in_library: HashMap<String, Match>,
}

fn session(db: &Db) -> (crate::resolvers::types::ResolverSettings, ReqwestTransport) {
    let settings = crate::db::settings::get_resolver_settings(db).unwrap_or_default();
    let transport = ReqwestTransport::new(&settings.contact_email, settings.timeout_seconds);
    (settings, transport)
}

pub(crate) fn resolve(
    db: &Db,
    target: &Target,
) -> Result<(WorkRef, Option<String>), DiscoveryError> {
    if let Some(reference_id) = &target.reference_id {
        let row: Option<(String, Option<String>, Option<String>)> = db.with_reader(|conn| {
            Ok(conn
                .query_row(
                    "SELECT workspace_id, doi, \
                     CASE WHEN json_valid(extra_fields) THEN json_extract(extra_fields, '$.openalexId') END \
                     FROM reference WHERE id = ?1 AND deleted_at IS NULL",
                    [reference_id],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .optional()?)
        })?;
        let (workspace_id, doi, openalex) = row.ok_or_else(|| {
            DiscoveryError::Storage("This paper is no longer in the library.".into())
        })?;
        if let Some(doi) = doi
            .map(|d| normalize_identifier("doi", &d))
            .filter(|d| !d.is_empty())
        {
            return Ok((WorkRef::Doi(doi), Some(workspace_id)));
        }
        if let Some(id) = openalex.filter(|o| !o.is_empty()) {
            return Ok((WorkRef::OpenAlexId(id), Some(workspace_id)));
        }
        return Err(DiscoveryError::NoIdentifier);
    }
    match &target.openalex_id {
        Some(id) => Ok((WorkRef::OpenAlexId(id.clone()), None)),
        None => Err(DiscoveryError::NoIdentifier),
    }
}

fn flags(db: &Db, workspace_id: &str, list: &WorkList) -> Result<HashMap<String, Match>, AppError> {
    let index = db.with_reader(|conn| LibraryIndex::load(conn, workspace_id))?;
    Ok(list
        .works
        .iter()
        .filter_map(|w| index.find(w).map(|m| (w.openalex_id.clone(), m)))
        .collect())
}

/// What the plan says a run will send and cost. Nothing is asked.
#[tauri::command]
pub async fn discovery_plan(kind: PlanKind, items: u32) -> Plan {
    plan::plan(
        kind,
        items,
        credentials::read().is_some(),
        chrono::Utc::now(),
    )
}

/// One list of the explorer: what the paper cites, what cites it, or what is related. The person
/// pressed the tab or "Refresh"; this is the only way a list is asked for.
#[tauri::command]
pub async fn discovery_explore(
    db: State<'_, Db>,
    workspace_id: String,
    target: Target,
    section: Section,
    page: Option<u32>,
    sort: Option<CitedBySort>,
    refresh: Option<bool>,
) -> Result<Answer, UserSafeError> {
    let (work, _) = resolve(&db, &target)?;
    let (settings, transport) = session(&db);
    let discovery = Discovery {
        db: &db,
        transport: &transport,
        settings: &settings,
        now: chrono::Utc::now(),
    };
    let refresh = refresh.unwrap_or(false);
    let list = match section {
        Section::Cites => discovery.references_of(&work, refresh).await?,
        Section::Related => discovery.related(&work, refresh).await?,
        Section::CitedBy => {
            discovery
                .cited_by(
                    &work,
                    page.unwrap_or(1),
                    sort.unwrap_or(CitedBySort::MostCited),
                    refresh,
                )
                .await?
        }
    };
    let in_library = flags(&db, &workspace_id, &list)?;
    Ok(Answer { list, in_library })
}

/// Adds a work found by discovery, and writes how it relates to the paper it was found from.
#[tauri::command]
pub async fn discovery_add_work(
    db: State<'_, Db>,
    workspace_id: String,
    seed_reference_id: Option<String>,
    direction: Direction,
    work: DiscoveryWork,
) -> Result<AddCitedResult, UserSafeError> {
    relations::add_discovered(
        &db,
        &workspace_id,
        seed_reference_id.as_deref(),
        direction,
        &work,
    )
    .map_err(Into::into)
}

/// "Find related to these": the works connected to the most of up to 30 chosen papers.
#[tauri::command]
pub async fn discovery_find_related(
    db: State<'_, Db>,
    workspace_id: String,
    reference_ids: Vec<String>,
    refresh: Option<bool>,
) -> Result<Expansion, UserSafeError> {
    let mut seeds_in = Vec::new();
    let mut without_doi = 0;
    for id in reference_ids.iter().take(seeds::MAX_SEEDS) {
        match resolve(
            &db,
            &Target {
                reference_id: Some(id.clone()),
                openalex_id: None,
            },
        ) {
            Ok((WorkRef::Doi(doi), _)) => seeds_in.push(Seed {
                reference_id: id.clone(),
                doi,
            }),
            _ => without_doi += 1,
        }
    }
    let (settings, transport) = session(&db);
    let library = db.with_reader(|conn| LibraryIndex::load(conn, &workspace_id))?;
    let dismissed = db.with_reader(|conn| seeds::dismissed(conn, &workspace_id))?;
    let discovery = Discovery {
        db: &db,
        transport: &transport,
        settings: &settings,
        now: chrono::Utc::now(),
    };
    let mut expansion = seeds::find_related(
        &discovery,
        &seeds_in,
        &library,
        &dismissed,
        refresh.unwrap_or(false),
    )
    .await?;
    expansion.seeds_without_doi = without_doi;
    Ok(expansion)
}

#[tauri::command]
pub async fn discovery_dismiss_candidate(
    db: State<'_, Db>,
    workspace_id: String,
    openalex_id: String,
) -> Result<String, UserSafeError> {
    db.with_writer(|conn| seeds::dismiss(conn, &workspace_id, &openalex_id))
        .map_err(Into::into)
}

#[tauri::command]
pub async fn discovery_undo_dismiss(
    db: State<'_, Db>,
    dismissal_id: String,
) -> Result<(), UserSafeError> {
    db.with_writer(|conn| crate::integrity::store::undo_dismissal(conn, &dismissal_id))
        .map_err(Into::into)
}

/// Queues "Missing from my library" after the person confirmed the plan.
#[tauri::command]
pub async fn discovery_start_missing(
    db: State<'_, Db>,
    workspace_id: String,
    collection_id: Option<String>,
    threshold: Option<u32>,
) -> Result<BackgroundJob, UserSafeError> {
    missing::enqueue(
        &db,
        &workspace_id,
        collection_id.as_deref(),
        threshold.unwrap_or(missing::DEFAULT_THRESHOLD),
    )
    .map_err(Into::into)
}

/// The last run of "Missing from my library" with its date, or none. No request is made.
#[tauri::command]
pub async fn discovery_missing_report(
    db: State<'_, Db>,
    workspace_id: String,
    collection_id: Option<String>,
) -> Result<Option<Report>, UserSafeError> {
    missing::load(&db, &workspace_id, collection_id.as_deref()).map_err(Into::into)
}
