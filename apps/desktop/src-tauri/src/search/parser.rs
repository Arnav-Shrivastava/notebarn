// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::models::{SearchFilters, SearchScope};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedSearchQuery {
    pub raw_query: String,
    pub terms: Vec<String>,
    pub phrases: Vec<String>,
    pub negated_terms: Vec<String>,
    pub author: Option<String>,
    pub year_min: Option<i32>,
    pub year_max: Option<i32>,
    pub tag: Option<String>,
    pub collection_id: Option<String>,
    pub item_type: Option<String>,
    pub status: Option<String>,
    pub scopes: Vec<SearchScope>,
}

impl ParsedSearchQuery {
    pub fn parse(
        raw_query: &str,
        default_scopes: Option<Vec<SearchScope>>,
        override_filters: Option<SearchFilters>,
    ) -> Self {
        let mut terms = Vec::new();
        let mut phrases = Vec::new();
        let mut negated_terms = Vec::new();
        let mut author = None;
        let mut year_min = None;
        let mut year_max = None;
        let mut tag = None;
        let mut collection_id = None;
        let mut item_type = None;
        let mut status = None;
        let mut explicit_scopes = Vec::new();

        // Tokenize query respecting quotes
        let tokens = tokenize(raw_query);

        for token in tokens {
            let token_trimmed = token.trim();
            if token_trimmed.is_empty() {
                continue;
            }

            if let Some(val) = token_trimmed.strip_prefix("author:") {
                author = Some(strip_quotes(val).to_string());
            } else if let Some(val) = token_trimmed.strip_prefix("tag:") {
                tag = Some(strip_quotes(val).to_string());
            } else if let Some(val) = token_trimmed.strip_prefix("collection:") {
                collection_id = Some(strip_quotes(val).to_string());
            } else if let Some(val) = token_trimmed.strip_prefix("type:") {
                item_type = Some(strip_quotes(val).to_string());
            } else if let Some(val) = token_trimmed.strip_prefix("status:") {
                status = Some(strip_quotes(val).to_string());
            } else if let Some(val) = token_trimmed.strip_prefix("scope:") {
                let s = strip_quotes(val).to_lowercase();
                match s.as_str() {
                    "library" | "references" | "items" => {
                        explicit_scopes.push(SearchScope::Library)
                    }
                    "pdf" | "pdf_text" | "text" => explicit_scopes.push(SearchScope::PdfText),
                    "highlight" | "highlights" | "cards" => {
                        explicit_scopes.push(SearchScope::Highlight)
                    }
                    "note" | "notes" => explicit_scopes.push(SearchScope::Note),
                    "page" | "pages" => explicit_scopes.push(SearchScope::Page),
                    _ => {}
                }
            } else if let Some(val) = token_trimmed.strip_prefix("year:") {
                let clean_val = strip_quotes(val);
                if let Some((start_s, end_s)) = clean_val.split_once("..") {
                    if let Ok(s) = start_s.trim().parse::<i32>() {
                        year_min = Some(s);
                    }
                    if let Ok(e) = end_s.trim().parse::<i32>() {
                        year_max = Some(e);
                    }
                } else if let Ok(y) = clean_val.parse::<i32>() {
                    year_min = Some(y);
                    year_max = Some(y);
                }
            } else if let Some(val) = token_trimmed.strip_prefix('-') {
                let term = strip_quotes(val);
                if !term.is_empty() {
                    negated_terms.push(term.to_string());
                }
            } else if token_trimmed.starts_with('"')
                && token_trimmed.ends_with('"')
                && token_trimmed.len() >= 2
            {
                let phrase = &token_trimmed[1..token_trimmed.len() - 1];
                if !phrase.trim().is_empty() {
                    phrases.push(phrase.trim().to_string());
                }
            } else {
                terms.push(token_trimmed.to_string());
            }
        }

        // Apply override filters if passed from UI
        if let Some(f) = override_filters {
            if f.collection_id.is_some() {
                collection_id = f.collection_id;
            }
            if f.tag.is_some() {
                tag = f.tag;
            }
            if f.year_min.is_some() {
                year_min = f.year_min;
            }
            if f.year_max.is_some() {
                year_max = f.year_max;
            }
            if f.author.is_some() {
                author = f.author;
            }
            if f.item_type.is_some() {
                item_type = f.item_type;
            }
            if f.status.is_some() {
                status = f.status;
            }
        }

        let scopes = if !explicit_scopes.is_empty() {
            explicit_scopes
        } else if let Some(s) = default_scopes {
            if s.is_empty() {
                all_scopes()
            } else {
                s
            }
        } else {
            all_scopes()
        };

        Self {
            raw_query: raw_query.to_string(),
            terms,
            phrases,
            negated_terms,
            author,
            year_min,
            year_max,
            tag,
            collection_id,
            item_type,
            status,
            scopes,
        }
    }

    /// Builds a sanitized SQLite FTS5 MATCH expression from terms, phrases, and negated terms.
    pub fn build_fts5_expression(&self) -> Option<String> {
        let mut clauses = Vec::new();

        // Exact phrases: "word1 word2"
        for phrase in &self.phrases {
            let sanitized = sanitize_fts_term(phrase);
            if !sanitized.is_empty() {
                clauses.push(format!("\"{sanitized}\""));
            }
        }

        // Positive terms with prefix wildcard support for as-you-type search
        for term in &self.terms {
            let sanitized = sanitize_fts_term(term);
            if has_word_characters(&sanitized) {
                // A single character is matched as is; longer terms match as a prefix.
                clauses.push(fts_word(&sanitized, sanitized.len() >= 2));
            }
        }

        // Negated terms: NOT term
        for neg in &self.negated_terms {
            let sanitized = sanitize_fts_term(neg);
            if has_word_characters(&sanitized) {
                clauses.push(format!("NOT {}", fts_word(&sanitized, false)));
            }
        }

        if clauses.is_empty() {
            None
        } else {
            Some(clauses.join(" "))
        }
    }

    /// Whether there are any search criteria specified at all
    pub fn is_empty(&self) -> bool {
        self.terms.is_empty()
            && self.phrases.is_empty()
            && self.negated_terms.is_empty()
            && self.author.is_none()
            && self.year_min.is_none()
            && self.year_max.is_none()
            && self.tag.is_none()
            && self.collection_id.is_none()
            && self.item_type.is_none()
            && self.status.is_none()
    }
}

pub fn all_scopes() -> Vec<SearchScope> {
    vec![
        SearchScope::Library,
        SearchScope::PdfText,
        SearchScope::Highlight,
        SearchScope::Note,
        SearchScope::Page,
    ]
}

fn tokenize(input: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut current = String::new();
    let mut in_quotes = false;
    let mut quote_char = '"';

    for ch in input.chars() {
        if (ch == '"' || ch == '\'') && !in_quotes {
            in_quotes = true;
            quote_char = ch;
            current.push(ch);
        } else if in_quotes && ch == quote_char {
            in_quotes = false;
            current.push(ch);
        } else if ch.is_whitespace() && !in_quotes {
            if !current.is_empty() {
                tokens.push(current);
                current = String::new();
            }
        } else {
            current.push(ch);
        }
    }

    if !current.is_empty() {
        tokens.push(current);
    }

    tokens
}

fn strip_quotes(s: &str) -> &str {
    let trimmed = s.trim();
    if (trimmed.starts_with('"') && trimmed.ends_with('"') && trimmed.len() >= 2)
        || (trimmed.starts_with('\'') && trimmed.ends_with('\'') && trimmed.len() >= 2)
    {
        &trimmed[1..trimmed.len() - 1]
    } else {
        trimmed
    }
}

/// Whether a term has anything to look for: a lone hyphen has no words in it.
fn has_word_characters(term: &str) -> bool {
    term.chars().any(char::is_alphanumeric)
}

/// One word of a search as FTS5 reads it. FTS5 treats a bare `-` as an operator, so a word with a
/// hyphen in it ("cost-of-living", "COVID-19") would be a syntax error. Quoted, it is a phrase of
/// the pieces the index splits it into, which is how the index stored it.
fn fts_word(term: &str, prefix: bool) -> String {
    let star = if prefix { "*" } else { "" };
    if term.contains('-') {
        format!("\"{term}\"{star}")
    } else {
        format!("{term}{star}")
    }
}

fn sanitize_fts_term(term: &str) -> String {
    term.chars()
        .filter(|c| c.is_alphanumeric() || c.is_whitespace() || *c == '_' || *c == '-')
        .collect::<String>()
        .trim()
        .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn titles_matching(expression: &str) -> Vec<String> {
        let conn = rusqlite::Connection::open_in_memory().unwrap();
        conn.execute_batch("CREATE VIRTUAL TABLE t USING fts5(title);")
            .unwrap();
        for title in [
            "The cost-of-living crisis",
            "COVID-19 and schools",
            "A state-of-the-art review",
            "Cost of living in cities",
            "Plain living",
        ] {
            conn.execute("INSERT INTO t(title) VALUES (?1)", [title])
                .unwrap();
        }
        let mut statement = conn
            .prepare("SELECT title FROM t WHERE t MATCH ?1 ORDER BY rowid")
            .unwrap();
        statement
            .query_map([expression], |r| r.get::<_, String>(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap()
    }

    fn matches(query: &str) -> Vec<String> {
        let expression = ParsedSearchQuery::parse(query, None, None)
            .build_fts5_expression()
            .expect("an expression");
        titles_matching(&expression)
    }

    #[test]
    fn words_with_hyphens_are_valid_searches_that_find_their_pages() {
        assert_eq!(
            matches("cost-of-living"),
            vec!["The cost-of-living crisis", "Cost of living in cities"]
        );
        assert_eq!(matches("COVID-19"), vec!["COVID-19 and schools"]);
        assert_eq!(
            matches("state-of-the-art"),
            vec!["A state-of-the-art review"]
        );
        assert_eq!(
            matches("state-of-the-a"),
            vec!["A state-of-the-art review"],
            "as you type"
        );
        assert_eq!(matches("covid-19 schools"), vec!["COVID-19 and schools"]);
    }

    #[test]
    fn a_negated_word_with_a_hyphen_is_valid_too() {
        assert_eq!(matches("living -cost-of-living"), vec!["Plain living"]);
    }

    #[test]
    fn a_lone_hyphen_is_not_a_search() {
        let q = ParsedSearchQuery::parse("living - cities", None, None);
        let expression = q.build_fts5_expression().expect("an expression");
        assert!(!expression.contains("\"-\""), "{expression}");
        assert_eq!(
            titles_matching(&expression),
            vec!["Cost of living in cities"]
        );
    }

    #[test]
    fn test_parse_operators_and_phrases() {
        let q = ParsedSearchQuery::parse(
            "quantum author:Einstein year:2020..2024 tag:physics -gravity \"wave mechanics\"",
            None,
            None,
        );

        assert_eq!(q.terms, vec!["quantum"]);
        assert_eq!(q.phrases, vec!["wave mechanics"]);
        assert_eq!(q.negated_terms, vec!["gravity"]);
        assert_eq!(q.author.as_deref(), Some("Einstein"));
        assert_eq!(q.year_min, Some(2020));
        assert_eq!(q.year_max, Some(2024));
        assert_eq!(q.tag.as_deref(), Some("physics"));

        let fts = q.build_fts5_expression().unwrap();
        assert!(fts.contains("\"wave mechanics\""));
        assert!(fts.contains("quantum*"));
        assert!(fts.contains("NOT gravity"));
    }

    #[test]
    fn test_parse_single_year() {
        let q = ParsedSearchQuery::parse("year:2022 attention", None, None);
        assert_eq!(q.year_min, Some(2022));
        assert_eq!(q.year_max, Some(2022));
        assert_eq!(q.terms, vec!["attention"]);
    }

    #[test]
    fn test_parse_explicit_scope() {
        let q = ParsedSearchQuery::parse("scope:pdf transformers", None, None);
        assert_eq!(q.scopes, vec![SearchScope::PdfText]);
        assert_eq!(q.terms, vec!["transformers"]);
    }
}
