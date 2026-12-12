// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Writes a [`Document`] as a PDF: lines are broken and pages filled here, then drawn with fonts
//! that are embedded in the file, so it looks the same on every computer.

use std::collections::{BTreeSet, HashMap, VecDeque};
use std::path::Path;

use krilla::action::LinkAction;
use krilla::annotation::{Annotation, LinkAnnotation, Target};
use krilla::color::rgb;
use krilla::geom::{PathBuilder, Point, Rect, Size, Transform};
use krilla::image::Image;
use krilla::metadata::Metadata;
use krilla::page::PageSettings;
use krilla::paint::{Fill, Stroke};
use krilla::text::{Font, TextDirection};

use super::document::{
    Block, Cell, Document, ImageKind, Inline, ParaStyle, Picture, Span, BIBLIOGRAPHY_HEADING,
};
use super::model::PageSize;
use crate::cite::render::Run;
use crate::error::AppError;

const MARGIN: f32 = 72.0;
const BODY: f32 = 11.0;
const NOTE: f32 = 8.5;
const SMALL: f32 = 9.5;
const LINE: f32 = 1.4;
const LIST_INDENT: f32 = 22.0;
const QUOTE_INDENT: f32 = 28.0;
const CELL_PADDING: f32 = 4.0;
/// The gap and rule between the text and the footnotes under it.
const NOTE_RULE: f32 = 9.0;

const FACES: [&str; 5] = [
    "SourceSerif4-Regular.ttf",
    "SourceSerif4-It.ttf",
    "SourceSerif4-Bold.ttf",
    "SourceSerif4-BoldIt.ttf",
    "JetBrainsMono-Regular.ttf",
];
const MONO: usize = 4;

fn failed(what: impl std::fmt::Display) -> AppError {
    AppError::Internal(format!("Could not write the PDF: {what}"))
}

struct Fonts<'d> {
    drawn: Vec<Font>,
    measured: Vec<rustybuzz::Face<'d>>,
    widths: HashMap<(usize, String), f32>,
    missing: BTreeSet<char>,
}

impl<'d> Fonts<'d> {
    fn new(data: &'d [Vec<u8>]) -> Result<Self, AppError> {
        let mut drawn = Vec::new();
        let mut measured = Vec::new();
        for (bytes, name) in data.iter().zip(FACES) {
            drawn.push(
                Font::new(bytes.clone().into(), 0)
                    .ok_or_else(|| failed(format!("the font {name} cannot be read")))?,
            );
            measured.push(
                rustybuzz::Face::from_slice(bytes, 0)
                    .ok_or_else(|| failed(format!("the font {name} cannot be read")))?,
            );
        }
        Ok(Self {
            drawn,
            measured,
            widths: HashMap::new(),
            missing: BTreeSet::new(),
        })
    }

    fn width(&mut self, face: usize, size: f32, text: &str) -> f32 {
        let key = (face, text.to_string());
        let units = match self.widths.get(&key) {
            Some(units) => *units,
            None => {
                let mut buffer = rustybuzz::UnicodeBuffer::new();
                buffer.push_str(text);
                buffer.guess_segment_properties();
                let font = &self.measured[face];
                let shaped = rustybuzz::shape(font, &[], buffer);
                for info in shaped.glyph_infos() {
                    if info.glyph_id == 0 {
                        if let Some(c) = text[info.cluster as usize..].chars().next() {
                            if !c.is_whitespace() && !c.is_control() {
                                self.missing.insert(c);
                            }
                        }
                    }
                }
                let advance: i32 = shaped.glyph_positions().iter().map(|p| p.x_advance).sum();
                let units = advance as f32 / font.units_per_em() as f32;
                self.widths.insert(key, units);
                units
            }
        };
        units * size
    }
}

#[derive(Debug, Clone, Default, PartialEq)]
struct Look {
    face: usize,
    size: f32,
    rise: f32,
    underline: bool,
    strike: bool,
    url: Option<String>,
}

/// Text that is drawn in one go.
#[derive(Debug, Clone)]
struct Piece {
    look: Look,
    text: String,
    x: f32,
    width: f32,
}

#[derive(Debug, Clone, Default)]
struct Line {
    pieces: Vec<Piece>,
    width: f32,
    height: f32,
    /// Footnotes whose numbers are on this line.
    notes: Vec<usize>,
}

/// Part of a word in one look.
#[derive(Debug, Clone)]
struct Fragment {
    look: Look,
    text: String,
    note: Option<usize>,
}

/// A word: fragments that stay together, and what separates it from the one before.
#[derive(Debug, Clone, Default)]
struct Word {
    fragments: Vec<Fragment>,
    space: Option<Look>,
    /// A forced line break comes before this word.
    broken: bool,
}

#[derive(Debug, Clone, Copy)]
struct Text {
    size: f32,
    bold: bool,
    italic: bool,
    mono: bool,
}

const PLAIN: Text = Text {
    size: BODY,
    bold: false,
    italic: false,
    mono: false,
};

fn face_of(base: Text, span: &Span) -> usize {
    if base.mono || span.code {
        return MONO;
    }
    usize::from(base.italic || span.italic) + 2 * usize::from(base.bold || span.bold)
}

fn look_of(base: Text, span: &Span) -> Look {
    let mut size = base.size;
    if span.code && !base.mono {
        size *= 0.9;
    }
    let mut rise = 0.0;
    if span.superscript {
        rise = base.size * 0.35;
        size *= 0.68;
    } else if span.subscript {
        rise = -base.size * 0.14;
        size *= 0.68;
    }
    Look {
        face: face_of(base, span),
        size,
        rise,
        underline: span.underline || span.url.is_some(),
        strike: span.strike,
        url: span.url.clone(),
    }
}

/// Small capitals are drawn as smaller capitals where the text was in lower case.
fn small_caps(look: &Look, text: &str) -> Vec<Fragment> {
    let mut out: Vec<Fragment> = Vec::new();
    for c in text.chars() {
        let lower = c.is_lowercase();
        let mut look = look.clone();
        if lower {
            look.size *= 0.78;
        }
        let drawn: String = if lower {
            c.to_uppercase().collect()
        } else {
            c.to_string()
        };
        match out.last_mut() {
            Some(last) if last.look == look => last.text.push_str(&drawn),
            _ => out.push(Fragment {
                look,
                text: drawn,
                note: None,
            }),
        }
    }
    out
}

fn words(base: Text, content: &[Inline]) -> Vec<Word> {
    let mut words = Vec::new();
    let mut word = Word::default();
    fn finish(words: &mut Vec<Word>, word: &mut Word) {
        if !word.fragments.is_empty() {
            words.push(std::mem::take(word));
        }
    }
    for inline in content {
        match inline {
            Inline::Break => {
                finish(&mut words, &mut word);
                if word.broken {
                    words.push(std::mem::take(&mut word));
                }
                word.broken = true;
                word.space = None;
            }
            Inline::Note(index) => {
                let look = look_of(
                    base,
                    &Span {
                        superscript: true,
                        ..Span::default()
                    },
                );
                word.fragments.push(Fragment {
                    look,
                    text: (index + 1).to_string(),
                    note: Some(*index),
                });
            }
            Inline::Text(span) => {
                let look = look_of(base, span);
                let mut start = 0;
                let text = span.text.as_str();
                let push = |word: &mut Word, part: &str| {
                    if part.is_empty() {
                        return;
                    }
                    if span.small_caps {
                        word.fragments.extend(small_caps(&look, part));
                    } else {
                        word.fragments.push(Fragment {
                            look: look.clone(),
                            text: part.to_string(),
                            note: None,
                        });
                    }
                };
                for (at, c) in text.char_indices() {
                    if c != ' ' && c != '\t' && c != '\n' {
                        continue;
                    }
                    push(&mut word, &text[start..at]);
                    start = at + 1;
                    finish(&mut words, &mut word);
                    if c == '\n' {
                        word.broken = true;
                        word.space = None;
                    } else {
                        word.space = Some(look.clone());
                    }
                }
                push(&mut word, &text[start..]);
            }
        }
    }
    finish(&mut words, &mut word);
    words
}

fn add_piece(line: &mut Line, look: &Look, text: &str, x: f32, width: f32) {
    if let Some(last) = line.pieces.last_mut() {
        if last.look == *look && (last.x + last.width - x).abs() < 0.01 {
            last.text.push_str(text);
            last.width += width;
            return;
        }
    }
    line.pieces.push(Piece {
        look: look.clone(),
        text: text.to_string(),
        x,
        width,
    });
}

/// Breaks text into lines no wider than `width`; the first may start further right.
fn wrap(
    fonts: &mut Fonts,
    base: Text,
    content: &[Inline],
    width: f32,
    first_indent: f32,
) -> Vec<Line> {
    let height = base.size * LINE;
    let new_line = || Line {
        height,
        ..Line::default()
    };
    let mut lines = Vec::new();
    let mut line = new_line();
    line.width = first_indent;
    let mut empty = true;
    for word in words(base, content) {
        let mut space = match &word.space {
            Some(look) if !empty => fonts.width(look.face, look.size, " "),
            _ => 0.0,
        };
        let word_width: f32 = word
            .fragments
            .iter()
            .map(|f| fonts.width(f.look.face, f.look.size, &f.text))
            .sum();
        if word.broken || (!empty && line.width + space + word_width > width) {
            lines.push(std::mem::replace(&mut line, new_line()));
            empty = true;
            space = 0.0;
        }
        if space > 0.0 {
            if let Some(look) = &word.space {
                let x = line.width;
                add_piece(&mut line, look, " ", x, space);
                line.width += space;
            }
        }
        for fragment in &word.fragments {
            if let Some(note) = fragment.note {
                line.notes.push(note);
            }
            let w = fonts.width(fragment.look.face, fragment.look.size, &fragment.text);
            if line.width + w <= width + 0.01 {
                let x = line.width;
                add_piece(&mut line, &fragment.look, &fragment.text, x, w);
                line.width += w;
                empty = false;
                continue;
            }
            // Too long for any line, such as a long address: break it between characters,
            // after a mark that reads as a break when there is one near.
            let mut rest = fragment.text.as_str();
            while !rest.is_empty() {
                let mut end = 0;
                let mut after_mark = 0;
                let mut used = 0.0;
                for (at, c) in rest.char_indices() {
                    let next = at + c.len_utf8();
                    let w = fonts.width(fragment.look.face, fragment.look.size, &rest[at..next]);
                    if line.width + used + w > width && (end > 0 || !empty) {
                        break;
                    }
                    used += w;
                    end = next;
                    if matches!(c, '/' | '.' | '-' | '_' | '?' | '&' | '=') {
                        after_mark = next;
                    }
                }
                if end < rest.len() && after_mark > end / 2 {
                    end = after_mark;
                }
                if end > 0 {
                    let part = &rest[..end];
                    let w = fonts.width(fragment.look.face, fragment.look.size, part);
                    let x = line.width;
                    add_piece(&mut line, &fragment.look, part, x, w);
                    line.width += w;
                    empty = false;
                    rest = &rest[end..];
                }
                if !rest.is_empty() {
                    lines.push(std::mem::replace(&mut line, new_line()));
                    empty = true;
                }
            }
        }
    }
    if !empty || lines.is_empty() && !content.is_empty() {
        lines.push(line);
    }
    lines
}

enum Op {
    Text {
        look: Look,
        x: f32,
        y: f32,
        width: f32,
        text: String,
    },
    Rule {
        from: (f32, f32),
        to: (f32, f32),
    },
    Picture {
        image: usize,
        x: f32,
        y: f32,
        width: f32,
        height: f32,
    },
}

#[derive(Debug, Clone, Copy)]
enum Align {
    Left,
    Center,
}

struct Layout<'d, 'doc> {
    fonts: Fonts<'d>,
    document: &'doc Document,
    width: f32,
    height: f32,
    pages: Vec<Vec<Op>>,
    y: f32,
    /// Footnote lines at the foot of the page being filled.
    notes: Vec<Line>,
    notes_height: f32,
    /// Footnote lines that did not fit and go to the next page.
    carried: VecDeque<Line>,
}

impl Layout<'_, '_> {
    fn text_width(&self) -> f32 {
        self.width - 2.0 * MARGIN
    }

    fn top_of_page(&self) -> bool {
        self.y <= MARGIN + 0.01
    }

    /// Room left above the footnotes.
    fn room(&self) -> f32 {
        self.height - MARGIN - self.notes_height - self.y
    }

    fn page(&mut self) -> &mut Vec<Op> {
        if self.pages.is_empty() {
            self.pages.push(Vec::new());
        }
        let last = self.pages.len() - 1;
        &mut self.pages[last]
    }

    fn draw_line(&mut self, line: &Line, x: f32, top: f32) {
        let baseline = top + line.height * 0.75;
        let ops: Vec<Op> = line
            .pieces
            .iter()
            .map(|piece| Op::Text {
                look: piece.look.clone(),
                x: x + piece.x,
                y: baseline - piece.look.rise,
                width: piece.width,
                text: piece.text.clone(),
            })
            .collect();
        self.page().extend(ops);
    }

    fn end_page(&mut self) {
        if !self.notes.is_empty() {
            let mut y = self.height - MARGIN - self.notes_height;
            self.page().push(Op::Rule {
                from: (MARGIN, y + NOTE_RULE / 2.0),
                to: (MARGIN + 110.0, y + NOTE_RULE / 2.0),
            });
            y += NOTE_RULE;
            for line in std::mem::take(&mut self.notes) {
                self.draw_line(&line, MARGIN, y);
                y += line.height;
            }
        }
        self.notes_height = 0.0;
    }

    fn new_page(&mut self) {
        self.page();
        self.end_page();
        self.pages.push(Vec::new());
        self.y = MARGIN;
        // Footnotes left over take up to half of the new page.
        let limit = (self.height - 2.0 * MARGIN) / 2.0;
        while let Some(line) = self.carried.front() {
            let needed = line.height
                + if self.notes.is_empty() {
                    NOTE_RULE
                } else {
                    0.0
                };
            if self.notes_height + needed > limit {
                break;
            }
            self.notes_height += needed;
            if let Some(line) = self.carried.pop_front() {
                self.notes.push(line);
            }
        }
    }

    fn note_lines(&mut self, notes: &[usize]) -> Vec<Line> {
        let mut out = Vec::new();
        let base = Text {
            size: NOTE,
            ..PLAIN
        };
        let width = self.text_width();
        for &index in notes {
            let Some(note) = self.document.notes.get(index) else {
                continue;
            };
            let mut content = vec![
                Inline::Text(Span {
                    text: (index + 1).to_string(),
                    superscript: true,
                    ..Span::default()
                }),
                super::document::plain(" "),
            ];
            content.extend(note.iter().cloned());
            out.extend(wrap(&mut self.fonts, base, &content, width, 0.0));
        }
        out
    }

    fn note_height(&self, lines: &[Line]) -> f32 {
        let rule = if self.notes.is_empty() && !lines.is_empty() {
            NOTE_RULE
        } else {
            0.0
        };
        rule + lines.iter().map(|l| l.height).sum::<f32>()
    }

    fn keep_notes(&mut self, lines: Vec<Line>) {
        for line in lines {
            let needed = line.height
                + if self.notes.is_empty() {
                    NOTE_RULE
                } else {
                    0.0
                };
            if self.carried.is_empty()
                && self.y + needed <= self.height - MARGIN - self.notes_height
            {
                self.notes_height += needed;
                self.notes.push(line);
            } else {
                self.carried.push_back(line);
            }
        }
    }

    /// Puts one line on the page, with its footnotes under the text, and returns where it went.
    fn place(&mut self, line: &Line, x: f32, align: Align) -> (f32, f32) {
        let notes = self.note_lines(&line.notes);
        let first_note = notes.first().map(|l| l.height).unwrap_or(0.0);
        // The line and at least the first line of its footnote stay on one page.
        let needed = line.height
            + if notes.is_empty() {
                0.0
            } else {
                first_note
                    + if self.notes.is_empty() {
                        NOTE_RULE
                    } else {
                        0.0
                    }
            };
        let all = line.height + self.note_height(&notes);
        let page_height = self.height - 2.0 * MARGIN;
        if !self.top_of_page()
            && (needed > self.room() || (all > self.room() && all <= page_height))
        {
            self.new_page();
        }
        let x = match align {
            Align::Left => x,
            Align::Center => x + ((self.width - MARGIN - x) - line.width).max(0.0) / 2.0,
        };
        let top = self.y;
        self.draw_line(line, x, top);
        self.y += line.height;
        self.keep_notes(notes);
        (x, top)
    }

    fn space(&mut self, points: f32) {
        if !self.top_of_page() {
            self.y += points;
        }
    }

    /// A paragraph between `left` and `right` indents.
    fn paragraph(&mut self, base: Text, content: &[Inline], left: f32, right: f32, align: Align) {
        let width = self.text_width() - left - right;
        for line in wrap(&mut self.fonts, base, content, width, 0.0) {
            self.place(&line, MARGIN + left, align);
        }
    }

    /// A paragraph whose later lines are indented further than its first.
    fn hanging(&mut self, base: Text, label: &[Inline], content: &[Inline], indent: f32) {
        let width = self.text_width();
        let lines = if label.is_empty() {
            // Wrap the first line at full width, the rest narrower.
            let first = wrap(&mut self.fonts, base, content, width, 0.0);
            if first.len() < 2 {
                first
            } else {
                wrap(&mut self.fonts, base, content, width - indent, -indent)
            }
        } else {
            wrap(&mut self.fonts, base, content, width - indent, 0.0)
        };
        for (i, line) in lines.iter().enumerate() {
            let at = if label.is_empty() && i == 0 {
                MARGIN
            } else {
                MARGIN + indent
            };
            let (_, top) = self.place(line, at, Align::Left);
            if i == 0 && !label.is_empty() {
                for label_line in wrap(&mut self.fonts, base, label, width, 0.0) {
                    self.draw_line(&label_line, MARGIN, top);
                }
            }
        }
    }

    /// A task's box, drawn: the text fonts have no shape for one.
    fn checkbox(&mut self, x: f32, top: f32, ticked: bool) {
        let size = 7.5;
        let y = top + (BODY * LINE - size) / 2.0;
        let (right, bottom) = (x + size, y + size);
        let mut sides = vec![
            ((x, y), (right, y)),
            ((right, y), (right, bottom)),
            ((right, bottom), (x, bottom)),
            ((x, bottom), (x, y)),
        ];
        if ticked {
            sides.push(((x + 1.5, y + 4.0), (x + 3.2, bottom - 1.5)));
            sides.push(((x + 3.2, bottom - 1.5), (right - 1.2, y + 1.5)));
        }
        let page = self.page();
        page.extend(sides.into_iter().map(|(from, to)| Op::Rule { from, to }));
    }

    fn heading(&mut self, level: u8, content: &[Inline]) {
        let size = match level {
            1 => 16.0,
            2 => 13.5,
            3 => 12.0,
            _ => BODY,
        };
        let base = Text {
            size,
            bold: true,
            ..PLAIN
        };
        let width = self.text_width();
        let lines = wrap(&mut self.fonts, base, content, width, 0.0);
        let height: f32 = lines.iter().map(|l| l.height).sum();
        // A heading is not left at the foot of a page without text under it.
        if !self.top_of_page() && height + size + 3.0 * BODY * LINE > self.room() {
            self.new_page();
        }
        self.space(size * 0.8);
        for line in lines {
            self.place(&line, MARGIN, Align::Left);
        }
        self.y += 4.0;
    }

    fn code(&mut self, text: &str) {
        let base = Text {
            size: SMALL - 0.5,
            mono: true,
            ..PLAIN
        };
        let width = self.text_width() - 12.0;
        let advance = self.fonts.width(MONO, base.size, "0").max(1.0);
        let columns = (width / advance).floor().max(1.0) as usize;
        self.space(2.0);
        for source in text.split('\n') {
            // Spaces are part of code, so lines are cut by length and not at words.
            let chars: Vec<char> = source.replace('\t', "    ").chars().collect();
            let mut parts: Vec<String> = chars.chunks(columns).map(String::from_iter).collect();
            if parts.is_empty() {
                parts.push(String::new());
            }
            for part in parts {
                let w = self.fonts.width(MONO, base.size, &part);
                let line = Line {
                    pieces: vec![Piece {
                        look: Look {
                            face: MONO,
                            size: base.size,
                            ..Look::default()
                        },
                        text: part,
                        x: 0.0,
                        width: w,
                    }],
                    width: w,
                    height: base.size * LINE,
                    notes: Vec::new(),
                };
                self.place(&line, MARGIN + 12.0, Align::Left);
            }
        }
        self.y += 8.0;
    }

    fn equation(&mut self, latex: &str, number: Option<usize>) {
        let base = Text {
            size: SMALL,
            mono: true,
            ..PLAIN
        };
        let width = self.text_width() - 60.0;
        let content = [super::document::plain(latex)];
        self.space(4.0);
        let lines = wrap(&mut self.fonts, base, &content, width, 0.0);
        for (i, line) in lines.iter().enumerate() {
            let x = MARGIN + (self.text_width() - line.width).max(0.0) / 2.0;
            let (_, top) = self.place(line, x, Align::Left);
            if let (0, Some(number)) = (i, number) {
                let label = [super::document::plain(format!("({number})"))];
                let width = self.text_width();
                for label_line in wrap(&mut self.fonts, base, &label, width, 0.0) {
                    let x = self.width - MARGIN - label_line.width;
                    self.draw_line(&label_line, x, top);
                }
            }
        }
        self.y += 8.0;
    }

    fn column_widths(&mut self, rows: &[Vec<Cell>], columns: usize) -> Vec<f32> {
        let available = self.text_width();
        let mut natural = vec![24.0_f32; columns];
        for row in rows {
            for (c, cell) in row.iter().enumerate() {
                let base = Text {
                    size: SMALL,
                    bold: cell.header,
                    ..PLAIN
                };
                for paragraph in &cell.paragraphs {
                    let lines = wrap(&mut self.fonts, base, paragraph, f32::MAX, 0.0);
                    let widest = lines.iter().map(|l| l.width).fold(0.0, f32::max);
                    natural[c] = natural[c].max(widest + 2.0 * CELL_PADDING + 1.0);
                }
            }
        }
        let total: f32 = natural.iter().sum();
        if total <= available {
            return natural.iter().map(|w| w * available / total).collect();
        }
        // Narrow columns keep their size; the wide ones share what is left.
        let fair = available / columns as f32;
        let kept: Vec<f32> = natural.iter().map(|w| w.min(fair)).collect();
        let spare = available - kept.iter().sum::<f32>();
        let excess: f32 = natural.iter().map(|w| (w - fair).max(0.0)).sum();
        natural
            .iter()
            .zip(kept)
            .map(|(w, k)| k + spare * (w - fair).max(0.0) / excess.max(1.0))
            .collect()
    }

    fn row_lines(&mut self, row: &[Cell], widths: &[f32]) -> Vec<VecDeque<Line>> {
        widths
            .iter()
            .enumerate()
            .map(|(c, width)| {
                let mut lines = VecDeque::new();
                if let Some(cell) = row.get(c) {
                    let base = Text {
                        size: SMALL,
                        bold: cell.header,
                        ..PLAIN
                    };
                    for paragraph in &cell.paragraphs {
                        lines.extend(wrap(
                            &mut self.fonts,
                            base,
                            paragraph,
                            width - 2.0 * CELL_PADDING,
                            0.0,
                        ));
                    }
                }
                lines
            })
            .collect()
    }

    /// Draws as much of a row as fits above `bottom`, taking those lines out of `cells`.
    fn row_part(&mut self, cells: &mut [VecDeque<Line>], widths: &[f32]) {
        let top = self.y;
        let bottom = self.height - MARGIN - self.notes_height;
        let mut x = MARGIN;
        let mut lowest = top + SMALL * LINE + 2.0 * CELL_PADDING;
        let mut notes = Vec::new();
        for (cell, width) in cells.iter_mut().zip(widths) {
            let mut y = top + CELL_PADDING;
            while let Some(line) = cell.front() {
                if y + line.height > bottom && y > top + CELL_PADDING {
                    break;
                }
                let Some(line) = cell.pop_front() else {
                    break;
                };
                notes.extend(line.notes.iter().copied());
                self.draw_line(&line, x + CELL_PADDING, y);
                y += line.height;
            }
            lowest = lowest.max(y + CELL_PADDING);
            x += width;
        }
        let mut x = MARGIN;
        let right = MARGIN + widths.iter().sum::<f32>();
        let mut ops = vec![
            Op::Rule {
                from: (MARGIN, top),
                to: (right, top),
            },
            Op::Rule {
                from: (MARGIN, lowest),
                to: (right, lowest),
            },
        ];
        for width in widths.iter().chain([&0.0]) {
            ops.push(Op::Rule {
                from: (x, top),
                to: (x, lowest),
            });
            x += width;
        }
        self.page().extend(ops);
        self.y = lowest;
        let lines = self.note_lines(&notes);
        self.keep_notes(lines);
    }

    fn table(&mut self, rows: &[Vec<Cell>]) {
        let columns = rows.iter().map(Vec::len).max().unwrap_or(1).max(1);
        let widths = self.column_widths(rows, columns);
        let header = rows.first().filter(|r| r.iter().all(|c| c.header));
        self.space(6.0);
        for (r, row) in rows.iter().enumerate() {
            let mut cells = self.row_lines(row, &widths);
            let height = cells
                .iter()
                .map(|c| c.iter().map(|l| l.height).sum::<f32>())
                .fold(SMALL * LINE, f32::max)
                + 2.0 * CELL_PADDING;
            let page_height = self.height - 2.0 * MARGIN;
            let mut turn = !self.top_of_page() && height > self.room() && height <= page_height;
            loop {
                if turn {
                    self.new_page();
                    if let (Some(header), true) = (header, r > 0) {
                        let mut head = self.row_lines(header, &widths);
                        self.row_part(&mut head, &widths);
                    }
                }
                self.row_part(&mut cells, &widths);
                if cells.iter().all(VecDeque::is_empty) {
                    break;
                }
                turn = true;
            }
        }
        self.y += 10.0;
    }

    fn picture(&mut self, index: usize) {
        let Some(picture) = self.document.images.get(index) else {
            return;
        };
        // Pixels as they are on screen: 96 to the inch.
        let mut width = picture.width as f32 * 0.75;
        let mut height = picture.height as f32 * 0.75;
        let max_width = self.text_width();
        let max_height = (self.height - 2.0 * MARGIN) * 0.7;
        let scale = (max_width / width).min(max_height / height).min(1.0);
        width *= scale;
        height *= scale;
        if !self.top_of_page() && height + 2.0 * BODY * LINE > self.room() {
            self.new_page();
        }
        self.space(6.0);
        let x = MARGIN + (max_width - width) / 2.0;
        let y = self.y;
        self.page().push(Op::Picture {
            image: index,
            x,
            y,
            width,
            height,
        });
        self.y += height + 6.0;
    }

    fn title_block(&mut self) {
        let document = self.document;
        for (text, base, gap) in [
            (
                &document.title,
                Text {
                    size: 18.0,
                    bold: true,
                    ..PLAIN
                },
                8.0,
            ),
            (
                &document.authors,
                Text {
                    size: 12.0,
                    ..PLAIN
                },
                2.0,
            ),
            (
                &document.affiliation,
                Text {
                    italic: true,
                    ..PLAIN
                },
                2.0,
            ),
        ] {
            if !text.is_empty() {
                self.paragraph(
                    base,
                    &[super::document::plain(text.as_str())],
                    0.0,
                    0.0,
                    Align::Center,
                );
                self.y += gap;
            }
        }
        if !self.top_of_page() {
            self.y += 14.0;
        }
    }

    fn bibliography(&mut self) {
        let document = self.document;
        self.heading(1, &[super::document::plain(BIBLIOGRAPHY_HEADING)]);
        let label_width = document
            .bibliography
            .iter()
            .map(|e| {
                wrap(&mut self.fonts, PLAIN, &inlines_of(&e.label), f32::MAX, 0.0)
                    .iter()
                    .map(|l| l.width)
                    .fold(0.0, f32::max)
            })
            .fold(0.0, f32::max);
        for entry in &document.bibliography {
            let label = inlines_of(&entry.label);
            let content = inlines_of(&entry.runs);
            if !label.is_empty() {
                self.hanging(PLAIN, &label, &content, label_width + 8.0);
            } else if document.hanging_indent {
                self.hanging(PLAIN, &[], &content, 28.0);
            } else {
                self.paragraph(PLAIN, &content, 0.0, 0.0, Align::Left);
            }
            self.y += 5.0;
        }
    }

    fn run(&mut self) {
        self.y = MARGIN;
        self.page();
        self.title_block();
        let document = self.document;
        for block in &document.blocks {
            match block {
                Block::Heading { level, text } => self.heading(*level, text),
                Block::Paragraph { style, text } => match style {
                    ParaStyle::Normal => {
                        self.paragraph(PLAIN, text, 0.0, 0.0, Align::Left);
                        self.y += 7.0;
                    }
                    ParaStyle::Quote => {
                        self.paragraph(PLAIN, text, QUOTE_INDENT, QUOTE_INDENT, Align::Left);
                        self.y += 7.0;
                    }
                    ParaStyle::Caption => {
                        let base = Text {
                            size: SMALL,
                            ..PLAIN
                        };
                        self.paragraph(base, text, 0.0, 0.0, Align::Center);
                        self.y += 9.0;
                    }
                },
                Block::ListItem {
                    level,
                    marker,
                    text,
                    ..
                } => {
                    let indent = LIST_INDENT * f32::from(*level + 1);
                    let width = self.text_width() - indent;
                    let lines = wrap(&mut self.fonts, PLAIN, text, width, 0.0);
                    for (i, line) in lines.iter().enumerate() {
                        let (_, top) = self.place(line, MARGIN + indent, Align::Left);
                        if let (0, Some(marker)) = (i, marker) {
                            if marker == "☐" || marker == "☒" {
                                self.checkbox(MARGIN + indent - 15.0, top, marker == "☒");
                                continue;
                            }
                            let marker = [super::document::plain(marker.as_str())];
                            for marker_line in wrap(&mut self.fonts, PLAIN, &marker, width, 0.0) {
                                let x = MARGIN + indent - marker_line.width - 6.0;
                                self.draw_line(&marker_line, x, top);
                            }
                        }
                    }
                    self.y += 3.0;
                }
                Block::Code { text } => self.code(text),
                Block::Equation { latex, number } => self.equation(latex, *number),
                Block::Table { rows } => self.table(rows),
                Block::Image { image, .. } => self.picture(*image),
                Block::Rule => {
                    self.space(4.0);
                    let y = self.y;
                    let to = (self.width - MARGIN, y);
                    self.page().push(Op::Rule {
                        from: (MARGIN, y),
                        to,
                    });
                    self.y += 12.0;
                }
                Block::Bibliography => self.bibliography(),
            }
        }
        // Footnotes that were carried over past the last page get pages of their own.
        while !self.carried.is_empty() {
            self.new_page();
        }
        self.end_page();
    }
}

fn inlines_of(runs: &[Run]) -> Vec<Inline> {
    runs.iter()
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
        .collect()
}

fn decode(picture: &Picture) -> Option<Image> {
    let data = picture.bytes.clone().into();
    match picture.kind {
        ImageKind::Png => Image::from_png(data, true),
        ImageKind::Jpeg => Image::from_jpeg(data, true),
        ImageKind::Gif => Image::from_gif(data, true),
        ImageKind::Webp => Image::from_webp(data, true),
    }
    .ok()
    .filter(embeds)
}

/// The library reads a picture's pixels only when the file is finished, where one damaged picture
/// would stop the whole export. Each is tried on its own first.
fn embeds(image: &Image) -> bool {
    let (Some(settings), Some(size)) = (PageSettings::from_wh(10.0, 10.0), Size::from_wh(5.0, 5.0))
    else {
        return false;
    };
    let mut trial = krilla::Document::new();
    let mut page = trial.start_page_with(settings);
    let mut surface = page.surface();
    surface.draw_image(image.clone(), size);
    surface.finish();
    page.finish();
    trial.finish().is_ok()
}

fn fill(color: rgb::Color) -> Option<Fill> {
    Some(Fill {
        paint: color.into(),
        ..Fill::default()
    })
}

fn rule(surface: &mut krilla::surface::Surface, from: (f32, f32), to: (f32, f32), width: f32) {
    let mut path = PathBuilder::new();
    path.move_to(from.0, from.1);
    path.line_to(to.0, to.1);
    if let Some(path) = path.finish() {
        surface.set_fill(None);
        surface.set_stroke(Some(Stroke {
            paint: rgb::Color::new(110, 110, 110).into(),
            width,
            ..Stroke::default()
        }));
        surface.draw_path(&path);
        surface.set_stroke(None);
    }
}

/// The PDF, its number of pages, and any characters the fonts have no shape for.
pub struct Written {
    pub bytes: Vec<u8>,
    pub pages: u32,
    pub missing: BTreeSet<char>,
    /// Pictures that could not be embedded.
    pub damaged: u32,
}

pub fn write(document: &Document, fonts_dir: &Path) -> Result<Written, AppError> {
    let data: Vec<Vec<u8>> = FACES
        .iter()
        .map(|name| {
            std::fs::read(fonts_dir.join(name))
                .map_err(|e| failed(format!("the font {name} is missing: {e}")))
        })
        .collect::<Result<_, _>>()?;
    let (width, height) = match document.page_size {
        PageSize::A4 => (595.28, 841.89),
        PageSize::Letter => (612.0, 792.0),
    };
    let mut layout = Layout {
        fonts: Fonts::new(&data)?,
        document,
        width,
        height,
        pages: Vec::new(),
        y: MARGIN,
        notes: Vec::new(),
        notes_height: 0.0,
        carried: VecDeque::new(),
    };
    layout.run();

    let black = rgb::Color::new(20, 20, 20);
    let blue = rgb::Color::new(5, 70, 150);
    let images: Vec<Option<Image>> = document.images.iter().map(decode).collect();
    let mut pdf = krilla::Document::new();
    let pages = std::mem::take(&mut layout.pages);
    let total = pages.len() as u32;
    for (number, ops) in pages.into_iter().enumerate() {
        let settings =
            PageSettings::from_wh(width, height).ok_or_else(|| failed("a bad page size"))?;
        let mut page = pdf.start_page_with(settings);
        let mut links = Vec::new();
        {
            let mut surface = page.surface();
            for op in ops {
                match op {
                    Op::Text {
                        look,
                        x,
                        y,
                        width,
                        text,
                    } => {
                        surface.set_stroke(None);
                        surface.set_fill(fill(if look.url.is_some() { blue } else { black }));
                        surface.draw_text(
                            Point::from_xy(x, y),
                            layout.fonts.drawn[look.face].clone(),
                            look.size,
                            &text,
                            false,
                            TextDirection::Auto,
                        );
                        if look.underline {
                            rule(&mut surface, (x, y + 1.5), (x + width, y + 1.5), 0.5);
                        }
                        if look.strike {
                            let at = y - look.size * 0.28;
                            rule(&mut surface, (x, at), (x + width, at), 0.6);
                        }
                        if let (Some(url), Some(rect)) = (
                            look.url,
                            Rect::from_xywh(x, y - look.size * 0.8, width, look.size),
                        ) {
                            links.push((rect, url));
                        }
                    }
                    Op::Rule { from, to } => rule(&mut surface, from, to, 0.5),
                    Op::Picture {
                        image,
                        x,
                        y,
                        width,
                        height,
                    } => {
                        if let (Some(Some(picture)), Some(size)) =
                            (images.get(image), Size::from_wh(width, height))
                        {
                            surface.push_transform(&Transform::from_translate(x, y));
                            surface.draw_image(picture.clone(), size);
                            surface.pop();
                        }
                    }
                }
            }
            let label = (number + 1).to_string();
            let w = layout.fonts.width(0, SMALL, &label);
            surface.set_stroke(None);
            surface.set_fill(fill(black));
            surface.draw_text(
                Point::from_xy((width - w) / 2.0, height - MARGIN / 2.0),
                layout.fonts.drawn[0].clone(),
                SMALL,
                &label,
                false,
                TextDirection::Auto,
            );
            surface.finish();
        }
        for (rect, url) in links {
            let link =
                LinkAnnotation::new(rect, Target::Action(LinkAction::new(url.clone()).into()));
            page.add_annotation(Annotation::new_link(link, Some(url)));
        }
        page.finish();
    }

    let mut metadata = Metadata::new()
        .language(document.language.clone())
        .creator("Notebarn".to_string());
    if !document.title.is_empty() {
        metadata = metadata.title(document.title.clone());
    }
    if !document.authors.is_empty() {
        metadata = metadata.authors(vec![document.authors.clone()]);
    }
    pdf.set_metadata(metadata);
    let bytes = pdf.finish().map_err(|e| failed(format!("{e:?}")))?;
    Ok(Written {
        bytes,
        pages: total,
        missing: layout.fonts.missing,
        damaged: images.iter().filter(|i| i.is_none()).count() as u32,
    })
}
