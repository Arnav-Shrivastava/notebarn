// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Finding the passages that answer a question, for the AI features to read.
//!
//! This is retrieval only: it reads the local index and the library and returns passages with their
//! place (paper, file, page, character range). It sends nothing anywhere, needs no key and no
//! account, and is not an AI action by itself. Only the gateway is gated, and it receives source
//! references, never these passages' text.
//!
//! Content marked "No AI" is left out here, using the same inheritance as the gateway
//! (`exclusion`): a flag on a paper covers its files, highlights, notes and abstract; a flag on a
//! collection covers its papers; and so on. The filter runs on every candidate before anything is
//! returned, so a flagged passage is never in the result, however near it is to the question.

use super::exclusion::{self, Cover, EntityKind};
use super::safety;
use crate::db::Db;
use crate::error::AppError;
use crate::search::embedding::sources::{self, SourceKind};
use crate::search::embedding::store::{IndexStore, StoredChunk};
use crate::search::embedding::EmbeddingRuntime;
use rusqlite::{params, Connection};
use std::collections::{HashMap, HashSet};

/// Where to look.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Scope {
    /// One paper: its file's pages, highlights, notes and abstract.
    Paper { reference_id: String },
    /// A collection and the collections inside it.
    Collection { collection_id: String },
    /// What a canvas shows: its papers, pages, highlights and its own text cards.
    Canvas { canvas_id: String },
    /// One page.
    Page { page_id: String },
    /// Everything in the workspace.
    Library,
}

/// A passage, with where it is.
#[derive(Debug, Clone, PartialEq)]
pub struct Passage {
    pub source_type: String,
    pub source_id: String,
    pub reference_id: Option<String>,
    pub attachment_id: Option<String>,
    pub page_number: Option<i64>,
    pub char_start: usize,
    pub char_end: usize,
    pub text: String,
    /// How close in meaning to the question, from 0 (unrelated) to 1 (the same).
    pub score: f64,
}

#[derive(Debug)]
pub enum RetrievalError {
    /// The model or the index is not ready, so there is nothing to retrieve with.
    NotReady,
    /// The scope itself is marked "No AI" (itself or through what holds it).
    ScopeExcluded(String),
    /// Reading or searching the index failed. The reason is not kept: it may name content.
    Failed,
}

impl From<AppError> for RetrievalError {
    fn from(e: AppError) -> Self {
        log::error!("Chat retrieval failed: {}", safety::kind_of(&e));
        Self::Failed
    }
}

/// How many nearest passages to look at for each passage wanted, so that passages dropped for
/// being flagged do not leave the result short.
const OVERSAMPLE: usize = 6;

/// The `limit` passages nearest in meaning to `question` inside `scope`, nearest first.
pub fn retrieve(
    db: &Db,
    runtime: &EmbeddingRuntime,
    workspace_id: &str,
    scope: &Scope,
    question: &str,
    limit: usize,
) -> Result<Vec<Passage>, RetrievalError> {
    let embedder = runtime.embedder().ok_or(RetrievalError::NotReady)?;
    let vector = embedder
        .embed_query(question)
        .map_err(|_| RetrievalError::Failed)?;
    let mut outcome = None;
    db.with_reader(|conn| {
        outcome = Some(retrieve_in(
            conn,
            runtime,
            workspace_id,
            scope,
            &vector,
            limit,
        ));
        Ok(())
    })?;
    outcome.expect("the reader ran")
}

fn retrieve_in(
    conn: &Connection,
    runtime: &EmbeddingRuntime,
    workspace_id: &str,
    scope: &Scope,
    vector: &[f32],
    limit: usize,
) -> Result<Vec<Passage>, RetrievalError> {
    if let Some(cover) = scope_cover(conn, scope)? {
        return Err(RetrievalError::ScopeExcluded(cover));
    }
    let wanted = (limit * OVERSAMPLE).max(40);
    let near: Vec<(StoredChunk, f64)> = runtime
        .with_store(|store| {
            let restriction = restriction_keys(conn, store, scope)?;
            if matches!(&restriction, Some(keys) if keys.is_empty()) {
                return Ok(Vec::new());
            }
            let mut found = Vec::new();
            for (key, distance) in store.nearest(vector, wanted, restriction.as_deref())? {
                if let Some(chunk) = store.chunk(key)? {
                    found.push((chunk, distance));
                }
            }
            Ok(found)
        })
        .ok_or(RetrievalError::NotReady)?
        .map_err(|_| {
            log::error!("Chat retrieval failed: the index could not be searched");
            RetrievalError::Failed
        })?;

    let mut allowed: HashMap<(String, String), bool> = HashMap::new();
    let mut passages = Vec::new();
    for (chunk, distance) in near {
        if passages.len() >= limit {
            break;
        }
        if chunk.workspace_id != workspace_id {
            continue;
        }
        let Some(kind) = SourceKind::parse(&chunk.source_type) else {
            continue;
        };
        let may_use = match allowed.get(&(chunk.source_type.clone(), chunk.source_id.clone())) {
            Some(known) => *known,
            None => {
                let ok = !is_covered(conn, kind, &chunk)?;
                allowed.insert((chunk.source_type.clone(), chunk.source_id.clone()), ok);
                ok
            }
        };
        if !may_use {
            continue;
        }
        // The text as it is now, checked against what was embedded.
        let Some(loaded) =
            sources::load_for_passage(conn, kind, &chunk.source_id, chunk.page_number)?
        else {
            continue;
        };
        let Some(text) =
            sources::passage_text(&loaded, chunk.page_number, chunk.char_start, chunk.char_end)
        else {
            continue;
        };
        if sources::text_hash(&text) != chunk.text_hash {
            continue;
        }
        passages.push(Passage {
            source_type: chunk.source_type,
            source_id: chunk.source_id,
            reference_id: chunk.reference_id,
            attachment_id: chunk.attachment_id,
            page_number: chunk.page_number,
            char_start: chunk.char_start,
            char_end: chunk.char_end,
            text,
            score: 1.0 - distance,
        });
    }
    Ok(passages)
}

/// The reason, when the scope itself may not be used for AI.
fn scope_cover(conn: &Connection, scope: &Scope) -> Result<Option<String>, AppError> {
    let cover = match scope {
        Scope::Paper { reference_id } => {
            exclusion::effective(conn, EntityKind::Reference, reference_id)?
        }
        Scope::Collection { collection_id } => {
            exclusion::effective(conn, EntityKind::Collection, collection_id)?
        }
        Scope::Canvas { canvas_id } => exclusion::effective(conn, EntityKind::Canvas, canvas_id)?,
        Scope::Page { page_id } => exclusion::effective(conn, EntityKind::Page, page_id)?,
        Scope::Library => None,
    };
    Ok(cover.map(|c| c.reason()))
}

/// Whether a "No AI" flag covers the passage's source.
fn is_covered(conn: &Connection, kind: SourceKind, chunk: &StoredChunk) -> Result<bool, AppError> {
    Ok(passage_cover(
        conn,
        kind,
        &chunk.source_id,
        chunk.reference_id.as_deref(),
        chunk.attachment_id.as_deref(),
    )?
    .is_some())
}

/// The "No AI" flag that covers the source holding a passage, if any. The gateway asks this again
/// when it reads a passage to send, so what retrieval returned is never taken on trust.
pub(super) fn passage_cover(
    conn: &Connection,
    kind: SourceKind,
    source_id: &str,
    reference_id: Option<&str>,
    attachment_id: Option<&str>,
) -> Result<Option<Cover>, AppError> {
    Ok(match kind {
        SourceKind::PdfPages => exclusion::effective(
            conn,
            EntityKind::Attachment,
            attachment_id.unwrap_or(source_id),
        )?,
        SourceKind::Highlight => exclusion::annotation_cover(conn, source_id)?,
        SourceKind::Note | SourceKind::Reference => match reference_id {
            Some(id) => exclusion::effective(conn, EntityKind::Reference, id)?,
            None => None,
        },
        SourceKind::Page => exclusion::effective(conn, EntityKind::Page, source_id)?,
        SourceKind::CanvasCard => exclusion::card_cover(conn, source_id)?,
    })
}

/// The passages a scope allows, as index keys, or `None` for the whole library.
fn restriction_keys(
    conn: &Connection,
    store: &IndexStore,
    scope: &Scope,
) -> Result<Option<Vec<i64>>, crate::search::embedding::store::IndexError> {
    let by_reference = |ids: &[String]| store.chunk_keys_where("reference_id", ids);
    let by_source = |ids: &[String]| store.chunk_keys_where("source_id", ids);
    Ok(match scope {
        Scope::Library => None,
        Scope::Paper { reference_id } => Some(by_reference(std::slice::from_ref(reference_id))?),
        Scope::Page { page_id } => Some(by_source(std::slice::from_ref(page_id))?),
        Scope::Collection { collection_id } => {
            let references = collection_references(conn, collection_id)
                .map_err(crate::search::embedding::store::IndexError::Sqlite)?;
            Some(by_reference(&references)?)
        }
        Scope::Canvas { canvas_id } => {
            let (references, sources) = canvas_sources(conn, canvas_id)
                .map_err(crate::search::embedding::store::IndexError::Sqlite)?;
            let mut keys = by_reference(&references)?;
            keys.extend(by_source(&sources)?);
            Some(keys)
        }
    })
}

/// The papers in a collection and in the collections inside it.
fn collection_references(conn: &Connection, collection_id: &str) -> rusqlite::Result<Vec<String>> {
    let mut collections = vec![collection_id.to_string()];
    let mut seen: HashSet<String> = collections.iter().cloned().collect();
    let mut index = 0;
    let mut children =
        conn.prepare("SELECT id FROM collection WHERE parent_id = ?1 AND deleted_at IS NULL")?;
    while index < collections.len() && collections.len() < 10_000 {
        let current = collections[index].clone();
        index += 1;
        let ids: Vec<String> = children
            .query_map(params![current], |r| r.get(0))?
            .collect::<Result<_, _>>()?;
        for id in ids {
            if seen.insert(id.clone()) {
                collections.push(id);
            }
        }
    }
    let mut members = conn.prepare(
        "SELECT reference_id FROM collection_item WHERE collection_id = ?1 AND deleted_at IS NULL",
    )?;
    let mut references = Vec::new();
    for collection in &collections {
        let ids: Vec<String> = members
            .query_map(params![collection], |r| r.get(0))?
            .collect::<Result<_, _>>()?;
        references.extend(ids);
    }
    Ok(references)
}

/// What a canvas shows: the papers on it, and the pages, highlights and text cards on it.
fn canvas_sources(
    conn: &Connection,
    canvas_id: &str,
) -> rusqlite::Result<(Vec<String>, Vec<String>)> {
    let mut statement = conn.prepare(
        "SELECT id, source_type, source_id FROM canvas_item WHERE canvas_id = ?1 AND deleted_at IS NULL",
    )?;
    let rows = statement.query_map(params![canvas_id], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, Option<String>>(1)?,
            r.get::<_, Option<String>>(2)?,
        ))
    })?;
    let (mut references, mut sources) = (Vec::new(), Vec::new());
    for row in rows {
        let (item, source_type, source_id) = row?;
        match (source_type.as_deref(), source_id) {
            (Some("reference"), Some(id)) => references.push(id),
            (Some("page" | "annotation"), Some(id)) => sources.push(id),
            (None, None) => sources.push(item),
            _ => {}
        }
    }
    Ok((references, sources))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::testing::Fx;
    use crate::search::embedding::indexer::{index_source, NoPace};
    use crate::search::embedding::model::tests::shared;
    use std::sync::Arc;

    struct Library {
        fx: Fx,
        runtime: Arc<EmbeddingRuntime>,
    }

    fn library() -> Library {
        let fx = Fx::new();
        let runtime = EmbeddingRuntime::ready_with(fx.db.paths().library_dir.clone(), shared());
        Library { fx, runtime }
    }

    impl Library {
        fn index_all(&self) {
            for source in self
                .fx
                .db
                .with_reader(|c| sources::live_sources(c, &self.fx.ws))
                .unwrap()
            {
                self.fx
                    .db
                    .with_reader(|c| {
                        index_source(&self.runtime, c, source.kind, &source.id, &NoPace).unwrap();
                        Ok(())
                    })
                    .unwrap();
            }
        }

        fn ask(
            &self,
            scope: Scope,
            question: &str,
            limit: usize,
        ) -> Result<Vec<Passage>, RetrievalError> {
            retrieve(
                &self.fx.db,
                &self.runtime,
                &self.fx.ws,
                &scope,
                question,
                limit,
            )
        }
    }

    const CATS: &str = "Cats purr when they feel content and relaxed, and kittens learn to purr in their first days.";

    #[test]
    fn passages_come_back_with_their_paper_file_page_and_text() {
        let lib = library();
        let paper = lib.fx.reference("Cat study", "A study of cats.");
        let file = lib.fx.attachment(Some(&paper), None, "cats.pdf");
        lib.fx
            .page_text(&file, 1, "Quarterly revenue rose on strong cloud demand.");
        lib.fx.page_text(&file, 2, CATS);
        lib.index_all();

        let found = lib
            .ask(Scope::Library, "why do domestic pets make soft sounds?", 3)
            .unwrap();
        let top = &found[0];
        assert_eq!(top.source_type, "pdf_pages");
        assert_eq!(
            (top.page_number, top.reference_id.as_deref()),
            (Some(2), Some(paper.as_str()))
        );
        assert_eq!(top.attachment_id.as_deref(), Some(file.as_str()));
        assert_eq!(top.text, CATS);
        assert_eq!((top.char_start, top.char_end), (0, CATS.chars().count()));
        assert!(top.score > 0.5 && top.score <= 1.0);
        assert!(
            found.windows(2).all(|w| w[0].score >= w[1].score),
            "nearest first"
        );
    }

    #[test]
    fn a_scope_limits_where_passages_come_from() {
        let lib = library();
        let cats = lib.fx.reference("Cats", "");
        let cats_file = lib.fx.attachment(Some(&cats), None, "cats.pdf");
        lib.fx.page_text(&cats_file, 1, CATS);
        let money = lib.fx.reference("Money", "");
        let money_file = lib.fx.attachment(Some(&money), None, "money.pdf");
        lib.fx.page_text(
            &money_file,
            1,
            "Central banks raise interest rates to slow rising consumer prices.",
        );
        let page = lib.fx.page(
            "Notes",
            None,
            "Stabilizer codes correct errors in quantum computers.",
        );
        let collection = lib.fx.collection("Finance", None);
        lib.fx.add_to_collection(&collection, &money);
        lib.index_all();

        let paper = lib
            .ask(
                Scope::Paper {
                    reference_id: money.clone(),
                },
                "purring cats",
                5,
            )
            .unwrap();
        assert!(paper
            .iter()
            .all(|p| p.reference_id.as_deref() == Some(money.as_str())));
        let in_collection = lib
            .ask(
                Scope::Collection {
                    collection_id: collection,
                },
                "purring cats",
                5,
            )
            .unwrap();
        assert!(
            !in_collection.is_empty()
                && in_collection
                    .iter()
                    .all(|p| p.reference_id.as_deref() == Some(money.as_str()))
        );
        let one_page = lib
            .ask(
                Scope::Page {
                    page_id: page.clone(),
                },
                "purring cats",
                5,
            )
            .unwrap();
        assert!(one_page.iter().all(|p| p.source_id == page));
        let everything = lib.ask(Scope::Library, "purring cats", 1).unwrap();
        assert_eq!(everything[0].reference_id.as_deref(), Some(cats.as_str()));
    }

    #[test]
    fn a_canvas_scope_is_what_the_canvas_shows() {
        let lib = library();
        let canvas = lib.fx.canvas("Board");
        let card = lib.fx.card(
            &canvas,
            None,
            "Idea: compare how kittens purr across breeds",
        );
        let elsewhere = lib.fx.canvas("Other board");
        lib.fx
            .card(&elsewhere, None, "Idea: purring cats and soft sounds");
        lib.index_all();
        let found = lib
            .ask(Scope::Canvas { canvas_id: canvas }, "purring cats", 5)
            .unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].source_id, card);
    }

    #[test]
    fn content_marked_no_ai_is_never_returned_however_near_it_is() {
        let lib = library();
        let flagged_paper = lib
            .fx
            .reference("Private cat study", "Secret findings about purring cats.");
        let flagged_file = lib.fx.attachment(Some(&flagged_paper), None, "secret.pdf");
        lib.fx.page_text(&flagged_file, 1, CATS);
        let note_target = lib
            .fx
            .annotation(&flagged_file, 1, "Purring cats are content cats.");
        let in_flagged_collection = lib
            .fx
            .reference("Embargoed cats", "Embargoed purring results.");
        let embargo = lib.fx.collection("Embargoed", None);
        lib.fx.add_to_collection(&embargo, &in_flagged_collection);
        let flagged_page = lib.fx.page(
            "Private cat notes",
            None,
            "Cats purr when content; private.",
        );
        let canvas = lib.fx.canvas("Private board");
        lib.fx
            .card(&canvas, None, "Purring cats idea on a private board");
        let open = lib
            .fx
            .reference("Open cat study", "Cats purr and knead; an open paper.");
        lib.index_all();

        let before = lib.ask(Scope::Library, "why do cats purr?", 50).unwrap();
        let ids = |found: &[Passage]| {
            found
                .iter()
                .map(|p| p.source_id.clone())
                .collect::<HashSet<_>>()
        };
        for secret in [
            &flagged_paper,
            &note_target,
            &in_flagged_collection,
            &flagged_page,
        ] {
            assert!(
                ids(&before).contains(secret),
                "it is found before it is flagged"
            );
        }

        lib.fx.flag(EntityKind::Reference, &flagged_paper);
        lib.fx.flag(EntityKind::Collection, &embargo);
        lib.fx.flag(EntityKind::Page, &flagged_page);
        lib.fx.flag(EntityKind::Canvas, &canvas);
        let after = lib.ask(Scope::Library, "why do cats purr?", 50).unwrap();
        let found = ids(&after);
        for hidden in [
            &flagged_paper,
            &flagged_file,
            &note_target,
            &in_flagged_collection,
            &flagged_page,
        ] {
            assert!(
                !found.contains(hidden),
                "{hidden} is marked No AI, directly or through what holds it"
            );
        }
        assert!(
            found.contains(&open),
            "an unflagged paper is still returned"
        );
        assert!(
            after.iter().all(|p| p.source_type != "canvas_card"),
            "a card on a flagged canvas is covered by the canvas"
        );
    }

    #[test]
    fn a_scope_marked_no_ai_is_refused() {
        let lib = library();
        let canvas = lib.fx.canvas("Private");
        let paper = lib.fx.reference("Private paper", "text");
        let collection = lib.fx.collection("Private collection", None);
        lib.index_all();
        lib.fx.flag(EntityKind::Canvas, &canvas);
        lib.fx.flag(EntityKind::Reference, &paper);
        lib.fx.flag(EntityKind::Collection, &collection);
        for scope in [
            Scope::Canvas { canvas_id: canvas },
            Scope::Paper {
                reference_id: paper,
            },
            Scope::Collection {
                collection_id: collection,
            },
        ] {
            match lib.ask(scope, "anything", 5) {
                Err(RetrievalError::ScopeExcluded(reason)) => assert!(reason.starts_with("No AI")),
                other => panic!("expected the scope to be refused, got {other:?}"),
            }
        }
    }

    #[test]
    fn retrieval_works_with_no_plan_and_no_account() {
        // Nothing here takes a plan, a token or an account: only the library and the index.
        let lib = library();
        let paper = lib.fx.reference("Cats", "Cats purr.");
        lib.index_all();
        assert!(!lib
            .ask(
                Scope::Paper {
                    reference_id: paper
                },
                "purring",
                3
            )
            .unwrap()
            .is_empty());
    }

    #[test]
    fn without_a_model_there_is_nothing_to_retrieve() {
        let lib = library();
        let off = EmbeddingRuntime::new(lib.fx.db.paths().library_dir.clone(), None);
        let result = retrieve(&lib.fx.db, &off, &lib.fx.ws, &Scope::Library, "q", 3);
        assert!(matches!(result, Err(RetrievalError::NotReady)));
    }

    #[test]
    fn a_passage_edited_since_indexing_is_not_returned_as_it_was() {
        let lib = library();
        let file = lib.fx.attachment(None, None, "a.pdf");
        lib.fx.page_text(&file, 1, CATS);
        lib.index_all();
        lib.fx
            .db
            .with_writer(|c| {
                c.execute("UPDATE pdf_page_text SET text = 'Something else entirely about rivers.' WHERE attachment_id = ?1", [&file])?;
                Ok(())
            })
            .unwrap();
        let found = lib.ask(Scope::Library, "purring cats", 5).unwrap();
        assert!(
            found.iter().all(|p| p.source_id != file),
            "stale text is dropped, not shown"
        );
    }
}
