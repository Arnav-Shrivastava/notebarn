// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The manuscript as the writers see it: a flat list of blocks with citations, footnotes, numbers
//! and cross-references already worked out.

use std::collections::BTreeMap;

use crate::cite::render::BibliographyEntry;

use super::model::PageSize;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Span {
    pub text: String,
    pub bold: bool,
    pub italic: bool,
    pub underline: bool,
    pub strike: bool,
    pub code: bool,
    pub superscript: bool,
    pub subscript: bool,
    pub small_caps: bool,
    pub url: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Inline {
    Text(Span),
    Break,
    /// A footnote, by its place in `Document::notes`.
    Note(usize),
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum ParaStyle {
    #[default]
    Normal,
    Quote,
    Caption,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Cell {
    pub header: bool,
    pub paragraphs: Vec<Vec<Inline>>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Block {
    /// Level 1 is a section.
    Heading {
        level: u8,
        text: Vec<Inline>,
    },
    Paragraph {
        style: ParaStyle,
        text: Vec<Inline>,
    },
    /// One entry of a list, or a further paragraph of it when `marker` is `None`.
    ListItem {
        /// Which list this is in, so that each numbered list starts again.
        list: usize,
        ordered: bool,
        level: u8,
        marker: Option<String>,
        text: Vec<Inline>,
    },
    Code {
        text: String,
    },
    Equation {
        latex: String,
        number: Option<usize>,
    },
    Table {
        rows: Vec<Vec<Cell>>,
    },
    /// A picture, by its place in `Document::images`.
    Image {
        image: usize,
        alt: String,
    },
    Rule,
    Bibliography,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ImageKind {
    Png,
    Jpeg,
    Gif,
    Webp,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Picture {
    pub bytes: Vec<u8>,
    pub kind: ImageKind,
    pub width: u32,
    pub height: u32,
}

/// Things that could not be carried over, each said once with how often it happened.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Warnings(BTreeMap<String, u32>);

impl Warnings {
    pub fn add(&mut self, message: impl Into<String>) {
        *self.0.entry(message.into()).or_default() += 1;
    }

    pub fn into_list(self) -> Vec<String> {
        self.0
            .into_iter()
            .map(|(message, count)| match count {
                1 => message,
                n => format!("{message} ({n} places)"),
            })
            .collect()
    }
}

#[derive(Debug, Clone, Default)]
pub struct Document {
    pub title: String,
    pub authors: String,
    pub affiliation: String,
    pub page_size: PageSize,
    /// The language tag of the text, such as `en-US`.
    pub language: String,
    pub blocks: Vec<Block>,
    pub notes: Vec<Vec<Inline>>,
    pub images: Vec<Picture>,
    pub bibliography: Vec<BibliographyEntry>,
    pub hanging_indent: bool,
    pub citations: u32,
    pub warnings: Warnings,
}

/// The heading above the list of works.
pub const BIBLIOGRAPHY_HEADING: &str = "References";

pub fn plain(text: impl Into<String>) -> Inline {
    Inline::Text(Span {
        text: text.into(),
        ..Span::default()
    })
}

pub fn inline_text(inlines: &[Inline]) -> String {
    inlines
        .iter()
        .map(|i| match i {
            Inline::Text(span) => span.text.as_str(),
            Inline::Break => "\n",
            Inline::Note(_) => "",
        })
        .collect()
}
