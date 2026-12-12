// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Search by meaning: a small embedding model that runs on this computer, the vectors it makes and
//! the index they live in. Free, offline, no account, and nothing here touches the network.

pub mod chunker;
pub mod indexer;
pub mod model;
pub mod model_files;
pub mod pin;
pub mod runtime;
pub mod sources;
pub mod store;

pub use runtime::{EmbeddingRuntime, SemanticStatus};
