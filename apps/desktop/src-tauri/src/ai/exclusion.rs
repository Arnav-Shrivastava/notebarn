// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The "No AI" flag and how it spreads (P-5, decided 2026-11-30).
//!
//! A flag on an item means its content is never sent to an AI provider. It covers what is inside
//! the item:
//!
//! | Flag on | Also covers |
//! |---|---|
//! | reference | its attachments, their PDF text, highlights, notes and highlight cards |
//! | attachment | its PDF text and highlights |
//! | page | its sub-pages |
//! | database | its rows and their pages (and those pages' sub-pages) |
//! | canvas | its cards' own text (a card that shows a library item follows that item) |
//! | collection | the references in it and in its sub-collections, wherever they are reached from |
//!
//! When rules meet the flag wins: an item covered by any flag is blocked, and [`Cover`] says which
//! flag covers it. Local search still finds flagged items; only AI is stopped.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::AiError;
use crate::db::databases::NODE_ID;
use crate::db::Db;
use crate::error::AppError;
use crate::models::{generate_hlc, generate_uuidv7, now_rfc3339};

/// Walks stop here so a damaged parent loop cannot hang the app.
const MAX_DEPTH: usize = 64;

/// What can carry the flag.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum EntityKind {
    Reference,
    Attachment,
    Page,
    Database,
    Canvas,
    Collection,
}

impl EntityKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Reference => "reference",
            Self::Attachment => "attachment",
            Self::Page => "page",
            Self::Database => "database",
            Self::Canvas => "canvas",
            Self::Collection => "collection",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        Some(match text {
            "reference" => Self::Reference,
            "attachment" => Self::Attachment,
            "page" => Self::Page,
            "database" => Self::Database,
            "canvas" => Self::Canvas,
            "collection" => Self::Collection,
            _ => return None,
        })
    }

    /// The word the person sees ("collection 'Embargoed results'").
    fn noun(self) -> &'static str {
        match self {
            Self::Reference => "paper",
            Self::Attachment => "file",
            other => other.as_str(),
        }
    }

    fn table_and_name_column(self) -> (&'static str, &'static str) {
        match self {
            Self::Reference => ("reference", "title"),
            Self::Attachment => ("attachment", "filename"),
            Self::Page => ("page", "title"),
            Self::Database => ("database", "name"),
            Self::Canvas => ("canvas", "name"),
            Self::Collection => ("collection", "name"),
        }
    }
}

/// The flag that stops an item, and whether it is on the item itself or reaches it from another.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Cover {
    pub holder_kind: EntityKind,
    pub holder_id: String,
    pub holder_name: String,
    /// False when the flag is on the item itself.
    pub inherited: bool,
}

impl Cover {
    /// "No AI" or "No AI (from collection 'Embargoed results')".
    pub fn reason(&self) -> String {
        if self.inherited {
            format!(
                "No AI (from {} '{}')",
                self.holder_kind.noun(),
                self.holder_name
            )
        } else {
            "No AI".to_string()
        }
    }

    fn passed_down(mut self) -> Self {
        self.inherited = true;
        self
    }
}

fn name_of(conn: &Connection, kind: EntityKind, id: &str) -> Result<String, AppError> {
    let (table, column) = kind.table_and_name_column();
    let name: Option<Option<String>> = conn
        .query_row(
            &format!("SELECT {column} FROM {table} WHERE id = ?1"),
            params![id],
            |r| r.get(0),
        )
        .optional()?;
    Ok(name
        .flatten()
        .filter(|n| !n.trim().is_empty())
        .unwrap_or_else(|| "Untitled".to_string()))
}

/// The flag set on this very item, if any.
fn direct(conn: &Connection, kind: EntityKind, id: &str) -> Result<Option<Cover>, AppError> {
    let flagged = conn
        .query_row(
            "SELECT 1 FROM ai_exclusion \
             WHERE entity_type = ?1 AND entity_id = ?2 AND deleted_at IS NULL",
            params![kind.as_str(), id],
            |_| Ok(()),
        )
        .optional()?
        .is_some();
    if !flagged {
        return Ok(None);
    }
    Ok(Some(Cover {
        holder_kind: kind,
        holder_id: id.to_string(),
        holder_name: name_of(conn, kind, id)?,
        inherited: false,
    }))
}

/// The flag that covers an item of this kind, set on it or reaching it from above.
pub fn effective(conn: &Connection, kind: EntityKind, id: &str) -> Result<Option<Cover>, AppError> {
    if let Some(cover) = direct(conn, kind, id)? {
        return Ok(Some(cover));
    }
    let inherited = match kind {
        EntityKind::Reference => through_collections(conn, id)?,
        EntityKind::Attachment => through_attachment_parents(conn, id)?,
        EntityKind::Page => through_page_parents(conn, id)?,
        EntityKind::Collection => through_collection_parents(conn, id)?,
        EntityKind::Database | EntityKind::Canvas => None,
    };
    Ok(inherited.map(Cover::passed_down))
}

/// A reference is covered by a flag on any collection it is in, or on that collection's parents.
fn through_collections(conn: &Connection, reference_id: &str) -> Result<Option<Cover>, AppError> {
    let mut statement = conn.prepare_cached(
        "SELECT ci.collection_id FROM collection_item ci \
         JOIN collection c ON c.id = ci.collection_id AND c.deleted_at IS NULL \
         WHERE ci.reference_id = ?1 AND ci.deleted_at IS NULL",
    )?;
    let collections: Vec<String> = statement
        .query_map(params![reference_id], |r| r.get(0))?
        .collect::<Result<_, _>>()?;
    for collection_id in collections {
        if let Some(cover) = effective(conn, EntityKind::Collection, &collection_id)? {
            return Ok(Some(cover));
        }
    }
    Ok(None)
}

fn through_collection_parents(
    conn: &Connection,
    collection_id: &str,
) -> Result<Option<Cover>, AppError> {
    let mut current = parent_of(conn, "collection", "parent_id", collection_id)?;
    for _ in 0..MAX_DEPTH {
        let Some(parent) = current else {
            return Ok(None);
        };
        if let Some(cover) = direct(conn, EntityKind::Collection, &parent)? {
            return Ok(Some(cover));
        }
        current = parent_of(conn, "collection", "parent_id", &parent)?;
    }
    Ok(None)
}

fn parent_of(
    conn: &Connection,
    table: &str,
    column: &str,
    id: &str,
) -> Result<Option<String>, AppError> {
    Ok(conn
        .query_row(
            &format!("SELECT {column} FROM {table} WHERE id = ?1"),
            params![id],
            |r| r.get::<_, Option<String>>(0),
        )
        .optional()?
        .flatten())
}

/// An attachment is covered through the paper it belongs to, or the page it is attached to.
fn through_attachment_parents(
    conn: &Connection,
    attachment_id: &str,
) -> Result<Option<Cover>, AppError> {
    let parents: Option<(Option<String>, Option<String>)> = conn
        .query_row(
            "SELECT reference_id, page_id FROM attachment WHERE id = ?1",
            params![attachment_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let Some((reference_id, page_id)) = parents else {
        return Ok(None);
    };
    if let Some(reference_id) = reference_id {
        if let Some(cover) = effective(conn, EntityKind::Reference, &reference_id)? {
            return Ok(Some(cover));
        }
    }
    if let Some(page_id) = page_id {
        return effective(conn, EntityKind::Page, &page_id);
    }
    Ok(None)
}

/// A page is covered by a flag on its parents, or, when it is a database row's page, by a flag on
/// that database.
fn through_page_parents(conn: &Connection, page_id: &str) -> Result<Option<Cover>, AppError> {
    let mut current = Some(page_id.to_string());
    let mut first = true;
    for _ in 0..MAX_DEPTH {
        let Some(page) = current else { return Ok(None) };
        if !first {
            if let Some(cover) = direct(conn, EntityKind::Page, &page)? {
                return Ok(Some(cover));
            }
        }
        first = false;
        if let Some(cover) = database_of_row_page(conn, &page)? {
            return Ok(Some(cover));
        }
        current = parent_of(conn, "page", "parent_page_id", &page)?;
    }
    Ok(None)
}

fn database_of_row_page(conn: &Connection, page_id: &str) -> Result<Option<Cover>, AppError> {
    let database_id: Option<String> = conn
        .query_row(
            "SELECT database_id FROM row WHERE page_id = ?1 AND deleted_at IS NULL",
            params![page_id],
            |r| r.get(0),
        )
        .optional()?;
    match database_id {
        Some(id) => direct(conn, EntityKind::Database, &id),
        None => Ok(None),
    }
}

/// A highlight is covered through the file it is on.
pub fn annotation_cover(conn: &Connection, annotation_id: &str) -> Result<Option<Cover>, AppError> {
    let attachment_id: Option<String> = conn
        .query_row(
            "SELECT attachment_id FROM annotation WHERE id = ?1",
            params![annotation_id],
            |r| r.get(0),
        )
        .optional()?;
    match attachment_id {
        Some(id) => effective(conn, EntityKind::Attachment, &id),
        None => Ok(None),
    }
}

/// A database row is covered through its database or its page.
pub fn row_cover(conn: &Connection, row_id: &str) -> Result<Option<Cover>, AppError> {
    let parents: Option<(String, Option<String>)> = conn
        .query_row(
            "SELECT database_id, page_id FROM row WHERE id = ?1",
            params![row_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let Some((database_id, page_id)) = parents else {
        return Ok(None);
    };
    if let Some(cover) = effective(conn, EntityKind::Database, &database_id)? {
        return Ok(Some(cover.passed_down()));
    }
    match page_id {
        Some(page_id) => effective(conn, EntityKind::Page, &page_id),
        None => Ok(None),
    }
}

/// A canvas card that shows a library item follows that item's flag; any other card is covered by
/// the canvas's flag.
pub fn card_cover(conn: &Connection, card_id: &str) -> Result<Option<Cover>, AppError> {
    let card: Option<(String, Option<String>, Option<String>)> = conn
        .query_row(
            "SELECT canvas_id, source_type, source_id FROM canvas_item WHERE id = ?1",
            params![card_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;
    let Some((canvas_id, source_type, source_id)) = card else {
        return Ok(None);
    };
    if let (Some(source_type), Some(source_id)) = (source_type.as_deref(), source_id.as_deref()) {
        match source_type {
            "reference" => return effective(conn, EntityKind::Reference, source_id),
            "page" => return effective(conn, EntityKind::Page, source_id),
            "database" => return effective(conn, EntityKind::Database, source_id),
            "annotation" => return annotation_cover(conn, source_id),
            _ => {}
        }
    }
    Ok(effective(conn, EntityKind::Canvas, &canvas_id)?.map(Cover::passed_down))
}

/// What the item's menu shows: whether it carries the flag itself and whether another flag covers
/// it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ExclusionState {
    /// The flag is set on this item.
    pub flagged: bool,
    /// The flag that covers this item (this item's own, or one it inherits).
    pub covered_by: Option<Cover>,
    /// The words to show ("No AI (from collection 'Embargoed results')"), when covered.
    pub reason: Option<String>,
}

pub fn state(db: &Db, kind: EntityKind, id: &str) -> Result<ExclusionState, AiError> {
    db.with_reader(|conn| {
        let covered_by = effective(conn, kind, id)?;
        Ok(ExclusionState {
            flagged: direct(conn, kind, id)?.is_some(),
            reason: covered_by.as_ref().map(Cover::reason),
            covered_by,
        })
    })
    .map_err(Into::into)
}

/// Sets or clears the flag on one item.
pub fn set_flag(
    db: &Db,
    workspace_id: &str,
    kind: EntityKind,
    id: &str,
    flagged: bool,
) -> Result<ExclusionState, AiError> {
    db.with_writer(|conn| {
        let (table, _) = kind.table_and_name_column();
        let exists = conn
            .query_row(
                &format!("SELECT 1 FROM {table} WHERE id = ?1 AND workspace_id = ?2 AND deleted_at IS NULL"),
                params![id, workspace_id],
                |_| Ok(()),
            )
            .optional()?
            .is_some();
        if !exists {
            return Err(AppError::NotFound {
                entity: "item",
                id: id.to_string(),
            });
        }
        let now = now_rfc3339();
        if flagged {
            conn.execute(
                "INSERT INTO ai_exclusion (id, workspace_id, entity_type, entity_id, created_at, \
                 updated_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6) \
                 ON CONFLICT(entity_type, entity_id) WHERE deleted_at IS NULL DO NOTHING",
                params![generate_uuidv7(), workspace_id, kind.as_str(), id, now, generate_hlc(NODE_ID)],
            )?;
        } else {
            conn.execute(
                "UPDATE ai_exclusion SET deleted_at = ?3, updated_at = ?3, hlc = ?4 \
                 WHERE entity_type = ?1 AND entity_id = ?2 AND deleted_at IS NULL",
                params![kind.as_str(), id, now, generate_hlc(NODE_ID)],
            )?;
        }
        Ok(())
    })?;
    state(db, kind, id)
}

/// One item that carries the flag, for the list in Settings.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ExclusionEntry {
    pub entity_type: EntityKind,
    pub entity_id: String,
    pub name: String,
}

pub fn list(db: &Db, workspace_id: &str) -> Result<Vec<ExclusionEntry>, AiError> {
    db.with_reader(|conn| {
        let mut statement = conn.prepare(
            "SELECT entity_type, entity_id FROM ai_exclusion \
             WHERE workspace_id = ?1 AND deleted_at IS NULL ORDER BY created_at",
        )?;
        let rows: Vec<(String, String)> = statement
            .query_map(params![workspace_id], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<Result<_, _>>()?;
        let mut entries = Vec::new();
        for (kind, id) in rows {
            if let Some(kind) = EntityKind::parse(&kind) {
                entries.push(ExclusionEntry {
                    entity_type: kind,
                    name: name_of(conn, kind, &id)?,
                    entity_id: id,
                });
            }
        }
        Ok(entries)
    })
    .map_err(Into::into)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::testing::Fx;

    fn covered(fx: &Fx, kind: EntityKind, id: &str) -> Option<Cover> {
        fx.db.with_reader(|c| effective(c, kind, id)).unwrap()
    }

    #[test]
    fn a_reference_flag_covers_its_files_and_highlights() {
        let fx = Fx::new();
        let reference = fx.reference("Embargoed", "text");
        let attachment = fx.attachment(Some(&reference), None, "paper.pdf");
        let highlight = fx.annotation(&attachment, 2, "quote");
        let other = fx.reference("Other", "text");
        let other_file = fx.attachment(Some(&other), None, "other.pdf");
        fx.flag(EntityKind::Reference, &reference);

        let file = covered(&fx, EntityKind::Attachment, &attachment).unwrap();
        assert_eq!(file.holder_id, reference);
        assert!(file.inherited);
        assert_eq!(file.reason(), "No AI (from paper 'Embargoed')");
        let on_highlight = fx
            .db
            .with_reader(|c| annotation_cover(c, &highlight))
            .unwrap();
        assert_eq!(on_highlight.unwrap().holder_id, reference);
        assert!(covered(&fx, EntityKind::Attachment, &other_file).is_none());
    }

    #[test]
    fn a_file_flag_covers_its_highlights_but_not_its_paper() {
        let fx = Fx::new();
        let reference = fx.reference("Paper", "text");
        let attachment = fx.attachment(Some(&reference), None, "paper.pdf");
        let highlight = fx.annotation(&attachment, 1, "quote");
        fx.flag(EntityKind::Attachment, &attachment);
        assert!(fx
            .db
            .with_reader(|c| annotation_cover(c, &highlight))
            .unwrap()
            .is_some());
        assert!(covered(&fx, EntityKind::Reference, &reference).is_none());
    }

    #[test]
    fn a_page_flag_covers_sub_pages_at_any_depth() {
        let fx = Fx::new();
        let top = fx.page("Thesis", None, "");
        let child = fx.page("Chapter", Some(&top), "");
        let grandchild = fx.page("Section", Some(&child), "");
        let sibling = fx.page("Elsewhere", None, "");
        fx.flag(EntityKind::Page, &top);
        assert_eq!(
            covered(&fx, EntityKind::Page, &grandchild)
                .unwrap()
                .holder_id,
            top
        );
        assert!(covered(&fx, EntityKind::Page, &child).unwrap().inherited);
        assert!(!covered(&fx, EntityKind::Page, &top).unwrap().inherited);
        assert!(covered(&fx, EntityKind::Page, &sibling).is_none());
    }

    #[test]
    fn a_database_flag_covers_its_rows_and_their_pages() {
        let fx = Fx::new();
        let database = fx.database("Interviews");
        let row_page = fx.page("Interview 1", None, "");
        let sub_page = fx.page("Notes", Some(&row_page), "");
        let row = fx.row(&database, Some(&row_page), "{}");
        let free_page = fx.page("Unrelated", None, "");
        fx.flag(EntityKind::Database, &database);
        assert_eq!(
            fx.db
                .with_reader(|c| row_cover(c, &row))
                .unwrap()
                .unwrap()
                .holder_id,
            database
        );
        assert_eq!(
            covered(&fx, EntityKind::Page, &row_page).unwrap().holder_id,
            database
        );
        assert_eq!(
            covered(&fx, EntityKind::Page, &sub_page).unwrap().holder_id,
            database
        );
        assert!(covered(&fx, EntityKind::Page, &free_page).is_none());
    }

    #[test]
    fn a_collection_flag_covers_its_members_wherever_they_are_reached() {
        let fx = Fx::new();
        let embargoed = fx.collection("Embargoed results", None);
        let sub = fx.collection("Interim", Some(&embargoed));
        let elsewhere = fx.collection("Reading list", None);
        let direct = fx.reference("Direct", "t");
        let nested = fx.reference("Nested", "t");
        let free = fx.reference("Free", "t");
        fx.add_to_collection(&embargoed, &direct);
        fx.add_to_collection(&sub, &nested);
        fx.add_to_collection(&elsewhere, &direct);
        fx.add_to_collection(&elsewhere, &free);
        fx.flag(EntityKind::Collection, &embargoed);
        let cover = covered(&fx, EntityKind::Reference, &direct).unwrap();
        assert_eq!(
            cover.reason(),
            "No AI (from collection 'Embargoed results')"
        );
        assert!(covered(&fx, EntityKind::Reference, &nested).is_some());
        assert!(covered(&fx, EntityKind::Reference, &free).is_none());
        let file = fx.attachment(Some(&direct), None, "d.pdf");
        assert!(covered(&fx, EntityKind::Attachment, &file).is_some());
    }

    #[test]
    fn a_canvas_flag_covers_its_own_cards_but_a_library_card_follows_its_item() {
        let fx = Fx::new();
        let canvas = fx.canvas("Draft board");
        let plain = fx.card(&canvas, None, "my private idea");
        let open_paper = fx.reference("Open paper", "t");
        let shows_open = fx.card(&canvas, Some(("reference", &open_paper)), "");
        let flagged_paper = fx.reference("Flagged paper", "t");
        let shows_flagged = fx.card(&canvas, Some(("reference", &flagged_paper)), "");
        fx.flag(EntityKind::Canvas, &canvas);
        fx.flag(EntityKind::Reference, &flagged_paper);
        let on = |card: &str| fx.db.with_reader(|c| card_cover(c, card)).unwrap();
        assert_eq!(on(&plain).unwrap().holder_id, canvas);
        assert!(
            on(&shows_open).is_none(),
            "the paper stays usable under its own flags"
        );
        assert_eq!(on(&shows_flagged).unwrap().holder_id, flagged_paper);
    }

    #[test]
    fn the_flag_wins_when_rules_meet_and_the_nearest_reason_is_shown() {
        let fx = Fx::new();
        let collection = fx.collection("Group", None);
        let reference = fx.reference("Both", "t");
        fx.add_to_collection(&collection, &reference);
        fx.flag(EntityKind::Collection, &collection);
        fx.flag(EntityKind::Reference, &reference);
        let cover = covered(&fx, EntityKind::Reference, &reference).unwrap();
        assert!(!cover.inherited, "the item's own flag is reported first");
    }

    #[test]
    fn removing_a_flag_and_listing_work_and_check_the_workspace() {
        let fx = Fx::new();
        let reference = fx.reference("Paper", "t");
        let state = set_flag(&fx.db, &fx.ws, EntityKind::Reference, &reference, true).unwrap();
        assert!(state.flagged);
        assert_eq!(list(&fx.db, &fx.ws).unwrap().len(), 1);
        // Flagging twice keeps one flag.
        set_flag(&fx.db, &fx.ws, EntityKind::Reference, &reference, true).unwrap();
        assert_eq!(list(&fx.db, &fx.ws).unwrap().len(), 1);
        let cleared = set_flag(&fx.db, &fx.ws, EntityKind::Reference, &reference, false).unwrap();
        assert!(!cleared.flagged && cleared.covered_by.is_none());
        assert!(list(&fx.db, &fx.ws).unwrap().is_empty());
        let other = fx.second_workspace();
        assert!(set_flag(&fx.db, &other, EntityKind::Reference, &reference, true).is_err());
    }

    #[test]
    fn a_damaged_page_loop_does_not_hang() {
        let fx = Fx::new();
        let a = fx.page("A", None, "");
        let b = fx.page("B", Some(&a), "");
        fx.db
            .with_writer(|c| {
                c.execute(
                    "UPDATE page SET parent_page_id = ?1 WHERE id = ?2",
                    params![b, a],
                )?;
                Ok(())
            })
            .unwrap();
        assert!(covered(&fx, EntityKind::Page, &a).is_none());
    }
}
