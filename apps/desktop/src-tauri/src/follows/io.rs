// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Follows in a small file, so a person moving computers keeps them. The file holds what is
//! followed and nothing found: no feed, no library.

use serde::{Deserialize, Serialize};

use super::store;
use super::types::{Filters, Follow, FollowError, FollowKind, NewFollow};
use crate::db::Db;

const FORMAT: &str = "notebarn-follows";
const VERSION: u32 = 1;
/// A file larger than this is not a list of follows.
const MAX_BYTES: u64 = 1_000_000;
const MAX_FOLLOWS: usize = 500;

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct File {
    format: String,
    version: u32,
    follows: Vec<Entry>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Entry {
    kind: FollowKind,
    label: String,
    #[serde(default)]
    openalex_id: Option<String>,
    #[serde(default)]
    query_text: Option<String>,
    #[serde(default)]
    filters: Filters,
    #[serde(default = "yes")]
    enabled: bool,
    #[serde(default = "day")]
    interval_hours: u32,
}

fn yes() -> bool {
    true
}
fn day() -> u32 {
    super::MIN_INTERVAL_HOURS
}

pub fn export(follows: &[Follow]) -> String {
    let file = File {
        format: FORMAT.to_string(),
        version: VERSION,
        follows: follows
            .iter()
            .map(|f| Entry {
                kind: f.kind,
                label: f.label.clone(),
                openalex_id: f.openalex_id.clone(),
                query_text: f.query_text.clone(),
                filters: f.filters.clone(),
                enabled: f.enabled,
                interval_hours: f.interval_hours,
            })
            .collect(),
    };
    serde_json::to_string_pretty(&file).unwrap_or_default()
}

/// What an import did.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "FollowImportResult")]
pub struct Imported {
    pub added: u32,
    /// Already followed, so not added twice.
    pub already_followed: u32,
    /// Entries Notebarn could not read, left out.
    pub skipped: u32,
}

pub fn import(db: &Db, workspace_id: &str, text: &str) -> Result<Imported, FollowError> {
    if text.len() as u64 > MAX_BYTES {
        return Err(FollowError::BadFile);
    }
    let file: File = serde_json::from_str(text).map_err(|_| FollowError::BadFile)?;
    if file.format != FORMAT || file.version != VERSION || file.follows.len() > MAX_FOLLOWS {
        return Err(FollowError::BadFile);
    }
    let before = store::list(db, workspace_id)?.len();
    let total = u32::try_from(file.follows.len()).unwrap_or(u32::MAX);
    let mut result = Imported {
        added: 0,
        already_followed: 0,
        skipped: 0,
    };
    for entry in file.follows {
        let made = store::create(
            db,
            &NewFollow {
                workspace_id: workspace_id.to_string(),
                kind: entry.kind,
                label: entry.label,
                openalex_id: entry.openalex_id,
                query_text: entry.query_text,
                filters: entry.filters,
            },
        );
        match made {
            Ok(follow) => {
                if !entry.enabled {
                    store::set_enabled(db, &follow.id, false)?;
                }
                if entry.interval_hours > super::MIN_INTERVAL_HOURS {
                    store::set_interval(db, &follow.id, entry.interval_hours)?;
                }
            }
            Err(_) => result.skipped += 1,
        }
    }
    let after = store::list(db, workspace_id)?.len();
    result.added = u32::try_from(after.saturating_sub(before)).unwrap_or(u32::MAX);
    result.already_followed = total.saturating_sub(result.added + result.skipped);
    Ok(result)
}
