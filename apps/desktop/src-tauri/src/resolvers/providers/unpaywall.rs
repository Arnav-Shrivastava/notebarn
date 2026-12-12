// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::models::AddCreatorInput;
use crate::resolvers::transport::{HttpResponse, Transport, TransportError};
use crate::resolvers::types::ResolvedMetadata;
use serde_json::Value;

pub fn parse_unpaywall_json(body: &str) -> Result<ResolvedMetadata, String> {
    let root: Value =
        serde_json::from_str(body).map_err(|e| format!("Invalid Unpaywall JSON: {}", e))?;

    let mut meta = ResolvedMetadata::default();
    meta.provenance
        .insert("provider".to_string(), "unpaywall".to_string());

    if let Some(doi) = root.get("doi").and_then(|v| v.as_str()) {
        meta.doi = Some(doi.trim().to_lowercase());
        meta.provenance
            .insert("doi".to_string(), "unpaywall".to_string());
    }

    if let Some(title) = root.get("title").and_then(|v| v.as_str()) {
        meta.title = title.trim().to_string();
        meta.provenance
            .insert("title".to_string(), "unpaywall".to_string());
    }

    if let Some(journal) = root.get("journal_name").and_then(|v| v.as_str()) {
        meta.publication_title = Some(journal.trim().to_string());
        meta.provenance
            .insert("publication_title".to_string(), "unpaywall".to_string());
    }

    if let Some(year) = root.get("year").and_then(|v| v.as_i64()) {
        meta.date = Some(year.to_string());
        meta.provenance
            .insert("date".to_string(), "unpaywall".to_string());
    }

    // Open Access PDF URL
    if let Some(loc) = root.get("best_oa_location").and_then(|v| v.as_object()) {
        let pdf = loc
            .get("url_for_pdf")
            .and_then(|v| v.as_str())
            .or_else(|| loc.get("url").and_then(|v| v.as_str()));
        if let Some(pdf_url) = pdf {
            meta.open_access_pdf_url = Some(pdf_url.trim().to_string());
            meta.provenance
                .insert("open_access_pdf_url".to_string(), "unpaywall".to_string());
        }
    }

    // Authors
    if let Some(authors) = root.get("z_authors").and_then(|v| v.as_array()) {
        let mut creators = Vec::new();
        for (idx, a) in authors.iter().enumerate() {
            let given = a.get("given").and_then(|v| v.as_str()).map(str::to_string);
            let family = a.get("family").and_then(|v| v.as_str()).map(str::to_string);
            creators.push(AddCreatorInput {
                creator_type: "author".to_string(),
                first_name: given,
                last_name: family,
                literal_name: None,
                orcid: None,
                position: Some(idx as i32),
            });
        }
        if !creators.is_empty() {
            meta.creators = creators;
            meta.provenance
                .insert("creators".to_string(), "unpaywall".to_string());
        }
    }

    Ok(meta)
}

pub async fn resolve_unpaywall(
    transport: &dyn Transport,
    doi: &str,
    contact_email: &str,
) -> Result<HttpResponse, TransportError> {
    let url = format!(
        "https://api.unpaywall.org/v2/{}?email={}",
        doi, contact_email
    );
    let headers = [("Accept", "application/json")];
    transport.fetch("unpaywall", &url, &headers).await
}
