// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! "Find related to these": from a few seed papers, the works that connect to the most of them.
//!
//! For each seed (a paper of the library with a DOI) the works it cites and the works that cite it
//! most are fetched with the calls of [`super::Discovery`]. A candidate is ranked by how many seeds
//! it is connected to, so "Cited by 4 of your 7 seeds" is a count, not a score. Works the library
//! already holds, the seeds themselves and works the person dismissed are left out.

use std::collections::{HashMap, HashSet};

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use ts_rs::TS;

use super::library::LibraryIndex;
use super::types::{CitedBySort, DiscoveryError, DiscoveryWork, WorkRef};
use super::Discovery;
use crate::error::AppError;
use crate::integrity::store::insert_dismissal;

/// Seeds are chosen from the library, at most this many at a time.
pub const MAX_SEEDS: usize = 30;

/// The most candidates shown.
pub const TOP: usize = 50;

/// The check kind under which a dismissed candidate is remembered.
pub const DISMISSAL_KIND: &str = "discovery_candidate";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Seed {
    pub reference_id: String,
    pub doi: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "SeedCandidate")]
pub struct Candidate {
    pub work: DiscoveryWork,
    /// How many of the seeds cite it or are cited by it.
    pub seed_count: u32,
    /// The seeds, for "Cited by 4 of your 7 seeds".
    pub seed_reference_ids: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "SeedExpansion")]
pub struct Expansion {
    pub candidates: Vec<Candidate>,
    /// How many seeds were asked about.
    pub seeds_used: u32,
    /// Seeds with no DOI, which OpenAlex cannot be asked about.
    pub seeds_without_doi: u32,
    /// Seeds OpenAlex has no record of.
    pub seeds_unknown: u32,
    /// The oldest of the answers, an RFC 3339 time.
    pub fetched_at: String,
    pub stale: bool,
}

/// Works the person dismissed for this workspace.
pub fn dismissed(conn: &Connection, workspace_id: &str) -> Result<HashSet<String>, AppError> {
    let mut statement = conn.prepare(
        "SELECT subject_id FROM integrity_dismissal \
         WHERE workspace_id = ?1 AND check_kind = ?2 AND deleted_at IS NULL",
    )?;
    let rows = statement.query_map(params![workspace_id, DISMISSAL_KIND], |r| {
        r.get::<_, String>(0)
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Remembers that the person does not want this work suggested again. Returns the dismissal id so
/// it can be undone.
pub fn dismiss(
    conn: &Connection,
    workspace_id: &str,
    openalex_id: &str,
) -> Result<String, AppError> {
    let id = super::short_id(openalex_id).ok_or_else(|| {
        AppError::Validation("This work has no OpenAlex id, so it cannot be dismissed.".into())
    })?;
    let existing: Option<String> = conn
        .query_row(
            "SELECT id FROM integrity_dismissal WHERE workspace_id = ?1 AND check_kind = ?2 \
             AND subject_id = ?3 AND deleted_at IS NULL",
            params![workspace_id, DISMISSAL_KIND, id],
            |r| r.get(0),
        )
        .optional()?;
    if let Some(existing) = existing {
        return Ok(existing);
    }
    insert_dismissal(conn, workspace_id, "reference", &id, DISMISSAL_KIND, &id)
}

pub async fn find_related(
    discovery: &Discovery<'_>,
    seeds: &[Seed],
    library: &LibraryIndex,
    dismissed: &HashSet<String>,
    refresh: bool,
) -> Result<Expansion, DiscoveryError> {
    let mut counts: HashMap<String, (DiscoveryWork, Vec<String>)> = HashMap::new();
    let mut seed_works: HashSet<String> = HashSet::new();
    let mut unknown = 0;
    let mut fetched_at: Option<String> = None;
    let mut stale = false;
    let mut used = 0;
    for seed in seeds.iter().take(MAX_SEEDS) {
        let work = WorkRef::Doi(seed.doi.clone());
        let references = match discovery.references_of(&work, refresh).await {
            Ok(list) => list,
            Err(DiscoveryError::NotKnown) => {
                unknown += 1;
                continue;
            }
            Err(other) => return Err(other),
        };
        let citing = discovery
            .cited_by(&work, 1, CitedBySort::MostCited, refresh)
            .await?;
        used += 1;
        if let Ok(id) = discovery.openalex_id_of(&work).await {
            seed_works.insert(id);
        }
        for list in [&references, &citing] {
            stale |= list.stale;
            fetched_at = Some(match fetched_at {
                Some(old) => old.min(list.fetched_at.clone()),
                None => list.fetched_at.clone(),
            });
        }
        let mut connected: HashSet<String> = HashSet::new();
        for found in references.works.iter().chain(citing.works.iter()) {
            if !connected.insert(found.openalex_id.clone()) {
                continue;
            }
            let entry = counts
                .entry(found.openalex_id.clone())
                .or_insert_with(|| (found.clone(), Vec::new()));
            entry.1.push(seed.reference_id.clone());
        }
    }
    let mut candidates: Vec<Candidate> = counts
        .into_iter()
        .filter(|(id, (work, _))| {
            !seed_works.contains(id) && !dismissed.contains(id) && !library.has(work)
        })
        .map(|(_, (work, seeds))| Candidate {
            work,
            seed_count: u32::try_from(seeds.len()).unwrap_or(u32::MAX),
            seed_reference_ids: seeds,
        })
        .collect();
    candidates.sort_by(|a, b| {
        b.seed_count
            .cmp(&a.seed_count)
            .then(b.work.cited_by_count.cmp(&a.work.cited_by_count))
            .then(a.work.openalex_id.cmp(&b.work.openalex_id))
    });
    candidates.truncate(TOP);
    Ok(Expansion {
        candidates,
        seeds_used: used,
        seeds_without_doi: 0,
        seeds_unknown: unknown,
        fetched_at: fetched_at.unwrap_or_default(),
        stale,
    })
}
