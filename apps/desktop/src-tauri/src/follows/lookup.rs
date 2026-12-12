// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Finding the author or topic a person means, so a follow is of an OpenAlex id and not of a name.
//! One search request each, which the dialog says before it is made.

use serde::Serialize;
use serde_json::Value;
use ts_rs::TS;

use crate::discovery::{short_id, Discovery, DiscoveryError, HOST};

const PER_PAGE: usize = 10;

fn tidy(text: &str, limit: usize) -> String {
    crate::ai::safety::plain_text(text, limit)
}

fn encode(text: &str) -> String {
    url::form_urlencoded::byte_serialize(text.as_bytes()).collect()
}

/// One author OpenAlex lists for a name, with what helps tell two people of the same name apart.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "AuthorChoice")]
pub struct AuthorChoice {
    pub id: String,
    pub name: String,
    #[ts(optional)]
    pub orcid: Option<String>,
    #[ts(optional)]
    pub institution: Option<String>,
    pub works_count: u32,
    pub cited_by_count: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "TopicChoice")]
pub struct TopicChoice {
    pub id: String,
    pub name: String,
    #[ts(optional)]
    pub field: Option<String>,
    pub works_count: u32,
}

fn results(body: &str) -> Result<Vec<Value>, DiscoveryError> {
    let body: Value = serde_json::from_str(body).map_err(|_| DiscoveryError::BadReply)?;
    body.get("results")
        .and_then(Value::as_array)
        .cloned()
        .ok_or(DiscoveryError::BadReply)
}

fn count(value: &Value, key: &str) -> u32 {
    value
        .get(key)
        .and_then(Value::as_u64)
        .and_then(|n| u32::try_from(n).ok())
        .unwrap_or(0)
}

pub async fn authors(
    discovery: &Discovery<'_>,
    name: &str,
) -> Result<Vec<AuthorChoice>, DiscoveryError> {
    let name = name.trim();
    if name.is_empty() {
        return Ok(Vec::new());
    }
    let url = format!(
        "https://{HOST}/authors?search={}&per_page={PER_PAGE}&select=id,display_name,orcid,works_count,cited_by_count,last_known_institutions",
        encode(name)
    );
    let body = discovery.fetch_fresh(&url).await?;
    Ok(results(&body)?
        .iter()
        .filter_map(|a| {
            let id = short_id(a.get("id")?.as_str()?).filter(|i| i.starts_with('A'))?;
            Some(AuthorChoice {
                id,
                name: tidy(a.get("display_name")?.as_str()?, 120),
                orcid: a
                    .get("orcid")
                    .and_then(Value::as_str)
                    .map(|o| tidy(o.trim_start_matches("https://orcid.org/"), 40))
                    .filter(|o| !o.is_empty()),
                institution: a
                    .pointer("/last_known_institutions/0/display_name")
                    .and_then(Value::as_str)
                    .map(|i| tidy(i, 160))
                    .filter(|i| !i.is_empty()),
                works_count: count(a, "works_count"),
                cited_by_count: count(a, "cited_by_count"),
            })
        })
        .collect())
}

pub async fn topics(
    discovery: &Discovery<'_>,
    words: &str,
) -> Result<Vec<TopicChoice>, DiscoveryError> {
    let words = words.trim();
    if words.is_empty() {
        return Ok(Vec::new());
    }
    let url = format!(
        "https://{HOST}/topics?search={}&per_page={PER_PAGE}&select=id,display_name,works_count,field",
        encode(words)
    );
    let body = discovery.fetch_fresh(&url).await?;
    Ok(results(&body)?
        .iter()
        .filter_map(|t| {
            let id = short_id(t.get("id")?.as_str()?).filter(|i| i.starts_with('T'))?;
            Some(TopicChoice {
                id,
                name: tidy(t.get("display_name")?.as_str()?, 160),
                field: t
                    .pointer("/field/display_name")
                    .and_then(Value::as_str)
                    .map(|f| tidy(f, 120))
                    .filter(|f| !f.is_empty()),
                works_count: count(t, "works_count"),
            })
        })
        .collect())
}
