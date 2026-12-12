// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! What an AI action may read. A feature hands the gateway [`SourceRef`]s, never text: the gateway
//! loads the text itself, after checking the "No AI" flag, so a feature cannot send what the
//! person marked off limits.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::exclusion::{self, Cover, EntityKind};
use super::retrieval;
use crate::error::AppError;
use crate::search::embedding::sources::{self as indexed, SourceKind};

/// A pointer to something in the library.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(
    tag = "type",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
pub enum SourceRef {
    Reference {
        id: String,
    },
    /// A file, optionally limited to a run of pages (the first page is 1).
    Attachment {
        id: String,
        first_page: Option<u32>,
        last_page: Option<u32>,
    },
    /// A highlight.
    Annotation {
        id: String,
    },
    Page {
        id: String,
    },
    DatabaseRow {
        id: String,
    },
    CanvasCard {
        id: String,
    },
    /// A stretch of text found by search: where it is, not what it says. The gateway reads the
    /// words itself, after checking the flag, so retrieval cannot hand it text to send.
    Passage {
        source_type: String,
        source_id: String,
        reference_id: Option<String>,
        attachment_id: Option<String>,
        #[ts(type = "number | null")]
        page_number: Option<i64>,
        char_start: u32,
        char_end: u32,
    },
}

/// A source's text, ready to put in a request.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LoadedSource {
    /// "Paper", "File", "Highlight", "Page", "Row" or "Card".
    pub kind: &'static str,
    pub title: String,
    /// "pages 3 to 5", when the source is a run of pages.
    pub detail: Option<String>,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Loaded {
    Allowed(LoadedSource),
    /// A "No AI" flag covers it; its text was not read.
    Blocked(Cover),
    /// It does not exist (any more) in this workspace.
    Missing,
}

/// Checks the flag first and reads the text only if nothing covers the source.
pub fn load(conn: &Connection, workspace_id: &str, source: &SourceRef) -> Result<Loaded, AppError> {
    let cover = match source {
        SourceRef::Reference { id } => exclusion::effective(conn, EntityKind::Reference, id)?,
        SourceRef::Attachment { id, .. } => exclusion::effective(conn, EntityKind::Attachment, id)?,
        SourceRef::Annotation { id } => exclusion::annotation_cover(conn, id)?,
        SourceRef::Page { id } => exclusion::effective(conn, EntityKind::Page, id)?,
        SourceRef::DatabaseRow { id } => exclusion::row_cover(conn, id)?,
        SourceRef::CanvasCard { id } => exclusion::card_cover(conn, id)?,
        SourceRef::Passage {
            source_type,
            source_id,
            reference_id,
            attachment_id,
            ..
        } => {
            let Some(kind) = SourceKind::parse(source_type) else {
                return Ok(Loaded::Missing);
            };
            retrieval::passage_cover(
                conn,
                kind,
                source_id,
                reference_id.as_deref(),
                attachment_id.as_deref(),
            )?
        }
    };
    if let Some(cover) = cover {
        return Ok(Loaded::Blocked(cover));
    }
    let loaded = match source {
        SourceRef::Reference { id } => reference(conn, workspace_id, id)?,
        SourceRef::Attachment {
            id,
            first_page,
            last_page,
        } => attachment(conn, workspace_id, id, *first_page, *last_page)?,
        SourceRef::Annotation { id } => annotation(conn, workspace_id, id)?,
        SourceRef::Page { id } => page(conn, workspace_id, id)?,
        SourceRef::DatabaseRow { id } => row(conn, workspace_id, id)?,
        SourceRef::CanvasCard { id } => card(conn, workspace_id, id)?,
        SourceRef::Passage {
            source_type,
            source_id,
            page_number,
            char_start,
            char_end,
            ..
        } => passage(
            conn,
            workspace_id,
            source_type,
            source_id,
            *page_number,
            *char_start as usize..*char_end as usize,
        )?,
    };
    Ok(loaded.map_or(Loaded::Missing, Loaded::Allowed))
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

fn reference(conn: &Connection, ws: &str, id: &str) -> Result<Option<LoadedSource>, AppError> {
    Ok(conn
        .query_row(
            "SELECT title, abstract FROM reference WHERE id = ?1 AND workspace_id = ?2 AND deleted_at IS NULL",
            params![id, ws],
            |r| Ok((r.get::<_, Option<String>>(0)?, r.get::<_, Option<String>>(1)?)),
        )
        .optional()?
        .map(|(title, abstract_text)| LoadedSource {
            kind: "Paper",
            title: title.clone().unwrap_or_else(|| "Untitled".to_string()),
            detail: None,
            text: join(&[abstract_text]),
        }))
}

fn attachment(
    conn: &Connection,
    ws: &str,
    id: &str,
    first: Option<u32>,
    last: Option<u32>,
) -> Result<Option<LoadedSource>, AppError> {
    let filename: Option<String> = conn
        .query_row(
            "SELECT filename FROM attachment WHERE id = ?1 AND workspace_id = ?2 AND deleted_at IS NULL",
            params![id, ws],
            |r| r.get(0),
        )
        .optional()?;
    let Some(filename) = filename else {
        return Ok(None);
    };
    let (low, high) = (
        i64::from(first.unwrap_or(1)),
        i64::from(last.unwrap_or(u32::MAX)),
    );
    let mut statement = conn.prepare_cached(
        "SELECT page_number, text FROM pdf_page_text \
         WHERE attachment_id = ?1 AND page_number BETWEEN ?2 AND ?3 ORDER BY page_number",
    )?;
    let pages: Vec<(i64, String)> = statement
        .query_map(params![id, low, high], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<Result<_, _>>()?;
    let detail = match (pages.first(), pages.last()) {
        (Some((a, _)), Some((b, _))) if a == b => Some(format!("page {a}")),
        (Some((a, _)), Some((b, _))) => Some(format!("pages {a} to {b}")),
        _ => None,
    };
    let text = pages
        .iter()
        .map(|(number, text)| format!("[Page {number}]\n{}", text.trim()))
        .collect::<Vec<_>>()
        .join("\n\n");
    Ok(Some(LoadedSource {
        kind: "File",
        title: filename,
        detail,
        text,
    }))
}

fn annotation(conn: &Connection, ws: &str, id: &str) -> Result<Option<LoadedSource>, AppError> {
    Ok(conn
        .query_row(
            "SELECT page_number, text, comment FROM annotation \
             WHERE id = ?1 AND workspace_id = ?2 AND deleted_at IS NULL",
            params![id, ws],
            |r| {
                Ok((
                    r.get::<_, Option<i64>>(0)?,
                    r.get::<_, Option<String>>(1)?,
                    r.get::<_, Option<String>>(2)?,
                ))
            },
        )
        .optional()?
        .map(|(page, text, comment)| LoadedSource {
            kind: "Highlight",
            title: "Highlight".to_string(),
            detail: page.map(|p| format!("page {p}")),
            text: join(&[text, comment]),
        }))
}

/// One passage as it is now. It must still be in this workspace and still read the same as when it
/// was indexed, or it is treated as gone.
fn passage(
    conn: &Connection,
    ws: &str,
    source_type: &str,
    source_id: &str,
    page_number: Option<i64>,
    range: std::ops::Range<usize>,
) -> Result<Option<LoadedSource>, AppError> {
    let Some(kind) = SourceKind::parse(source_type) else {
        return Ok(None);
    };
    let Some(loaded) = indexed::load_for_passage(conn, kind, source_id, page_number)? else {
        return Ok(None);
    };
    if loaded.workspace_id != ws {
        return Ok(None);
    }
    let Some(text) = indexed::passage_text(&loaded, page_number, range.start, range.end) else {
        return Ok(None);
    };
    let label = match kind {
        SourceKind::PdfPages => "File",
        SourceKind::Highlight => "Highlight",
        SourceKind::Note => "Note",
        SourceKind::Reference => "Paper",
        SourceKind::Page => "Page",
        SourceKind::CanvasCard => "Card",
    };
    let title = item_title(
        conn,
        kind,
        source_id,
        loaded.reference_id.as_deref(),
        loaded.attachment_id.as_deref(),
    )?;
    Ok(Some(LoadedSource {
        kind: label,
        title,
        detail: page_number.map(|p| format!("page {p}")),
        text,
    }))
}

/// What to call the item that holds a passage: the paper's title when there is one, else the
/// file's name, else the page's title.
pub(super) fn item_title(
    conn: &Connection,
    kind: SourceKind,
    source_id: &str,
    reference_id: Option<&str>,
    attachment_id: Option<&str>,
) -> Result<String, AppError> {
    match kind {
        SourceKind::Page => title_of(conn, "SELECT title FROM page WHERE id = ?1", source_id),
        SourceKind::CanvasCard => Ok("Canvas card".to_string()),
        SourceKind::PdfPages | SourceKind::Highlight | SourceKind::Note | SourceKind::Reference => {
            if let Some(reference) = reference_id {
                let title = title_of(conn, "SELECT title FROM reference WHERE id = ?1", reference)?;
                if title != "Untitled" {
                    return Ok(title);
                }
            }
            if let Some(file) = attachment_id {
                return title_of(conn, "SELECT filename FROM attachment WHERE id = ?1", file);
            }
            Ok("Untitled".to_string())
        }
    }
}

fn title_of(conn: &Connection, sql: &str, id: &str) -> Result<String, AppError> {
    Ok(conn
        .query_row(sql, params![id], |r| r.get::<_, Option<String>>(0))
        .optional()?
        .flatten()
        .filter(|t| !t.trim().is_empty())
        .unwrap_or_else(|| "Untitled".to_string()))
}

fn page(conn: &Connection, ws: &str, id: &str) -> Result<Option<LoadedSource>, AppError> {
    let title: Option<Option<String>> = conn
        .query_row(
            "SELECT title FROM page WHERE id = ?1 AND workspace_id = ?2 AND deleted_at IS NULL",
            params![id, ws],
            |r| r.get(0),
        )
        .optional()?;
    let Some(title) = title else { return Ok(None) };
    let body: Option<String> = conn
        .query_row(
            "SELECT body FROM page_fts WHERE page_id = ?1",
            params![id],
            |r| r.get(0),
        )
        .optional()?
        .flatten();
    Ok(Some(LoadedSource {
        kind: "Page",
        title: title
            .filter(|t| !t.trim().is_empty())
            .unwrap_or_else(|| "Untitled".to_string()),
        detail: None,
        text: join(&[body]),
    }))
}

fn row(conn: &Connection, ws: &str, id: &str) -> Result<Option<LoadedSource>, AppError> {
    Ok(conn
        .query_row(
            "SELECT values_json FROM row WHERE id = ?1 AND workspace_id = ?2 AND deleted_at IS NULL",
            params![id, ws],
            |r| r.get::<_, Option<String>>(0),
        )
        .optional()?
        .map(|values| LoadedSource {
            kind: "Row",
            title: "Database row".to_string(),
            detail: None,
            text: join(&[values]),
        }))
}

fn card(conn: &Connection, ws: &str, id: &str) -> Result<Option<LoadedSource>, AppError> {
    Ok(conn
        .query_row(
            "SELECT text_preview, content FROM canvas_item \
             WHERE id = ?1 AND workspace_id = ?2 AND deleted_at IS NULL",
            params![id, ws],
            |r| {
                Ok((
                    r.get::<_, Option<String>>(0)?,
                    r.get::<_, Option<String>>(1)?,
                ))
            },
        )
        .optional()?
        .map(|(preview, content)| LoadedSource {
            kind: "Card",
            title: "Canvas card".to_string(),
            detail: None,
            text: join(&[preview.filter(|p| !p.trim().is_empty()).or(content)]),
        }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::testing::Fx;
    use crate::ai::EntityKind;

    fn load_one(fx: &Fx, source: &SourceRef) -> Loaded {
        fx.db.with_reader(|c| load(c, &fx.ws, source)).unwrap()
    }

    fn allowed(loaded: Loaded) -> LoadedSource {
        match loaded {
            Loaded::Allowed(source) => source,
            other => panic!("expected text, got {other:?}"),
        }
    }

    #[test]
    fn loads_each_kind_of_source_as_text() {
        let fx = Fx::new();
        let reference = fx.reference("A paper", "Its abstract");
        let attachment = fx.attachment(Some(&reference), None, "paper.pdf");
        let highlight = fx.annotation(&attachment, 3, "A highlighted quote");
        let page = fx.page("My page", None, "Body of the page");
        let database = fx.database("Interviews");
        let row = fx.row(&database, None, r#"{"name":"Row value"}"#);
        let canvas = fx.canvas("Board");
        let card = fx.card(&canvas, None, "Card words");

        let paper = allowed(load_one(&fx, &SourceRef::Reference { id: reference }));
        assert_eq!(
            (paper.kind, paper.title.as_str(), paper.text.as_str()),
            ("Paper", "A paper", "Its abstract")
        );
        assert!(
            allowed(load_one(&fx, &SourceRef::Annotation { id: highlight }))
                .text
                .contains("A highlighted quote")
        );
        assert_eq!(
            allowed(load_one(
                &fx,
                &SourceRef::Annotation {
                    id: fx.annotation(&attachment, 3, "x")
                }
            ))
            .detail
            .as_deref(),
            Some("page 3")
        );
        assert!(allowed(load_one(&fx, &SourceRef::Page { id: page }))
            .text
            .contains("Body of the page"));
        assert!(allowed(load_one(&fx, &SourceRef::DatabaseRow { id: row }))
            .text
            .contains("Row value"));
        assert_eq!(
            allowed(load_one(&fx, &SourceRef::CanvasCard { id: card })).text,
            "Card words"
        );
    }

    #[test]
    fn a_file_can_be_limited_to_a_run_of_pages() {
        let fx = Fx::new();
        let attachment = fx.attachment(None, None, "long.pdf");
        for number in 1..=5 {
            fx.page_text(&attachment, number, &format!("text of page {number}"));
        }
        let source = SourceRef::Attachment {
            id: attachment,
            first_page: Some(2),
            last_page: Some(4),
        };
        let loaded = allowed(load_one(&fx, &source));
        assert_eq!(loaded.detail.as_deref(), Some("pages 2 to 4"));
        assert!(loaded.text.contains("[Page 2]") && loaded.text.contains("text of page 4"));
        assert!(!loaded.text.contains("text of page 1") && !loaded.text.contains("text of page 5"));
    }

    #[test]
    fn a_flagged_source_is_blocked_and_its_text_is_not_read() {
        let fx = Fx::new();
        let reference = fx.reference("Hidden", "HIDDEN-TEXT");
        fx.flag(EntityKind::Reference, &reference);
        match load_one(&fx, &SourceRef::Reference { id: reference }) {
            Loaded::Blocked(cover) => assert_eq!(cover.reason(), "No AI"),
            other => panic!("expected a block, got {other:?}"),
        }
    }

    #[test]
    fn a_missing_or_other_workspace_source_is_missing() {
        let fx = Fx::new();
        let reference = fx.reference("Mine", "text");
        assert_eq!(
            load_one(&fx, &SourceRef::Reference { id: "nope".into() }),
            Loaded::Missing
        );
        let other = fx.second_workspace();
        let loaded = fx
            .db
            .with_reader(|c| load(c, &other, &SourceRef::Reference { id: reference }))
            .unwrap();
        assert_eq!(loaded, Loaded::Missing);
    }
}
