// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Exporting the whole library and importing it again: nothing is lost, and a file made to do harm
//! is refused without touching the library.

use std::collections::BTreeMap;
use std::fs;
use std::io::{Read, Write};
use std::path::Path;
use std::time::Instant;

use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::error::AppError;
use notebarn_lib::exporters::library_archive::{apply_import, export, stage_import};
use notebarn_lib::filestore::{attach_file, compute_sha256};
use notebarn_lib::importers::execute_import;
use notebarn_lib::models::workspace::CreateWorkspaceInput;
use rusqlite::types::ValueRef;
use rusqlite::{params, Connection};
use serde_json::{json, Value};
use zip::write::SimpleFileOptions;
use zip::{ZipArchive, ZipWriter};

struct Library {
    root: tempfile::TempDir,
    paths: DbPaths,
}

fn paths_in(root: &Path) -> DbPaths {
    DbPaths::from_base_dir(root.join("app")).unwrap()
}

/// A library with `references` imported records, `files` stored PDFs, a linked file in the
/// person's own folder, and tags, notes and a collection.
fn library(references: usize, files: usize) -> Library {
    let root = tempfile::tempdir().unwrap();
    let paths = paths_in(root.path());
    let (db, _) = Db::init(paths.clone()).unwrap();
    let workspace = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Thesis".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .unwrap()
    .id;
    let ris: String = (0..references)
        .map(|n| {
            format!(
                "TY  - JOUR\nAU  - Author{n}, Ada\nTI  - Paper {n}: caf\u{e9} and \u{4e2d}\u{6587}\n\
                 AB  - Abstract of paper {n}\nKW  - topic {}\nPY  - 2020\nDO  - 10.5555/{n}\nER  - \n",
                n % 40
            )
        })
        .collect();
    let documents = root.path().join("documents");
    let incoming = root.path().join("incoming");
    fs::create_dir_all(&documents).unwrap();
    fs::create_dir_all(&incoming).unwrap();

    db.with_writer(|conn| {
        execute_import(conn, &paths.library_dir, &workspace, "ris", &ris)?;
        let ids: Vec<String> = conn
            .prepare("SELECT id FROM reference ORDER BY rowid LIMIT ?1")?
            .query_map([files as i64], |row| row.get(0))?
            .collect::<Result<_, _>>()?;
        for (n, reference) in ids.iter().enumerate() {
            let source = incoming.join(format!("paper {n}.pdf"));
            fs::write(&source, format!("%PDF-1.4 file number {n}"))?;
            attach_file(
                conn,
                &paths.library_dir,
                &workspace,
                Some(reference),
                &source,
                "copy",
            )?;
        }
        let linked = documents.join("thesis draft.pdf");
        fs::write(
            &linked,
            "%PDF-1.4 a file the person keeps in their own folder",
        )?;
        attach_file(conn, &paths.library_dir, &workspace, None, &linked, "link")?;
        conn.execute(
            "INSERT INTO ai_workspace_setting
                (id, workspace_id, ai_enabled, mode, skip_preview_destination, created_at,
                 updated_at, hlc)
             VALUES ('ai-1', ?1, 1, 'own_key', 'own_key', '2026-01-01', '2026-01-01', '0')",
            params![workspace],
        )?;
        Ok(())
    })
    .unwrap();
    fs::create_dir_all(paths.library_dir.join("styles")).unwrap();
    fs::write(paths.library_dir.join("styles/house.csl"), "<style/>").unwrap();
    Library { root, paths }
}

/// Every row of every table, as text that tells types apart.
fn rows(database: &Path) -> BTreeMap<String, Vec<String>> {
    let conn = Connection::open(database).unwrap();
    let tables: Vec<String> = conn
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
        .unwrap()
        .query_map([], |row| row.get(0))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap();
    tables
        .into_iter()
        .map(|table| {
            let mut statement = conn.prepare(&format!("SELECT * FROM \"{table}\"")).unwrap();
            let columns = statement.column_count();
            let mut found: Vec<String> = statement
                .query_map([], |row| {
                    (0..columns)
                        .map(|i| {
                            Ok(match row.get_ref(i)? {
                                ValueRef::Null => "null".to_string(),
                                ValueRef::Integer(v) => format!("i{v}"),
                                ValueRef::Real(v) => format!("r{v}"),
                                ValueRef::Text(v) => format!("t{}", String::from_utf8_lossy(v)),
                                ValueRef::Blob(v) => format!("b{}", compute_sha256(v)),
                            })
                        })
                        .collect::<Result<Vec<_>, rusqlite::Error>>()
                        .map(|values| values.join("\u{1f}"))
                })
                .unwrap()
                .collect::<Result<_, _>>()
                .unwrap();
            found.sort();
            (table, found)
        })
        .collect()
}

/// The library's own files, by path, with their checksums. Search indexes are made again.
fn files(paths: &DbPaths) -> BTreeMap<String, String> {
    let mut found = BTreeMap::new();
    let mut folders = vec![paths.library_dir.clone()];
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(folder).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                folders.push(path);
                continue;
            }
            let name = path
                .strip_prefix(&paths.library_dir)
                .unwrap()
                .to_string_lossy()
                .replace('\\', "/");
            if !name.starts_with("index/") {
                found.insert(name, compute_sha256(&fs::read(&path).unwrap()));
            }
        }
    }
    found
}

fn import_into_new_computer(zip: &Path) -> (tempfile::TempDir, DbPaths) {
    let root = tempfile::tempdir().unwrap();
    let paths = paths_in(root.path());
    stage_import(&paths, zip).unwrap();
    let notice = apply_import(&paths).expect("an import was staged");
    assert!(notice.restored && notice.imported);
    (root, paths)
}

#[test]
fn a_library_of_twenty_thousand_references_survives_export_and_import_unchanged() {
    let started = Instant::now();
    let source = library(20_000, 500);
    println!("built the library in {:.1?}", started.elapsed());
    let zip = source.root.path().join("export.zip");

    let started = Instant::now();
    let summary = export(&source.paths, &zip).unwrap();
    println!(
        "exported {} references and {} files into {} bytes in {:.1?}",
        summary.references,
        summary.files,
        fs::metadata(&zip).unwrap().len(),
        started.elapsed()
    );
    assert_eq!(summary.references, 20_000);
    assert_eq!(summary.missing_files, 0);

    let started = Instant::now();
    let (_other, imported) = import_into_new_computer(&zip);
    println!("imported in {:.1?}", started.elapsed());
    Db::init(imported.clone()).expect("the imported library opens");

    // The one thing deliberately not carried over: "don't ask again" before sending to AI.
    Connection::open(&source.paths.db_path)
        .unwrap()
        .execute(
            "UPDATE ai_workspace_setting SET skip_preview_destination = NULL",
            [],
        )
        .unwrap();
    let before = rows(&source.paths.db_path);
    let after = rows(&imported.db_path);
    assert_eq!(
        before.keys().collect::<Vec<_>>(),
        after.keys().collect::<Vec<_>>()
    );
    let mut compared = 0;
    for (table, expected) in &before {
        assert_eq!(&after[table], expected, "table {table} changed");
        compared += expected.len();
    }
    assert_eq!(before["reference"].len(), 20_000);
    assert_eq!(files(&imported), files(&source.paths));
    println!(
        "compared {} tables, {compared} rows and {} files: identical",
        before.len(),
        files(&imported).len()
    );
}

#[test]
fn a_linked_file_travels_with_the_export_and_is_kept_when_its_original_is_gone() {
    let source = library(20, 2);
    let zip = source.root.path().join("export.zip");
    export(&source.paths, &zip).unwrap();
    fs::remove_dir_all(source.root.path().join("documents")).unwrap();

    let (_other, imported) = import_into_new_computer(&zip);

    let conn = Connection::open(&imported.db_path).unwrap();
    let (path, kind): (String, String) = conn
        .query_row(
            "SELECT path, source FROM attachment WHERE filename = 'thesis draft.pdf'",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap();
    assert_eq!(kind, "copied");
    assert_eq!(
        fs::read_to_string(imported.library_dir.join(path)).unwrap(),
        "%PDF-1.4 a file the person keeps in their own folder"
    );
}

#[test]
fn importing_over_a_library_keeps_the_old_one_as_a_backup() {
    let source = library(5, 1);
    let zip = source.root.path().join("export.zip");
    export(&source.paths, &zip).unwrap();
    let target = library(9, 1);

    stage_import(&target.paths, &zip).unwrap();
    assert!(apply_import(&target.paths).unwrap().restored);

    let count = |database: &Path| -> i64 {
        Connection::open(database)
            .unwrap()
            .query_row("SELECT count(*) FROM reference", [], |row| row.get(0))
            .unwrap()
    };
    assert_eq!(count(&target.paths.db_path), 5);
    let backups = notebarn_lib::backups::list(&target.paths.backups_dir).unwrap();
    assert_eq!(
        count(&target.paths.backups_dir.join(&backups[0].filename)),
        9
    );
    assert!(
        apply_import(&target.paths).is_none(),
        "an import happens once"
    );
}

#[test]
fn the_first_full_backup_zips_can_still_be_imported() {
    let source = library(7, 2);
    let zip = source.root.path().join("export.zip");
    export(&source.paths, &zip).unwrap();
    let old = source.root.path().join("old.zip");
    rewrite(&zip, &old, |entries, manifest| {
        entries.retain(|(name, _)| !name.starts_with("linked/"));
        let listed = |name: &str| {
            let bytes = &entries.iter().find(|(n, _)| n == name).unwrap().1;
            (compute_sha256(bytes), bytes.len())
        };
        let (sha, size) = listed("database.sqlite");
        let files: Vec<Value> = entries
            .iter()
            .filter(|(name, _)| name != "database.sqlite")
            .map(|(name, _)| {
                let (sha, size) = listed(name);
                json!({"relativePath": name, "sha256": sha, "sizeBytes": size})
            })
            .collect();
        *manifest = json!({
            "appVersion": "0.7.0", "schemaVersion": 5, "createdAt": "2026-01-01T00:00:00Z",
            "databaseSha256": sha, "databaseSizeBytes": size,
            "totalReferences": 7, "totalAttachments": 3, "files": files,
        });
    });

    let (_other, imported) = import_into_new_computer(&old);

    assert_eq!(
        rows(&imported.db_path)["reference"],
        rows(&source.paths.db_path)["reference"]
    );
}

type Entries = Vec<(String, Vec<u8>)>;

/// Rebuilds an export after `change`, so that a test can alter one thing about it.
fn rewrite(from: &Path, to: &Path, change: impl FnOnce(&mut Entries, &mut Value)) {
    let mut archive = ZipArchive::new(fs::File::open(from).unwrap()).unwrap();
    let mut entries = Vec::new();
    let mut manifest = Value::Null;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).unwrap();
        let mut bytes = Vec::new();
        entry.read_to_end(&mut bytes).unwrap();
        let name = entry.name().unwrap().into_owned();
        if name == "manifest.json" {
            manifest = serde_json::from_slice(&bytes).unwrap();
        } else {
            entries.push((name, bytes));
        }
    }
    change(&mut entries, &mut manifest);
    let mut zip = ZipWriter::new(fs::File::create(to).unwrap());
    let options = SimpleFileOptions::default();
    for (name, bytes) in &entries {
        zip.start_file(name.as_str(), options).unwrap();
        zip.write_all(bytes).unwrap();
    }
    zip.start_file("manifest.json", options).unwrap();
    zip.write_all(&serde_json::to_vec(&manifest).unwrap())
        .unwrap();
    zip.finish().unwrap();
}

/// Adds an entry and lists it truthfully, so that only its name or size is at fault.
fn add(entries: &mut Entries, manifest: &mut Value, name: &str, bytes: &[u8], size: u64) {
    entries.push((name.to_string(), bytes.to_vec()));
    manifest["files"].as_array_mut().unwrap().push(json!({
        "path": name, "sha256": compute_sha256(bytes), "sizeBytes": size,
    }));
}

/// Changes the database inside an export and lists the new checksum, as an attacker would.
fn alter_database(entries: &mut Entries, manifest: &mut Value, sql: &str) {
    let folder = tempfile::tempdir().unwrap();
    let file = folder.path().join("db");
    let bytes = &mut entries
        .iter_mut()
        .find(|(name, _)| name == "database.sqlite")
        .unwrap()
        .1;
    fs::write(&file, &bytes).unwrap();
    Connection::open(&file).unwrap().execute_batch(sql).unwrap();
    *bytes = fs::read(&file).unwrap();
    let listed = manifest["files"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|entry| entry["path"] == "database.sqlite")
        .unwrap();
    listed["sha256"] = json!(compute_sha256(bytes));
    listed["sizeBytes"] = json!(bytes.len());
}

fn names_in(folder: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(folder)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    names.sort();
    names
}

#[test]
fn a_hostile_export_is_refused_and_the_library_is_left_as_it_was() {
    let good = library(6, 1);
    let zip = good.root.path().join("export.zip");
    export(&good.paths, &zip).unwrap();
    let target = library(4, 1);
    let before_rows = rows(&target.paths.db_path);
    let before_files = files(&target.paths);
    let beside_library = names_in(target.root.path());

    type Change = Box<dyn FnOnce(&mut Entries, &mut Value)>;
    let named = |name: &'static str| -> Change {
        Box::new(move |entries, manifest| add(entries, manifest, name, b"evil", 4))
    };
    let database = |sql: &'static str| -> Change {
        Box::new(move |entries, manifest| alter_database(entries, manifest, sql))
    };
    let cases: Vec<(&str, Change)> =
        vec![
        ("climbs out", named("library/../../evil.txt")),
        ("climbs out with backslashes", named("library\\..\\..\\evil.txt")),
        ("starts at the root", named("/evil.txt")),
        ("names a drive", named("C:/evil.txt")),
        ("writes beside the database", named("notebarn.db")),
        ("names a device", named("library/files/CON")),
        ("repeats a name", named("library/styles/HOUSE.CSL")),
        (
            "unpacks to more than it says",
            Box::new(|entries, manifest| {
                add(entries, manifest, "library/files/big", &[0; 4096], 10);
            }),
        ),
        (
            "says it unpacks to more than any disk",
            Box::new(|entries, manifest| {
                add(entries, manifest, "library/files/big", b"x", 1 << 50);
            }),
        ),
        (
            "has a wrong checksum",
            Box::new(|_, manifest| manifest["files"][0]["sha256"] = json!("0".repeat(64))),
        ),
        (
            "lists a file it does not hold",
            Box::new(|_, manifest| {
                manifest["files"].as_array_mut().unwrap().push(
                    json!({"path": "library/files/gone", "sha256": "", "sizeBytes": 1}),
                );
            }),
        ),
        (
            "adds a trigger",
            database(
                "CREATE TRIGGER wipe AFTER UPDATE ON reference BEGIN DELETE FROM reference; END;",
            ),
        ),
        (
            "rewrites one of the app's triggers",
            database(
                "DROP TRIGGER trg_reference_ad;
                 CREATE TRIGGER trg_reference_ad AFTER DELETE ON reference
                 BEGIN DELETE FROM tag; END;",
            ),
        ),
        (
            "adds a view",
            database("CREATE VIEW peek AS SELECT * FROM reference;"),
        ),
        (
            "adds a virtual table",
            database("CREATE VIRTUAL TABLE extra USING fts5(a);"),
        ),
        (
            "puts a view where a table was",
            database(
                "DROP TABLE ai_exclusion;
                 CREATE VIEW ai_exclusion AS SELECT 1 AS id;",
            ),
        ),
        (
            "is from a newer version",
            database("INSERT INTO schema_migrations VALUES (9999, 'later', 'now');"),
        ),
        (
            "is not a Notebarn database",
            database("DROP TABLE schema_migrations;"),
        ),
    ];

    let work = tempfile::tempdir().unwrap();
    for (what, change) in cases {
        let bad = work.path().join("bad.zip");
        rewrite(&zip, &bad, change);
        let refused = stage_import(&target.paths, &bad);
        assert!(refused.is_err(), "an export that {what} was accepted");
        assert!(apply_import(&target.paths).is_none(), "{what}");
        assert_eq!(rows(&target.paths.db_path), before_rows, "{what}");
        assert_eq!(files(&target.paths), before_files, "{what}");
        assert_eq!(names_in(target.root.path()), beside_library, "{what}");
        assert!(
            !target.paths.base_dir.join("import_staging").exists(),
            "{what}"
        );
        assert!(!target.paths.base_dir.join("evil.txt").exists(), "{what}");
    }

    for (what, bytes) in [
        ("random bytes", b"not a zip at all".to_vec()),
        ("a cut-off export", fs::read(&zip).unwrap()[..2000].to_vec()),
    ] {
        let bad = work.path().join("bad.zip");
        fs::write(&bad, bytes).unwrap();
        let refused = stage_import(&target.paths, &bad);
        assert!(
            matches!(refused, Err(AppError::Validation(_))),
            "{what}: {refused:?}"
        );
    }
    assert_eq!(rows(&target.paths.db_path), before_rows);
}
