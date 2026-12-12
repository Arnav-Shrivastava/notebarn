// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Going back when a new version does not start (Windows; docs/updater-design.md).
//!
//! Before the installer runs, the app copies its own folder aside and starts a copy of itself as
//! the guard. The new version has to reach its window. If it cannot open the library, crashes, or
//! never starts, the guard puts the old files back, restores the backup when the new version had
//! already changed the database, and starts the old version.
//!
//! The two talk through small files in `updates/`, so a computer that was switched off in the
//! middle is also handled: the new version counts its own unfinished starts.
//!
//! The files are read by two different versions of the app. `pending.json` is written once, by the
//! old one: a newer version that rewrote it could drop a field the guard needs.

use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::OnceLock;
use std::time::{Duration, Instant, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::processes;
use super::settings::folder;
use crate::backups::restore;
use crate::db::paths::DbPaths;
use crate::error::AppError;

/// The first argument that makes the program the guard instead of the app.
pub const GUARD_ARGUMENT: &str = "--update-guard";
/// Not `notebarn.exe`: the installer stops every process of that name.
const GUARD_NAME: &str = "notebarn-update-guard.exe";
/// Starts of a new version that never reached its window before it is given up on.
const MAX_STARTS: u32 = 3;

const REPLACED_BUT_NOT_STARTED: Duration = Duration::from_secs(60);
const NEVER_REPLACED: Duration = Duration::from_secs(5 * 60);
const STARTED_BUT_NOT_FINISHED: Duration = Duration::from_secs(10 * 60);
/// A new program that has a process but has not run yet is being looked at, usually by antivirus.
const HELD: Duration = Duration::from_secs(10 * 60);

/// The lock the running new version holds until it exits, however it exits.
static RUNNING: OnceLock<File> = OnceLock::new();

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Pending {
    pub from: String,
    pub to: String,
    pub install_dir: PathBuf,
    pub exe: PathBuf,
    /// Size and modification time of the program before the installer ran.
    pub exe_stamp: (u64, u64),
    pub schema_version: i64,
    /// File name of the backup taken before the update.
    pub backup: String,
    /// File name the updater gives the installer, in a temporary folder.
    pub installer: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "UpdateNoticeKind")]
pub enum NoticeKind {
    /// The new version did not start; the old one is back.
    RolledBack,
    /// The installer did not replace the program.
    NotInstalled,
}

/// What the person is told after the fact.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "UpdateNotice")]
pub struct Notice {
    pub kind: NoticeKind,
    pub from: String,
    pub to: String,
}

fn pending_file(base: &Path) -> PathBuf {
    folder(base).join("pending.json")
}
fn marker(base: &Path, name: &str) -> PathBuf {
    folder(base).join(name)
}
fn previous(base: &Path) -> PathBuf {
    folder(base).join("previous")
}
fn guard_exe(base: &Path) -> PathBuf {
    folder(base).join("guard").join(GUARD_NAME)
}

pub fn pending(base: &Path) -> Option<Pending> {
    serde_json::from_slice(&fs::read(pending_file(base)).ok()?).ok()
}

fn save_pending(base: &Path, pending: &Pending) -> Result<(), AppError> {
    fs::create_dir_all(folder(base))?;
    let json = serde_json::to_vec_pretty(pending)
        .map_err(|error| AppError::Internal(error.to_string()))?;
    fs::write(pending_file(base), json)?;
    Ok(())
}

/// Forgets an update in progress and the copy of the old version.
pub fn clear(base: &Path) {
    for name in ["pending.json", "starts", "started", "failed", "closed"] {
        let _ = fs::remove_file(marker(base, name));
    }
    let _ = fs::remove_dir_all(previous(base));
    // The guard cannot delete itself; the next start or the next update does.
    let _ = fs::remove_dir_all(folder(base).join("guard"));
}

fn stamp(path: &Path) -> (u64, u64) {
    fs::metadata(path).map_or((0, 0), |file| {
        let modified = file
            .modified()
            .ok()
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .map_or(0, |since| since.as_secs());
        (file.len(), modified)
    })
}

/// A file held open and locked, or `None` when another process holds it.
fn try_lock(path: &Path) -> Option<File> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).ok()?;
    }
    let file = File::options()
        .create(true)
        .truncate(false)
        .write(true)
        .open(path)
        .ok()?;
    file.try_lock().ok()?;
    Some(file)
}

fn is_locked(path: &Path) -> bool {
    try_lock(path).is_none()
}

fn copy_tree(from: &Path, to: &Path) -> std::io::Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_tree(&entry.path(), &target)?;
        } else {
            copy_with_retries(&entry.path(), &target)?;
        }
    }
    Ok(())
}

/// A file that is still being let go of by a process that just ended is tried again.
fn copy_with_retries(from: &Path, to: &Path) -> std::io::Result<()> {
    let mut attempts = 0;
    loop {
        match fs::copy(from, to) {
            Ok(_) => return Ok(()),
            Err(error) if attempts >= 30 => return Err(error),
            Err(_) => {
                attempts += 1;
                std::thread::sleep(Duration::from_millis(500));
            }
        }
    }
}

/// Copies the installed app aside and records what is about to happen. Call before the installer.
pub fn prepare(
    paths: &DbPaths,
    exe: &Path,
    from: &str,
    to: &str,
    backup: &str,
    product: &str,
) -> Result<(), AppError> {
    let base = &paths.base_dir;
    let install_dir = exe
        .parent()
        .ok_or_else(|| AppError::Internal("The program has no folder".to_string()))?;
    clear(base);
    let _ = fs::remove_file(marker(base, "result.json"));
    copy_tree(install_dir, &previous(base))?;
    let guard = guard_exe(base);
    fs::create_dir_all(folder(base).join("guard"))?;
    fs::copy(exe, &guard)?;
    save_pending(
        base,
        &Pending {
            from: from.to_string(),
            to: to.to_string(),
            install_dir: install_dir.to_path_buf(),
            exe: exe.to_path_buf(),
            exe_stamp: stamp(exe),
            schema_version: restore::schema_version(&paths.db_path)?,
            backup: backup.to_string(),
            // The name tauri-plugin-updater writes (`write_to_temp`).
            installer: format!("{product}-{to}-installer.exe"),
        },
    )
}

/// Starts the guard that watches this update.
pub fn spawn(base: &Path) -> Result<(), AppError> {
    Command::new(guard_exe(base))
        .arg(GUARD_ARGUMENT)
        .arg(base)
        .spawn()?;
    Ok(())
}

/// What a starting app has to do about an update in progress.
#[derive(Debug, PartialEq, Eq)]
pub enum Start {
    Continue,
    /// This new version has failed to start too often: hand over to the guard and exit.
    GiveUp,
}

/// Called before the library is opened.
pub fn on_start(base: &Path, running_version: &str) -> Start {
    let Some(update) = pending(base) else {
        // A file this version cannot read is not its to remove while a guard is watching.
        if !pending_file(base).exists() || !is_locked(&marker(base, "guard.lock")) {
            clear(base);
        }
        return Start::Continue;
    };
    if update.to != running_version {
        // The old version again. While the guard is alive the installer may still be working.
        if !is_locked(&marker(base, "guard.lock")) {
            if update.from == running_version {
                record(base, NoticeKind::NotInstalled, &update);
            }
            clear(base);
        }
        return Start::Continue;
    }
    let starts = fs::read_to_string(marker(base, "starts"))
        .ok()
        .and_then(|text| text.trim().parse::<u32>().ok())
        .unwrap_or(0)
        .saturating_add(1);
    if starts > MAX_STARTS {
        let _ = fs::write(marker(base, "failed"), b"");
        return Start::GiveUp;
    }
    if let Err(error) = fs::write(marker(base, "starts"), starts.to_string()) {
        log::error!("Could not note the start of the new version: {error}");
    }
    let _ = fs::remove_file(marker(base, "closed"));
    if let Some(lock) = try_lock(&marker(base, "running.lock")) {
        let _ = RUNNING.set(lock);
    }
    let _ = fs::write(marker(base, "started"), std::process::id().to_string());
    Start::Continue
}

/// The new version cannot open the library.
pub fn on_failure(base: &Path) -> bool {
    let waiting = pending(base).is_some();
    if waiting {
        let _ = fs::write(marker(base, "failed"), b"");
    }
    waiting
}

/// The new version reached its window: the update is done.
pub fn on_ready(base: &Path, running_version: &str) {
    if pending(base).is_some_and(|update| update.to == running_version) {
        clear(base);
    }
}

/// The person closed the window before the new version was confirmed. Not a failure.
pub fn on_close(base: &Path) {
    if pending(base).is_some() {
        let _ = fs::write(marker(base, "closed"), b"");
    }
}

fn record(base: &Path, kind: NoticeKind, update: &Pending) {
    let notice = Notice {
        kind,
        from: update.from.clone(),
        to: update.to.clone(),
    };
    if let Ok(json) = serde_json::to_vec(&notice) {
        let _ = fs::create_dir_all(folder(base));
        let _ = fs::write(marker(base, "result.json"), json);
    }
}

/// The notice of the last update, once.
pub fn take_notice(base: &Path) -> Option<Notice> {
    let path = marker(base, "result.json");
    let notice = serde_json::from_slice(&fs::read(&path).ok()?).ok()?;
    let _ = fs::remove_file(path);
    Some(notice)
}

/// What the guard sees.
#[derive(Debug, Clone, Copy, Default)]
pub struct Seen {
    pub pending: bool,
    pub failed: bool,
    pub closed: bool,
    pub started: bool,
    pub running: bool,
    pub replaced: bool,
    /// The new program has a process that has not recorded its start.
    pub held: bool,
    /// The installer has a process.
    pub installing: bool,
    /// How long the guard has been watching.
    pub watched: Duration,
    pub replaced_for: Duration,
    pub started_for: Duration,
    /// Set once the guard started the new program itself.
    pub launched_for: Option<Duration>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Step {
    Wait,
    Stop,
    LaunchNew,
    RollBack,
    GiveUpWaiting,
}

pub fn decide(seen: &Seen) -> Step {
    if !seen.pending {
        return Step::Stop;
    }
    if seen.failed {
        return Step::RollBack;
    }
    if seen.started {
        return match (seen.closed, seen.running) {
            (true, _) => Step::Stop,
            (false, false) => Step::RollBack,
            (false, true) if seen.started_for > STARTED_BUT_NOT_FINISHED => Step::RollBack,
            _ => Step::Wait,
        };
    }
    if !seen.replaced {
        // An antivirus can hold the installer too, so a live one is waited for longer.
        let limit = if seen.installing {
            HELD
        } else {
            NEVER_REPLACED
        };
        return if seen.watched > limit {
            Step::GiveUpWaiting
        } else {
            Step::Wait
        };
    }
    // Not a failure yet: an antivirus can keep a program it has never seen from running for
    // minutes. Undoing the update then would throw away a good version.
    if seen.held && seen.replaced_for <= HELD {
        return Step::Wait;
    }
    if seen.held {
        return Step::RollBack;
    }
    match seen.launched_for {
        Some(since) if since > REPLACED_BUT_NOT_STARTED => Step::RollBack,
        None if seen.replaced_for > REPLACED_BUT_NOT_STARTED => Step::LaunchNew,
        _ => Step::Wait,
    }
}

fn stop_new_version(base: &Path) {
    let lock = marker(base, "running.lock");
    if !is_locked(&lock) {
        return;
    }
    // The lock is held, so the process that wrote this number is still the one running.
    let started = fs::read_to_string(marker(base, "started"))
        .ok()
        .and_then(|text| text.trim().parse::<u32>().ok());
    // Never itself.
    if started == Some(std::process::id()) {
        return;
    }
    if let Some(pid) = started {
        processes::terminate(pid);
    }
    let since = Instant::now();
    while is_locked(&lock) && since.elapsed() < Duration::from_secs(30) {
        std::thread::sleep(Duration::from_millis(200));
    }
}

fn installer_processes(update: &Pending) -> Vec<u32> {
    processes::named(&update.installer, &std::env::temp_dir())
}

/// An installer that is left alive could run later, with nothing watching what it installs.
fn stop_installer(update: &Pending) {
    installer_processes(update)
        .into_iter()
        .for_each(processes::terminate);
}

/// Puts the old version back. The library is restored only when the new version had changed the
/// database's shape, so nothing written by the old version is lost.
pub fn roll_back(paths: &DbPaths) -> Result<(), AppError> {
    match pending(&paths.base_dir) {
        Some(update) => undo(paths, &update),
        None => Ok(()),
    }
}

/// The guard passes what it read when it started, so nothing the new version writes can change it.
fn undo(paths: &DbPaths, update: &Pending) -> Result<(), AppError> {
    let base = &paths.base_dir;
    stop_installer(update);
    stop_new_version(base);
    // A program that never recorded a start still holds its file.
    if !marker(base, "started").exists() {
        processes::running(&update.exe)
            .into_iter()
            .for_each(processes::terminate);
    }
    copy_tree(&previous(base), &update.install_dir)?;
    if restore::schema_version(&paths.db_path).is_ok_and(|now| now > update.schema_version) {
        restore::schedule(paths, &update.backup)?;
    }
    record(base, NoticeKind::RolledBack, update);
    clear(base);
    Ok(())
}

/// The whole life of the guard process.
pub fn run(base: PathBuf) {
    let Ok(paths) = DbPaths::from_base_dir(base) else {
        return;
    };
    let base = &paths.base_dir;
    let Some(_alone) = try_lock(&marker(base, "guard.lock")) else {
        return;
    };
    let Some(update) = pending(base) else {
        return;
    };
    let watching = Instant::now();
    let mut replaced_at = None;
    let mut started_at = None;
    let mut launched_at: Option<Instant> = None;
    let mut looked_at: Option<Instant> = None;
    let mut held = false;
    let mut installing = false;
    loop {
        let replaced = stamp(&update.exe) != update.exe_stamp;
        let started = marker(base, "started").exists();
        if replaced {
            replaced_at.get_or_insert_with(Instant::now);
        }
        if started {
            started_at.get_or_insert_with(Instant::now);
        }
        // Listing processes costs more than reading a file, so not on every turn.
        if !started && looked_at.is_none_or(|at| at.elapsed() > Duration::from_secs(2)) {
            if replaced {
                held = !processes::running(&update.exe).is_empty();
            } else {
                installing = !installer_processes(&update).is_empty();
            }
            looked_at = Some(Instant::now());
        }
        let seen = Seen {
            held: held && !started,
            installing: installing && !replaced,
            // Whether it can still be read is not the question: the guard has its own copy.
            pending: pending_file(base).exists(),
            failed: marker(base, "failed").exists(),
            closed: marker(base, "closed").exists(),
            started,
            running: is_locked(&marker(base, "running.lock")),
            replaced,
            watched: watching.elapsed(),
            replaced_for: replaced_at.map_or(Duration::ZERO, |at: Instant| at.elapsed()),
            started_for: started_at.map_or(Duration::ZERO, |at: Instant| at.elapsed()),
            launched_for: launched_at.map(|at| at.elapsed()),
        };
        match decide(&seen) {
            Step::Wait => std::thread::sleep(Duration::from_millis(500)),
            Step::Stop => return,
            Step::LaunchNew => {
                let _ = Command::new(&update.exe).spawn();
                launched_at = Some(Instant::now());
            }
            Step::RollBack => {
                if let Err(error) = undo(&paths, &update) {
                    // The copy of the old version stays, for a person to put back by hand.
                    let _ = fs::write(marker(base, "rollback-failed.txt"), error.to_string());
                    return;
                }
                let _ = Command::new(&update.exe).spawn();
                return;
            }
            Step::GiveUpWaiting => {
                stop_installer(&update);
                record(base, NoticeKind::NotInstalled, &update);
                clear(base);
                let _ = Command::new(&update.exe).spawn();
                return;
            }
        }
    }
}

/// When the program was started as the guard, the folder it was given.
pub fn guard_argument<I: IntoIterator<Item = std::ffi::OsString>>(args: I) -> Option<PathBuf> {
    let mut args = args.into_iter().skip(1);
    if args.next()? != GUARD_ARGUMENT {
        return None;
    }
    args.next().map(PathBuf::from)
}

#[cfg(test)]
mod tests;
