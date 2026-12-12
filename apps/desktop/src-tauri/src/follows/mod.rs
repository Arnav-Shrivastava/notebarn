// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Follows (prompt 7.6): an author, a topic, a paper's new citations or an online search that the
//! person chose to keep an eye on, checked only while Notebarn is open, and a feed of what was
//! found.
//!
//! There is no email digest and no server: an email digest would need a copy of what a person
//! follows somewhere that is not their computer, and Notebarn keeps none. The check is off until
//! the person turns it on; with it off an open app makes no request at all.
//!
//! Each follow is one request per check (the first page of 25 results, newest first), at most once
//! per its interval (a day at least). What is sent is the OpenAlex id of the author, topic or
//! paper, or the search words, plus a date; the same words every day are visible to OpenAlex, which
//! the follow dialog says.

pub mod check;
pub mod commands;
pub mod io;
pub mod lookup;
pub mod schedule;
pub mod store;
#[cfg(test)]
mod tests;
mod types;

pub use types::{
    FeedFilter, FeedItem, FeedState, Filters, Follow, FollowError, FollowKind, NewFollow,
};

/// The least time between two checks of one follow.
pub const MIN_INTERVAL_HOURS: u32 = 24;

/// How many new papers one check adds to the feed at most.
pub const MAX_NEW_PER_CHECK: usize = 20;

/// The first check of a follow looks back this many months.
pub const BASELINE_MONTHS: u32 = 12;

/// The sentence the feed and the follow dialogs show, through `locales/en.ts` on the interface side.
/// It is repeated here so a test can hold the two together.
pub const NO_EMAIL_SENTENCE: &str = "Notebarn checks your follows only while it is open and sends no email. An email digest would need a copy of what you follow on a server, and Notebarn keeps none.";
