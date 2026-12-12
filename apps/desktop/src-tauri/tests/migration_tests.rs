// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use notebarn_lib::backups::{list as list_backups, prune, MAX_BACKUPS_TO_KEEP};
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::error::{AppError, UserSafeError};
use notebarn_lib::migrations::{max_known_version, MIGRATIONS};
use rusqlite::{params, Connection};
use tempfile::tempdir;

#[test]
fn test_migrations_up_from_empty() {
    let tmp = tempdir().expect("Failed to create tempdir");
    let paths =
        DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("Failed to initialize DbPaths");

    assert!(!paths.db_path.exists());

    let (db, report) = Db::init(paths.clone()).expect("Failed to init DB");

    assert!(paths.db_path.exists());
    assert_eq!(report.initial_version, 0);
    assert_eq!(report.current_version, 27);
    assert_eq!(report.applied_count, 27);
    assert!(
        report.backup_created.is_none(),
        "Fresh install must not create a backup before migration 1"
    );

    // Verify all schema tables and FTS5 tables exist
    db.with_reader(|conn| {
        let expected_tables = [
            "workspace",
            "page",
            "database",
            "property",
            "row",
            "view",
            "reference",
            "creator",
            "collection",
            "collection_item",
            "tag",
            "reference_tag",
            "blob",
            "attachment",
            "annotation",
            "link",
            "canvas",
            "canvas_item",
            "sync_op",
            "settings",
            "metadata_cache",
            "metadata_queue",
            "reference_fts",
            "annotation_fts",
            "reference_relation",
            "reference_note",
            "reference_identifier",
            "pdf_page_text",
            "pdf_page_fts",
            "background_job",
            "unmatched_pdf",
            "page_fts",
            "note_fts",
            "saved_search",
            "recent_search",
            "duplicate_dismissal",
            "merge_log",
            "page_yjs_snapshot",
            "page_yjs_update",
            "page_version",
            "canvas_connector",
            "canvas_item_yjs_snapshot",
            "canvas_item_yjs_update",
        ];

        for table in expected_tables {
            let mut stmt = conn.prepare(
                "SELECT name FROM sqlite_master WHERE type IN ('table', 'virtual') AND name = ?1;",
            )?;
            let exists: bool = stmt.exists(params![table])?;
            assert!(exists, "Expected table '{table}' to exist in schema v2");
        }
        Ok(())
    })
    .expect("Failed to verify schema tables");
}

#[test]
fn test_v1_to_v2_migration_with_backup_and_data_preservation() {
    let tmp = tempdir().expect("Failed to create tempdir");
    let paths =
        DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("Failed to initialize DbPaths");
    paths.ensure_dirs().expect("Ensure dirs");

    // 1. Manually setup a Schema v1 database
    {
        let mut conn = Connection::open(&paths.db_path).expect("Open conn");
        conn.execute_batch(
            r#"
            PRAGMA journal_mode = WAL;
            PRAGMA foreign_keys = ON;
            CREATE TABLE schema_migrations (
                version INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                applied_at TEXT NOT NULL
            );
            "#,
        )
        .expect("Init migrations table");

        // Apply only migration 1
        let v1_sql = MIGRATIONS[0].sql;
        let tx = conn.transaction().expect("Tx");
        tx.execute_batch(v1_sql).expect("Apply v1 SQL");
        tx.execute(
            "INSERT INTO schema_migrations (version, name, applied_at) VALUES (1, '0001_initial_schema', '2026-11-12T00:00:00Z');",
            [],
        )
        .expect("Record migration 1");

        // Insert initial data into v1
        tx.execute(
            r#"
            INSERT INTO workspace (id, name, slug, created_at, updated_at, hlc)
            VALUES ('ws-1', 'Default Workspace', 'default', '2026-11-12T00:00:00Z', '2026-11-12T00:00:00Z', 'hlc0');
            "#,
            [],
        )
        .expect("Insert workspace");

        tx.execute(
            r#"
            INSERT INTO reference (
                id, workspace_id, item_type, title, abstract, publication_title,
                date, doi, url, citation_key, extra_fields, created_at, updated_at, deleted_at, hlc
            ) VALUES (
                'ref-v1', 'ws-1', 'journalArticle', 'Original Attention Paper', 'Transformer architecture.', 'NeurIPS',
                '2017', '10.5555/3295222.3295349', 'https://arxiv.org/abs/1706.03762', 'vaswani2017', NULL,
                '2026-11-12T00:00:00Z', '2026-11-12T00:00:00Z', NULL, 'hlc0'
            );
            "#,
            [],
        )
        .expect("Insert reference");

        tx.execute(
            r#"
            INSERT INTO creator (
                id, workspace_id, reference_id, creator_type, first_name, last_name,
                position, created_at, updated_at, deleted_at, hlc
            ) VALUES (
                'c-1', 'ws-1', 'ref-v1', 'author', 'Ashish', 'Vaswani',
                0, '2026-11-12T00:00:00Z', '2026-11-12T00:00:00Z', NULL, 'hlc0'
            );
            "#,
            [],
        )
        .expect("Insert creator");

        tx.commit().expect("Commit v1 setup");
    }

    // 2. Open DB with Db::init, which should detect v1 and apply migration 2 with backup
    let (db, report) = Db::init(paths.clone()).expect("Run migrations to v2");

    assert_eq!(report.initial_version, 1);
    assert_eq!(report.current_version, 27);
    assert_eq!(report.applied_count, 26);
    assert!(
        report.backup_created.is_some(),
        "Must create a backup before applying migrations on an existing v1 database"
    );

    // Verify backup file exists on disk
    let backups = list_backups(&paths.backups_dir).expect("List backups");
    assert_eq!(backups.len(), 1);
    // It is sound, and it holds the library as it was before the migration, including what was
    // still in the write-ahead log.
    let backup = paths.backups_dir.join(&backups[0].filename);
    notebarn_lib::backups::verify(&backup).expect("The backup passes SQLite's check");
    let (version, creators): (i64, i64) = Connection::open(&backup)
        .expect("Open backup")
        .query_row(
            "SELECT (SELECT max(version) FROM schema_migrations), (SELECT count(*) FROM creator)",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .expect("Read backup");
    assert_eq!((version, creators), (1, 1));

    // 3. Verify data preservation and v2 schema additions
    db.with_reader(|conn| {
        // Reference data preserved
        let mut ref_stmt = conn.prepare(
            "SELECT id, title, doi, publication_title, volume, isbn FROM reference WHERE id = 'ref-v1';",
        )?;
        let row = ref_stmt.query_row([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, Option<String>>(2)?,
                r.get::<_, Option<String>>(3)?,
                r.get::<_, Option<String>>(4)?, // new column volume
                r.get::<_, Option<String>>(5)?, // new column isbn
            ))
        })?;
        assert_eq!(row.0, "ref-v1");
        assert_eq!(row.1, "Original Attention Paper");
        assert_eq!(row.2.as_deref(), Some("10.5555/3295222.3295349"));
        assert_eq!(row.3.as_deref(), Some("NeurIPS"));
        assert_eq!(row.4, None);
        assert_eq!(row.5, None);

        // Creator data preserved and new columns present
        let mut c_stmt = conn.prepare(
            "SELECT first_name, last_name, literal_name, orcid FROM creator WHERE id = 'c-1';",
        )?;
        let c_row = c_stmt.query_row([], |r| {
            Ok((
                r.get::<_, Option<String>>(0)?,
                r.get::<_, Option<String>>(1)?,
                r.get::<_, Option<String>>(2)?,
                r.get::<_, Option<String>>(3)?,
            ))
        })?;
        assert_eq!(c_row.0.as_deref(), Some("Ashish"));
        assert_eq!(c_row.1.as_deref(), Some("Vaswani"));
        assert_eq!(c_row.2, None);
        assert_eq!(c_row.3, None);

        // Canonical identifier backfilled from DOI
        let mut ident_stmt = conn.prepare(
            "SELECT identifier_type, value, normalized_value FROM reference_identifier WHERE reference_id = 'ref-v1';",
        )?;
        let ident_row = ident_stmt.query_row([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        })?;
        assert_eq!(ident_row.0, "doi");
        assert_eq!(ident_row.1, "10.5555/3295222.3295349");
        assert_eq!(ident_row.2, "10.5555/3295222.3295349");

        // FTS5 index contains the reference and creators
        let mut fts_stmt = conn.prepare(
            "SELECT reference_id FROM reference_fts WHERE reference_fts MATCH 'Vaswani';",
        )?;
        let fts_ref: String = fts_stmt.query_row([], |r| r.get(0))?;
        assert_eq!(fts_ref, "ref-v1");

        Ok(())
    })
    .expect("Verify v2 data");
}

#[test]
fn test_migrations_idempotency() {
    let tmp = tempdir().expect("Failed to create tempdir");
    let paths =
        DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("Failed to initialize DbPaths");

    let (_, report1) = Db::init(paths.clone()).expect("First init should succeed");
    assert_eq!(report1.applied_count, 27);

    // Second init on same DB
    let (db, report2) = Db::init(paths.clone()).expect("Second init should succeed");
    assert_eq!(report2.applied_count, 0);
    assert_eq!(report2.initial_version, 27);
    assert_eq!(report2.current_version, 27);

    // Check database remains operational
    let check = db
        .run_integrity_check()
        .expect("Integrity check should pass");
    assert!(check.ok);
}

#[test]
fn test_refuse_newer_database_version() {
    let tmp = tempdir().expect("Failed to create tempdir");
    let paths =
        DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("Failed to initialize DbPaths");

    // Init DB at current version (2)
    let _ = Db::init(paths.clone()).expect("Init DB");

    // Inject future migration version 999 into schema_migrations
    {
        let conn = Connection::open(&paths.db_path).expect("Open conn");
        conn.execute(
            "INSERT INTO schema_migrations (version, name, applied_at) VALUES (999, 'future_migration', '2099-01-01T00:00:00Z');",
            [],
        )
        .expect("Insert future migration");
    }

    // Attempt to open the database
    let err =
        Db::init(paths).expect_err("Should refuse to open database newer than app understands");

    match err {
        AppError::DatabaseNewerVersion {
            db_version,
            app_version,
        } => {
            assert_eq!(db_version, 999);
            assert_eq!(app_version, max_known_version());

            // Check user-safe error message
            let safe: UserSafeError = AppError::DatabaseNewerVersion {
                db_version,
                app_version,
            }
            .into();

            assert_eq!(safe.code, "DB_NEWER_VERSION");
            assert!(!safe.recoverable);
            assert!(safe.message.contains("999"));
            assert!(!safe.message.contains(tmp.path().to_str().unwrap()));
        }
        other => panic!("Expected DatabaseNewerVersion error, got {:?}", other),
    }
}

#[test]
fn test_backup_created_before_later_migrations_and_rolling_limit() {
    let tmp = tempdir().expect("Failed to create tempdir");
    let paths =
        DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("Failed to initialize DbPaths");

    // Initialize DB to version 2
    let _ = Db::init(paths.clone()).expect("Init DB");

    // Verify no backup was created on fresh install
    let initial_backups = list_backups(&paths.backups_dir).expect("List backups");
    assert_eq!(initial_backups.len(), 0);

    // Define a simulated next migration
    let test_migration_next = notebarn_lib::migrations::Migration {
        version: notebarn_lib::migrations::max_known_version() + 1,
        name: "next_test_feature",
        sql: "CREATE TABLE test_feature (id TEXT PRIMARY KEY);",
    };

    // Run next migration on existing DB
    {
        let mut conn = Connection::open(&paths.db_path).expect("Open connection");

        // Backup must be created before applying next migration
        let backup_path =
            notebarn_lib::backups::create(&paths, notebarn_lib::backups::BackupKind::BeforeChange)
                .expect("Create backup before migration");

        assert!(backup_path.exists());

        let tx = conn.transaction().expect("Tx");
        tx.execute_batch(test_migration_next.sql)
            .expect("Execute next migration");
        tx.execute(
            "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?1, ?2, ?3);",
            params![
                test_migration_next.version,
                test_migration_next.name,
                "2026-11-12T00:00:00Z"
            ],
        )
        .expect("Record migration");
        tx.commit().expect("Commit");
    }

    // Verify backup exists
    let backups_after = list_backups(&paths.backups_dir).expect("List backups after");
    assert_eq!(backups_after.len(), 1);

    // Test rolling retention (keep last 5)
    for i in 1..=6 {
        let fake_file = paths
            .backups_dir
            .join(format!("notebarn_backup_20261112_01000{i}.db"));
        std::fs::write(&fake_file, b"sqlite_backup").expect("Write fake backup");
    }

    prune(&paths).expect("Prune");

    let retained = list_backups(&paths.backups_dir).expect("List after prune");
    assert_eq!(
        retained.len(),
        MAX_BACKUPS_TO_KEEP,
        "Rolling backup retention must retain only the last 5 backups"
    );
}

#[test]
fn test_v9_to_v10_migration_with_backup_and_data_preservation() {
    let tmp = tempdir().expect("Failed to create tempdir");
    let paths =
        DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("Failed to initialize DbPaths");
    paths.ensure_dirs().expect("Ensure dirs");

    // 1. Manually setup Schema v9 database
    {
        let mut conn = Connection::open(&paths.db_path).expect("Open conn");
        conn.execute_batch(
            r#"
            PRAGMA journal_mode = WAL;
            PRAGMA foreign_keys = ON;
            CREATE TABLE schema_migrations (
                version INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                applied_at TEXT NOT NULL
            );
            "#,
        )
        .expect("Init migrations table");

        // Apply migrations 1 through 9
        for m in &MIGRATIONS[0..9] {
            let tx = conn.transaction().expect("Tx");
            tx.execute_batch(m.sql).expect("Apply SQL");
            tx.execute(
                "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?1, ?2, '2026-11-12T00:00:00Z');",
                params![m.version, m.name],
            )
            .expect("Record migration");
            tx.commit().expect("Commit migration");
        }

        // Insert workspace and page under v9 schema
        conn.execute(
            "INSERT INTO workspace (id, name, slug, created_at, updated_at, hlc) VALUES ('ws-v9', 'V9 Workspace', 'v9-ws', '2026-11-12T00:00:00Z', '2026-11-12T00:00:00Z', 'hlc0');",
            [],
        ).expect("Insert workspace");

        conn.execute(
            r#"
            INSERT INTO page (id, workspace_id, parent_page_id, title, icon, cover_url, is_favorite, position, created_at, updated_at, deleted_at, hlc)
            VALUES ('page-v9', 'ws-v9', NULL, 'Pre-existing Page', '📄', NULL, 1, 3.5, '2026-11-12T00:00:00Z', '2026-11-12T00:00:00Z', NULL, 'hlc0');
            "#,
            [],
        ).expect("Insert page");
    }

    // 2. Run Db::init, which must trigger backup and apply Migration 10
    let (db, report) = Db::init(paths.clone()).expect("Init DB applying v10");

    assert_eq!(report.initial_version, 9);
    assert_eq!(report.current_version, 27);
    // Migrations 10 (page persistence), 11 (link context), 12 (database engine), 13 (built-in
    // References database), 14 (workflow databases), 15 (canvas model), 16 (canvas Trash), 17
    // (AI settings), 18 (chat history), 19 (cell provenance) and 20 (study) all apply.
    assert_eq!(report.applied_count, 18);
    assert!(
        report.backup_created.is_some(),
        "Backup must be created before migration 10"
    );

    // 3. Verify data preservation and new columns
    db.with_reader(|conn| {
        let (title, is_favorite, position, order_key, page_font, width, is_locked): (
            String,
            i32,
            f64,
            String,
            String,
            String,
            i32,
        ) = conn.query_row(
            "SELECT title, is_favorite, position, order_key, page_font, width, is_locked FROM page WHERE id = 'page-v9';",
            [],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?)),
        ).expect("Query upgraded page");

        assert_eq!(title, "Pre-existing Page");
        assert_eq!(is_favorite, 1);
        assert!((position - 3.5).abs() < f64::EPSILON);
        assert_eq!(order_key, "a0");
        assert_eq!(page_font, "sans");
        assert_eq!(width, "default");
        assert_eq!(is_locked, 0);

        // Verify new tables exist
        for tbl in ["page_yjs_snapshot", "page_yjs_update", "page_version"] {
            let exists: bool = conn.query_row(
                "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1;",
                params![tbl],
                |_| Ok(true),
            ).unwrap_or(false);
            assert!(exists, "Expected table {tbl} to exist");
        }

        // Verify page_fts has body
        let count: i64 = conn.query_row(
            "SELECT count(*) FROM page_fts WHERE page_id = 'page-v9';",
            [],
            |r| r.get(0),
        ).expect("Query page_fts");
        assert_eq!(count, 1);

        Ok(())
    }).expect("Verify upgraded schema");
}

#[test]
fn test_v11_to_v12_migration_with_backup_and_data_preservation() {
    let tmp = tempdir().expect("Failed to create tempdir");
    let paths =
        DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("Failed to initialize DbPaths");
    paths.ensure_dirs().expect("Ensure dirs");

    {
        let mut conn = Connection::open(&paths.db_path).expect("Open conn");
        conn.execute_batch(
            r#"
            PRAGMA journal_mode = WAL;
            PRAGMA foreign_keys = ON;
            CREATE TABLE schema_migrations (
                version INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                applied_at TEXT NOT NULL
            );
            "#,
        )
        .expect("Init migrations table");

        for m in &MIGRATIONS[0..11] {
            let tx = conn.transaction().expect("Tx");
            tx.execute_batch(m.sql).expect("Apply SQL");
            tx.execute(
                "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?1, ?2, '2026-11-12T00:00:00Z');",
                params![m.version, m.name],
            )
            .expect("Record migration");
            tx.commit().expect("Commit migration");
        }

        conn.execute(
            "INSERT INTO workspace (id, name, slug, created_at, updated_at, hlc) VALUES ('ws-v11', 'V11 Workspace', 'v11-ws', '2026-11-12T00:00:00Z', '2026-11-12T00:00:00Z', 'hlc0');",
            [],
        )
        .expect("Insert workspace");
        conn.execute(
            "INSERT INTO database (id, workspace_id, name, created_at, updated_at, hlc) VALUES ('db-v11', 'ws-v11', 'Old database', '2026-11-12T00:00:00Z', '2026-11-12T00:00:00Z', 'hlc0');",
            [],
        )
        .expect("Insert database");
        conn.execute(
            "INSERT INTO property (id, workspace_id, database_id, name, property_type, position, created_at, updated_at, hlc) VALUES ('prop-v11', 'ws-v11', 'db-v11', 'Name', 'title', 1.0, '2026-11-12T00:00:00Z', '2026-11-12T00:00:00Z', 'hlc0');",
            [],
        )
        .expect("Insert property");
        conn.execute(
            r#"INSERT INTO row (id, workspace_id, database_id, values_json, created_at, updated_at, hlc) VALUES ('row-v11', 'ws-v11', 'db-v11', '{"prop-v11":"Kept"}', '2026-11-12T00:00:00Z', '2026-11-12T00:00:00Z', 'hlc0');"#,
            [],
        )
        .expect("Insert row");
    }

    let (db, report) = Db::init(paths.clone()).expect("Init DB applying v12");

    assert_eq!(report.initial_version, 11);
    assert_eq!(report.current_version, 27);
    // Migrations 12 (database engine), 13 (built-in References database), 14 (workflow), 15
    // (canvas model), 16 (canvas Trash), 17 (AI settings), 18 (chat history), 19 (cell
    // provenance) and 20 (study) apply.
    assert_eq!(report.applied_count, 16);
    assert!(
        report.backup_created.is_some(),
        "Backup must be created before migration 12"
    );

    db.with_reader(|conn| {
        let (is_builtin, icon, name): (i32, Option<String>, String) = conn
            .query_row(
                "SELECT is_builtin, icon, name FROM database WHERE id = 'db-v11';",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .expect("Query upgraded database");
        assert_eq!(name, "Old database");
        assert_eq!(is_builtin, 0);
        assert!(icon.is_none());

        let (is_system, description): (i32, Option<String>) = conn
            .query_row(
                "SELECT is_system, description FROM property WHERE id = 'prop-v11';",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .expect("Query upgraded property");
        assert_eq!(is_system, 0);
        assert!(description.is_none());

        let values: String = conn
            .query_row(
                "SELECT values_json FROM row WHERE id = 'row-v11';",
                [],
                |r| r.get(0),
            )
            .expect("Query row");
        assert_eq!(values, r#"{"prop-v11":"Kept"}"#);

        for tbl in [
            "property_relation_config",
            "property_rollup_config",
            "row_relation",
            "rollup_cache",
        ] {
            let exists: bool = conn
                .query_row(
                    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1;",
                    params![tbl],
                    |_| Ok(true),
                )
                .unwrap_or(false);
            assert!(exists, "Expected table {tbl} to exist");
        }
        Ok(())
    })
    .expect("Verify upgraded schema");
}

#[test]
fn test_v14_to_v15_canvas_migration_with_backup_and_data_preservation() {
    let tmp = tempdir().expect("Failed to create tempdir");
    let paths =
        DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("Failed to initialize DbPaths");
    paths.ensure_dirs().expect("Ensure dirs");

    {
        let mut conn = Connection::open(&paths.db_path).expect("Open conn");
        conn.execute_batch(
            r#"
            PRAGMA journal_mode = WAL;
            PRAGMA foreign_keys = ON;
            CREATE TABLE schema_migrations (
                version INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                applied_at TEXT NOT NULL
            );
            "#,
        )
        .expect("Init migrations table");

        for m in &MIGRATIONS[0..14] {
            let tx = conn.transaction().expect("Tx");
            tx.execute_batch(m.sql).expect("Apply SQL");
            tx.execute(
                "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?1, ?2, '2026-11-21T00:00:00Z');",
                params![m.version, m.name],
            )
            .expect("Record migration");
            tx.commit().expect("Commit migration");
        }

        conn.execute_batch(
            r#"
            INSERT INTO workspace (id, name, slug, created_at, updated_at, hlc)
              VALUES ('ws-v14', 'V14', 'v14', '2026-11-21T00:00:00Z', '2026-11-21T00:00:00Z', 'hlc0');
            INSERT INTO canvas (id, workspace_id, name, description, viewport, created_at, updated_at, hlc)
              VALUES ('cv-v14', 'ws-v14', 'Old board', 'Kept description', '{"x":12.5,"y":-3.25,"zoom":0.75}',
                      '2026-11-20T00:00:00Z', '2026-11-20T01:00:00Z', 'hlc-canvas');
            INSERT INTO canvas_item (id, workspace_id, canvas_id, item_type, reference_target_id,
                                     x, y, width, height, content, style, created_at, updated_at, hlc)
              VALUES ('it-ref', 'ws-v14', 'cv-v14', 'reference_card', 'ref-123',
                      10.125, 20.5, 240.0, 120.0, 'Ref content', '{"color":"blue"}',
                      '2026-11-20T00:00:00Z', '2026-11-20T00:00:00Z', 'hlc-item1');
            INSERT INTO canvas_item (id, workspace_id, canvas_id, item_type, reference_target_id,
                                     x, y, width, height, content, style, created_at, updated_at, deleted_at, hlc)
              VALUES ('it-card', 'ws-v14', 'cv-v14', 'card', NULL,
                      -50.0, 0.333, 200.0, 80.0, 'Plain card', NULL,
                      '2026-11-20T00:00:00Z', '2026-11-20T00:00:00Z', '2026-11-20T02:00:00Z', 'hlc-item2');
            "#,
        )
        .expect("Seed legacy canvas rows");
    }

    let (db, report) = Db::init(paths.clone()).expect("Init DB applying v15");
    assert_eq!(report.initial_version, 14);
    assert_eq!(report.current_version, 27);
    assert_eq!(report.applied_count, 13);
    assert!(
        report.backup_created.is_some(),
        "Backup must be created before migration 15"
    );
    let backups = list_backups(&paths.backups_dir).expect("List backups");
    assert_eq!(backups.len(), 1, "Exactly one backup is taken before v15");

    db.with_reader(|conn| {
        type CanvasRow = (
            String,
            Option<String>,
            Option<String>,
            Option<String>,
            String,
            String,
            String,
            String,
            Option<String>,
            String,
        );
        let canvas: CanvasRow = conn
            .query_row(
                "SELECT name, description, viewport, icon, order_key, settings, created_at, updated_at, deleted_at, hlc FROM canvas WHERE id = 'cv-v14'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?, r.get(8)?, r.get(9)?)),
            )
            .expect("Canvas row kept");
        assert_eq!(canvas.0, "Old board");
        assert_eq!(canvas.1.as_deref(), Some("Kept description"));
        assert_eq!(canvas.2.as_deref(), Some(r#"{"x":12.5,"y":-3.25,"zoom":0.75}"#));
        assert_eq!(canvas.3, None);
        assert_eq!(canvas.4, "a0");
        assert_eq!(canvas.5, "{}");
        assert_eq!(canvas.6, "2026-11-20T00:00:00Z");
        assert_eq!(canvas.7, "2026-11-20T01:00:00Z");
        assert_eq!(canvas.8, None);
        assert_eq!(canvas.9, "hlc-canvas");

        type Legacy = (String, Option<String>, Option<String>, f64, f64, f64, f64, Option<String>, Option<String>, String, i64, Option<String>, Option<String>, String);
        let read = |id: &str| -> Legacy {
            conn.query_row(
                "SELECT item_type, source_id, source_type, x, y, width, height, content, style, order_key, is_locked, deleted_at, parent_item_id, hlc FROM canvas_item WHERE id = ?1",
                params![id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?, r.get(8)?, r.get(9)?, r.get(10)?, r.get(11)?, r.get(12)?, r.get(13)?)),
            )
            .expect("Item row kept")
        };
        let r = read("it-ref");
        assert_eq!(r.0, "reference", "a legacy reference_card becomes a reference item");
        assert_eq!(r.1.as_deref(), Some("ref-123"), "the old target becomes source_id");
        assert_eq!(r.2.as_deref(), Some("reference"));
        assert_eq!((r.3, r.4, r.5, r.6), (10.125, 20.5, 240.0, 120.0));
        assert_eq!(r.7.as_deref(), Some("Ref content"));
        assert_eq!(r.8.as_deref(), Some(r#"{"color":"blue"}"#));
        assert_eq!(r.9, "a0");
        assert_eq!(r.10, 0);
        assert_eq!(r.11, None);
        assert_eq!(r.12, None);
        assert_eq!(r.13, "hlc-item1");

        let c = read("it-card");
        assert_eq!(c.0, "card");
        assert_eq!(c.1, None);
        assert_eq!(c.2, None);
        assert_eq!((c.3, c.4, c.5, c.6), (-50.0, 0.333, 200.0, 80.0));
        assert_eq!(c.7.as_deref(), Some("Plain card"));
        assert_eq!(c.11.as_deref(), Some("2026-11-20T02:00:00Z"), "a trashed item stays trashed");
        assert_eq!(c.13, "hlc-item2");

        // The old column is gone; the new tables exist.
        let old: bool = conn
            .prepare("SELECT 1 FROM pragma_table_info('canvas_item') WHERE name = 'reference_target_id'")?
            .exists([])?;
        assert!(!old, "reference_target_id is renamed to source_id");
        for tbl in ["canvas_connector", "canvas_item_yjs_snapshot", "canvas_item_yjs_update"] {
            let exists: bool = conn
                .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1")?
                .exists(params![tbl])?;
            assert!(exists, "Expected table {tbl} to exist");
        }
        for idx in [
            "idx_canvas_item_canvas_deleted",
            "idx_canvas_item_parent",
            "idx_canvas_item_group",
            "idx_canvas_item_source",
            "idx_canvas_connector_canvas",
            "idx_canvas_connector_from",
            "idx_canvas_connector_to",
        ] {
            let exists: bool = conn
                .prepare("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = ?1")?
                .exists(params![idx])?;
            assert!(exists, "Expected index {idx} to exist");
        }
        Ok(())
    })
    .expect("Verify upgraded canvas schema");
    assert_eq!(max_known_version(), 27);
}

#[test]
fn test_v17_to_v18_adds_chat_history_with_backup_and_keeps_everything() {
    let tmp = tempdir().expect("Failed to create tempdir");
    let paths =
        DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("Failed to initialize DbPaths");
    paths.ensure_dirs().expect("Ensure dirs");

    {
        let mut conn = Connection::open(&paths.db_path).expect("Open conn");
        conn.execute_batch(
            r#"
            PRAGMA journal_mode = WAL;
            PRAGMA foreign_keys = ON;
            CREATE TABLE schema_migrations (
                version INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                applied_at TEXT NOT NULL
            );
            "#,
        )
        .expect("Init migrations table");
        for m in &MIGRATIONS[0..17] {
            let tx = conn.transaction().expect("Tx");
            tx.execute_batch(m.sql).expect("Apply SQL");
            tx.execute(
                "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?1, ?2, '2026-12-01T00:00:00Z');",
                params![m.version, m.name],
            )
            .expect("Record migration");
            tx.commit().expect("Commit migration");
        }
        conn.execute_batch(
            r#"
            INSERT INTO workspace (id, name, slug, created_at, updated_at, hlc)
              VALUES ('ws-v17', 'V17', 'v17', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z', 'hlc0');
            INSERT INTO ai_workspace_setting (id, workspace_id, ai_enabled, mode, created_at, updated_at, hlc)
              VALUES ('s1', 'ws-v17', 1, 'own_key', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z', 'hlc1');
            INSERT INTO ai_exclusion (id, workspace_id, entity_type, entity_id, created_at, updated_at, hlc)
              VALUES ('x1', 'ws-v17', 'reference', 'ref-1', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z', 'hlc2');
            "#,
        )
        .expect("Seed v17 rows");
    }

    let (db, report) = Db::init(paths.clone()).expect("Init DB applying v18");
    assert_eq!(report.initial_version, 17);
    assert_eq!(report.current_version, 27);
    assert_eq!(report.applied_count, 10);
    assert!(
        report.backup_created.is_some(),
        "A backup is taken before migration 18"
    );

    db.with_writer(|conn| {
        let kept: (i64, String) = conn.query_row(
            "SELECT ai_enabled, mode FROM ai_workspace_setting WHERE id = 's1'",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        assert_eq!(kept, (1, "own_key".to_string()));
        let flags: i64 = conn.query_row("SELECT count(*) FROM ai_exclusion", [], |r| r.get(0))?;
        assert_eq!(flags, 1, "the No AI flags are untouched");

        conn.execute_batch(
            r#"
            INSERT INTO ai_thread (id, workspace_id, scope_type, scope_id, title, created_at, updated_at, hlc)
              VALUES ('t1', 'ws-v17', 'paper', 'ref-1', 'First chat', '2026-12-02T00:00:00Z', '2026-12-02T00:00:00Z', 'h');
            INSERT INTO ai_message (id, workspace_id, thread_id, role, content_json, created_at, updated_at, hlc)
              VALUES ('m1', 'ws-v17', 't1', 'user', '{"text":"What is it about?"}', '2026-12-02T00:00:00Z', '2026-12-02T00:00:00Z', 'h');
            INSERT INTO ai_message_source (id, workspace_id, message_id, source_type, source_id, quote, created_at, updated_at, hlc)
              VALUES ('src1', 'ws-v17', 'm1', 'pdf_pages', 'att-1', 'a quote', '2026-12-02T00:00:00Z', '2026-12-02T00:00:00Z', 'h');
            "#,
        )?;
        let bad_scope = conn.execute(
            "INSERT INTO ai_thread (id, workspace_id, scope_type, title, created_at, updated_at, hlc) \
             VALUES ('t2', 'ws-v17', 'elsewhere', 'x', 'n', 'n', 'h')",
            [],
        );
        assert!(bad_scope.is_err(), "a thread has one of the five scopes");
        let bad_role = conn.execute(
            "INSERT INTO ai_message (id, workspace_id, thread_id, role, content_json, created_at, updated_at, hlc) \
             VALUES ('m2', 'ws-v17', 't1', 'system', '{}', 'n', 'n', 'h')",
            [],
        );
        assert!(bad_role.is_err(), "a message is a question or an answer");

        conn.execute("DELETE FROM ai_thread WHERE id = 't1'", [])?;
        let left: i64 = conn.query_row(
            "SELECT (SELECT count(*) FROM ai_message) + (SELECT count(*) FROM ai_message_source)",
            [],
            |r| r.get(0),
        )?;
        assert_eq!(left, 0, "deleting a conversation deletes its messages and passages");
        Ok(())
    })
    .expect("Verify chat tables");
}

#[test]
fn test_v18_to_v19_adds_cell_provenance_with_backup_and_keeps_everything() {
    let tmp = tempdir().expect("Failed to create tempdir");
    let paths =
        DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("Failed to initialize DbPaths");
    paths.ensure_dirs().expect("Ensure dirs");

    {
        let mut conn = Connection::open(&paths.db_path).expect("Open conn");
        conn.execute_batch(
            r#"
            PRAGMA journal_mode = WAL;
            PRAGMA foreign_keys = ON;
            CREATE TABLE schema_migrations (
                version INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                applied_at TEXT NOT NULL
            );
            "#,
        )
        .expect("Init migrations table");
        for m in &MIGRATIONS[0..18] {
            let tx = conn.transaction().expect("Tx");
            tx.execute_batch(m.sql).expect("Apply SQL");
            tx.execute(
                "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?1, ?2, '2026-12-02T00:00:00Z');",
                params![m.version, m.name],
            )
            .expect("Record migration");
            tx.commit().expect("Commit migration");
        }
        conn.execute_batch(
            r#"
            INSERT INTO workspace (id, name, slug, created_at, updated_at, hlc)
              VALUES ('ws-v18', 'V18', 'v18', '2026-12-02T00:00:00Z', '2026-12-02T00:00:00Z', 'hlc0');
            INSERT INTO database (id, workspace_id, name, created_at, updated_at, hlc)
              VALUES ('db1', 'ws-v18', 'Review', '2026-12-02T00:00:00Z', '2026-12-02T00:00:00Z', 'h');
            INSERT INTO property (id, workspace_id, database_id, name, property_type, position, created_at, updated_at, hlc)
              VALUES ('p1', 'ws-v18', 'db1', 'Key findings', 'text', 1.0, '2026-12-02T00:00:00Z', '2026-12-02T00:00:00Z', 'h');
            INSERT INTO row (id, workspace_id, database_id, values_json, created_at, updated_at, hlc)
              VALUES ('r1', 'ws-v18', 'db1', '{"p1":"My own note"}', '2026-12-02T00:00:00Z', '2026-12-02T00:00:00Z', 'h');
            "#,
        )
        .expect("Seed v18 rows");
    }

    let (db, report) = Db::init(paths.clone()).expect("Init DB applying v19");
    assert_eq!(report.initial_version, 18);
    assert_eq!(report.current_version, 27);
    assert_eq!(report.applied_count, 9);
    assert!(
        report.backup_created.is_some(),
        "A backup is taken before migration 19"
    );

    db.with_writer(|conn| {
        let kept: String = conn.query_row("SELECT values_json FROM row WHERE id = 'r1'", [], |r| {
            r.get(0)
        })?;
        assert_eq!(kept, r#"{"p1":"My own note"}"#, "cells are untouched");

        conn.execute(
            "INSERT INTO ai_cell_provenance (id, workspace_id, row_id, property_id, value_json, model, created_at, updated_at, hlc) \
             VALUES ('c1', 'ws-v18', 'r1', 'p1', '\"x\"', 'gpt-5-mini', 'n', 'n', 'h')",
            [],
        )?;
        let state: String = conn.query_row(
            "SELECT state FROM ai_cell_provenance WHERE id = 'c1'",
            [],
            |r| r.get(0),
        )?;
        assert_eq!(state, "unconfirmed", "a new fill starts unconfirmed");
        let twice = conn.execute(
            "INSERT INTO ai_cell_provenance (id, workspace_id, row_id, property_id, value_json, model, created_at, updated_at, hlc) \
             VALUES ('c2', 'ws-v18', 'r1', 'p1', '\"y\"', 'gpt-5-mini', 'n', 'n', 'h')",
            [],
        );
        assert!(twice.is_err(), "a cell has one live record");
        let bad_state = conn.execute(
            "UPDATE ai_cell_provenance SET state = 'maybe' WHERE id = 'c1'",
            [],
        );
        assert!(bad_state.is_err(), "a cell is unconfirmed or confirmed");

        conn.execute("DELETE FROM row WHERE id = 'r1'", [])?;
        let left: i64 = conn.query_row("SELECT count(*) FROM ai_cell_provenance", [], |r| r.get(0))?;
        assert_eq!(left, 0, "deleting a row deletes its records");
        Ok(())
    })
    .expect("Verify provenance table");
}

#[test]
fn test_v19_to_v20_adds_study_tables_with_backup_and_keeps_everything() {
    let tmp = tempdir().expect("Failed to create tempdir");
    let paths =
        DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("Failed to initialize DbPaths");
    paths.ensure_dirs().expect("Ensure dirs");

    {
        let mut conn = Connection::open(&paths.db_path).expect("Open conn");
        conn.execute_batch(
            r#"
            PRAGMA journal_mode = WAL;
            PRAGMA foreign_keys = ON;
            CREATE TABLE schema_migrations (
                version INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                applied_at TEXT NOT NULL
            );
            "#,
        )
        .expect("Init migrations table");
        for m in &MIGRATIONS[0..19] {
            let tx = conn.transaction().expect("Tx");
            tx.execute_batch(m.sql).expect("Apply SQL");
            tx.execute(
                "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?1, ?2, '2026-12-03T00:00:00Z');",
                params![m.version, m.name],
            )
            .expect("Record migration");
            tx.commit().expect("Commit migration");
        }
        conn.execute_batch(
            r#"
            INSERT INTO workspace (id, name, slug, created_at, updated_at, hlc)
              VALUES ('ws-v19', 'V19', 'v19', '2026-12-03T00:00:00Z', '2026-12-03T00:00:00Z', 'hlc0');
            INSERT INTO reference (id, workspace_id, item_type, title, created_at, updated_at, hlc)
              VALUES ('ref1', 'ws-v19', 'journalArticle', 'A paper', '2026-12-03T00:00:00Z', '2026-12-03T00:00:00Z', 'h');
            "#,
        )
        .expect("Seed v19 rows");
    }

    let (db, report) = Db::init(paths.clone()).expect("Init DB applying v20");
    assert_eq!(report.initial_version, 19);
    assert_eq!(report.current_version, 27);
    assert_eq!(report.applied_count, 8);
    assert!(
        report.backup_created.is_some(),
        "A backup is taken before migration 20"
    );

    db.with_writer(|conn| {
        let title: String =
            conn.query_row("SELECT title FROM reference WHERE id = 'ref1'", [], |r| r.get(0))?;
        assert_eq!(title, "A paper", "the library is untouched");

        conn.execute(
            "INSERT INTO study_deck (id, workspace_id, name, created_at, updated_at, hlc)              VALUES ('d1', 'ws-v19', 'Deck', 'n', 'n', 'h')",
            [],
        )?;
        conn.execute(
            "INSERT INTO study_card (id, workspace_id, deck_id, front, back, reference_id, created_at, updated_at, hlc)              VALUES ('k1', 'ws-v19', 'd1', 'Q?', 'A.', 'ref1', 'n', 'n', 'h')",
            [],
        )?;
        let (state, kind, ai): (String, String, i64) = conn.query_row(
            "SELECT state, kind, ai_generated FROM study_card WHERE id = 'k1'",
            [],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )?;
        assert_eq!(
            (state.as_str(), kind.as_str(), ai),
            ("active", "flashcard", 0),
            "a hand-made card is active"
        );
        let bad_state = conn.execute("UPDATE study_card SET state = 'maybe' WHERE id = 'k1'", []);
        assert!(bad_state.is_err(), "a card is draft, active or suspended");
        let bad_kind = conn.execute("UPDATE study_card SET kind = 'essay' WHERE id = 'k1'", []);
        assert!(bad_kind.is_err());
        let bad_source = conn.execute("UPDATE study_deck SET source_type = 'web' WHERE id = 'd1'", []);
        assert!(bad_source.is_err());

        conn.execute(
            "INSERT INTO study_review (id, workspace_id, card_id, grade, reviewed_at, interval_days, ease, due_at, created_at, updated_at, hlc)              VALUES ('r1', 'ws-v19', 'k1', 3, 'n', 1, 2.5, 'n', 'n', 'n', 'h')",
            [],
        )?;
        let bad_grade = conn.execute("UPDATE study_review SET grade = 5 WHERE id = 'r1'", []);
        assert!(bad_grade.is_err(), "a grade is 1 to 4");

        conn.execute("DELETE FROM reference WHERE id = 'ref1'", [])?;
        let source: Option<String> =
            conn.query_row("SELECT reference_id FROM study_card WHERE id = 'k1'", [], |r| r.get(0))?;
        assert!(source.is_none(), "a card outlives its paper");

        conn.execute("DELETE FROM study_deck WHERE id = 'd1'", [])?;
        let cards: i64 = conn.query_row("SELECT count(*) FROM study_card", [], |r| r.get(0))?;
        let reviews: i64 = conn.query_row("SELECT count(*) FROM study_review", [], |r| r.get(0))?;
        assert_eq!((cards, reviews), (0, 0), "deleting a deck deletes its cards and reviews");
        Ok(())
    })
    .expect("Verify study tables");
}

#[test]
fn test_v20_to_v21_adds_collect_runs_with_backup_and_keeps_everything() {
    let tmp = tempdir().expect("Failed to create tempdir");
    let paths =
        DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("Failed to initialize DbPaths");
    paths.ensure_dirs().expect("Ensure dirs");

    {
        let mut conn = Connection::open(&paths.db_path).expect("Open conn");
        conn.execute_batch(
            r#"
            PRAGMA journal_mode = WAL;
            PRAGMA foreign_keys = ON;
            CREATE TABLE schema_migrations (
                version INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                applied_at TEXT NOT NULL
            );
            "#,
        )
        .expect("Init migrations table");
        for m in &MIGRATIONS[0..20] {
            let tx = conn.transaction().expect("Tx");
            tx.execute_batch(m.sql).expect("Apply SQL");
            tx.execute(
                "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?1, ?2, '2026-12-03T00:00:00Z');",
                params![m.version, m.name],
            )
            .expect("Record migration");
            tx.commit().expect("Commit migration");
        }
        conn.execute_batch(
            r#"
            INSERT INTO workspace (id, name, slug, created_at, updated_at, hlc)
              VALUES ('ws-v20', 'V20', 'v20', '2026-12-03T00:00:00Z', '2026-12-03T00:00:00Z', 'hlc0');
            INSERT INTO reference (id, workspace_id, item_type, title, created_at, updated_at, hlc)
              VALUES ('ref1', 'ws-v20', 'journalArticle', 'A paper', '2026-12-03T00:00:00Z', '2026-12-03T00:00:00Z', 'h');
            INSERT INTO database (id, workspace_id, name, created_at, updated_at, hlc)
              VALUES ('db1', 'ws-v20', 'Candidates: sleep', 'n', 'n', 'h');
            "#,
        )
        .expect("Seed v20 rows");
    }

    let (db, report) = Db::init(paths.clone()).expect("Init DB applying v21");
    assert_eq!(report.initial_version, 20);
    assert_eq!(report.current_version, 27);
    assert_eq!(report.applied_count, 7);
    assert!(
        report.backup_created.is_some(),
        "A backup is taken before migration 21"
    );

    db.with_writer(|conn| {
        let title: String =
            conn.query_row("SELECT title FROM reference WHERE id = 'ref1'", [], |r| r.get(0))?;
        assert_eq!(title, "A paper", "the library is untouched");

        conn.execute(
            "INSERT INTO collect_run (id, workspace_id, prompt, database_id, created_at, updated_at, hlc) \
             VALUES ('run1', 'ws-v20', 'sleep trials', 'db1', 'n', 'n', 'h')",
            [],
        )?;
        let (state, steps, queries): (String, i64, String) = conn.query_row(
            "SELECT state, steps_done, queries_json FROM collect_run WHERE id = 'run1'",
            [],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )?;
        assert_eq!(
            (state.as_str(), steps, queries.as_str()),
            ("running", 0, "[]"),
            "a new run starts running with no steps"
        );
        let bad_state = conn.execute("UPDATE collect_run SET state = 'paused' WHERE id = 'run1'", []);
        assert!(bad_state.is_err(), "a run is running, done, stopped, cancelled or failed");

        conn.execute("DELETE FROM database WHERE id = 'db1'", [])?;
        let runs: i64 = conn.query_row("SELECT count(*) FROM collect_run", [], |r| r.get(0))?;
        assert_eq!(runs, 0, "a run goes with its candidates database");
        let papers: i64 = conn.query_row("SELECT count(*) FROM reference", [], |r| r.get(0))?;
        assert_eq!(papers, 1, "no paper is ever removed with a run");
        Ok(())
    })
    .expect("Verify collect_run");
}

#[test]
fn test_v21_to_v22_adds_integrity_tables_with_backup_and_keeps_everything() {
    let tmp = tempdir().expect("Failed to create tempdir");
    let paths =
        DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("Failed to initialize DbPaths");
    paths.ensure_dirs().expect("Ensure dirs");

    {
        let mut conn = Connection::open(&paths.db_path).expect("Open conn");
        conn.execute_batch(
            r#"
            PRAGMA journal_mode = WAL;
            PRAGMA foreign_keys = ON;
            CREATE TABLE schema_migrations (
                version INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                applied_at TEXT NOT NULL
            );
            "#,
        )
        .expect("Init migrations table");
        for m in &MIGRATIONS[0..21] {
            if m.version == 13 {
                // A workspace that exists before the built-in References database is made.
                conn.execute_batch(
                    "INSERT INTO workspace (id, name, slug, created_at, updated_at, hlc)                      VALUES ('ws-v21', 'V21', 'v21', '2026-12-04T00:00:00Z', '2026-12-04T00:00:00Z', 'hlc0');",
                )
                .expect("Seed workspace");
            }
            let tx = conn.transaction().expect("Tx");
            tx.execute_batch(m.sql).expect("Apply SQL");
            tx.execute(
                "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?1, ?2, '2026-12-04T00:00:00Z');",
                params![m.version, m.name],
            )
            .expect("Record migration");
            tx.commit().expect("Commit migration");
        }
        conn.execute_batch(
            r#"
            INSERT INTO reference (id, workspace_id, item_type, title, status, created_at, updated_at, hlc)
              VALUES ('ref1', 'ws-v21', 'journalArticle', 'A paper', 'to_read', '2026-12-04T00:00:00Z', '2026-12-04T00:00:00Z', 'h');
            "#,
        )
        .expect("Seed v21 rows");
        // The person changed one of the two views of the References database; the other is still
        // the default.
        let ids: Vec<String> = conn
            .prepare("SELECT id FROM view WHERE database_id = 'db-references-builtin-ws-v21' ORDER BY id")
            .and_then(|mut q| q.query_map([], |r| r.get(0))?.collect())
            .expect("List views");
        assert!(
            ids.len() >= 2,
            "the References database has its two default views"
        );
        conn.execute(
            "UPDATE view SET layout_config = '{\"hidden\":[],\"order\":[\"@title\"],\"widths\":{}}' WHERE id = ?1",
            params![ids[0]],
        )
        .expect("Customise a view");
    }

    let (db, report) = Db::init(paths.clone()).expect("Init DB applying v22");
    assert_eq!(report.initial_version, 21);
    assert_eq!(report.current_version, 27);
    assert_eq!(report.applied_count, 6);
    assert!(
        report.backup_created.is_some(),
        "A backup is taken before migration 22"
    );

    db.with_writer(|conn| {
        let column: (String, String, i64) = conn.query_row(
            "SELECT name, property_type, count(*) FROM property WHERE id = 'db-references-builtin-ws-v21:verification'",
            [],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )?;
        assert_eq!(column, ("Verification".to_string(), "select".to_string(), 1));
        let mut with_column = 0;
        let mut customised = 0;
        let mut seen = Vec::new();
        let mut stmt = conn.prepare(
            "SELECT layout_config FROM view WHERE database_id = 'db-references-builtin-ws-v21'",
        )?;
        for layout in stmt.query_map([], |r| r.get::<_, String>(0))? {
            let layout = layout?;
            seen.push(layout.clone());
            if layout.contains(":verification") {
                with_column += 1;
            } else if layout.contains("\"order\":[\"@title\"]") {
                customised += 1;
            }
        }
        assert_eq!(customised, 1, "a layout the person changed is left alone");
        assert!(
            with_column >= 1,
            "an untouched default layout shows the column: {seen:?}"
        );
        drop(stmt);

        let (title, reading): (String, String) = conn.query_row(
            "SELECT title, status FROM reference WHERE id = 'ref1'",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        assert_eq!(
            (title.as_str(), reading.as_str()),
            ("A paper", "to_read"),
            "the library and the reading status are untouched"
        );

        conn.execute(
            "INSERT INTO reference_verification (id, workspace_id, reference_id, status, summary_text, fingerprint, checked_at, created_at, updated_at, hlc) \
             VALUES ('v1', 'ws-v21', 'ref1', 'verified', 'Found.', 'fp', 'n', 'n', 'n', 'h')",
            [],
        )?;
        let second = conn.execute(
            "INSERT INTO reference_verification (id, workspace_id, reference_id, status, summary_text, fingerprint, checked_at, created_at, updated_at, hlc) \
             VALUES ('v2', 'ws-v21', 'ref1', 'not_found', 'None.', 'fp', 'n', 'n', 'n', 'h')",
            [],
        );
        assert!(second.is_err(), "one active result per reference");
        let bad = conn.execute("UPDATE reference_verification SET status = 'fake' WHERE id = 'v1'", []);
        assert!(bad.is_err(), "only the five statuses are allowed");

        conn.execute(
            "INSERT INTO integrity_dismissal (id, workspace_id, subject_type, subject_id, check_kind, fingerprint, reason_code, created_at, updated_at, hlc) \
             VALUES ('d1', 'ws-v21', 'reference', 'ref1', 'verification', 'fp', 'false_flag', 'n', 'n', 'h')",
            [],
        )?;
        let again = conn.execute(
            "INSERT INTO integrity_dismissal (id, workspace_id, subject_type, subject_id, check_kind, fingerprint, reason_code, created_at, updated_at, hlc) \
             VALUES ('d2', 'ws-v21', 'reference', 'ref1', 'verification', 'fp', 'other', 'n', 'n', 'h')",
            [],
        );
        assert!(again.is_err(), "one live dismissal per flag");
        conn.execute("UPDATE integrity_dismissal SET deleted_at = 'n' WHERE id = 'd1'", [])?;
        conn.execute(
            "INSERT INTO integrity_dismissal (id, workspace_id, subject_type, subject_id, check_kind, fingerprint, reason_code, created_at, updated_at, hlc) \
             VALUES ('d3', 'ws-v21', 'reference', 'ref1', 'verification', 'fp', 'other', 'n', 'n', 'h')",
            [],
        )?;

        conn.execute("DELETE FROM reference WHERE id = 'ref1'", [])?;
        let results: i64 =
            conn.query_row("SELECT count(*) FROM reference_verification", [], |r| r.get(0))?;
        assert_eq!(results, 0, "a result goes with its reference");
        Ok(())
    })
    .expect("Verify integrity tables");
}

#[test]
fn test_v22_to_v23_adds_notifications_and_retraction_alerts_with_backup_and_keeps_everything() {
    let tmp = tempdir().expect("Failed to create tempdir");
    let paths =
        DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("Failed to initialize DbPaths");
    paths.ensure_dirs().expect("Ensure dirs");

    {
        let mut conn = Connection::open(&paths.db_path).expect("Open conn");
        conn.execute_batch(
            r#"
            PRAGMA journal_mode = WAL;
            PRAGMA foreign_keys = ON;
            CREATE TABLE schema_migrations (
                version INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                applied_at TEXT NOT NULL
            );
            "#,
        )
        .expect("Init migrations table");
        for m in &MIGRATIONS[0..22] {
            if m.version == 13 {
                conn.execute_batch(
                    "INSERT INTO workspace (id, name, slug, created_at, updated_at, hlc) \
                     VALUES ('ws-v22', 'V22', 'v22', '2026-12-04T00:00:00Z', '2026-12-04T00:00:00Z', 'hlc0');",
                )
                .expect("Seed workspace");
            }
            let tx = conn.transaction().expect("Tx");
            tx.execute_batch(m.sql).expect("Apply SQL");
            tx.execute(
                "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?1, ?2, '2026-12-04T00:00:00Z');",
                params![m.version, m.name],
            )
            .expect("Record migration");
            tx.commit().expect("Commit migration");
        }
        conn.execute_batch(
            r#"
            INSERT INTO reference (id, workspace_id, item_type, title, status, created_at, updated_at, hlc)
              VALUES ('ref1', 'ws-v22', 'journalArticle', 'A paper', 'to_read', '2026-12-04T00:00:00Z', '2026-12-04T00:00:00Z', 'h');
            "#,
        )
        .expect("Seed v22 rows");
        let ids: Vec<String> = conn
            .prepare("SELECT id FROM view WHERE database_id = 'db-references-builtin-ws-v22' ORDER BY id")
            .and_then(|mut q| q.query_map([], |r| r.get(0))?.collect())
            .expect("List views");
        assert!(
            ids.len() >= 2,
            "the References database has its two default views"
        );
        conn.execute(
            "UPDATE view SET layout_config = '{\"hidden\":[],\"order\":[\"@title\"],\"widths\":{}}' WHERE id = ?1",
            params![ids[0]],
        )
        .expect("Customise a view");
    }

    let (db, report) = Db::init(paths.clone()).expect("Init DB applying v23");
    assert_eq!(report.initial_version, 22);
    assert_eq!(report.current_version, 27);
    assert_eq!(report.applied_count, 5);
    assert!(
        report.backup_created.is_some(),
        "A backup is taken before migration 23"
    );

    db.with_writer(|conn| {
        let column: (String, i64) = conn.query_row(
            "SELECT name, count(*) FROM property WHERE id = 'db-references-builtin-ws-v22:retraction'",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        assert_eq!(column, ("Retraction notice".to_string(), 1));
        let mut with_column = 0;
        let mut customised = 0;
        let mut stmt = conn.prepare(
            "SELECT layout_config FROM view WHERE database_id = 'db-references-builtin-ws-v22'",
        )?;
        for layout in stmt.query_map([], |r| r.get::<_, String>(0))? {
            let layout = layout?;
            if layout.contains(":retraction") {
                assert!(layout.contains(":verification"), "the Verification column stays");
                with_column += 1;
            } else if layout.contains("\"order\":[\"@title\"]") {
                customised += 1;
            }
        }
        assert_eq!(customised, 1, "a layout the person changed is left alone");
        assert!(with_column >= 1, "an untouched default layout shows the column");
        drop(stmt);

        let (title, reading): (String, String) = conn.query_row(
            "SELECT title, status FROM reference WHERE id = 'ref1'",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        assert_eq!((title.as_str(), reading.as_str()), ("A paper", "to_read"));

        // A notification is unique by its key, but a deleted one frees the key.
        let notify = |id: &str, key: &str| {
            conn.execute(
                "INSERT INTO app_notification (id, workspace_id, kind, title, source_key, created_at, updated_at, hlc) \
                 VALUES (?1, 'ws-v22', 'retraction', 'T', ?2, 'n', 'n', 'h')",
                params![id, key],
            )
        };
        notify("n1", "retraction:a")?;
        assert!(notify("n2", "retraction:a").is_err(), "one live notification per key");
        notify("n3", "retraction:b")?;
        conn.execute("UPDATE app_notification SET deleted_at = 'n' WHERE id = 'n1'", [])?;
        notify("n4", "retraction:a")?;
        let bad_kind = conn.execute(
            "INSERT INTO app_notification (id, workspace_id, kind, title, source_key, created_at, updated_at, hlc) \
             VALUES ('n5', 'ws-v22', 'spam', 'T', 'k', 'n', 'n', 'h')",
            [],
        );
        assert!(bad_kind.is_err(), "only the four kinds are allowed");

        let alert = |id: &str, nature: &str, notice: &str| {
            conn.execute(
                "INSERT INTO retraction_alert (id, workspace_id, reference_id, nature, notice_doi, source, first_seen_at, created_at, updated_at, hlc) \
                 VALUES (?1, 'ws-v22', 'ref1', ?2, ?3, 'retraction_watch', 'n', 'n', 'n', 'h')",
                params![id, nature, notice],
            )
        };
        alert("a1", "retraction", "10.1/n")?;
        assert!(alert("a2", "retraction", "10.1/n").is_err(), "one alert per notice");
        alert("a3", "correction", "10.1/n")?;
        alert("a4", "retraction", "10.1/other")?;
        assert!(alert("a5", "bogus", "x").is_err(), "only the four natures are allowed");

        conn.execute("DELETE FROM reference WHERE id = 'ref1'", [])?;
        let left: i64 = conn.query_row("SELECT count(*) FROM retraction_alert", [], |r| r.get(0))?;
        assert_eq!(left, 0, "an alert goes with its reference");
        Ok(())
    })
    .expect("Verify notification and alert tables");
}

#[test]
fn test_v23_to_v24_adds_source_notes_with_backup_and_keeps_everything() {
    let tmp = tempdir().expect("Failed to create tempdir");
    let paths =
        DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("Failed to initialize DbPaths");
    paths.ensure_dirs().expect("Ensure dirs");

    {
        let mut conn = Connection::open(&paths.db_path).expect("Open conn");
        conn.execute_batch(
            r#"
            PRAGMA journal_mode = WAL;
            PRAGMA foreign_keys = ON;
            CREATE TABLE schema_migrations (
                version INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                applied_at TEXT NOT NULL
            );
            "#,
        )
        .expect("Init migrations table");
        for m in &MIGRATIONS[0..23] {
            if m.version == 13 {
                conn.execute_batch(
                    "INSERT INTO workspace (id, name, slug, created_at, updated_at, hlc) \
                     VALUES ('ws-v23', 'V23', 'v23', '2026-12-08T00:00:00Z', '2026-12-08T00:00:00Z', 'hlc0');",
                )
                .expect("Seed workspace");
            }
            let tx = conn.transaction().expect("Tx");
            tx.execute_batch(m.sql).expect("Apply SQL");
            tx.execute(
                "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?1, ?2, '2026-12-08T00:00:00Z');",
                params![m.version, m.name],
            )
            .expect("Record migration");
            tx.commit().expect("Commit migration");
        }
        conn.execute_batch(
            r#"
            INSERT INTO reference (id, workspace_id, item_type, title, status, created_at, updated_at, hlc)
              VALUES ('ref1', 'ws-v23', 'journalArticle', 'A paper', 'to_read', '2026-12-08T00:00:00Z', '2026-12-08T00:00:00Z', 'h');
            "#,
        )
        .expect("Seed v23 rows");
        let ids: Vec<String> = conn
            .prepare("SELECT id FROM view WHERE database_id = 'db-references-builtin-ws-v23' ORDER BY id")
            .and_then(|mut q| q.query_map([], |r| r.get(0))?.collect())
            .expect("List views");
        conn.execute(
            "UPDATE view SET layout_config = '{\"hidden\":[],\"order\":[\"@title\"],\"widths\":{}}' WHERE id = ?1",
            params![ids[0]],
        )
        .expect("Customise a view");
    }

    let (db, report) = Db::init(paths.clone()).expect("Init DB applying v24");
    assert_eq!(report.initial_version, 23);
    assert_eq!(report.current_version, 27);
    assert_eq!(report.applied_count, 4);
    assert!(
        report.backup_created.is_some(),
        "A backup is taken before migration 24"
    );

    db.with_writer(|conn| {
        let column: (String, i64) = conn.query_row(
            "SELECT name, count(*) FROM property WHERE id = 'db-references-builtin-ws-v23:source_notes'",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        assert_eq!(column, ("Source notes".to_string(), 1));
        let mut with_column = 0;
        let mut customised = 0;
        let mut stmt = conn.prepare(
            "SELECT layout_config FROM view WHERE database_id = 'db-references-builtin-ws-v23'",
        )?;
        for layout in stmt.query_map([], |r| r.get::<_, String>(0))? {
            let layout = layout?;
            if layout.contains(":source_notes") {
                assert!(layout.contains(":verification"), "the Verification column stays");
                with_column += 1;
            } else if layout.contains("\"order\":[\"@title\"]") {
                customised += 1;
            }
        }
        assert_eq!(customised, 1, "a layout the person changed is left alone");
        assert!(with_column >= 1, "an untouched default layout shows the column");
        drop(stmt);

        let title: String =
            conn.query_row("SELECT title FROM reference WHERE id = 'ref1'", [], |r| r.get(0))?;
        assert_eq!(title, "A paper");

        let note = |id: &str, kind: &str, key: &str| {
            conn.execute(
                "INSERT INTO reference_source_note (id, workspace_id, reference_id, kind, subject_key, fingerprint, found_at, created_at, updated_at, hlc) \
                 VALUES (?1, 'ws-v23', 'ref1', ?2, ?3, 'fp', 'n', 'n', 'n', 'h')",
                params![id, kind, key],
            )
        };
        note("n1", "doaj", "doaj")?;
        assert!(note("n2", "doaj", "doaj").is_err(), "one live note per subject");
        conn.execute("UPDATE reference_source_note SET deleted_at = 'n' WHERE id = 'n1'", [])?;
        note("n3", "doaj", "doaj")?;
        assert!(note("n4", "predatory", "x").is_err(), "only the five kinds are allowed");
        conn.execute("DELETE FROM reference WHERE id = 'ref1'", [])?;
        let left: i64 =
            conn.query_row("SELECT count(*) FROM reference_source_note", [], |r| r.get(0))?;
        assert_eq!(left, 0, "a note goes with its reference");
        Ok(())
    })
    .expect("Verify the source note table");
}

#[test]
fn test_v24_to_v25_adds_the_link_check_cache_with_backup_and_keeps_everything() {
    let tmp = tempdir().expect("Failed to create tempdir");
    let paths =
        DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("Failed to initialize DbPaths");
    paths.ensure_dirs().expect("Ensure dirs");

    {
        let mut conn = Connection::open(&paths.db_path).expect("Open conn");
        conn.execute_batch(
            r#"
            PRAGMA journal_mode = WAL;
            PRAGMA foreign_keys = ON;
            CREATE TABLE schema_migrations (
                version INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                applied_at TEXT NOT NULL
            );
            "#,
        )
        .expect("Init migrations table");
        for m in &MIGRATIONS[0..24] {
            if m.version == 13 {
                conn.execute_batch(
                    "INSERT INTO workspace (id, name, slug, created_at, updated_at, hlc)                      VALUES ('ws-v24', 'V24', 'v24', '2026-12-09T00:00:00Z', '2026-12-09T00:00:00Z', 'hlc0');",
                )
                .expect("Seed workspace");
            }
            let tx = conn.transaction().expect("Tx");
            tx.execute_batch(m.sql).expect("Apply SQL");
            tx.execute(
                "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?1, ?2, '2026-12-09T00:00:00Z');",
                params![m.version, m.name],
            )
            .expect("Record migration");
            tx.commit().expect("Commit migration");
        }
        conn.execute_batch(
            r#"
            INSERT INTO reference (id, workspace_id, item_type, title, status, created_at, updated_at, hlc)
              VALUES ('ref1', 'ws-v24', 'journalArticle', 'A paper', 'to_read', '2026-12-09T00:00:00Z', '2026-12-09T00:00:00Z', 'h');
            INSERT INTO integrity_dismissal (id, workspace_id, subject_type, subject_id, check_kind, fingerprint, reason_code, created_at, updated_at, hlc)
              VALUES ('d1', 'ws-v24', 'reference', 'ref1', 'verification', 'f', 'other', 'n', 'n', 'h');
            "#,
        )
        .expect("Seed v24 rows");
    }

    let (db, report) = Db::init(paths.clone()).expect("Init DB applying v25");
    assert_eq!(report.initial_version, 24);
    assert_eq!(report.current_version, 27);
    assert_eq!(report.applied_count, 3);
    assert!(
        report.backup_created.is_some(),
        "A backup is taken before migration 25"
    );

    db.with_writer(|conn| {
        let kept: i64 = conn.query_row(
            "SELECT (SELECT count(*) FROM reference) + (SELECT count(*) FROM integrity_dismissal)",
            [],
            |r| r.get(0),
        )?;
        assert_eq!(kept, 2);
        let insert = |id: &str, kind: &str, status: &str| {
            conn.execute(
                "INSERT INTO link_check (id, workspace_id, url, kind, status, checked_at, created_at, updated_at, hlc)                  VALUES (?1, 'ws-v24', 'https://example.org/a', ?2, ?3, 'n', 'n', 'n', 'h')",
                params![id, kind, status],
            )
        };
        insert("l1", "web", "ok")?;
        assert!(insert("l2", "web", "ok").is_err(), "one live result per address");
        assert!(insert("l3", "ftp", "ok").is_err());
        assert!(insert("l4", "doi", "dead").is_err());
        // The way back written in docs/db-schema.md.
        conn.execute_batch(
            "DROP TABLE link_check; DELETE FROM schema_migrations WHERE version = 25;",
        )?;
        Ok(())
    })
    .expect("Check the link check table");
}

#[test]
fn test_v25_to_v26_adds_follows_and_the_feed_with_backup_and_keeps_everything() {
    let tmp = tempdir().expect("Failed to create tempdir");
    let paths =
        DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("Failed to initialize DbPaths");
    paths.ensure_dirs().expect("Ensure dirs");

    {
        let mut conn = Connection::open(&paths.db_path).expect("Open conn");
        conn.execute_batch(
            r#"
            PRAGMA journal_mode = WAL;
            PRAGMA foreign_keys = ON;
            CREATE TABLE schema_migrations (
                version INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                applied_at TEXT NOT NULL
            );
            "#,
        )
        .expect("Init migrations table");
        for m in &MIGRATIONS[0..25] {
            if m.version == 13 {
                conn.execute_batch(
                    "INSERT INTO workspace (id, name, slug, created_at, updated_at, hlc)                      VALUES ('ws-v25', 'V25', 'v25', '2026-12-10T00:00:00Z', '2026-12-10T00:00:00Z', 'hlc0');",
                )
                .expect("Seed workspace");
            }
            let tx = conn.transaction().expect("Tx");
            tx.execute_batch(m.sql).expect("Apply SQL");
            tx.execute(
                "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?1, ?2, '2026-12-10T00:00:00Z');",
                params![m.version, m.name],
            )
            .expect("Record migration");
            tx.commit().expect("Commit migration");
        }
        conn.execute_batch(
            r#"
            INSERT INTO reference (id, workspace_id, item_type, title, status, created_at, updated_at, hlc)
              VALUES ('ref1', 'ws-v25', 'journalArticle', 'A paper', 'to_read', '2026-12-10T00:00:00Z', '2026-12-10T00:00:00Z', 'h');
            "#,
        )
        .expect("Seed v25 rows");
    }

    let (db, report) = Db::init(paths.clone()).expect("Init DB applying v26");
    assert_eq!(report.initial_version, 25);
    assert_eq!(report.current_version, 27);
    assert_eq!(report.applied_count, 2);
    assert!(
        report.backup_created.is_some(),
        "A backup is taken before migration 26"
    );

    db.with_writer(|conn| {
        let kept: i64 = conn.query_row("SELECT count(*) FROM reference", [], |r| r.get(0))?;
        assert_eq!(kept, 1, "the library is untouched");

        let follow = |id: &str, kind: &str, hours: i64| {
            conn.execute(
                "INSERT INTO follow (id, workspace_id, kind, label, interval_hours, created_at, updated_at, hlc)                  VALUES (?1, 'ws-v25', ?2, 'L', ?3, 'n', 'n', 'h')",
                params![id, kind, hours],
            )
        };
        follow("f1", "author", 24)?;
        assert!(follow("f2", "journal", 24).is_err(), "only the four kinds");
        assert!(follow("f3", "topic", 12).is_err(), "never checked more than daily");
        let item = |id: &str, work: &str, state: &str| {
            conn.execute(
                "INSERT INTO feed_item (id, workspace_id, follow_id, openalex_id, title, first_seen_at, state, created_at, updated_at, hlc)                  VALUES (?1, 'ws-v25', 'f1', ?2, 'T', 'n', ?3, 'n', 'n', 'h')",
                params![id, work, state],
            )
        };
        item("i1", "W1", "new")?;
        assert!(item("i2", "W1", "new").is_err(), "one live item per follow and work");
        assert!(item("i3", "W2", "unread").is_err(), "only the four states");
        // The way back written in docs/db-schema.md.
        conn.execute_batch(
            "DROP TABLE feed_item; DROP TABLE follow; DELETE FROM schema_migrations WHERE version = 26;",
        )?;
        Ok(())
    })
    .expect("Check the follow tables");
}

/// A library as an older version left it: only the first migration applied, with a workspace.
fn old_library(paths: &DbPaths) {
    let conn = Connection::open(&paths.db_path).expect("Open conn");
    conn.execute_batch(
        "CREATE TABLE schema_migrations (
             version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL
         );",
    )
    .expect("migrations table");
    conn.execute_batch(MIGRATIONS[0].sql)
        .expect("first migration");
    conn.execute_batch(
        "INSERT INTO schema_migrations VALUES (1, '0001_initial_schema', '2026-01-01T00:00:00Z');
         INSERT INTO workspace (id, name, slug, created_at, updated_at, hlc)
         VALUES ('ws-old', 'Kept', 'kept', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', 'h');",
    )
    .expect("old data");
}

fn version_of(database: &std::path::Path) -> i64 {
    Connection::open(database)
        .expect("open")
        .query_row("SELECT MAX(version) FROM schema_migrations", [], |row| {
            row.get(0)
        })
        .expect("version")
}

// Stage O7: what an update relies on when the new version changes the database.
#[test]
fn the_backup_made_before_a_migration_is_a_checked_copy_of_the_old_library() {
    let tmp = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("paths");
    old_library(&paths);

    let (_db, report) = Db::init(paths.clone()).expect("migrate");
    let backup = paths
        .backups_dir
        .join(report.backup_created.expect("a backup before migrating"));

    assert_eq!(version_of(&backup), 1, "taken before any migration");
    let conn = Connection::open(&backup).expect("open the backup");
    let check: String = conn
        .query_row("PRAGMA quick_check", [], |row| row.get(0))
        .expect("quick_check");
    assert_eq!(check, "ok");
    let name: String = conn
        .query_row(
            "SELECT name FROM workspace WHERE id = 'ws-old'",
            [],
            |row| row.get(0),
        )
        .expect("the old data");
    assert_eq!(name, "Kept");
}

#[test]
fn no_migration_is_applied_when_the_backup_cannot_be_made() {
    let tmp = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("paths");
    old_library(&paths);
    // A file where the backups folder belongs.
    std::fs::remove_dir_all(&paths.backups_dir).expect("remove");
    std::fs::write(&paths.backups_dir, b"in the way").expect("block");

    assert!(Db::init(paths.clone()).is_err());

    assert_eq!(version_of(&paths.db_path), 1, "the library is as it was");
}
