// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Turns the pages of a manuscript into a [`Document`].
//!
//! The pages are walked twice. The first walk finds every citation and numbers every figure,
//! equation and theorem, so that the citation style can be run over the whole manuscript and a
//! cross-reference can point forward. The second walk writes the blocks.

use std::collections::HashMap;

use base64::Engine;
use krilla::image::Image;
use serde::Deserialize;
use serde_json::{Map, Value};

use super::document::{
    plain, Block, Cell, Document, ImageKind, Inline, ParaStyle, Picture, Span, Warnings,
};
use super::model::ExportRequest;
use crate::cite::render::{CitationCluster, CitationRef, RenderedCitations, Run};
use crate::cite::styles::StyleKind;
use crate::error::AppError;

/// A node of the editor's document.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
struct Node {
    #[serde(rename = "type")]
    kind: String,
    attrs: Option<Map<String, Value>>,
    content: Vec<Node>,
    text: Option<String>,
    marks: Vec<Mark>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
struct Mark {
    #[serde(rename = "type")]
    kind: String,
    attrs: Option<Map<String, Value>>,
}

impl Node {
    fn attr(&self, name: &str) -> Option<&Value> {
        self.attrs.as_ref().and_then(|a| a.get(name))
    }

    fn str(&self, name: &str) -> &str {
        self.attr(name).and_then(Value::as_str).unwrap_or("")
    }

    fn number(&self, name: &str) -> Option<i64> {
        self.attr(name).and_then(Value::as_i64)
    }

    fn flag(&self, name: &str) -> bool {
        self.attr(name).and_then(Value::as_bool).unwrap_or(false)
    }

    /// The text of this node and everything in it.
    fn plain(&self) -> String {
        match &self.text {
            Some(text) => text.clone(),
            None => self.content.iter().map(Node::plain).collect(),
        }
    }
}

/// The parsed manuscript, ready to be walked.
pub struct Source {
    sections: Vec<(Option<String>, bool, Node)>,
}

impl Source {
    pub fn read(request: &ExportRequest) -> Result<Self, AppError> {
        let sections = request
            .sections
            .iter()
            .map(|section| {
                let doc = Node::deserialize(&section.doc).map_err(|_| {
                    AppError::Validation("One of the pages could not be read.".into())
                })?;
                Ok((section.heading.clone(), section.numbered, doc))
            })
            .collect::<Result<_, AppError>>()?;
        Ok(Self { sections })
    }
}

/// What the first walk learns.
#[derive(Debug, Default)]
pub struct Survey {
    pub clusters: Vec<CitationCluster>,
    /// The text kept inside each citation, by reference, for one that is no longer in the library.
    fallbacks: HashMap<String, String>,
    /// Cross-reference label -> what it reads, such as "Figure 2".
    labels: HashMap<String, String>,
    headings: Vec<(u8, String)>,
}

pub fn survey(source: &Source) -> Survey {
    let mut walk = Walk::new(None, false);
    walk.sections(source);
    walk.survey
}

pub fn build(
    request: &ExportRequest,
    source: &Source,
    survey: &Survey,
    rendered: &RenderedCitations,
) -> Document {
    let mut walk = Walk::new(Some((survey, rendered)), request.number_headings);
    walk.sections(source);
    if !walk.has_bibliography && !rendered.bibliography.is_empty() {
        walk.out.blocks.push(Block::Bibliography);
    }
    let mut document = walk.out;
    document.title = request.title.trim().to_string();
    document.authors = request.authors.trim().to_string();
    document.affiliation = request.affiliation.trim().to_string();
    document.page_size = request.page_size;
    document.language = request.locale.clone().unwrap_or_else(|| "en-US".into());
    document.bibliography = rendered.bibliography.clone();
    document.hanging_indent = rendered.hanging_indent;
    document
}

struct Walk<'a> {
    /// `None` on the first walk.
    known: Option<(&'a Survey, &'a RenderedCitations)>,
    survey: Survey,
    out: Document,
    next_cluster: usize,
    next_list: usize,
    figures: usize,
    equations: usize,
    theorems: usize,
    number_headings: bool,
    numbered_section: bool,
    heading_numbers: [usize; 6],
    has_bibliography: bool,
}

const NUMBERED_THEOREMS: &[&str] = &["theorem", "lemma", "corollary", "proposition", "definition"];

fn capitalised(word: &str) -> String {
    let mut chars = word.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().chain(chars).collect(),
        None => String::new(),
    }
}

/// The `\label{name}` of an equation, and the equation without it.
fn math_label(latex: &str) -> (String, Option<String>) {
    let Some(start) = latex.find("\\label{") else {
        return (latex.trim().to_string(), None);
    };
    let name_at = start + "\\label{".len();
    let Some(length) = latex[name_at..].find('}') else {
        return (latex.trim().to_string(), None);
    };
    let name = latex[name_at..name_at + length].trim().to_string();
    let mut tex = latex[..start].to_string();
    tex.push_str(&latex[name_at + length + 1..]);
    (tex.trim().to_string(), (!name.is_empty()).then_some(name))
}

fn span_of(run: &Run) -> Span {
    Span {
        text: run.text.clone(),
        bold: run.bold,
        italic: run.italic,
        underline: run.underline,
        superscript: run.superscript,
        subscript: run.subscript,
        small_caps: run.small_caps,
        url: run.url.clone(),
        ..Span::default()
    }
}

fn marked(text: &str, marks: &[Mark]) -> Span {
    let mut span = Span {
        text: text.to_string(),
        ..Span::default()
    };
    for mark in marks {
        match mark.kind.as_str() {
            "bold" => span.bold = true,
            "italic" => span.italic = true,
            "underline" => span.underline = true,
            "strike" => span.strike = true,
            "code" => span.code = true,
            "superscript" => span.superscript = true,
            "subscript" => span.subscript = true,
            "link" => {
                span.url = mark
                    .attrs
                    .as_ref()
                    .and_then(|a| a.get("href"))
                    .and_then(Value::as_str)
                    .filter(|href| {
                        ["http://", "https://", "mailto:"]
                            .iter()
                            .any(|scheme| href.starts_with(scheme))
                    })
                    .map(str::to_string);
            }
            _ => {}
        }
    }
    span
}

fn trim_end_of_text(inlines: &mut [Inline]) {
    if let Some(Inline::Text(span)) = inlines.last_mut() {
        span.text.truncate(span.text.trim_end().len());
    }
}

/// The bytes of a picture kept inside the page, with its size.
fn picture(src: &str) -> Result<Picture, &'static str> {
    let Some(rest) = src.strip_prefix("data:") else {
        return Err(
            "A picture linked from the internet was left out. Add the file itself instead.",
        );
    };
    let Some((mime, payload)) = rest.split_once(";base64,") else {
        return Err("A picture of a kind that cannot be exported was left out. Use PNG or JPEG.");
    };
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(payload.trim())
        .map_err(|_| "A damaged picture was left out.")?;
    let (kind, image): (ImageKind, _) = match mime {
        "image/png" => (ImageKind::Png, Image::from_png(bytes.clone().into(), true)),
        "image/jpeg" | "image/jpg" => (
            ImageKind::Jpeg,
            Image::from_jpeg(bytes.clone().into(), true),
        ),
        "image/gif" => (ImageKind::Gif, Image::from_gif(bytes.clone().into(), true)),
        "image/webp" => (
            ImageKind::Webp,
            Image::from_webp(bytes.clone().into(), true),
        ),
        _ => {
            return Err(
                "A picture of a kind that cannot be exported was left out. Use PNG or JPEG.",
            )
        }
    };
    let (width, height) = image.map_err(|_| "A damaged picture was left out.")?.size();
    if width == 0 || height == 0 {
        return Err("A damaged picture was left out.");
    }
    Ok(Picture {
        bytes,
        kind,
        width,
        height,
    })
}

impl<'a> Walk<'a> {
    fn new(known: Option<(&'a Survey, &'a RenderedCitations)>, number_headings: bool) -> Self {
        Self {
            known,
            survey: Survey::default(),
            out: Document {
                warnings: Warnings::default(),
                ..Document::default()
            },
            next_cluster: 0,
            next_list: 0,
            figures: 0,
            equations: 0,
            theorems: 0,
            number_headings,
            numbered_section: true,
            heading_numbers: [0; 6],
            has_bibliography: false,
        }
    }

    fn sections(&mut self, source: &Source) {
        for (heading, numbered, doc) in &source.sections {
            self.numbered_section = *numbered;
            let depth = match heading {
                Some(title) => {
                    self.heading(1, vec![plain(title.as_str())]);
                    1
                }
                None => 0,
            };
            for node in &doc.content {
                self.block(node, depth, ParaStyle::Normal);
            }
        }
    }

    fn heading(&mut self, level: u8, mut text: Vec<Inline>) {
        let level = level.clamp(1, 6);
        if self.number_headings && self.numbered_section {
            let at = usize::from(level) - 1;
            self.heading_numbers[at] += 1;
            for deeper in &mut self.heading_numbers[at + 1..] {
                *deeper = 0;
            }
            let number = self.heading_numbers[..=at]
                .iter()
                .map(|n| n.max(&1).to_string())
                .collect::<Vec<_>>()
                .join(".");
            text.insert(0, plain(format!("{number} ")));
        }
        if self.known.is_none() {
            let words = super::document::inline_text(&text);
            self.survey.headings.push((level, words));
        }
        self.out.blocks.push(Block::Heading { level, text });
    }

    /// The citations of one place in the text, as inlines: the style's text, a footnote, or a
    /// note that a work is missing.
    fn cite(&mut self, cited: Vec<(CitationRef, String)>, text: &mut Vec<Inline>) {
        let index = self.next_cluster;
        self.next_cluster += 1;
        let Some((survey, rendered)) = self.known else {
            for (item, fallback) in &cited {
                self.survey
                    .fallbacks
                    .entry(item.reference_id.clone())
                    .or_insert_with(|| fallback.clone());
            }
            self.survey.clusters.push(CitationCluster {
                items: cited.into_iter().map(|(item, _)| item).collect(),
            });
            return;
        };
        self.out.citations += 1;

        let missing: Vec<String> = cited
            .iter()
            .filter(|(item, _)| rendered.missing.contains(&item.reference_id))
            .map(|(item, _)| {
                survey
                    .fallbacks
                    .get(&item.reference_id)
                    .filter(|f| !f.is_empty())
                    .cloned()
                    .unwrap_or_else(|| "unknown source".into())
            })
            .collect();
        if !missing.is_empty() {
            self.out.warnings.add(
                "A cited reference is no longer in your library. It is marked in the text and is \
                 not in the bibliography.",
            );
        }

        let runs = rendered
            .clusters
            .get(index)
            .map(Vec::as_slice)
            .unwrap_or(&[]);
        if !runs.is_empty() {
            if rendered.kind == StyleKind::Note {
                trim_end_of_text(text);
                let note = runs.iter().map(|r| Inline::Text(span_of(r))).collect();
                text.push(Inline::Note(self.out.notes.len()));
                self.out.notes.push(note);
            } else {
                if runs.first().is_some_and(|r| r.superscript) {
                    trim_end_of_text(text);
                }
                text.extend(runs.iter().map(|r| Inline::Text(span_of(r))));
            }
        }
        if !missing.is_empty() {
            text.push(plain(format!(
                "[missing reference: {}]",
                missing.join("; ")
            )));
        }
    }

    fn inlines(&mut self, nodes: &[Node]) -> Vec<Inline> {
        let mut text = Vec::new();
        let mut at = 0;
        while at < nodes.len() {
            let node = &nodes[at];
            at += 1;
            match node.kind.as_str() {
                "text" => text.push(Inline::Text(marked(
                    node.text.as_deref().unwrap_or(""),
                    &node.marks,
                ))),
                "hardBreak" => text.push(Inline::Break),
                "citation" => {
                    // Citations side by side, with only spaces between, are one citation.
                    let mut group = vec![node];
                    loop {
                        let blank = nodes.get(at).is_some_and(|n| {
                            n.kind == "text" && n.text.as_deref().unwrap_or("").trim().is_empty()
                        });
                        let next = at + usize::from(blank);
                        match nodes.get(next) {
                            Some(n) if n.kind == "citation" => {
                                group.push(n);
                                at = next + 1;
                            }
                            _ => break,
                        }
                    }
                    let mut cited: Vec<(CitationRef, String)> = Vec::new();
                    for node in group {
                        let id = node.str("referenceId");
                        if id.is_empty() {
                            continue;
                        }
                        let item = CitationRef {
                            reference_id: id.to_string(),
                            locator: Some(node.str("locator").to_string())
                                .filter(|l| !l.is_empty()),
                        };
                        if !cited.iter().any(|(c, _)| *c == item) {
                            cited.push((item, node.str("fallbackLabel").to_string()));
                        }
                    }
                    if !cited.is_empty() {
                        self.cite(cited, &mut text);
                    }
                }
                "footnoteRef" => {
                    if self.known.is_some() {
                        text.push(Inline::Note(self.out.notes.len()));
                        self.out.notes.push(vec![plain(node.str("text"))]);
                    }
                }
                "mathInline" => {
                    self.math_warning();
                    text.push(Inline::Text(Span {
                        text: node.str("latex").to_string(),
                        code: true,
                        ..Span::default()
                    }));
                }
                "crossRef" => {
                    let label = node.str("label");
                    if let Some((survey, _)) = self.known {
                        match survey.labels.get(label) {
                            Some(reads) => text.push(plain(reads.as_str())),
                            None => {
                                self.out.warnings.add(format!(
                                    "A cross-reference points at \"{label}\", which is not in \
                                     the manuscript."
                                ));
                                text.push(plain("??"));
                            }
                        }
                    }
                }
                "wikilink" => text.push(plain(node.str("label"))),
                _ => {
                    let words = node.plain();
                    if !words.is_empty() {
                        text.push(plain(words));
                    }
                }
            }
        }
        text
    }

    fn math_warning(&mut self) {
        self.out
            .warnings
            .add("Equations are written as their LaTeX source, not typeset.");
    }

    fn paragraph(&mut self, style: ParaStyle, text: Vec<Inline>) {
        self.out.blocks.push(Block::Paragraph { style, text });
    }

    fn image(&mut self, src: &str, alt: &str) {
        if src.is_empty() {
            return;
        }
        match picture(src) {
            Ok(picture) => {
                self.out.blocks.push(Block::Image {
                    image: self.out.images.len(),
                    alt: alt.to_string(),
                });
                self.out.images.push(picture);
            }
            Err(why) => {
                self.out.warnings.add(why);
                if !alt.is_empty() {
                    self.paragraph(ParaStyle::Caption, vec![plain(format!("[Picture: {alt}]"))]);
                }
            }
        }
    }

    fn link(&mut self, label: &str, url: &str) {
        if url.is_empty() {
            return;
        }
        let linked = Span {
            text: if label.is_empty() { url } else { label }.to_string(),
            url: (url.starts_with("http://") || url.starts_with("https://"))
                .then(|| url.to_string()),
            ..Span::default()
        };
        self.paragraph(ParaStyle::Normal, vec![Inline::Text(linked)]);
    }

    fn list(&mut self, node: &Node, depth: u8, level: u8, style: ParaStyle) {
        let ordered = node.kind == "orderedList";
        self.next_list += 1;
        let list = self.next_list;
        let start = node.number("start").unwrap_or(1);
        for (i, item) in node.content.iter().enumerate() {
            let marker = match node.kind.as_str() {
                "orderedList" => format!("{}.", start + i as i64),
                "taskList" if item.flag("checked") => "☒".to_string(),
                "taskList" => "☐".to_string(),
                _ => "•".to_string(),
            };
            let mut marker = Some(marker);
            for child in &item.content {
                match child.kind.as_str() {
                    "bulletList" | "orderedList" | "taskList" => {
                        self.list(child, depth, level + 1, style);
                    }
                    "paragraph" => {
                        let text = self.inlines(&child.content);
                        self.out.blocks.push(Block::ListItem {
                            list,
                            ordered,
                            level,
                            marker: marker.take(),
                            text,
                        });
                    }
                    _ => self.block(child, depth, style),
                }
            }
        }
    }

    /// One block of a page. `depth` is how many heading levels the section's own heading takes,
    /// and `style` is the one plain paragraphs get here.
    fn block(&mut self, node: &Node, depth: u8, style: ParaStyle) {
        match node.kind.as_str() {
            "paragraph" => {
                let text = self.inlines(&node.content);
                if !text.is_empty() {
                    self.paragraph(style, text);
                }
            }
            "heading" => {
                let level = node.number("level").unwrap_or(1).clamp(1, 6) as u8;
                let text = self.inlines(&node.content);
                self.heading(level + depth, text);
            }
            "bulletList" | "orderedList" | "taskList" => self.list(node, depth, 0, style),
            "blockquote" => self.children(node, depth, ParaStyle::Quote),
            "horizontalRule" => self.out.blocks.push(Block::Rule),
            "codeBlock" => self.out.blocks.push(Block::Code { text: node.plain() }),
            "mathBlock" => {
                let (latex, label) = math_label(node.str("latex"));
                let number = (node.flag("numbered") || label.is_some()).then(|| {
                    self.equations += 1;
                    self.equations
                });
                if let (Some(label), Some(number), None) = (label, number, self.known) {
                    self.survey
                        .labels
                        .insert(label, format!("Equation {number}"));
                }
                self.math_warning();
                self.out.blocks.push(Block::Equation { latex, number });
            }
            "theoremBlock" => {
                let kind = match node.str("kind") {
                    "" => "theorem",
                    kind => kind,
                };
                let mut head = capitalised(kind);
                if NUMBERED_THEOREMS.contains(&kind) {
                    self.theorems += 1;
                    head = format!("{head} {}", self.theorems);
                    if !node.str("label").is_empty() && self.known.is_none() {
                        self.survey
                            .labels
                            .insert(format!("thm:{}", node.str("label")), head.clone());
                    }
                }
                if !node.str("title").is_empty() {
                    head = format!("{head} ({})", node.str("title"));
                }
                self.paragraph(
                    ParaStyle::Normal,
                    vec![Inline::Text(Span {
                        text: format!("{head}."),
                        bold: true,
                        ..Span::default()
                    })],
                );
                self.children(node, depth, style);
            }
            "figureBlock" => {
                self.figures += 1;
                let number = self.figures;
                if !node.str("label").is_empty() && self.known.is_none() {
                    self.survey.labels.insert(
                        format!("fig:{}", node.str("label")),
                        format!("Figure {number}"),
                    );
                }
                self.image(node.str("src"), node.str("alt"));
                let mut caption = vec![plain(format!("Figure {number}"))];
                let words = self.inlines(&node.content);
                if !words.is_empty() {
                    caption.push(plain(": "));
                    caption.extend(words);
                }
                self.paragraph(ParaStyle::Caption, caption);
            }
            "imageBlock" => {
                self.image(node.str("src"), node.str("alt"));
                if !node.str("caption").is_empty() {
                    self.paragraph(ParaStyle::Caption, vec![plain(node.str("caption"))]);
                }
            }
            "quoteBlock" => {
                let mut text = vec![plain(format!("“{}”", node.str("quote")))];
                let id = node.str("referenceId");
                let locator = node.number("pageNumber").map(|p| format!("p. {p}"));
                if !id.is_empty() {
                    text.push(plain(" "));
                    let item = CitationRef {
                        reference_id: id.to_string(),
                        locator,
                    };
                    self.cite(vec![(item, String::new())], &mut text);
                } else if let Some(locator) = locator {
                    text.push(plain(format!(" ({locator})")));
                }
                self.paragraph(ParaStyle::Quote, text);
            }
            "callout" => self.children(node, depth, ParaStyle::Quote),
            "toggle" => {
                if !node.str("title").is_empty() {
                    self.paragraph(
                        style,
                        vec![Inline::Text(Span {
                            text: node.str("title").to_string(),
                            bold: true,
                            ..Span::default()
                        })],
                    );
                }
                self.children(node, depth, style);
            }
            "columns" | "column" | "syncedBlock" => self.children(node, depth, style),
            "table" => self.table(node, depth),
            "bibliographyBlock" => {
                if !self.has_bibliography {
                    self.has_bibliography = true;
                    self.out.blocks.push(Block::Bibliography);
                }
            }
            "tocBlock" => {
                if let Some((survey, _)) = self.known {
                    for (level, words) in survey.headings.clone() {
                        let indent = "    ".repeat(usize::from(level.saturating_sub(1)));
                        self.paragraph(ParaStyle::Normal, vec![plain(format!("{indent}{words}"))]);
                    }
                }
            }
            "bookmarkBlock" => self.link(node.str("title"), node.str("url")),
            "embedBlock" => {
                let url = match node.str("url") {
                    "" => node.str("src"),
                    url => url,
                };
                self.link("", url);
            }
            "fileBlock" => {
                self.out
                    .warnings
                    .add("Attached files are named but not included.");
                let name = node.str("name");
                self.paragraph(ParaStyle::Normal, vec![plain(format!("[File: {name}]"))]);
            }
            "mermaidBlock" => {
                self.out
                    .warnings
                    .add("Diagrams are written as their source, not drawn.");
                self.out.blocks.push(Block::Code {
                    text: node.str("source").to_string(),
                });
            }
            "drawingBlock" => self.left_out("Drawings"),
            "databaseBlock" => self.left_out("Databases"),
            _ => self.children(node, depth, style),
        }
    }

    fn left_out(&mut self, what: &str) {
        self.out
            .warnings
            .add(format!("{what} are not included in exports."));
    }

    fn children(&mut self, node: &Node, depth: u8, style: ParaStyle) {
        for child in &node.content {
            self.block(child, depth, style);
        }
    }

    fn table(&mut self, node: &Node, depth: u8) {
        let mut rows = Vec::new();
        for row in &node.content {
            let mut cells = Vec::new();
            for cell in &row.content {
                // A cell holds paragraphs. Anything else in it is kept as its own text.
                let start = self.out.blocks.len();
                for child in &cell.content {
                    self.block(child, depth, ParaStyle::Normal);
                }
                let written = self.out.blocks.split_off(start);
                if written.iter().any(|b| matches!(b, Block::Image { .. })) {
                    self.out
                        .warnings
                        .add("Pictures inside table cells are not included.");
                }
                let paragraphs = written
                    .into_iter()
                    .filter_map(|block| match block {
                        Block::Paragraph { text, .. }
                        | Block::Heading { text, .. }
                        | Block::ListItem { text, .. } => Some(text),
                        Block::Code { text } => Some(vec![plain(text)]),
                        Block::Equation { latex, .. } => Some(vec![plain(latex)]),
                        _ => None,
                    })
                    .collect();
                cells.push(Cell {
                    header: cell.kind == "tableHeader",
                    paragraphs,
                });
            }
            if !cells.is_empty() {
                rows.push(cells);
            }
        }
        if !rows.is_empty() {
            self.out.blocks.push(Block::Table { rows });
        }
    }
}
