// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The commands the notification panel calls.

use tauri::State;

use super::store::{self, Notification};
use crate::db::Db;
use crate::error::UserSafeError;

/// How many notifications the panel loads at once.
const PANEL_LIMIT: u32 = 200;

#[tauri::command]
pub async fn list_notifications(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<Vec<Notification>, UserSafeError> {
    Ok(db.with_reader(|c| store::list(c, &workspace_id, PANEL_LIMIT))?)
}

#[tauri::command]
pub async fn count_unread_notifications(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<u32, UserSafeError> {
    Ok(db.with_reader(|c| store::unread_count(c, &workspace_id))?)
}

#[tauri::command]
pub async fn mark_notification_read(
    db: State<'_, Db>,
    id: String,
    read: bool,
) -> Result<(), UserSafeError> {
    Ok(db.with_writer(|c| store::mark_read(c, &id, read))?)
}

#[tauri::command]
pub async fn mark_all_notifications_read(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<u32, UserSafeError> {
    Ok(db.with_writer(|c| store::mark_all_read(c, &workspace_id))?)
}

#[tauri::command]
pub async fn dismiss_notification(db: State<'_, Db>, id: String) -> Result<(), UserSafeError> {
    Ok(db.with_writer(|c| store::dismiss(c, &id))?)
}
