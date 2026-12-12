// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Checks for due task reminders in the background and shows them as system notifications.
//!
//! The logic lives in [`crate::db::reminders`]; this is only the clock and the notification.

use crate::db::{reminders, Db};
use chrono::Local;
use std::time::Duration;
use tauri::{AppHandle, Runtime};
use tauri_plugin_notification::NotificationExt;

const CHECK_EVERY: Duration = Duration::from_secs(15);

pub fn start<R: Runtime>(app: AppHandle<R>, db: Db) {
    std::thread::spawn(move || {
        if let Err(e) = reminders::prune_sent_reminders(&db, Local::now().naive_local()) {
            log::warn!("could not tidy sent reminders: {e}");
        }
        loop {
            let now = Local::now().naive_local();
            let result = reminders::run_reminder_pass(&db, now, |title, body| {
                app.notification()
                    .builder()
                    .title(title)
                    .body(body)
                    .show()
                    .map_err(|e| e.to_string())
            });
            if let Err(e) = result {
                log::warn!("could not check task reminders: {e}");
            }
            std::thread::sleep(CHECK_EVERY);
        }
    });
}
