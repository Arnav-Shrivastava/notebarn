// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::resolvers::types::{ProviderContactInfo, ResolvedMetadata};

pub fn merge_metadata_results(
    results: Vec<ResolvedMetadata>,
    all_contacted: Vec<ProviderContactInfo>,
) -> ResolvedMetadata {
    let mut merged = ResolvedMetadata {
        providers_contacted: all_contacted,
        ..Default::default()
    };

    for item in results {
        let provider = item
            .provenance
            .get("provider")
            .cloned()
            .unwrap_or_else(|| "unknown".to_string());

        if merged.title.is_empty() && !item.title.is_empty() {
            merged.title = item.title;
            merged
                .provenance
                .insert("title".to_string(), provider.clone());
        }

        if merged.item_type == "journalArticle" && item.item_type != "journalArticle" {
            merged.item_type = item.item_type;
            merged
                .provenance
                .insert("item_type".to_string(), provider.clone());
        }

        if merged.publication_title.is_none() && item.publication_title.is_some() {
            merged.publication_title = item.publication_title;
            merged
                .provenance
                .insert("publication_title".to_string(), provider.clone());
        }

        if merged.date.is_none() && item.date.is_some() {
            merged.date = item.date;
            merged
                .provenance
                .insert("date".to_string(), provider.clone());
        }

        if merged.volume.is_none() && item.volume.is_some() {
            merged.volume = item.volume;
            merged
                .provenance
                .insert("volume".to_string(), provider.clone());
        }

        if merged.issue.is_none() && item.issue.is_some() {
            merged.issue = item.issue;
            merged
                .provenance
                .insert("issue".to_string(), provider.clone());
        }

        if merged.pages.is_none() && item.pages.is_some() {
            merged.pages = item.pages;
            merged
                .provenance
                .insert("pages".to_string(), provider.clone());
        }

        if merged.publisher.is_none() && item.publisher.is_some() {
            merged.publisher = item.publisher;
            merged
                .provenance
                .insert("publisher".to_string(), provider.clone());
        }

        if merged.language.is_none() && item.language.is_some() {
            merged.language = item.language;
            merged
                .provenance
                .insert("language".to_string(), provider.clone());
        }

        if merged.doi.is_none() && item.doi.is_some() {
            merged.doi = item.doi;
            merged
                .provenance
                .insert("doi".to_string(), provider.clone());
        }

        if merged.isbn.is_none() && item.isbn.is_some() {
            merged.isbn = item.isbn;
            merged
                .provenance
                .insert("isbn".to_string(), provider.clone());
        }

        if merged.arxiv_id.is_none() && item.arxiv_id.is_some() {
            merged.arxiv_id = item.arxiv_id;
            merged
                .provenance
                .insert("arxiv_id".to_string(), provider.clone());
        }

        if merged.pmid.is_none() && item.pmid.is_some() {
            merged.pmid = item.pmid;
            merged
                .provenance
                .insert("pmid".to_string(), provider.clone());
        }

        if merged.url.is_none() && item.url.is_some() {
            merged.url = item.url;
            merged
                .provenance
                .insert("url".to_string(), provider.clone());
        }

        if merged.abstract_text.is_none() && item.abstract_text.is_some() {
            merged.abstract_text = item.abstract_text;
            merged
                .provenance
                .insert("abstract_text".to_string(), provider.clone());
        }

        if merged.open_access_pdf_url.is_none() && item.open_access_pdf_url.is_some() {
            merged.open_access_pdf_url = item.open_access_pdf_url;
            merged
                .provenance
                .insert("open_access_pdf_url".to_string(), provider.clone());
        }

        for issn in item.issns {
            if !merged.issns.contains(&issn) {
                merged.issns.push(issn);
            }
        }

        if merged.creators.is_empty() && !item.creators.is_empty() {
            merged.creators = item.creators;
            merged
                .provenance
                .insert("creators".to_string(), provider.clone());
        }
    }

    merged
}
