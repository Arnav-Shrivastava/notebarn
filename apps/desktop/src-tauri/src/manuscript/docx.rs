// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Writes a [`Document`] as a Word file: real headings, lists, tables, footnotes and pictures.

use std::fmt::Write as _;
use std::io::{Cursor, Write as _};

use zip::write::SimpleFileOptions;
use zip::ZipWriter;

use super::document::{
    Block, Cell, Document, ImageKind, Inline, ParaStyle, Picture, Span, BIBLIOGRAPHY_HEADING,
};
use super::model::PageSize;
use crate::cite::render::Run;
use crate::error::AppError;

const NS: &str = concat!(
    r#"xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" "#,
    r#"xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" "#,
    r#"xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" "#,
    r#"xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" "#,
    r#"xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture""#
);
const HEADER: &str = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>"#;
const REL: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
/// Page margins, in twentieths of a point: one inch.
const MARGIN: u32 = 1440;
const EMU_PER_PIXEL: u64 = 9525;
const EMU_PER_TWIP: u64 = 635;

/// Text made safe to put in XML. Characters XML cannot hold are dropped.
fn escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\t' | '\n' => out.push(c),
            '\u{FFFE}' | '\u{FFFF}' => {}
            c if c < ' ' => {}
            c => out.push(c),
        }
    }
    out
}

fn text_run(span: &Span, style: Option<&str>) -> String {
    let mut props = String::new();
    if let Some(style) = style {
        let _ = write!(props, r#"<w:rStyle w:val="{style}"/>"#);
    }
    if span.code {
        props.push_str(
            r#"<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/>"#,
        );
    }
    for (on, tag) in [
        (span.bold, "<w:b/>"),
        (span.italic, "<w:i/>"),
        (span.small_caps, "<w:smallCaps/>"),
        (span.strike, "<w:strike/>"),
    ] {
        if on {
            props.push_str(tag);
        }
    }
    if span.underline {
        props.push_str(r#"<w:u w:val="single"/>"#);
    }
    if span.superscript {
        props.push_str(r#"<w:vertAlign w:val="superscript"/>"#);
    } else if span.subscript {
        props.push_str(r#"<w:vertAlign w:val="subscript"/>"#);
    }
    let mut out = String::from("<w:r>");
    if !props.is_empty() {
        let _ = write!(out, "<w:rPr>{props}</w:rPr>");
    }
    for (i, line) in span.text.split('\n').enumerate() {
        if i > 0 {
            out.push_str("<w:br/>");
        }
        for (j, part) in line.split('\t').enumerate() {
            if j > 0 {
                out.push_str("<w:tab/>");
            }
            if !part.is_empty() {
                let _ = write!(out, r#"<w:t xml:space="preserve">{}</w:t>"#, escape(part));
            }
        }
    }
    out.push_str("</w:r>");
    out
}

/// The relationships of one part: what its ids point at.
#[derive(Default)]
struct Relations {
    entries: Vec<(String, String, bool)>,
}

impl Relations {
    fn add(&mut self, kind: &str, target: &str, external: bool) -> String {
        let id = format!("rId{}", self.entries.len() + 1);
        self.entries
            .push((format!("{REL}/{kind}"), target.to_string(), external));
        id
    }

    fn xml(&self) -> String {
        let mut out = format!(
            r#"{HEADER}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">"#
        );
        for (i, (kind, target, external)) in self.entries.iter().enumerate() {
            let mode = if *external {
                r#" TargetMode="External""#
            } else {
                ""
            };
            let _ = write!(
                out,
                r#"<Relationship Id="rId{}" Type="{kind}" Target="{}"{mode}/>"#,
                i + 1,
                escape(target)
            );
        }
        out.push_str("</Relationships>");
        out
    }
}

fn inlines(content: &[Inline], relations: &mut Relations) -> String {
    let mut out = String::new();
    for inline in content {
        match inline {
            Inline::Text(span) => match &span.url {
                Some(url) => {
                    let id = relations.add("hyperlink", url, true);
                    let _ = write!(
                        out,
                        r#"<w:hyperlink r:id="{id}">{}</w:hyperlink>"#,
                        text_run(span, Some("Hyperlink"))
                    );
                }
                None => out.push_str(&text_run(span, None)),
            },
            Inline::Break => out.push_str("<w:r><w:br/></w:r>"),
            Inline::Note(index) => {
                let _ = write!(
                    out,
                    r#"<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="{}"/></w:r>"#,
                    index + 1
                );
            }
        }
    }
    out
}

fn paragraph(props: &str, body: &str) -> String {
    if props.is_empty() {
        format!("<w:p>{body}</w:p>")
    } else {
        format!("<w:p><w:pPr>{props}</w:pPr>{body}</w:p>")
    }
}

fn styled(style: &str, body: &str) -> String {
    paragraph(&format!(r#"<w:pStyle w:val="{style}"/>"#), body)
}

fn runs_xml(runs: &[Run], relations: &mut Relations) -> String {
    let content: Vec<Inline> = runs
        .iter()
        .map(|run| {
            Inline::Text(Span {
                text: run.text.clone(),
                bold: run.bold,
                italic: run.italic,
                underline: run.underline,
                superscript: run.superscript,
                subscript: run.subscript,
                small_caps: run.small_caps,
                url: run.url.clone(),
                ..Span::default()
            })
        })
        .collect();
    inlines(&content, relations)
}

fn text_width(page: PageSize) -> u32 {
    page_twips(page).0 - 2 * MARGIN
}

fn page_twips(page: PageSize) -> (u32, u32) {
    match page {
        PageSize::A4 => (11906, 16838),
        PageSize::Letter => (12240, 15840),
    }
}

/// The picture as a format Word opens: WebP is turned into PNG.
fn media(picture: &Picture) -> Result<(Vec<u8>, &'static str), AppError> {
    Ok(match picture.kind {
        ImageKind::Png => (picture.bytes.clone(), "png"),
        ImageKind::Jpeg => (picture.bytes.clone(), "jpg"),
        ImageKind::Gif => (picture.bytes.clone(), "gif"),
        ImageKind::Webp => {
            let decoded =
                image::load_from_memory_with_format(&picture.bytes, image::ImageFormat::WebP)
                    .map_err(|e| AppError::Internal(format!("Could not read a picture: {e}")))?;
            let mut png = Cursor::new(Vec::new());
            decoded
                .write_to(&mut png, image::ImageFormat::Png)
                .map_err(|e| AppError::Internal(format!("Could not convert a picture: {e}")))?;
            (png.into_inner(), "png")
        }
    })
}

fn drawing(picture: &Picture, number: usize, relation: &str, alt: &str, page: PageSize) -> String {
    let max_width = u64::from(text_width(page)) * EMU_PER_TWIP;
    let max_height = u64::from(page_twips(page).1 - 4 * MARGIN) * EMU_PER_TWIP;
    let mut cx = u64::from(picture.width) * EMU_PER_PIXEL;
    let mut cy = u64::from(picture.height) * EMU_PER_PIXEL;
    if cx > max_width {
        cy = cy * max_width / cx;
        cx = max_width;
    }
    if cy > max_height {
        cx = cx * max_height / cy;
        cy = max_height;
    }
    let alt = escape(alt);
    format!(
        r#"<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="{cx}" cy="{cy}"/><wp:docPr id="{number}" name="Picture {number}" descr="{alt}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="{number}" name="Picture {number}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="{relation}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>"#
    )
}

fn table(rows: &[Vec<Cell>], page: PageSize, relations: &mut Relations) -> String {
    let columns = rows.iter().map(Vec::len).max().unwrap_or(1).max(1);
    let width = text_width(page) / columns as u32;
    let mut out = String::from(
        r#"<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="5000" w:type="pct"/></w:tblPr><w:tblGrid>"#,
    );
    for _ in 0..columns {
        let _ = write!(out, r#"<w:gridCol w:w="{width}"/>"#);
    }
    out.push_str("</w:tblGrid>");
    for (r, row) in rows.iter().enumerate() {
        out.push_str("<w:tr>");
        if r == 0 && row.iter().all(|c| c.header) {
            out.push_str("<w:trPr><w:tblHeader/></w:trPr>");
        }
        for c in 0..columns {
            let _ = write!(
                out,
                r#"<w:tc><w:tcPr><w:tcW w:w="{width}" w:type="dxa"/></w:tcPr>"#
            );
            let cell = row.get(c);
            let paragraphs = cell.map(|c| c.paragraphs.as_slice()).unwrap_or(&[]);
            let style = if cell.is_some_and(|c| c.header) {
                "TableHeading"
            } else {
                "TableText"
            };
            for text in paragraphs {
                out.push_str(&styled(style, &inlines(text, relations)));
            }
            if paragraphs.is_empty() {
                out.push_str(&styled(style, ""));
            }
            out.push_str("</w:tc>");
        }
        out.push_str("</w:tr>");
    }
    out.push_str("</w:tbl>");
    // Two tables with nothing between them would be read as one.
    out.push_str(&styled("TableText", ""));
    out
}

struct Body {
    xml: String,
    /// For each numbered or bulleted list: whether it is ordered, its level and where it starts.
    lists: Vec<(bool, u8, u32)>,
    list_numbers: std::collections::HashMap<usize, usize>,
}

impl Body {
    fn list_item(
        &mut self,
        list: usize,
        ordered: bool,
        level: u8,
        marker: Option<&str>,
        text: &str,
    ) {
        let level = level.min(5);
        let indent = 720 * (u32::from(level) + 1);
        let Some(marker) = marker else {
            let props = format!(r#"<w:pStyle w:val="ListParagraph"/><w:ind w:left="{indent}"/>"#);
            self.xml.push_str(&paragraph(&props, text));
            return;
        };
        // A task's box is part of its text; Word has no list that draws one.
        if marker == "☐" || marker == "☒" {
            let props = format!(
                r#"<w:pStyle w:val="ListParagraph"/><w:ind w:left="{indent}" w:hanging="360"/>"#
            );
            let box_run = text_run(
                &Span {
                    text: format!("{marker}\t"),
                    ..Span::default()
                },
                None,
            );
            self.xml.push_str(&paragraph(&props, &(box_run + text)));
            return;
        }
        let number = match self.list_numbers.get(&list) {
            Some(number) => *number,
            None => {
                let start = marker.trim_end_matches('.').parse().unwrap_or(1);
                self.lists.push((ordered, level, start));
                self.list_numbers.insert(list, self.lists.len());
                self.lists.len()
            }
        };
        let props = format!(
            r#"<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="{level}"/><w:numId w:val="{number}"/></w:numPr>"#
        );
        self.xml.push_str(&paragraph(&props, text));
    }
}

fn numbering(lists: &[(bool, u8, u32)]) -> String {
    let mut out = format!("{HEADER}<w:numbering {NS}>");
    for (id, ordered) in [(0, false), (1, true)] {
        let _ = write!(out, r#"<w:abstractNum w:abstractNumId="{id}">"#);
        for level in 0..6u32 {
            let format = match (ordered, level % 3) {
                (false, _) => "bullet",
                (true, 0) => "decimal",
                (true, 1) => "lowerLetter",
                (true, _) => "lowerRoman",
            };
            let text = if ordered {
                format!("%{}.", level + 1)
            } else {
                "•".to_string()
            };
            let _ = write!(
                out,
                r#"<w:lvl w:ilvl="{level}"><w:start w:val="1"/><w:numFmt w:val="{format}"/><w:lvlText w:val="{text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="{}" w:hanging="360"/></w:pPr></w:lvl>"#,
                720 * (level + 1)
            );
        }
        out.push_str("</w:abstractNum>");
    }
    for (i, (ordered, level, start)) in lists.iter().enumerate() {
        let _ = write!(
            out,
            r#"<w:num w:numId="{}"><w:abstractNumId w:val="{}"/><w:lvlOverride w:ilvl="{level}"><w:startOverride w:val="{start}"/></w:lvlOverride></w:num>"#,
            i + 1,
            u8::from(*ordered)
        );
    }
    out.push_str("</w:numbering>");
    out
}

fn style(id: &str, name: &str, paragraph_props: &str, run_props: &str) -> String {
    format!(
        r#"<w:style w:type="paragraph" w:styleId="{id}"><w:name w:val="{name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr>{paragraph_props}</w:pPr><w:rPr>{run_props}</w:rPr></w:style>"#
    )
}

fn styles(language: &str) -> String {
    let mut out = format!(
        r#"{HEADER}<w:styles {NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="{}"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>"#,
        escape(language)
    );
    out.push_str(r#"<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>"#);
    let center = r#"<w:jc w:val="center"/>"#;
    out.push_str(&style(
        "Title",
        "Title",
        center,
        r#"<w:b/><w:sz w:val="36"/>"#,
    ));
    out.push_str(&style("Subtitle", "Subtitle", center, ""));
    out.push_str(&style("Affiliation", "Affiliation", center, "<w:i/>"));
    for (level, size) in [(1, 32), (2, 28), (3, 26), (4, 24), (5, 24), (6, 24)] {
        out.push_str(&style(
            &format!("Heading{level}"),
            &format!("heading {level}"),
            &format!(
                r#"<w:keepNext/><w:keepLines/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="{}"/>"#,
                level - 1
            ),
            &format!(r#"<w:b/><w:sz w:val="{size}"/>"#),
        ));
    }
    out.push_str(&style(
        "Quote",
        "Quote",
        r#"<w:ind w:left="720" w:right="720"/>"#,
        "",
    ));
    out.push_str(&style(
        "Caption",
        "caption",
        center,
        r#"<w:sz w:val="20"/>"#,
    ));
    out.push_str(&style(
        "Code",
        "Code",
        r#"<w:spacing w:after="160" w:line="240" w:lineRule="auto"/>"#,
        r#"<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/><w:sz w:val="20"/>"#,
    ));
    out.push_str(&style("Equation", "Equation", center, r#"<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/><w:sz w:val="22"/>"#));
    out.push_str(&style(
        "ListParagraph",
        "List Paragraph",
        r#"<w:spacing w:after="60"/>"#,
        "",
    ));
    out.push_str(&style(
        "Bibliography",
        "Bibliography",
        r#"<w:spacing w:after="120"/>"#,
        "",
    ));
    out.push_str(&style(
        "TableText",
        "Table Text",
        r#"<w:spacing w:after="0" w:line="240" w:lineRule="auto"/>"#,
        r#"<w:sz w:val="20"/>"#,
    ));
    out.push_str(&style(
        "TableHeading",
        "Table Heading",
        r#"<w:spacing w:after="0" w:line="240" w:lineRule="auto"/>"#,
        r#"<w:b/><w:sz w:val="20"/>"#,
    ));
    out.push_str(&style(
        "FootnoteText",
        "footnote text",
        r#"<w:spacing w:after="0" w:line="240" w:lineRule="auto"/>"#,
        r#"<w:sz w:val="20"/>"#,
    ));
    out.push_str(r#"<w:style w:type="character" w:styleId="FootnoteReference"><w:name w:val="footnote reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>"#);
    out.push_str(r#"<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>"#);
    out.push_str(r#"<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:color="808080"/><w:left w:val="single" w:sz="4" w:color="808080"/><w:bottom w:val="single" w:sz="4" w:color="808080"/><w:right w:val="single" w:sz="4" w:color="808080"/><w:insideH w:val="single" w:sz="4" w:color="808080"/><w:insideV w:val="single" w:sz="4" w:color="808080"/></w:tblBorders><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>"#);
    out.push_str("</w:styles>");
    out
}

fn footnotes(document: &Document, relations: &mut Relations) -> String {
    let mut out = format!(
        r#"{HEADER}<w:footnotes {NS}><w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>"#
    );
    for (i, note) in document.notes.iter().enumerate() {
        let mark = r#"<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> </w:t></w:r>"#;
        let body = format!("{mark}{}", inlines(note, relations));
        let _ = write!(
            out,
            r#"<w:footnote w:id="{}">{}</w:footnote>"#,
            i + 1,
            styled("FootnoteText", &body)
        );
    }
    out.push_str("</w:footnotes>");
    out
}

pub fn write(document: &Document) -> Result<Vec<u8>, AppError> {
    let mut relations = Relations::default();
    relations.add("styles", "styles.xml", false);
    relations.add("settings", "settings.xml", false);
    relations.add("numbering", "numbering.xml", false);
    relations.add("footnotes", "footnotes.xml", false);
    let footer = relations.add("footer", "footer1.xml", false);

    let mut media_files = Vec::new();
    let mut picture_ids = Vec::new();
    for (i, picture) in document.images.iter().enumerate() {
        let (bytes, extension) = media(picture)?;
        let name = format!("media/image{}.{extension}", i + 1);
        picture_ids.push(relations.add("image", &name, false));
        media_files.push((name, bytes));
    }

    let mut body = Body {
        xml: String::new(),
        lists: Vec::new(),
        list_numbers: Default::default(),
    };
    for (style, text) in [
        ("Title", &document.title),
        ("Subtitle", &document.authors),
        ("Affiliation", &document.affiliation),
    ] {
        if !text.is_empty() {
            let run = text_run(
                &Span {
                    text: text.clone(),
                    ..Span::default()
                },
                None,
            );
            body.xml.push_str(&styled(style, &run));
        }
    }

    for block in &document.blocks {
        match block {
            Block::Heading { level, text } => {
                let content = inlines(text, &mut relations);
                body.xml
                    .push_str(&styled(&format!("Heading{level}"), &content));
            }
            Block::Paragraph { style, text } => {
                let content = inlines(text, &mut relations);
                body.xml.push_str(&match style {
                    ParaStyle::Normal => paragraph("", &content),
                    ParaStyle::Quote => styled("Quote", &content),
                    ParaStyle::Caption => styled("Caption", &content),
                });
            }
            Block::ListItem {
                list,
                ordered,
                level,
                marker,
                text,
            } => {
                let content = inlines(text, &mut relations);
                body.list_item(*list, *ordered, *level, marker.as_deref(), &content);
            }
            Block::Code { text } => {
                let run = text_run(
                    &Span {
                        text: text.clone(),
                        ..Span::default()
                    },
                    None,
                );
                body.xml.push_str(&styled("Code", &run));
            }
            Block::Equation { latex, number } => {
                let text = match number {
                    Some(n) => format!("{latex}    ({n})"),
                    None => latex.clone(),
                };
                let run = text_run(
                    &Span {
                        text,
                        ..Span::default()
                    },
                    None,
                );
                body.xml.push_str(&styled("Equation", &run));
            }
            Block::Table { rows } => {
                let xml = table(rows, document.page_size, &mut relations);
                body.xml.push_str(&xml);
            }
            Block::Image { image, alt } => {
                if let (Some(picture), Some(id)) =
                    (document.images.get(*image), picture_ids.get(*image))
                {
                    let run = drawing(picture, image + 1, id, alt, document.page_size);
                    body.xml
                        .push_str(&paragraph(r#"<w:keepNext/><w:jc w:val="center"/>"#, &run));
                }
            }
            Block::Rule => body.xml.push_str(&paragraph(
                r#"<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="808080"/></w:pBdr>"#,
                "",
            )),
            Block::Bibliography => {
                let title = text_run(
                    &Span {
                        text: BIBLIOGRAPHY_HEADING.into(),
                        ..Span::default()
                    },
                    None,
                );
                body.xml.push_str(&styled("Heading1", &title));
                for entry in &document.bibliography {
                    let mut content = String::new();
                    if !entry.label.is_empty() {
                        content.push_str(&runs_xml(&entry.label, &mut relations));
                        content.push_str("<w:r><w:tab/></w:r>");
                    }
                    content.push_str(&runs_xml(&entry.runs, &mut relations));
                    let hanging = document.hanging_indent || !entry.label.is_empty();
                    let indent = if hanging {
                        r#"<w:ind w:left="720" w:hanging="720"/>"#
                    } else {
                        ""
                    };
                    body.xml.push_str(&paragraph(
                        &format!(r#"<w:pStyle w:val="Bibliography"/>{indent}"#),
                        &content,
                    ));
                }
            }
        }
    }

    let (width, height) = page_twips(document.page_size);
    let document_xml = format!(
        r#"{HEADER}<w:document {NS}><w:body>{}<w:sectPr><w:footerReference w:type="default" r:id="{footer}"/><w:pgSz w:w="{width}" w:h="{height}"/><w:pgMar w:top="{MARGIN}" w:right="{MARGIN}" w:bottom="{MARGIN}" w:left="{MARGIN}" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>"#,
        body.xml
    );

    let mut note_relations = Relations::default();
    let footnotes_xml = footnotes(document, &mut note_relations);

    let content_types = format!(
        r#"{HEADER}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>"#
    );
    let root = format!(
        r#"{HEADER}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="{REL}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>"#
    );
    let core = format!(
        r#"{HEADER}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>{}</dc:title><dc:creator>{}</dc:creator></cp:coreProperties>"#,
        escape(&document.title),
        escape(&document.authors)
    );
    let settings = format!(
        r#"{HEADER}<w:settings {NS}><w:footnotePr><w:footnote w:id="-1"/><w:footnote w:id="0"/></w:footnotePr></w:settings>"#
    );
    let footer_xml = format!(
        r#"{HEADER}<w:ftr {NS}><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:fldSimple w:instr="PAGE"><w:r><w:t>1</w:t></w:r></w:fldSimple></w:p></w:ftr>"#
    );

    let mut files: Vec<(String, Vec<u8>)> = vec![
        ("[Content_Types].xml".into(), content_types.into_bytes()),
        ("_rels/.rels".into(), root.into_bytes()),
        ("docProps/core.xml".into(), core.into_bytes()),
        ("word/document.xml".into(), document_xml.into_bytes()),
        (
            "word/styles.xml".into(),
            styles(&document.language).into_bytes(),
        ),
        ("word/settings.xml".into(), settings.into_bytes()),
        (
            "word/numbering.xml".into(),
            numbering(&body.lists).into_bytes(),
        ),
        ("word/footnotes.xml".into(), footnotes_xml.into_bytes()),
        ("word/footer1.xml".into(), footer_xml.into_bytes()),
        (
            "word/_rels/document.xml.rels".into(),
            relations.xml().into_bytes(),
        ),
        (
            "word/_rels/footnotes.xml.rels".into(),
            note_relations.xml().into_bytes(),
        ),
    ];
    files.extend(
        media_files
            .into_iter()
            .map(|(name, bytes)| (format!("word/{name}"), bytes)),
    );

    let failed = |e: String| AppError::Internal(format!("Could not write the Word file: {e}"));
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let options = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    for (name, bytes) in files {
        zip.start_file(name, options)
            .map_err(|e| failed(e.to_string()))?;
        zip.write_all(&bytes).map_err(|e| failed(e.to_string()))?;
    }
    Ok(zip
        .finish()
        .map_err(|e| failed(e.to_string()))?
        .into_inner())
}
