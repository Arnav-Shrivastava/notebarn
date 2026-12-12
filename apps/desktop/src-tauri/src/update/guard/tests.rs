// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use super::*;
use crate::backups::{self, BackupKind};
use crate::db::Db;

const MINUTE: Duration = Duration::from_secs(60);

fn watching() -> Seen {
    Seen {
        pending: true,
        ..Seen::default()
    }
}

#[test]
fn the_guard_leaves_when_the_update_is_confirmed_or_the_person_closed_the_window() {
    assert_eq!(decide(&Seen::default()), Step::Stop);
    let closed = Seen {
        started: true,
        closed: true,
        ..watching()
    };
    assert_eq!(decide(&closed), Step::Stop);
}

#[test]
fn a_new_version_that_fails_crashes_or_hangs_is_rolled_back() {
    let failed = Seen {
        failed: true,
        ..watching()
    };
    assert_eq!(decide(&failed), Step::RollBack);
    let crashed = Seen {
        started: true,
        running: false,
        ..watching()
    };
    assert_eq!(decide(&crashed), Step::RollBack);
    let running = Seen {
        started: true,
        running: true,
        started_for: MINUTE,
        ..watching()
    };
    assert_eq!(decide(&running), Step::Wait);
    assert_eq!(
        decide(&Seen {
            started_for: 11 * MINUTE,
            ..running
        }),
        Step::RollBack
    );
}

#[test]
fn a_replaced_program_that_never_starts_is_started_once_and_then_rolled_back() {
    let replaced = Seen {
        replaced: true,
        replaced_for: 2 * MINUTE,
        ..watching()
    };
    assert_eq!(decide(&replaced), Step::LaunchNew);
    let launched = |since| Seen {
        launched_for: Some(since),
        ..replaced
    };
    assert_eq!(decide(&launched(Duration::from_secs(5))), Step::Wait);
    assert_eq!(decide(&launched(2 * MINUTE)), Step::RollBack);
}

// Seen on 2026-12-11: Norton 360 kept an unsigned new version suspended for minutes after the
// installer started it.
#[test]
fn a_new_program_that_is_being_held_is_waited_for_not_undone() {
    let held = Seen {
        replaced: true,
        held: true,
        replaced_for: 5 * MINUTE,
        ..watching()
    };
    assert_eq!(decide(&held), Step::Wait);
    assert_eq!(
        decide(&Seen {
            launched_for: Some(5 * MINUTE),
            ..held
        }),
        Step::Wait
    );
    assert_eq!(
        decide(&Seen {
            replaced_for: 11 * MINUTE,
            ..held
        }),
        Step::RollBack
    );
}

#[test]
fn an_installer_that_never_replaces_the_program_is_given_up_on() {
    let waiting = Seen {
        watched: MINUTE,
        ..watching()
    };
    assert_eq!(decide(&waiting), Step::Wait);
    assert_eq!(
        decide(&Seen {
            watched: 6 * MINUTE,
            ..watching()
        }),
        Step::GiveUpWaiting
    );
}

// Seen on 2026-12-11: Norton 360 held an installer for over five minutes. The guard gave up while
// it was still alive, so it could have run later with nothing watching.
#[test]
fn an_installer_that_is_still_alive_is_waited_for_longer() {
    let installing = Seen {
        installing: true,
        watched: 6 * MINUTE,
        ..watching()
    };
    assert_eq!(decide(&installing), Step::Wait);
    assert_eq!(
        decide(&Seen {
            watched: 11 * MINUTE,
            ..installing
        }),
        Step::GiveUpWaiting
    );
}

/// An installed app and a library in a temporary folder.
struct Installed {
    _root: tempfile::TempDir,
    paths: DbPaths,
    exe: PathBuf,
}

fn installed() -> Installed {
    let root = tempfile::tempdir().expect("tempdir");
    let install = root.path().join("app");
    fs::create_dir_all(install.join("resources")).expect("folders");
    fs::write(install.join("guard-test-program.exe"), b"old program").expect("exe");
    fs::write(install.join("resources/data.txt"), b"old data").expect("resource");
    let paths = DbPaths::from_base_dir(root.path().join("data")).expect("paths");
    drop(Db::init(paths.clone()).expect("library"));
    let exe = install.join("guard-test-program.exe");
    Installed {
        _root: root,
        paths,
        exe,
    }
}

fn start_update(app: &Installed) {
    let backup = backups::create(&app.paths, BackupKind::BeforeChange).expect("backup");
    let name = backup.file_name().unwrap().to_str().unwrap().to_string();
    prepare(&app.paths, &app.exe, "1.0.0", "1.1.0", &name, "Test").expect("prepare");
}

/// What the installer and a new version with a database migration would do.
fn install_new_version(app: &Installed, migrate: bool) {
    fs::write(&app.exe, b"new program, longer").expect("replace exe");
    fs::write(app.exe.with_file_name("resources").join("data.txt"), b"new").expect("replace");
    if migrate {
        let conn = rusqlite::Connection::open(&app.paths.db_path).expect("open");
        conn.execute(
            "INSERT INTO schema_migrations (version, name, applied_at) VALUES (9999, 'new', 'now')",
            [],
        )
        .expect("a newer schema");
    }
}

#[test]
fn rolling_back_restores_the_old_files_and_the_library_a_new_version_had_changed() {
    let app = installed();
    let base = app.paths.base_dir.clone();
    start_update(&app);
    install_new_version(&app, true);
    assert_eq!(on_start(&base, "1.1.0"), Start::Continue);
    assert!(on_failure(&base));

    roll_back(&app.paths).expect("roll back");

    assert_eq!(fs::read(&app.exe).unwrap(), b"old program");
    assert_eq!(
        fs::read(app.exe.with_file_name("resources").join("data.txt")).unwrap(),
        b"old data"
    );
    // The old version restores the backup at its next start, as for any restore.
    restore::apply_pending(&app.paths).expect("a restore was scheduled");
    assert!(restore::schema_version(&app.paths.db_path).unwrap() < 9999);
    assert!(restore::open_library(&app.paths).is_ok());
    assert_eq!(
        take_notice(&base),
        Some(Notice {
            kind: NoticeKind::RolledBack,
            from: "1.0.0".to_string(),
            to: "1.1.0".to_string(),
        })
    );
    assert_eq!(take_notice(&base), None, "told once");
    assert!(pending(&base).is_none());
}

#[test]
fn rolling_back_leaves_the_library_alone_when_its_shape_did_not_change() {
    let app = installed();
    start_update(&app);
    install_new_version(&app, false);
    roll_back(&app.paths).expect("roll back");
    assert!(
        restore::apply_pending(&app.paths).is_none(),
        "nothing to restore"
    );
}

#[test]
fn a_new_version_that_reaches_its_window_ends_the_update() {
    let app = installed();
    let base = app.paths.base_dir.clone();
    start_update(&app);
    install_new_version(&app, false);
    assert_eq!(on_start(&base, "1.1.0"), Start::Continue);
    on_ready(&base, "1.1.0");
    assert!(pending(&base).is_none());
    assert!(!previous(&base).exists(), "the old copy is removed");
    assert_eq!(take_notice(&base), None);
}

#[test]
fn a_new_version_that_never_reaches_its_window_gives_up_after_three_starts() {
    let app = installed();
    let base = app.paths.base_dir.clone();
    start_update(&app);
    for _ in 0..MAX_STARTS {
        assert_eq!(on_start(&base, "1.1.0"), Start::Continue);
    }
    assert_eq!(on_start(&base, "1.1.0"), Start::GiveUp);
    assert!(marker(&base, "failed").exists());
}

// Seen on 2026-12-11: a new version rewrote pending.json without a field the guard needed. The
// guard could not read it, took the update to be over and left a broken version in place.
#[test]
fn nothing_a_new_version_writes_can_stop_the_roll_back() {
    let app = installed();
    start_update(&app);
    let base = app.paths.base_dir.clone();
    let written = fs::read(folder(&base).join("pending.json")).expect("pending");
    let read_by_the_guard = pending(&base).expect("pending");
    install_new_version(&app, false);
    assert_eq!(on_start(&base, "1.1.0"), Start::Continue);
    assert_eq!(
        fs::read(folder(&base).join("pending.json")).expect("pending"),
        written
    );

    fs::write(
        folder(&base).join("pending.json"),
        b"{\"another\": \"format\"}",
    )
    .expect("rewrite");
    undo(&app.paths, &read_by_the_guard).expect("roll back");
    assert_eq!(fs::read(&app.exe).unwrap(), b"old program");
    assert!(pending(&base).is_none());
}

#[test]
fn a_file_this_version_cannot_read_is_left_for_the_guard_that_wrote_it() {
    let app = installed();
    start_update(&app);
    let base = app.paths.base_dir.clone();
    let file = folder(&base).join("pending.json");
    fs::write(&file, b"{\"from\": 1}").expect("another format");

    let guard = try_lock(&marker(&base, "guard.lock")).expect("a guard is watching");
    assert_eq!(on_start(&base, "1.1.0"), Start::Continue);
    assert!(file.exists());

    drop(guard);
    assert_eq!(on_start(&base, "1.1.0"), Start::Continue);
    assert!(!file.exists());
}

// The format released versions write. A later version has to keep reading it: change this test
// only by adding to it.
#[test]
fn the_pending_file_of_an_older_version_can_still_be_read() {
    let written = r#"{
        "from": "1.0.0",
        "to": "1.1.0",
        "installDir": "C:\\app",
        "exe": "C:\\app\\notebarn.exe",
        "exeStamp": [10, 20],
        "schemaVersion": 26,
        "backup": "backup.db",
        "installer": "Notebarn-1.1.0-installer.exe"
    }"#;
    let read: Pending = serde_json::from_str(written).expect("version 1 format");
    assert_eq!((read.to.as_str(), read.schema_version), ("1.1.0", 26));
}

#[test]
fn the_old_version_starting_again_says_the_update_was_not_installed() {
    let app = installed();
    let base = app.paths.base_dir.clone();
    start_update(&app);
    assert_eq!(on_start(&base, "1.0.0"), Start::Continue);
    assert_eq!(
        take_notice(&base).map(|n| n.kind),
        Some(NoticeKind::NotInstalled)
    );
    assert!(pending(&base).is_none());
}

#[test]
fn only_the_first_argument_makes_the_program_the_guard() {
    let args = |list: &[&str]| list.iter().map(Into::into).collect::<Vec<_>>();
    assert_eq!(
        guard_argument(args(&["app", GUARD_ARGUMENT, "folder"])),
        Some(PathBuf::from("folder"))
    );
    assert_eq!(guard_argument(args(&["app"])), None);
    assert_eq!(
        guard_argument(args(&["app", "notebarn://x", GUARD_ARGUMENT])),
        None
    );
    assert_eq!(guard_argument(args(&["app", GUARD_ARGUMENT])), None);
}
