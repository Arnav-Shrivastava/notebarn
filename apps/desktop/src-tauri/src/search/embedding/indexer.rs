// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Keeping the search-by-meaning index in step with the library.
//!
//! The index is never edited by the code that changes a page or a note. Instead the worker looks,
//! now and then, for sources whose last-changed time differs from what the index recorded, and
//! queues one `embed_source` job for each (one job per source, so typing in a page keeps pushing
//! its job back until the page has been quiet for a few seconds). A source's job cuts its text
//! into passages, keeps the passages whose hash is unchanged, and embeds only the new ones.
//!
//! At start the same look compares content hashes too, which repairs drift that timestamps cannot
//! show (a restore, a file edited by hand, a crash between steps).

use super::chunker::{chunk_text, ChunkSettings};
use super::runtime::EmbeddingRuntime;
use super::sources::{self, LoadedSource, SourceKind};
use super::store::{IndexError, NewChunk, SourceState, StoredChunk};
use crate::db::Db;
use crate::error::AppError;
use crate::models::now_rfc3339;
use crate::queue::control::JobStop;
use rusqlite::{params, Connection, OptionalExtension};
use std::collections::{HashMap, HashSet};
use std::time::{Duration, Instant};

/// How a long job checks in. The worker's job context does all of this; tests use [`NoPace`].
pub trait Pace {
    /// Call between steps: waits while paused, and says when to stop.
    fn checkpoint(&self) -> Result<(), JobStop>;
    /// Rests after a step according to the speed limit.
    fn rest_after(&self, worked: Duration);
}

/// No pausing, no cancelling, no resting.
pub struct NoPace;

impl Pace for NoPace {
    fn checkpoint(&self) -> Result<(), JobStop> {
        Ok(())
    }
    fn rest_after(&self, _worked: Duration) {}
}

/// Why indexing stopped.
#[derive(Debug)]
pub enum IndexJobError {
    Stopped(JobStop),
    /// Search by meaning is not available (no model, or no index).
    NotReady,
    Failed(String),
}

impl From<AppError> for IndexJobError {
    fn from(e: AppError) -> Self {
        Self::Failed(e.to_string())
    }
}

impl From<IndexError> for IndexJobError {
    fn from(e: IndexError) -> Self {
        Self::Failed(e.to_string())
    }
}

impl From<JobStop> for IndexJobError {
    fn from(stop: JobStop) -> Self {
        Self::Stopped(stop)
    }
}

/// What one source's job did.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct IndexReport {
    /// Passages that were read by the model.
    pub embedded: usize,
    /// Passages that were already in the index and unchanged.
    pub kept: usize,
    /// Passages that were removed.
    pub removed: usize,
}

type ChunkKey = (Option<i64>, usize, usize, String);

fn key_of_stored(chunk: &StoredChunk) -> ChunkKey {
    (
        chunk.page_number,
        chunk.char_start,
        chunk.char_end,
        chunk.text_hash.clone(),
    )
}

/// The passages a source's text is cut into, each with its text.
fn passages(kind: SourceKind, id: &str, loaded: &LoadedSource) -> Vec<(NewChunk, String)> {
    let mut out = Vec::new();
    for piece in &loaded.pieces {
        for chunk in chunk_text(&piece.text, ChunkSettings::default()) {
            out.push((
                NewChunk {
                    workspace_id: loaded.workspace_id.clone(),
                    source_type: kind.as_str().to_string(),
                    source_id: id.to_string(),
                    reference_id: loaded.reference_id.clone(),
                    attachment_id: loaded.attachment_id.clone(),
                    page_number: piece.page_number,
                    char_start: chunk.char_start,
                    char_end: chunk.char_end,
                    text_hash: sources::text_hash(&chunk.text),
                },
                chunk.text,
            ));
        }
    }
    out
}

/// Brings one source's passages up to date: removes what is gone, keeps what is unchanged and
/// embeds only what is new. A source that no longer exists loses all its passages.
pub fn index_source(
    runtime: &EmbeddingRuntime,
    conn: &Connection,
    kind: SourceKind,
    id: &str,
    pace: &dyn Pace,
) -> Result<IndexReport, IndexJobError> {
    let embedder = runtime.embedder().ok_or(IndexJobError::NotReady)?;
    let store = |f: &mut dyn FnMut(&mut super::store::IndexStore) -> Result<(), IndexError>| {
        runtime
            .with_store(|s| f(s))
            .ok_or(IndexJobError::NotReady)?
            .map_err(IndexJobError::from)
    };
    let kind_name = kind.as_str();

    let Some(loaded) = sources::load(conn, kind, id)? else {
        let mut removed = 0;
        store(&mut |s| {
            removed = s.chunks_of(kind_name, id)?.len();
            s.remove_source(kind_name, id)
        })?;
        return Ok(IndexReport {
            removed,
            ..IndexReport::default()
        });
    };

    let hash = loaded.content_hash();
    let new_state = SourceState {
        source_updated_at: loaded.updated_at.clone(),
        source_hash: hash.clone(),
        chunk_count: 0,
    };
    let mut known_state = None;
    store(&mut |s| {
        known_state = s.source_state(kind_name, id)?;
        Ok(())
    })?;
    let wanted = passages(kind, id, &loaded);
    if let Some(state) = &known_state {
        if state.source_hash == hash {
            // The words are the same; only the time moved. Remember it so it is not looked at again.
            if state.source_updated_at != new_state.source_updated_at {
                let count = wanted.len();
                store(&mut |s| {
                    s.set_source_state(&loaded.workspace_id, kind_name, id, &new_state, count)
                })?;
            }
            return Ok(IndexReport {
                kept: wanted.len(),
                ..IndexReport::default()
            });
        }
    }

    let mut existing = Vec::new();
    store(&mut |s| {
        existing = s.chunks_of(kind_name, id)?;
        Ok(())
    })?;
    let existing_by_key: HashMap<ChunkKey, i64> = existing
        .iter()
        .map(|c| (key_of_stored(c), c.chunk_key))
        .collect();
    let wanted_keys: HashSet<ChunkKey> = wanted
        .iter()
        .map(|(c, _)| (c.page_number, c.char_start, c.char_end, c.text_hash.clone()))
        .collect();
    let stale: Vec<i64> = existing
        .iter()
        .filter(|c| !wanted_keys.contains(&key_of_stored(c)))
        .map(|c| c.chunk_key)
        .collect();
    let missing: Vec<&(NewChunk, String)> = wanted
        .iter()
        .filter(|(c, _)| {
            !existing_by_key.contains_key(&(
                c.page_number,
                c.char_start,
                c.char_end,
                c.text_hash.clone(),
            ))
        })
        .collect();

    let mut batch: Vec<(NewChunk, Vec<f32>)> = Vec::new();
    for (chunk, text) in &missing {
        pace.checkpoint()?;
        let started = Instant::now();
        let vector = embedder
            .embed_passage(text)
            .map_err(|e| IndexJobError::Failed(e.to_string()))?;
        batch.push((chunk.clone(), vector));
        if batch.len() >= 8 {
            store(&mut |s| s.insert_chunks(&batch))?;
            batch.clear();
        }
        pace.rest_after(started.elapsed());
    }
    if !batch.is_empty() {
        store(&mut |s| s.insert_chunks(&batch))?;
    }
    // Only after the new passages are in: a stop in the middle never leaves a source with none.
    let count = wanted.len();
    store(&mut |s| {
        s.delete_chunks(&stale)?;
        s.set_source_state(&loaded.workspace_id, kind_name, id, &new_state, count)
    })?;
    Ok(IndexReport {
        embedded: missing.len(),
        kept: wanted.len() - missing.len(),
        removed: stale.len(),
    })
}

/// Runs `f` on a read connection and passes its error through unchanged.
fn read<T>(
    db: &Db,
    f: impl FnOnce(&Connection) -> Result<T, IndexJobError>,
) -> Result<T, IndexJobError> {
    let mut outcome = None;
    db.with_reader(|conn| {
        outcome = Some(f(conn));
        Ok(())
    })?;
    outcome.expect("the read closure ran")
}

/// How closely to compare.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ScanMode {
    /// Compare each source's last-changed time. Cheap enough to repeat while the app is idle.
    Quick,
    /// Also compare content hashes of sources whose time matches. Reads every text, so it runs
    /// once at start.
    Thorough,
}

/// Sources that need indexing, found by comparing the library with the index. Sources that no
/// longer exist are dropped from the index on the spot.
pub fn find_stale_sources(
    runtime: &EmbeddingRuntime,
    conn: &Connection,
    workspace_id: &str,
    mode: ScanMode,
    pace: &dyn Pace,
) -> Result<Vec<(SourceKind, String)>, IndexJobError> {
    let live = sources::live_sources(conn, workspace_id)?;
    let known = runtime
        .with_store(|s| s.all_source_states(workspace_id))
        .ok_or(IndexJobError::NotReady)??;

    let actual_counts = runtime
        .with_store(|s| s.chunk_counts())
        .ok_or(IndexJobError::NotReady)??;
    let live_keys: HashSet<(String, String)> = live
        .iter()
        .map(|s| (s.kind.as_str().to_string(), s.id.clone()))
        .collect();
    let gone: Vec<(String, String)> = known
        .keys()
        .filter(|k| !live_keys.contains(*k))
        .cloned()
        .collect();
    if !gone.is_empty() {
        runtime
            .with_store(|s| {
                for (kind, id) in &gone {
                    s.remove_source(kind, id)?;
                }
                Ok(())
            })
            .ok_or(IndexJobError::NotReady)??;
    }

    let mut stale = Vec::new();
    for (position, source) in live.iter().enumerate() {
        let key = (source.kind.as_str().to_string(), source.id.clone());
        match known.get(&key) {
            None => stale.push((source.kind, source.id.clone())),
            Some(state) if state.source_updated_at != source.updated_at => {
                stale.push((source.kind, source.id.clone()))
            }
            Some(state) if mode == ScanMode::Thorough => {
                let started = Instant::now();
                let has = actual_counts.get(&key).copied().unwrap_or(0);
                let changed = has != state.chunk_count
                    || sources::load(conn, source.kind, &source.id)?
                        .is_none_or(|l| l.content_hash() != state.source_hash);
                if changed {
                    stale.push((source.kind, source.id.clone()));
                }
                if position % 50 == 0 {
                    pace.checkpoint()?;
                    pace.rest_after(started.elapsed());
                }
            }
            Some(_) => {}
        }
    }
    Ok(stale)
}

/// How long a changed source's job waits for further changes before it runs.
pub const SETTLE_SECONDS: i64 = 5;

/// Queues an `embed_source` job for a source. When one is already waiting, its wait starts over,
/// so a page that is being typed in is indexed once it has been quiet for a few seconds.
pub fn enqueue_embed_source(
    conn: &Connection,
    workspace_id: &str,
    kind: SourceKind,
    source_id: &str,
) -> Result<(), AppError> {
    let now = now_rfc3339();
    let updated = conn.execute(
        "UPDATE background_job SET updated_at = ?1 \
         WHERE job_type = 'embed_source' AND entity_id = ?2 AND status = 'queued' \
           AND payload_json = ?3",
        params![now, source_id, payload_for(kind)],
    )?;
    if updated == 0 {
        crate::queue::background::enqueue_pdf_job(
            conn,
            workspace_id,
            "embed_source",
            source_id,
            0,
            &payload_for(kind),
        )?;
    }
    Ok(())
}

pub fn payload_for(kind: SourceKind) -> String {
    format!("{{\"kind\":\"{}\"}}", kind.as_str())
}

pub fn kind_from_payload(payload_json: &str) -> Option<SourceKind> {
    serde_json::from_str::<serde_json::Value>(payload_json)
        .ok()?
        .get("kind")?
        .as_str()
        .and_then(SourceKind::parse)
}

/// Queues a rebuild of the whole index, or returns the one already queued or running. It runs
/// before ordinary indexing jobs.
pub fn enqueue_rebuild(conn: &Connection, workspace_id: &str) -> Result<String, AppError> {
    let existing: Option<String> = conn
        .query_row(
            "SELECT id FROM background_job WHERE job_type = 'embed_rebuild'              AND status IN ('queued', 'running') LIMIT 1",
            [],
            |r| r.get(0),
        )
        .optional()?;
    if let Some(id) = existing {
        return Ok(id);
    }
    Ok(crate::queue::background::enqueue_pdf_job(
        conn,
        workspace_id,
        "embed_rebuild",
        "all",
        5,
        "{}",
    )?
    .id)
}

/// Whether a rebuild is queued or running (the scan leaves the work to it).
fn rebuild_in_progress(conn: &Connection) -> Result<bool, AppError> {
    Ok(conn.query_row(
        "SELECT count(*) FROM background_job WHERE job_type = 'embed_rebuild' \
         AND status IN ('queued', 'running')",
        [],
        |r| r.get::<_, i64>(0),
    )? > 0)
}

/// Looks for sources that changed since they were indexed and queues a job for each. Returns how
/// many were queued. Does nothing while search by meaning is not ready or a rebuild is running.
pub fn queue_changed_sources(
    db: &Db,
    runtime: &EmbeddingRuntime,
    mode: ScanMode,
    pace: &dyn Pace,
) -> Result<usize, IndexJobError> {
    if !runtime.is_ready() {
        return Ok(0);
    }
    let workspaces: Vec<String> = db.with_reader(|conn| {
        let mut statement = conn.prepare("SELECT id FROM workspace WHERE deleted_at IS NULL")?;
        let ids = statement
            .query_map([], |r| r.get(0))?
            .collect::<Result<_, _>>()?;
        Ok(ids)
    })?;
    if db.with_reader(rebuild_in_progress)? {
        return Ok(0);
    }
    let mut queued = 0;
    for workspace_id in workspaces {
        let stale = read(db, |conn| {
            find_stale_sources(runtime, conn, &workspace_id, mode, pace)
        });
        let stale = match stale {
            Ok(stale) => stale,
            Err(IndexJobError::Stopped(_)) => return Ok(queued),
            Err(e) => return Err(e),
        };
        if stale.is_empty() {
            continue;
        }
        db.with_writer(|conn| {
            for (kind, id) in &stale {
                enqueue_embed_source(conn, &workspace_id, *kind, id)?;
            }
            Ok(())
        })?;
        queued += stale.len();
    }
    Ok(queued)
}

/// Rebuilds the whole index: empties it, then indexes every source of every workspace, reporting
/// progress through `report` and stopping at the next passage when `pace.checkpoint` says so.
/// Stopping leaves a partly built index; the worker's looking-for-changes finishes it.
pub fn rebuild_all(
    db: &Db,
    runtime: &EmbeddingRuntime,
    pace: &dyn Pace,
    report: &dyn Fn(f64),
) -> Result<IndexReport, IndexJobError> {
    runtime
        .with_store(|s| s.reset())
        .ok_or(IndexJobError::NotReady)??;
    let mut all: Vec<(SourceKind, String)> = Vec::new();
    db.with_reader(|conn| {
        let mut statement = conn.prepare("SELECT id FROM workspace WHERE deleted_at IS NULL")?;
        let workspaces: Vec<String> = statement
            .query_map([], |r| r.get(0))?
            .collect::<Result<_, _>>()?;
        for ws in workspaces {
            for source in sources::live_sources(conn, &ws)? {
                all.push((source.kind, source.id));
            }
        }
        Ok(())
    })?;
    let total = all.len().max(1);
    let mut sum = IndexReport::default();
    for (position, (kind, id)) in all.iter().enumerate() {
        pace.checkpoint()?;
        report(position as f64 / total as f64);
        let one = read(db, |conn| index_source(runtime, conn, *kind, id, pace))?;
        sum.embedded += one.embedded;
        sum.kept += one.kept;
        sum.removed += one.removed;
    }
    Ok(sum)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::testing::Fx;
    use crate::search::embedding::model::tests::shared;
    use std::sync::{Arc, Mutex};

    const LATER: &str = "2026-12-02T00:00:00.000Z";

    struct Setup {
        fx: Fx,
        runtime: Arc<EmbeddingRuntime>,
    }

    fn setup() -> Setup {
        let fx = Fx::new();
        let runtime = EmbeddingRuntime::ready_with(fx.db.paths().library_dir.clone(), shared());
        Setup { fx, runtime }
    }

    impl Setup {
        fn index(&self, kind: SourceKind, id: &str) -> IndexReport {
            self.fx
                .db
                .with_reader(|c| {
                    Ok(index_source(&self.runtime, c, kind, id, &NoPace).expect("indexed"))
                })
                .unwrap()
        }

        fn chunks(&self, kind: SourceKind, id: &str) -> Vec<StoredChunk> {
            self.runtime
                .with_store(|s| s.chunks_of(kind.as_str(), id))
                .unwrap()
                .unwrap()
        }

        fn change_page_text(&self, attachment: &str, page: i64, text: &str) {
            self.fx
                .db
                .with_writer(|c| {
                    c.execute(
                        "UPDATE pdf_page_text SET text = ?1, updated_at = ?2 \
                         WHERE attachment_id = ?3 AND page_number = ?4",
                        params![text, LATER, attachment, page],
                    )?;
                    Ok(())
                })
                .unwrap();
        }

        fn sql(&self, sql: &str, args: &[&dyn rusqlite::ToSql]) {
            self.fx
                .db
                .with_writer(|c| {
                    c.execute(sql, args)?;
                    Ok(())
                })
                .unwrap();
        }
    }

    fn words(n: usize, topic: &str) -> String {
        (0..n)
            .map(|i| format!("{topic}{}", i % 40))
            .collect::<Vec<_>>()
            .join(" ")
    }

    #[test]
    fn a_pdf_is_indexed_page_by_page_with_offsets_that_map_back_to_the_page() {
        let t = setup();
        let reference = t.fx.reference("Quantum paper", "");
        let file = t.fx.attachment(Some(&reference), None, "q.pdf");
        let long_page = words(500, "alpha");
        t.fx.page_text(&file, 1, "A short first page about stabilizer codes.");
        t.fx.page_text(&file, 2, &long_page);
        t.fx.page_text(&file, 3, "   ");

        let report = t.index(SourceKind::PdfPages, &file);
        let chunks = t.chunks(SourceKind::PdfPages, &file);
        assert_eq!(report.embedded, chunks.len());
        assert!(
            chunks.len() >= 4,
            "page 2 is long enough for several passages"
        );
        assert!(chunks
            .iter()
            .all(|c| c.page_number.is_some_and(|p| p == 1 || p == 2)));
        assert!(chunks
            .iter()
            .all(|c| c.attachment_id.as_deref() == Some(file.as_str())));
        assert!(chunks
            .iter()
            .all(|c| c.reference_id.as_deref() == Some(reference.as_str())));

        let loaded =
            t.fx.db
                .with_reader(|c| sources::load(c, SourceKind::PdfPages, &file))
                .unwrap()
                .unwrap();
        for chunk in &chunks {
            let text =
                sources::passage_text(&loaded, chunk.page_number, chunk.char_start, chunk.char_end)
                    .expect("text");
            assert_eq!(sources::text_hash(&text), chunk.text_hash);
        }
    }

    #[test]
    fn changing_one_page_reads_only_that_page_again() {
        let t = setup();
        let file = t.fx.attachment(None, None, "p.pdf");
        for page in 1..=4 {
            t.fx.page_text(
                &file,
                page,
                &format!("Page {page} discusses topic number {page} at length."),
            );
        }
        let first = t.index(SourceKind::PdfPages, &file);
        assert_eq!(first.embedded, 4);

        t.change_page_text(
            &file,
            3,
            "Page 3 now discusses something else entirely, with new words.",
        );
        let second = t.index(SourceKind::PdfPages, &file);
        assert_eq!(
            second,
            IndexReport {
                embedded: 1,
                kept: 3,
                removed: 1
            },
            "one page read again, three kept, the old passage of page 3 removed"
        );
        assert_eq!(t.chunks(SourceKind::PdfPages, &file).len(), 4);

        let third = t.index(SourceKind::PdfPages, &file);
        assert_eq!(
            third,
            IndexReport {
                embedded: 0,
                kept: 4,
                removed: 0
            },
            "nothing changed"
        );
    }

    #[test]
    fn every_kind_of_source_is_indexed_with_its_page_and_paper() {
        let t = setup();
        let reference = t.fx.reference("Cats", "An abstract about how cats purr.");
        let file = t.fx.attachment(Some(&reference), None, "c.pdf");
        let highlight =
            t.fx.annotation(&file, 7, "Purring is a low frequency vibration.");
        let page =
            t.fx.page("Field notes", None, "Observations about feline behaviour.");
        let canvas = t.fx.canvas("Board");
        let card =
            t.fx.card(&canvas, None, "Idea: compare purring across breeds");
        let note_id = crate::models::generate_uuidv7();
        t.sql(
            "INSERT INTO reference_note (id, workspace_id, reference_id, title, content, created_at, updated_at, hlc) \
             VALUES (?1, ?2, ?3, 'Note', 'Remember to cite the breed study.', ?4, ?4, 'h')",
            &[&note_id, &t.fx.ws, &reference, &LATER],
        );

        let live =
            t.fx.db
                .with_reader(|c| sources::live_sources(c, &t.fx.ws))
                .unwrap();
        let kinds: HashSet<SourceKind> = live.iter().map(|s| s.kind).collect();
        for kind in [
            SourceKind::Reference,
            SourceKind::Highlight,
            SourceKind::Page,
            SourceKind::CanvasCard,
            SourceKind::Note,
        ] {
            assert!(kinds.contains(&kind), "{kind:?} is a live source");
        }
        for (kind, id) in [
            (SourceKind::Reference, reference.clone()),
            (SourceKind::Highlight, highlight.clone()),
            (SourceKind::Page, page),
            (SourceKind::CanvasCard, card),
            (SourceKind::Note, note_id),
        ] {
            assert_eq!(t.index(kind, &id).embedded, 1, "{kind:?}");
        }
        let highlight_chunk = &t.chunks(SourceKind::Highlight, &highlight)[0];
        assert_eq!(highlight_chunk.page_number, Some(7));
        assert_eq!(
            highlight_chunk.reference_id.as_deref(),
            Some(reference.as_str())
        );
    }

    #[test]
    fn deleting_or_trashing_a_source_removes_its_passages() {
        let t = setup();
        let reference =
            t.fx.reference("Doomed", "This abstract will go away with its paper.");
        let file = t.fx.attachment(Some(&reference), None, "d.pdf");
        t.fx.page_text(&file, 1, "Text of the doomed paper.");
        t.index(SourceKind::Reference, &reference);
        t.index(SourceKind::PdfPages, &file);
        assert!(!t.chunks(SourceKind::PdfPages, &file).is_empty());

        // The paper goes to the Trash: its file and abstract leave the index.
        t.sql(
            "UPDATE reference SET deleted_at = ?1 WHERE id = ?2",
            &[&LATER, &reference],
        );
        let stale = t
            .fx
            .db
            .with_reader(|c| {
                Ok(find_stale_sources(&t.runtime, c, &t.fx.ws, ScanMode::Quick, &NoPace).unwrap())
            })
            .unwrap();
        assert!(stale.is_empty(), "nothing to read again, only to drop");
        assert!(t.chunks(SourceKind::PdfPages, &file).is_empty());
        assert!(t.chunks(SourceKind::Reference, &reference).is_empty());
        assert_eq!(
            t.runtime.with_store(|s| s.source_count()).unwrap().unwrap(),
            0
        );

        // Purging the rows altogether (a source that no longer exists) also leaves nothing.
        let page = t.fx.page("Gone", None, "A page that is deleted for good.");
        t.index(SourceKind::Page, &page);
        t.sql("DELETE FROM page WHERE id = ?1", &[&page]);
        let removed = t.index(SourceKind::Page, &page);
        assert_eq!(removed.removed, 1);
        assert!(t.chunks(SourceKind::Page, &page).is_empty());
    }

    #[test]
    fn looking_for_changes_finds_new_changed_and_drifted_sources() {
        let t = setup();
        let page = t.fx.page("Notes", None, "First version of the page body.");
        let other =
            t.fx.page("Other", None, "A second page that never changes.");
        let find = |mode| {
            t.fx.db
                .with_reader(|c| {
                    Ok(find_stale_sources(&t.runtime, c, &t.fx.ws, mode, &NoPace).unwrap())
                })
                .unwrap()
        };
        assert_eq!(find(ScanMode::Quick).len(), 2, "never indexed");
        t.index(SourceKind::Page, &page);
        t.index(SourceKind::Page, &other);
        assert!(find(ScanMode::Quick).is_empty());
        assert!(find(ScanMode::Thorough).is_empty());

        // A page is edited: its time moves.
        t.sql(
            "UPDATE page SET updated_at = ?1 WHERE id = ?2",
            &[&LATER, &page],
        );
        assert_eq!(
            find(ScanMode::Quick),
            vec![(SourceKind::Page, page.clone())]
        );
        t.index(SourceKind::Page, &page);
        assert!(find(ScanMode::Quick).is_empty());

        // Text changes with no new time (a restore, a crash): only the thorough look sees it.
        t.sql(
            "UPDATE page_fts SET body = 'Quietly rewritten body.' WHERE page_id = ?1",
            &[&other],
        );
        assert!(find(ScanMode::Quick).is_empty());
        assert_eq!(
            find(ScanMode::Thorough),
            vec![(SourceKind::Page, other.clone())]
        );

        // Passages lost from the index while the page is unchanged are noticed too.
        t.index(SourceKind::Page, &other);
        let keys: Vec<i64> = t
            .chunks(SourceKind::Page, &other)
            .iter()
            .map(|c| c.chunk_key)
            .collect();
        t.runtime
            .with_store(|s| s.delete_chunks(&keys))
            .unwrap()
            .unwrap();
        assert_eq!(find(ScanMode::Thorough), vec![(SourceKind::Page, other)]);
    }

    #[test]
    fn a_changed_source_is_queued_once_and_waits_for_quiet() {
        let t = setup();
        let page = t.fx.page("Typing", None, "Text being typed.");
        t.fx.db
            .with_writer(|c| {
                enqueue_embed_source(c, &t.fx.ws, SourceKind::Page, &page)?;
                enqueue_embed_source(c, &t.fx.ws, SourceKind::Page, &page)?;
                Ok(())
            })
            .unwrap();
        let jobs =
            t.fx.db
                .with_reader(|c| {
                    crate::queue::background::list_background_jobs(c, &t.fx.ws, Some("queued"), 10)
                })
                .unwrap();
        assert_eq!(jobs.len(), 1, "a second change does not queue a second job");
        assert_eq!(
            kind_from_payload(&jobs[0].payload_json),
            Some(SourceKind::Page)
        );
        assert!(
            crate::queue::background::claim_next_job_for(&t.fx.db, true)
                .unwrap()
                .is_none(),
            "a job just queued is not run until its source has been quiet for a few seconds"
        );
        t.sql(
            "UPDATE background_job SET updated_at = '2020-01-01T00:00:00.000Z' WHERE job_type = 'embed_source'",
            &[],
        );
        assert!(crate::queue::background::claim_next_job_for(&t.fx.db, true)
            .unwrap()
            .is_some());
    }

    #[test]
    fn indexing_jobs_wait_in_the_queue_while_search_by_meaning_is_not_ready() {
        let t = setup();
        let page = t.fx.page("Waiting", None, "Words.");
        t.fx.db
            .with_writer(|c| enqueue_embed_source(c, &t.fx.ws, SourceKind::Page, &page))
            .unwrap();
        t.sql(
            "UPDATE background_job SET updated_at = '2020-01-01T00:00:00.000Z'",
            &[],
        );
        assert!(
            crate::queue::background::claim_next_job_for(&t.fx.db, false)
                .unwrap()
                .is_none()
        );
        let still: String =
            t.fx.db
                .with_reader(|c| {
                    Ok(c.query_row("SELECT status FROM background_job", [], |r| r.get(0))?)
                })
                .unwrap();
        assert_eq!(still, "queued", "left queued, not failed");
    }

    struct StopAfter(Mutex<usize>);
    impl Pace for StopAfter {
        fn checkpoint(&self) -> Result<(), JobStop> {
            let mut left = self.0.lock().unwrap();
            if *left == 0 {
                return Err(JobStop::Cancelled);
            }
            *left -= 1;
            Ok(())
        }
        fn rest_after(&self, _worked: Duration) {}
    }

    #[test]
    fn a_rebuild_reports_progress_stops_when_cancelled_and_finishes_when_run_again() {
        let t = setup();
        for i in 0..6 {
            t.fx.page(
                &format!("Page {i}"),
                None,
                &format!("Body of page {i} about subject {i}."),
            );
        }
        // Old, wrong content that a rebuild must throw away.
        let ghost = t.fx.page("Ghost", None, "Soon gone.");
        t.index(SourceKind::Page, &ghost);
        t.sql("DELETE FROM page WHERE id = ?1", &[&ghost]);

        let seen = Mutex::new(Vec::new());
        let report = |f: f64| seen.lock().unwrap().push(f);
        let stopped = rebuild_all(&t.fx.db, &t.runtime, &StopAfter(Mutex::new(8)), &report);
        assert!(matches!(
            stopped,
            Err(IndexJobError::Stopped(JobStop::Cancelled))
        ));
        let done_before = t.runtime.with_store(|s| s.source_count()).unwrap().unwrap();
        assert!(
            done_before > 0 && done_before < 6,
            "stopped part-way: {done_before}"
        );
        assert!(
            seen.lock().unwrap().windows(2).all(|w| w[0] <= w[1]),
            "progress only moves forward"
        );
        assert!(
            t.chunks(SourceKind::Page, &ghost).is_empty(),
            "the old index was emptied first"
        );

        let finished = rebuild_all(&t.fx.db, &t.runtime, &NoPace, &|_| {}).unwrap();
        assert_eq!(finished.embedded, 6);
        assert_eq!(
            t.runtime.with_store(|s| s.source_count()).unwrap().unwrap(),
            6
        );
    }

    #[test]
    fn a_rebuild_is_queued_once_and_the_look_for_changes_leaves_the_work_to_it() {
        let t = setup();
        t.fx.page("Waiting for a rebuild", None, "Some words on a page.");
        let (first, second) =
            t.fx.db
                .with_writer(|c| Ok((enqueue_rebuild(c, &t.fx.ws)?, enqueue_rebuild(c, &t.fx.ws)?)))
                .unwrap();
        assert_eq!(
            first, second,
            "a second press does not queue a second rebuild"
        );
        let queued = queue_changed_sources(&t.fx.db, &t.runtime, ScanMode::Quick, &NoPace).unwrap();
        assert_eq!(
            queued, 0,
            "while a rebuild is waiting, single sources are not queued"
        );
        t.sql("UPDATE background_job SET status = 'completed'", &[]);
        let queued = queue_changed_sources(&t.fx.db, &t.runtime, ScanMode::Quick, &NoPace).unwrap();
        assert_eq!(queued, 1, "afterwards the look for changes works again");
    }

    #[test]
    fn content_marked_no_ai_is_still_indexed_for_local_search() {
        let t = setup();
        let reference =
            t.fx.reference("Private study", "Sensitive but locally searchable.");
        t.fx.flag(crate::ai::EntityKind::Reference, &reference);
        assert_eq!(t.index(SourceKind::Reference, &reference).embedded, 1);
    }
}
