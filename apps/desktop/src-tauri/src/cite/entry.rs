// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Turns a library reference into the CSL-JSON item the style engine reads.

use std::collections::BTreeMap;

use citationberg::json;
use serde_json::{json as value, Map, Value};

use super::tidy;
use crate::csl::mapping::item_type_to_csl;
use crate::models::{Creator, Reference};

/// Words that start a family name without being part of how it is initialled or capitalised.
const PARTICLES: &[&str] = &[
    "al", "bin", "da", "das", "de", "del", "della", "den", "der", "di", "dos", "du", "el", "ibn",
    "la", "le", "ten", "ter", "van", "von", "zu", "zur",
];

/// "van der Berg" is the particle "van der" and the family name "Berg". Styles differ in how they
/// sort and print the particle, so it has to be told apart.
fn split_particle(family: &str) -> (Option<String>, String) {
    let words: Vec<&str> = family.split_whitespace().collect();
    let count = words
        .iter()
        .take(words.len().saturating_sub(1))
        .take_while(|w| PARTICLES.contains(w))
        .count();
    if count == 0 {
        (None, family.trim().to_string())
    } else {
        (Some(words[..count].join(" ")), words[count..].join(" "))
    }
}

fn filled(text: Option<&str>) -> Option<&str> {
    text.map(str::trim).filter(|t| !t.is_empty())
}

fn name(creator: &Creator) -> Option<Value> {
    if let Some(literal) = filled(creator.literal_name.as_deref()) {
        return Some(value!({ "literal": literal }));
    }
    let given = filled(creator.first_name.as_deref());
    match filled(creator.last_name.as_deref()) {
        Some(last) => {
            let (particle, family) = split_particle(last);
            let mut name = Map::new();
            name.insert("family".into(), family.into());
            if let Some(given) = given {
                name.insert("given".into(), given.into());
            }
            if let Some(particle) = particle {
                name.insert("non-dropping-particle".into(), particle.into());
            }
            Some(Value::Object(name))
        }
        None => given.map(|g| value!({ "literal": g })),
    }
}

const MONTHS: &[&str] = &[
    "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec",
];

/// The year, and the month and day when the stored date gives them, from the ways dates arrive
/// from imports: `2020-03-14`, `2020/3`, `March 14, 2020`, `14 Mar 2020`, `2020`.
pub fn date_parts(date: &str) -> Option<Vec<i64>> {
    let text = date.trim();
    let numbers: Vec<&str> = text.split(['-', '/']).collect();
    if let Some(year) = numbers
        .first()
        .and_then(|y| (y.len() == 4).then(|| y.parse::<i64>().ok()).flatten())
    {
        let mut parts = vec![year];
        if let Some(month) = numbers
            .get(1)
            .and_then(|m| m.parse::<i64>().ok())
            .filter(|m| (1..=12).contains(m))
        {
            parts.push(month);
            let day = numbers
                .get(2)
                .map(|d| {
                    d.chars()
                        .take_while(char::is_ascii_digit)
                        .collect::<String>()
                })
                .and_then(|d| d.parse::<i64>().ok())
                .filter(|d| (1..=31).contains(d));
            if let Some(day) = day {
                parts.push(day);
            }
        }
        return Some(parts);
    }

    let words: Vec<String> = text
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(str::to_lowercase)
        .collect();
    let year = words.iter().find_map(|w| {
        (w.len() == 4)
            .then(|| w.parse::<i64>().ok())
            .flatten()
            .filter(|y| (1000..=2999).contains(y))
    })?;
    let mut parts = vec![year];
    let month = words.iter().find_map(|w| {
        MONTHS
            .iter()
            .position(|m| w.len() >= 3 && w.starts_with(m) && !w.chars().any(|c| c.is_numeric()))
    });
    if let Some(month) = month {
        parts.push(month as i64 + 1);
        let day = words.iter().find_map(|w| {
            (w.len() <= 4)
                .then(|| {
                    w.trim_end_matches(|c: char| c.is_alphabetic())
                        .parse::<i64>()
                        .ok()
                })
                .flatten()
                .filter(|d| (1..=31).contains(d))
        });
        if let Some(day) = day {
            parts.push(day);
        }
    }
    Some(parts)
}

/// A field the importers keep beside the main ones, under any of the names they use.
fn extra<'a>(extra: &'a BTreeMap<String, Value>, names: &[&str]) -> Option<&'a str> {
    names.iter().find_map(|name| {
        extra
            .iter()
            .find(|(key, _)| key.eq_ignore_ascii_case(name))
            .and_then(|(_, v)| filled(v.as_str()))
    })
}

fn bare_doi(doi: &str) -> &str {
    let lower = doi.to_ascii_lowercase();
    for prefix in [
        "https://doi.org/",
        "http://doi.org/",
        "https://dx.doi.org/",
        "http://dx.doi.org/",
        "doi:",
    ] {
        if lower.starts_with(prefix) {
            return doi[prefix.len()..].trim();
        }
    }
    doi
}

/// The item for one reference. Its id is the reference id.
pub fn to_item(reference: &Reference, creators: &[Creator]) -> json::Item {
    let others: BTreeMap<String, Value> = reference
        .extra_fields
        .as_deref()
        .and_then(|text| serde_json::from_str(text).ok())
        .unwrap_or_default();

    let mut item = Map::new();
    item.insert("id".into(), reference.id.clone().into());
    item.insert("type".into(), item_type_to_csl(&reference.item_type).into());
    item.insert(
        "title".into(),
        filled(Some(&reference.title)).unwrap_or("Untitled").into(),
    );

    let mut put = |key: &str, text: Option<&str>| {
        if let Some(text) = filled(text) {
            item.insert(key.into(), text.into());
        }
    };
    put("container-title", reference.publication_title.as_deref());
    put("volume", reference.volume.as_deref());
    put("issue", reference.issue.as_deref());
    put(
        "page",
        reference.pages.as_deref().map(tidy::range).as_deref(),
    );
    put("publisher", reference.publisher.as_deref());
    put("language", reference.language.as_deref());
    put("ISBN", reference.isbn.as_deref());
    put("DOI", reference.doi.as_deref().map(|d| bare_doi(d.trim())));
    put("edition", extra(&others, &["edition"]));
    put(
        "publisher-place",
        extra(
            &others,
            &["publisher-place", "place", "address", "location"],
        ),
    );
    put(
        "genre",
        extra(&others, &["genre", "thesisType", "reportType"]),
    );
    put("number", extra(&others, &["number", "reportNumber"]));

    let arxiv = filled(reference.arxiv_id.as_deref());
    let has_link = filled(reference.url.as_deref()).is_some();
    put("URL", reference.url.as_deref());
    if let Some(arxiv) = arxiv {
        // A preprint with no journal is found by its arXiv number.
        if filled(reference.publisher.as_deref()).is_none()
            && filled(reference.publication_title.as_deref()).is_none()
        {
            put("publisher", Some("arXiv"));
        }
        if !has_link && filled(reference.doi.as_deref()).is_none() {
            put("URL", Some(&format!("https://arxiv.org/abs/{arxiv}")));
        }
    }

    let mut date = |key: &str, text: Option<&str>| {
        if let Some(parts) = text.and_then(date_parts) {
            item.insert(key.into(), value!({ "date-parts": [parts] }));
        }
    };
    date("issued", reference.date.as_deref());
    date(
        "accessed",
        extra(&others, &["accessDate", "accessed", "urldate"]),
    );

    let mut ordered: Vec<&Creator> = creators.iter().filter(|c| c.deleted_at.is_none()).collect();
    ordered.sort_by_key(|c| c.position);
    for role in ["author", "editor", "translator"] {
        let names: Vec<Value> = ordered
            .iter()
            .filter(|c| {
                let kind = c.creator_type.to_ascii_lowercase();
                match role {
                    "author" => kind != "editor" && kind != "translator",
                    other => kind == other,
                }
            })
            .filter_map(|c| name(c))
            .collect();
        if !names.is_empty() {
            item.insert(role.into(), Value::Array(names));
        }
    }

    // The object was built from strings, numbers and name lists, which the item type accepts.
    serde_json::from_value(Value::Object(item)).unwrap_or_else(|e| {
        log::warn!("A reference could not be read for citing: {e}");
        json::Item(BTreeMap::from([
            ("id".to_string(), json::Value::String(reference.id.clone())),
            (
                "title".to_string(),
                json::Value::String(reference.title.clone()),
            ),
        ]))
    })
}
