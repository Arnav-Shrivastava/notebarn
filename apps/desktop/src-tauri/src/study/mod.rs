// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Study (prompt 6.7): decks of cards made from highlights, and a review schedule.
//!
//! Hand-made cards and the scheduler need no key, no account and no network: they are plain
//! tables on this computer and a small pure function (`scheduler`). Nothing in this module calls
//! the AI gateway except `generate`, which makes draft cards from chosen highlights or a paper and
//! goes through the same switches, "No AI" flags and preview as every AI action.

pub mod commands;
pub mod scheduler;
pub mod store;
pub mod types;

pub use self::types::*;

#[cfg(test)]
mod tests;
