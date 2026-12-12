// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Discovery (prompt 7.5): what a paper cites, what cites it and what is related, all from
//! OpenAlex, only when the person asks.
//!
//! It goes through the same `Transport` as every other lookup, so the per-host pacing, the daily
//! dollar budget and the "never retry a limit answer" rules apply. Nothing here needs an account,
//! a key or AI. What is sent is the DOI or the OpenAlex id of a work, and the list filters that
//! name them; never a title, a note, a highlight or a file name. Settings, Online lookups lists
//! the host and says so.
//!
//! Everything OpenAlex returns is somebody else's text. It is made plain (hidden characters out,
//! whitespace single, length cut) before it is kept, and the app treats it as data.
//!
//! Answers are kept in `metadata_cache` for seven days. The person sees how old an answer is and
//! can refresh it; with no network an older answer still opens, with its date.

mod calls;
pub mod commands;
pub mod library;
pub mod missing;
mod parse;
pub mod plan;
pub mod relations;
pub mod seeds;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_jobs;
mod types;

pub use calls::{filterable_dois, Discovery, RefBatchAnswer, RefEntry};
pub use parse::{abstract_snippet, parse_list, parse_work, short_id};
pub use types::{CitedBySort, DiscoveryError, DiscoveryWork, WorkAuthor, WorkList, WorkRef};

/// The one host discovery talks to.
pub const HOST: &str = "api.openalex.org";

/// The fields asked for, so an answer stays small.
pub const SELECT: &str =
    "id,doi,title,authorships,publication_year,primary_location,cited_by_count";

/// OpenAlex allows up to 100 values in one `doi:` or `openalex:` filter, and up to 100 results on
/// a page.
pub const BATCH: usize = 100;

/// How many citing works one page shows. Each further page is one more filtered request.
pub const PAGE_SIZE: usize = 25;

/// Basic paging stops here: OpenAlex does not serve a page past 10,000 results. Cursor paging
/// would go further but needs a key after the first page, so it is not used.
pub const MAX_PAGED_RESULTS: usize = 10_000;

/// A paper's reference list is cut here, as `cited::find` does, and the answer says how many were
/// left out.
pub const MAX_REFERENCES: usize = 400;

/// How long an answer stays fresh.
pub const CACHE_TTL_SECONDS: u64 = 7 * 24 * 60 * 60;

/// The cache provider name. The kind of call is the identifier type (`discovery:cited_by`, ...).
pub const CACHE_PROVIDER: &str = "openalex";
