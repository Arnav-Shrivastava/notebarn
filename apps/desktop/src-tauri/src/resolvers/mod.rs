// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

pub mod cache;
pub mod credentials;
pub mod limits;
pub mod merger;
pub mod openalex_budget;
pub mod providers;
pub mod rate_limiter;
pub mod search;
pub mod transport;
pub mod types;

use crate::db::Db;
use crate::error::AppError;
use crate::identifiers::{IdentifierKind, ParsedIdentifier};
use crate::resolvers::cache::{get_cache, set_cache};
use crate::resolvers::merger::merge_metadata_results;
use crate::resolvers::transport::{Transport, TransportError};
use crate::resolvers::types::{
    ContactStatus, ProviderContactInfo, ResolvedMetadata, ResolverSettings,
};
use std::time::Instant;

pub async fn resolve_identifier_with_transport(
    db: Option<&Db>,
    transport: &dyn Transport,
    parsed: &ParsedIdentifier,
    settings: &ResolverSettings,
) -> Result<ResolvedMetadata, AppError> {
    let mut resolved_candidates = Vec::new();
    let mut contacted = Vec::new();

    // Determine relevant providers in priority order
    let relevant_providers: Vec<&str> = match parsed.kind {
        IdentifierKind::Doi => {
            let default_order = ["crossref", "openalex", "unpaywall"];
            let mut order = Vec::new();
            for p in &settings.provider_order {
                if default_order.contains(&p.as_str()) {
                    order.push(p.as_str());
                }
            }
            for p in default_order {
                if !order.contains(&p) {
                    order.push(p);
                }
            }
            order
        }
        IdentifierKind::Arxiv => {
            let default_order = ["arxiv"];
            let mut order = Vec::new();
            for p in &settings.provider_order {
                if default_order.contains(&p.as_str()) {
                    order.push(p.as_str());
                }
            }
            for p in default_order {
                if !order.contains(&p) {
                    order.push(p);
                }
            }
            order
        }
        IdentifierKind::Pmid | IdentifierKind::Pmcid => {
            let default_order = ["pubmed"];
            let mut order = Vec::new();
            for p in &settings.provider_order {
                if default_order.contains(&p.as_str()) {
                    order.push(p.as_str());
                }
            }
            for p in default_order {
                if !order.contains(&p) {
                    order.push(p);
                }
            }
            order
        }
        IdentifierKind::Isbn => {
            let default_order = ["openlibrary", "googlebooks"];
            let mut order = Vec::new();
            for p in &settings.provider_order {
                if default_order.contains(&p.as_str()) {
                    order.push(p.as_str());
                }
            }
            for p in default_order {
                if !order.contains(&p) {
                    order.push(p);
                }
            }
            order
        }
        IdentifierKind::Url => Vec::new(),
    };

    if relevant_providers.is_empty() {
        // Fallback for general URL
        let mut generic = ResolvedMetadata {
            item_type: "webpage".to_string(),
            title: parsed.raw.clone(),
            url: Some(parsed.normalized.clone()),
            ..Default::default()
        };
        generic
            .provenance
            .insert("url".to_string(), "input".to_string());
        generic
            .provenance
            .insert("title".to_string(), "input".to_string());
        return Ok(generic);
    }

    for provider in relevant_providers {
        if !settings.is_enabled(provider) {
            contacted.push(ProviderContactInfo {
                provider: provider.to_string(),
                status: ContactStatus::Disabled,
                latency_ms: 0,
                error: None,
            });
            continue;
        }

        // 1. Check cache first
        let id_type = parsed.kind.as_str();
        let id_val = &parsed.normalized;

        let cached_entry = if let Some(db_ref) = db {
            db_ref
                .with_reader(|conn| get_cache(conn, provider, id_type, id_val))
                .ok()
                .flatten()
        } else {
            None
        };

        if let Some(entry) = cached_entry {
            if let Ok(meta) = parse_provider_body(provider, id_val, &entry.response_body) {
                contacted.push(ProviderContactInfo {
                    provider: provider.to_string(),
                    status: ContactStatus::Cached,
                    latency_ms: 0,
                    error: None,
                });
                resolved_candidates.push(meta);
                continue;
            }
        }

        // 2. Outbound call via Transport
        let start = Instant::now();
        let fetch_result = match provider {
            "crossref" => {
                providers::crossref::resolve_crossref(transport, id_val, settings.contact()).await
            }
            "openalex" => providers::openalex::resolve_openalex(transport, id_val).await,
            "arxiv" => providers::arxiv::resolve_arxiv(transport, id_val).await,
            "pubmed" => {
                providers::pubmed::resolve_pubmed(transport, id_val, settings.contact()).await
            }
            "openlibrary" => providers::openlibrary::resolve_openlibrary(transport, id_val).await,
            "googlebooks" => providers::googlebooks::resolve_googlebooks(transport, id_val).await,
            "unpaywall" => {
                providers::unpaywall::resolve_unpaywall(
                    transport,
                    id_val,
                    settings.unpaywall_email(),
                )
                .await
            }
            _ => Err(TransportError::NotFound),
        };

        let latency_ms = start.elapsed().as_millis() as u64;

        match fetch_result {
            Ok(http_resp) => {
                if let Some(db_ref) = db {
                    let _ = db_ref.with_writer(|conn| {
                        set_cache(
                            conn,
                            provider,
                            id_type,
                            id_val,
                            http_resp.status,
                            &http_resp.body,
                            None,
                            settings.cache_ttl_seconds,
                        )
                    });
                }

                match parse_provider_body(provider, id_val, &http_resp.body) {
                    Ok(meta) => {
                        contacted.push(ProviderContactInfo {
                            provider: provider.to_string(),
                            status: ContactStatus::Success,
                            latency_ms,
                            error: None,
                        });
                        resolved_candidates.push(meta);
                    }
                    Err(parse_err) => {
                        contacted.push(ProviderContactInfo {
                            provider: provider.to_string(),
                            status: ContactStatus::Error,
                            latency_ms,
                            error: Some(format!("Parse error: {}", parse_err)),
                        });
                    }
                }
            }
            Err(TransportError::NotFound) => {
                contacted.push(ProviderContactInfo {
                    provider: provider.to_string(),
                    status: ContactStatus::NotFound,
                    latency_ms,
                    error: None,
                });
            }
            Err(limit @ TransportError::LimitReached { .. }) => {
                contacted.push(ProviderContactInfo {
                    provider: provider.to_string(),
                    status: ContactStatus::RateLimited,
                    latency_ms,
                    error: Some(limit.to_string()),
                });
            }
            Err(err) => {
                contacted.push(ProviderContactInfo {
                    provider: provider.to_string(),
                    status: ContactStatus::Error,
                    latency_ms,
                    error: Some(err.to_string()),
                });
            }
        }
    }

    let mut merged = merge_metadata_results(resolved_candidates, contacted);

    // Ensure canonical identifiers from input are present
    match parsed.kind {
        IdentifierKind::Doi => {
            if merged.doi.is_none() {
                merged.doi = Some(parsed.normalized.clone());
            }
            if merged.url.is_none() {
                merged.url = parsed.canonical_url.clone();
            }
        }
        IdentifierKind::Arxiv => {
            if merged.arxiv_id.is_none() {
                merged.arxiv_id = Some(parsed.normalized.clone());
            }
            if merged.url.is_none() {
                merged.url = parsed.canonical_url.clone();
            }
        }
        IdentifierKind::Pmid => {
            if merged.pmid.is_none() {
                merged.pmid = Some(parsed.normalized.clone());
            }
            if merged.url.is_none() {
                merged.url = parsed.canonical_url.clone();
            }
        }
        IdentifierKind::Pmcid => {
            if merged.url.is_none() {
                merged.url = parsed.canonical_url.clone();
            }
        }
        IdentifierKind::Isbn => {
            if merged.isbn.is_none() {
                merged.isbn = Some(parsed.normalized.clone());
            }
        }
        IdentifierKind::Url => {}
    }

    Ok(merged)
}

pub(crate) fn parse_provider_body(
    provider: &str,
    identifier_val: &str,
    body: &str,
) -> Result<ResolvedMetadata, String> {
    match provider {
        "crossref" => providers::crossref::parse_crossref_json(body),
        "openalex" => providers::openalex::parse_openalex_json(body),
        "arxiv" => providers::arxiv::parse_arxiv_atom(body),
        "pubmed" => providers::pubmed::parse_pubmed_json(body, identifier_val),
        "openlibrary" => providers::openlibrary::parse_openlibrary_json(body, identifier_val),
        "googlebooks" => providers::googlebooks::parse_googlebooks_json(body, identifier_val),
        "unpaywall" => providers::unpaywall::parse_unpaywall_json(body),
        _ => Err(format!("Unknown provider {}", provider)),
    }
}
