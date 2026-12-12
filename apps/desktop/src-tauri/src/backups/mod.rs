// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Local backups: checked database snapshots in `backups/`, with a copy of the library's files
//! beside them. Stored files are named by their content, so each one is copied once.
//!
//! A snapshot gets its real name only after it passed SQLite's check and its files were copied, so
//! everything in the list can be restored.

pub mod commands;
pub mod restore;

use crate::db::paths::DbPaths;
use crate::error::AppError;
use crate::filestore::compute_file_sha256;
use chrono::{Datelike, NaiveDate, Utc};
use rusqlite::backup::{Backup, StepResult};
use rusqlite::{Connection, OpenFlags};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

/// How many backups made before a risky step (a migration, an emptied Trash, "Back up now") stay.
pub const MAX_BACKUPS_TO_KEEP: usize = 5;
const BEFORE_RESTORE_TO_KEEP: usize = 3;
const DAYS_KEPT: usize = 7;
const WEEKS_KEPT: usize = 4;
const AUTOMATIC_EVERY: Duration = Duration::from_secs(24 * 60 * 60);

/// One backup at a time, so two never write the same copy of a file.
static BUSY: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub enum BackupKind {
    Automatic,
    BeforeChange,
    BeforeRestore,
}

impl BackupKind {
    const ALL: [Self; 3] = [Self::Automatic, Self::BeforeChange, Self::BeforeRestore];

    fn prefix(self) -> &'static str {
        match self {
            Self::Automatic => "notebarn_auto_",
            Self::BeforeChange => "notebarn_backup_",
            Self::BeforeRestore => "notebarn_pre_restore_",
        }
    }
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct BackupInfo {
    pub filename: String,
    pub created_at: String,
    pub size_bytes: u64,
    pub kind: BackupKind,
}

impl BackupInfo {
    /// The date and time part of the name, which orders backups of every kind.
    fn stamp(&self) -> &str {
        &self.filename[self.kind.prefix().len()..]
    }
}

pub fn create(paths: &DbPaths, kind: BackupKind) -> Result<PathBuf, AppError> {
    if !paths.db_path.exists() {
        return Err(AppError::NotFound {
            entity: "database_file",
            id: paths.db_path.to_string_lossy().to_string(),
        });
    }
    paths.ensure_dirs()?;
    let _one_at_a_time = BUSY.lock().unwrap_or_else(|poisoned| poisoned.into_inner());

    let target = free_name(&paths.backups_dir, kind);
    let partial = target.with_extension("db.partial");
    let made = snapshot(&paths.db_path, &partial)
        .and_then(|()| copy_library_files(paths))
        .and_then(|()| fs::rename(&partial, &target).map_err(AppError::from));
    if let Err(error) = made {
        let _ = fs::remove_file(&partial);
        return Err(error);
    }
    log::info!("Created a backup at {target:?}");

    prune(paths)?;
    Ok(target)
}

fn free_name(backups_dir: &Path, kind: BackupKind) -> PathBuf {
    loop {
        let stamp = Utc::now().format("%Y%m%d_%H%M%S_%3f");
        let path = backups_dir.join(format!("{}{stamp}.db", kind.prefix()));
        if !path.exists() {
            return path;
        }
        std::thread::sleep(Duration::from_millis(1));
    }
}

/// Copies the database as it is at one moment, through SQLite, so that what is still in the
/// write-ahead log is included, and checks the copy.
pub(crate) fn snapshot(source: &Path, target: &Path) -> Result<(), AppError> {
    copy_database(source, target)?;
    verify(target)
}

/// Copies an open database through SQLite, as a single file.
pub(crate) fn copy_database(source: &Path, target: &Path) -> Result<(), AppError> {
    let _ = fs::remove_file(target);
    {
        let from = Connection::open_with_flags(source, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
        from.busy_timeout(Duration::from_secs(10))?;
        let mut to = Connection::open(target)?;
        {
            let backup = Backup::new(&from, &mut to)?;
            let mut attempts = 0;
            // One step copies a single state; with a write-ahead log the app can keep writing.
            while backup.step(-1)? != StepResult::Done {
                attempts += 1;
                if attempts > 200 {
                    return Err(AppError::Internal("The database stayed busy".to_string()));
                }
                std::thread::sleep(Duration::from_millis(50));
            }
        }
        // A backup is a single file.
        to.query_row("PRAGMA journal_mode = DELETE", [], |row| {
            row.get::<_, String>(0)
        })?;
    }
    Ok(())
}

/// Fails unless the file is a database that holds tables and passes SQLite's check.
pub fn verify(path: &Path) -> Result<(), AppError> {
    let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    let mut statement = conn.prepare("PRAGMA quick_check")?;
    let problems = statement
        .query_map([], |row| row.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?;
    if problems != ["ok"] {
        return Err(AppError::IntegrityCheckFailed(problems.join("; ")));
    }
    let tables: i64 = conn.query_row(
        "SELECT count(*) FROM sqlite_master WHERE type = 'table'",
        [],
        |row| row.get(0),
    )?;
    if tables == 0 {
        return Err(AppError::IntegrityCheckFailed(
            "the database is empty".to_string(),
        ));
    }
    Ok(())
}

/// Every backup, newest first.
pub fn list(backups_dir: &Path) -> Result<Vec<BackupInfo>, AppError> {
    let mut backups = Vec::new();
    if !backups_dir.exists() {
        return Ok(backups);
    }
    for entry in fs::read_dir(backups_dir)? {
        let entry = entry?;
        if !entry.file_type()?.is_file() {
            continue;
        }
        let Ok(filename) = entry.file_name().into_string() else {
            continue;
        };
        let Some(kind) = BackupKind::ALL
            .into_iter()
            .find(|kind| filename.starts_with(kind.prefix()) && filename.ends_with(".db"))
        else {
            continue;
        };
        let metadata = entry.metadata()?;
        let modified: chrono::DateTime<Utc> = metadata
            .modified()
            .map(chrono::DateTime::from)
            .unwrap_or_else(|_| Utc::now());
        backups.push(BackupInfo {
            filename,
            created_at: modified.to_rfc3339(),
            size_bytes: metadata.len(),
            kind,
        });
    }
    backups.sort_by(|a, b| b.stamp().cmp(a.stamp()));
    Ok(backups)
}

/// The disk space everything in the backups folder takes: the database snapshots and the copies of
/// the library's files.
pub fn disk_use(backups_dir: &Path) -> Result<u64, AppError> {
    let mut total = 0;
    for file in files_under(backups_dir)? {
        total += fs::metadata(file)?.len();
    }
    Ok(total)
}

/// The automatic backups to keep: the newest of each of the last days that have one, and the newest
/// of each of the last weeks. `newest_first` pairs each name with the day it was made.
fn automatic_to_keep(newest_first: &[(NaiveDate, &str)]) -> HashSet<String> {
    let mut days = Vec::new();
    let mut weeks = Vec::new();
    let mut keep = HashSet::new();
    for (day, name) in newest_first {
        if days.len() < DAYS_KEPT && !days.contains(day) {
            days.push(*day);
            keep.insert((*name).to_string());
        }
        let week = (day.iso_week().year(), day.iso_week().week());
        if weeks.len() < WEEKS_KEPT && !weeks.contains(&week) {
            weeks.push(week);
            keep.insert((*name).to_string());
        }
    }
    keep
}

/// Removes backups past their retention, then the file copies no remaining backup needs.
pub fn prune(paths: &DbPaths) -> Result<(), AppError> {
    let backups = list(&paths.backups_dir)?;
    // A name whose date cannot be read is never removed.
    let dated: Vec<(NaiveDate, &str)> = backups
        .iter()
        .filter(|backup| backup.kind == BackupKind::Automatic)
        .filter_map(|backup| {
            let day = NaiveDate::parse_from_str(backup.stamp().get(..8)?, "%Y%m%d").ok()?;
            Some((day, backup.filename.as_str()))
        })
        .collect();
    let keep = automatic_to_keep(&dated);
    let mut remove: Vec<&str> = dated
        .iter()
        .map(|(_, name)| *name)
        .filter(|name| !keep.contains(*name))
        .collect();
    for (kind, limit) in [
        (BackupKind::BeforeChange, MAX_BACKUPS_TO_KEEP),
        (BackupKind::BeforeRestore, BEFORE_RESTORE_TO_KEEP),
    ] {
        remove.extend(
            backups
                .iter()
                .filter(|backup| backup.kind == kind)
                .skip(limit)
                .map(|backup| backup.filename.as_str()),
        );
    }
    if remove.is_empty() {
        return Ok(());
    }
    for name in remove {
        log::info!("Removing an old backup: {name}");
        let _ = fs::remove_file(paths.backups_dir.join(name));
    }
    prune_file_copies(paths)
}

fn prune_file_copies(paths: &DbPaths) -> Result<(), AppError> {
    let mut databases = vec![paths.db_path.clone()];
    databases.extend(
        list(&paths.backups_dir)?
            .into_iter()
            .map(|backup| paths.backups_dir.join(backup.filename)),
    );
    let mut needed = HashSet::new();
    for database in databases {
        // If any of them cannot be read, what it needs is unknown, so nothing is removed.
        match stored_paths(&database) {
            Ok(paths) => needed.extend(paths),
            Err(error) => {
                log::warn!("Kept every file copy: a database could not be read: {error}");
                return Ok(());
            }
        }
    }
    let root = paths.backups_dir.join("files");
    for file in files_under(&root)? {
        let Ok(relative) = file.strip_prefix(&paths.backups_dir) else {
            continue;
        };
        if !needed.contains(&relative.to_string_lossy().replace('\\', "/")) {
            fs::remove_file(&file)?;
        }
    }
    Ok(())
}

fn stored_paths(database: &Path) -> Result<Vec<String>, AppError> {
    let conn = Connection::open_with_flags(database, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    let mut statement = conn.prepare("SELECT storage_path FROM blob")?;
    let paths = statement
        .query_map([], |row| row.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(paths)
}

/// The folders of the library that a backup copies. The rest can be made again.
const COPIED: [&str; 2] = ["files", "styles"];

pub(crate) fn files_under(folder: &Path) -> Result<Vec<PathBuf>, AppError> {
    let mut found = Vec::new();
    let mut folders = vec![folder.to_path_buf()];
    while let Some(folder) = folders.pop() {
        if !folder.is_dir() {
            continue;
        }
        for entry in fs::read_dir(folder)? {
            let entry = entry?;
            let kind = entry.file_type()?;
            if kind.is_dir() {
                folders.push(entry.path());
            } else if kind.is_file() {
                found.push(entry.path());
            }
        }
    }
    Ok(found)
}

/// Whether a file in `files/` still holds what its name says it holds.
fn is_intact(file: &Path) -> bool {
    let Some(name) = file.file_stem().and_then(|stem| stem.to_str()) else {
        return false;
    };
    compute_file_sha256(file).is_ok_and(|(sha256, _)| sha256 == name)
}

fn partial_beside(target: &Path) -> PathBuf {
    let mut name = target.file_name().unwrap_or_default().to_os_string();
    name.push(".partial");
    target.with_file_name(name)
}

/// Copies through a temporary name, so a half-written file never takes the real one's place.
/// With `checked`, a copy that does not match its name is thrown away and `false` returned.
fn copy_file(source: &Path, target: &Path, checked: bool) -> Result<bool, AppError> {
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent)?;
    }
    let partial = partial_beside(target);
    fs::copy(source, &partial)?;
    if checked {
        let name = target.file_stem().and_then(|stem| stem.to_str());
        let (sha256, _) = compute_file_sha256(&partial)?;
        if name != Some(sha256.as_str()) {
            fs::remove_file(&partial)?;
            return Ok(false);
        }
    }
    fs::rename(&partial, target)?;
    Ok(true)
}

fn copy_library_files(paths: &DbPaths) -> Result<(), AppError> {
    for folder in COPIED {
        let source_root = paths.library_dir.join(folder);
        for source in files_under(&source_root)? {
            let Ok(relative) = source.strip_prefix(&source_root) else {
                continue;
            };
            let target = paths.backups_dir.join(folder).join(relative);
            let size = fs::metadata(&source)?.len();
            let have_it = fs::metadata(&target).is_ok_and(|copy| copy.len() == size);
            // Styles can be edited in place, so they are copied again every time.
            if have_it && folder == "files" {
                continue;
            }
            if !copy_file(&source, &target, folder == "files")? {
                log::warn!("A stored file is damaged; the earlier copy of it is kept");
            }
        }
    }
    Ok(())
}

/// Whether the last automatic backup is old enough for another.
fn automatic_is_due(backups_dir: &Path) -> bool {
    let newest = list(backups_dir).ok().and_then(|backups| {
        backups
            .into_iter()
            .find(|backup| backup.kind == BackupKind::Automatic)
    });
    let Some(newest) = newest else {
        return true;
    };
    chrono::DateTime::parse_from_rfc3339(&newest.created_at).map_or(true, |made| {
        (Utc::now() - made.with_timezone(&Utc))
            .to_std()
            .is_ok_and(|age| age >= AUTOMATIC_EVERY)
    })
}

/// Makes a backup a day while the app is open, starting a little after it opens.
pub fn start_automatic(paths: DbPaths) {
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(20));
        loop {
            if automatic_is_due(&paths.backups_dir) {
                if let Err(error) = create(&paths, BackupKind::Automatic) {
                    log::warn!("The automatic backup failed: {error}");
                }
            }
            std::thread::sleep(Duration::from_secs(60 * 60));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn days(first: u32, count: u32) -> Vec<(NaiveDate, String)> {
        (first..first + count)
            .rev()
            .map(|day| {
                let date = NaiveDate::from_ymd_opt(2026, 1, 1).unwrap()
                    + chrono::Days::new(u64::from(day));
                (date, format!("day-{day}"))
            })
            .collect()
    }

    #[test]
    fn a_week_of_days_and_a_month_of_weeks_are_kept() {
        let owned = days(0, 60);
        let borrowed: Vec<(NaiveDate, &str)> = owned
            .iter()
            .map(|(date, name)| (*date, name.as_str()))
            .collect();
        let mut kept: Vec<String> = automatic_to_keep(&borrowed).into_iter().collect();
        kept.sort_by_key(|name| name[4..].parse::<u32>().unwrap());
        // 2026-01-01 is a Thursday, so day 59 is a Sunday: the last seven days are one week, and
        // three more Sundays follow it back.
        let expected = [38, 45, 52, 53, 54, 55, 56, 57, 58, 59].map(|day| format!("day-{day}"));
        assert_eq!(kept, expected);
    }

    #[test]
    fn the_space_used_counts_snapshots_and_file_copies() {
        let dir = tempfile::tempdir().unwrap();
        let backups = dir.path().join("backups");
        assert_eq!(disk_use(&backups).unwrap(), 0);
        fs::create_dir_all(backups.join("files/ab")).unwrap();
        fs::write(
            backups.join("notebarn_auto_20260101_000000_000.db"),
            [0; 40],
        )
        .unwrap();
        fs::write(backups.join("files/ab/paper.pdf"), [0; 2]).unwrap();
        assert_eq!(disk_use(&backups).unwrap(), 42);
    }

    #[test]
    fn two_backups_on_one_day_count_once() {
        let date = NaiveDate::from_ymd_opt(2026, 1, 5).unwrap();
        let kept = automatic_to_keep(&[(date, "later"), (date, "earlier")]);
        assert_eq!(kept.into_iter().collect::<Vec<_>>(), ["later"]);
    }
}
