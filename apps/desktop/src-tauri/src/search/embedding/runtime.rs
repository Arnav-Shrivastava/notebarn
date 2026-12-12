// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The one place that holds the loaded model and the open index, shared by the background worker
//! (which fills the index) and by search (which reads it).
//!
//! The model is checked and loaded on the worker's thread, never on the main thread, so opening
//! the app is not slowed by reading 133 MB. Until that is done, and whenever the model or the
//! vector extension is unavailable, search is by words only.

use super::model::{model_id, Embedder};
use super::model_files::{find_and_verify, ModelProblem};
use super::pin::MODEL_REPO;
use super::store::{index_file, IndexError, IndexStore};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use ts_rs::TS;

/// What Settings, Search shows about search by meaning.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SemanticStatus {
    /// Search by meaning is working.
    pub available: bool,
    /// The model is still being checked and loaded after start-up.
    pub checking: bool,
    /// Why it is not available, in words that say what to do next.
    pub message: Option<String>,
    /// The model's name, as published.
    pub model_name: String,
    #[ts(type = "number")]
    pub chunk_count: i64,
    #[ts(type = "number")]
    pub source_count: i64,
    /// When the index last took in a change.
    pub last_updated: Option<String>,
}

enum ModelState {
    NotChecked,
    Ready(Arc<Embedder>),
    Off(String),
}

pub struct EmbeddingRuntime {
    library_dir: PathBuf,
    resource_dir: Option<PathBuf>,
    model: Mutex<ModelState>,
    store: Mutex<Option<IndexStore>>,
}

impl EmbeddingRuntime {
    pub fn new(library_dir: PathBuf, resource_dir: Option<PathBuf>) -> Arc<Self> {
        Arc::new(Self {
            library_dir,
            resource_dir,
            model: Mutex::new(ModelState::NotChecked),
            store: Mutex::new(None),
        })
    }

    /// A runtime that is ready at once, with a model that is already loaded. For tests.
    #[cfg(test)]
    pub fn ready_with(library_dir: PathBuf, embedder: Arc<Embedder>) -> Arc<Self> {
        let runtime = Self::new(library_dir, None);
        runtime.open_index().expect("the index opens");
        *runtime.model.lock().expect("model state") = ModelState::Ready(embedder);
        runtime
    }

    /// Checks and loads the model and opens the index. Reads the whole model file, so call it from
    /// the background worker. Safe to call again: it does nothing once it has run.
    pub fn prepare(&self) {
        {
            let state = self.model.lock().expect("model state");
            if !matches!(*state, ModelState::NotChecked) {
                return;
            }
        }
        let outcome = self.load();
        *self.model.lock().expect("model state") = match outcome {
            Ok(embedder) => ModelState::Ready(embedder),
            Err(why) => ModelState::Off(why),
        };
    }

    fn load(&self) -> Result<Arc<Embedder>, String> {
        let files = find_and_verify(self.resource_dir.as_deref())
            .map_err(|p: ModelProblem| p.message().to_string())?;
        let embedder = Embedder::load(&files).map_err(|e| {
            log::warn!("The embedding model could not be loaded: {e}");
            ModelProblem::Damaged.message().to_string()
        })?;
        match self.open_index() {
            Ok(()) => Ok(Arc::new(embedder)),
            Err(e) => {
                log::warn!("Search by meaning is off: {e}");
                Err("Search by meaning is not available on this computer.".to_string())
            }
        }
    }

    fn open_index(&self) -> Result<(), IndexError> {
        let (store, fresh) = IndexStore::open(&index_file(&self.library_dir), &model_id())?;
        log::info!("Opened the search index ({fresh:?})");
        *self.store.lock().expect("index") = Some(store);
        Ok(())
    }

    /// The loaded model, once it is ready.
    pub fn embedder(&self) -> Option<Arc<Embedder>> {
        match &*self.model.lock().expect("model state") {
            ModelState::Ready(embedder) => Some(embedder.clone()),
            _ => None,
        }
    }

    /// Search by meaning can run: the model is loaded and the index is open.
    pub fn is_ready(&self) -> bool {
        self.embedder().is_some() && self.store.lock().expect("index").is_some()
    }

    /// Runs `f` on the open index, or returns `None` when there is none (not ready, or closed
    /// for a restore).
    pub fn with_store<R>(
        &self,
        f: impl FnOnce(&mut IndexStore) -> Result<R, IndexError>,
    ) -> Option<Result<R, IndexError>> {
        let mut guard = self.store.lock().expect("index");
        guard.as_mut().map(f)
    }

    /// Lets go of the index file, so a restore can replace it.
    pub fn close_index(&self) {
        *self.store.lock().expect("index") = None;
    }

    /// Opens the index again after a restore. A restored file that is damaged, from another
    /// version or from another model is replaced by an empty one, and the worker fills it.
    pub fn reopen_index(&self) {
        if self.embedder().is_some() {
            if let Err(e) = self.open_index() {
                log::warn!("Could not reopen the search index: {e}");
            }
        }
    }

    pub fn status(&self) -> SemanticStatus {
        let (available, checking, message) = match &*self.model.lock().expect("model state") {
            ModelState::NotChecked => (false, true, None),
            ModelState::Ready(_) => (true, false, None),
            ModelState::Off(why) => (false, false, Some(why.clone())),
        };
        let (chunk_count, source_count, last_updated) = self
            .with_store(|s| Ok((s.chunk_count()?, s.source_count()?, s.meta("last_updated")?)))
            .and_then(Result::ok)
            .unwrap_or((0, 0, None));
        SemanticStatus {
            available,
            checking,
            message,
            model_name: MODEL_REPO.to_string(),
            chunk_count,
            source_count,
            last_updated,
        }
    }
}
