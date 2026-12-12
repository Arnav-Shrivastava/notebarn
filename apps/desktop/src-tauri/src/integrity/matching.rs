// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Comparing a reference with a record from a public service. Pure: no network, no database.
//!
//! The result says, field by field, whether the two agree, and gives a title similarity. It does
//! not decide a status; `verify.rs` does that from these results and the services' answers.
//!
//! Every judgement here is "within tolerance", never "equal": case, accents, punctuation, "&" and
//! "and", a dropped subtitle, a truncated title, the order of authors, initials, abbreviated
//! journal names and a preprint's year are all read as the same thing written differently.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::thresholds::{
    TITLE_SAME, TRUNCATED_TITLE_MIN_WORDS, TYPO_TOLERANT_NAME_LEN, VENUE_SAME, WEIGHT_AUTHORS,
    WEIGHT_REST, WEIGHT_TITLE,
};
use crate::db::duplicates::{levenshtein_distance, string_similarity};

/// One author or other creator, as a name.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "WorkPerson")]
pub struct Person {
    pub family: Option<String>,
    pub given: Option<String>,
    /// A name that is not a person's (a group, a consortium), kept whole.
    pub literal: Option<String>,
}

impl Person {
    pub fn display(&self) -> String {
        if let Some(literal) = self.literal.as_deref().filter(|l| !l.trim().is_empty()) {
            return literal.trim().to_string();
        }
        match (self.given.as_deref(), self.family.as_deref()) {
            (Some(g), Some(f)) if !g.trim().is_empty() => format!("{} {}", g.trim(), f.trim()),
            (_, Some(f)) => f.trim().to_string(),
            (Some(g), None) => g.trim().to_string(),
            (None, None) => String::new(),
        }
    }
}

/// What is known about a work, from the person's reference or from a service.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "WorkRecord")]
pub struct Record {
    pub title: String,
    pub authors: Vec<Person>,
    /// The author list is cut short ("et al." or a limit of the service).
    pub authors_truncated: bool,
    pub year: Option<i32>,
    pub venue: Option<String>,
    pub volume: Option<String>,
    pub issue: Option<String>,
    pub pages: Option<String>,
    pub doi: Option<String>,
    pub arxiv_id: Option<String>,
    pub pmid: Option<String>,
    /// The journal's ISSNs, when a service gives them. Not compared.
    #[serde(default)]
    pub issns: Vec<String>,
    /// The Zotero-style item type: `journalArticle`, `preprint`, `book`, ...
    pub item_type: Option<String>,
    /// Which service this record came from, empty for the person's own reference.
    pub source: String,
}

impl Record {
    pub fn is_preprint(&self) -> bool {
        matches!(self.item_type.as_deref(), Some("preprint"))
            || self.arxiv_id.as_deref().is_some_and(|a| !a.is_empty())
                && self
                    .venue
                    .as_deref()
                    .map(fold)
                    .as_deref()
                    .unwrap_or("")
                    .contains("arxiv")
    }
}

/// The fields that are compared.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "CompareField")]
pub enum Field {
    Title,
    Authors,
    Year,
    Venue,
    Volume,
    Issue,
    Pages,
    Doi,
    ItemType,
}

impl Field {
    /// Whether a difference in this field makes the result "Details differ". An item type that
    /// two services spell differently is only noted.
    pub fn counts(self) -> bool {
        !matches!(self, Self::ItemType)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "FieldOutcome")]
pub enum Outcome {
    Same,
    Different,
    /// One side has no value, so nothing was compared.
    NotCompared,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct FieldDiff {
    pub field: Field,
    pub yours: Option<String>,
    pub theirs: Option<String>,
    pub outcome: Outcome,
    /// 0 to 1 where a similarity is meaningful (titles, authors, venues).
    pub similarity: Option<f64>,
    /// A short plain note on why the two were read as the same or different.
    pub note: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Comparison {
    pub fields: Vec<FieldDiff>,
    pub title_similarity: f64,
    /// The authors agree: `None` when either side has no authors.
    pub first_author_agrees: Option<bool>,
    pub overall: f64,
}

impl Comparison {
    pub fn field(&self, field: Field) -> Option<&FieldDiff> {
        self.fields.iter().find(|f| f.field == field)
    }

    /// The fields whose difference counts.
    pub fn differing(&self) -> Vec<&FieldDiff> {
        self.fields
            .iter()
            .filter(|f| f.outcome == Outcome::Different && f.field.counts())
            .collect()
    }

    /// Every compared field that counts agrees.
    pub fn all_agree(&self) -> bool {
        self.differing().is_empty()
    }
}

// ---- normalising --------------------------------------------------------------------------

/// Folds one lower-case character: an accent is taken off, a combining mark is dropped.
fn fold_char(c: char, out: &mut String) {
    match c {
        // Combining accents (a decomposed "é" is "e" and a combining mark).
        '\u{0300}'..='\u{036F}' => {}
        'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' | 'ā' | 'ă' | 'ą' => out.push('a'),
        'æ' => out.push_str("ae"),
        'ç' | 'ć' | 'ĉ' | 'ċ' | 'č' => out.push('c'),
        'ď' | 'đ' | 'ð' => out.push('d'),
        'è' | 'é' | 'ê' | 'ë' | 'ē' | 'ĕ' | 'ė' | 'ę' | 'ě' => out.push('e'),
        'ĝ' | 'ğ' | 'ġ' | 'ģ' => out.push('g'),
        'ĥ' | 'ħ' => out.push('h'),
        'ì' | 'í' | 'î' | 'ï' | 'ĩ' | 'ī' | 'ĭ' | 'į' | 'ı' => out.push('i'),
        'ĵ' => out.push('j'),
        'ķ' => out.push('k'),
        'ĺ' | 'ļ' | 'ľ' | 'ŀ' | 'ł' => out.push('l'),
        'ñ' | 'ń' | 'ņ' | 'ň' | 'ŉ' => out.push('n'),
        'ò' | 'ó' | 'ô' | 'õ' | 'ö' | 'ø' | 'ō' | 'ŏ' | 'ő' => out.push('o'),
        'œ' => out.push_str("oe"),
        'ŕ' | 'ŗ' | 'ř' => out.push('r'),
        'ś' | 'ŝ' | 'ş' | 'š' => out.push('s'),
        'ß' => out.push_str("ss"),
        'ţ' | 'ť' | 'ŧ' | 'þ' => out.push('t'),
        'ù' | 'ú' | 'û' | 'ü' | 'ũ' | 'ū' | 'ŭ' | 'ů' | 'ű' | 'ų' => out.push('u'),
        'ŵ' => out.push('w'),
        'ý' | 'ÿ' | 'ŷ' => out.push('y'),
        'ź' | 'ż' | 'ž' => out.push('z'),
        other => out.push(other),
    }
}

/// Words only: lower case, accents folded, "&" read as "and", every other mark a space, runs of
/// spaces made one.
pub fn fold(raw: &str) -> String {
    let lowered = raw.to_lowercase().replace('&', " and ");
    let mut folded = String::with_capacity(lowered.len());
    for c in lowered.chars() {
        fold_char(c, &mut folded);
    }
    let mut out = String::with_capacity(folded.len());
    let mut space = true;
    for c in folded.chars() {
        if c.is_alphanumeric() {
            out.push(c);
            space = false;
        } else if !space {
            out.push(' ');
            space = true;
        }
    }
    out.trim().to_string()
}

fn tokens(folded: &str) -> Vec<&str> {
    folded.split_whitespace().collect()
}

fn strip_article(folded: &str) -> String {
    for article in ["the ", "a ", "an "] {
        if let Some(rest) = folded.strip_prefix(article) {
            return rest.to_string();
        }
    }
    folded.to_string()
}

/// The main title: what comes before the first colon or dash that starts a subtitle.
fn main_title(raw: &str) -> &str {
    let mut cut = raw.len();
    for separator in [":", " – ", " — ", " - "] {
        if let Some(i) = raw.find(separator) {
            cut = cut.min(i);
        }
    }
    &raw[..cut]
}

/// The labels publishers put in front of the title of a retracted work, in the record they give
/// Crossref. The retraction is reported by the retraction alert; it is not a difference in details.
const RETRACTION_LABELS: [&str; 2] = ["retracted article:", "retracted:"];

fn without_retraction_label(raw: &str) -> &str {
    let title = raw.trim_start();
    RETRACTION_LABELS
        .iter()
        .find(|label| {
            title
                .get(..label.len())
                .is_some_and(|head| head.eq_ignore_ascii_case(label))
        })
        .map_or(raw, |label| title[label.len()..].trim_start())
}

fn title_forms(raw: &str) -> Vec<String> {
    let raw = without_retraction_label(raw);
    let full = strip_article(&fold(raw));
    let main = strip_article(&fold(main_title(raw)));
    let mut forms = vec![full];
    if !main.is_empty() && forms[0] != main {
        forms.push(main);
    }
    forms
}

fn dice(a: &[&str], b: &[&str]) -> f64 {
    if a.is_empty() || b.is_empty() {
        return 0.0;
    }
    let mut remaining: Vec<&str> = b.to_vec();
    let mut shared = 0usize;
    for word in a {
        if let Some(i) = remaining.iter().position(|w| w == word) {
            remaining.swap_remove(i);
            shared += 1;
        }
    }
    2.0 * shared as f64 / (a.len() + b.len()) as f64
}

fn pair_similarity(x: &str, y: &str) -> f64 {
    if x.is_empty() || y.is_empty() {
        return 0.0;
    }
    if x == y {
        return 1.0;
    }
    let (tx, ty) = (tokens(x), tokens(y));
    let (short, long) = if tx.len() <= ty.len() {
        (&tx, &ty)
    } else {
        (&ty, &tx)
    };
    // A title cut short ("... and") still reads as the same title when enough of it is there.
    if short.len() >= TRUNCATED_TITLE_MIN_WORDS && long[..short.len()] == short[..] {
        return TITLE_SAME;
    }
    0.5 * dice(&tx, &ty) + 0.5 * string_similarity(x, y)
}

/// How alike two titles are, 0 to 1. A subtitle after a colon, a leading article, case, accents,
/// punctuation, "&" and a "RETRACTED:" label make no difference; a truncated title scores as the
/// same.
pub fn title_similarity(a: &str, b: &str) -> f64 {
    let (fa, fb) = (title_forms(a), title_forms(b));
    let mut best = 0.0f64;
    for x in &fa {
        for y in &fb {
            best = best.max(pair_similarity(x, y));
        }
    }
    best
}

/// A family name as a key: folded, with the spaces and hyphens of "van der Berg" and
/// "Smith-Jones" taken out, so "Van der Berg" and "van derBerg" meet.
fn family_key(person: &Person) -> String {
    let name = person
        .family
        .as_deref()
        .filter(|f| !f.trim().is_empty())
        .or(person.literal.as_deref())
        .unwrap_or("");
    fold(name).replace(' ', "")
}

fn names_match(a: &str, b: &str) -> bool {
    if a.is_empty() || b.is_empty() {
        return false;
    }
    if a == b {
        return true;
    }
    let shorter = a.chars().count().min(b.chars().count());
    shorter >= TYPO_TOLERANT_NAME_LEN && levenshtein_distance(a, b) <= 1
}

fn authors_compare(mine: &Record, theirs: &Record) -> Option<(Outcome, f64, Option<bool>, String)> {
    let a: Vec<String> = mine
        .authors
        .iter()
        .map(family_key)
        .filter(|k| !k.is_empty())
        .collect();
    let b: Vec<String> = theirs
        .authors
        .iter()
        .map(family_key)
        .filter(|k| !k.is_empty())
        .collect();
    if a.is_empty() || b.is_empty() {
        return None;
    }
    let first = names_match(&a[0], &b[0]);
    // A list cut short on either side is judged by its first author.
    if mine.authors_truncated || theirs.authors_truncated {
        let outcome = if first {
            Outcome::Same
        } else {
            Outcome::Different
        };
        let note = if first {
            "One list is cut short; the first author is the same.".to_string()
        } else {
            "The first author differs.".to_string()
        };
        return Some((outcome, if first { 1.0 } else { 0.0 }, Some(first), note));
    }
    let a_in_b = a
        .iter()
        .filter(|x| b.iter().any(|y| names_match(x, y)))
        .count();
    let b_in_a = b
        .iter()
        .filter(|y| a.iter().any(|x| names_match(x, y)))
        .count();
    let union = (a.len() + b.len())
        .saturating_sub(a_in_b.min(b_in_a))
        .max(1);
    let similarity = a_in_b.min(b_in_a) as f64 / union as f64;
    let all_of_mine_listed = a_in_b == a.len();
    let all_of_theirs_listed = b_in_a == b.len();
    if all_of_mine_listed && all_of_theirs_listed {
        return Some((
            Outcome::Same,
            1.0,
            Some(first),
            "The same authors, in any order.".into(),
        ));
    }
    // A shorter list of the same first authors (the person typed only the first few).
    if first && (all_of_mine_listed || all_of_theirs_listed) {
        return Some((
            Outcome::Same,
            similarity,
            Some(true),
            "One list has fewer authors; the ones it has are the same.".into(),
        ));
    }
    Some((
        Outcome::Different,
        similarity,
        Some(first),
        "The authors differ.".into(),
    ))
}

const VENUE_STOPWORDS: &[&str] = &["of", "the", "and", "for", "in", "on", "to"];

fn venue_tokens(raw: &str) -> Vec<String> {
    fold(raw)
        .split_whitespace()
        .filter(|t| !VENUE_STOPWORDS.contains(t))
        .map(str::to_string)
        .collect()
}

/// Whether `word` is an abbreviation of `full`: it starts the same way and its letters appear in
/// `full` in order ("neurosci" and "neuroscience", "natl" and "national").
fn abbreviates(word: &str, full: &str) -> bool {
    if full.starts_with(word) {
        return true;
    }
    let mut letters = full.chars();
    let mut start = word.chars();
    if start.next() != full.chars().next() {
        return false;
    }
    letters.next();
    start.all(|c| letters.any(|l| l == c))
}

/// Whether `short` reads as an abbreviation of `long`: each of its words abbreviates the word of
/// `long` in the same place ("j neurosci" and "journal of neuroscience"). A name with extra words
/// ("Cell Reports" and "Cell") is a different journal, not an abbreviation.
fn is_abbreviation(short: &[String], long: &[String]) -> bool {
    !short.is_empty()
        && short.len() == long.len()
        && short.iter().zip(long).all(|(s, l)| abbreviates(s, l))
}

fn venue_compare(a: &str, b: &str) -> (bool, f64) {
    let (ta, tb) = (venue_tokens(a), venue_tokens(b));
    let (ja, jb) = (ta.join(" "), tb.join(" "));
    if ja.is_empty() || jb.is_empty() {
        return (false, 0.0);
    }
    if ja == jb {
        return (true, 1.0);
    }
    let (short, long) = if ta.len() <= tb.len() {
        (&ta, &tb)
    } else {
        (&tb, &ta)
    };
    if is_abbreviation(short, long) {
        return (true, 0.95);
    }
    let similarity = string_similarity(&ja, &jb);
    (similarity >= VENUE_SAME, similarity)
}

fn number_key(raw: &str) -> String {
    let t = raw.trim().trim_start_matches('0');
    fold(t).replace(' ', "")
}

/// The first page of a range, and the last when it is given in full ("123-45" ends at 145).
fn page_range(raw: &str) -> (String, Option<String>) {
    let cleaned = raw.trim().replace(['–', '—'], "-");
    let mut parts = cleaned.splitn(2, '-');
    let start = fold(parts.next().unwrap_or("")).replace(' ', "");
    let end = parts
        .next()
        .map(|e| fold(e).replace(' ', ""))
        .filter(|e| !e.is_empty());
    let end = match (&end, start.chars().all(|c| c.is_ascii_digit())) {
        (Some(e), true) if e.chars().all(|c| c.is_ascii_digit()) && e.len() < start.len() => {
            Some(format!("{}{}", &start[..start.len() - e.len()], e))
        }
        _ => end,
    };
    (start, end)
}

fn pages_same(a: &str, b: &str) -> bool {
    let ((sa, ea), (sb, eb)) = (page_range(a), page_range(b));
    if sa != sb {
        return false;
    }
    match (ea, eb) {
        (Some(x), Some(y)) => x == y,
        _ => true,
    }
}

/// A DOI as lower-case text with no address in front and no stray punctuation.
pub fn normalize_doi(raw: &str) -> String {
    let lower = raw.trim().to_lowercase();
    let mut doi = lower.as_str();
    for prefix in [
        "https://doi.org/",
        "http://doi.org/",
        "https://dx.doi.org/",
        "http://dx.doi.org/",
        "doi.org/",
        "doi:",
    ] {
        if let Some(rest) = doi.strip_prefix(prefix) {
            doi = rest;
            break;
        }
    }
    doi.trim()
        .trim_end_matches(['.', ',', ';', ')', ']', '>'])
        .to_string()
}

fn present(value: &Option<String>) -> Option<&str> {
    value.as_deref().map(str::trim).filter(|v| !v.is_empty())
}

fn type_label(raw: &str) -> String {
    fold(raw).replace(' ', "")
}

// ---- comparing ----------------------------------------------------------------------------

/// Compares the person's reference with a record from a service.
pub fn compare(mine: &Record, theirs: &Record) -> Comparison {
    let mut fields = Vec::new();

    // Title
    let title_sim = title_similarity(&mine.title, &theirs.title);
    let title_known = !fold(&mine.title).is_empty() && !fold(&theirs.title).is_empty();
    fields.push(FieldDiff {
        field: Field::Title,
        yours: Some(mine.title.trim().to_string()).filter(|t| !t.is_empty()),
        theirs: Some(theirs.title.trim().to_string()).filter(|t| !t.is_empty()),
        outcome: if !title_known {
            Outcome::NotCompared
        } else if title_sim >= TITLE_SAME {
            Outcome::Same
        } else {
            Outcome::Different
        },
        similarity: title_known.then_some(title_sim),
        note: (title_known
            && title_sim >= TITLE_SAME
            && fold(without_retraction_label(&mine.title))
                != fold(without_retraction_label(&theirs.title)))
        .then(|| "The titles differ only by a subtitle, a cut-off or an article.".to_string()),
    });

    // Authors
    let authors = authors_compare(mine, theirs);
    let first_author_agrees = authors.as_ref().and_then(|(_, _, first, _)| *first);
    let authors_similarity = authors.as_ref().map(|(_, s, _, _)| *s);
    let names = |r: &Record| {
        let list: Vec<String> = r
            .authors
            .iter()
            .map(Person::display)
            .filter(|n| !n.is_empty())
            .collect();
        (!list.is_empty()).then(|| {
            let mut text = list.join("; ");
            if r.authors_truncated {
                text.push_str("; et al.");
            }
            text
        })
    };
    fields.push(FieldDiff {
        field: Field::Authors,
        yours: names(mine),
        theirs: names(theirs),
        outcome: authors.as_ref().map_or(Outcome::NotCompared, |(o, ..)| *o),
        similarity: authors_similarity,
        note: authors.map(|(_, _, _, note)| note),
    });

    // Year: a preprint and its published version may be a year apart.
    let year_outcome = match (mine.year, theirs.year) {
        (Some(a), Some(b)) => {
            let allowed = i32::from(mine.is_preprint() || theirs.is_preprint());
            if (a - b).abs() <= allowed {
                Outcome::Same
            } else {
                Outcome::Different
            }
        }
        _ => Outcome::NotCompared,
    };
    fields.push(FieldDiff {
        field: Field::Year,
        yours: mine.year.map(|y| y.to_string()),
        theirs: theirs.year.map(|y| y.to_string()),
        outcome: year_outcome,
        similarity: None,
        note: (year_outcome == Outcome::Same && mine.year != theirs.year)
            .then(|| "A preprint can be a year apart from its published version.".to_string()),
    });

    // Venue
    let venue = match (present(&mine.venue), present(&theirs.venue)) {
        (Some(a), Some(b)) => Some(venue_compare(a, b)),
        _ => None,
    };
    fields.push(FieldDiff {
        field: Field::Venue,
        yours: present(&mine.venue).map(str::to_string),
        theirs: present(&theirs.venue).map(str::to_string),
        outcome: venue.map_or(Outcome::NotCompared, |(same, _)| {
            if same {
                Outcome::Same
            } else {
                Outcome::Different
            }
        }),
        similarity: venue.map(|(_, s)| s),
        note: venue
            .filter(|(same, s)| *same && *s < 1.0)
            .map(|_| "One name is an abbreviation of the other.".to_string()),
    });

    // Volume, issue
    for (field, a, b) in [
        (Field::Volume, &mine.volume, &theirs.volume),
        (Field::Issue, &mine.issue, &theirs.issue),
    ] {
        let outcome = match (present(a), present(b)) {
            (Some(x), Some(y)) => {
                if number_key(x) == number_key(y) {
                    Outcome::Same
                } else {
                    Outcome::Different
                }
            }
            _ => Outcome::NotCompared,
        };
        fields.push(FieldDiff {
            field,
            yours: present(a).map(str::to_string),
            theirs: present(b).map(str::to_string),
            outcome,
            similarity: None,
            note: None,
        });
    }

    // Pages
    let pages_outcome = match (present(&mine.pages), present(&theirs.pages)) {
        (Some(x), Some(y)) => {
            if pages_same(x, y) {
                Outcome::Same
            } else {
                Outcome::Different
            }
        }
        _ => Outcome::NotCompared,
    };
    fields.push(FieldDiff {
        field: Field::Pages,
        yours: present(&mine.pages).map(str::to_string),
        theirs: present(&theirs.pages).map(str::to_string),
        outcome: pages_outcome,
        similarity: None,
        note: None,
    });

    // DOI
    let doi_outcome = match (present(&mine.doi), present(&theirs.doi)) {
        (Some(x), Some(y)) => {
            if normalize_doi(x) == normalize_doi(y) {
                Outcome::Same
            } else {
                Outcome::Different
            }
        }
        _ => Outcome::NotCompared,
    };
    fields.push(FieldDiff {
        field: Field::Doi,
        yours: present(&mine.doi).map(normalize_doi),
        theirs: present(&theirs.doi).map(normalize_doi),
        outcome: doi_outcome,
        similarity: None,
        note: None,
    });

    // Type: noted, never counted.
    let type_outcome = match (present(&mine.item_type), present(&theirs.item_type)) {
        (Some(x), Some(y)) => {
            if type_label(x) == type_label(y) {
                Outcome::Same
            } else {
                Outcome::Different
            }
        }
        _ => Outcome::NotCompared,
    };
    fields.push(FieldDiff {
        field: Field::ItemType,
        yours: present(&mine.item_type).map(str::to_string),
        theirs: present(&theirs.item_type).map(str::to_string),
        outcome: type_outcome,
        similarity: None,
        note: (type_outcome == Outcome::Different)
            .then(|| "Services name the kind of work differently. This is only noted.".to_string()),
    });

    // The overall score: the title weighs most.
    let rest: Vec<f64> = fields
        .iter()
        .filter(|f| {
            f.field.counts()
                && !matches!(f.field, Field::Title | Field::Authors)
                && f.outcome != Outcome::NotCompared
        })
        .map(|f| if f.outcome == Outcome::Same { 1.0 } else { 0.0 })
        .collect();
    let rest_score = if rest.is_empty() {
        1.0
    } else {
        rest.iter().sum::<f64>() / rest.len() as f64
    };
    let overall = WEIGHT_TITLE * title_sim
        + WEIGHT_AUTHORS * authors_similarity.unwrap_or(1.0)
        + WEIGHT_REST * rest_score;

    Comparison {
        fields,
        title_similarity: title_sim,
        first_author_agrees,
        overall,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn person(family: &str, given: &str) -> Person {
        Person {
            family: Some(family.into()),
            given: Some(given.into()),
            literal: None,
        }
    }

    fn record(title: &str) -> Record {
        Record {
            title: title.into(),
            ..Record::default()
        }
    }

    fn sim(a: &str, b: &str) -> f64 {
        title_similarity(a, b)
    }

    // ---- titles -----------------------------------------------------------------------

    #[test]
    fn a_retraction_label_on_the_title_is_not_a_difference() {
        let plain = "Ileal lymphoid hyperplasia and colitis in children";
        for label in [
            "RETRACTED: ",
            "Retracted: ",
            "RETRACTED ARTICLE: ",
            "retracted:",
        ] {
            let labelled = format!("{label}{plain}");
            assert_eq!(title_similarity(plain, &labelled), 1.0, "{label}");
            let record = |title: &str, year| Record {
                title: title.to_string(),
                year: Some(year),
                ..Record::default()
            };
            let same = compare(&record(plain, 1998), &record(&labelled, 1998));
            let title = &same.fields[0];
            assert_eq!(title.outcome, Outcome::Same, "{label}");
            assert_eq!(title.note, None, "{label}");
            assert_eq!(
                title.theirs.as_deref(),
                Some(labelled.as_str()),
                "shown as given"
            );
            // Every other difference is still found.
            let other_year = compare(&record(plain, 1998), &record(&labelled, 2004));
            assert!(other_year
                .fields
                .iter()
                .any(|f| f.field == Field::Year && f.outcome == Outcome::Different));
        }
        // The label hides nothing else: another title stays another title, and the word inside a
        // title is a word like any other.
        assert!(title_similarity(plain, "RETRACTED: Soil moisture under cover crops") < TITLE_SAME);
        assert!(
            title_similarity("Retracted papers in medicine", "Papers in medicine") < TITLE_SAME
        );
    }

    #[test]
    fn titles_that_differ_only_in_case_accents_and_punctuation_are_the_same() {
        let cases = [
            ("Sleep and Memory", "sleep and memory"),
            ("Résumé of Naïve Theories", "Resume of Naive Theories"),
            ("Sleep, and memory!", "Sleep and memory"),
            ("Cats & Dogs in Research", "Cats and Dogs in Research"),
            ("The Role of Sleep in Learning", "Role of sleep in learning"),
            ("A Study of Sleep Patterns", "Study of sleep patterns"),
            ("Über die Natur der Dinge", "Uber die Natur der Dinge"),
            (
                "Deep-learning for X-ray imaging",
                "Deep learning for X ray imaging",
            ),
        ];
        for (a, b) in cases {
            assert!(sim(a, b) >= TITLE_SAME, "{a:?} vs {b:?} = {}", sim(a, b));
        }
    }

    #[test]
    fn a_subtitle_is_read_with_and_without() {
        assert!(
            sim(
                "Sleep and memory: a review of the evidence",
                "Sleep and memory"
            ) >= TITLE_SAME
        );
        assert!(sim("Sleep and memory", "Sleep and memory – a review") >= TITLE_SAME);
        assert!(
            sim(
                "Attention is all you need",
                "Attention Is All You Need: a transformer paper"
            ) >= TITLE_SAME
        );
    }

    #[test]
    fn a_truncated_title_is_the_same_but_a_short_prefix_is_not() {
        assert!(
            sim(
                "Effects of school start time on adolescent sleep duration and academic",
                "Effects of school start time on adolescent sleep duration and academic performance in secondary schools"
            ) >= TITLE_SAME
        );
        assert!(
            sim(
                "Sleep and memory",
                "Sleep and memory consolidation in older adults"
            ) < TITLE_SAME
        );
    }

    #[test]
    fn a_changed_word_is_not_the_same_title_but_is_close() {
        let s = sim(
            "Effects of school start time on adolescent sleep duration",
            "Effects of school start time on adolescent sleep quality",
        );
        assert!(s < TITLE_SAME, "{s}");
        assert!(s > 0.8, "{s}");
    }

    #[test]
    fn unrelated_titles_score_low() {
        assert!(
            sim(
                "Sleep and memory in adolescents",
                "Quantum error correction codes"
            ) < 0.4
        );
        assert!(sim("", "Sleep") == 0.0);
    }

    #[test]
    fn word_order_changes_lower_the_score() {
        let s = sim(
            "Memory and sleep in adolescent students",
            "Students adolescent in sleep and memory",
        );
        assert!(s < TITLE_SAME && s > 0.4, "{s}");
    }

    #[test]
    fn titles_in_other_scripts_are_compared_as_words() {
        assert!(sim("睡眠与记忆的研究", "睡眠与记忆的研究") >= TITLE_SAME);
        assert!(sim("Исследование сна и памяти", "исследование сна и памяти") >= TITLE_SAME);
        assert!(sim("睡眠与记忆的研究", "量子纠错码") < 0.5);
    }

    // ---- fields -----------------------------------------------------------------------

    fn full(title: &str) -> Record {
        Record {
            title: title.into(),
            authors: vec![person("Walker", "Matthew"), person("Stickgold", "Robert")],
            year: Some(2019),
            venue: Some("Journal of Neuroscience".into()),
            volume: Some("39".into()),
            issue: Some("4".into()),
            pages: Some("123-145".into()),
            doi: Some("10.1000/abc".into()),
            item_type: Some("journalArticle".into()),
            ..Record::default()
        }
    }

    #[test]
    fn an_identical_reference_agrees_everywhere() {
        let a = full("Sleep and memory");
        let c = compare(&a, &a.clone());
        assert!(c.all_agree());
        assert!((c.title_similarity - 1.0).abs() < 1e-9);
        assert!(c.overall > 0.99);
    }

    #[test]
    fn author_order_initials_and_accents_make_no_difference() {
        let mut a = full("T");
        let mut b = full("T");
        a.authors = vec![person("Müller", "K."), person("Žižek", "S")];
        b.authors = vec![person("Zizek", "Slavoj"), person("Muller", "Klaus")];
        let c = compare(&a, &b);
        assert_eq!(c.field(Field::Authors).unwrap().outcome, Outcome::Same);
    }

    #[test]
    fn one_wrong_letter_in_a_long_name_is_tolerated_in_a_short_one_it_is_not() {
        let mut a = full("T");
        let mut b = full("T");
        a.authors = vec![person("Mueller", "K")];
        b.authors = vec![person("Muller", "K")];
        assert_eq!(
            compare(&a, &b).field(Field::Authors).unwrap().outcome,
            Outcome::Same
        );
        a.authors = vec![person("Li", "K")];
        b.authors = vec![person("Lu", "K")];
        assert_eq!(
            compare(&a, &b).field(Field::Authors).unwrap().outcome,
            Outcome::Different
        );
    }

    #[test]
    fn a_different_author_is_a_difference() {
        let mut a = full("T");
        let b = full("T");
        a.authors = vec![person("Smith", "J"), person("Stickgold", "Robert")];
        let c = compare(&a, &b);
        let f = c.field(Field::Authors).unwrap();
        assert_eq!(f.outcome, Outcome::Different);
        assert_eq!(c.first_author_agrees, Some(false));
    }

    #[test]
    fn a_list_cut_short_is_judged_by_its_first_author() {
        let mut a = full("T");
        let mut b = full("T");
        a.authors = vec![person("Walker", "M")];
        a.authors_truncated = true;
        b.authors = vec![
            person("Walker", "Matthew"),
            person("Other", "A"),
            person("Third", "B"),
        ];
        assert_eq!(
            compare(&a, &b).field(Field::Authors).unwrap().outcome,
            Outcome::Same
        );
        a.authors = vec![person("Nobody", "X")];
        assert_eq!(
            compare(&a, &b).field(Field::Authors).unwrap().outcome,
            Outcome::Different
        );
    }

    #[test]
    fn fewer_authors_of_the_same_first_authors_are_the_same() {
        let mut a = full("T");
        let mut b = full("T");
        a.authors = vec![person("Walker", "M")];
        b.authors = vec![
            person("Walker", "M"),
            person("Stickgold", "R"),
            person("Other", "O"),
        ];
        assert_eq!(
            compare(&a, &b).field(Field::Authors).unwrap().outcome,
            Outcome::Same
        );
    }

    #[test]
    fn an_institutional_author_is_compared_as_text() {
        let group = |n: &str| Person {
            literal: Some(n.into()),
            ..Person::default()
        };
        let mut a = full("T");
        let mut b = full("T");
        a.authors = vec![group("World Health Organization")];
        b.authors = vec![group("World  Health Organization.")];
        assert_eq!(
            compare(&a, &b).field(Field::Authors).unwrap().outcome,
            Outcome::Same
        );
        b.authors = vec![group("Centers for Disease Control")];
        assert_eq!(
            compare(&a, &b).field(Field::Authors).unwrap().outcome,
            Outcome::Different
        );
    }

    #[test]
    fn a_family_name_with_a_particle_matches_however_it_is_spaced() {
        let mut a = full("T");
        let mut b = full("T");
        a.authors = vec![person("van der Berg", "Anna")];
        b.authors = vec![person("Van Der Berg", "A.")];
        assert_eq!(
            compare(&a, &b).field(Field::Authors).unwrap().outcome,
            Outcome::Same
        );
        b.authors = vec![person("Smith-Jones", "A")];
        a.authors = vec![person("Smith Jones", "A")];
        assert_eq!(
            compare(&a, &b).field(Field::Authors).unwrap().outcome,
            Outcome::Same
        );
    }

    #[test]
    fn the_year_must_match_unless_a_preprint_is_involved() {
        let mut a = full("T");
        let mut b = full("T");
        b.year = Some(2020);
        assert_eq!(
            compare(&a, &b).field(Field::Year).unwrap().outcome,
            Outcome::Different
        );
        a.item_type = Some("preprint".into());
        assert_eq!(
            compare(&a, &b).field(Field::Year).unwrap().outcome,
            Outcome::Same
        );
        b.year = Some(2022);
        assert_eq!(
            compare(&a, &b).field(Field::Year).unwrap().outcome,
            Outcome::Different
        );
    }

    #[test]
    fn a_missing_year_compares_nothing() {
        let mut a = full("T");
        let b = full("T");
        a.year = None;
        assert_eq!(
            compare(&a, &b).field(Field::Year).unwrap().outcome,
            Outcome::NotCompared
        );
    }

    #[test]
    fn journal_names_match_through_abbreviations() {
        let cases = [
            ("J. Neurosci.", "Journal of Neuroscience", true),
            (
                "Proc. Natl. Acad. Sci. U.S.A.",
                "Proceedings of the National Academy of Sciences of the United States of America",
                true,
            ),
            ("Nature", "Nature", true),
            ("The Lancet", "Lancet", true),
            ("PLoS ONE", "PLOS One", true),
            ("J. Neurosci.", "Journal of Physiology", false),
            ("Nature", "Science", false),
            ("Cell Reports", "Cell", false),
        ];
        for (a, b, expected) in cases {
            let (same, _) = venue_compare(a, b);
            assert_eq!(same, expected, "{a:?} vs {b:?}");
        }
    }

    #[test]
    fn volume_issue_and_pages_are_compared_loosely() {
        let mut a = full("T");
        let mut b = full("T");
        a.volume = Some("039".into());
        a.pages = Some("123–45".into());
        assert!(
            compare(&a, &b).all_agree(),
            "{:?}",
            compare(&a, &b).differing()
        );
        b.volume = Some("40".into());
        assert_eq!(
            compare(&a, &b).field(Field::Volume).unwrap().outcome,
            Outcome::Different
        );
        b.volume = Some("39".into());
        b.pages = Some("200-210".into());
        assert_eq!(
            compare(&a, &b).field(Field::Pages).unwrap().outcome,
            Outcome::Different
        );
        b.pages = Some("123".into());
        assert_eq!(
            compare(&a, &b).field(Field::Pages).unwrap().outcome,
            Outcome::Same
        );
        a.pages = Some("e0123456".into());
        b.pages = Some("E0123456".into());
        assert_eq!(
            compare(&a, &b).field(Field::Pages).unwrap().outcome,
            Outcome::Same
        );
    }

    #[test]
    fn a_doi_is_compared_in_every_form() {
        let mut a = full("T");
        let b = full("T");
        for form in [
            "10.1000/ABC",
            "https://doi.org/10.1000/abc",
            "http://dx.doi.org/10.1000/abc",
            "doi:10.1000/abc",
            "10.1000/abc.",
            " 10.1000/abc ",
        ] {
            a.doi = Some(form.into());
            assert_eq!(
                compare(&a, &b).field(Field::Doi).unwrap().outcome,
                Outcome::Same,
                "{form}"
            );
        }
        a.doi = Some("10.1000/xyz".into());
        assert_eq!(
            compare(&a, &b).field(Field::Doi).unwrap().outcome,
            Outcome::Different
        );
    }

    #[test]
    fn a_different_item_type_is_noted_but_does_not_count() {
        let mut a = full("T");
        let b = full("T");
        a.item_type = Some("conferencePaper".into());
        let c = compare(&a, &b);
        assert_eq!(
            c.field(Field::ItemType).unwrap().outcome,
            Outcome::Different
        );
        assert!(c.all_agree());
    }

    #[test]
    fn an_empty_side_is_not_compared_and_does_not_count() {
        let mut a = record("Sleep and memory");
        a.year = Some(2019);
        let b = full("Sleep and memory");
        let c = compare(&a, &b);
        assert!(c.all_agree());
        assert_eq!(
            c.field(Field::Authors).unwrap().outcome,
            Outcome::NotCompared
        );
        assert_eq!(c.field(Field::Venue).unwrap().outcome, Outcome::NotCompared);
    }

    #[test]
    fn an_altered_title_year_or_author_each_make_the_details_differ() {
        let truth = full("Effects of school start time on adolescent sleep duration");
        let mut title = truth.clone();
        title.title = "Effects of school start time on adolescent sleep quality".into();
        assert!(!compare(&title, &truth).all_agree());
        let mut year = truth.clone();
        year.year = Some(2014);
        assert!(!compare(&year, &truth).all_agree());
        let mut author = truth.clone();
        author.authors = vec![person("Nobody", "N")];
        assert!(!compare(&author, &truth).all_agree());
    }

    #[test]
    fn the_overall_score_falls_as_more_differs() {
        let truth = full("Effects of school start time on adolescent sleep duration");
        let same = compare(&truth, &truth).overall;
        let mut changed = truth.clone();
        changed.year = Some(2001);
        changed.venue = Some("Physics Letters".into());
        let worse = compare(&changed, &truth).overall;
        assert!(worse < same);
        let mut other = truth.clone();
        other.title = "Quantum error correction codes".into();
        assert!(compare(&other, &truth).overall < worse);
    }

    #[test]
    fn folding_handles_decomposed_accents_and_symbols() {
        assert_eq!(fold("Cafe\u{301} & Bar"), "cafe and bar");
        assert_eq!(fold("  Hello,   World!!  "), "hello world");
        assert_eq!(fold("Straße"), "strasse");
        assert_eq!(fold("Œuvre"), "oeuvre");
    }

    #[test]
    fn a_preprint_is_recognised_by_type_or_by_arxiv() {
        let mut r = record("T");
        assert!(!r.is_preprint());
        r.item_type = Some("preprint".into());
        assert!(r.is_preprint());
        let mut s = record("T");
        s.arxiv_id = Some("2101.00001".into());
        s.venue = Some("arXiv".into());
        assert!(s.is_preprint());
    }

    // ---- one table, so the number of cases is plain ---------------------------------------

    /// Each row: what is compared, the two sides, and whether they count as the same.
    #[test]
    fn a_table_of_cases_gets_the_expected_answer() {
        // (title on my side, title on theirs, the same title?)
        let titles: [(&str, &str, bool); 16] = [
            (
                "Attention Is All You Need",
                "attention is all you need",
                true,
            ),
            ("Naïve Bayes revisited", "Naive Bayes revisited", true),
            ("Sleep: a review", "Sleep a review", true),
            ("Cats & Dogs in Research", "Cats and Dogs in Research", true),
            (
                "The Role of Sleep in Learning",
                "Role of sleep in learning",
                true,
            ),
            ("Über die Natur der Dinge", "Uber die Natur der Dinge", true),
            ("Sleep and memory", "Sleep and memory.", true),
            ("Gödel, Escher, Bach", "Godel Escher Bach", true),
            (
                "Effects of school start time on adolescent sleep",
                "Effects of caffeine on adolescent sleep",
                false,
            ),
            ("Sleep and memory", "Sleep and learning", false),
            (
                "Deep residual learning",
                "Deep residual learning for image recognition",
                false,
            ),
            (
                "Attention Is All You Need",
                "Attention Is Not All You Need",
                false,
            ),
            ("Quantum supremacy", "Quantum computing in medicine", false),
            ("A", "B", false),
            (
                "Sleep and memory in teenagers",
                "Memory and sleep in teenagers",
                false,
            ),
            (
                "The history of the school day",
                "A history of school days in Wales",
                false,
            ),
        ];
        for (i, (a, b, same)) in titles.iter().enumerate() {
            assert_eq!(
                sim(a, b) >= TITLE_SAME,
                *same,
                "title row {i}: {a:?} vs {b:?} = {}",
                sim(a, b)
            );
        }

        // (first author on my side, on theirs, do they agree?)
        type Name<'a> = (&'a str, &'a str);
        let authors: [(Name, Name, bool); 14] = [
            (("Walker", "Matthew"), ("Walker", "M"), true),
            (("Walker", "M"), ("Walker", "Matthew P."), true),
            (("Müller", "Anna"), ("Muller", "Anna"), true),
            (("García", "José"), ("Garcia", "Jose"), true),
            (("O'Brien", "Sean"), ("O’Brien", "Sean"), true),
            (("van der Berg", "Jan"), ("Van Der Berg", "J"), true),
            (("Smith", "John"), ("Smyth", "John"), true),
            (("Walker", "Matthew"), ("Stickgold", "Robert"), false),
            (("Lee", "Kim"), ("Li", "Kim"), false),
            (("Chen", "Wei"), ("Chen", "Wei"), true),
            (("Nguyen", "Thi"), ("Nguyễn", "Thi"), true),
            (("Smith", "A"), ("Jones", "A"), false),
            (("Bell", "Lee"), ("Ball", "Lee"), false),
            (("Kowalski", "Jan"), ("Kowalsky", "Jan"), true),
        ];
        for (i, ((fa, ga), (fb, gb), agree)) in authors.iter().enumerate() {
            let mut mine = record("Same title");
            mine.authors = vec![person(fa, ga)];
            let mut theirs = record("Same title");
            theirs.authors = vec![person(fb, gb)];
            assert_eq!(
                compare(&mine, &theirs).first_author_agrees,
                Some(*agree),
                "author row {i}: {fa} vs {fb}"
            );
        }

        // (a DOI as typed, the same DOI in another form)
        let dois: [(&str, &str); 8] = [
            ("10.1000/ABC", "10.1000/abc"),
            ("https://doi.org/10.1000/abc", "10.1000/abc"),
            ("http://dx.doi.org/10.1000/abc", "10.1000/abc"),
            ("doi:10.1000/abc", "10.1000/abc"),
            ("DOI: 10.1000/abc", "10.1000/abc"),
            ("  10.1000/abc  ", "10.1000/abc"),
            ("HTTPS://DOI.ORG/10.1000/ABC", "10.1000/abc"),
            ("10.1000/abc.", "10.1000/abc"),
        ];
        for (i, (typed, plain)) in dois.iter().enumerate() {
            assert_eq!(normalize_doi(typed), *plain, "doi row {i}: {typed}");
        }

        // (my year, their year, either is a preprint, does the year count as different?)
        let years: [(i32, i32, bool, bool); 8] = [
            (2019, 2019, false, false),
            (2019, 2018, false, true),
            (2019, 2020, false, true),
            (2019, 2015, false, true),
            (2019, 2018, true, false),
            (2019, 2020, true, false),
            (2019, 2016, true, true),
            (2000, 2001, false, true),
        ];
        for (i, (mine_year, their_year, preprint, differs)) in years.iter().enumerate() {
            let mut mine = record("Same title");
            mine.year = Some(*mine_year);
            let mut theirs = record("Same title");
            theirs.year = Some(*their_year);
            if *preprint {
                mine.item_type = Some("preprint".into());
            }
            let outcome = compare(&mine, &theirs)
                .field(Field::Year)
                .map(|f| f.outcome == Outcome::Different);
            assert_eq!(
                outcome,
                Some(*differs),
                "year row {i}: {mine_year} vs {their_year}"
            );
        }
    }
}
