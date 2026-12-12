// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The pre-submission checklist, as far as it needs the database or the network.
//!
//! The checks themselves are in `@notebarn/citations` and run in the interface, from the page
//! documents. Here are the things they read (cited references, the reading list, dismissals) and
//! the one check that goes online: DOIs at doi.org and, only when the person ticks it, web
//! addresses.

pub mod commands;
pub mod data;
pub mod job;
pub mod links;
pub mod probe;

#[cfg(test)]
mod tests;
