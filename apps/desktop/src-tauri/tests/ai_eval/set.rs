// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The sample libraries and the labelled questions, as the evaluation reads them.

use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;

use serde::Deserialize;

pub fn eval_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/ai_eval")
}

pub fn sample_path(paper: &str) -> PathBuf {
    eval_dir().join("samples").join(format!("{paper}.pdf"))
}

#[derive(Debug, Deserialize)]
pub struct Manifest {
    pub libraries: Vec<LibraryEntry>,
}

#[derive(Debug, Deserialize)]
pub struct LibraryEntry {
    pub id: String,
    pub title: String,
    pub papers: Vec<Paper>,
}

#[derive(Debug, Deserialize)]
pub struct Paper {
    pub id: String,
    pub title: String,
    pub authors: String,
    pub year: u32,
    pub identifier: String,
    pub licence: String,
    pub pages: u32,
    pub sha256: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Review {
    pub drafted_by: String,
    pub drafted_on: String,
    pub founder_reviewed_on: Option<String>,
    pub founder_reviewed_by: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct Gold {
    pub paper: String,
    pub pages: Vec<u32>,
    /// Words that must be on one of these pages, so a gold page cannot drift from the paper.
    pub evidence: String,
}

#[derive(Debug, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
pub enum Question {
    Answerable {
        id: String,
        scope: String,
        question: String,
        answer: String,
        gold: Vec<Gold>,
    },
    Unanswerable {
        id: String,
        scope: String,
        question: String,
        why: String,
        /// Words that no paper in the scope contains, checked against the extracted text.
        absent_terms: Vec<String>,
        /// Nothing in the library is about it, as against a question that is close to the papers
        /// but whose answer is not in them.
        #[serde(default)]
        off_topic: bool,
    },
    /// One cell of a literature-review table: what the paper says in one column, or that it says
    /// nothing there.
    Matrix {
        id: String,
        paper: String,
        /// One of the matrix columns the fill writes: "Research question", "Methodology",
        /// "Sample size", "Key findings" or "Limitations".
        column: String,
        /// False when the paper does not report it, and the right cell is "not reported".
        reported: bool,
        /// The pages a cell may be read from, when the paper reports it.
        #[serde(default)]
        gold_pages: Vec<u32>,
        /// Words in lower case that are on one of the gold pages.
        #[serde(default)]
        evidence: String,
        /// When the paper does not report it: words that are nowhere in the paper.
        #[serde(default)]
        absent_terms: Vec<String>,
        note: String,
    },
    Reading {
        id: String,
        paper: String,
        task: String,
        /// The pages of the paper that carry its content, not its references.
        body_pages: Vec<u32>,
        /// Pages a good result should cite at least one of.
        key_pages: Vec<u32>,
        note: String,
    },
}

impl Question {
    pub fn id(&self) -> &str {
        match self {
            Self::Answerable { id, .. }
            | Self::Unanswerable { id, .. }
            | Self::Matrix { id, .. }
            | Self::Reading { id, .. } => id,
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct QuestionFile {
    pub library: String,
    pub review: Review,
    pub questions: Vec<Question>,
}

pub fn manifest() -> Manifest {
    let text = fs::read_to_string(eval_dir().join("samples.json")).expect("samples.json");
    serde_json::from_str(&text).expect("samples.json is valid")
}

/// Every question file, in library order.
pub fn question_files() -> Vec<QuestionFile> {
    let mut files: Vec<QuestionFile> = fs::read_dir(eval_dir())
        .expect("the evaluation folder")
        .filter_map(Result::ok)
        .filter(|e| e.file_name().to_string_lossy().starts_with("questions-"))
        .map(|e| {
            let text = fs::read_to_string(e.path()).expect("a question file");
            serde_json::from_str(&text)
                .unwrap_or_else(|err| panic!("{} is not valid: {err}", e.path().display()))
        })
        .collect();
    files.sort_by(|a, b| a.library.cmp(&b.library));
    files
}

/// Text reduced to lower-case words, so a phrase can be found whatever the line breaks, ligatures
/// and punctuation of the PDF.
pub fn normalise(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut pending_space = false;
    for c in text.chars() {
        let expanded: &str = match c {
            '\u{FB00}' => "ff",
            '\u{FB01}' => "fi",
            '\u{FB02}' => "fl",
            '\u{FB03}' => "ffi",
            '\u{FB04}' => "ffl",
            _ => "",
        };
        let mut push = |ch: char| {
            if ch.is_ascii_alphanumeric() {
                if pending_space && !out.is_empty() {
                    out.push(' ');
                }
                pending_space = false;
                out.push(ch.to_ascii_lowercase());
            } else {
                pending_space = true;
            }
        };
        if expanded.is_empty() {
            push(c);
        } else {
            expanded.chars().for_each(&mut push);
        }
    }
    out
}

/// Whether `phrase` occurs in `text`, ignoring spaces. The text layer of a PDF often runs words
/// together or splits them ("alsoknownas", "com putational"), so words are not compared, letters
/// are. Both arguments are already normalised.
pub fn has_phrase(text: &str, phrase: &str) -> bool {
    let squash = |s: &str| s.replace(' ', "");
    squash(text).contains(&squash(phrase))
}

/// A paper's id to the library that holds it.
pub fn paper_libraries(manifest: &Manifest) -> HashMap<String, String> {
    manifest
        .libraries
        .iter()
        .flat_map(|l| l.papers.iter().map(|p| (p.id.clone(), l.id.clone())))
        .collect()
}
