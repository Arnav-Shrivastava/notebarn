// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::models::AddCreatorInput;
use crate::resolvers::transport::{HttpResponse, Transport, TransportError};
use crate::resolvers::types::ResolvedMetadata;
use serde_json::Value;

pub fn parse_openlibrary_json(body: &str, isbn_str: &str) -> Result<ResolvedMetadata, String> {
    let root: Value =
        serde_json::from_str(body).map_err(|e| format!("Invalid Open Library JSON: {}", e))?;

    let key1 = format!("ISBN:{}", isbn_str);
    let key2 = isbn_str.to_string();

    let book = root
        .get(&key1)
        .or_else(|| root.get(&key2))
        .or_else(|| {
            if let Some(obj) = root.as_object() {
                obj.values().next()
            } else {
                None
            }
        })
        .ok_or_else(|| "Open Library response contained no matching book data".to_string())?;

    let mut meta = ResolvedMetadata {
        item_type: "book".to_string(),
        isbn: Some(isbn_str.to_string()),
        ..Default::default()
    };
    meta.provenance
        .insert("provider".to_string(), "openlibrary".to_string());
    meta.provenance
        .insert("item_type".to_string(), "openlibrary".to_string());
    meta.provenance
        .insert("isbn".to_string(), "openlibrary".to_string());

    // Title
    if let Some(title) = book.get("title").and_then(|v| v.as_str()) {
        let mut full_title = title.trim().to_string();
        if let Some(subtitle) = book.get("subtitle").and_then(|v| v.as_str()) {
            full_title = format!("{}: {}", full_title, subtitle.trim());
        }
        meta.title = full_title;
        meta.provenance
            .insert("title".to_string(), "openlibrary".to_string());
    }

    // Publish date
    if let Some(date_str) = book.get("publish_date").and_then(|v| v.as_str()) {
        meta.date = Some(date_str.trim().to_string());
        meta.provenance
            .insert("date".to_string(), "openlibrary".to_string());
    }

    // Publisher
    if let Some(publishers) = book.get("publishers").and_then(|v| v.as_array()) {
        if let Some(first) = publishers
            .first()
            .and_then(|v| v.get("name"))
            .and_then(|v| v.as_str())
        {
            meta.publisher = Some(first.trim().to_string());
            meta.provenance
                .insert("publisher".to_string(), "openlibrary".to_string());
        }
    }

    // Pages
    if let Some(pages) = book.get("number_of_pages").and_then(|v| v.as_i64()) {
        meta.pages = Some(pages.to_string());
        meta.provenance
            .insert("pages".to_string(), "openlibrary".to_string());
    }

    // URL
    if let Some(url) = book.get("url").and_then(|v| v.as_str()) {
        meta.url = Some(url.trim().to_string());
        meta.provenance
            .insert("url".to_string(), "openlibrary".to_string());
    }

    // Authors
    if let Some(authors) = book.get("authors").and_then(|v| v.as_array()) {
        let mut creators = Vec::new();
        for (idx, author) in authors.iter().enumerate() {
            if let Some(name) = author.get("name").and_then(|v| v.as_str()) {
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
                .insert("creators".to_string(), "openlibrary".to_string());
        }
    }

    Ok(meta)
}

pub async fn resolve_openlibrary(
    transport: &dyn Transport,
    isbn: &str,
) -> Result<HttpResponse, TransportError> {
    let url = format!(
        "https://openlibrary.org/api/books?bibkeys=ISBN:{}&format=json&jscmd=data",
        isbn
    );
    let headers = [("Accept", "application/json")];
    transport.fetch("openlibrary", &url, &headers).await
}
