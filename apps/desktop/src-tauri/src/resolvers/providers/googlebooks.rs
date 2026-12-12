// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::models::AddCreatorInput;
use crate::resolvers::transport::{HttpResponse, Transport, TransportError};
use crate::resolvers::types::ResolvedMetadata;
use serde_json::Value;

pub fn parse_googlebooks_json(body: &str, isbn_str: &str) -> Result<ResolvedMetadata, String> {
    let root: Value =
        serde_json::from_str(body).map_err(|e| format!("Invalid Google Books JSON: {}", e))?;

    let items = root
        .get("items")
        .and_then(|v| v.as_array())
        .ok_or("Google Books response had no items")?;
    let first = items.first().ok_or("Google Books items array is empty")?;
    let info = first.get("volumeInfo").ok_or("Item missing volumeInfo")?;

    let mut meta = ResolvedMetadata {
        item_type: "book".to_string(),
        isbn: Some(isbn_str.to_string()),
        ..Default::default()
    };
    meta.provenance
        .insert("provider".to_string(), "googlebooks".to_string());
    meta.provenance
        .insert("item_type".to_string(), "googlebooks".to_string());
    meta.provenance
        .insert("isbn".to_string(), "googlebooks".to_string());

    // Title
    if let Some(title) = info.get("title").and_then(|v| v.as_str()) {
        let mut full_title = title.trim().to_string();
        if let Some(subtitle) = info.get("subtitle").and_then(|v| v.as_str()) {
            full_title = format!("{}: {}", full_title, subtitle.trim());
        }
        meta.title = full_title;
        meta.provenance
            .insert("title".to_string(), "googlebooks".to_string());
    }

    // Published date
    if let Some(date_str) = info.get("publishedDate").and_then(|v| v.as_str()) {
        meta.date = Some(date_str.trim().to_string());
        meta.provenance
            .insert("date".to_string(), "googlebooks".to_string());
    }

    // Publisher
    if let Some(publisher) = info.get("publisher").and_then(|v| v.as_str()) {
        meta.publisher = Some(publisher.trim().to_string());
        meta.provenance
            .insert("publisher".to_string(), "googlebooks".to_string());
    }

    // Description (Abstract)
    if let Some(desc) = info.get("description").and_then(|v| v.as_str()) {
        meta.abstract_text = Some(desc.trim().to_string());
        meta.provenance
            .insert("abstract_text".to_string(), "googlebooks".to_string());
    }

    // Page count
    if let Some(pages) = info.get("pageCount").and_then(|v| v.as_i64()) {
        meta.pages = Some(pages.to_string());
        meta.provenance
            .insert("pages".to_string(), "googlebooks".to_string());
    }

    // URL
    if let Some(url) = info.get("infoLink").and_then(|v| v.as_str()) {
        meta.url = Some(url.trim().to_string());
        meta.provenance
            .insert("url".to_string(), "googlebooks".to_string());
    }

    // Language
    if let Some(lang) = info.get("language").and_then(|v| v.as_str()) {
        meta.language = Some(lang.trim().to_string());
        meta.provenance
            .insert("language".to_string(), "googlebooks".to_string());
    }

    // Authors
    if let Some(authors) = info.get("authors").and_then(|v| v.as_array()) {
        let mut creators = Vec::new();
        for (idx, author_val) in authors.iter().enumerate() {
            if let Some(name) = author_val.as_str() {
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
                    orcid: None,
                    position: Some(idx as i32),
                });
            }
        }
        if !creators.is_empty() {
            meta.creators = creators;
            meta.provenance
                .insert("creators".to_string(), "googlebooks".to_string());
        }
    }

    Ok(meta)
}

pub async fn resolve_googlebooks(
    transport: &dyn Transport,
    isbn: &str,
) -> Result<HttpResponse, TransportError> {
    let url = format!(
        "https://www.googleapis.com/books/v1/volumes?q=isbn:{}",
        isbn
    );
    let headers = [("Accept", "application/json")];
    transport.fetch("googlebooks", &url, &headers).await
}
