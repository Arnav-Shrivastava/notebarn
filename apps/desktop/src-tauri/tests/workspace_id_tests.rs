// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! No code path may invent a workspace id. A row written under an id that is not a real workspace
//! is refused by the database, and a view or reader that quietly used a made-up id would show or
//! write the wrong data.

use std::path::{Path, PathBuf};

use notebarn_lib::connector::handlers::handle_context;
use notebarn_lib::db::{Db, DbPaths};

fn source_files(dir: &Path, extensions: &[&str], out: &mut Vec<PathBuf>) {
    for entry in std::fs::read_dir(dir).expect("read dir") {
        let path = entry.expect("entry").path();
        if path.is_dir() {
            source_files(&path, extensions, out);
        } else if path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| extensions.contains(&e))
        {
            out.push(path);
        }
    }
}

/// The browser-only mock store keeps one named constant (`MOCK_WORKSPACE_ID` in `lib/ipc.ts`) and
/// nothing else mentions the literal. This file is not scanned (it is under `tests`).
#[test]
fn no_source_file_falls_back_to_a_made_up_workspace_id() {
    let desktop = Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
    let mut files = Vec::new();
    source_files(&desktop.join("src-tauri/src"), &["rs"], &mut files);
    source_files(&desktop.join("src"), &["ts", "tsx"], &mut files);
    assert!(files.len() > 200, "the walk found the sources");
    let mut offenders = Vec::new();
    for file in files {
        let text = std::fs::read_to_string(&file).expect("read");
        let count = text.matches("default-ws").count();
        let is_mock_store = file.ends_with("lib/ipc.ts");
        if count > usize::from(is_mock_store) {
            offenders.push(format!("{} names default-ws {count} times", file.display()));
        }
    }
    assert!(offenders.is_empty(), "{offenders:#?}");
}

#[test]
fn the_connector_says_the_library_is_not_set_up_instead_of_using_an_invented_workspace() {
    let dir = tempfile::tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(dir.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths).expect("init");

    let refused = handle_context(&db).expect_err("no workspace exists yet");
    assert!(refused.contains("Open Notebarn once"), "{refused}");

    db.with_writer(|c| {
        c.execute(
            "INSERT INTO workspace (id, name, slug, created_at, updated_at, hlc) \
             VALUES ('real-ws', 'Real', 'real', 'x', 'x', 'h')",
            [],
        )?;
        Ok(())
    })
    .expect("workspace");
    handle_context(&db).expect("a real workspace is used");
}
