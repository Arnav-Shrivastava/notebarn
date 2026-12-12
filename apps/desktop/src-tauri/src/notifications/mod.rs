// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The notification centre: things the app wants a person to see later, kept in `app_notification`.
//!
//! Nothing here sends a request or shows an operating-system notification by itself. A feature
//! (the retraction check today, the follow feed in 7.6) creates a notification with a `source_key`
//! that names the thing it is about, so a repeated check can never create a second one.

pub mod commands;
pub mod store;
