// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Runs the style over a document's citations: what each citation reads, and the bibliography.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::panic::{catch_unwind, AssertUnwindSafe};

use citationberg::json::Item;
use citationberg::taxonomy::Locator;
use citationberg::{FontStyle, FontVariant, FontWeight, LocaleCode, TextDecoration, VerticalAlign};
use hayagriva::{
    BibliographyDriver, BibliographyRequest, CitationItem, CitationRequest, Elem, ElemChild,
    Formatting, LocatorPayload, SpecificLocator,
};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::styles::{StyleKind, StyleStore, LOCALES};
use super::tidy::Spellings;
use crate::error::AppError;

/// A piece of formatted text. Everything that is shown or exported is made of these.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
pub struct Run {
    pub text: String,
    pub italic: bool,
    pub bold: bool,
    pub small_caps: bool,
    pub underline: bool,
    pub superscript: bool,
    pub subscript: bool,
    /// The address, when the text is a link.
    pub url: Option<String>,
}

impl Run {
    pub fn plain(text: impl Into<String>) -> Self {
        Self {
            text: text.into(),
            ..Self::default()
        }
    }

    fn same_look(&self, other: &Run) -> bool {
        self.italic == other.italic
            && self.bold == other.bold
            && self.small_caps == other.small_caps
            && self.underline == other.underline
            && self.superscript == other.superscript
            && self.subscript == other.subscript
            && self.url == other.url
    }
}

pub fn runs_text(runs: &[Run]) -> String {
    runs.iter().map(|r| r.text.as_str()).collect()
}

/// One work inside a citation.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CitationRef {
    pub reference_id: String,
    /// A page or page range, as the editor stores it: `p. 14`, `pp. 14–16`.
    #[serde(default)]
    pub locator: Option<String>,
}

/// One place in the text that cites one or more works together.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CitationCluster {
    pub items: Vec<CitationRef>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct BibliographyEntry {
    pub reference_id: String,
    /// The number or label a numeric style puts before the entry. Empty for other styles.
    pub label: Vec<Run>,
    pub runs: Vec<Run>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RenderedCitations {
    pub style_id: String,
    pub style_title: String,
    pub kind: StyleKind,
    /// What each cluster reads, in the order they were given. In a note style this is the text of
    /// the footnote. Empty when none of the cluster's works is in the library.
    pub clusters: Vec<Vec<Run>>,
    pub bibliography: Vec<BibliographyEntry>,
    pub hanging_indent: bool,
    /// Asked for, but not in the library.
    pub missing: Vec<String>,
    /// Ids of references that were merged away as duplicates, and the reference each now is.
    pub merged: BTreeMap<String, String>,
}

fn push(out: &mut Vec<Run>, text: &str, formatting: Formatting, url: Option<&str>) {
    if text.is_empty() {
        return;
    }
    let run = Run {
        text: text.to_string(),
        italic: formatting.font_style == FontStyle::Italic,
        bold: formatting.font_weight == FontWeight::Bold,
        small_caps: formatting.font_variant == FontVariant::SmallCaps,
        underline: formatting.text_decoration == TextDecoration::Underline,
        superscript: formatting.vertical_align == VerticalAlign::Sup,
        subscript: formatting.vertical_align == VerticalAlign::Sub,
        url: url.map(str::to_string),
    };
    match out.last_mut() {
        Some(last) if last.same_look(&run) => last.text.push_str(&run.text),
        _ => out.push(run),
    }
}

fn walk(child: &ElemChild, out: &mut Vec<Run>) {
    match child {
        ElemChild::Text(text) => push(out, &text.text, text.formatting, None),
        ElemChild::Elem(Elem { children, .. }) => {
            for child in &children.0 {
                walk(child, out);
            }
        }
        ElemChild::Link { text, url } => push(out, &text.text, text.formatting, Some(url)),
        ElemChild::Markup(markup) => push(out, markup, Formatting::default(), None),
        ElemChild::Transparent { .. } => {}
    }
}

fn runs_of<'a>(children: impl IntoIterator<Item = &'a ElemChild>) -> Vec<Run> {
    let mut out = Vec::new();
    for child in children {
        walk(child, &mut out);
    }
    out
}

/// The page numbers of a stored locator, without the `p.` or `pp.` the style adds itself.
fn locator_value(locator: &str) -> &str {
    let text = locator.trim();
    ["pp.", "p.", "pp", "p"]
        .iter()
        .find_map(|prefix| text.strip_prefix(prefix))
        .unwrap_or(text)
        .trim()
}

/// A cluster's place in the request, and its works that are in the library with their pages.
type Present<'a> = (usize, Vec<(&'a Item, Option<&'a str>)>);

/// `items` holds the library's references for every id that exists. `uncited` are listed in the
/// bibliography without being cited in the text.
pub fn render(
    store: &StyleStore,
    style_id: &str,
    locale: Option<&str>,
    items: &HashMap<String, Item>,
    clusters: &[CitationCluster],
    uncited: &[String],
) -> Result<RenderedCitations, AppError> {
    let style = store.style(style_id)?;
    let info = store.info(style_id)?;
    let locale = locale
        .filter(|code| LOCALES.contains(code))
        .map(|code| LocaleCode(code.to_string()));

    let mut missing = Vec::new();
    let mut seen_missing = HashSet::new();
    let mut note_missing = |id: &str| {
        if seen_missing.insert(id.to_string()) {
            missing.push(id.to_string());
        }
    };

    // A merged duplicate and the reference it became are two entries in `items` for one work. The
    // engine tells works apart by the object it is given, so every citation uses the same one.
    let mut canonical: HashMap<String, &Item> = HashMap::new();
    for item in items.values() {
        if let Some(id) = item.id() {
            canonical.entry(id.into_owned()).or_insert(item);
        }
    }
    let work = |asked: &str| -> Option<&Item> {
        let id = items.get(asked)?.id()?;
        canonical.get(id.as_ref()).copied()
    };

    // The works of each cluster that are in the library, with their position in `clusters`.
    let mut present: Vec<Present> = Vec::new();
    for (index, cluster) in clusters.iter().enumerate() {
        let mut found = Vec::new();
        for cited in &cluster.items {
            match work(&cited.reference_id) {
                Some(item) => found.push((item, cited.locator.as_deref().map(locator_value))),
                None => note_missing(&cited.reference_id),
            }
        }
        if !found.is_empty() {
            present.push((index, found));
        }
    }
    let mut extra = Vec::new();
    for id in uncited {
        match work(id) {
            Some(item) => extra.push(item),
            None => note_missing(id),
        }
    }

    // A style or a record the engine cannot handle must not take the app down with it.
    let rendered = catch_unwind(AssertUnwindSafe(|| {
        let mut driver = BibliographyDriver::new();
        for (number, (_, works)) in present.iter().enumerate() {
            let cited = works
                .iter()
                .map(|(item, locator)| {
                    CitationItem::with_locator(
                        *item,
                        locator
                            .filter(|l| !l.is_empty())
                            .map(|l| SpecificLocator(Locator::Page, LocatorPayload::Str(l))),
                    )
                })
                .collect();
            driver.citation(CitationRequest::new(
                cited,
                &style,
                locale.clone(),
                store.locales(),
                Some(number + 1),
            ));
        }
        if !extra.is_empty() {
            let hidden = extra
                .iter()
                .map(|item| CitationItem::new(*item, None, None, true, None))
                .collect();
            driver.citation(CitationRequest::new(
                hidden,
                &style,
                locale.clone(),
                store.locales(),
                Some(present.len() + 1),
            ));
        }
        driver.finish(BibliographyRequest::new(
            &style,
            locale.clone(),
            store.locales(),
        ))
    }))
    .map_err(|_| {
        AppError::Validation(
            "This citation style could not format these references. Choose another style.".into(),
        )
    })?;

    let mut out = vec![Vec::new(); clusters.len()];
    for ((index, works), citation) in present.iter().zip(rendered.citations.iter()) {
        let mut runs = runs_of(&citation.citation.0);
        Spellings::of(works.iter().map(|(item, _)| *item)).tidy(&mut runs);
        out[*index] = runs;
    }
    let (bibliography, hanging_indent) = match rendered.bibliography {
        Some(bibliography) => (
            bibliography
                .items
                .iter()
                .map(|item| {
                    let spellings = Spellings::of(canonical.get(&item.key).copied());
                    let mut label = runs_of(item.first_field.iter());
                    let mut runs = runs_of(&item.content.0);
                    spellings.tidy(&mut label);
                    spellings.tidy(&mut runs);
                    BibliographyEntry {
                        reference_id: item.key.clone(),
                        label,
                        runs,
                    }
                })
                .collect(),
            bibliography.hanging_indent,
        ),
        None => (Vec::new(), false),
    };

    Ok(RenderedCitations {
        style_id: info.id,
        style_title: info.title,
        kind: info.kind,
        clusters: out,
        bibliography,
        hanging_indent,
        missing,
        merged: items
            .iter()
            .filter_map(|(asked, item)| {
                let now = item.id()?;
                (now != asked.as_str()).then(|| (asked.clone(), now.into_owned()))
            })
            .collect(),
    })
}
