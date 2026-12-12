// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use regex::Regex;
use rusqlite::{params, Connection};
use std::sync::OnceLock;

static DOI_REGEX: OnceLock<Regex> = OnceLock::new();

fn get_doi_regex() -> &'static Regex {
    DOI_REGEX.get_or_init(|| {
        Regex::new(r"(?i)\b10\.\d{4,9}/[-._;()/:A-Za-z0-9]+\b").expect("Valid DOI regex")
    })
}

pub fn sniff_doi(text: &str) -> Option<String> {
    get_doi_regex()
        .find(text)
        .map(|m| m.as_str().trim_end_matches('.').to_lowercase())
}

pub fn sniff_title(text: &str) -> Option<String> {
    for line in text.lines() {
        let trimmed = line.trim();
        // Skip empty lines, headers, DOIs, URLs, volume markers
        if trimmed.is_empty()
            || trimmed.len() < 5
            || trimmed.starts_with("http")
            || trimmed.starts_with("doi:")
            || trimmed.starts_with("DOI:")
            || trimmed.starts_with("ISSN")
            || trimmed.starts_with("ISBN")
            || trimmed.starts_with("Vol.")
            || trimmed.starts_with("Page ")
            || trimmed.chars().all(|c| c.is_numeric() || c.is_whitespace())
        {
            continue;
        }

        // Clean trailing punctuation
        let clean = trimmed.trim_matches(|c: char| c == ':' || c == '-' || c == '|');
        if clean.len() >= 5 {
            return Some(clean.to_string());
        }
    }
    None
}

pub fn sniff_metadata(first_page_text: &str) -> (Option<String>, Option<String>) {
    let doi = sniff_doi(first_page_text);
    let title = sniff_title(first_page_text);
    (doi, title)
}

pub fn find_reference_by_sniffed_doi(
    conn: &Connection,
    workspace_id: &str,
    doi: &str,
) -> Option<String> {
    let normalized = doi.trim().to_lowercase();
    conn.query_row(
        r#"
        SELECT reference_id FROM reference_identifier
        WHERE workspace_id = ?1 AND identifier_type = 'doi' AND normalized_value = ?2 AND deleted_at IS NULL
        LIMIT 1;
        "#,
        params![workspace_id, normalized],
        |row| row.get(0),
    )
    .ok()
    .or_else(|| {
        conn.query_row(
            r#"
            SELECT id FROM reference
            WHERE workspace_id = ?1 AND lower(trim(doi)) = ?2 AND deleted_at IS NULL
            LIMIT 1;
            "#,
            params![workspace_id, normalized],
            |row| row.get(0),
        )
        .ok()
    })
}
