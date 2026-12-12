// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

pub mod bibtex;
pub mod csl_json;
pub mod doi_list;
pub mod endnote_xml;
pub mod latex;
pub mod ris;
pub mod zotero;

use bibtex::BibtexImporter;
pub use csl_json::CslJsonImporter;
pub use doi_list::DoiListImporter;
pub use endnote_xml::EndNoteXmlImporter;
pub use ris::RisImporter;
pub use std::borrow::Cow;
use std::io::ErrorKind;
pub use zotero::ZoteroImporter;

use crate::error::AppError;
use crate::models::{ImportPreview, ImportReport};
use rusqlite::Connection;
use std::path::Path;

/// The largest bibliography file read: far above a library of a hundred thousand references.
const MAX_IMPORT_BYTES: u64 = 200 * 1024 * 1024;

/// The text an importer reads. When the person gave a file's path, the file is read here; the
/// importers themselves take text. A Zotero import takes its folder's path, so it passes through.
/// The messages hold no path: they are shown on screen and written to the log.
pub fn source_text<'a>(
    format: &str,
    content_or_path: &'a str,
    from_file: bool,
) -> Result<Cow<'a, str>, AppError> {
    if !from_file || format.eq_ignore_ascii_case("zotero") {
        return Ok(Cow::Borrowed(content_or_path));
    }
    // "Copy as path" on Windows puts the path in quotes.
    let path = Path::new(content_or_path.trim().trim_matches('"'));
    let refuse = |message: &str| Err(AppError::Validation(message.to_string()));
    if path.is_dir() {
        return refuse("That path is a folder. Give the path of the file itself.");
    }
    if std::fs::metadata(path).is_ok_and(|m| m.len() > MAX_IMPORT_BYTES) {
        return refuse("That file is larger than 200 MB. Split it into smaller files.");
    }
    match std::fs::read_to_string(path) {
        Ok(text) => Ok(Cow::Owned(text.trim_start_matches('\u{feff}').to_string())),
        Err(e) if e.kind() == ErrorKind::NotFound => refuse(
            "No file was found at that path. Check it, or choose Paste Text and paste the contents.",
        ),
        Err(e) if e.kind() == ErrorKind::InvalidData => refuse(
            "That file is not UTF-8 text. Save it as UTF-8, or choose Paste Text and paste the contents.",
        ),
        Err(_) => refuse("The file could not be read. Check that you can open it, then try again."),
    }
}

pub fn preview_import(format: &str, content_or_path: &str) -> Result<ImportPreview, AppError> {
    match format.to_lowercase().as_str() {
        "zotero" => ZoteroImporter::preview(Path::new(content_or_path)),
        "bibtex" | "bib" => BibtexImporter::preview(content_or_path),
        "ris" => RisImporter::preview(content_or_path),
        "csl-json" | "csl_json" | "json" => CslJsonImporter::preview(content_or_path),
        "endnote" | "endnote-xml" | "xml" => EndNoteXmlImporter::preview(content_or_path),
        "doi-list" | "doi" | "dois" => DoiListImporter::preview(content_or_path),
        _ => Err(AppError::Validation(format!(
            "Unsupported import format: {format}"
        ))),
    }
}

/// Imports into the workspace. `library_dir` is where a Zotero import copies the files.
pub fn execute_import(
    conn: &mut Connection,
    library_dir: &Path,
    workspace_id: &str,
    format: &str,
    content_or_path: &str,
) -> Result<ImportReport, AppError> {
    match format.to_lowercase().as_str() {
        "zotero" => {
            ZoteroImporter::import(conn, library_dir, workspace_id, Path::new(content_or_path))
        }
        "bibtex" | "bib" => BibtexImporter::import(conn, workspace_id, content_or_path),
        "ris" => RisImporter::import(conn, workspace_id, content_or_path),
        "csl-json" | "csl_json" | "json" => {
            CslJsonImporter::import(conn, workspace_id, content_or_path)
        }
        "endnote" | "endnote-xml" | "xml" => {
            EndNoteXmlImporter::import(conn, workspace_id, content_or_path)
        }
        "doi-list" | "doi" | "dois" => DoiListImporter::import(conn, workspace_id, content_or_path),
        _ => Err(AppError::Validation(format!(
            "Unsupported import format: {format}"
        ))),
    }
}

pub const DROP_FTS_TRIGGERS_SQL: &str = r#"
DROP TRIGGER IF EXISTS trg_reference_ai;
DROP TRIGGER IF EXISTS trg_reference_ad;
DROP TRIGGER IF EXISTS trg_reference_au;
DROP TRIGGER IF EXISTS trg_creator_ai;
DROP TRIGGER IF EXISTS trg_creator_ad;
DROP TRIGGER IF EXISTS trg_creator_au;
DROP TRIGGER IF EXISTS trg_reference_tag_ai;
DROP TRIGGER IF EXISTS trg_reference_tag_ad;
DROP TRIGGER IF EXISTS trg_reference_note_ai;
DROP TRIGGER IF EXISTS trg_reference_note_ad;
DROP TRIGGER IF EXISTS trg_reference_note_au;
"#;

pub const RECREATE_FTS_TRIGGERS_SQL: &str = r#"
CREATE TRIGGER IF NOT EXISTS trg_reference_ai AFTER INSERT ON reference BEGIN
    INSERT INTO reference_fts(reference_id, title, creators, abstract, tags, notes)
    VALUES (
        new.id,
        coalesce(new.title, ''),
        coalesce((SELECT group_concat(coalesce(c.literal_name, trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))), ' ') FROM creator c WHERE c.reference_id = new.id AND c.deleted_at IS NULL), ''),
        coalesce(new.abstract, ''),
        coalesce((SELECT group_concat(t.name, ' ') FROM reference_tag rt JOIN tag t ON rt.tag_id = t.id WHERE rt.reference_id = new.id AND rt.deleted_at IS NULL), ''),
        coalesce((SELECT group_concat(coalesce(rn.title, '') || ' ' || rn.content, ' ') FROM reference_note rn WHERE rn.reference_id = new.id AND rn.deleted_at IS NULL), '')
    );
END;

CREATE TRIGGER IF NOT EXISTS trg_reference_ad AFTER DELETE ON reference BEGIN
    DELETE FROM reference_fts WHERE reference_id = old.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_reference_au AFTER UPDATE ON reference BEGIN
    DELETE FROM reference_fts WHERE reference_id = old.id;
    INSERT INTO reference_fts(reference_id, title, creators, abstract, tags, notes)
    VALUES (
        new.id,
        coalesce(new.title, ''),
        coalesce((SELECT group_concat(coalesce(c.literal_name, trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))), ' ') FROM creator c WHERE c.reference_id = new.id AND c.deleted_at IS NULL), ''),
        coalesce(new.abstract, ''),
        coalesce((SELECT group_concat(t.name, ' ') FROM reference_tag rt JOIN tag t ON rt.tag_id = t.id WHERE rt.reference_id = new.id AND rt.deleted_at IS NULL), ''),
        coalesce((SELECT group_concat(coalesce(rn.title, '') || ' ' || rn.content, ' ') FROM reference_note rn WHERE rn.reference_id = new.id AND rn.deleted_at IS NULL), '')
    );
END;

CREATE TRIGGER IF NOT EXISTS trg_creator_ai AFTER INSERT ON creator BEGIN
    DELETE FROM reference_fts WHERE reference_id = new.reference_id;
    INSERT INTO reference_fts(reference_id, title, creators, abstract, tags, notes)
    SELECT
        r.id,
        coalesce(r.title, ''),
        coalesce((SELECT group_concat(coalesce(c.literal_name, trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))), ' ') FROM creator c WHERE c.reference_id = r.id AND c.deleted_at IS NULL), ''),
        coalesce(r.abstract, ''),
        coalesce((SELECT group_concat(t.name, ' ') FROM reference_tag rt JOIN tag t ON rt.tag_id = t.id WHERE rt.reference_id = r.id AND rt.deleted_at IS NULL), ''),
        coalesce((SELECT group_concat(coalesce(rn.title, '') || ' ' || rn.content, ' ') FROM reference_note rn WHERE rn.reference_id = r.id AND rn.deleted_at IS NULL), '')
    FROM reference r WHERE r.id = new.reference_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_creator_ad AFTER DELETE ON creator BEGIN
    DELETE FROM reference_fts WHERE reference_id = old.reference_id;
    INSERT INTO reference_fts(reference_id, title, creators, abstract, tags, notes)
    SELECT
        r.id,
        coalesce(r.title, ''),
        coalesce((SELECT group_concat(coalesce(c.literal_name, trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))), ' ') FROM creator c WHERE c.reference_id = r.id AND c.deleted_at IS NULL), ''),
        coalesce(r.abstract, ''),
        coalesce((SELECT group_concat(t.name, ' ') FROM reference_tag rt JOIN tag t ON rt.tag_id = t.id WHERE rt.reference_id = r.id AND rt.deleted_at IS NULL), ''),
        coalesce((SELECT group_concat(coalesce(rn.title, '') || ' ' || rn.content, ' ') FROM reference_note rn WHERE rn.reference_id = r.id AND rn.deleted_at IS NULL), '')
    FROM reference r WHERE r.id = old.reference_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_creator_au AFTER UPDATE ON creator BEGIN
    DELETE FROM reference_fts WHERE reference_id = new.reference_id;
    INSERT INTO reference_fts(reference_id, title, creators, abstract, tags, notes)
    SELECT
        r.id,
        coalesce(r.title, ''),
        coalesce((SELECT group_concat(coalesce(c.literal_name, trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))), ' ') FROM creator c WHERE c.reference_id = r.id AND c.deleted_at IS NULL), ''),
        coalesce(r.abstract, ''),
        coalesce((SELECT group_concat(t.name, ' ') FROM reference_tag rt JOIN tag t ON rt.tag_id = t.id WHERE rt.reference_id = r.id AND rt.deleted_at IS NULL), ''),
        coalesce((SELECT group_concat(coalesce(rn.title, '') || ' ' || rn.content, ' ') FROM reference_note rn WHERE rn.reference_id = r.id AND rn.deleted_at IS NULL), '')
    FROM reference r WHERE r.id = new.reference_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_reference_tag_ai AFTER INSERT ON reference_tag BEGIN
    DELETE FROM reference_fts WHERE reference_id = new.reference_id;
    INSERT INTO reference_fts(reference_id, title, creators, abstract, tags, notes)
    SELECT
        r.id,
        coalesce(r.title, ''),
        coalesce((SELECT group_concat(coalesce(c.literal_name, trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))), ' ') FROM creator c WHERE c.reference_id = r.id AND c.deleted_at IS NULL), ''),
        coalesce(r.abstract, ''),
        coalesce((SELECT group_concat(t.name, ' ') FROM reference_tag rt JOIN tag t ON rt.tag_id = t.id WHERE rt.reference_id = r.id AND rt.deleted_at IS NULL), ''),
        coalesce((SELECT group_concat(coalesce(rn.title, '') || ' ' || rn.content, ' ') FROM reference_note rn WHERE rn.reference_id = r.id AND rn.deleted_at IS NULL), '')
    FROM reference r WHERE r.id = new.reference_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_reference_tag_ad AFTER DELETE ON reference_tag BEGIN
    DELETE FROM reference_fts WHERE reference_id = old.reference_id;
    INSERT INTO reference_fts(reference_id, title, creators, abstract, tags, notes)
    SELECT
        r.id,
        coalesce(r.title, ''),
        coalesce((SELECT group_concat(coalesce(c.literal_name, trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))), ' ') FROM creator c WHERE c.reference_id = r.id AND c.deleted_at IS NULL), ''),
        coalesce(r.abstract, ''),
        coalesce((SELECT group_concat(t.name, ' ') FROM reference_tag rt JOIN tag t ON rt.tag_id = t.id WHERE rt.reference_id = r.id AND rt.deleted_at IS NULL), ''),
        coalesce((SELECT group_concat(coalesce(rn.title, '') || ' ' || rn.content, ' ') FROM reference_note rn WHERE rn.reference_id = r.id AND rn.deleted_at IS NULL), '')
    FROM reference r WHERE r.id = old.reference_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_reference_note_ai AFTER INSERT ON reference_note BEGIN
    DELETE FROM reference_fts WHERE reference_id = new.reference_id;
    INSERT INTO reference_fts(reference_id, title, creators, abstract, tags, notes)
    SELECT
        r.id,
        coalesce(r.title, ''),
        coalesce((SELECT group_concat(coalesce(c.literal_name, trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))), ' ') FROM creator c WHERE c.reference_id = r.id AND c.deleted_at IS NULL), ''),
        coalesce(r.abstract, ''),
        coalesce((SELECT group_concat(t.name, ' ') FROM reference_tag rt JOIN tag t ON rt.tag_id = t.id WHERE rt.reference_id = r.id AND rt.deleted_at IS NULL), ''),
        coalesce((SELECT group_concat(coalesce(rn.title, '') || ' ' || rn.content, ' ') FROM reference_note rn WHERE rn.reference_id = r.id AND rn.deleted_at IS NULL), '')
    FROM reference r WHERE r.id = new.reference_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_reference_note_ad AFTER DELETE ON reference_note BEGIN
    DELETE FROM reference_fts WHERE reference_id = old.reference_id;
    INSERT INTO reference_fts(reference_id, title, creators, abstract, tags, notes)
    SELECT
        r.id,
        coalesce(r.title, ''),
        coalesce((SELECT group_concat(coalesce(c.literal_name, trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))), ' ') FROM creator c WHERE c.reference_id = r.id AND c.deleted_at IS NULL), ''),
        coalesce(r.abstract, ''),
        coalesce((SELECT group_concat(t.name, ' ') FROM reference_tag rt JOIN tag t ON rt.tag_id = t.id WHERE rt.reference_id = r.id AND rt.deleted_at IS NULL), ''),
        coalesce((SELECT group_concat(coalesce(rn.title, '') || ' ' || rn.content, ' ') FROM reference_note rn WHERE rn.reference_id = r.id AND rn.deleted_at IS NULL), '')
    FROM reference r WHERE r.id = old.reference_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_reference_note_au AFTER UPDATE ON reference_note BEGIN
    DELETE FROM reference_fts WHERE reference_id = new.reference_id;
    INSERT INTO reference_fts(reference_id, title, creators, abstract, tags, notes)
    SELECT
        r.id,
        coalesce(r.title, ''),
        coalesce((SELECT group_concat(coalesce(c.literal_name, trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))), ' ') FROM creator c WHERE c.reference_id = r.id AND c.deleted_at IS NULL), ''),
        coalesce(r.abstract, ''),
        coalesce((SELECT group_concat(t.name, ' ') FROM reference_tag rt JOIN tag t ON rt.tag_id = t.id WHERE rt.reference_id = r.id AND rt.deleted_at IS NULL), ''),
        coalesce((SELECT group_concat(coalesce(rn.title, '') || ' ' || rn.content, ' ') FROM reference_note rn WHERE rn.reference_id = r.id AND rn.deleted_at IS NULL), '')
    FROM reference r WHERE r.id = new.reference_id;
END;
"#;

pub fn rebuild_workspace_reference_fts(
    tx: &rusqlite::Transaction,
    workspace_id: &str,
) -> rusqlite::Result<()> {
    tx.execute(
        "DELETE FROM reference_fts WHERE reference_id IN (SELECT id FROM reference WHERE workspace_id = ?1);",
        rusqlite::params![workspace_id],
    )?;
    tx.execute(
        r#"
        INSERT INTO reference_fts(reference_id, title, creators, abstract, tags, notes)
        SELECT
            r.id,
            coalesce(r.title, ''),
            coalesce((SELECT group_concat(coalesce(c.literal_name, trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))), ' ') FROM creator c WHERE c.reference_id = r.id AND c.deleted_at IS NULL), ''),
            coalesce(r.abstract, ''),
            coalesce((SELECT group_concat(t.name, ' ') FROM reference_tag rt JOIN tag t ON rt.tag_id = t.id WHERE rt.reference_id = r.id AND rt.deleted_at IS NULL), ''),
            coalesce((SELECT group_concat(coalesce(rn.title, '') || ' ' || rn.content, ' ') FROM reference_note rn WHERE rn.reference_id = r.id AND rn.deleted_at IS NULL), '')
        FROM reference r
        WHERE r.workspace_id = ?1 AND r.deleted_at IS NULL;
        "#,
        rusqlite::params![workspace_id],
    )?;
    Ok(())
}
