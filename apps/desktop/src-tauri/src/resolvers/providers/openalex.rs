// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::models::AddCreatorInput;
use crate::resolvers::transport::{HttpResponse, Transport, TransportError};
use crate::resolvers::types::ResolvedMetadata;
use serde_json::Value;

pub fn reconstruct_abstract_inverted_index(index_val: &Value) -> Option<String> {
    let obj = index_val.as_object()?;
    let mut words_with_pos: Vec<(usize, &str)> = Vec::new();

    for (word, positions) in obj {
        if let Some(pos_array) = positions.as_array() {
            for pos_val in pos_array {
                if let Some(pos) = pos_val.as_u64() {
                    words_with_pos.push((pos as usize, word.as_str()));
                }
            }
        }
    }

    if words_with_pos.is_empty() {
        return None;
    }

    words_with_pos.sort_by_key(|&(pos, _)| pos);
    let words: Vec<&str> = words_with_pos.into_iter().map(|(_, w)| w).collect();
    Some(words.join(" "))
}

pub fn parse_openalex_json(body: &str) -> Result<ResolvedMetadata, String> {
    let root: Value =
        serde_json::from_str(body).map_err(|e| format!("Invalid OpenAlex JSON: {}", e))?;

    // If query was a list, pick first result
    let work = if let Some(results) = root.get("results").and_then(|v| v.as_array()) {
        results
            .first()
            .ok_or("OpenAlex returned empty results array")?
    } else {
        &root
    };

    let mut meta = ResolvedMetadata::default();
    meta.provenance
        .insert("provider".to_string(), "openalex".to_string());

    // Title
    if let Some(title) = work.get("title").and_then(|v| v.as_str()) {
        meta.title = title.trim().to_string();
        meta.provenance
            .insert("title".to_string(), "openalex".to_string());
    }

    // Type
    if let Some(type_str) = work.get("type").and_then(|v| v.as_str()) {
        let item_type = match type_str {
            "article" | "journal-article" => "journalArticle",
            "book" => "book",
            "book-chapter" => "bookChapter",
            "preprint" => "preprint",
            "dissertation" => "thesis",
            "dataset" => "dataset",
            _ => "journalArticle",
        };
        meta.item_type = item_type.to_string();
        meta.provenance
            .insert("item_type".to_string(), "openalex".to_string());
    }

    // Date
    if let Some(date_str) = work.get("publication_date").and_then(|v| v.as_str()) {
        meta.date = Some(date_str.trim().to_string());
        meta.provenance
            .insert("date".to_string(), "openalex".to_string());
    } else if let Some(year) = work.get("publication_year").and_then(|v| v.as_i64()) {
        meta.date = Some(year.to_string());
        meta.provenance
            .insert("date".to_string(), "openalex".to_string());
    }

    // Publication title (Source / Venue)
    if let Some(source_name) = work
        .get("primary_location")
        .and_then(|v| v.get("source"))
        .and_then(|v| v.get("display_name"))
        .and_then(|v| v.as_str())
    {
        meta.publication_title = Some(source_name.trim().to_string());
        meta.provenance
            .insert("publication_title".to_string(), "openalex".to_string());
    }

    if let Some(source) = work.pointer("/primary_location/source") {
        let listed = source.get("issn").and_then(|v| v.as_array());
        let linking = source.get("issn_l").and_then(|v| v.as_str());
        for raw in listed
            .into_iter()
            .flatten()
            .filter_map(|v| v.as_str())
            .chain(linking)
        {
            if let Some(issn) = crate::integrity::source_hints::issn::normalize(raw) {
                if !meta.issns.contains(&issn) {
                    meta.issns.push(issn);
                }
            }
        }
    }

    // Biblio: volume, issue, first_page, last_page
    if let Some(biblio) = work.get("biblio").and_then(|v| v.as_object()) {
        if let Some(vol) = biblio.get("volume").and_then(|v| v.as_str()) {
            meta.volume = Some(vol.trim().to_string());
            meta.provenance
                .insert("volume".to_string(), "openalex".to_string());
        }
        if let Some(iss) = biblio.get("issue").and_then(|v| v.as_str()) {
            meta.issue = Some(iss.trim().to_string());
            meta.provenance
                .insert("issue".to_string(), "openalex".to_string());
        }
        let first = biblio.get("first_page").and_then(|v| v.as_str());
        let last = biblio.get("last_page").and_then(|v| v.as_str());
        match (first, last) {
            (Some(f), Some(l)) => {
                meta.pages = Some(format!("{}-{}", f.trim(), l.trim()));
                meta.provenance
                    .insert("pages".to_string(), "openalex".to_string());
            }
            (Some(f), None) => {
                meta.pages = Some(f.trim().to_string());
                meta.provenance
                    .insert("pages".to_string(), "openalex".to_string());
            }
            _ => {}
        }
    }

    // DOI & URL
    if let Some(doi) = work.get("doi").and_then(|v| v.as_str()) {
        let clean_doi = doi
            .strip_prefix("https://doi.org/")
            .or_else(|| doi.strip_prefix("http://doi.org/"))
            .unwrap_or(doi)
            .to_lowercase();
        meta.doi = Some(clean_doi);
        meta.provenance
            .insert("doi".to_string(), "openalex".to_string());
        meta.url = Some(doi.trim().to_string());
        meta.provenance
            .insert("url".to_string(), "openalex".to_string());
    }

    // Abstract (reconstruct from abstract_inverted_index if present)
    if let Some(index) = work.get("abstract_inverted_index") {
        if let Some(reconstructed) = reconstruct_abstract_inverted_index(index) {
            meta.abstract_text = Some(reconstructed);
            meta.provenance
                .insert("abstract_text".to_string(), "openalex".to_string());
        }
    }

    // Open Access PDF URL
    let pdf_url = work
        .get("primary_location")
        .and_then(|v| v.get("pdf_url"))
        .and_then(|v| v.as_str())
        .or_else(|| {
            work.get("open_access")
                .and_then(|v| v.get("oa_url"))
                .and_then(|v| v.as_str())
        });
    if let Some(pdf) = pdf_url {
        meta.open_access_pdf_url = Some(pdf.trim().to_string());
        meta.provenance
            .insert("open_access_pdf_url".to_string(), "openalex".to_string());
    }

    // Authorships
    if let Some(authorships) = work.get("authorships").and_then(|v| v.as_array()) {
        let mut creators = Vec::new();
        for (idx, item) in authorships.iter().enumerate() {
            let author = item.get("author");
            let display_name = author
                .and_then(|v| v.get("display_name"))
                .and_then(|v| v.as_str());
            let orcid = author
                .and_then(|v| v.get("orcid"))
                .and_then(|v| v.as_str())
                .map(|s| {
                    s.strip_prefix("https://orcid.org/")
                        .or_else(|| s.strip_prefix("http://orcid.org/"))
                        .unwrap_or(s)
                        .to_string()
                });

            if let Some(name) = display_name {
                let parts: Vec<&str> = name.split_whitespace().collect();
                let (first, last) = if parts.len() > 1 {
                    (
                        Some(parts[..parts.len() - 1].join(" ")),
                        Some(parts[parts.len() - 1].to_string()),
                    )
                } else {
                    (None, Some(name.to_string()))
                };

                creators.push(AddCreatorInput {
                    creator_type: "author".to_string(),
                    first_name: first,
                    last_name: last,
                    literal_name: None,
                    orcid,
                    position: Some(idx as i32),
                });
            }
        }
        if !creators.is_empty() {
            meta.creators = creators;
            meta.provenance
                .insert("creators".to_string(), "openalex".to_string());
        }
    }

    Ok(meta)
}

/// Asks OpenAlex for one work by its DOI. Nothing identifies the person: OpenAlex's pages do not
/// ask for an email, and a key (if the person saved one) is added by the transport.
pub async fn resolve_openalex(
    transport: &dyn Transport,
    doi: &str,
) -> Result<HttpResponse, TransportError> {
    let url = format!("https://api.openalex.org/works/https://doi.org/{}", doi);
    let headers = [("Accept", "application/json")];
    transport.fetch("openalex", &url, &headers).await
}
