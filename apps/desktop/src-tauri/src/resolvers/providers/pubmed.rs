// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::models::AddCreatorInput;
use crate::resolvers::transport::{HttpResponse, Transport, TransportError};
use crate::resolvers::types::ResolvedMetadata;
use serde_json::Value;

pub fn parse_pubmed_json(body: &str, pmid_str: &str) -> Result<ResolvedMetadata, String> {
    let root: Value =
        serde_json::from_str(body).map_err(|e| format!("Invalid PubMed JSON: {}", e))?;
    let result = root
        .get("result")
        .ok_or("PubMed response missing 'result'")?;

    // The item can be keyed by pmid_str, or we take the first uid
    let uid = if let Some(uids) = result.get("uids").and_then(|v| v.as_array()) {
        uids.first().and_then(|v| v.as_str()).unwrap_or(pmid_str)
    } else {
        pmid_str
    };

    let item = result
        .get(uid)
        .ok_or_else(|| format!("PubMed result missing entry for {}", uid))?;

    let mut meta = ResolvedMetadata {
        item_type: "journalArticle".to_string(),
        pmid: Some(uid.to_string()),
        url: Some(format!("https://pubmed.ncbi.nlm.nih.gov/{}/", uid)),
        ..Default::default()
    };
    meta.provenance
        .insert("provider".to_string(), "pubmed".to_string());
    meta.provenance
        .insert("item_type".to_string(), "pubmed".to_string());
    meta.provenance
        .insert("pmid".to_string(), "pubmed".to_string());
    meta.provenance
        .insert("url".to_string(), "pubmed".to_string());

    // Title
    if let Some(title) = item.get("title").and_then(|v| v.as_str()) {
        let clean = title.trim_end_matches('.').trim();
        meta.title = clean.to_string();
        meta.provenance
            .insert("title".to_string(), "pubmed".to_string());
    }

    // Source (Journal)
    if let Some(source) = item.get("source").and_then(|v| v.as_str()) {
        meta.publication_title = Some(source.trim().to_string());
        meta.provenance
            .insert("publication_title".to_string(), "pubmed".to_string());
    }

    // Pubdate
    if let Some(date_str) = item.get("pubdate").and_then(|v| v.as_str()) {
        meta.date = Some(date_str.trim().to_string());
        meta.provenance
            .insert("date".to_string(), "pubmed".to_string());
    }

    // Volume, Issue, Pages
    if let Some(vol) = item.get("volume").and_then(|v| v.as_str()) {
        if !vol.is_empty() {
            meta.volume = Some(vol.trim().to_string());
            meta.provenance
                .insert("volume".to_string(), "pubmed".to_string());
        }
    }
    if let Some(iss) = item.get("issue").and_then(|v| v.as_str()) {
        if !iss.is_empty() {
            meta.issue = Some(iss.trim().to_string());
            meta.provenance
                .insert("issue".to_string(), "pubmed".to_string());
        }
    }
    if let Some(p) = item.get("pages").and_then(|v| v.as_str()) {
        if !p.is_empty() {
            meta.pages = Some(p.trim().to_string());
            meta.provenance
                .insert("pages".to_string(), "pubmed".to_string());
        }
    }

    // Article IDs (DOI, PMCID)
    if let Some(articleids) = item.get("articleids").and_then(|v| v.as_array()) {
        for aid in articleids {
            let idtype = aid.get("idtype").and_then(|v| v.as_str()).unwrap_or("");
            let idvalue = aid.get("idvalue").and_then(|v| v.as_str()).unwrap_or("");
            if idtype == "doi" && !idvalue.is_empty() {
                meta.doi = Some(idvalue.trim().to_lowercase());
                meta.provenance
                    .insert("doi".to_string(), "pubmed".to_string());
            } else if idtype == "pmc" && !idvalue.is_empty() {
                let normalized_pmc = if idvalue.starts_with("PMC") {
                    idvalue.to_string()
                } else {
                    format!("PMC{}", idvalue)
                };
                meta.open_access_pdf_url = Some(format!(
                    "https://www.ncbi.nlm.nih.gov/pmc/articles/{}/pdf/",
                    normalized_pmc
                ));
                meta.provenance
                    .insert("open_access_pdf_url".to_string(), "pubmed".to_string());
            }
        }
    }

    // Authors
    if let Some(authors) = item.get("authors").and_then(|v| v.as_array()) {
        let mut creators = Vec::new();
        for (idx, author) in authors.iter().enumerate() {
            if let Some(name) = author.get("name").and_then(|v| v.as_str()) {
                let parts: Vec<&str> = name.split_whitespace().collect();
                let (first, last) = if parts.len() > 1 {
                    (Some(parts[1..].join(" ")), Some(parts[0].to_string()))
                } else {
                    (None, Some(name.to_string()))
                };
                creators.push(AddCreatorInput {
                    creator_type: "author".to_string(),
                    first_name: first,
                    last_name: last,
                    literal_name: None,
                    orcid: None,
                    position: Some(idx as i32),
                });
            }
        }
        if !creators.is_empty() {
            meta.creators = creators;
            meta.provenance
                .insert("creators".to_string(), "pubmed".to_string());
        }
    }

    Ok(meta)
}

/// `tool=Notebarn`, which NCBI asks distributed software to send, and `email` only when the
/// person gave one.
pub(crate) fn tool_params(contact_email: Option<&str>) -> String {
    let mut params = String::from("&tool=Notebarn");
    if let Some(email) = contact_email {
        params.push_str(&format!(
            "&email={}",
            url::form_urlencoded::byte_serialize(email.as_bytes()).collect::<String>()
        ));
    }
    params
}

/// The ids of an `esearch` answer, best first.
pub fn parse_pubmed_ids(body: &str) -> Result<Vec<String>, String> {
    let root: Value =
        serde_json::from_str(body).map_err(|e| format!("Invalid PubMed JSON: {}", e))?;
    let ids = root
        .pointer("/esearchresult/idlist")
        .and_then(|v| v.as_array())
        .ok_or("PubMed search answer has no 'idlist'")?;
    Ok(ids
        .iter()
        .filter_map(|v| v.as_str().map(str::to_string))
        .collect())
}

/// Every record of an `esummary` answer for several ids.
pub fn parse_pubmed_summaries(body: &str) -> Result<Vec<ResolvedMetadata>, String> {
    let root: Value =
        serde_json::from_str(body).map_err(|e| format!("Invalid PubMed JSON: {}", e))?;
    let uids: Vec<String> = root
        .pointer("/result/uids")
        .and_then(|v| v.as_array())
        .map(|list| {
            list.iter()
                .filter_map(|v| v.as_str().map(str::to_string))
                .collect()
        })
        .unwrap_or_default();
    uids.iter()
        .map(|uid| parse_pubmed_json(body, uid))
        .collect()
}

/// Searches PubMed for a title and a first author's surname (`esearch`). Only these words are
/// sent, with `tool=Notebarn` and the person's email when they gave one.
pub async fn search_pubmed(
    transport: &dyn Transport,
    title: &str,
    first_author_family: Option<&str>,
    contact_email: Option<&str>,
) -> Result<HttpResponse, TransportError> {
    let clean = |text: &str| -> String {
        text.chars()
            .map(|c| {
                if c.is_alphanumeric() || c == ' ' || c == '-' {
                    c
                } else {
                    ' '
                }
            })
            .collect::<String>()
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
    };
    let mut term = format!("{}[Title]", clean(title));
    if let Some(family) = first_author_family.map(clean).filter(|f| !f.is_empty()) {
        term.push_str(&format!(" AND {family}[Author]"));
    }
    let url = format!(
        "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=5&term={}{}",
        url::form_urlencoded::byte_serialize(term.as_bytes()).collect::<String>(),
        tool_params(contact_email)
    );
    transport
        .fetch("pubmed", &url, &[("Accept", "application/json")])
        .await
}

/// The summaries of several PubMed ids in one request.
pub async fn summaries_pubmed(
    transport: &dyn Transport,
    pmids: &[String],
    contact_email: Option<&str>,
) -> Result<HttpResponse, TransportError> {
    resolve_pubmed(transport, &pmids.join(","), contact_email).await
}

pub async fn resolve_pubmed(
    transport: &dyn Transport,
    pmid: &str,
    contact_email: Option<&str>,
) -> Result<HttpResponse, TransportError> {
    let url = format!(
        "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id={}&retmode=json{}",
        pmid,
        tool_params(contact_email)
    );
    let headers = [("Accept", "application/json")];
    transport.fetch("pubmed", &url, &headers).await
}
