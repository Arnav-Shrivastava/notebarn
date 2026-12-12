// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Existing libraries open and keep everything after the account and hosted AI code was removed
//! (stage O1, requirements 3 and 5, acceptance 4).
//!
//! No migration was added or changed in stage O1. The columns that hosted AI used (`mode`,
//! `skip_preview_destination`) stay in the schema, unused, so an old library opens as it is and a
//! newer library can be opened by an older build. These tests prove that:
//!
//! - a library made while hosted AI existed, with `hosted` stored in those columns, opens, keeps
//!   every row, and asks before sending instead of reading the old "Don't ask again" as consent;
//! - a copy of a real library (the person's own, never committed) opens, passes SQLite's own
//!   integrity and foreign key checks, and every table has the same rows afterwards. That test
//!   needs a library, so it runs on demand:
//!
//!   `NOTEBARN_REAL_LIBRARY=<path to a notebarn.db> cargo test --test real_library_tests -- --ignored`
//!
//!   It copies the file to a temporary folder and never touches the original. It prints table
//!   names and row counts only, never content.

use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;

use notebarn_lib::ai::settings::get_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::migrations::max_known_version;
use notebarn_lib::models::CreateWorkspaceInput;
use rusqlite::{params, Connection, OpenFlags};
use tempfile::tempdir;

/// How many rows `PRAGMA foreign_key_check` reports.
fn broken_links(conn: &Connection) -> i64 {
    let mut stmt = conn.prepare("PRAGMA foreign_key_check").expect("check");
    stmt.query_map([], |_| Ok(())).expect("rows").count() as i64
}

/// Row counts of every ordinary table that can be counted without an extension.
fn counts(conn: &Connection) -> BTreeMap<String, i64> {
    let mut names = Vec::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' \
                 ORDER BY name",
            )
            .expect("list tables");
        let rows = stmt.query_map([], |r| r.get::<_, String>(0)).expect("rows");
        for name in rows {
            names.push(name.expect("name"));
        }
    }
    let mut out = BTreeMap::new();
    for name in names {
        // A virtual table whose module is not loaded in a plain connection cannot be counted: it
        // is skipped on both sides, so the comparison stays fair.
        if let Ok(n) = conn.query_row(&format!("SELECT COUNT(*) FROM \"{name}\""), [], |r| {
            r.get::<_, i64>(0)
        }) {
            out.insert(name, n);
        }
    }
    out
}

#[test]
fn a_library_from_the_time_hosted_ai_existed_opens_keeps_its_rows_and_asks_before_sending() {
    let dir = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(dir.path().to_path_buf()).expect("paths");
    let workspace_id = {
        let (db, _) = Db::init(paths.clone()).expect("init");
        let ws = notebarn_lib::db::workspaces::create_workspace(
            &db,
            CreateWorkspaceInput {
                name: "Old library".into(),
                slug: None,
                icon: None,
                description: None,
            },
        )
        .expect("workspace");
        // What the old build stored: hosted mode, and "Don't ask again" for hosted AI.
        db.with_writer(|conn| {
            conn.execute(
                "INSERT INTO ai_workspace_setting (id, workspace_id, ai_enabled, mode, model, \
                 skip_preview_destination, created_at, updated_at, hlc) \
                 VALUES ('old-setting', ?1, 1, 'hosted', 'gpt-5-mini', 'hosted', \
                 '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z', 'hlc0')",
                params![ws.id],
            )?;
            Ok(())
        })
        .expect("legacy row");
        ws.id
    };

    // Reopen it, as the next start of the app does.
    let (db, report) = Db::init(paths).expect("reopen");
    assert_eq!(report.initial_version, max_known_version());
    assert_eq!(
        report.applied_count, 0,
        "no migration runs on an up to date library"
    );
    assert!(report.backup_created.is_none());

    let kept: (String, String, String) = db
        .with_reader(|conn| {
            Ok(conn.query_row(
                "SELECT mode, model, skip_preview_destination FROM ai_workspace_setting \
                 WHERE id = 'old-setting'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )?)
        })
        .expect("the old row is still there");
    assert_eq!(
        kept,
        ("hosted".into(), "gpt-5-mini".into(), "hosted".into()),
        "nothing was rewritten or dropped"
    );

    let settings = get_workspace(&db, &workspace_id).expect("settings");
    assert!(
        settings.ai_enabled,
        "the workspace switch the person chose is kept"
    );
    assert_eq!(settings.model.as_deref(), Some("gpt-5-mini"));
    assert!(
        !settings.skip_preview,
        "a \"Don't ask again\" given for hosted AI must not skip the preview for their own key"
    );
}

#[test]
#[ignore = "needs a copy of a real library: set NOTEBARN_REAL_LIBRARY to the path of its notebarn.db"]
fn a_copy_of_a_real_library_opens_and_nothing_is_lost() {
    let source = PathBuf::from(
        std::env::var("NOTEBARN_REAL_LIBRARY")
            .expect("set NOTEBARN_REAL_LIBRARY to the path of a notebarn.db"),
    );
    assert!(source.is_file(), "{} is not a file", source.display());

    // Work on a copy, in a temporary folder. The original is never opened for writing.
    let dir = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(dir.path().to_path_buf()).expect("paths");
    fs::copy(&source, &paths.db_path).expect("copy the library");
    for suffix in ["-wal", "-shm"] {
        let side = PathBuf::from(format!("{}{suffix}", source.display()));
        if side.is_file() && fs::metadata(&side).map(|m| m.len() > 0).unwrap_or(false) {
            fs::copy(&side, format!("{}{suffix}", paths.db_path.display()))
                .expect("copy side file");
        }
    }

    let (before, broken_before) = {
        let conn = Connection::open_with_flags(&paths.db_path, OpenFlags::SQLITE_OPEN_READ_ONLY)
            .expect("open the copy to count it");
        (counts(&conn), broken_links(&conn))
    };
    assert!(
        !before.is_empty(),
        "the copy has no tables: is it a Notebarn library?"
    );

    let (db, report) = Db::init(paths.clone()).expect("the copy opens and migrates");
    assert_eq!(report.current_version, max_known_version());

    let after = db
        .with_reader(|conn| Ok(counts(conn)))
        .expect("count again");
    let mut rows = 0;
    for (table, was) in &before {
        let now = after.get(table).copied().unwrap_or(-1);
        assert!(
            now >= *was,
            "{table} had {was} rows and has {now} after opening and migrating"
        );
        rows += was;
    }

    let integrity: String = db
        .with_reader(|conn| Ok(conn.query_row("PRAGMA integrity_check", [], |r| r.get(0))?))
        .expect("integrity_check");
    assert_eq!(integrity, "ok");
    // A library can already hold dangling links (a development library seeded with benchmark data
    // can). Opening and migrating must not add any.
    let broken = db
        .with_reader(|conn| Ok(broken_links(conn)))
        .expect("foreign_key_check");
    assert!(
        broken <= broken_before,
        "foreign_key_check found {broken} broken links after opening, {broken_before} before"
    );

    // Every workspace's AI settings read, whatever an older build stored in them.
    let workspaces: Vec<String> = db
        .with_reader(|conn| {
            let mut stmt = conn.prepare("SELECT id FROM workspace WHERE deleted_at IS NULL")?;
            let ids = stmt
                .query_map([], |r| r.get::<_, String>(0))?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(ids)
        })
        .expect("workspaces");
    for id in &workspaces {
        get_workspace(&db, id).expect("the AI settings of a real workspace read");
    }

    println!(
        "real library copy: schema {} -> {}, {} tables counted, {} rows, integrity_check ok, \
         foreign_key_check {} before and {} after, {} workspace(s) with readable AI settings",
        report.initial_version,
        report.current_version,
        before.len(),
        rows,
        broken_before,
        broken,
        workspaces.len()
    );
}
