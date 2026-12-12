// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The search-by-meaning index: a separate SQLite file, `<library>/index/embeddings.sqlite`.
//!
//! It holds, for every passage, where it came from (never the passage's text: that stays in the
//! main database) and its vector. Everything in it can be rebuilt from the main database, so a
//! damaged, missing or out-of-date file is replaced, never reported as an error.
//!
//! `sqlite-vec` is loaded into this file's connection only. The main database never loads it, so
//! if the extension ever fails, search by meaning turns off and nothing else does.

use crate::models::{generate_hlc, generate_uuidv7, now_rfc3339};
use rusqlite::{params, Connection, OptionalExtension};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

use super::pin::MODEL_DIMENSION;

/// Bump when the tables below change shape. A file with another version is rebuilt.
pub const INDEX_SCHEMA_VERSION: i64 = 1;

const NODE_ID: &str = "node0";

/// Where the index lives, inside the library folder so a full backup includes it.
pub fn index_file(library_dir: &Path) -> PathBuf {
    library_dir.join("index").join("embeddings.sqlite")
}

#[derive(Debug)]
pub enum IndexError {
    /// The vector extension would not load, so there is no search by meaning.
    VectorSearchUnavailable(String),
    Sqlite(rusqlite::Error),
    Io(std::io::Error),
}

impl std::fmt::Display for IndexError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::VectorSearchUnavailable(why) => write!(f, "vector search is unavailable: {why}"),
            Self::Sqlite(e) => write!(f, "the search index failed: {e}"),
            Self::Io(e) => write!(f, "the search index file could not be used: {e}"),
        }
    }
}

impl std::error::Error for IndexError {}

impl From<rusqlite::Error> for IndexError {
    fn from(e: rusqlite::Error) -> Self {
        Self::Sqlite(e)
    }
}

impl From<std::io::Error> for IndexError {
    fn from(e: std::io::Error) -> Self {
        Self::Io(e)
    }
}

type Result<T> = std::result::Result<T, IndexError>;

/// Loads `sqlite-vec` into this one connection.
fn load_vector_extension(conn: &Connection) -> Result<()> {
    type Init = unsafe extern "C" fn(
        *mut rusqlite::ffi::sqlite3,
        *mut *mut std::os::raw::c_char,
        *const rusqlite::ffi::sqlite3_api_routines,
    ) -> std::os::raw::c_int;
    // SAFETY: `sqlite3_vec_init` is declared by the crate without parameters, but it is the
    // standard SQLite extension entry point with the signature above. The crate is built with
    // SQLITE_CORE, so the entry point does not use the third argument, and it only registers
    // functions and a virtual table on the connection it is given.
    let code = unsafe {
        let init: Init = std::mem::transmute(sqlite_vec::sqlite3_vec_init as *const ());
        init(conn.handle(), std::ptr::null_mut(), std::ptr::null())
    };
    if code != rusqlite::ffi::SQLITE_OK {
        return Err(IndexError::VectorSearchUnavailable(format!(
            "SQLite error code {code}"
        )));
    }
    conn.query_row("SELECT vec_version()", [], |r| r.get::<_, String>(0))
        .map_err(|e| IndexError::VectorSearchUnavailable(e.to_string()))?;
    Ok(())
}

const SCHEMA: &str = r#"
CREATE TABLE embedding_chunk (
    chunk_key INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    workspace_id TEXT NOT NULL,
    source_type TEXT NOT NULL,
    source_id TEXT NOT NULL,
    reference_id TEXT,
    attachment_id TEXT,
    page_number INTEGER,
    char_start INTEGER NOT NULL,
    char_end INTEGER NOT NULL,
    text_hash TEXT NOT NULL,
    model_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    hlc TEXT NOT NULL
);
CREATE INDEX idx_embedding_chunk_source ON embedding_chunk(source_type, source_id);
CREATE INDEX idx_embedding_chunk_reference ON embedding_chunk(reference_id);
CREATE INDEX idx_embedding_chunk_attachment ON embedding_chunk(attachment_id);
CREATE INDEX idx_embedding_chunk_workspace ON embedding_chunk(workspace_id);

CREATE TABLE source_state (
    source_type TEXT NOT NULL,
    source_id TEXT NOT NULL,
    workspace_id TEXT NOT NULL,
    source_updated_at TEXT NOT NULL,
    source_hash TEXT NOT NULL,
    chunk_count INTEGER NOT NULL,
    indexed_at TEXT NOT NULL,
    PRIMARY KEY (source_type, source_id)
);

CREATE TABLE index_meta (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
);
"#;

fn create_schema(conn: &Connection, model_id: &str) -> Result<()> {
    conn.execute_batch(SCHEMA)?;
    conn.execute_batch(&format!(
        "CREATE VIRTUAL TABLE embedding_vec USING vec0(\
            chunk_key INTEGER PRIMARY KEY, embedding float[{MODEL_DIMENSION}] distance_metric=cosine);"
    ))?;
    conn.execute(
        "INSERT INTO index_meta(key, value) VALUES ('model_id', ?1)",
        params![model_id],
    )?;
    conn.pragma_update(None, "user_version", INDEX_SCHEMA_VERSION)?;
    Ok(())
}

/// A passage as it is stored.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StoredChunk {
    pub chunk_key: i64,
    pub id: String,
    pub workspace_id: String,
    pub source_type: String,
    pub source_id: String,
    pub reference_id: Option<String>,
    pub attachment_id: Option<String>,
    pub page_number: Option<i64>,
    pub char_start: usize,
    pub char_end: usize,
    pub text_hash: String,
}

/// A passage about to be stored.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewChunk {
    pub workspace_id: String,
    pub source_type: String,
    pub source_id: String,
    pub reference_id: Option<String>,
    pub attachment_id: Option<String>,
    pub page_number: Option<i64>,
    pub char_start: usize,
    pub char_end: usize,
    pub text_hash: String,
}

/// What the index knew about a source when it last indexed it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SourceState {
    pub source_updated_at: String,
    pub source_hash: String,
    /// How many passages the source had when it was indexed.
    pub chunk_count: i64,
}

/// Why a file was made from scratch.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Fresh {
    No,
    /// There was no file.
    Created,
    /// The file could not be read, or was made by another version or another model.
    Replaced,
}

pub struct IndexStore {
    conn: Connection,
    model_id: String,
}

impl IndexStore {
    /// Opens the index, making it from scratch when the file is missing, damaged, from another
    /// version of the app or built by another model. Fails only when `sqlite-vec` will not load.
    pub fn open(path: &Path, model_id: &str) -> Result<(Self, Fresh)> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let existed = path.exists();
        match Self::try_open(path, model_id, existed) {
            Ok(opened) => Ok(opened),
            Err(IndexError::VectorSearchUnavailable(why)) => {
                Err(IndexError::VectorSearchUnavailable(why))
            }
            Err(_) if existed => {
                // Unreadable: set it aside and start again. It holds nothing that cannot be
                // rebuilt, and the old file is kept in case someone wants to look at it.
                let aside = path.with_extension("sqlite.damaged");
                let _ = std::fs::remove_file(&aside);
                if std::fs::rename(path, &aside).is_err() {
                    std::fs::remove_file(path)?;
                }
                let (store, _) = Self::try_open(path, model_id, false)?;
                Ok((store, Fresh::Replaced))
            }
            Err(e) => Err(e),
        }
    }

    fn try_open(path: &Path, model_id: &str, existed: bool) -> Result<(Self, Fresh)> {
        let conn = Connection::open(path)?;
        // Read the file first: a file that is not a database is a damaged index, not a missing
        // extension.
        conn.pragma_query_value(None, "schema_version", |r| r.get::<_, i64>(0))?;
        load_vector_extension(&conn)?;
        // A rollback journal keeps the file whole between writes, so a backup that copies it
        // gets everything without a side file.
        conn.pragma_update(None, "journal_mode", "DELETE")?;
        conn.pragma_update(None, "synchronous", "NORMAL")?;
        let mut store = Self {
            conn,
            model_id: model_id.to_string(),
        };
        if !existed {
            create_schema(&store.conn, model_id)?;
            return Ok((store, Fresh::Created));
        }
        let version: i64 = store
            .conn
            .pragma_query_value(None, "user_version", |r| r.get(0))?;
        let check: String = store
            .conn
            .query_row("PRAGMA quick_check", [], |r| r.get(0))?;
        let stored_model = store.meta("model_id")?;
        if version != INDEX_SCHEMA_VERSION
            || check != "ok"
            || stored_model.as_deref() != Some(model_id)
            || !store.is_consistent()?
        {
            store.reset()?;
            return Ok((store, Fresh::Replaced));
        }
        Ok((store, Fresh::No))
    }

    /// Throws everything away and starts an empty index for the current model.
    pub fn reset(&mut self) -> Result<()> {
        let tx = self.conn.transaction()?;
        tx.execute_batch(
            "DROP TABLE IF EXISTS embedding_vec; DROP TABLE IF EXISTS embedding_chunk; \
             DROP TABLE IF EXISTS source_state; DROP TABLE IF EXISTS index_meta;",
        )?;
        create_schema(&tx, &self.model_id)?;
        tx.commit()?;
        Ok(())
    }

    /// Every passage has a vector and every vector a passage.
    fn is_consistent(&self) -> Result<bool> {
        let chunks = self.chunk_count()?;
        let vectors: i64 = self
            .conn
            .query_row("SELECT count(*) FROM embedding_vec", [], |r| r.get(0))?;
        Ok(chunks == vectors)
    }

    pub fn meta(&self, key: &str) -> Result<Option<String>> {
        Ok(self
            .conn
            .query_row(
                "SELECT value FROM index_meta WHERE key = ?1",
                params![key],
                |r| r.get(0),
            )
            .optional()?)
    }

    pub fn set_meta(&self, key: &str, value: &str) -> Result<()> {
        self.conn.execute(
            "INSERT INTO index_meta(key, value) VALUES (?1, ?2) \
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )?;
        Ok(())
    }

    pub fn model_id(&self) -> &str {
        &self.model_id
    }

    pub fn chunk_count(&self) -> Result<i64> {
        Ok(self
            .conn
            .query_row("SELECT count(*) FROM embedding_chunk", [], |r| r.get(0))?)
    }

    pub fn source_count(&self) -> Result<i64> {
        Ok(self
            .conn
            .query_row("SELECT count(*) FROM source_state", [], |r| r.get(0))?)
    }

    fn chunk_from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<StoredChunk> {
        Ok(StoredChunk {
            chunk_key: row.get(0)?,
            id: row.get(1)?,
            workspace_id: row.get(2)?,
            source_type: row.get(3)?,
            source_id: row.get(4)?,
            reference_id: row.get(5)?,
            attachment_id: row.get(6)?,
            page_number: row.get(7)?,
            char_start: row.get::<_, i64>(8)? as usize,
            char_end: row.get::<_, i64>(9)? as usize,
            text_hash: row.get(10)?,
        })
    }

    const CHUNK_COLUMNS: &'static str = "chunk_key, id, workspace_id, source_type, source_id, \
        reference_id, attachment_id, page_number, char_start, char_end, text_hash";

    pub fn chunks_of(&self, source_type: &str, source_id: &str) -> Result<Vec<StoredChunk>> {
        let mut statement = self.conn.prepare_cached(&format!(
            "SELECT {} FROM embedding_chunk WHERE source_type = ?1 AND source_id = ?2 \
             ORDER BY page_number, char_start",
            Self::CHUNK_COLUMNS
        ))?;
        let rows = statement
            .query_map(params![source_type, source_id], Self::chunk_from_row)?
            .collect::<std::result::Result<_, _>>()?;
        Ok(rows)
    }

    /// How many passages each source has right now.
    pub fn chunk_counts(&self) -> Result<HashMap<(String, String), i64>> {
        let mut statement = self.conn.prepare(
            "SELECT source_type, source_id, count(*) FROM embedding_chunk GROUP BY source_type, source_id",
        )?;
        let rows = statement.query_map([], |r| {
            Ok((
                (r.get::<_, String>(0)?, r.get::<_, String>(1)?),
                r.get::<_, i64>(2)?,
            ))
        })?;
        let mut counts = HashMap::new();
        for row in rows {
            let (key, count) = row?;
            counts.insert(key, count);
        }
        Ok(counts)
    }

    pub fn chunk(&self, chunk_key: i64) -> Result<Option<StoredChunk>> {
        Ok(self
            .conn
            .query_row(
                &format!(
                    "SELECT {} FROM embedding_chunk WHERE chunk_key = ?1",
                    Self::CHUNK_COLUMNS
                ),
                params![chunk_key],
                Self::chunk_from_row,
            )
            .optional()?)
    }

    /// The keys of every passage of a paper (its file's pages, highlights, notes and abstract),
    /// for searching inside one paper.
    pub fn chunk_keys_where(&self, column: &str, values: &[String]) -> Result<Vec<i64>> {
        debug_assert!(matches!(
            column,
            "reference_id" | "attachment_id" | "source_id"
        ));
        let mut keys = Vec::new();
        let mut statement = self.conn.prepare_cached(&format!(
            "SELECT chunk_key FROM embedding_chunk WHERE {column} = ?1"
        ))?;
        for value in values {
            let rows = statement.query_map(params![value], |r| r.get::<_, i64>(0))?;
            for key in rows {
                keys.push(key?);
            }
        }
        Ok(keys)
    }

    /// Removes passages by key.
    pub fn delete_chunks(&mut self, keys: &[i64]) -> Result<()> {
        let tx = self.conn.transaction()?;
        for key in keys {
            tx.execute(
                "DELETE FROM embedding_vec WHERE chunk_key = ?1",
                params![key],
            )?;
            tx.execute(
                "DELETE FROM embedding_chunk WHERE chunk_key = ?1",
                params![key],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    /// Adds passages with their vectors in one step.
    pub fn insert_chunks(&mut self, items: &[(NewChunk, Vec<f32>)]) -> Result<()> {
        let tx = self.conn.transaction()?;
        let now = now_rfc3339();
        for (chunk, vector) in items {
            debug_assert_eq!(vector.len(), MODEL_DIMENSION);
            tx.execute(
                "INSERT INTO embedding_chunk (id, workspace_id, source_type, source_id, reference_id, \
                 attachment_id, page_number, char_start, char_end, text_hash, model_id, created_at, \
                 updated_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12, ?13)",
                params![
                    generate_uuidv7(),
                    chunk.workspace_id,
                    chunk.source_type,
                    chunk.source_id,
                    chunk.reference_id,
                    chunk.attachment_id,
                    chunk.page_number,
                    chunk.char_start as i64,
                    chunk.char_end as i64,
                    chunk.text_hash,
                    self.model_id,
                    now,
                    generate_hlc(NODE_ID),
                ],
            )?;
            let key = tx.last_insert_rowid();
            tx.execute(
                "INSERT INTO embedding_vec(chunk_key, embedding) VALUES (?1, ?2)",
                params![key, vector_bytes(vector)],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn source_state(&self, source_type: &str, source_id: &str) -> Result<Option<SourceState>> {
        Ok(self
            .conn
            .query_row(
                "SELECT source_updated_at, source_hash, chunk_count FROM source_state \
                 WHERE source_type = ?1 AND source_id = ?2",
                params![source_type, source_id],
                |r| {
                    Ok(SourceState {
                        source_updated_at: r.get(0)?,
                        source_hash: r.get(1)?,
                        chunk_count: r.get(2)?,
                    })
                },
            )
            .optional()?)
    }

    pub fn set_source_state(
        &self,
        workspace_id: &str,
        source_type: &str,
        source_id: &str,
        state: &SourceState,
        chunk_count: usize,
    ) -> Result<()> {
        self.conn.execute(
            "INSERT INTO source_state (source_type, source_id, workspace_id, source_updated_at, \
             source_hash, chunk_count, indexed_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) \
             ON CONFLICT(source_type, source_id) DO UPDATE SET \
                 workspace_id = excluded.workspace_id, \
                 source_updated_at = excluded.source_updated_at, \
                 source_hash = excluded.source_hash, chunk_count = excluded.chunk_count, \
                 indexed_at = excluded.indexed_at",
            params![
                source_type,
                source_id,
                workspace_id,
                state.source_updated_at,
                state.source_hash,
                chunk_count as i64,
                now_rfc3339()
            ],
        )?;
        self.set_meta("last_updated", &now_rfc3339())?;
        Ok(())
    }

    /// Every source the index has, with what it knew about it.
    pub fn all_source_states(
        &self,
        workspace_id: &str,
    ) -> Result<HashMap<(String, String), SourceState>> {
        let mut statement = self.conn.prepare(
            "SELECT source_type, source_id, source_updated_at, source_hash, chunk_count FROM source_state \
             WHERE workspace_id = ?1",
        )?;
        let rows = statement.query_map(params![workspace_id], |r| {
            Ok((
                (r.get::<_, String>(0)?, r.get::<_, String>(1)?),
                SourceState {
                    source_updated_at: r.get(2)?,
                    source_hash: r.get(3)?,
                    chunk_count: r.get(4)?,
                },
            ))
        })?;
        let mut map = HashMap::new();
        for row in rows {
            let (key, state) = row?;
            map.insert(key, state);
        }
        Ok(map)
    }

    /// Forgets a source and every passage of it.
    pub fn remove_source(&mut self, source_type: &str, source_id: &str) -> Result<()> {
        let keys: Vec<i64> = self
            .chunks_of(source_type, source_id)?
            .into_iter()
            .map(|c| c.chunk_key)
            .collect();
        self.delete_chunks(&keys)?;
        self.conn.execute(
            "DELETE FROM source_state WHERE source_type = ?1 AND source_id = ?2",
            params![source_type, source_id],
        )?;
        Ok(())
    }

    /// The `k` passages nearest in meaning to `vector`, nearest first, as (key, distance) with
    /// cosine distance (0 is identical). With `only`, only those passages are considered.
    pub fn nearest(
        &self,
        vector: &[f32],
        k: usize,
        only: Option<&[i64]>,
    ) -> Result<Vec<(i64, f64)>> {
        let query = vector_bytes(vector);
        let mut hits: Vec<(i64, f64)> = Vec::new();
        match only {
            None => {
                let mut statement = self.conn.prepare_cached(
                    "SELECT chunk_key, distance FROM embedding_vec \
                     WHERE embedding MATCH ?1 AND k = ?2 ORDER BY distance",
                )?;
                for row in
                    statement.query_map(params![query, k as i64], |r| Ok((r.get(0)?, r.get(1)?)))?
                {
                    hits.push(row?);
                }
            }
            Some(keys) => {
                // SQLite limits how many values one statement may bind, so ask in batches and
                // keep the best overall.
                for batch in keys.chunks(500) {
                    let marks = vec!["?"; batch.len()].join(",");
                    let sql = format!(
                        "SELECT chunk_key, distance FROM embedding_vec \
                         WHERE embedding MATCH ?1 AND k = ?2 AND chunk_key IN ({marks}) \
                         ORDER BY distance"
                    );
                    let mut statement = self.conn.prepare(&sql)?;
                    let mut values: Vec<rusqlite::types::Value> = vec![
                        rusqlite::types::Value::Blob(query.clone()),
                        rusqlite::types::Value::Integer(k as i64),
                    ];
                    values.extend(batch.iter().map(|k| rusqlite::types::Value::Integer(*k)));
                    for row in statement.query_map(rusqlite::params_from_iter(values), |r| {
                        Ok((r.get(0)?, r.get(1)?))
                    })? {
                        hits.push(row?);
                    }
                }
                hits.sort_by(|a, b| a.1.total_cmp(&b.1));
                hits.truncate(k);
            }
        }
        Ok(hits)
    }

    /// SQLite's own check of the file, and that passages and vectors agree.
    pub fn problems(&self) -> Result<Vec<String>> {
        let mut found = Vec::new();
        let check: String = self
            .conn
            .query_row("PRAGMA quick_check", [], |r| r.get(0))?;
        if check != "ok" {
            found.push(format!(
                "The search index file failed SQLite's check: {check}"
            ));
        }
        if !self.is_consistent()? {
            found.push(
                "The search index has passages without vectors, or the other way round".to_string(),
            );
        }
        Ok(found)
    }
}

fn vector_bytes(vector: &[f32]) -> Vec<u8> {
    vector.iter().flat_map(|f| f.to_le_bytes()).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn unit(index: usize) -> Vec<f32> {
        let mut v = vec![0.0; MODEL_DIMENSION];
        v[index] = 1.0;
        v
    }

    fn chunk(source: &str, page: i64, start: usize) -> NewChunk {
        NewChunk {
            workspace_id: "ws".into(),
            source_type: "pdf_page".into(),
            source_id: source.into(),
            reference_id: Some("ref".into()),
            attachment_id: Some(source.into()),
            page_number: Some(page),
            char_start: start,
            char_end: start + 10,
            text_hash: format!("hash-{source}-{page}-{start}"),
        }
    }

    fn open_in(dir: &Path) -> (IndexStore, Fresh) {
        IndexStore::open(&index_file(dir), "model-a").unwrap()
    }

    #[test]
    fn a_new_index_is_made_in_the_library_folder_and_found_again() {
        let dir = tempfile::tempdir().unwrap();
        let (_, fresh) = open_in(dir.path());
        assert_eq!(fresh, Fresh::Created);
        assert!(dir.path().join("index").join("embeddings.sqlite").exists());
        let (_, fresh) = open_in(dir.path());
        assert_eq!(fresh, Fresh::No);
    }

    #[test]
    fn vector_search_lives_in_the_index_connection_only() {
        let dir = tempfile::tempdir().unwrap();
        let (_store, _) = open_in(dir.path());
        let main = Connection::open_in_memory().unwrap();
        assert!(
            main.query_row("SELECT vec_version()", [], |r| r.get::<_, String>(0))
                .is_err(),
            "another connection does not get the extension"
        );
    }

    #[test]
    fn passages_are_stored_found_by_meaning_and_removed() {
        let dir = tempfile::tempdir().unwrap();
        let (mut store, _) = open_in(dir.path());
        store
            .insert_chunks(&[
                (chunk("a", 1, 0), unit(0)),
                (chunk("a", 2, 0), unit(1)),
                (chunk("b", 1, 0), unit(2)),
            ])
            .unwrap();
        assert_eq!(store.chunk_count().unwrap(), 3);

        let hits = store.nearest(&unit(1), 2, None).unwrap();
        let nearest = store.chunk(hits[0].0).unwrap().unwrap();
        assert_eq!(
            (nearest.source_id.as_str(), nearest.page_number),
            ("a", Some(2))
        );
        assert!(hits[0].1 < 1e-6, "an identical vector is at distance 0");

        store.remove_source("a", "ignored-type").unwrap();
        assert_eq!(
            store.chunk_count().unwrap(),
            3,
            "only the named source goes"
        );
        store.remove_source("pdf_page", "a").unwrap();
        assert_eq!(store.chunk_count().unwrap(), 1);
        assert!(store.problems().unwrap().is_empty());
    }

    #[test]
    fn a_search_can_be_limited_to_some_passages() {
        let dir = tempfile::tempdir().unwrap();
        let (mut store, _) = open_in(dir.path());
        store
            .insert_chunks(&[(chunk("a", 1, 0), unit(0)), (chunk("b", 1, 0), unit(0))])
            .unwrap();
        let only_b = store
            .chunk_keys_where("attachment_id", &["b".to_string()])
            .unwrap();
        let hits = store.nearest(&unit(0), 5, Some(&only_b)).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(store.chunk(hits[0].0).unwrap().unwrap().source_id, "b");
    }

    #[test]
    fn source_state_is_kept_per_source() {
        let dir = tempfile::tempdir().unwrap();
        let (store, _) = open_in(dir.path());
        let state = SourceState {
            source_updated_at: "2026-12-01T00:00:00Z".into(),
            source_hash: "h".into(),
            chunk_count: 3,
        };
        store
            .set_source_state("ws", "page", "p1", &state, 3)
            .unwrap();
        assert_eq!(
            store.source_state("page", "p1").unwrap(),
            Some(state.clone())
        );
        assert_eq!(store.all_source_states("ws").unwrap().len(), 1);
        assert!(store.all_source_states("other").unwrap().is_empty());
    }

    #[test]
    fn another_model_empties_the_index_instead_of_mixing_vectors() {
        let dir = tempfile::tempdir().unwrap();
        let (mut store, _) = open_in(dir.path());
        store.insert_chunks(&[(chunk("a", 1, 0), unit(0))]).unwrap();
        drop(store);
        let (store, fresh) = IndexStore::open(&index_file(dir.path()), "model-b").unwrap();
        assert_eq!(fresh, Fresh::Replaced);
        assert_eq!(store.chunk_count().unwrap(), 0);
        assert_eq!(store.meta("model_id").unwrap().as_deref(), Some("model-b"));
    }

    #[test]
    fn a_damaged_file_is_set_aside_and_replaced_not_reported() {
        let dir = tempfile::tempdir().unwrap();
        let path = index_file(dir.path());
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, b"this is not a database at all, just text").unwrap();
        let (store, fresh) = IndexStore::open(&path, "model-a").unwrap();
        assert_eq!(fresh, Fresh::Replaced);
        assert_eq!(store.chunk_count().unwrap(), 0);
        assert!(path.with_extension("sqlite.damaged").exists());
    }

    #[test]
    fn an_index_with_passages_missing_their_vectors_is_replaced() {
        let dir = tempfile::tempdir().unwrap();
        let (mut store, _) = open_in(dir.path());
        store.insert_chunks(&[(chunk("a", 1, 0), unit(0))]).unwrap();
        store.conn.execute("DELETE FROM embedding_vec", []).unwrap();
        assert!(!store.problems().unwrap().is_empty());
        drop(store);
        let (store, fresh) = open_in(dir.path());
        assert_eq!(fresh, Fresh::Replaced);
        assert_eq!(store.chunk_count().unwrap(), 0);
    }
}
