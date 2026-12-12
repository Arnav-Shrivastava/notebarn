// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Putting a backup back, and opening the library when it cannot simply be opened.
//!
//! A restore is written down and carried out at the next start, before anything holds the database
//! open, so it works the same on a healthy library and a damaged one. Nothing is deleted that was
//! not first saved: a healthy database becomes a backup, a damaged one is moved into
//! `backups/damaged_*`.

use super::{copy_file, files_under, is_intact, list, verify, BackupKind, COPIED};
use crate::db::paths::DbPaths;
use crate::db::Db;
use crate::error::AppError;
use crate::migrations::{max_known_version, MigrationReport};
use chrono::Utc;
use rusqlite::{Connection, OpenFlags};
use std::fs;
use std::path::{Path, PathBuf};

const PENDING: &str = "restore_pending.txt";

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub enum RecoveryReason {
    /// The database is gone or empty while there are backups.
    Missing,
    /// The database is there and cannot be opened.
    CannotOpen,
    /// A newer version of the app wrote it.
    NewerVersion,
}

/// What a restore did, to be shown once.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct RestoreNotice {
    pub restored: bool,
    /// Whether it was an export being imported rather than a backup being restored.
    pub imported: bool,
}

pub(crate) fn schema_version(database: &Path) -> Result<i64, AppError> {
    let conn = Connection::open_with_flags(database, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    let recorded: bool = conn.query_row(
        "SELECT count(*) > 0 FROM sqlite_master WHERE name = 'schema_migrations'",
        [],
        |row| row.get(0),
    )?;
    if !recorded {
        return Ok(0);
    }
    Ok(conn.query_row(
        "SELECT coalesce(max(version), 0) FROM schema_migrations",
        [],
        |row| row.get(0),
    )?)
}

/// The path of a listed, sound backup that this version can open. A name from outside the list is
/// refused, so no caller can point a restore at another file.
fn checked(paths: &DbPaths, filename: &str) -> Result<PathBuf, AppError> {
    if !list(&paths.backups_dir)?
        .iter()
        .any(|backup| backup.filename == filename)
    {
        return Err(AppError::NotFound {
            entity: "backup",
            id: filename.to_string(),
        });
    }
    let path = paths.backups_dir.join(filename);
    verify(&path)?;
    let db_version = schema_version(&path)?;
    let app_version = max_known_version();
    if db_version > app_version {
        return Err(AppError::DatabaseNewerVersion {
            db_version,
            app_version,
        });
    }
    Ok(path)
}

/// Writes down that `filename` is to be restored at the next start.
pub fn schedule(paths: &DbPaths, filename: &str) -> Result<(), AppError> {
    checked(paths, filename)?;
    fs::write(paths.backups_dir.join(PENDING), filename)?;
    Ok(())
}

/// Carries out a restore that was written down, if there is one.
pub fn apply_pending(paths: &DbPaths) -> Option<RestoreNotice> {
    let marker = paths.backups_dir.join(PENDING);
    let filename = fs::read_to_string(&marker).ok()?;
    // Removed first, so that a restore that fails is not tried again at every start.
    let _ = fs::remove_file(&marker);
    let restored = restore(paths, filename.trim());
    if let Err(error) = &restored {
        log::error!("The restore failed: {error}");
    }
    Some(RestoreNotice {
        restored: restored.is_ok(),
        imported: false,
    })
}

fn sidecar(database: &Path, suffix: &str) -> PathBuf {
    let mut name = database.as_os_str().to_os_string();
    name.push(suffix);
    PathBuf::from(name)
}

fn damaged_folder(paths: &DbPaths) -> Result<PathBuf, AppError> {
    let folder = paths.backups_dir.join(format!(
        "damaged_{}",
        Utc::now().format("%Y%m%d_%H%M%S_%3f")
    ));
    fs::create_dir_all(&folder)?;
    Ok(folder)
}

/// Gets the current database out of the way without losing it.
pub fn set_aside(paths: &DbPaths) -> Result<(), AppError> {
    let files = ["", "-wal", "-shm"].map(|suffix| sidecar(&paths.db_path, suffix));
    if verify(&paths.db_path).is_ok() && super::create(paths, BackupKind::BeforeRestore).is_ok() {
        for file in files.iter().filter(|file| file.exists()) {
            fs::remove_file(file)?;
        }
        return Ok(());
    }
    if files.iter().any(|file| file.exists()) {
        let folder = damaged_folder(paths)?;
        for file in files.iter().filter(|file| file.exists()) {
            if let Some(name) = file.file_name() {
                fs::rename(file, folder.join(name))?;
            }
        }
    }
    Ok(())
}

/// Puts back the files the library has lost or that no longer hold what their names say.
fn restore_files(paths: &DbPaths) -> Result<(), AppError> {
    let mut damaged = None;
    for folder in COPIED {
        let copies = paths.backups_dir.join(folder);
        for copy in files_under(&copies)? {
            let Ok(relative) = copy.strip_prefix(&copies) else {
                continue;
            };
            let target = paths.library_dir.join(folder).join(relative);
            if target.exists() {
                if folder != "files" || is_intact(&target) {
                    continue;
                }
                let aside = match &damaged {
                    Some(aside) => aside,
                    None => damaged.insert(damaged_folder(paths)?),
                };
                if let Some(name) = target.file_name() {
                    fs::rename(&target, aside.join(name))?;
                }
            }
            if copy.extension().is_some_and(|ext| ext == "partial") {
                continue;
            }
            if !copy_file(&copy, &target, folder == "files")? {
                log::warn!("The backup copy of a file is damaged and was not restored");
            }
        }
    }
    Ok(())
}

/// Puts the backup in place of the library's database. Nothing may hold the database open.
pub fn restore(paths: &DbPaths, filename: &str) -> Result<(), AppError> {
    let backup = checked(paths, filename)?;
    // Copied first: setting the current database aside may rotate the chosen backup out.
    let staged = sidecar(&paths.db_path, ".restoring");
    fs::copy(backup, &staged)?;
    verify(&staged)?;
    set_aside(paths)?;
    fs::rename(&staged, &paths.db_path)?;
    restore_files(paths)
}

fn is_missing(paths: &DbPaths) -> Result<bool, AppError> {
    let empty = fs::metadata(&paths.db_path).map_or(true, |file| file.len() == 0);
    Ok(empty && !list(&paths.backups_dir)?.is_empty())
}

/// Opens the library at start-up, or says why the person has to choose what happens next.
pub fn open_library(paths: &DbPaths) -> Result<(Db, MigrationReport), RecoveryReason> {
    // Opening an empty path would create a new, empty library over what the backups hold.
    if is_missing(paths).unwrap_or(false) {
        return Err(RecoveryReason::Missing);
    }
    Db::init(paths.clone()).map_err(|error| {
        log::error!("Failed to open the library: {error:?}");
        match error {
            AppError::DatabaseNewerVersion { .. } => RecoveryReason::NewerVersion,
            _ => RecoveryReason::CannotOpen,
        }
    })
}

/// Starts an empty library, keeping the old database in `backups/`.
pub fn start_new(paths: &DbPaths) -> Result<(), AppError> {
    set_aside(paths)?;
    Db::init(paths.clone())?;
    Ok(())
}
