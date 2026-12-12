// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Restoring a library that has been deliberately broken, and what a backup holds.

use std::collections::BTreeMap;
use std::fs;
use std::io::{Seek, SeekFrom, Write};
use std::path::Path;

use notebarn_lib::backups::restore::{
    apply_pending, open_library, schedule, start_new, RecoveryReason, RestoreNotice,
};
use notebarn_lib::backups::{self, BackupKind};
use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::filestore::store_bytes;
use notebarn_lib::importers::execute_import;
use notebarn_lib::models::workspace::CreateWorkspaceInput;
use rusqlite::Connection;

struct Library {
    _root: tempfile::TempDir,
    paths: DbPaths,
}

/// What a person would notice missing: their references and their files.
#[derive(Debug, PartialEq)]
struct Contents {
    titles: Vec<String>,
    files: BTreeMap<String, Vec<u8>>,
}

fn workspace(db: &Db, name: &str) -> String {
    create_workspace(
        db,
        CreateWorkspaceInput {
            name: name.to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .unwrap()
    .id
}

/// 300 references and 12 stored files, and nothing holding the database open.
fn library() -> Library {
    let root = tempfile::tempdir().unwrap();
    let paths = DbPaths::from_base_dir(root.path().join("app")).unwrap();
    let (db, _) = Db::init(paths.clone()).unwrap();
    let id = workspace(&db, "Thesis");
    let ris: String = (0..300)
        .map(|n| {
            format!("TY  - JOUR\nAU  - Author, A.\nTI  - Paper {n}\nDO  - 10.5555/{n}\nER  - \n")
        })
        .collect();
    db.with_writer(|conn| {
        execute_import(conn, &paths.library_dir, &id, "ris", &ris)?;
        for n in 0..12 {
            let bytes = format!("%PDF-1.4 file number {n}").into_bytes();
            store_bytes(
                &paths.library_dir,
                conn,
                &id,
                &bytes,
                "paper.pdf",
                "application/pdf",
            )?;
        }
        Ok(())
    })
    .unwrap();
    Library { _root: root, paths }
}

fn contents(paths: &DbPaths) -> Contents {
    let conn = Connection::open(&paths.db_path).unwrap();
    let mut statement = conn
        .prepare("SELECT title FROM reference ORDER BY title")
        .unwrap();
    let titles = statement
        .query_map([], |row| row.get(0))
        .unwrap()
        .collect::<Result<Vec<String>, _>>()
        .unwrap();
    let mut statement = conn.prepare("SELECT storage_path FROM blob").unwrap();
    let files = statement
        .query_map([], |row| row.get::<_, String>(0))
        .unwrap()
        .map(|path| {
            let path = path.unwrap();
            let bytes = fs::read(paths.library_dir.join(&path)).unwrap_or_default();
            (path, bytes)
        })
        .collect();
    Contents { titles, files }
}

fn name_of(path: &Path) -> String {
    path.file_name().unwrap().to_str().unwrap().to_string()
}

fn backed_up(paths: &DbPaths) -> String {
    name_of(&backups::create(paths, BackupKind::BeforeChange).unwrap())
}

/// Overwrites a stretch of the middle of the database with noise.
fn scribble_on(path: &Path) {
    let length = fs::metadata(path).unwrap().len();
    let mut file = fs::OpenOptions::new().write(true).open(path).unwrap();
    file.seek(SeekFrom::Start(length / 4)).unwrap();
    file.write_all(&vec![0xA5; usize::try_from(length / 2).unwrap()])
        .unwrap();
}

fn damage_files(paths: &DbPaths, contents: &Contents) {
    let mut files = contents.files.keys();
    fs::remove_file(paths.library_dir.join(files.next().unwrap())).unwrap();
    fs::write(
        paths.library_dir.join(files.next().unwrap()),
        b"overwritten",
    )
    .unwrap();
}

fn damaged_folders(paths: &DbPaths) -> Vec<std::path::PathBuf> {
    fs::read_dir(&paths.backups_dir)
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .filter(|path| path.is_dir() && name_of(path).starts_with("damaged_"))
        .collect()
}

fn restore_and_open(paths: &DbPaths, backup: &str) -> Db {
    schedule(paths, backup).unwrap();
    assert_eq!(
        apply_pending(paths),
        Some(RestoreNotice {
            restored: true,
            imported: false
        })
    );
    assert_eq!(apply_pending(paths), None, "a restore happens once");
    let (db, _) = open_library(paths).expect("the restored library opens");
    assert!(db.run_integrity_check().unwrap().ok);
    db
}

#[test]
fn a_corrupted_library_comes_back_whole() {
    let Library { _root, paths } = library();
    let before = contents(&paths);
    let backup = backed_up(&paths);

    scribble_on(&paths.db_path);
    damage_files(&paths, &before);
    assert!(matches!(
        open_library(&paths),
        Err(RecoveryReason::CannotOpen)
    ));

    drop(restore_and_open(&paths, &backup));
    assert_eq!(contents(&paths), before);
    // The damaged database and the damaged file were moved aside, not deleted.
    let kept: Vec<String> = damaged_folders(&paths)
        .iter()
        .flat_map(|folder| fs::read_dir(folder).unwrap())
        .map(|entry| name_of(&entry.unwrap().path()))
        .collect();
    assert!(kept.contains(&"notebarn.db".to_string()), "{kept:?}");
    assert!(kept.iter().any(|name| name.ends_with(".pdf")), "{kept:?}");
}

#[test]
fn a_header_of_noise_and_a_cut_off_database_are_recovered() {
    for cut in [false, true] {
        let Library { _root, paths } = library();
        let before = contents(&paths);
        let backup = backed_up(&paths);
        if cut {
            let length = fs::metadata(&paths.db_path).unwrap().len();
            let file = fs::OpenOptions::new()
                .write(true)
                .open(&paths.db_path)
                .unwrap();
            file.set_len(length / 3).unwrap();
        } else {
            let mut file = fs::OpenOptions::new()
                .write(true)
                .open(&paths.db_path)
                .unwrap();
            file.write_all(&[0x5A; 100]).unwrap();
        }
        assert!(open_library(&paths).is_err(), "cut off: {cut}");
        drop(restore_and_open(&paths, &backup));
        assert_eq!(contents(&paths), before);
    }
}

#[test]
fn a_missing_or_empty_database_is_not_replaced_by_an_empty_library() {
    for empty in [false, true] {
        let Library { _root, paths } = library();
        let before = contents(&paths);
        let backup = backed_up(&paths);
        if empty {
            fs::write(&paths.db_path, b"").unwrap();
        } else {
            fs::remove_file(&paths.db_path).unwrap();
        }
        assert!(matches!(open_library(&paths), Err(RecoveryReason::Missing)));
        drop(restore_and_open(&paths, &backup));
        assert_eq!(contents(&paths), before);
    }
}

#[test]
fn a_restore_can_be_undone_from_the_copy_it_saved() {
    let Library { _root, paths } = library();
    let older = backed_up(&paths);
    {
        let (db, _) = Db::init(paths.clone()).unwrap();
        workspace(&db, "Made after the backup");
    }
    let workspaces = |paths: &DbPaths| -> i64 {
        Connection::open(&paths.db_path)
            .unwrap()
            .query_row("SELECT count(*) FROM workspace", [], |row| row.get(0))
            .unwrap()
    };

    drop(restore_and_open(&paths, &older));
    assert_eq!(workspaces(&paths), 1);
    let saved = backups::list(&paths.backups_dir)
        .unwrap()
        .into_iter()
        .find(|backup| backup.kind == BackupKind::BeforeRestore)
        .expect("the library as it was is saved first");
    drop(restore_and_open(&paths, &saved.filename));
    assert_eq!(workspaces(&paths), 2);
}

#[test]
fn only_a_sound_backup_this_version_can_open_is_accepted() {
    let Library { _root, paths } = library();
    let good = backed_up(&paths);
    let broken = backed_up(&paths);
    scribble_on(&paths.backups_dir.join(&broken));
    let newer = backed_up(&paths);
    Connection::open(paths.backups_dir.join(&newer))
        .unwrap()
        .execute(
            "INSERT INTO schema_migrations (version, name, applied_at) VALUES (9999, 'later', '')",
            [],
        )
        .unwrap();

    let before = contents(&paths);
    for name in [
        broken.as_str(),
        newer.as_str(),
        "../notebarn.db",
        "missing.db",
    ] {
        assert!(schedule(&paths, name).is_err(), "{name}");
    }
    assert_eq!(apply_pending(&paths), None);
    schedule(&paths, &good).unwrap();
    // A backup that went bad after it was chosen leaves the library as it is.
    scribble_on(&paths.backups_dir.join(&good));
    assert_eq!(
        apply_pending(&paths),
        Some(RestoreNotice {
            restored: false,
            imported: false
        })
    );
    assert_eq!(contents(&paths), before);
}

#[test]
fn a_library_from_a_newer_version_is_left_alone_and_named_as_such() {
    let Library { _root, paths } = library();
    Connection::open(&paths.db_path)
        .unwrap()
        .execute(
            "INSERT INTO schema_migrations (version, name, applied_at) VALUES (9999, 'later', '')",
            [],
        )
        .unwrap();
    let before = fs::read(&paths.db_path).unwrap();
    assert!(matches!(
        open_library(&paths),
        Err(RecoveryReason::NewerVersion)
    ));
    assert_eq!(fs::read(&paths.db_path).unwrap(), before, "left as it was");
}

#[test]
fn starting_a_new_library_keeps_the_old_one() {
    let Library { _root, paths } = library();
    scribble_on(&paths.db_path);
    let damaged = fs::read(&paths.db_path).unwrap();
    start_new(&paths).unwrap();
    let (db, _) = open_library(&paths).unwrap();
    assert!(db.run_integrity_check().unwrap().ok);
    let kept = damaged_folders(&paths);
    assert_eq!(kept.len(), 1);
    assert_eq!(fs::read(kept[0].join("notebarn.db")).unwrap(), damaged);
}

#[test]
fn a_backup_that_cannot_be_made_is_not_listed() {
    let Library { _root, paths } = library();
    scribble_on(&paths.db_path);
    assert!(backups::create(&paths, BackupKind::Automatic).is_err());
    assert!(backups::list(&paths.backups_dir).unwrap().is_empty());
    let left: Vec<String> = fs::read_dir(&paths.backups_dir)
        .unwrap()
        .map(|entry| name_of(&entry.unwrap().path()))
        .filter(|name| name.contains(".db"))
        .collect();
    assert!(left.is_empty(), "{left:?}");
}

#[test]
fn copies_of_files_stay_while_any_backup_needs_them() {
    let Library { _root, paths } = library();
    let removed = contents(&paths).files.keys().next().unwrap().clone();
    let copy = paths.backups_dir.join(&removed);
    let oldest = backed_up(&paths);
    assert!(copy.is_file());
    Connection::open(&paths.db_path)
        .unwrap()
        .execute("DELETE FROM blob WHERE storage_path = ?1", [&removed])
        .unwrap();
    fs::remove_file(paths.library_dir.join(&removed)).unwrap();

    for _ in 1..backups::MAX_BACKUPS_TO_KEEP {
        backed_up(&paths);
    }
    assert!(copy.is_file(), "the oldest backup still needs it");
    backed_up(&paths);
    assert!(!paths.backups_dir.join(oldest).exists());
    assert!(!copy.exists(), "no backup needs it any more");
}
