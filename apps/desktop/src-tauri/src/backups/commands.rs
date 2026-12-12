// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Backups and recovery as the page sees them. Apart from "Back up now", none of these needs an
//! open library, so they work on the recovery screen too.

use super::restore::{self, RecoveryReason, RestoreNotice};
use super::{BackupInfo, BackupKind};
use crate::db::paths::DbPaths;
use crate::db::Db;
use crate::error::{AppError, UserSafeError};
use std::sync::Mutex;
use tauri::{AppHandle, State};

/// Why the library was not opened, when it was not.
pub struct Recovery(pub Option<RecoveryReason>);

/// What the restore at this start did, until the page has asked.
pub struct Notice(pub Mutex<Option<RestoreNotice>>);

#[tauri::command]
pub fn recovery_status(recovery: State<'_, Recovery>) -> Option<RecoveryReason> {
    recovery.0
}

#[tauri::command]
pub fn take_restore_notice(notice: State<'_, Notice>) -> Option<RestoreNotice> {
    notice.0.lock().ok()?.take()
}

#[tauri::command]
pub async fn list_backups(paths: State<'_, DbPaths>) -> Result<Vec<BackupInfo>, UserSafeError> {
    super::list(&paths.backups_dir).map_err(Into::into)
}

#[tauri::command]
pub async fn backup_space(paths: State<'_, DbPaths>) -> Result<u64, UserSafeError> {
    super::disk_use(&paths.backups_dir).map_err(Into::into)
}

#[tauri::command]
pub async fn backup_now(db: State<'_, Db>) -> Result<(), UserSafeError> {
    super::create(db.paths(), BackupKind::BeforeChange)?;
    Ok(())
}

/// Writes the restore down and restarts the app, which carries it out before opening the library.
#[tauri::command]
pub async fn restore_from_backup(
    app: AppHandle,
    paths: State<'_, DbPaths>,
    backup_filename: String,
) -> Result<(), UserSafeError> {
    restore::schedule(&paths, &backup_filename)?;
    app.request_restart();
    Ok(())
}

/// Only from the recovery screen: a working library cannot be swapped for an empty one.
#[tauri::command]
pub async fn start_new_library(
    app: AppHandle,
    recovery: State<'_, Recovery>,
    paths: State<'_, DbPaths>,
) -> Result<(), UserSafeError> {
    if recovery.0.is_none() {
        return Err(AppError::Validation("The library is open".to_string()).into());
    }
    restore::start_new(&paths)?;
    app.request_restart();
    Ok(())
}
