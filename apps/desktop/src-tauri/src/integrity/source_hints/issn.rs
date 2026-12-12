// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! ISSNs: reading them, checking their check digit, and keeping them with a reference.

use std::sync::OnceLock;

use regex::Regex;
use rusqlite::{params, Connection};

use crate::error::AppError;
use crate::models::{generate_hlc, generate_uuidv7, now_rfc3339};

/// The type under which an ISSN is kept in `reference_identifier`. It names a journal, not a work,
/// so it is never used to decide that two references are the same.
pub const IDENTIFIER_TYPE: &str = "issn";

/// `NNNN-NNNN` with a correct check digit, or nothing.
pub fn normalize(raw: &str) -> Option<String> {
    let chars: Vec<char> = raw
        .trim()
        .chars()
        .filter(|c| !matches!(c, '-' | ' ' | '\u{2010}' | '\u{2013}'))
        .map(|c| c.to_ascii_uppercase())
        .collect();
    if chars.len() != 8 {
        return None;
    }
    let mut sum = 0;
    for (index, c) in chars[..7].iter().enumerate() {
        sum += c.to_digit(10)? * (8 - index as u32);
    }
    let check = match (11 - sum % 11) % 11 {
        10 => 'X',
        digit => char::from_digit(digit, 10)?,
    };
    (chars[7] == check).then(|| {
        let text: String = chars.iter().collect();
        format!("{}-{}", &text[..4], &text[4..])
    })
}

fn pattern() -> &'static Regex {
    static PATTERN: OnceLock<Regex> = OnceLock::new();
    PATTERN.get_or_init(|| Regex::new(r"\b\d{4}-?\d{3}[\dXx]\b").expect("a fixed pattern"))
}

/// The pieces of a text that are written like an ISSN, whether or not the check digit is right.
pub fn written_like(text: &str) -> impl Iterator<Item = &str> {
    pattern().find_iter(text).map(|m| m.as_str())
}

/// Every valid ISSN in a text, such as "0028-0836, 1476-4687", each once.
pub fn find_all(text: &str) -> Vec<String> {
    let mut found: Vec<String> = Vec::new();
    for candidate in written_like(text).filter_map(normalize) {
        if !found.contains(&candidate) {
            found.push(candidate);
        }
    }
    found
}

/// The ISSNs an import kept in `extra_fields` (Zotero writes `ISSN`).
pub fn from_extra_fields(extra_fields: Option<&str>) -> Vec<String> {
    let Some(Ok(serde_json::Value::Object(map))) =
        extra_fields.map(serde_json::from_str::<serde_json::Value>)
    else {
        return Vec::new();
    };
    let mut found = Vec::new();
    for (key, value) in &map {
        if key.eq_ignore_ascii_case(IDENTIFIER_TYPE) {
            if let Some(text) = value.as_str() {
                found.extend(find_all(text));
            }
        }
    }
    found
}

/// Keeps a journal's ISSNs with a reference that has none yet. An ISSN the reference already has
/// is never replaced.
pub fn add_if_none(
    conn: &Connection,
    workspace_id: &str,
    reference_id: &str,
    issns: &[String],
) -> Result<usize, AppError> {
    let valid: Vec<String> = issns.iter().filter_map(|i| normalize(i)).collect();
    if valid.is_empty() {
        return Ok(0);
    }
    let already: i64 = conn.query_row(
        "SELECT count(*) FROM reference_identifier \
         WHERE reference_id = ?1 AND identifier_type = ?2 AND deleted_at IS NULL",
        params![reference_id, IDENTIFIER_TYPE],
        |r| r.get(0),
    )?;
    if already > 0 {
        return Ok(0);
    }
    let now = now_rfc3339();
    let mut added: Vec<&String> = Vec::new();
    for issn in &valid {
        if added.contains(&issn) {
            continue;
        }
        conn.execute(
            "INSERT INTO reference_identifier (id, workspace_id, reference_id, identifier_type, \
             value, normalized_value, is_canonical, created_at, updated_at, deleted_at, hlc) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?5, 1, ?6, ?6, NULL, ?7)",
            params![
                generate_uuidv7(),
                workspace_id,
                reference_id,
                IDENTIFIER_TYPE,
                issn,
                now,
                generate_hlc("node0")
            ],
        )?;
        added.push(issn);
    }
    Ok(added.len())
}
