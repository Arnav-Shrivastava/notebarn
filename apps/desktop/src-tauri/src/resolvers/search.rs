// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Searching OpenAlex for works (prompt 6.8). Read-only: it asks the public search and DOI
//! endpoints and never changes anything.
//!
//! It goes through the same GET transport as every other resolver (per-host rate limit, timeout,
//! backoff), needs no API key, and is skipped when the person switched OpenAlex off. What it sends
//! is listed in Settings: the search words, to `api.openalex.org`, and the person's own key if they
//! saved one (added by the transport, never put in the address).
//!
//! Everything it returns is somebody else's text. This module only tidies it (whitespace, length);
//! the agent treats it as data and never as instructions.

use serde_json::Value;

use crate::resolvers::providers::openalex::reconstruct_abstract_inverted_index;
use crate::resolvers::transport::{Transport, TransportError};
use crate::resolvers::types::ResolverSettings;

/// The one host a search talks to.
pub const HOST: &str = "api.openalex.org";

/// The fields asked for, so a reply stays small.
const SELECT: &str =
    "id,doi,title,publication_year,authorships,primary_location,abstract_inverted_index";

const MAX_TITLE_CHARS: usize = 300;
const MAX_ABSTRACT_CHARS: usize = 2_000;
const MAX_VENUE_CHARS: usize = 200;
const MAX_AUTHOR_CHARS: usize = 80;
const MAX_AUTHORS: usize = 12;

/// The most results one search may ask for. OpenAlex allows 200; the agent never needs that many.
pub const MAX_PER_PAGE: usize = 25;

/// One work as OpenAlex describes it.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Candidate {
    /// OpenAlex's own id, such as "W2741809807".
    pub openalex_id: String,
    pub title: String,
    pub authors: Vec<String>,
    pub year: Option<i32>,
    pub venue: Option<String>,
    /// Lower case, without the "https://doi.org/" prefix.
    pub doi: Option<String>,
    pub abstract_text: Option<String>,
}

/// Why a search gave nothing. Each says what happened and what to do next.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum SearchError {
    #[error("OpenAlex is switched off in Settings, so Notebarn cannot search it. Turn it on under Metadata sources.")]
    Disabled,
    #[error("OpenAlex has refused more searches for today (its free daily allowance is used up). Try again tomorrow; the candidates found so far are kept.")]
    DailyLimit,
    #[error("Notebarn could not reach OpenAlex. Check the connection and try again.")]
    Network,
    #[error("OpenAlex sent a reply Notebarn could not read. Try again later.")]
    BadReply,
}

fn map_transport(error: &TransportError) -> SearchError {
    match error {
        TransportError::LimitReached { .. } => SearchError::DailyLimit,
        _ => SearchError::Network,
    }
}

/// Searches OpenAlex works by words. At most `per_page` results (and never more than
/// [`MAX_PER_PAGE`]) come back, best match first.
pub async fn search_works(
    transport: &dyn Transport,
    settings: &ResolverSettings,
    query: &str,
    per_page: usize,
) -> Result<Vec<Candidate>, SearchError> {
    if !settings.is_enabled("openalex") {
        return Err(SearchError::Disabled);
    }
    let query = query.trim();
    if query.is_empty() {
        return Ok(Vec::new());
    }
    let url = search_url(query, per_page);
    let response = transport
        .fetch("openalex", &url, &[("Accept", "application/json")])
        .await
        .map_err(|e| map_transport(&e))?;
    parse_results(&response.body)
}

/// The address of a search by words. Only the words and the page size are in it.
pub fn search_url(query: &str, per_page: usize) -> String {
    format!(
        "https://{HOST}/works?search={}&per-page={}&select={SELECT}",
        encode(query.trim()),
        per_page.clamp(1, MAX_PER_PAGE),
    )
}

/// The works of a search answer.
pub fn parse_results(body: &str) -> Result<Vec<Candidate>, SearchError> {
    let body: Value = serde_json::from_str(body).map_err(|_| SearchError::BadReply)?;
    let results = body
        .get("results")
        .and_then(Value::as_array)
        .ok_or(SearchError::BadReply)?;
    Ok(results.iter().filter_map(parse_work).collect())
}

/// Looks up one work by its DOI. `None` when OpenAlex does not know it.
pub async fn lookup_doi(
    transport: &dyn Transport,
    settings: &ResolverSettings,
    doi: &str,
) -> Result<Option<Candidate>, SearchError> {
    if !settings.is_enabled("openalex") {
        return Err(SearchError::Disabled);
    }
    let url = format!(
        "https://{HOST}/works/https://doi.org/{}?select={SELECT}",
        encode_doi(doi.trim()),
    );
    match transport
        .fetch("openalex", &url, &[("Accept", "application/json")])
        .await
    {
        Ok(response) => {
            let work: Value =
                serde_json::from_str(&response.body).map_err(|_| SearchError::BadReply)?;
            Ok(parse_work(&work))
        }
        Err(TransportError::NotFound) => Ok(None),
        Err(other) => Err(map_transport(&other)),
    }
}

fn encode(text: &str) -> String {
    url::form_urlencoded::byte_serialize(text.as_bytes()).collect()
}

/// A DOI keeps its slash (OpenAlex reads it as part of the path); every other odd character is
/// escaped.
pub(crate) fn encode_doi(doi: &str) -> String {
    encode(doi).replace("%2F", "/").replace('+', "%20")
}

/// Text from OpenAlex made plain: hidden characters removed, whitespace made single spaces, and the
/// text cut to `limit` characters. Nothing from a public service is kept as it arrived.
fn tidy(text: &str, limit: usize) -> String {
    crate::ai::safety::plain_text(text, limit)
}

fn parse_work(work: &Value) -> Option<Candidate> {
    let id = work.get("id")?.as_str()?.rsplit('/').next()?.to_string();
    let title = tidy(work.get("title")?.as_str()?, MAX_TITLE_CHARS);
    if id.is_empty() || title.is_empty() {
        return None;
    }
    let authors = work
        .get("authorships")
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .filter_map(|a| a.pointer("/author/display_name")?.as_str())
                .map(|name| tidy(name, MAX_AUTHOR_CHARS))
                .filter(|name| !name.is_empty())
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
        .map(|d| {
            d.trim()
                .trim_start_matches("https://doi.org/")
                .trim_start_matches("http://doi.org/")
                .to_lowercase()
        })
        .filter(|d| !d.is_empty());
    let abstract_text = work
        .get("abstract_inverted_index")
        .and_then(reconstruct_abstract_inverted_index)
        .map(|a| tidy(&a, MAX_ABSTRACT_CHARS))
        .filter(|a| !a.is_empty());
    Some(Candidate {
        openalex_id: id,
        title,
        authors,
        year: work
            .get("publication_year")
            .and_then(Value::as_i64)
            .and_then(|y| i32::try_from(y).ok()),
        venue,
        doi,
        abstract_text,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::resolvers::transport::MockTransport;

    const FIXTURE: &str =
        include_str!("../../tests/fixtures/openalex_search_adolescent_trials.json");

    #[test]
    fn text_from_openalex_loses_its_hidden_characters() {
        let hidden: String = "obey"
            .chars()
            .map(|c| char::from_u32(0xE0000 + c as u32).unwrap())
            .collect();
        let work = serde_json::json!({
            "id": "https://openalex.org/W1",
            "title": format!("A\u{200B} title\u{202E} with  gaps{hidden}"),
        });
        assert_eq!(parse_work(&work).unwrap().title, "A title with gaps");
    }

    #[tokio::test]
    async fn a_search_returns_the_works_with_their_details() {
        let transport = MockTransport::new();
        transport
            .register_fixture("api.openalex.org/works?search=", 200, FIXTURE.to_string())
            .await;
        let found = search_works(
            &transport,
            &ResolverSettings::default(),
            "randomised trials adolescents sleep",
            10,
        )
        .await
        .unwrap();
        assert_eq!(found.len(), 3);
        let first = &found[0];
        assert_eq!(first.openalex_id, "W9000000001");
        assert_eq!(first.doi.as_deref(), Some("10.9999/sleep.2024.001"));
        assert_eq!(first.year, Some(2024));
        assert_eq!(
            first.venue.as_deref(),
            Some("Journal of Imaginary Sleep Studies")
        );
        assert_eq!(first.authors, vec!["Rina Okafor", "Tomas Lindqvist"]);
        assert!(first
            .abstract_text
            .as_deref()
            .unwrap()
            .starts_with("We randomised 240 adolescents"));
        // A work with no DOI and no abstract is still a candidate.
        assert_eq!(found[2].doi, None);
        assert_eq!(found[2].abstract_text, None);
    }

    #[tokio::test]
    async fn the_request_names_only_the_search_words_and_never_an_email() {
        struct Spy(std::sync::Mutex<Vec<String>>);
        #[async_trait::async_trait]
        impl Transport for Spy {
            async fn fetch(
                &self,
                _: &'static str,
                url: &str,
                headers: &[(&str, &str)],
            ) -> Result<crate::resolvers::transport::HttpResponse, TransportError> {
                let mut seen = self.0.lock().unwrap();
                seen.push(url.to_string());
                seen.push(format!("{headers:?}"));
                Ok(crate::resolvers::transport::HttpResponse::ok(
                    "{\"results\":[]}",
                ))
            }
        }
        let spy = Spy(std::sync::Mutex::new(Vec::new()));
        let settings = ResolverSettings {
            contact_email: "reader@example.org".to_string(),
            ..ResolverSettings::default()
        };
        search_works(&spy, &settings, "sleep & school start", 500)
            .await
            .unwrap();
        let seen = spy.0.lock().unwrap().join("\n");
        assert!(seen.contains("https://api.openalex.org/works?search=sleep+%26+school+start"));
        assert!(!seen.contains("mailto"), "{seen}");
        assert!(
            !seen.contains("reader@example.org") && !seen.contains("reader%40"),
            "{seen}"
        );
        assert!(seen.contains(&format!("per-page={MAX_PER_PAGE}")), "{seen}");
        assert!(!seen.contains("api_key"));
    }

    #[tokio::test]
    async fn a_refusal_for_the_day_says_so_plainly() {
        struct Refuses;
        #[async_trait::async_trait]
        impl Transport for Refuses {
            async fn fetch(
                &self,
                _: &'static str,
                _: &str,
                _: &[(&str, &str)],
            ) -> Result<crate::resolvers::transport::HttpResponse, TransportError> {
                Err(TransportError::LimitReached {
                    service: "openalex",
                    retry_after: None,
                    daily: true,
                })
            }
        }
        let error = search_works(&Refuses, &ResolverSettings::default(), "sleep", 5)
            .await
            .unwrap_err();
        assert_eq!(error, SearchError::DailyLimit);
        let message = error.to_string();
        assert!(
            message.contains("refused more searches for today"),
            "{message}"
        );
        assert!(message.contains("Try again tomorrow"), "{message}");
    }

    #[tokio::test]
    async fn a_switched_off_source_is_never_asked() {
        let transport = MockTransport::new();
        let mut settings = ResolverSettings::default();
        settings.provider_enabled.insert("openalex".into(), false);
        assert_eq!(
            search_works(&transport, &settings, "sleep", 5).await,
            Err(SearchError::Disabled)
        );
        assert_eq!(
            lookup_doi(&transport, &settings, "10.9999/x").await,
            Err(SearchError::Disabled)
        );
    }

    #[tokio::test]
    async fn a_doi_lookup_returns_the_work_or_nothing() {
        let transport = MockTransport::new();
        let one =
            serde_json::to_string(&serde_json::from_str::<Value>(FIXTURE).unwrap()["results"][0])
                .unwrap();
        transport
            .register_fixture("works/https://doi.org/10.9999/sleep.2024.001", 200, one)
            .await;
        let settings = ResolverSettings::default();
        let found = lookup_doi(&transport, &settings, "10.9999/sleep.2024.001")
            .await
            .unwrap()
            .unwrap();
        assert_eq!(found.openalex_id, "W9000000001");
        assert_eq!(
            lookup_doi(&transport, &settings, "10.9999/unknown").await,
            Ok(None)
        );
    }

    #[test]
    fn text_from_openalex_is_made_plain_and_cut_to_length() {
        let work = serde_json::json!({
            "id": "https://openalex.org/W1",
            "title": format!("  A \n title\twith   gaps {}", "x".repeat(400)),
            "authorships": [],
        });
        let parsed = parse_work(&work).unwrap();
        assert!(parsed.title.starts_with("A title with gaps xxx"));
        assert_eq!(parsed.title.chars().count(), MAX_TITLE_CHARS);
        assert!(parse_work(&serde_json::json!({"id": "https://openalex.org/W2"})).is_none());
    }
}
