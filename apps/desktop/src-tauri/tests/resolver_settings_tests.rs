// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Metadata lookup settings: saved once, replaced on the next save, defaults when none are saved.

use notebarn_lib::db::settings::{get_resolver_settings, save_resolver_settings};
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::resolvers::types::ResolverSettings;
use tempfile::tempdir;

fn open() -> (Db, tempfile::TempDir) {
    let dir = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(dir.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths).expect("init db");
    (db, dir)
}

fn rows_for_key(db: &Db) -> i64 {
    db.with_reader(|conn| {
        Ok(conn.query_row(
            "SELECT count(*) FROM settings WHERE key = 'metadata.resolver_settings'",
            [],
            |r| r.get(0),
        )?)
    })
    .expect("count")
}

#[test]
fn a_new_library_returns_the_defaults() {
    let (db, _dir) = open();
    let got = get_resolver_settings(&db).expect("read");
    let want = ResolverSettings::default();
    assert_eq!(got.contact_email, want.contact_email);
    assert_eq!(got.provider_order, want.provider_order);
    assert_eq!(got.timeout_seconds, want.timeout_seconds);
}

#[test]
fn saved_settings_are_read_back() {
    let (db, _dir) = open();
    let mut s = ResolverSettings {
        contact_email: "librarian@example.org".to_string(),
        timeout_seconds: 42,
        ..ResolverSettings::default()
    };
    s.provider_enabled.insert("pubmed".to_string(), false);
    save_resolver_settings(&db, &s).expect("save");

    let got = get_resolver_settings(&db).expect("read");
    assert_eq!(got.contact_email, "librarian@example.org");
    assert_eq!(got.timeout_seconds, 42);
    assert_eq!(got.provider_enabled.get("pubmed"), Some(&false));
}

#[test]
fn a_second_save_replaces_the_first_and_keeps_one_row() {
    let (db, _dir) = open();
    let mut s = ResolverSettings {
        contact_email: "first@example.org".to_string(),
        ..ResolverSettings::default()
    };
    save_resolver_settings(&db, &s).expect("first save");
    s.contact_email = "second@example.org".to_string();
    save_resolver_settings(&db, &s).expect("second save");

    assert_eq!(
        get_resolver_settings(&db).expect("read").contact_email,
        "second@example.org"
    );
    assert_eq!(rows_for_key(&db), 1);
}

#[test]
fn settings_survive_reopening_the_library() {
    let dir = tempdir().expect("tempdir");
    {
        let paths = DbPaths::from_base_dir(dir.path().to_path_buf()).expect("paths");
        let (db, _) = Db::init(paths).expect("init db");
        let s = ResolverSettings {
            contact_email: "kept@example.org".to_string(),
            ..ResolverSettings::default()
        };
        save_resolver_settings(&db, &s).expect("save");
    }
    let paths = DbPaths::from_base_dir(dir.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths).expect("reopen db");
    assert_eq!(
        get_resolver_settings(&db).expect("read").contact_email,
        "kept@example.org"
    );
}
