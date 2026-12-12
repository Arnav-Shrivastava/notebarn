// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Adding a work found by discovery, and remembering how it relates to the paper it was found
//! from.
//!
//! Only this writes `cites` and `cited-by` rows in `reference_relation`. The paper it was found
//! from is never changed: a relation is a row of its own.

use rusqlite::params;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::types::DiscoveryWork;
use crate::cited::{self, AddCitedResult, AddStatus, CitedFrom, CitedWork};
use crate::db::Db;
use crate::error::AppError;
use crate::models::{generate_hlc, generate_uuidv7, now_rfc3339};

/// How the added work relates to the paper it was found from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(rename = "DiscoveryDirection")]
pub enum Direction {
    /// The paper cites it (it came from the paper's reference list).
    CitedByPaper,
    /// It cites the paper (it came from the list of citing works).
    CitesPaper,
    /// It was suggested as related, or found by a seed expansion: no relation is written.
    Unrelated,
}

pub fn cited_work_of(work: &DiscoveryWork) -> CitedWork {
    CitedWork {
        key: format!("https://openalex.org/{}", work.openalex_id),
        title: work.title.clone(),
        authors: work.authors.iter().map(|a| a.name.clone()).collect(),
        year: work.year,
        doi: work.doi.clone(),
        from: CitedFrom::OpenAlex,
    }
}

/// Adds the work unless the library already has it, and, if it was added, writes the relation to
/// the paper it was found from. A work the library already holds is not touched.
pub fn add_discovered(
    db: &Db,
    workspace_id: &str,
    seed_reference_id: Option<&str>,
    direction: Direction,
    work: &DiscoveryWork,
) -> Result<AddCitedResult, AppError> {
    let result = cited::add(db, workspace_id, &cited_work_of(work))?;
    if result.status == AddStatus::Added {
        if let Some(seed) = seed_reference_id {
            let added = result.reference_id.as_str();
            // (source, target) of the `cites` row, then of the `cited-by` row.
            let pairs = match direction {
                Direction::CitedByPaper => [(seed, added), (added, seed)],
                Direction::CitesPaper => [(added, seed), (seed, added)],
                Direction::Unrelated => return Ok(result),
            };
            db.with_writer(|conn| {
                insert(conn, workspace_id, pairs[0].0, pairs[0].1, "cites")?;
                insert(conn, workspace_id, pairs[1].0, pairs[1].1, "cited-by")
            })?;
        }
    }
    Ok(result)
}

fn insert(
    conn: &rusqlite::Connection,
    workspace_id: &str,
    source: &str,
    target: &str,
    relation: &str,
) -> Result<(), AppError> {
    let now = now_rfc3339();
    conn.execute(
        "INSERT OR IGNORE INTO reference_relation (id, workspace_id, source_reference_id, \
         target_reference_id, relation_type, created_at, updated_at, hlc) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6, ?7)",
        params![
            generate_uuidv7(),
            workspace_id,
            source,
            target,
            relation,
            now,
            generate_hlc("node0")
        ],
    )?;
    Ok(())
}
