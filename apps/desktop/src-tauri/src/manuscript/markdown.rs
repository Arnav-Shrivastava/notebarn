// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Writes a [`Document`] as Markdown, with footnotes in the `[^n]` form. Pictures go in an
//! `assets` folder beside the file, so a manuscript that has any is written as a zip.

use std::io::{Cursor, Write as _};

use zip::write::SimpleFileOptions;
use zip::ZipWriter;

use super::document::{Block, Document, ImageKind, Inline, ParaStyle, Span, BIBLIOGRAPHY_HEADING};
use crate::cite::render::Run;
use crate::error::AppError;

/// Markdown reads these as formatting, so text that contains them is escaped.
fn escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        if matches!(c, '\\' | '`' | '*' | '_' | '[' | ']' | '<' | '>') {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

fn wrapped(text: &str, open: &str, close: &str) -> String {
    // Markers must touch the words, so spaces at either end stay outside them.
    let body = text.trim();
    if body.is_empty() {
        return text.to_string();
    }
    let start = &text[..text.len() - text.trim_start().len()];
    let end = &text[text.trim_end().len()..];
    format!("{start}{open}{body}{close}{end}")
}

fn span(span: &Span) -> String {
    let mut out = if span.code {
        wrapped(&span.text, "`", "`")
    } else {
        escape(&span.text)
    };
    if span.bold {
        out = wrapped(&out, "**", "**");
    }
    if span.italic {
        out = wrapped(&out, "*", "*");
    }
    if span.strike {
        out = wrapped(&out, "~~", "~~");
    }
    if span.superscript {
        out = wrapped(&out, "<sup>", "</sup>");
    }
    if span.subscript {
        out = wrapped(&out, "<sub>", "</sub>");
    }
    if let Some(url) = &span.url {
        out = if span.text == *url {
            format!("<{url}>")
        } else {
            wrapped(&out, "[", &format!("]({})", url.replace(')', "%29")))
        };
    }
    out
}

fn inlines(content: &[Inline]) -> String {
    content
        .iter()
        .map(|inline| match inline {
            Inline::Text(s) => span(s),
            Inline::Break => "  \n".to_string(),
            Inline::Note(index) => format!("[^{}]", index + 1),
        })
        .collect()
}

fn runs(content: &[Run]) -> String {
    content
        .iter()
        .map(|run| {
            span(&Span {
                text: run.text.clone(),
                bold: run.bold,
                italic: run.italic,
                superscript: run.superscript,
                subscript: run.subscript,
                url: run.url.clone(),
                ..Span::default()
            })
        })
        .collect()
}

fn image_name(index: usize, kind: ImageKind) -> String {
    let extension = match kind {
        ImageKind::Png => "png",
        ImageKind::Jpeg => "jpg",
        ImageKind::Gif => "gif",
        ImageKind::Webp => "webp",
    };
    format!("assets/image{}.{extension}", index + 1)
}

pub fn text(document: &Document) -> String {
    let mut blocks: Vec<String> = Vec::new();
    if !document.title.is_empty() {
        blocks.push(format!("# {}", escape(&document.title)));
    }
    if !document.authors.is_empty() {
        blocks.push(escape(&document.authors));
    }
    if !document.affiliation.is_empty() {
        blocks.push(format!("*{}*", escape(&document.affiliation)));
    }
    // Items of one list sit on adjacent lines; everything else is separated by a blank line.
    let mut in_list = false;
    for block in &document.blocks {
        let is_item = matches!(block, Block::ListItem { .. });
        let out = match block {
            Block::Heading { level, text } => format!(
                "{} {}",
                "#".repeat(usize::from(*level + 1).min(6)),
                inlines(text)
            ),
            Block::Paragraph { style, text } => match style {
                ParaStyle::Normal => inlines(text),
                ParaStyle::Quote => format!("> {}", inlines(text).replace('\n', "\n> ")),
                ParaStyle::Caption => wrapped(&inlines(text), "*", "*"),
            },
            Block::ListItem {
                level,
                marker,
                text,
                ordered,
                ..
            } => {
                let indent = "    ".repeat(usize::from(*level));
                match marker.as_deref() {
                    Some("☐") => format!("{indent}- [ ] {}", inlines(text)),
                    Some("☒") => format!("{indent}- [x] {}", inlines(text)),
                    Some(marker) if *ordered => format!("{indent}{marker} {}", inlines(text)),
                    Some(_) => format!("{indent}- {}", inlines(text)),
                    None => format!("\n{indent}    {}", inlines(text)),
                }
            }
            Block::Code { text } => {
                let fence = if text.contains("```") { "~~~~" } else { "```" };
                format!("{fence}\n{text}\n{fence}")
            }
            Block::Equation { latex, number } => match number {
                Some(n) => format!("$$\n{latex}\n$$\n({n})"),
                None => format!("$$\n{latex}\n$$"),
            },
            Block::Table { rows } => {
                let columns = rows.iter().map(Vec::len).max().unwrap_or(1);
                let mut lines = Vec::new();
                for (i, row) in rows.iter().enumerate() {
                    let cells: Vec<String> = (0..columns)
                        .map(|c| {
                            row.get(c)
                                .map(|cell| {
                                    cell.paragraphs
                                        .iter()
                                        .map(|p| inlines(p))
                                        .collect::<Vec<_>>()
                                        .join(" ")
                                        .replace('|', "\\|")
                                        .replace('\n', " ")
                                })
                                .unwrap_or_default()
                        })
                        .collect();
                    lines.push(format!("| {} |", cells.join(" | ")));
                    if i == 0 {
                        lines.push(format!("|{}", " --- |".repeat(columns)));
                    }
                }
                lines.join("\n")
            }
            Block::Image { image, alt } => match document.images.get(*image) {
                Some(picture) => {
                    format!("![{}]({})", escape(alt), image_name(*image, picture.kind))
                }
                None => String::new(),
            },
            Block::Rule => "---".to_string(),
            Block::Bibliography => {
                let mut out = vec![format!("## {BIBLIOGRAPHY_HEADING}")];
                out.extend(document.bibliography.iter().map(|entry| {
                    if entry.label.is_empty() {
                        runs(&entry.runs)
                    } else {
                        format!("{} {}", runs(&entry.label), runs(&entry.runs))
                    }
                }));
                out.join("\n\n")
            }
        };
        if is_item && in_list {
            if let Some(last) = blocks.last_mut() {
                last.push('\n');
                last.push_str(&out);
            }
        } else if !out.is_empty() {
            blocks.push(out);
        }
        in_list = is_item;
    }
    for (i, note) in document.notes.iter().enumerate() {
        blocks.push(format!("[^{}]: {}", i + 1, inlines(note)));
    }
    let mut out = blocks.join("\n\n");
    out.push('\n');
    out
}

/// The bytes to save and their file extension: `md`, or `zip` when there are pictures.
pub fn write(document: &Document, name: &str) -> Result<(Vec<u8>, &'static str), AppError> {
    let markdown = text(document);
    if document.images.is_empty() {
        return Ok((markdown.into_bytes(), "md"));
    }
    let failed = |e: String| AppError::Internal(format!("Could not write the Markdown: {e}"));
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let options = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    zip.start_file(format!("{name}.md"), options)
        .map_err(|e| failed(e.to_string()))?;
    zip.write_all(markdown.as_bytes())
        .map_err(|e| failed(e.to_string()))?;
    for (i, picture) in document.images.iter().enumerate() {
        zip.start_file(image_name(i, picture.kind), options)
            .map_err(|e| failed(e.to_string()))?;
        zip.write_all(&picture.bytes)
            .map_err(|e| failed(e.to_string()))?;
    }
    let bytes = zip
        .finish()
        .map_err(|e| failed(e.to_string()))?
        .into_inner();
    Ok((bytes, "zip"))
}
