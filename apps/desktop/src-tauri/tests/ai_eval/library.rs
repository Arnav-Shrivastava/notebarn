// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! A throwaway library built through the app's own code: papers are read by the extractor, their
//! pages stored the way the background worker stores them, and everything is indexed with the
//! real embedding model.

use std::collections::HashMap;
use std::sync::Arc;

use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::models::{generate_uuidv7, CreateWorkspaceInput};
use notebarn_lib::reader::extractor::{extract_text_from_bytes, store_extracted_text};
use notebarn_lib::search::embedding::indexer::{index_source, NoPace};
use notebarn_lib::search::embedding::sources;
use notebarn_lib::search::embedding::EmbeddingRuntime;
use rusqlite::params;

const NOW: &str = "2026-12-03T00:00:00.000Z";
const HLC: &str = "2026-12-03T00:00:00.000Z-0000-eval";

pub struct Library {
    _dir: tempfile::TempDir,
    pub db: Db,
    pub ws: String,
    pub runtime: Arc<EmbeddingRuntime>,
    /// A paper's id to its reference id and its file's id.
    pub papers: HashMap<String, (String, String)>,
}

impl Library {
    pub fn empty(name: &str) -> Self {
        let dir = tempfile::tempdir().expect("tempdir");
        let paths = DbPaths::from_base_dir(dir.path().to_path_buf()).expect("paths");
        let (db, _) = Db::init(paths.clone()).expect("init db");
        let ws = create_workspace(
            &db,
            CreateWorkspaceInput {
                name: name.to_string(),
                slug: None,
                icon: None,
                description: None,
            },
        )
        .expect("workspace")
        .id;
        let runtime = EmbeddingRuntime::new(paths.library_dir.clone(), None);
        runtime.prepare();
        assert!(
            runtime.is_ready(),
            "the embedding model is not ready: build the app once so its bundled files are fetched"
        );
        Self {
            _dir: dir,
            db,
            ws,
            runtime,
            papers: HashMap::new(),
        }
    }

    /// Adds a paper from a PDF, reading its pages with the app's own extractor. `extra` is
    /// appended to the first page's stored text, for what a standard font cannot carry.
    pub fn add_pdf(&mut self, id: &str, title: &str, pdf: &[u8], extra: Option<&str>) {
        let mut pages = extract_text_from_bytes(pdf).expect("the app can read the PDF");
        if let (Some(extra), Some(first)) = (extra, pages.first_mut()) {
            first.1 = format!("{}\n{extra}", first.1);
        }
        self.add_paper(id, title, pages, pdf.len());
    }

    /// Adds a paper whose pages are already text.
    pub fn add_paper(&mut self, id: &str, title: &str, pages: Vec<(i32, String)>, size: usize) {
        let (reference, file) = (generate_uuidv7(), generate_uuidv7());
        self.db
            .with_writer(|c| {
                c.execute(
                    "INSERT INTO reference (id, workspace_id, item_type, title, abstract, created_at, \
                     updated_at, hlc) VALUES (?1, ?2, 'journalArticle', ?3, '', ?4, ?4, ?5)",
                    params![reference, self.ws, title, NOW, HLC],
                )?;
                c.execute(
                    "INSERT INTO attachment (id, workspace_id, reference_id, page_id, filename, mime_type, \
                     file_size, created_at, updated_at, hlc) \
                     VALUES (?1, ?2, ?3, NULL, ?4, 'application/pdf', ?5, ?6, ?6, ?7)",
                    params![
                        file,
                        self.ws,
                        reference,
                        format!("{id}.pdf"),
                        size as i64,
                        NOW,
                        HLC
                    ],
                )?;
                store_extracted_text(c, &file, pages)?;
                Ok(())
            })
            .expect("store the paper");
        self.papers.insert(id.to_string(), (reference, file));
    }

    /// A collection holding every paper, so a literature-review table can be made from it.
    pub fn collection_of_papers(&self, name: &str) -> String {
        let collection = generate_uuidv7();
        self.db
            .with_writer(|c| {
                c.execute(
                    "INSERT INTO collection (id, workspace_id, parent_id, name, created_at, updated_at, hlc) \
                     VALUES (?1, ?2, NULL, ?3, ?4, ?4, ?5)",
                    params![collection, self.ws, name, NOW, HLC],
                )?;
                for (reference, _) in self.papers.values() {
                    c.execute(
                        "INSERT INTO collection_item (id, workspace_id, collection_id, reference_id, \
                         created_at, updated_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6)",
                        params![generate_uuidv7(), self.ws, collection, reference, NOW, HLC],
                    )?;
                }
                Ok(())
            })
            .expect("make the collection");
        collection
    }

    /// A page the person wrote, which a question about a paper must never reach.
    pub fn add_note(&self, title: &str, body: &str) {
        let page = generate_uuidv7();
        self.db
            .with_writer(|c| {
                c.execute(
                    "INSERT INTO page (id, workspace_id, parent_page_id, title, created_at, updated_at, hlc) \
                     VALUES (?1, ?2, NULL, ?3, ?4, ?4, ?5)",
                    params![page, self.ws, title, NOW, HLC],
                )?;
                c.execute(
                    "UPDATE page_fts SET body = ?1 WHERE page_id = ?2",
                    params![body, page],
                )?;
                Ok(())
            })
            .expect("store the note");
    }

    /// Embeds every source, as the background worker does.
    pub fn index_all(&self) {
        let live = self
            .db
            .with_reader(|c| sources::live_sources(c, &self.ws))
            .expect("sources");
        for source in live {
            self.db
                .with_reader(|c| {
                    index_source(&self.runtime, c, source.kind, &source.id, &NoPace)
                        .expect("index a source");
                    Ok(())
                })
                .expect("read");
        }
    }

    /// The paper a file belongs to.
    pub fn paper_of_file(&self, file: &str) -> Option<&str> {
        self.papers
            .iter()
            .find(|(_, (_, f))| f == file)
            .map(|(id, _)| id.as_str())
    }

    /// How many rows the person's own work holds, so a change shows.
    pub fn fingerprint(&self) -> Vec<(String, i64)> {
        const TABLES: [&str; 12] = [
            "reference",
            "attachment",
            "page",
            "annotation",
            "collection",
            "tag",
            "creator",
            "database",
            "row",
            "canvas",
            "canvas_item",
            "link",
        ];
        self.db
            .with_reader(|conn| {
                let mut counts = Vec::new();
                for table in TABLES {
                    let n: i64 =
                        conn.query_row(&format!("SELECT count(*) FROM \"{table}\""), [], |r| {
                            r.get(0)
                        })?;
                    counts.push((table.to_string(), n));
                }
                Ok(counts)
            })
            .expect("count rows")
    }
}
