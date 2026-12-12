// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The citation guard (prompt 6.7).
//!
//! Writing help never adds a citation. Before a request is sent, every citation (and every other
//! inline object) in the selection is replaced by an opaque marker such as `⟦c1⟧`; the model sees
//! only the marker. The answer is then checked here, and the screen puts back the original
//! objects it kept, never anything the model wrote:
//!
//! - a marker the request did not contain is removed;
//! - a marker used twice is kept once;
//! - anything outside the markers that looks like a citation is removed: an author and year in
//!   brackets, a DOI, a numbered reference, a footnote, a reference list;
//! - for an action that must keep the person's words, a marker the answer left out makes the
//!   suggestion unusable, so a citation never disappears without the person knowing.

use std::collections::HashSet;
use std::sync::LazyLock;

use regex::{Captures, Regex};

const OPEN: char = '⟦';
const CLOSE: char = '⟧';

/// What the guard made of an answer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Guarded {
    pub text: String,
    /// Something that looks like a citation, and is not one the person had, was removed.
    pub removed_citation: bool,
    /// The markers of the request that the answer does not contain.
    pub missing: Vec<String>,
}

static MARKER: LazyLock<Regex> = LazyLock::new(|| Regex::new("⟦([^⟦⟧\\s]{1,12})⟧").expect("regex"));

static FOOTNOTE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\[\^[^\]\n]{0,80}\]|\^\[[^\]\n]{0,300}\]").expect("regex"));

/// A superscript number straight after punctuation is a footnote mark ("...so.¹"). One after a
/// letter or digit ("m²", "10³") is arithmetic and stays.
static SUPERSCRIPT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"([.!?,;:\)\u{201D}\u{2019}\x22])[\u{00B9}\u{00B2}\u{00B3}\u{2070}-\u{2079}]+")
        .expect("regex")
});

static NUMBERED: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\[\s*\d{1,3}(?:\s*[,;\u{2013}\u{2014}-]\s*\d{1,3})*\s*\]").expect("regex")
});

static DOI: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)(?:https?://(?:dx\.)?doi\.org/|doi:\s*)?\b10\.\d{4,9}/[^\s\]\)>]+")
        .expect("regex")
});

/// `(...)` or `[...]` with nothing nested inside.
static BRACKETED: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"[\(\[]([^\(\)\[\]\n]{1,200})[\)\]]").expect("regex"));

/// One author-year citation: names, a year, and maybe a page.
static AUTHOR_YEAR: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(concat!(
        r"^\s*(?:(?:see|e\.g\.|cf\.|also|i\.e\.)[,.]?\s+)?",
        r"\p{Lu}[\p{L}'\u{2019}\-]*",
        r"(?:\s*(?:,|&|and|et al\.?|\.)\s*(?:\p{Lu}[\p{L}'\u{2019}\-]*\.?)?)*",
        r"[\s,]*(?:1[5-9]|20)\d{2}[a-z]?",
        r"(?:\s*,\s*(?:pp?\.\s*)?\d[\d\u{2013}\-]*)?\s*$",
    ))
    .expect("regex")
});

/// "Smith (2020)", "Smith et al. (2020)", "Smith and Lee (2020)".
static NARRATIVE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(concat!(
        r"\p{Lu}[\p{L}'\u{2019}\-]+",
        r"(?:\s+et al\.?|\s+(?:and|&)\s+\p{Lu}[\p{L}'\u{2019}\-]+)?",
        r"\s*\(\s*(?:1[5-9]|20)\d{2}[a-z]?\s*\)",
    ))
    .expect("regex")
});

static LIST_HEADING: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?im)^[ \t]*(?:#+[ \t]*)?(?:\*\*)?(?:references|bibliography|works cited|sources|citations)(?:\*\*)?[ \t]*:?[ \t]*$")
        .expect("regex")
});

/// A numbered or bracketed entry of a reference list: "[3] Smith, J. ..." or "3. Smith, J. ...".
static LIST_ENTRY: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?m)^[ \t]*(?:\[\d{1,3}\]|\d{1,3}\.)[ \t]+\p{Lu}[\p{L}'\u{2019}\-]+,[ \t]+\p{Lu}\..*$\n?",
    )
    .expect("regex")
});

/// Marker text for the request's objects: `⟦` + the id + `⟧`.
pub fn marker(id: &str) -> String {
    format!("{OPEN}{id}{CLOSE}")
}

/// The ids of the markers in a text, in order, repeats included.
pub fn markers_in(text: &str) -> Vec<String> {
    MARKER
        .captures_iter(text)
        .map(|c| c[1].to_string())
        .collect()
}

/// Whether an id is one the screen may make: a letter or digit, up to 12 of them.
pub fn is_valid_id(id: &str) -> bool {
    !id.is_empty() && id.chars().count() <= 12 && id.chars().all(|c| c.is_ascii_alphanumeric())
}

/// Removes every match of `re`, noting that something was taken out.
fn remove_all(re: &Regex, text: String, removed: &mut bool) -> String {
    if re.is_match(&text) {
        *removed = true;
        re.replace_all(&text, "").into_owned()
    } else {
        text
    }
}

fn strip_in_plain(plain: &str, removed: &mut bool) -> String {
    let mut text = remove_all(&FOOTNOTE, plain.to_string(), removed);
    if SUPERSCRIPT.is_match(&text) {
        *removed = true;
        text = SUPERSCRIPT.replace_all(&text, "$1").into_owned();
    }
    text = remove_all(&DOI, text, removed);
    text = remove_all(&NUMBERED, text, removed);
    text = remove_all(&NARRATIVE, text, removed);
    if BRACKETED.is_match(&text) {
        let replaced = BRACKETED.replace_all(&text, |caps: &Captures| {
            let inner = &caps[1];
            if inner.split(';').all(|part| AUTHOR_YEAR.is_match(part)) {
                *removed = true;
                String::new()
            } else {
                caps[0].to_string()
            }
        });
        text = replaced.into_owned();
    }
    text
}

/// Tidies the gaps a removal leaves: doubled spaces and a space before punctuation.
fn tidy(text: &str) -> String {
    static SPACES: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[ \t]{2,}").expect("regex"));
    static BEFORE_PUNCT: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"[ \t]+([.,;:!?])").expect("regex"));
    let spaced = SPACES.replace_all(text, " ");
    let punct = BEFORE_PUNCT.replace_all(&spaced, "$1");
    punct
        .lines()
        .map(str::trim_end)
        .collect::<Vec<_>>()
        .join("\n")
        .trim()
        .to_string()
}

/// Checks an answer. `expected` are the marker ids the request contained; with `require_all` an
/// id the answer left out is reported in `missing`.
pub fn guard(answer: &str, expected: &[String], require_all: bool) -> Guarded {
    let mut removed = false;
    let mut text = answer.to_string();

    // A reference list at the end, and entries of one anywhere.
    if let Some(heading) = LIST_HEADING.find(&text) {
        text.truncate(heading.start());
        removed = true;
    }
    if LIST_ENTRY.is_match(&text) {
        text = LIST_ENTRY.replace_all(&text, "").into_owned();
        removed = true;
    }

    let allowed: HashSet<&str> = expected.iter().map(String::as_str).collect();
    let mut seen: HashSet<String> = HashSet::new();
    let mut out = String::new();
    let mut last = 0;
    for found in MARKER.captures_iter(&text) {
        let whole = found.get(0).expect("whole match");
        out.push_str(&strip_in_plain(&text[last..whole.start()], &mut removed));
        let id = &found[1];
        if allowed.contains(id) {
            if seen.insert(id.to_string()) {
                out.push_str(whole.as_str());
            }
        } else {
            removed = true;
        }
        last = whole.end();
    }
    out.push_str(&strip_in_plain(&text[last..], &mut removed));

    let missing = if require_all {
        expected
            .iter()
            .filter(|id| !seen.contains(id.as_str()))
            .cloned()
            .collect()
    } else {
        Vec::new()
    };
    Guarded {
        text: tidy(&out),
        removed_citation: removed,
        missing,
    }
}
