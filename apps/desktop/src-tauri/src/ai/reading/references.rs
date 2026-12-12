// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The AI route to "what this paper cites that I don't have": the model reads the pages that hold
//! the paper's own reference list and writes each entry as data. It is used only when OpenAlex has
//! no list for the paper (no DOI, or no data), and only through the gateway and the preview.
//!
//! What the model writes is unchecked: it is what the model read. The entries are compared with the
//! library by DOI and title like any other list (`cited::compare`), and an entry added from here is
//! marked in the library as taken from the paper's own list.

use serde_json::{json, Value};

use super::pages::{self, PageLen, PER_PAGE_OVERHEAD};
use super::types::{ListedReference, ReadingOutcome};
use super::{load_pages, scope_of, start};
use crate::ai::chat::ChatContext;
use crate::ai::exclusion::EntityKind;
use crate::ai::features::{REFERENCES, REFERENCE_TAIL_PAGES};
use crate::ai::gateway::AiGateway;
use crate::ai::prompts::{self, Task};
use crate::ai::{AiError, AiResult};
use crate::db::Db;
use crate::identifiers::normalize_identifier;

/// The most entries kept from one paper.
const MAX_ENTRIES: usize = 300;
/// The longest title or author list kept, in characters.
const MAX_TITLE_CHARS: usize = 300;
const MAX_AUTHORS: usize = 12;

/// The schema the model must follow. Strict: every key is required and nothing else is allowed.
pub fn schema() -> Value {
    json!({
        "type": "object",
        "additionalProperties": false,
        "properties": {
            "entries": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": false,
                    "properties": {
                        "title": { "type": "string" },
                        "authors": { "type": "array", "items": { "type": "string" } },
                        "year": { "type": ["integer", "null"] },
                        "doi": { "type": ["string", "null"] }
                    },
                    "required": ["title", "authors", "year", "doi"]
                }
            }
        },
        "required": ["entries"]
    })
}

/// Reads the reference list of one file. The pages are the last few of the file, from the one with
/// a "References" heading on, as many as fit.
pub async fn extract(
    gateway: &AiGateway,
    db: &Db,
    workspace_id: &str,
    attachment_id: &str,
) -> Result<ReadingOutcome, AiError> {
    gateway.check_available(workspace_id)?;
    let file = db
        .with_reader(|conn| pages::file(conn, attachment_id))?
        .filter(|f| f.workspace_id == workspace_id)
        .ok_or(AiError::SourceMissing)?;
    if file.pages.is_empty() {
        return Err(AiError::Invalid(
            "There is no text to read yet. If this is a scan, wait for Notebarn to finish reading its pages (Settings, Search)."
                .to_string(),
        ));
    }
    let tail = db.with_reader(|conn| {
        pages::reference_pages(conn, attachment_id, &file.pages, REFERENCE_TAIL_PAGES)
    })?;

    // As many of those pages as fit, from the start of the list.
    let budget = REFERENCES.max_input_bytes.saturating_sub(
        prompts::references_system(&"0".repeat(32)).len() + schema().to_string().len() + 800,
    );
    let mut room = budget;
    let mut chosen: Vec<PageLen> = Vec::new();
    for page in tail {
        let cost = page.chars + PER_PAGE_OVERHEAD;
        if cost > room {
            break;
        }
        room -= cost;
        chosen.push(page);
    }
    if chosen.is_empty() {
        return Err(AiError::Invalid(
            "The pages that hold the reference list are too long to send in one request."
                .to_string(),
        ));
    }
    let found = load_pages(
        db,
        attachment_id,
        file.reference_id.as_deref(),
        &chosen,
        budget,
    )?;
    let first = chosen.first().map_or(0, |p| p.number);
    let last = chosen.last().map_or(0, |p| p.number);
    let started = start(
        gateway,
        &REFERENCES,
        workspace_id,
        Some((EntityKind::Attachment, attachment_id.to_string())),
        Task::References,
        None,
        scope_of(file.reference_id.as_deref()),
        format!("The paper's own list of references, from pages {first} to {last}."),
        format!("Write each entry of the reference list on pages {first} to {last}"),
        found,
    )
    .await?;
    super::outcome(db, started, 0, 1)
}

/// What the model wrote, cleaned. An entry without a title is dropped, a year outside what a paper
/// can have is ignored, and a DOI that is not shaped like one is ignored: the entry stays without
/// it, so a made-up DOI never reaches a lookup or the library.
pub(super) fn entries(
    context: &ChatContext,
    sent: &[usize],
    parsed: &Value,
    result: AiResult,
) -> Result<ReadingOutcome, AiError> {
    let raw = parsed
        .get("entries")
        .and_then(Value::as_array)
        .ok_or(AiError::BadOutput)?;
    let mut entries: Vec<ListedReference> = Vec::new();
    for entry in raw {
        let Some(title) = entry
            .get("title")
            .and_then(Value::as_str)
            .map(|t| t.split_whitespace().collect::<Vec<_>>().join(" "))
            .filter(|t| !t.is_empty())
        else {
            continue;
        };
        let title: String = title.chars().take(MAX_TITLE_CHARS).collect();
        let authors = entry
            .get("authors")
            .and_then(Value::as_array)
            .map(|list| {
                list.iter()
                    .filter_map(Value::as_str)
                    .map(|a| a.split_whitespace().collect::<Vec<_>>().join(" "))
                    .filter(|a| !a.is_empty())
                    .take(MAX_AUTHORS)
                    .collect()
            })
            .unwrap_or_default();
        let year = entry
            .get("year")
            .and_then(Value::as_i64)
            .filter(|y| (1400..=2100).contains(y))
            .and_then(|y| i32::try_from(y).ok());
        let doi = entry
            .get("doi")
            .and_then(Value::as_str)
            .map(|d| normalize_identifier("doi", d))
            .filter(|d| looks_like_doi(d));
        let listed = ListedReference {
            title,
            authors,
            year,
            doi,
        };
        if !entries.contains(&listed) && entries.len() < MAX_ENTRIES {
            entries.push(listed);
        }
    }
    let numbers: Vec<u32> = context
        .found
        .iter()
        .enumerate()
        .filter(|(i, _)| sent.contains(i))
        .filter_map(|(_, p)| p.page_number)
        .filter_map(|n| u32::try_from(n).ok())
        .collect();
    Ok(ReadingOutcome::Entries {
        entries,
        first_page: numbers.iter().copied().min().unwrap_or(0),
        last_page: numbers.iter().copied().max().unwrap_or(0),
        model: result.model,
    })
}

fn looks_like_doi(doi: &str) -> bool {
    doi.starts_with("10.")
        && doi.len() <= 200
        && doi
            .split_once('/')
            .is_some_and(|(prefix, suffix)| prefix.len() >= 6 && !suffix.is_empty())
        && !doi.contains(char::is_whitespace)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn doi_shapes() {
        assert!(looks_like_doi("10.1234/abc.def"));
        assert!(looks_like_doi("10.48550/arxiv.2101.00001"));
        assert!(!looks_like_doi("doi unknown"));
        assert!(!looks_like_doi("10.12/x"));
        assert!(!looks_like_doi("10.1234/"));
        assert!(!looks_like_doi("10.1234/a b"));
    }
}
