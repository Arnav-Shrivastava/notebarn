// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

pub mod embedding;
pub mod hybrid;
pub mod maintenance;
pub mod parser;
pub mod provider;
pub mod saved_searches;

pub use hybrid::HybridSearchProvider;
pub use maintenance::{check_search_index_integrity, rebuild_search_index};
pub use parser::{all_scopes, ParsedSearchQuery};
pub use provider::{SearchProvider, SqliteFtsSearchProvider};
pub use saved_searches::*;
