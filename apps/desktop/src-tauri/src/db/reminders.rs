// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Task reminders.
//!
//! A task's due date can carry a reminder ("15 minutes before"). This module finds the reminders
//! whose time has come and remembers which ones were sent, so each is sent once. Sending the
//! notification itself is the shell's job (`lib.rs`); keeping the logic here makes it testable
//! with a fixed clock.
//!
//! Times in a date cell are local and have no zone (`2026-11-18T09:30`), so reminders are
//! computed in local time too. A date without a time counts as 09:00 on that day.

use crate::db::databases::fetch_property;
use crate::db::workflow::{field_id, tasks_database_id};
use crate::db::Db;
use crate::error::AppError;
use crate::models::DueReminder;
use chrono::{Duration, NaiveDate, NaiveDateTime, NaiveTime};
use rusqlite::{params, Connection};
use serde_json::Value;
use std::collections::HashSet;

/// A reminder that came due while the app was closed is still sent if it is less than this old.
/// Older ones are dropped, because a reminder from days ago is noise.
pub const MISSED_REMINDER_WINDOW_HOURS: i64 = 24;

const DEFAULT_TIME: (u32, u32) = (9, 0);

fn parse_start(start: &str) -> Option<NaiveDateTime> {
    let formats = ["%Y-%m-%dT%H:%M", "%Y-%m-%dT%H:%M:%S"];
    for format in formats {
        if let Ok(parsed) = NaiveDateTime::parse_from_str(start, format) {
            return Some(parsed);
        }
    }
    let date = NaiveDate::parse_from_str(start.get(..10)?, "%Y-%m-%d").ok()?;
    let time = NaiveTime::from_hms_opt(DEFAULT_TIME.0, DEFAULT_TIME.1, 0)?;
    Some(date.and_time(time))
}

/// Option ids of the status property that count as finished (the "done" group). A finished task
/// is never reminded about. Falls back to `done` if the property cannot be read.
fn finished_statuses(conn: &Connection, status_property_id: &str) -> HashSet<String> {
    let mut finished = HashSet::from(["done".to_string()]);
    let Ok(property) = fetch_property(conn, status_property_id) else {
        return finished;
    };
    let Some(config) = property
        .config
        .and_then(|c| serde_json::from_str::<Value>(&c).ok())
    else {
        return finished;
    };
    for option in config["options"].as_array().into_iter().flatten() {
        if option["group"] == "done" {
            if let Some(id) = option["id"].as_str() {
                finished.insert(id.to_string());
            }
        }
    }
    finished
}

fn live_workspace_ids(conn: &Connection) -> Result<Vec<String>, AppError> {
    let mut stmt = conn.prepare("SELECT id FROM workspace WHERE deleted_at IS NULL")?;
    let ids = stmt
        .query_map([], |r| r.get(0))?
        .collect::<Result<Vec<String>, _>>()?;
    Ok(ids)
}

/// Reminders that are due at `now` and have not been sent, oldest first.
pub fn due_reminders(db: &Db, now: NaiveDateTime) -> Result<Vec<DueReminder>, AppError> {
    db.with_reader(|conn| {
        let mut due = Vec::new();
        let oldest = now - Duration::hours(MISSED_REMINDER_WINDOW_HOURS);
        for workspace_id in live_workspace_ids(conn)? {
            let tasks = tasks_database_id(&workspace_id);
            let due_id = field_id(&tasks, "due");
            let title_id = field_id(&tasks, "title");
            let status_id = field_id(&tasks, "status");
            let finished = finished_statuses(conn, &status_id);
            let reminder_path = format!("$.\"{due_id}\".reminderMinutes");
            let mut stmt = conn.prepare(
                "SELECT id, values_json FROM row \
                 WHERE database_id = ?1 AND deleted_at IS NULL \
                   AND json_extract(values_json, ?2) IS NOT NULL",
            )?;
            let rows = stmt
                .query_map(params![tasks, reminder_path], |r| {
                    Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
                })?
                .collect::<Result<Vec<_>, _>>()?;
            for (row_id, values_json) in rows {
                let Ok(values) = serde_json::from_str::<Value>(&values_json) else {
                    continue;
                };
                if values[&status_id]
                    .as_str()
                    .is_some_and(|s| finished.contains(s))
                {
                    continue;
                }
                let (Some(start), Some(minutes)) = (
                    values[&due_id]["start"].as_str(),
                    values[&due_id]["reminderMinutes"].as_i64(),
                ) else {
                    continue;
                };
                let Some(due_at) = parse_start(start) else {
                    continue;
                };
                let fire_at = due_at - Duration::minutes(minutes);
                if fire_at > now || fire_at <= oldest {
                    continue;
                }
                let fire_text = fire_at.format("%Y-%m-%dT%H:%M:%S").to_string();
                let already_sent: bool = conn
                    .prepare(
                        "SELECT 1 FROM task_reminder_fired WHERE row_id = ?1 AND fire_at = ?2",
                    )?
                    .exists(params![row_id, fire_text])?;
                if already_sent {
                    continue;
                }
                due.push(DueReminder {
                    row_id,
                    workspace_id: workspace_id.clone(),
                    title: values[&title_id]
                        .as_str()
                        .filter(|t| !t.trim().is_empty())
                        .unwrap_or("Untitled task")
                        .to_string(),
                    due_at: due_at.format("%Y-%m-%dT%H:%M").to_string(),
                    fire_at: fire_text,
                });
            }
        }
        due.sort_by(|a, b| a.fire_at.cmp(&b.fire_at));
        Ok(due)
    })
}

/// Records that reminders were sent, so they are not sent again.
pub fn mark_reminders_sent(
    db: &Db,
    reminders: &[DueReminder],
    now: NaiveDateTime,
) -> Result<(), AppError> {
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        for reminder in reminders {
            tx.execute(
                "INSERT OR IGNORE INTO task_reminder_fired (row_id, fire_at, fired_at) \
                 VALUES (?1, ?2, ?3)",
                params![
                    reminder.row_id,
                    reminder.fire_at,
                    now.format("%Y-%m-%dT%H:%M:%S").to_string()
                ],
            )?;
        }
        tx.commit()?;
        Ok(())
    })
}

/// Forgets reminders that were sent more than 30 days ago, so the table does not grow for as
/// long as the app is used. A reminder that old can never fire again (see the missed window).
pub fn prune_sent_reminders(db: &Db, now: NaiveDateTime) -> Result<usize, AppError> {
    let cutoff = (now - Duration::days(30))
        .format("%Y-%m-%dT%H:%M:%S")
        .to_string();
    db.with_writer(|conn| {
        Ok(conn.execute(
            "DELETE FROM task_reminder_fired WHERE fired_at < ?1",
            params![cutoff],
        )?)
    })
}

/// The text of a reminder notification, in words a person would say.
pub fn notification_text(reminder: &DueReminder, now: NaiveDateTime) -> (String, String) {
    let due = parse_start(&reminder.due_at);
    let when = match due {
        Some(due) if due.date() == now.date() => format!("Due today at {}", due.format("%H:%M")),
        Some(due) if due.date() == now.date() + Duration::days(1) => {
            format!("Due tomorrow at {}", due.format("%H:%M"))
        }
        Some(due) if due < now => format!("Was due {}", due.format("%d %b at %H:%M")),
        Some(due) => format!("Due {}", due.format("%d %b at %H:%M")),
        None => "Due soon".to_string(),
    };
    (reminder.title.clone(), when)
}

/// Sends every due reminder through `send` and records it as sent. Returns how many were
/// delivered. A reminder is recorded even when `send` fails: the usual cause is that the
/// operating system denied notifications, and retrying every few seconds would not help.
pub fn run_reminder_pass(
    db: &Db,
    now: NaiveDateTime,
    mut send: impl FnMut(&str, &str) -> Result<(), String>,
) -> Result<usize, AppError> {
    let due = due_reminders(db, now)?;
    if due.is_empty() {
        return Ok(0);
    }
    let mut delivered = 0;
    for reminder in &due {
        let (title, body) = notification_text(reminder, now);
        match send(&title, &body) {
            Ok(()) => delivered += 1,
            Err(reason) => log::warn!("a task reminder could not be shown: {reason}"),
        }
    }
    mark_reminders_sent(db, &due, now)?;
    Ok(delivered)
}
