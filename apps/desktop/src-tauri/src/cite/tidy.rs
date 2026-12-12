// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Puts right what the style engine gets wrong, before it reads a reference and after it has
//! written one.

use std::collections::HashMap;

use citationberg::json::{Item, Value};

use super::render::Run;

/// The engine reads a range written with one hyphen. BibTeX writes `377--387`, and people type
/// dashes and spaces; the engine would print those as they are, with each hyphen made a dash.
pub fn range(pages: &str) -> String {
    let mut out = String::with_capacity(pages.len());
    let mut dash = false;
    for c in pages.chars() {
        if matches!(c, '-' | '–' | '—') {
            out.truncate(out.trim_end().len());
            dash = true;
        } else if !(dash && c.is_whitespace()) {
            if std::mem::take(&mut dash) {
                out.push('-');
            }
            out.push(c);
        }
    }
    if dash {
        out.push('-');
    }
    out
}

const FIELDS: &[&str] = &[
    "title",
    "container-title",
    "publisher",
    "publisher-place",
    "genre",
];

/// Words written with a capital inside them, such as "PLoS", "eLife" and "mRNA". Where a style
/// asks for title or sentence case, the engine lowers every letter after a word's first.
pub struct Spellings(HashMap<String, String>);

impl Spellings {
    pub fn of<'a>(items: impl IntoIterator<Item = &'a Item>) -> Self {
        let mut words = HashMap::new();
        for item in items {
            for field in FIELDS {
                let Some(Value::String(text)) = item.0.get(*field) else {
                    continue;
                };
                for word in text.split(|c: char| !c.is_alphanumeric()) {
                    if capital_inside(word) && word.chars().any(char::is_lowercase) {
                        words.insert(word.to_lowercase(), word.to_string());
                    }
                }
            }
        }
        Self(words)
    }

    /// Gives those words their capitals back, and drops the comma the engine leaves after a year
    /// when a date has no month. Addresses and DOIs are left as they are.
    pub fn tidy(&self, runs: &mut [Run]) {
        for run in runs.iter_mut().filter(|run| run.url.is_none()) {
            let text: String = run
                .text
                .split_inclusive(char::is_whitespace)
                .map(|token| {
                    if is_address(token) {
                        token.to_string()
                    } else {
                        self.respell(token)
                    }
                })
                .collect();
            run.text = without_comma_after_year(&text);
        }
    }

    fn respell(&self, token: &str) -> String {
        let mut out = String::with_capacity(token.len());
        let mut rest = token;
        while !rest.is_empty() {
            let end = rest
                .find(|c: char| !c.is_alphanumeric())
                .unwrap_or(rest.len());
            let (word, after) = rest.split_at(end);
            match self.0.get(&word.to_lowercase()) {
                // A word with a capital inside was not lowered, or the style wants capitals.
                Some(written) if !capital_inside(word) => out.push_str(written),
                _ => out.push_str(word),
            }
            let gap = after
                .find(|c: char| c.is_alphanumeric())
                .unwrap_or(after.len());
            let (between, next) = after.split_at(gap);
            out.push_str(between);
            rest = next;
        }
        out
    }
}

fn capital_inside(word: &str) -> bool {
    word.chars().skip(1).any(char::is_uppercase)
}

fn is_address(token: &str) -> bool {
    let bare = token.trim_start_matches(|c: char| !c.is_alphanumeric());
    token.contains("://")
        || bare.starts_with("www.")
        || (bare.starts_with("10.") && bare.contains('/'))
}

/// "(2015,)" is what is left of "(2015, March 3)" when only the year is known.
fn without_comma_after_year(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find(",)") {
        let before = &rest[..at];
        let year = before
            .strip_suffix(|c: char| c.is_ascii_lowercase())
            .unwrap_or(before);
        let is_year = year.len() >= 4 && year.bytes().rev().take(4).all(|b| b.is_ascii_digit());
        out.push_str(before);
        out.push_str(if is_year { ")" } else { ",)" });
        rest = &rest[at + 2..];
    }
    out.push_str(rest);
    out
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn a_range_is_written_with_one_hyphen_however_it_arrived() {
        for pages in ["377-387", "377--387", "377---387", "377 – 387", "377—387"] {
            assert_eq!(range(pages), "377-387", "{pages}");
        }
        assert_eq!(range("12--15, 20"), "12-15, 20");
        assert_eq!(range("e124"), "e124");
        assert_eq!(range("100-"), "100-");
    }

    #[test]
    fn capitals_come_back_to_words_and_not_to_addresses() {
        let item: Item = serde_json::from_value(json!({
            "id": "a", "type": "article-journal", "title": "On mRNA", "container-title": "PLoS ONE"
        }))
        .expect("item");
        let spellings = Spellings::of([&item]);
        let mut runs = vec![
            Run::plain("On Mrna. Plos One, PLOS (2015,), see www.plos.org and 10.1371/plos.1 "),
            Run {
                url: Some("https://journals.plos.org".into()),
                ..Run::plain("https://journals.plos.org")
            },
        ];
        spellings.tidy(&mut runs);
        assert_eq!(
            runs[0].text,
            "On mRNA. PLoS One, PLOS (2015), see www.plos.org and 10.1371/plos.1 "
        );
        assert_eq!(runs[1].text, "https://journals.plos.org");
    }
}
