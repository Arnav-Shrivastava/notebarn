// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::models::Creator;
use std::collections::{HashMap, HashSet};

pub const STOP_WORDS: &[&str] = &[
    "a",
    "about",
    "above",
    "after",
    "again",
    "against",
    "all",
    "am",
    "an",
    "and",
    "any",
    "are",
    "as",
    "at",
    "be",
    "because",
    "been",
    "before",
    "being",
    "below",
    "between",
    "both",
    "but",
    "by",
    "can",
    "did",
    "do",
    "does",
    "doing",
    "down",
    "during",
    "each",
    "few",
    "for",
    "from",
    "further",
    "had",
    "has",
    "have",
    "having",
    "he",
    "her",
    "here",
    "hers",
    "herself",
    "him",
    "himself",
    "his",
    "how",
    "if",
    "in",
    "into",
    "is",
    "it",
    "its",
    "itself",
    "just",
    "me",
    "more",
    "most",
    "my",
    "myself",
    "no",
    "nor",
    "not",
    "now",
    "of",
    "off",
    "on",
    "once",
    "only",
    "or",
    "other",
    "our",
    "ours",
    "ourselves",
    "out",
    "over",
    "own",
    "same",
    "she",
    "should",
    "so",
    "some",
    "such",
    "than",
    "that",
    "the",
    "their",
    "theirs",
    "them",
    "themselves",
    "then",
    "there",
    "these",
    "they",
    "this",
    "those",
    "through",
    "to",
    "too",
    "under",
    "until",
    "up",
    "very",
    "was",
    "we",
    "were",
    "what",
    "when",
    "where",
    "which",
    "while",
    "who",
    "whom",
    "why",
    "with",
    "would",
    "you",
    "your",
    "yours",
    "yourself",
    "yourselves",
];

pub fn extract_year(date_str: Option<&str>) -> String {
    if let Some(s) = date_str {
        let bytes = s.as_bytes();
        if bytes.len() >= 4 {
            for i in 0..=(bytes.len() - 4) {
                let slice = &bytes[i..i + 4];
                if ((slice[0] == b'1' && (slice[1] == b'8' || slice[1] == b'9'))
                    || (slice[0] == b'2' && slice[1] == b'0'))
                    && slice[2].is_ascii_digit()
                    && slice[3].is_ascii_digit()
                {
                    let prev_ok = i == 0 || !bytes[i - 1].is_ascii_alphanumeric();
                    let next_ok = (i + 4) == bytes.len() || !bytes[i + 4].is_ascii_alphanumeric();
                    if prev_ok && next_ok {
                        return std::str::from_utf8(slice).unwrap_or("nodate").to_string();
                    }
                }
            }
        }
    }
    "nodate".to_string()
}

pub fn extract_author(creators: &[Creator]) -> String {
    for c in creators {
        if let Some(ref last) = c.last_name {
            let clean: String = last
                .chars()
                .filter(|ch| ch.is_alphanumeric())
                .collect::<String>()
                .to_lowercase();
            if !clean.is_empty() {
                return clean;
            }
        }
        if let Some(ref literal) = c.literal_name {
            let first_word = literal
                .split_whitespace()
                .next()
                .unwrap_or("")
                .chars()
                .filter(|ch| ch.is_alphanumeric())
                .collect::<String>()
                .to_lowercase();
            if !first_word.is_empty() {
                return first_word;
            }
        }
    }
    "unknown".to_string()
}

pub fn extract_titleword(title: &str) -> String {
    for word in title.split(|c: char| !c.is_alphanumeric()) {
        let lower = word.to_lowercase();
        if !lower.is_empty() && !STOP_WORDS.contains(&lower.as_str()) && lower.len() >= 3 {
            return lower;
        }
    }
    // Fallback: take first non-empty word if all were filtered
    for word in title.split(|c: char| !c.is_alphanumeric()) {
        let lower = word.to_lowercase();
        if !lower.is_empty() {
            return lower;
        }
    }
    "item".to_string()
}

pub fn generate_base_key(
    pattern: &str,
    creators: &[Creator],
    date: Option<&str>,
    title: &str,
) -> String {
    let author = extract_author(creators);
    let year = extract_year(date);
    let titleword = extract_titleword(title);

    match pattern {
        "authorYYYY" => format!("{author}{year}"),
        "authorTitleYYYY" => format!("{author}{titleword}{year}"),
        _ => format!("{author}{year}{titleword}"), // default authorYYYYtitleword
    }
}

pub fn generate_collision_safe_citation_key_with_cache(
    pattern: &str,
    creators: &[Creator],
    date: Option<&str>,
    title: &str,
    existing_keys: &mut HashSet<String>,
    counter_map: &mut HashMap<String, usize>,
) -> String {
    let base = generate_base_key(pattern, creators, date, title);
    if !existing_keys.contains(&base) {
        existing_keys.insert(base.clone());
        return base;
    }

    let next_idx = counter_map.entry(base.clone()).or_insert(0);
    loop {
        let suffix = disambiguation_suffix(*next_idx);
        *next_idx += 1;
        let candidate = format!("{base}{suffix}");
        if !existing_keys.contains(&candidate) {
            existing_keys.insert(candidate.clone());
            return candidate;
        }
    }
}

fn disambiguation_suffix(mut idx: usize) -> String {
    let mut s = String::new();
    loop {
        let rem = (idx % 26) as u8;
        s.push((b'a' + rem) as char);
        if idx < 26 {
            break;
        }
        idx = (idx / 26) - 1;
    }
    s.chars().rev().collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// One key against a set that stays as it is.
    fn generate_collision_safe_citation_key(
        pattern: &str,
        creators: &[Creator],
        date: Option<&str>,
        title: &str,
        existing_keys: &HashSet<String>,
    ) -> String {
        generate_collision_safe_citation_key_with_cache(
            pattern,
            creators,
            date,
            title,
            &mut existing_keys.clone(),
            &mut HashMap::new(),
        )
    }

    #[test]
    fn test_citation_key_default_pattern() {
        let creators = vec![Creator {
            id: "1".to_string(),
            workspace_id: "w1".to_string(),
            reference_id: "r1".to_string(),
            creator_type: "author".to_string(),
            first_name: Some("Austin G.".to_string()),
            last_name: Some("Fowler".to_string()),
            literal_name: None,
            orcid: None,
            position: 0,
            created_at: "".to_string(),
            updated_at: "".to_string(),
            deleted_at: None,
            hlc: "".to_string(),
        }];

        let existing = HashSet::new();
        let key = generate_collision_safe_citation_key(
            "authorYYYYtitleword",
            &creators,
            Some("2012-10-15"),
            "Surface codes: Towards practical large-scale quantum computation",
            &existing,
        );
        assert_eq!(key, "fowler2012surface");
    }

    #[test]
    fn test_citation_key_collision_avoidance() {
        let creators = vec![Creator {
            id: "1".to_string(),
            workspace_id: "w1".to_string(),
            reference_id: "r1".to_string(),
            creator_type: "author".to_string(),
            first_name: Some("Leslie".to_string()),
            last_name: Some("Lamport".to_string()),
            literal_name: None,
            orcid: None,
            position: 0,
            created_at: "".to_string(),
            updated_at: "".to_string(),
            deleted_at: None,
            hlc: "".to_string(),
        }];

        let mut existing = HashSet::new();
        existing.insert("lamport1978time".to_string());

        let key1 = generate_collision_safe_citation_key(
            "authorYYYYtitleword",
            &creators,
            Some("1978"),
            "Time, Clocks, and the Ordering of Events in a Distributed System",
            &existing,
        );
        assert_eq!(key1, "lamport1978timea");

        existing.insert("lamport1978timea".to_string());
        let key2 = generate_collision_safe_citation_key(
            "authorYYYYtitleword",
            &creators,
            Some("1978"),
            "Time, Clocks, and the Ordering of Events in a Distributed System",
            &existing,
        );
        assert_eq!(key2, "lamport1978timeb");
    }
}
