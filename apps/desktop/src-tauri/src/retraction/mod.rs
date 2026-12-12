// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Retraction notices: the downloaded Retraction Watch list, matching it to the library on this
//! computer, the alerts that come of it, the schedule, and the one-paper live check.
//!
//! Nothing here runs without the person's action or the schedule they turned on, and a check never
//! says why a paper was retracted or that it is wrong: it says what a list or a service lists.

pub mod alerts;
pub mod commands;
pub mod download;
pub mod list_file;
pub mod live;
pub mod notice;
pub mod schedule;
