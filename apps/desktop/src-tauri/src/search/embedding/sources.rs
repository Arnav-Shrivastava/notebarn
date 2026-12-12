// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! What gets indexed, and how to read it. A "source" is one thing a person can point at: a PDF
//! (its pages), a highlight, a note, a page, a canvas text card or a paper's title and abstract.
//!
//! Sources are listed cheaply, with the time each last changed, so the indexer can tell what is
//! out of date without reading every text. Reading a source returns its text in pieces (one per PDF
//! page, one for everything else), and the indexer cuts each piece into passages.
//!
//! The index keeps no text. A passage is found again by its source, its page and its character
//! range here, so what retrieval shows is always the text as it is now, checked against the hash
//! taken when it was indexed.

use crate::error::AppError;
use rusqlite::{params, Connection, OptionalExtension};
use sha2::{Digest, Sha256};

/// The kinds of source, as stored in the index.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum SourceKind {
    PdfPages,
    Highlight,
    Note,
    Page,
    CanvasCard,
    Reference,
}

impl SourceKind {
    pub const ALL: [SourceKind; 6] = [
        Self::PdfPages,
        Self::Highlight,
        Self::Note,
        Self::Page,
        Self::CanvasCard,
        Self::Reference,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::PdfPages => "pdf_pages",
            Self::Highlight => "highlight",
            Self::Note => "note",
            Self::Page => "page",
            Self::CanvasCard => "canvas_card",
            Self::Reference => "reference",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|k| k.as_str() == text)
    }
}

/// A source that exists now, and when it last changed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LiveSource {
    pub kind: SourceKind,
    pub id: String,
    pub updated_at: String,
}

/// One stretch of text with the page it is on (for a PDF page).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Piece {
    pub page_number: Option<i64>,
    pub text: String,
}

/// A source's text and where it belongs.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LoadedSource {
    pub workspace_id: String,
    pub reference_id: Option<String>,
    pub attachment_id: Option<String>,
    pub updated_at: String,
    pub pieces: Vec<Piece>,
}

impl LoadedSource {
    /// A fingerprint of everything that is indexed, so a change shows even if a timestamp does not.
    pub fn content_hash(&self) -> String {
        let mut hasher = Sha256::new();
        for piece in &self.pieces {
            hasher.update(piece.page_number.unwrap_or(-1).to_le_bytes());
            hasher.update((piece.text.len() as u64).to_le_bytes());
            hasher.update(piece.text.as_bytes());
        }
        crate::filestore::hex_lower(&hasher.finalize())
    }
}

/// The hash of one passage's text.
pub fn text_hash(text: &str) -> String {
    crate::filestore::hex_lower(&Sha256::digest(text.as_bytes()))
}

fn join(parts: &[Option<String>]) -> String {
    parts
        .iter()
        .flatten()
        .map(|p| p.trim())
        .filter(|p| !p.is_empty())
        .collect::<Vec<_>>()
        .join("\n\n")
}

/// A file counts while it is not in the Trash and neither is the paper it belongs to.
const LIVE_ATTACHMENT: &str =
    "a.deleted_at IS NULL AND (a.reference_id IS NULL OR r.deleted_at IS NULL)";

/// Every source of a workspace that should be in the index, with when it last changed.
pub fn live_sources(conn: &Connection, workspace_id: &str) -> Result<Vec<LiveSource>, AppError> {
    let queries: [(SourceKind, String); 6] = [
        (
            SourceKind::PdfPages,
            format!(
                "SELECT a.id, max(p.updated_at) FROM attachment a \
                 JOIN pdf_page_text p ON p.attachment_id = a.id \
                 LEFT JOIN reference r ON r.id = a.reference_id \
                 WHERE a.workspace_id = ?1 AND {LIVE_ATTACHMENT} GROUP BY a.id"
            ),
        ),
        (
            SourceKind::Highlight,
            format!(
                "SELECT an.id, an.updated_at FROM annotation an \
                 JOIN attachment a ON a.id = an.attachment_id \
                 LEFT JOIN reference r ON r.id = a.reference_id \
                 WHERE an.workspace_id = ?1 AND an.deleted_at IS NULL AND {LIVE_ATTACHMENT} \
                   AND (trim(coalesce(an.text, '')) != '' OR trim(coalesce(an.comment, '')) != '')"
            ),
        ),
        (
            SourceKind::Note,
            "SELECT n.id, n.updated_at FROM reference_note n \
             JOIN reference r ON r.id = n.reference_id \
             WHERE n.workspace_id = ?1 AND n.deleted_at IS NULL AND r.deleted_at IS NULL \
               AND trim(coalesce(n.content, '')) != ''"
                .to_string(),
        ),
        (
            SourceKind::Page,
            "SELECT p.id, p.updated_at FROM page p WHERE p.workspace_id = ?1 AND p.deleted_at IS NULL"
                .to_string(),
        ),
        (
            SourceKind::CanvasCard,
            "SELECT ci.id, ci.updated_at FROM canvas_item ci \
             JOIN canvas c ON c.id = ci.canvas_id \
             WHERE ci.workspace_id = ?1 AND ci.deleted_at IS NULL AND c.deleted_at IS NULL \
               AND ci.source_id IS NULL AND trim(coalesce(ci.text_preview, '')) != ''"
                .to_string(),
        ),
        (
            SourceKind::Reference,
            "SELECT r.id, r.updated_at FROM reference r \
             WHERE r.workspace_id = ?1 AND r.deleted_at IS NULL \
               AND (trim(coalesce(r.title, '')) != '' OR trim(coalesce(r.abstract, '')) != '')"
                .to_string(),
        ),
    ];
    let mut live = Vec::new();
    for (kind, sql) in queries {
        let mut statement = conn.prepare(&sql)?;
        let rows = statement.query_map(params![workspace_id], |r| {
            Ok(LiveSource {
                kind,
                id: r.get(0)?,
                updated_at: r.get(1)?,
            })
        })?;
        for row in rows {
            live.push(row?);
        }
    }
    Ok(live)
}

/// Reads a source's text, or `None` when it is gone, in the Trash, or has no text.
pub fn load(
    conn: &Connection,
    kind: SourceKind,
    id: &str,
) -> Result<Option<LoadedSource>, AppError> {
    match kind {
        SourceKind::PdfPages => load_pdf(conn, id),
        SourceKind::Highlight => load_highlight(conn, id),
        SourceKind::Note => load_note(conn, id),
        SourceKind::Page => load_page(conn, id),
        SourceKind::CanvasCard => load_card(conn, id),
        SourceKind::Reference => load_reference(conn, id),
    }
}

fn load_pdf(conn: &Connection, id: &str) -> Result<Option<LoadedSource>, AppError> {
    let file: Option<(String, Option<String>)> = conn
        .query_row(
            &format!(
                "SELECT a.workspace_id, a.reference_id FROM attachment a \
                 LEFT JOIN reference r ON r.id = a.reference_id \
                 WHERE a.id = ?1 AND {LIVE_ATTACHMENT}"
            ),
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let Some((workspace_id, reference_id)) = file else {
        return Ok(None);
    };
    let mut statement = conn.prepare_cached(
        "SELECT page_number, text, updated_at FROM pdf_page_text \
         WHERE attachment_id = ?1 ORDER BY page_number",
    )?;
    let mut pieces = Vec::new();
    let mut updated_at = String::new();
    for row in statement.query_map(params![id], |r| {
        Ok((
            r.get::<_, i64>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
        ))
    })? {
        let (page, text, at) = row?;
        if at > updated_at {
            updated_at = at;
        }
        pieces.push(Piece {
            page_number: Some(page),
            text,
        });
    }
    if pieces.is_empty() {
        return Ok(None);
    }
    Ok(Some(LoadedSource {
        workspace_id,
        reference_id,
        attachment_id: Some(id.to_string()),
        updated_at,
        pieces,
    }))
}

fn load_highlight(conn: &Connection, id: &str) -> Result<Option<LoadedSource>, AppError> {
    let row = conn
        .query_row(
            &format!(
                "SELECT an.workspace_id, a.reference_id, an.attachment_id, an.page_number, \
                        an.text, an.comment, an.updated_at \
                 FROM annotation an JOIN attachment a ON a.id = an.attachment_id \
                 LEFT JOIN reference r ON r.id = a.reference_id \
                 WHERE an.id = ?1 AND an.deleted_at IS NULL AND {LIVE_ATTACHMENT}"
            ),
            params![id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, Option<String>>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, i64>(3)?,
                    r.get::<_, Option<String>>(4)?,
                    r.get::<_, Option<String>>(5)?,
                    r.get::<_, String>(6)?,
                ))
            },
        )
        .optional()?;
    Ok(row.and_then(
        |(workspace_id, reference_id, attachment_id, page, text, comment, at)| {
            let text = join(&[text, comment]);
            (!text.is_empty()).then_some(LoadedSource {
                workspace_id,
                reference_id,
                attachment_id: Some(attachment_id),
                updated_at: at,
                pieces: vec![Piece {
                    page_number: Some(page),
                    text,
                }],
            })
        },
    ))
}

fn load_note(conn: &Connection, id: &str) -> Result<Option<LoadedSource>, AppError> {
    let row = conn
        .query_row(
            "SELECT n.workspace_id, n.reference_id, n.title, n.content, n.updated_at \
             FROM reference_note n JOIN reference r ON r.id = n.reference_id \
             WHERE n.id = ?1 AND n.deleted_at IS NULL AND r.deleted_at IS NULL",
            params![id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, Option<String>>(2)?,
                    r.get::<_, Option<String>>(3)?,
                    r.get::<_, String>(4)?,
                ))
            },
        )
        .optional()?;
    Ok(
        row.and_then(|(workspace_id, reference_id, title, content, at)| {
            let text = join(&[title, content]);
            (!text.is_empty()).then_some(LoadedSource {
                workspace_id,
                reference_id: Some(reference_id),
                attachment_id: None,
                updated_at: at,
                pieces: vec![Piece {
                    page_number: None,
                    text,
                }],
            })
        }),
    )
}

fn load_page(conn: &Connection, id: &str) -> Result<Option<LoadedSource>, AppError> {
    let row = conn
        .query_row(
            "SELECT p.workspace_id, p.title, p.updated_at, \
                    (SELECT body FROM page_fts WHERE rowid = p.rowid) \
             FROM page p WHERE p.id = ?1 AND p.deleted_at IS NULL",
            params![id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, Option<String>>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, Option<String>>(3)?,
                ))
            },
        )
        .optional()?;
    Ok(row.and_then(|(workspace_id, title, at, body)| {
        let text = join(&[title, body]);
        (!text.is_empty()).then_some(LoadedSource {
            workspace_id,
            reference_id: None,
            attachment_id: None,
            updated_at: at,
            pieces: vec![Piece {
                page_number: None,
                text,
            }],
        })
    }))
}

fn load_card(conn: &Connection, id: &str) -> Result<Option<LoadedSource>, AppError> {
    let row = conn
        .query_row(
            "SELECT ci.workspace_id, ci.text_preview, ci.updated_at FROM canvas_item ci \
             JOIN canvas c ON c.id = ci.canvas_id \
             WHERE ci.id = ?1 AND ci.deleted_at IS NULL AND c.deleted_at IS NULL \
               AND ci.source_id IS NULL",
            params![id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, Option<String>>(1)?,
                    r.get::<_, String>(2)?,
                ))
            },
        )
        .optional()?;
    Ok(row.and_then(|(workspace_id, text, at)| {
        let text = join(&[text]);
        (!text.is_empty()).then_some(LoadedSource {
            workspace_id,
            reference_id: None,
            attachment_id: None,
            updated_at: at,
            pieces: vec![Piece {
                page_number: None,
                text,
            }],
        })
    }))
}

fn load_reference(conn: &Connection, id: &str) -> Result<Option<LoadedSource>, AppError> {
    let row = conn
        .query_row(
            "SELECT workspace_id, title, abstract, updated_at FROM reference \
             WHERE id = ?1 AND deleted_at IS NULL",
            params![id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, Option<String>>(1)?,
                    r.get::<_, Option<String>>(2)?,
                    r.get::<_, String>(3)?,
                ))
            },
        )
        .optional()?;
    Ok(row.and_then(|(workspace_id, title, abstract_text, at)| {
        let text = join(&[title, abstract_text]);
        (!text.is_empty()).then_some(LoadedSource {
            workspace_id,
            reference_id: Some(id.to_string()),
            attachment_id: None,
            updated_at: at,
            pieces: vec![Piece {
                page_number: None,
                text,
            }],
        })
    }))
}

/// The text of one passage as it is now: the characters `start..end` of the piece on `page`.
pub fn passage_text(
    source: &LoadedSource,
    page: Option<i64>,
    start: usize,
    end: usize,
) -> Option<String> {
    let piece = source
        .pieces
        .iter()
        .find(|p| p.page_number == page || (page.is_none() && p.page_number.is_none()))?;
    let text: String = piece
        .text
        .chars()
        .skip(start)
        .take(end.checked_sub(start)?)
        .collect();
    (!text.is_empty()).then_some(text)
}

/// Like [`load`], but for a PDF reads only the page a passage is on, so checking a result does not
/// read a whole book.
pub fn load_for_passage(
    conn: &Connection,
    kind: SourceKind,
    id: &str,
    page: Option<i64>,
) -> Result<Option<LoadedSource>, AppError> {
    let (SourceKind::PdfPages, Some(page)) = (kind, page) else {
        return load(conn, kind, id);
    };
    let file: Option<(String, Option<String>)> = conn
        .query_row(
            &format!(
                "SELECT a.workspace_id, a.reference_id FROM attachment a \
                 LEFT JOIN reference r ON r.id = a.reference_id \
                 WHERE a.id = ?1 AND {LIVE_ATTACHMENT}"
            ),
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let Some((workspace_id, reference_id)) = file else {
        return Ok(None);
    };
    let row: Option<(String, String)> = conn
        .query_row(
            "SELECT text, updated_at FROM pdf_page_text WHERE attachment_id = ?1 AND page_number = ?2",
            params![id, page],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    Ok(row.map(|(text, updated_at)| LoadedSource {
        workspace_id,
        reference_id,
        attachment_id: Some(id.to_string()),
        updated_at,
        pieces: vec![Piece {
            page_number: Some(page),
            text,
        }],
    }))
}
