// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Fixtures shared by the AI tests: a throwaway library, rows inserted straight into the tables,
//! and a logger that captures what the app logs.

use std::sync::{Mutex, Once};

use rusqlite::params;

use crate::db::{Db, DbPaths};
use crate::models::CreateWorkspaceInput;

pub(crate) struct Fx {
    pub(crate) db: Db,
    pub(crate) ws: String,
    _dir: tempfile::TempDir,
}

const NOW: &str = "2026-12-01T00:00:00.000Z";
const HLC: &str = "2026-12-01T00:00:00.000Z-0000-test";

fn id() -> String {
    crate::models::generate_uuidv7()
}

impl Fx {
    pub(crate) fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let (db, _) = Db::init(DbPaths::from_base_dir(dir.path().to_path_buf()).unwrap()).unwrap();
        let ws = crate::db::workspaces::create_workspace(
            &db,
            CreateWorkspaceInput {
                name: "Test".into(),
                slug: None,
                icon: None,
                description: None,
            },
        )
        .unwrap()
        .id;
        Self { db, ws, _dir: dir }
    }

    pub(crate) fn second_workspace(&self) -> String {
        crate::db::workspaces::create_workspace(
            &self.db,
            CreateWorkspaceInput {
                name: "Other".into(),
                slug: None,
                icon: None,
                description: None,
            },
        )
        .unwrap()
        .id
    }

    pub(crate) fn reference(&self, title: &str, abstract_text: &str) -> String {
        let id = id();
        self.db
            .with_writer(|c| {
                c.execute(
                    "INSERT INTO reference (id, workspace_id, item_type, title, abstract, created_at, updated_at, hlc) \
                     VALUES (?1, ?2, 'journalArticle', ?3, ?4, ?5, ?5, ?6)",
                    params![id, self.ws, title, abstract_text, NOW, HLC],
                )?;
                Ok(())
            })
            .unwrap();
        id
    }

    pub(crate) fn attachment(
        &self,
        reference: Option<&str>,
        page: Option<&str>,
        filename: &str,
    ) -> String {
        let id = id();
        self.db
            .with_writer(|c| {
                c.execute(
                    "INSERT INTO attachment (id, workspace_id, reference_id, page_id, filename, mime_type, \
                     file_size, created_at, updated_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5, 'application/pdf', 1, ?6, ?6, ?7)",
                    params![id, self.ws, reference, page, filename, NOW, HLC],
                )?;
                Ok(())
            })
            .unwrap();
        id
    }

    pub(crate) fn page_text(&self, attachment: &str, number: i64, text: &str) {
        self.db
            .with_writer(|c| {
                c.execute(
                    "INSERT INTO pdf_page_text (id, attachment_id, page_number, text, created_at, updated_at) \
                     VALUES (?1, ?2, ?3, ?4, ?5, ?5)",
                    params![id(), attachment, number, text, NOW],
                )?;
                Ok(())
            })
            .unwrap();
    }

    pub(crate) fn annotation(&self, attachment: &str, page: i64, text: &str) -> String {
        let id = id();
        self.db
            .with_writer(|c| {
                c.execute(
                    "INSERT INTO annotation (id, workspace_id, attachment_id, page_number, annotation_type, text, \
                     created_at, updated_at, hlc) VALUES (?1, ?2, ?3, ?4, 'highlight', ?5, ?6, ?6, ?7)",
                    params![id, self.ws, attachment, page, text, NOW, HLC],
                )?;
                Ok(())
            })
            .unwrap();
        id
    }

    pub(crate) fn page(&self, title: &str, parent: Option<&str>, body: &str) -> String {
        let id = id();
        self.db
            .with_writer(|c| {
                c.execute(
                    "INSERT INTO page (id, workspace_id, parent_page_id, title, created_at, updated_at, hlc) \
                     VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6)",
                    params![id, self.ws, parent, title, NOW, HLC],
                )?;
                c.execute("UPDATE page_fts SET body = ?1 WHERE page_id = ?2", params![body, id])?;
                Ok(())
            })
            .unwrap();
        id
    }

    pub(crate) fn collection(&self, name: &str, parent: Option<&str>) -> String {
        let id = id();
        self.db
            .with_writer(|c| {
                c.execute(
                    "INSERT INTO collection (id, workspace_id, parent_id, name, created_at, updated_at, hlc) \
                     VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6)",
                    params![id, self.ws, parent, name, NOW, HLC],
                )?;
                Ok(())
            })
            .unwrap();
        id
    }

    pub(crate) fn add_to_collection(&self, collection: &str, reference: &str) {
        self.db
            .with_writer(|c| {
                c.execute(
                    "INSERT INTO collection_item (id, workspace_id, collection_id, reference_id, created_at, \
                     updated_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6)",
                    params![id(), self.ws, collection, reference, NOW, HLC],
                )?;
                Ok(())
            })
            .unwrap();
    }

    pub(crate) fn database(&self, name: &str) -> String {
        let id = id();
        self.db
            .with_writer(|c| {
                c.execute(
                    "INSERT INTO database (id, workspace_id, name, created_at, updated_at, hlc) \
                     VALUES (?1, ?2, ?3, ?4, ?4, ?5)",
                    params![id, self.ws, name, NOW, HLC],
                )?;
                Ok(())
            })
            .unwrap();
        id
    }

    pub(crate) fn row(&self, database: &str, page: Option<&str>, values: &str) -> String {
        let id = id();
        self.db
            .with_writer(|c| {
                c.execute(
                    "INSERT INTO row (id, workspace_id, database_id, page_id, values_json, created_at, updated_at, hlc) \
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6, ?7)",
                    params![id, self.ws, database, page, values, NOW, HLC],
                )?;
                Ok(())
            })
            .unwrap();
        id
    }

    pub(crate) fn canvas(&self, name: &str) -> String {
        let id = id();
        self.db
            .with_writer(|c| {
                c.execute(
                    "INSERT INTO canvas (id, workspace_id, name, created_at, updated_at, hlc) \
                     VALUES (?1, ?2, ?3, ?4, ?4, ?5)",
                    params![id, self.ws, name, NOW, HLC],
                )?;
                Ok(())
            })
            .unwrap();
        id
    }

    pub(crate) fn card(&self, canvas: &str, source: Option<(&str, &str)>, text: &str) -> String {
        let id = id();
        self.db
            .with_writer(|c| {
                c.execute(
                    "INSERT INTO canvas_item (id, workspace_id, canvas_id, item_type, source_type, source_id, \
                     text_preview, x, y, width, height, created_at, updated_at, hlc) \
                     VALUES (?1, ?2, ?3, 'card', ?4, ?5, ?6, 0, 0, 10, 10, ?7, ?7, ?8)",
                    params![id, self.ws, canvas, source.map(|s| s.0), source.map(|s| s.1), text, NOW, HLC],
                )?;
                Ok(())
            })
            .unwrap();
        id
    }

    pub(crate) fn flag(&self, kind: crate::ai::EntityKind, id: &str) {
        crate::ai::exclusion::set_flag(&self.db, &self.ws, kind, id, true).unwrap();
    }
}

// ---- a logger that remembers everything ------------------------------------------------------

static LINES: Mutex<Vec<String>> = Mutex::new(Vec::new());
static INSTALL: Once = Once::new();

struct Capture;

impl log::Log for Capture {
    fn enabled(&self, _: &log::Metadata<'_>) -> bool {
        true
    }

    fn log(&self, record: &log::Record<'_>) {
        LINES.lock().unwrap().push(format!("{}", record.args()));
    }

    fn flush(&self) {}
}

/// Starts capturing log lines for this test process.
pub(crate) fn capture_logs() {
    INSTALL.call_once(|| {
        let _ = log::set_logger(&Capture);
        log::set_max_level(log::LevelFilter::Trace);
    });
}

pub(crate) fn captured_logs() -> String {
    LINES.lock().unwrap().join("\n")
}
