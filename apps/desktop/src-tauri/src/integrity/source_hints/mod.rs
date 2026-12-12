// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Source notes: short, sourced facts about where a reference was published. It appears on a list
//! the person imported, it is listed in DOAJ, it is a preprint, a published version may exist, or
//! another item looks like the same work.
//!
//! A note says what it is based on and never judges a journal. Nothing is said about a journal
//! that is on no list: absence says nothing. Lists are matched on this computer; the only requests
//! are the DOAJ download and "Look for a published version", both on the person's action.

pub mod commands;
pub mod doaj;
pub mod issn;
pub mod lists;
pub mod lookup;
pub mod notes;
pub mod preprint;

#[cfg(test)]
mod tests;
