// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::models::AddCreatorInput;
use crate::resolvers::transport::{HttpResponse, Transport, TransportError};
use crate::resolvers::types::ResolvedMetadata;
use quick_xml::events::Event;
use quick_xml::reader::Reader;

pub fn parse_arxiv_atom(xml: &str) -> Result<ResolvedMetadata, String> {
    let mut reader = Reader::from_str(xml);
    reader.config_mut().trim_text(true);

    let mut meta = ResolvedMetadata {
        item_type: "preprint".to_string(),
        ..Default::default()
    };
    meta.provenance
        .insert("provider".to_string(), "arxiv".to_string());
    meta.provenance
        .insert("item_type".to_string(), "arxiv".to_string());

    let mut in_entry = false;
    let mut current_tag = String::new();
    let mut in_author = false;
    let mut current_author_name = String::new();
    let mut creators = Vec::new();

    let mut buf = Vec::new();

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(ref e)) | Ok(Event::Empty(ref e)) => {
                let name = e.name().as_ref().to_string();
                if name == "entry" {
                    in_entry = true;
                } else if in_entry {
                    if name == "author" {
                        in_author = true;
                        current_author_name.clear();
                    } else if name == "link" {
                        // Check attributes for pdf
                        let mut is_pdf = false;
                        let mut href = String::new();
                        for attr in e.attributes().flatten() {
                            let key = attr.key.as_ref();
                            let val = attr.value.as_ref();
                            if (key == "title" && val == "pdf")
                                || (key == "type" && val == "application/pdf")
                            {
                                is_pdf = true;
                            } else if key == "href" {
                                href = val.to_string();
                            }
                        }
                        if is_pdf && !href.is_empty() {
                            meta.open_access_pdf_url = Some(href);
                            meta.provenance
                                .insert("open_access_pdf_url".to_string(), "arxiv".to_string());
                        }
                    }
                    current_tag = name;
                }
            }
            Ok(Event::End(ref e)) => {
                let name = e.name().as_ref().to_string();
                if name == "entry" {
                    break; // Just take first entry
                } else if name == "author" {
                    in_author = false;
                    if !current_author_name.trim().is_empty() {
                        let name_str = current_author_name.trim();
                        let parts: Vec<&str> = name_str.split_whitespace().collect();
                        let (first, last) = if parts.len() > 1 {
                            (
                                Some(parts[..parts.len() - 1].join(" ")),
                                Some(parts[parts.len() - 1].to_string()),
                            )
                        } else {
                            (None, Some(name_str.to_string()))
                        };
                        creators.push(AddCreatorInput {
                            creator_type: "author".to_string(),
                            first_name: first,
                            last_name: last,
                            literal_name: None,
                            orcid: None,
                            position: Some(creators.len() as i32),
                        });
                    }
                }
                current_tag.clear();
            }
            Ok(Event::Text(ref e)) => {
                if in_entry {
                    let text = e.as_ref();
                    if in_author && current_tag == "name" {
                        current_author_name.push_str(text);
                    } else if current_tag == "title" {
                        // Collapse consecutive whitespace and newlines
                        let cleaned = text.split_whitespace().collect::<Vec<&str>>().join(" ");
                        if !cleaned.is_empty() {
                            meta.title = cleaned;
                            meta.provenance
                                .insert("title".to_string(), "arxiv".to_string());
                        }
                    } else if current_tag == "summary" {
                        let cleaned = text.split_whitespace().collect::<Vec<&str>>().join(" ");
                        if !cleaned.is_empty() {
                            meta.abstract_text = Some(cleaned);
                            meta.provenance
                                .insert("abstract_text".to_string(), "arxiv".to_string());
                        }
                    } else if current_tag == "published" {
                        if text.len() >= 10 {
                            meta.date = Some(text[..10].to_string());
                            meta.provenance
                                .insert("date".to_string(), "arxiv".to_string());
                        }
                    } else if current_tag == "id" {
                        // e.g. http://arxiv.org/abs/2301.12345v1
                        meta.url = Some(text.trim().to_string());
                        meta.provenance
                            .insert("url".to_string(), "arxiv".to_string());
                        if let Some(idx) = text.rfind('/') {
                            let id_part = &text[idx + 1..];
                            meta.arxiv_id = Some(id_part.trim().to_lowercase());
                            meta.provenance
                                .insert("arxiv_id".to_string(), "arxiv".to_string());
                        }
                    } else if (current_tag == "arxiv:doi" || current_tag == "doi")
                        && !text.trim().is_empty()
                    {
                        meta.doi = Some(text.trim().to_lowercase());
                        meta.provenance
                            .insert("doi".to_string(), "arxiv".to_string());
                    } else if (current_tag == "arxiv:journal_ref" || current_tag == "journal_ref")
                        && !text.trim().is_empty()
                    {
                        meta.publication_title = Some(text.trim().to_string());
                        meta.provenance
                            .insert("publication_title".to_string(), "arxiv".to_string());
                    }
                }
            }
            Ok(Event::Eof) => break,
            Err(e) => return Err(format!("XML parse error: {}", e)),
            _ => {}
        }
        buf.clear();
    }

    if !creators.is_empty() {
        meta.creators = creators;
        meta.provenance
            .insert("creators".to_string(), "arxiv".to_string());
    }

    if meta.title.is_empty() {
        return Err("No valid entry found in arXiv response".to_string());
    }

    Ok(meta)
}

/// Every entry of an arXiv answer, each read as a single entry is.
pub fn parse_arxiv_entries(xml: &str) -> Vec<ResolvedMetadata> {
    let mut found = Vec::new();
    let mut rest = xml;
    while let Some(start) = rest.find("<entry>") {
        let Some(len) = rest[start..].find("</entry>") else {
            break;
        };
        let end = start + len + "</entry>".len();
        if let Ok(meta) = parse_arxiv_atom(&format!("<feed>{}</feed>", &rest[start..end])) {
            found.push(meta);
        }
        rest = &rest[end..];
    }
    found
}

/// Searches arXiv by title. Only the title words are sent.
pub async fn search_arxiv(
    transport: &dyn Transport,
    title: &str,
) -> Result<HttpResponse, TransportError> {
    let words: String = title
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == ' ' {
                c
            } else {
                ' '
            }
        })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    let url = format!(
        "https://export.arxiv.org/api/query?search_query=ti:%22{}%22&max_results=5",
        url::form_urlencoded::byte_serialize(words.as_bytes()).collect::<String>()
    );
    transport
        .fetch("arxiv", &url, &[("Accept", "application/atom+xml")])
        .await
}

pub async fn resolve_arxiv(
    transport: &dyn Transport,
    arxiv_id: &str,
) -> Result<HttpResponse, TransportError> {
    let url = format!("https://export.arxiv.org/api/query?id_list={}", arxiv_id);
    let headers = [("Accept", "application/atom+xml")];
    transport.fetch("arxiv", &url, &headers).await
}
