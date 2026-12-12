// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! One check of one follow: a single request for the newest papers since the last check.

use std::collections::HashSet;

use chrono::{DateTime, Months, NaiveDate, Utc};
use serde_json::Value;

use super::store::NewItem;
use super::types::{Follow, FollowKind};
use super::{BASELINE_MONTHS, MAX_NEW_PER_CHECK};
use crate::discovery::library::LibraryIndex;
use crate::discovery::{abstract_snippet, parse_work, Discovery, DiscoveryError, HOST, SELECT};

const SNIPPET_CHARS: usize = 500;
const PAGE: usize = 25;

/// The date a check looks back to: the day of the last good check, or, the first time, a year ago.
pub fn from_date(follow: &Follow, now: DateTime<Utc>) -> NaiveDate {
    let last = follow
        .last_checked_at
        .as_deref()
        .and_then(|t| DateTime::parse_from_rfc3339(t).ok())
        .map(|t| t.with_timezone(&Utc).date_naive());
    let start = last.unwrap_or_else(|| {
        now.date_naive()
            .checked_sub_months(Months::new(BASELINE_MONTHS))
            .unwrap_or(NaiveDate::MIN)
    });
    match follow
        .filters
        .year_from
        .and_then(|y| NaiveDate::from_ymd_opt(y, 1, 1))
    {
        Some(floor) => start.max(floor),
        None => start,
    }
}

fn encode(text: &str) -> String {
    url::form_urlencoded::byte_serialize(text.as_bytes()).collect()
}

/// The address of the one request. Only the id (or the words), the date and the filters are in it.
pub fn url_for(follow: &Follow, from: NaiveDate) -> String {
    let mut filters = Vec::new();
    match follow.kind {
        FollowKind::Author => filters.push(format!(
            "authorships.author.id:{}",
            follow.openalex_id.as_deref().unwrap_or_default()
        )),
        FollowKind::Topic => filters.push(format!(
            "topics.id:{}",
            follow.openalex_id.as_deref().unwrap_or_default()
        )),
        FollowKind::Seed => filters.push(format!(
            "cites:{}",
            follow.openalex_id.as_deref().unwrap_or_default()
        )),
        FollowKind::Search => {}
    }
    filters.push(format!("from_publication_date:{from}"));
    if let Some(year) = follow.filters.year_to {
        filters.push(format!("to_publication_date:{year}-12-31"));
    }
    if let Some(kind) = follow.filters.work_type.as_deref() {
        filters.push(format!("type:{kind}"));
    }
    let search = match (follow.kind, follow.query_text.as_deref()) {
        (FollowKind::Search, Some(words)) => format!("search={}&", encode(words)),
        _ => String::new(),
    };
    format!(
        "https://{HOST}/works?{search}filter={}&sort=publication_date:desc&per_page={PAGE}&select={SELECT},abstract_inverted_index",
        filters.join(",")
    )
}

/// What a check found.
pub struct Found {
    /// New papers, newest first, at most [`MAX_NEW_PER_CHECK`].
    pub items: Vec<NewItem>,
    /// How many papers OpenAlex listed that were not already known or in the library, before the
    /// cap.
    pub unseen: u32,
    /// The first check of this follow.
    pub baseline: bool,
}

/// Asks OpenAlex once and keeps the papers that are neither already in the feed for this follow
/// nor in the library.
pub async fn check(
    discovery: &Discovery<'_>,
    follow: &Follow,
    library: &LibraryIndex,
    known: &HashSet<String>,
) -> Result<Found, DiscoveryError> {
    let url = url_for(follow, from_date(follow, discovery.now));
    let body = discovery.fetch_fresh(&url).await?;
    let body: Value = serde_json::from_str(&body).map_err(|_| DiscoveryError::BadReply)?;
    let results = body
        .get("results")
        .and_then(Value::as_array)
        .ok_or(DiscoveryError::BadReply)?;
    let mut items = Vec::new();
    let mut unseen = 0;
    for entry in results {
        let Some(work) = parse_work(entry) else {
            continue;
        };
        if known.contains(&work.openalex_id) || library.has(&work) {
            continue;
        }
        unseen += 1;
        if items.len() < MAX_NEW_PER_CHECK {
            items.push(NewItem {
                abstract_snippet: abstract_snippet(entry, SNIPPET_CHARS),
                work,
            });
        }
    }
    Ok(Found {
        items,
        unseen,
        baseline: follow.last_checked_at.is_none(),
    })
}
