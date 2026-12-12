// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use serde_json::Value;

use super::types::{DiscoveryError, DiscoveryWork, WorkAuthor};
use crate::identifiers::normalize_identifier;

const MAX_TITLE_CHARS: usize = 300;
const MAX_VENUE_CHARS: usize = 200;
const MAX_AUTHOR_CHARS: usize = 80;
const MAX_AUTHORS: usize = 12;

/// Text from OpenAlex made plain and cut to length. Nothing from a public service is kept as it
/// arrived.
fn tidy(text: &str, limit: usize) -> String {
    crate::ai::safety::plain_text(text, limit)
}

/// "https://openalex.org/W123" becomes "W123". Anything that is not such an id gives `None`.
pub fn short_id(raw: &str) -> Option<String> {
    let id = raw.trim().rsplit('/').next()?;
    let mut chars = id.chars();
    let letter = chars.next()?;
    let valid = matches!(letter, 'W' | 'A' | 'T' | 'S' | 'I' | 'C' | 'P')
        && chars.clone().count() > 0
        && chars.all(|c| c.is_ascii_digit());
    valid.then(|| id.to_string())
}

/// One work object. `None` when it has no id or no title (nothing to show).
pub fn parse_work(work: &Value) -> Option<DiscoveryWork> {
    let openalex_id = short_id(work.get("id")?.as_str()?)?;
    let title = tidy(work.get("title")?.as_str()?, MAX_TITLE_CHARS);
    if title.is_empty() {
        return None;
    }
    let authors = work
        .get("authorships")
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .filter_map(|entry| {
                    let name = tidy(
                        entry.pointer("/author/display_name")?.as_str()?,
                        MAX_AUTHOR_CHARS,
                    );
                    if name.is_empty() {
                        return None;
                    }
                    let openalex_id = entry
                        .pointer("/author/id")
                        .and_then(Value::as_str)
                        .and_then(short_id)
                        .filter(|id| id.starts_with('A'));
                    Some(WorkAuthor { name, openalex_id })
                })
                .take(MAX_AUTHORS)
                .collect()
        })
        .unwrap_or_default();
    let venue = work
        .pointer("/primary_location/source/display_name")
        .and_then(Value::as_str)
        .map(|v| tidy(v, MAX_VENUE_CHARS))
        .filter(|v| !v.is_empty());
    let doi = work
        .get("doi")
        .and_then(Value::as_str)
        .map(|d| normalize_identifier("doi", d))
        .filter(|d| !d.is_empty());
    Some(DiscoveryWork {
        openalex_id,
        doi,
        title,
        authors,
        year: work
            .get("publication_year")
            .and_then(Value::as_i64)
            .and_then(|y| i32::try_from(y).ok()),
        venue,
        cited_by_count: work
            .get("cited_by_count")
            .and_then(Value::as_u64)
            .and_then(|n| u32::try_from(n).ok())
            .unwrap_or(0),
    })
}

/// The works of a list answer, and the total OpenAlex says match.
pub fn parse_list(body: &str) -> Result<(Vec<DiscoveryWork>, Option<u32>), DiscoveryError> {
    let body: Value = serde_json::from_str(body).map_err(|_| DiscoveryError::BadReply)?;
    let results = body
        .get("results")
        .and_then(Value::as_array)
        .ok_or(DiscoveryError::BadReply)?;
    let total = body
        .pointer("/meta/count")
        .and_then(Value::as_u64)
        .and_then(|n| u32::try_from(n).ok());
    Ok((results.iter().filter_map(parse_work).collect(), total))
}

/// The ids in a list of OpenAlex ids (`referenced_works`, `related_works`), in order, without
/// repeats.
pub(super) fn ids_of(list: Option<&Value>) -> Vec<String> {
    let mut seen = std::collections::HashSet::new();
    list.and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .filter_map(short_id)
                .filter(|id| seen.insert(id.clone()))
                .collect()
        })
        .unwrap_or_default()
}

/// The start of a work's abstract as plain text, cut at `limit` characters. `None` when OpenAlex
/// has none for it.
pub fn abstract_snippet(work: &Value, limit: usize) -> Option<String> {
    work.get("abstract_inverted_index")
        .and_then(crate::resolvers::providers::openalex::reconstruct_abstract_inverted_index)
        .map(|text| tidy(&text, limit))
        .filter(|text| !text.is_empty())
}
