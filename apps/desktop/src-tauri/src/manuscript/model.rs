// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! What the interface sends to describe a manuscript, and what an export reports back.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum PageSize {
    #[default]
    A4,
    Letter,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum ExportKind {
    Docx,
    Pdf,
    Markdown,
}

impl ExportKind {
    pub fn extension(self) -> &'static str {
        match self {
            ExportKind::Docx => "docx",
            ExportKind::Pdf => "pdf",
            ExportKind::Markdown => "md",
        }
    }
}

/// One page of the manuscript, in the order they are written.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ManuscriptSection {
    pub page_id: String,
    pub include: bool,
    /// Whether the page's title is printed as the section's heading.
    pub show_title: bool,
    /// Whether the section's headings are numbered, when headings are.
    pub numbered: bool,
}

/// How a page and its sections are put together into one document. Kept per page.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
pub struct ManuscriptSettings {
    pub title: String,
    pub authors: String,
    pub affiliation: String,
    pub sections: Vec<ManuscriptSection>,
    pub word_goal: Option<u32>,
    pub page_size: PageSize,
    pub number_headings: bool,
}

#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ExportSection {
    /// The section's heading, or `None` to add its text without one.
    pub heading: Option<String>,
    pub numbered: bool,
    /// The page's content, as the editor stores it.
    #[ts(type = "unknown")]
    pub doc: serde_json::Value,
}

#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ExportRequest {
    pub workspace_id: String,
    pub kind: ExportKind,
    pub style_id: String,
    #[serde(default)]
    pub locale: Option<String>,
    pub page_size: PageSize,
    pub number_headings: bool,
    pub title: String,
    pub authors: String,
    pub affiliation: String,
    pub sections: Vec<ExportSection>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ExportOutcome {
    /// Where the file was written.
    pub path: String,
    /// Citations in the text, and works in the bibliography.
    pub citations: u32,
    pub references: u32,
    /// Pages of the PDF. Zero for other kinds, which are laid out by the program that opens them.
    pub pages: u32,
    /// What could not be carried over, in words to act on.
    pub warnings: Vec<String>,
}
