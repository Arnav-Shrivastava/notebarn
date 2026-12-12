// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::models::AddCreatorInput;
use crate::resolvers::transport::{HttpResponse, Transport, TransportError};
use crate::resolvers::types::ResolvedMetadata;
use serde_json::Value;

pub fn strip_html_tags(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut inside = false;
    for c in s.chars() {
        if c == '<' {
            inside = true;
        } else if c == '>' {
            inside = false;
        } else if !inside {
            out.push(c);
        }
    }
    out.trim().to_string()
}

pub fn parse_crossref_json(body: &str) -> Result<ResolvedMetadata, String> {
    let root: Value =
        serde_json::from_str(body).map_err(|e| format!("Invalid Crossref JSON: {}", e))?;
    let message = root
        .get("message")
        .ok_or("Crossref JSON missing 'message' field")?;
    Ok(parse_crossref_work(message))
}

/// The works of a Crossref search (`message.items`), each read as a single work is.
pub fn parse_crossref_items(body: &str) -> Result<Vec<ResolvedMetadata>, String> {
    let root: Value =
        serde_json::from_str(body).map_err(|e| format!("Invalid Crossref JSON: {}", e))?;
    let items = root
        .pointer("/message/items")
        .and_then(|v| v.as_array())
        .ok_or("Crossref JSON missing 'message.items'")?;
    Ok(items.iter().map(parse_crossref_work).collect())
}

fn parse_crossref_work(message: &Value) -> ResolvedMetadata {
    let mut meta = ResolvedMetadata::default();
    meta.provenance
        .insert("provider".to_string(), "crossref".to_string());

    // Title
    if let Some(titles) = message.get("title").and_then(|v| v.as_array()) {
        if let Some(first) = titles.first().and_then(|v| v.as_str()) {
            meta.title = strip_html_tags(first);
            meta.provenance
                .insert("title".to_string(), "crossref".to_string());
        }
    }

    // Type
    if let Some(type_str) = message.get("type").and_then(|v| v.as_str()) {
        let item_type = match type_str {
            "journal-article" => "journalArticle",
            "proceedings-article" => "conferencePaper",
            "book" | "monograph" => "book",
            "book-chapter" => "bookChapter",
            "posted-content" => "preprint",
            "dissertation" => "thesis",
            "report" => "report",
            "dataset" => "dataset",
            _ => "journalArticle",
        };
        meta.item_type = item_type.to_string();
        meta.provenance
            .insert("item_type".to_string(), "crossref".to_string());
    }

    // Container title (Journal / Proceedings / Book)
    if let Some(containers) = message.get("container-title").and_then(|v| v.as_array()) {
        if let Some(first) = containers.first().and_then(|v| v.as_str()) {
            meta.publication_title = Some(first.trim().to_string());
            meta.provenance
                .insert("publication_title".to_string(), "crossref".to_string());
        }
    }

    // Date
    let date_parts = message
        .get("published-print")
        .or_else(|| message.get("published-online"))
        .or_else(|| message.get("issued"))
        .and_then(|v| v.get("date-parts"))
        .and_then(|v| v.as_array())
        .and_then(|v| v.first())
        .and_then(|v| v.as_array());

    if let Some(parts) = date_parts {
        let year = parts.first().and_then(|v| v.as_i64());
        let month = parts.get(1).and_then(|v| v.as_i64());
        let day = parts.get(2).and_then(|v| v.as_i64());

        let date_str = match (year, month, day) {
            (Some(y), Some(m), Some(d)) => Some(format!("{:04}-{:02}-{:02}", y, m, d)),
            (Some(y), Some(m), None) => Some(format!("{:04}-{:02}", y, m)),
            (Some(y), None, None) => Some(format!("{:04}", y)),
            _ => None,
        };
        if let Some(d) = date_str {
            meta.date = Some(d);
            meta.provenance
                .insert("date".to_string(), "crossref".to_string());
        }
    }

    if let Some(issns) = message.get("ISSN").and_then(|v| v.as_array()) {
        meta.issns = issns
            .iter()
            .filter_map(|v| v.as_str())
            .filter_map(crate::integrity::source_hints::issn::normalize)
            .collect();
    }

    // Volume, Issue, Pages
    if let Some(vol) = message.get("volume").and_then(|v| v.as_str()) {
        meta.volume = Some(vol.trim().to_string());
        meta.provenance
            .insert("volume".to_string(), "crossref".to_string());
    }
    if let Some(iss) = message.get("issue").and_then(|v| v.as_str()) {
        meta.issue = Some(iss.trim().to_string());
        meta.provenance
            .insert("issue".to_string(), "crossref".to_string());
    }
    if let Some(p) = message.get("page").and_then(|v| v.as_str()) {
        meta.pages = Some(p.trim().to_string());
        meta.provenance
            .insert("pages".to_string(), "crossref".to_string());
    }

    // Publisher
    if let Some(publ) = message.get("publisher").and_then(|v| v.as_str()) {
        meta.publisher = Some(publ.trim().to_string());
        meta.provenance
            .insert("publisher".to_string(), "crossref".to_string());
    }

    // DOI & URL
    if let Some(doi) = message.get("DOI").and_then(|v| v.as_str()) {
        meta.doi = Some(doi.trim().to_lowercase());
        meta.provenance
            .insert("doi".to_string(), "crossref".to_string());
    }
    if let Some(url) = message.get("URL").and_then(|v| v.as_str()) {
        meta.url = Some(url.trim().to_string());
        meta.provenance
            .insert("url".to_string(), "crossref".to_string());
    }

    // Abstract
    if let Some(abs) = message.get("abstract").and_then(|v| v.as_str()) {
        let clean = strip_html_tags(abs);
        if !clean.is_empty() {
            meta.abstract_text = Some(clean);
            meta.provenance
                .insert("abstract_text".to_string(), "crossref".to_string());
        }
    }

    // Authors & Creators
    if let Some(authors) = message.get("author").and_then(|v| v.as_array()) {
        let mut creators = Vec::new();
        for (idx, author) in authors.iter().enumerate() {
            let given = author
                .get("given")
                .and_then(|v| v.as_str())
                .map(str::to_string);
            let family = author
                .get("family")
                .and_then(|v| v.as_str())
                .map(str::to_string);
            let literal = author
                .get("name")
                .and_then(|v| v.as_str())
                .map(str::to_string);
            let orcid = author.get("ORCID").and_then(|v| v.as_str()).map(|s| {
                s.strip_prefix("http://orcid.org/")
                    .or_else(|| s.strip_prefix("https://orcid.org/"))
                    .unwrap_or(s)
                    .to_string()
            });

            creators.push(AddCreatorInput {
                creator_type: "author".to_string(),
                first_name: given,
                last_name: family,
                literal_name: literal,
                orcid,
                position: Some(idx as i32),
            });
        }
        if !creators.is_empty() {
            meta.creators = creators;
            meta.provenance
                .insert("creators".to_string(), "crossref".to_string());
        }
    }

    meta
}

/// Percent-encodes one value of a query string.
pub(crate) fn encode(text: &str) -> String {
    url::form_urlencoded::byte_serialize(text.as_bytes()).collect()
}

/// `&mailto=...` when the person gave an address, and nothing otherwise, so an anonymous request
/// is not tied to anyone's allowance.
pub(crate) fn mailto_param(contact_email: Option<&str>) -> String {
    contact_email
        .map(|email| format!("&mailto={}", encode(email)))
        .unwrap_or_default()
}

/// Asks Crossref for the works that best match a title and a first author's surname. Only these
/// words are sent, and the person's email when they gave one. `select` keeps the answer small and
/// leaves out abstracts.
pub async fn search_crossref(
    transport: &dyn Transport,
    title: &str,
    first_author_family: Option<&str>,
    rows: u32,
    contact_email: Option<&str>,
) -> Result<HttpResponse, TransportError> {
    let mut words = title.trim().to_string();
    if let Some(family) = first_author_family.map(str::trim).filter(|f| !f.is_empty()) {
        words.push(' ');
        words.push_str(family);
    }
    let url = format!(
        "https://api.crossref.org/works?query.bibliographic={}&rows={}&select=DOI,title,author,type,container-title,volume,issue,page,issued,published-print,published-online,ISSN{}",
        encode(&words),
        rows,
        mailto_param(contact_email)
    );
    transport
        .fetch("crossref", &url, &[("Accept", "application/json")])
        .await
}

pub async fn resolve_crossref(
    transport: &dyn Transport,
    doi: &str,
    contact_email: Option<&str>,
) -> Result<HttpResponse, TransportError> {
    let mut url = format!("https://api.crossref.org/works/{}", encode(doi));
    if let Some(email) = contact_email {
        url.push_str(&format!("?mailto={}", encode(email)));
    }
    let headers = [("Accept", "application/json")];
    transport.fetch("crossref", &url, &headers).await
}
