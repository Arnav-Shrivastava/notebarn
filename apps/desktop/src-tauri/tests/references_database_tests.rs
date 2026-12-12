// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The built-in References database: migration 13, the projection of reference data into
//! database rows, and the routing of edits back to the reference tables.
//!
//! The Library is a database, but the reference tables stay the only source of truth. These
//! tests prove that reference data is identical before and after the change, and that reading
//! the library through the database engine never alters it.

mod common;

use common::with_words;
use notebarn_lib::db::database_query::query_rows;
use notebarn_lib::db::databases::{
    create_property, create_row, delete_property, delete_row, get_references_database, get_row,
    list_databases, list_properties, update_property, update_row,
};
use notebarn_lib::db::literature_review::create_literature_review;
use notebarn_lib::db::projections::references::{references_database_id, Field};
use notebarn_lib::db::references::list_items;
use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::error::AppError;
use notebarn_lib::migrations::MIGRATIONS;
use notebarn_lib::models::*;
use rusqlite::{params, Connection};
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
use tempfile::tempdir;

const STAMP: &str = "2026-11-12T00:00:00Z";

/// Writes a small but varied library into the reference tables with plain SQL, so the same data
/// can be created on a database at any schema version.
fn seed_library(conn: &Connection, workspace_id: &str, count: usize) {
    let types = [
        "journalArticle",
        "book",
        "conferencePaper",
        "preprint",
        "thesis",
        "webpage",
    ];
    let statuses = ["to_read", "reading", "done"];
    let dates = [
        Some("2019-05-01"),
        Some("2020"),
        Some("May 2021"),
        None,
        Some("12 March 2018"),
    ];
    let people = [
        ("Ada", "Lovelace"),
        ("Alan", "Turing"),
        ("Grace", "Hopper"),
        ("Katherine", "Johnson"),
    ];
    for i in 0..4 {
        conn.execute(
            "INSERT INTO collection (id, workspace_id, name, created_at, updated_at, hlc) \
             VALUES (?1, ?2, ?3, ?4, ?4, 'h')",
            params![
                format!("col-{workspace_id}-{i}"),
                workspace_id,
                format!("Collection {i}"),
                STAMP
            ],
        )
        .expect("collection");
    }
    for i in 0..5 {
        conn.execute(
            "INSERT INTO tag (id, workspace_id, name, created_at, updated_at, hlc) \
             VALUES (?1, ?2, ?3, ?4, ?4, 'h')",
            params![
                format!("tag-{workspace_id}-{i}"),
                workspace_id,
                format!("tag{i}"),
                STAMP
            ],
        )
        .expect("tag");
    }
    for i in 0..count {
        let id = format!("ref-{workspace_id}-{i:05}");
        let created = format!("2026-10-{:02}T10:{:02}:00Z", 1 + i % 28, i % 60);
        conn.execute(
            "INSERT INTO reference (id, workspace_id, item_type, title, abstract, publication_title, \
             date, doi, citation_key, status, created_at, updated_at, deleted_at, hlc) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11, ?12, 'h')",
            params![
                id,
                workspace_id,
                types[i % types.len()],
                format!("Paper {i} on topic {}", i % 17),
                format!("Abstract {i}"),
                (i % 3 != 0).then(|| format!("Journal {}", i % 5)),
                dates[i % dates.len()],
                (i % 4 == 0).then(|| format!("10.1000/x{i}")),
                (i % 2 == 0).then(|| format!("key{i}")),
                statuses[i % statuses.len()],
                created,
                // Every 50th reference is in the trash and must never show up.
                (i % 50 == 49).then_some(STAMP),
            ],
        )
        .expect("reference");
        for (position, (first, last)) in people.iter().take(i % 4).enumerate() {
            conn.execute(
                "INSERT INTO creator (id, workspace_id, reference_id, creator_type, first_name, \
                 last_name, position, created_at, updated_at, hlc) \
                 VALUES (?1, ?2, ?3, 'author', ?4, ?5, ?6, ?7, ?7, 'h')",
                params![
                    format!("cr-{id}-{position}"),
                    workspace_id,
                    id,
                    first,
                    last,
                    position as i64,
                    STAMP
                ],
            )
            .expect("creator");
        }
        for t in 0..(i % 3) {
            conn.execute(
                "INSERT INTO reference_tag (id, workspace_id, reference_id, tag_id, created_at, \
                 updated_at, deleted_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6, 'h')",
                params![
                    format!("rt-{id}-{t}"),
                    workspace_id,
                    id,
                    format!("tag-{workspace_id}-{}", (i + t) % 5),
                    STAMP,
                    // One tag link in every ninth reference was removed again.
                    (i % 9 == 0 && t == 0).then_some(STAMP),
                ],
            )
            .expect("reference tag");
        }
        if i % 5 != 4 {
            conn.execute(
                "INSERT INTO collection_item (id, workspace_id, collection_id, reference_id, \
                 created_at, updated_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?5, 'h')",
                params![
                    format!("ci-{id}"),
                    workspace_id,
                    format!("col-{workspace_id}-{}", i % 4),
                    id,
                    STAMP
                ],
            )
            .expect("collection item");
        }
        if i % 4 == 0 {
            for a in 0..=(i % 2) {
                conn.execute(
                    "INSERT INTO attachment (id, workspace_id, reference_id, filename, mime_type, \
                     file_size, created_at, updated_at, deleted_at, hlc) \
                     VALUES (?1, ?2, ?3, ?4, 'application/pdf', 1000, ?5, ?5, ?6, 'h')",
                    params![
                        format!("att-{id}-{a}"),
                        workspace_id,
                        id,
                        format!("paper-{i}-{a}.pdf"),
                        STAMP,
                        (a == 1 && i % 8 == 0).then_some(STAMP),
                    ],
                )
                .expect("attachment");
            }
        }
        if i % 7 == 0 {
            conn.execute(
                "INSERT INTO reference_note (id, workspace_id, reference_id, title, content, \
                 created_at, updated_at, hlc) VALUES (?1, ?2, ?3, 'Note', 'Some thoughts', ?4, ?4, 'h')",
                params![format!("note-{id}"), workspace_id, id, STAMP],
            )
            .expect("note");
        }
        if i % 4 == 0 {
            conn.execute(
                "INSERT INTO reference_identifier (id, workspace_id, reference_id, identifier_type, \
                 value, normalized_value, created_at, updated_at, hlc) \
                 VALUES (?1, ?2, ?3, 'doi', ?4, ?4, ?5, ?5, 'h')",
                params![format!("ident-{id}"), workspace_id, id, format!("10.1000/x{i}"), STAMP],
            )
            .expect("identifier");
        }
    }
}

/// Tables the library layer may write when it is introduced: the generic database tables and the
/// bookkeeping of migrations. Everything else must come through untouched. The tables of the
/// workflow layer (migration 14) are listed too, because these tests migrate to the latest
/// version; the relation config is where its Tasks-to-Projects link is stored.
/// Tables later migrations add; they are not reference data, so the comparison skips them.
/// Migration 15 (canvas model) adds the connector and card-text tables; migration 17 (AI settings)
/// adds the workspace settings and the "No AI" flag, migration 18 the chat history, migration 19
/// where an AI-filled cell was read and migration 20 the study decks, cards and reviews and migration 21 the find-and-collect runs
/// migration 23 the notifications and retraction alerts, migration 24 the source notes and
/// migration 26 the follows and the feed.
const LATER_MIGRATION_TABLES: [&str; 21] = [
    "reference_verification",
    "integrity_dismissal",
    "canvas_connector",
    "canvas_item_yjs_snapshot",
    "canvas_item_yjs_update",
    "ai_workspace_setting",
    "ai_exclusion",
    "ai_thread",
    "ai_message",
    "ai_message_source",
    "ai_cell_provenance",
    "study_deck",
    "study_card",
    "study_review",
    "collect_run",
    "app_notification",
    "retraction_alert",
    "reference_source_note",
    "link_check",
    "follow",
    "feed_item",
];

const LIBRARY_LAYER_TABLES: [&str; 10] = [
    "database",
    "property",
    "view",
    "reference_custom_property",
    "schema_migrations",
    "property_relation_config",
    "inbox_item",
    "daily_note",
    "sample_record",
    "task_reminder_fired",
];

/// Every table outside the library layer, as sorted text rows, including full-text index
/// storage. Equal dumps mean no reference data, link, note or search index changed.
fn dump_reference_data(conn: &Connection) -> BTreeMap<String, Vec<String>> {
    let mut names = conn
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
        .expect("list tables");
    let tables: Vec<String> = names
        .query_map([], |r| r.get(0))
        .expect("tables")
        .collect::<Result<_, _>>()
        .expect("table names");
    let mut dump = BTreeMap::new();
    for table in tables {
        if LIBRARY_LAYER_TABLES.contains(&table.as_str())
            || LATER_MIGRATION_TABLES.contains(&table.as_str())
        {
            continue;
        }
        let mut stmt = conn
            .prepare(&format!("SELECT * FROM \"{table}\""))
            .expect("dump statement");
        let columns = stmt.column_count();
        let mut rows: Vec<String> = stmt
            .query_map([], |r| {
                let mut parts = Vec::with_capacity(columns);
                for i in 0..columns {
                    parts.push(format!("{:?}", r.get_ref(i)?));
                }
                Ok(parts.join("|"))
            })
            .expect("dump rows")
            .collect::<Result<_, _>>()
            .expect("rows");
        rows.sort();
        dump.insert(table, rows);
    }
    dump
}

fn migrate_to(conn: &mut Connection, up_to: usize) {
    conn.execute_batch(
        "PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;
         CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL);",
    )
    .expect("migrations table");
    for m in &MIGRATIONS[0..up_to] {
        let tx = conn.transaction().expect("tx");
        tx.execute_batch(m.sql).expect("apply migration");
        tx.execute(
            "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?1, ?2, ?3)",
            params![m.version, m.name, STAMP],
        )
        .expect("record");
        tx.commit().expect("commit");
    }
}

fn insert_workspace(conn: &Connection, id: &str, deleted: bool) {
    conn.execute(
        "INSERT INTO workspace (id, name, slug, created_at, updated_at, deleted_at, hlc) \
         VALUES (?1, ?1, ?1, ?2, ?2, ?3, 'h')",
        params![id, STAMP, deleted.then_some(STAMP)],
    )
    .expect("workspace");
}

#[test]
fn migration_13_leaves_every_reference_table_untouched() {
    let tmp = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("paths");
    paths.ensure_dirs().expect("dirs");

    let before = {
        let mut conn = Connection::open(&paths.db_path).expect("open");
        migrate_to(&mut conn, 12);
        insert_workspace(&conn, "ws-a", false);
        insert_workspace(&conn, "ws-b", false);
        insert_workspace(&conn, "ws-gone", true);
        seed_library(&conn, "ws-a", 240);
        seed_library(&conn, "ws-b", 30);
        dump_reference_data(&conn)
    };
    assert!(
        before["reference"].len() >= 270,
        "the seed must hold a real library"
    );

    let (db, report) = Db::init(paths.clone()).expect("migrate to the latest version");
    assert_eq!(report.initial_version, 12);
    // Migration 13 and every later one apply.
    assert_eq!(
        report.current_version,
        notebarn_lib::migrations::max_known_version()
    );
    assert!(
        report.backup_created.is_some(),
        "a backup must be taken before the migration"
    );

    let after = db
        .with_reader(|conn| Ok(dump_reference_data(conn)))
        .expect("dump");
    assert_eq!(
        before.keys().collect::<Vec<_>>(),
        after.keys().collect::<Vec<_>>(),
        "no reference table was added or removed"
    );
    for (table, rows) in &before {
        assert_eq!(
            Some(rows),
            after.get(table),
            "table '{table}' changed during the migration"
        );
    }

    db.with_reader(|conn| {
        // One References database per live workspace, none for the deleted one.
        let databases: Vec<String> = conn
            .prepare("SELECT id FROM database WHERE id LIKE 'db-references-builtin-%' ORDER BY id")?
            .query_map([], |r| r.get(0))?
            .collect::<Result<_, _>>()?;
        assert_eq!(
            databases,
            [
                references_database_id("ws-a"),
                references_database_id("ws-b")
            ]
        );
        for ws in ["ws-a", "ws-b"] {
            let id = references_database_id(ws);
            let properties: i64 = conn.query_row(
                "SELECT COUNT(*) FROM property WHERE database_id = ?1 AND is_system = 1",
                params![id],
                |r| r.get(0),
            )?;
            assert_eq!(properties, Field::ALL.len() as i64);
            let views: Vec<String> = conn
                .prepare("SELECT name FROM view WHERE database_id = ?1 ORDER BY position")?
                .query_map(params![id], |r| r.get(0))?
                .collect::<Result<_, _>>()?;
            assert_eq!(views, ["All items", "To read", "Reading", "By status"]);
        }
        // Nothing was copied into the generic row table, and no custom value exists yet.
        assert_eq!(
            conn.query_row("SELECT COUNT(*) FROM row", [], |r| r.get::<_, i64>(0))?,
            0
        );
        assert_eq!(
            conn.query_row("SELECT COUNT(*) FROM reference_custom_property", [], |r| r
                .get::<_, i64>(0))?,
            0
        );
        let unique: i64 = conn.query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name = 'idx_ref_custom_prop'",
            [],
            |r| r.get(0),
        )?;
        assert_eq!(unique, 1);
        Ok(())
    })
    .expect("checks");
}

struct Library {
    db: Db,
    _dir: tempfile::TempDir,
    workspace_id: String,
    database: Database,
}

fn library(count: usize) -> Library {
    let dir = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(dir.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths).expect("init");
    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Library".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("workspace");
    db.with_writer(|conn| {
        seed_library(conn, &ws.id, count);
        Ok(())
    })
    .expect("seed");
    let database = get_references_database(&db, &ws.id).expect("references database");
    Library {
        db,
        _dir: dir,
        workspace_id: ws.id,
        database,
    }
}

impl Library {
    fn pid(&self, field: Field) -> String {
        format!("{}:{}", self.database.id, field.key())
    }

    fn query(&self, spec: QuerySpec) -> QueryResult {
        query_rows(&self.db, &self.database.id, &spec).expect("query")
    }

    fn dump(&self) -> BTreeMap<String, Vec<String>> {
        self.db
            .with_reader(|conn| Ok(dump_reference_data(conn)))
            .expect("dump")
    }

    fn values(&self, row: &DatabaseRow) -> Map<String, Value> {
        serde_json::from_str(&row.values_json).expect("values")
    }

    fn custom(&self, name: &str, kind: &str, config: Option<Value>) -> Property {
        create_property(
            &self.db,
            CreatePropertyInput {
                database_id: self.database.id.clone(),
                name: name.to_string(),
                property_type: kind.to_string(),
                config: config.map(|c| c.to_string()),
                description: None,
            },
        )
        .unwrap_or_else(|e| panic!("create {name}: {e}"))
    }
}

fn cond(property_id: &str, operator: FilterOperator, value: Option<Value>) -> FilterNode {
    FilterNode::Condition {
        property_id: property_id.to_string(),
        operator,
        value,
    }
}

fn all_rows(lib: &Library) -> Vec<DatabaseRow> {
    lib.query(QuerySpec {
        limit: Some(20_000),
        ..Default::default()
    })
    .rows
}

#[test]
fn reading_the_library_through_the_database_never_changes_reference_data() {
    let lib = library(300);
    let before = lib.dump();

    // Every kind of read the Library screen performs.
    let status = lib.pid(Field::Status);
    let title = lib.pid(Field::Title);
    let year = lib.pid(Field::Year);
    let tags = lib.pid(Field::Tags);
    let specs = [
        QuerySpec::default(),
        QuerySpec {
            filter: Some(cond(
                &status,
                FilterOperator::Equals,
                Some(json!("reading")),
            )),
            sorts: vec![SortSpec {
                property_id: title.clone(),
                direction: SortDirection::Asc,
            }],
            aggregates: vec![AggregateSpec {
                property_id: year.clone(),
                op: AggregateOp::Average,
            }],
            ..Default::default()
        },
        QuerySpec {
            group_by: Some(GroupSpec {
                property_id: status.clone(),
                direction: SortDirection::Asc,
            }),
            limit: Some(20_000),
            ..Default::default()
        },
        QuerySpec {
            filter: Some(cond(&tags, FilterOperator::IsNotEmpty, None)),
            limit: Some(500),
            offset: Some(20),
            ..Default::default()
        },
    ];
    for spec in specs {
        lib.query(spec);
    }
    list_properties(&lib.db, &lib.database.id).expect("properties");
    list_databases(&lib.db, &lib.workspace_id).expect("databases");
    let first = all_rows(&lib).first().map(|r| r.id.clone()).expect("a row");
    get_row(&lib.db, &first).expect("row");
    get_references_database(&lib.db, &lib.workspace_id).expect("ensure again");

    assert_eq!(
        before,
        lib.dump(),
        "reading the library through the database changed reference data"
    );
}

#[test]
fn database_rows_match_the_phase_2_library_listing_exactly() {
    let lib = library(300);
    let items = list_items(&lib.db, &lib.workspace_id).expect("list items");
    let rows = all_rows(&lib);
    assert_eq!(
        rows.len(),
        items.len(),
        "the same references are listed (trashed ones are left out)"
    );
    assert_eq!(rows.len(), 294, "300 seeded, 6 of them trashed");

    let by_id: BTreeMap<_, _> = rows.iter().map(|r| (r.id.clone(), r)).collect();
    for item in &items {
        let row = by_id.get(&item.id).expect("every item has a row");
        let cells = lib.values(row);
        let text = |field: Field| {
            cells
                .get(&lib.pid(field))
                .and_then(Value::as_str)
                .unwrap_or("")
        };
        assert_eq!(text(Field::Title), item.title);
        assert_eq!(text(Field::ItemType), item.item_type);
        assert_eq!(text(Field::Creators), item.creators_summary);
        assert_eq!(text(Field::Date), item.date.as_deref().unwrap_or(""));
        assert_eq!(
            text(Field::PublicationTitle),
            item.publication_title.as_deref().unwrap_or("")
        );
        assert_eq!(text(Field::Doi), item.doi.as_deref().unwrap_or(""));
        assert_eq!(
            text(Field::CitationKey),
            item.citation_key.as_deref().unwrap_or("")
        );
        assert_eq!(text(Field::Status), item.status);
        assert_eq!(row.created_at, item.created_at);
        assert_eq!(row.updated_at, item.updated_at);

        let list = |field: Field| -> Vec<String> {
            let mut ids: Vec<String> = cells
                .get(&lib.pid(field))
                .and_then(Value::as_array)
                .map(|a| {
                    a.iter()
                        .filter_map(|v| v.as_str().map(str::to_string))
                        .collect()
                })
                .unwrap_or_default();
            ids.sort();
            ids
        };
        let mut expected_collections = item.collection_ids.clone();
        expected_collections.sort();
        assert_eq!(list(Field::Collections), expected_collections);
        // The listing names tags; the database lists their ids.
        let tag_names: Vec<String> = list(Field::Tags)
            .iter()
            .map(|id| {
                id.rsplit('-')
                    .next()
                    .map(|n| format!("tag{n}"))
                    .unwrap_or_default()
            })
            .collect();
        let mut expected_tags = item.tags.clone();
        expected_tags.sort();
        let mut tag_names = tag_names;
        tag_names.sort();
        assert_eq!(tag_names, expected_tags);
        assert_eq!(
            cells
                .get(&lib.pid(Field::Attachments))
                .and_then(Value::as_i64)
                .unwrap_or(0),
            item.attachments_count
        );
    }
}

#[test]
fn year_is_read_from_the_publication_date_like_the_library_does() {
    let lib = library(40);
    let year = lib.pid(Field::Year);
    let date = lib.pid(Field::Date);
    for row in all_rows(&lib) {
        let cells = lib.values(&row);
        let expected = match cells.get(&date).and_then(Value::as_str) {
            Some("2019-05-01") => Some(2019),
            Some("2020") => Some(2020),
            Some("May 2021") => Some(2021),
            Some("12 March 2018") => Some(2018),
            _ => None,
        };
        assert_eq!(cells.get(&year).and_then(Value::as_i64), expected);
    }
    let in_2020 = lib.query(QuerySpec {
        filter: Some(cond(&year, FilterOperator::Equals, Some(json!(2020)))),
        ..Default::default()
    });
    assert!(in_2020.total > 0);
    let before_2020 = lib.query(QuerySpec {
        filter: Some(cond(&year, FilterOperator::LessThan, Some(json!(2020)))),
        ..Default::default()
    });
    assert!(before_2020.total > 0);
}

#[test]
fn system_properties_cannot_be_renamed_or_removed_but_the_library_can_be_filtered_by_them() {
    let lib = library(30);
    let title = lib.pid(Field::Title);
    let err = update_property(
        &lib.db,
        &title,
        UpdatePropertyInput {
            name: Some("Name".to_string()),
            config: None,
            description: None,
            position: None,
        },
    )
    .expect_err("rename");
    assert!(matches!(err, AppError::Validation(_)));
    assert!(matches!(
        delete_property(&lib.db, &lib.pid(Field::Doi)),
        Err(AppError::Validation(_))
    ));
    let properties = list_properties(&lib.db, &lib.database.id).expect("properties");
    assert_eq!(properties.len(), Field::ALL.len());
    assert!(properties.iter().all(|p| p.is_system));
}

#[test]
fn tags_and_collections_are_listed_as_the_options_of_their_properties() {
    let lib = library(30);
    let properties = list_properties(&lib.db, &lib.database.id).expect("properties");
    let options = |field: Field| -> Vec<(String, String)> {
        let property = properties
            .iter()
            .find(|p| p.id == lib.pid(field))
            .expect("property");
        let config: Value =
            serde_json::from_str(property.config.as_deref().expect("config")).expect("config json");
        config["options"]
            .as_array()
            .expect("options")
            .iter()
            .map(|o| {
                (
                    o["id"].as_str().unwrap().to_string(),
                    o["name"].as_str().unwrap().to_string(),
                )
            })
            .collect()
    };
    assert_eq!(options(Field::Tags).len(), 5);
    assert_eq!(options(Field::Collections).len(), 4);
    assert_eq!(options(Field::Tags)[0].1, "tag0");

    // A tag added through the library appears without touching the stored property.
    lib.db
        .with_writer(|conn| {
            conn.execute(
                "INSERT INTO tag (id, workspace_id, name, created_at, updated_at, hlc) \
                 VALUES ('tag-new', ?1, 'zebra', ?2, ?2, 'h')",
                params![lib.workspace_id, STAMP],
            )?;
            Ok(())
        })
        .expect("new tag");
    let again = list_properties(&lib.db, &lib.database.id).expect("properties");
    let tags = again.iter().find(|p| p.id == lib.pid(Field::Tags)).unwrap();
    assert!(tags.config.as_deref().unwrap().contains("zebra"));
}

#[test]
fn filters_sorts_groups_and_calculations_run_on_reference_data() {
    let lib = library(300);
    let status = lib.pid(Field::Status);
    let title = lib.pid(Field::Title);
    let creators = lib.pid(Field::Creators);
    let tags = lib.pid(Field::Tags);
    let collections = lib.pid(Field::Collections);
    let attachments = lib.pid(Field::Attachments);
    let item_type = lib.pid(Field::ItemType);

    let reading = lib.query(QuerySpec {
        filter: Some(cond(
            &status,
            FilterOperator::Equals,
            Some(json!("reading")),
        )),
        ..Default::default()
    });
    assert_eq!(reading.total, 98);

    let by_creator = lib.query(QuerySpec {
        filter: Some(cond(
            &creators,
            FilterOperator::Contains,
            Some(json!("turing")),
        )),
        ..Default::default()
    });
    assert!(by_creator.total > 0);
    for row in &by_creator.rows {
        assert!(lib.values(row)[&creators]
            .as_str()
            .unwrap()
            .contains("Turing"));
    }

    let in_collection = lib.query(QuerySpec {
        filter: Some(cond(
            &collections,
            FilterOperator::Contains,
            Some(json!(format!("col-{}-0", lib.workspace_id))),
        )),
        ..Default::default()
    });
    assert!(in_collection.total > 0);
    let tagged = lib.query(QuerySpec {
        filter: Some(cond(
            &tags,
            FilterOperator::Contains,
            Some(json!(format!("tag-{}-1", lib.workspace_id))),
        )),
        ..Default::default()
    });
    assert!(tagged.total > 0);
    let untagged = lib.query(QuerySpec {
        filter: Some(cond(&tags, FilterOperator::IsEmpty, None)),
        ..Default::default()
    });
    assert!(untagged.total > 0 && untagged.total < 294);

    let with_pdf = lib.query(QuerySpec {
        filter: Some(cond(
            &attachments,
            FilterOperator::GreaterThan,
            Some(json!(0)),
        )),
        ..Default::default()
    });
    assert!(with_pdf.total > 0);

    let grouped = lib.query(QuerySpec {
        group_by: Some(GroupSpec {
            property_id: status.clone(),
            direction: SortDirection::Asc,
        }),
        ..Default::default()
    });
    let keys: Vec<&str> = grouped
        .groups
        .iter()
        .filter_map(|g| g.key.as_str())
        .collect();
    assert_eq!(
        keys,
        ["to_read", "reading", "done"],
        "groups follow option order"
    );
    assert_eq!(grouped.groups.iter().map(|g| g.count).sum::<i64>(), 294);

    let sorted = lib.query(QuerySpec {
        sorts: vec![SortSpec {
            property_id: title.clone(),
            direction: SortDirection::Desc,
        }],
        limit: Some(5),
        ..Default::default()
    });
    let titles: Vec<String> = sorted
        .rows
        .iter()
        .map(|r| lib.values(r)[&title].as_str().unwrap().to_string())
        .collect();
    let mut expected = titles.clone();
    expected.sort_by_key(|t| std::cmp::Reverse(t.to_lowercase()));
    assert_eq!(titles, expected);

    let counted = lib.query(QuerySpec {
        aggregates: vec![
            AggregateSpec {
                property_id: item_type.clone(),
                op: AggregateOp::CountUnique,
            },
            AggregateSpec {
                property_id: attachments.clone(),
                op: AggregateOp::Sum,
            },
        ],
        ..Default::default()
    });
    assert_eq!(counted.aggregates[0].value, json!(6));
    assert!(counted.aggregates[1].value.as_i64().unwrap() > 0);

    // Pages never overlap or skip rows, even when many references share a sort value.
    let mut seen = Vec::new();
    for page in 0..3 {
        let result = lib.query(QuerySpec {
            sorts: vec![SortSpec {
                property_id: status.clone(),
                direction: SortDirection::Asc,
            }],
            limit: Some(100),
            offset: Some(page * 100),
            ..Default::default()
        });
        seen.extend(result.rows.into_iter().map(|r| r.id));
    }
    let unique: std::collections::HashSet<_> = seen.iter().collect();
    assert_eq!(seen.len(), 294);
    assert_eq!(unique.len(), 294);
}

#[test]
fn editing_a_built_in_property_updates_the_reference_and_its_search_index() {
    let lib = library(20);
    let row = all_rows(&lib)
        .into_iter()
        .find(|r| lib.values(r).get(&lib.pid(Field::Doi)).is_some())
        .expect("row with a doi");
    let updates: Map<String, Value> = [
        (lib.pid(Field::Title), json!("A brand new title")),
        (lib.pid(Field::Status), json!("done")),
        (lib.pid(Field::PublicationTitle), json!("Nature")),
        (lib.pid(Field::Date), json!("2024-02-03")),
        (lib.pid(Field::ItemType), json!("book")),
        (lib.pid(Field::Doi), json!("https://doi.org/10.5555/NEW.1")),
    ]
    .into_iter()
    .collect();
    let updated = update_row(&lib.db, &row.id, UpdateRowInput { values: updates }).expect("update");
    let cells = lib.values(&updated);
    assert_eq!(cells[&lib.pid(Field::Title)], json!("A brand new title"));
    assert_eq!(cells[&lib.pid(Field::Status)], json!("done"));
    assert_eq!(cells[&lib.pid(Field::Doi)], json!("10.5555/new.1"));

    lib.db
        .with_reader(|conn| {
            let (title, status, publication, date, item_type, doi): (String, String, String, String, String, String) = conn.query_row(
                "SELECT title, status, publication_title, date, item_type, doi FROM reference WHERE id = ?1",
                params![row.id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
            )?;
            assert_eq!(
                (title.as_str(), status.as_str(), publication.as_str(), date.as_str(), item_type.as_str(), doi.as_str()),
                ("A brand new title", "done", "Nature", "2024-02-03", "book", "10.5555/new.1")
            );
            let hits: i64 = conn.query_row(
                "SELECT COUNT(*) FROM reference_fts WHERE reference_fts MATCH 'brand'",
                [],
                |r| r.get(0),
            )?;
            assert_eq!(hits, 1, "the full-text index follows the edit");
            let identifier: String = conn.query_row(
                "SELECT normalized_value FROM reference_identifier WHERE reference_id = ?1 AND identifier_type = 'doi'",
                params![row.id],
                |r| r.get(0),
            )?;
            assert_eq!(identifier, "10.5555/new.1", "the canonical identifier follows the DOI");
            Ok(())
        })
        .expect("checks");

    // Clearing a cell clears the field.
    let cleared = update_row(
        &lib.db,
        &row.id,
        UpdateRowInput {
            values: [
                (lib.pid(Field::PublicationTitle), Value::Null),
                (lib.pid(Field::Doi), Value::Null),
            ]
            .into_iter()
            .collect(),
        },
    )
    .expect("clear");
    let cells = lib.values(&cleared);
    assert!(cells.get(&lib.pid(Field::PublicationTitle)).is_none());
    assert!(cells.get(&lib.pid(Field::Doi)).is_none());
    lib.db
        .with_reader(|conn| {
            let identifiers: i64 = conn.query_row(
                "SELECT COUNT(*) FROM reference_identifier WHERE reference_id = ?1 AND identifier_type = 'doi'",
                params![row.id],
                |r| r.get(0),
            )?;
            assert_eq!(identifiers, 0);
            Ok(())
        })
        .expect("identifier cleared");
}

#[test]
fn edits_that_would_break_a_reference_are_refused_with_a_clear_message() {
    let lib = library(10);
    let row = all_rows(&lib).remove(0);
    let try_set = |field: Field, value: Value| {
        update_row(
            &lib.db,
            &row.id,
            UpdateRowInput {
                values: [(lib.pid(field), value)].into_iter().collect(),
            },
        )
    };
    for (field, value) in [
        (Field::Title, json!("   ")),
        (Field::Title, Value::Null),
        (Field::Status, json!("nonsense")),
        (Field::ItemType, json!("spaceship")),
        (Field::Creators, json!("Someone")),
        (Field::Tags, json!([])),
        (Field::Year, json!(1999)),
        (Field::Attachments, json!(3)),
        (Field::DateAdded, json!("2020-01-01")),
    ] {
        let err = try_set(field, value.clone())
            .expect_err(&format!("{field:?} = {value} should be refused"));
        match err {
            AppError::Validation(message) => assert!(!message.is_empty()),
            other => panic!("{field:?}: expected a validation error, got {other:?}"),
        }
    }
    // The failed edits left the reference alone.
    let after = get_row(&lib.db, &row.id).expect("row");
    assert_eq!(after.values_json, row.values_json);
    assert_eq!(after.updated_at, row.updated_at);
}

#[test]
fn custom_properties_are_stored_apart_and_never_alter_the_reference_columns() {
    let lib = library(60);
    let rating = lib.custom("Quality", "rating", None);
    let method = lib.custom("Methodology", "text", None);
    let read_on = lib.custom("Read date", "date", None);
    let reviewed = lib.custom("Reviewed", "checkbox", None);
    let kind = lib.custom(
        "Design",
        "select",
        Some(json!({"options": [{"id": "rct", "name": "RCT", "color": "blue"}, {"id": "cohort", "name": "Cohort", "color": "green"}]})),
    );
    let topics = lib.custom(
        "Topics",
        "multi_select",
        Some(json!({"options": [{"id": "ml", "name": "ML", "color": "gray"}, {"id": "bio", "name": "Bio", "color": "gray"}]})),
    );

    let rows = all_rows(&lib);
    let before = lib.dump();
    let first = &rows[0];
    let second = &rows[1];
    update_row(
        &lib.db,
        &first.id,
        UpdateRowInput {
            values: [
                (rating.id.clone(), json!(4)),
                (method.id.clone(), json!("Survey")),
                (read_on.id.clone(), json!({"start": "2026-11-01"})),
                (reviewed.id.clone(), json!(true)),
                (kind.id.clone(), json!("rct")),
                (topics.id.clone(), json!(["ml", "bio"])),
            ]
            .into_iter()
            .collect(),
        },
    )
    .expect("set custom values");
    update_row(
        &lib.db,
        &second.id,
        UpdateRowInput {
            values: [
                (rating.id.clone(), json!(2)),
                (kind.id.clone(), json!("cohort")),
            ]
            .into_iter()
            .collect(),
        },
    )
    .expect("set custom values");

    // Not a single reference, link, note or search-index entry changed: custom values live only
    // in their own table.
    assert_eq!(
        before,
        lib.dump(),
        "editing custom properties must not write to any reference table"
    );
    let custom_rows: i64 = lib
        .db
        .with_reader(|conn| {
            Ok(
                conn.query_row("SELECT COUNT(*) FROM reference_custom_property", [], |r| {
                    r.get(0)
                })?,
            )
        })
        .expect("count");
    assert_eq!(custom_rows, 8);

    let fresh = get_row(&lib.db, &first.id).expect("row");
    let cells = lib.values(&fresh);
    assert_eq!(cells[&rating.id], json!(4));
    assert_eq!(cells[&method.id], json!("Survey"));
    assert_eq!(cells[&read_on.id]["start"], json!("2026-11-01"));
    assert_eq!(cells[&reviewed.id], json!(true));
    assert_eq!(cells[&kind.id], json!("rct"));
    assert_eq!(cells[&topics.id], json!(["ml", "bio"]));

    // Custom properties filter, sort, group and calculate like built-in ones.
    let high = lib.query(QuerySpec {
        filter: Some(cond(
            &rating.id,
            FilterOperator::GreaterThanOrEqual,
            Some(json!(3)),
        )),
        ..Default::default()
    });
    assert_eq!(high.total, 1);
    let by_design = lib.query(QuerySpec {
        group_by: Some(GroupSpec {
            property_id: kind.id.clone(),
            direction: SortDirection::Asc,
        }),
        aggregates: vec![AggregateSpec {
            property_id: rating.id.clone(),
            op: AggregateOp::Average,
        }],
        ..Default::default()
    });
    let keys: Vec<Value> = by_design.groups.iter().map(|g| g.key.clone()).collect();
    assert_eq!(keys, [json!("rct"), json!("cohort"), Value::Null]);
    assert_eq!(by_design.aggregates[0].value, json!(3.0));
    let in_topic = lib.query(QuerySpec {
        filter: Some(cond(
            &topics.id,
            FilterOperator::Contains,
            Some(json!("bio")),
        )),
        ..Default::default()
    });
    assert_eq!(in_topic.total, 1);
    let on_day = lib.query(QuerySpec {
        filter: Some(cond(
            &read_on.id,
            FilterOperator::Equals,
            Some(json!("2026-11-01")),
        )),
        ..Default::default()
    });
    assert_eq!(on_day.total, 1);
    let empty_method = lib.query(QuerySpec {
        filter: Some(cond(&method.id, FilterOperator::IsEmpty, None)),
        ..Default::default()
    });
    assert_eq!(
        empty_method.total, 58,
        "60 seeded, 1 trashed, 1 with a methodology"
    );

    // Clearing removes the stored value.
    update_row(
        &lib.db,
        &first.id,
        UpdateRowInput {
            values: [(rating.id.clone(), Value::Null)].into_iter().collect(),
        },
    )
    .expect("clear");
    assert!(lib
        .values(&get_row(&lib.db, &first.id).unwrap())
        .get(&rating.id)
        .is_none());

    // Removing a property keeps what was typed into it.
    delete_property(&lib.db, &method.id).expect("delete property");
    let stored: i64 = lib
        .db
        .with_reader(|conn| {
            Ok(conn.query_row(
                "SELECT COUNT(*) FROM reference_custom_property WHERE property_id = ?1",
                params![method.id],
                |r| r.get(0),
            )?)
        })
        .expect("count");
    assert_eq!(stored, 1);
}

#[test]
fn only_simple_property_types_can_be_added_to_references() {
    let lib = library(5);
    for kind in [
        "formula",
        "files",
        "id",
        "created_time",
        "last_edited_time",
        "title",
    ] {
        let err = create_property(
            &lib.db,
            CreatePropertyInput {
                database_id: lib.database.id.clone(),
                name: format!("Bad {kind}"),
                property_type: kind.to_string(),
                config: if kind == "formula" {
                    Some(json!({"expression": "1"}).to_string())
                } else {
                    None
                },
                description: None,
            },
        )
        .expect_err(kind);
        assert!(matches!(err, AppError::Validation(_)), "{kind}: {err:?}");
    }
    for kind in [
        "text",
        "number",
        "select",
        "multi_select",
        "status",
        "date",
        "checkbox",
        "url",
        "email",
        "phone",
        "rating",
        "page_range",
        "doi",
    ] {
        lib.custom(&format!("Good {kind}"), kind, None);
    }
}

#[test]
fn rows_can_be_added_and_trashed_from_the_database_like_in_the_library() {
    let lib = library(10);
    let before = all_rows(&lib).len();
    let created = create_row(
        &lib.db,
        CreateRowInput {
            database_id: lib.database.id.clone(),
            values: Some(
                [(lib.pid(Field::Title), json!("Added from a board"))]
                    .into_iter()
                    .collect(),
            ),
        },
    )
    .expect("create");
    assert_eq!(
        lib.values(&created)[&lib.pid(Field::Title)],
        json!("Added from a board")
    );
    assert_eq!(
        lib.values(&created)[&lib.pid(Field::Status)],
        json!("to_read")
    );
    assert_eq!(all_rows(&lib).len(), before + 1);
    assert_eq!(
        lib.db
            .with_reader(|conn| Ok(
                conn.query_row("SELECT COUNT(*) FROM row", [], |r| r.get::<_, i64>(0))?
            ))
            .unwrap(),
        0,
        "references are never copied into the generic row table"
    );

    delete_row(&lib.db, &created.id).expect("trash");
    assert_eq!(all_rows(&lib).len(), before);
    lib.db
        .with_reader(|conn| {
            let deleted: Option<String> = conn.query_row(
                "SELECT deleted_at FROM reference WHERE id = ?1",
                params![created.id],
                |r| r.get(0),
            )?;
            assert!(
                deleted.is_some(),
                "the reference is soft-deleted, not erased"
            );
            Ok(())
        })
        .expect("checks");
    assert!(matches!(
        get_row(&lib.db, &created.id),
        Err(AppError::NotFound { .. })
    ));
}

#[test]
fn every_workspace_gets_its_own_references_database() {
    let lib = library(3);
    let other = create_workspace(
        &lib.db,
        CreateWorkspaceInput {
            name: "Second".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("second workspace");
    let theirs = get_references_database(&lib.db, &other.id).expect("their database");
    assert_ne!(theirs.id, lib.database.id);
    assert_eq!(theirs.id, references_database_id(&other.id));
    assert!(theirs.is_builtin);
    assert_eq!(
        query_rows(&lib.db, &theirs.id, &QuerySpec::default())
            .expect("query")
            .total,
        0,
        "a workspace never sees another workspace's references"
    );
    assert_eq!(all_rows(&lib).len(), 3);

    let again = get_references_database(&lib.db, &lib.workspace_id).expect("again");
    assert_eq!(again.id, lib.database.id);
    let properties = list_properties(&lib.db, &lib.database.id).expect("properties");
    assert_eq!(
        properties.len(),
        Field::ALL.len(),
        "asking again adds nothing"
    );
    assert!(matches!(
        get_references_database(&lib.db, "no-such-workspace"),
        Err(AppError::NotFound { .. })
    ));
}

#[test]
fn a_workspace_created_after_the_migration_matches_one_that_went_through_it() {
    // Workspace A exists before migration 13 and is seeded by it; B is created by the app.
    let tmp = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("paths");
    paths.ensure_dirs().expect("dirs");
    {
        let mut conn = Connection::open(&paths.db_path).expect("open");
        migrate_to(&mut conn, 12);
        insert_workspace(&conn, "ws-old", false);
    }
    let (db, _) = Db::init(paths).expect("init");
    let created = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "New".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("new workspace");

    let shape = |workspace_id: &str| -> (Vec<String>, Vec<String>) {
        let id = references_database_id(workspace_id);
        let strip = |s: String| s.replace(&id, "<db>");
        db.with_reader(|conn| {
            let properties = conn
                .prepare(
                    "SELECT id, name, property_type, COALESCE(config, ''), is_system, position \
                     FROM property WHERE database_id = ?1 ORDER BY position",
                )?
                .query_map(params![id], |r| {
                    Ok(strip(format!(
                        "{}|{}|{}|{}|{}|{}",
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, String>(3)?,
                        r.get::<_, i64>(4)?,
                        r.get::<_, f64>(5)?
                    )))
                })?
                .collect::<Result<Vec<_>, _>>()?;
            let views = conn
                .prepare(
                    "SELECT id, name, view_type, COALESCE(filter_query, ''), COALESCE(sort_query, ''), \
                     COALESCE(group_by, ''), position FROM view WHERE database_id = ?1 ORDER BY position",
                )?
                .query_map(params![id], |r| {
                    Ok(strip(format!(
                        "{}|{}|{}|{}|{}|{}|{}",
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, String>(3)?,
                        r.get::<_, String>(4)?,
                        r.get::<_, String>(5)?,
                        r.get::<_, f64>(6)?
                    )))
                })?
                .collect::<Result<Vec<_>, _>>()?;
            Ok((properties, views))
        })
        .expect("shape")
    };
    let (old_properties, old_views) = shape("ws-old");
    let (new_properties, new_views) = shape(&created.id);
    assert_eq!(old_properties.len(), 17);
    assert_eq!(old_properties, new_properties);
    assert_eq!(old_views.len(), 4);
    assert_eq!(old_views, new_views);
}

#[test]
fn a_literature_review_is_filled_from_a_collection_without_copying_references() {
    let lib = library(60);
    let before = lib.dump();
    let collection = format!("col-{}-1", lib.workspace_id);

    let review = create_literature_review(&lib.db, &lib.workspace_id, Some(&collection))
        .expect("create review");
    assert_eq!(review.database.name, "Literature review: Collection 1");
    assert!(!review.database.is_builtin);

    // The papers of the collection that are not in the trash.
    let expected: Vec<(String, String)> = lib
        .db
        .with_reader(|conn| {
            let mut stmt = conn.prepare(
                "SELECT r.id, r.title FROM reference r JOIN collection_item ci ON ci.reference_id = r.id                  WHERE ci.collection_id = ?1 AND r.deleted_at IS NULL ORDER BY r.title COLLATE NOCASE",
            )?;
            let rows = stmt
                .query_map(params![collection], |r| Ok((r.get(0)?, r.get(1)?)))?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
        .expect("expected papers");
    assert!(
        expected.len() >= 10,
        "the collection holds a real set of papers"
    );
    assert_eq!(review.row_count, expected.len() as i64);

    let properties = list_properties(&lib.db, &review.database.id).expect("properties");
    let columns: Vec<(&str, &str)> = properties
        .iter()
        .map(|p| (p.name.as_str(), p.property_type.as_str()))
        .collect();
    assert_eq!(
        columns,
        [
            ("Paper", "title"),
            ("Reference", "citation"),
            ("Research question", "text"),
            ("Methodology", "text"),
            ("Sample size", "number"),
            ("Key findings", "text"),
            ("Limitations", "text"),
            ("Relevance", "rating"),
        ]
    );

    let result = query_rows(
        &lib.db,
        &review.database.id,
        &QuerySpec {
            sorts: vec![SortSpec {
                property_id: properties[0].id.clone(),
                direction: SortDirection::Asc,
            }],
            limit: Some(1000),
            ..Default::default()
        },
    )
    .expect("query review");
    assert_eq!(result.total, expected.len() as i64);
    let by_citation: Vec<(String, String)> = result
        .rows
        .iter()
        .map(|row| {
            let cells: Map<String, Value> = serde_json::from_str(&row.values_json).unwrap();
            (
                cells[&properties[1].id].as_str().unwrap().to_string(),
                cells[&properties[0].id].as_str().unwrap().to_string(),
            )
        })
        .collect();
    assert_eq!(
        by_citation, expected,
        "each row links to its paper, in alphabetical order"
    );

    // The views come with the matrix sorted by paper.
    let views =
        notebarn_lib::db::database_views::list_views(&lib.db, &review.database.id).expect("views");
    assert_eq!(views.len(), 1);
    assert_eq!(views[0].name, "Matrix");

    // Filling in the matrix works like any database, and the library is untouched.
    let first = &result.rows[0];
    let filled = update_row(
        &lib.db,
        &first.id,
        UpdateRowInput {
            values: [
                (properties[3].id.clone(), json!("Randomised trial")),
                (properties[4].id.clone(), json!(120)),
                (properties[7].id.clone(), json!(4)),
            ]
            .into_iter()
            .collect(),
        },
    )
    .expect("fill in the matrix");
    let cells: Map<String, Value> = serde_json::from_str(&filled.values_json).unwrap();
    assert_eq!(cells[&properties[3].id], json!("Randomised trial"));
    // The review's own rows are the one thing that changed; every reference table is as it was.
    let mut after = lib.dump();
    let review_rows = after.remove("row").expect("row table");
    let mut before = before;
    before.remove("row");
    assert_eq!(review_rows.len(), expected.len());
    assert_eq!(
        before, after,
        "building and filling a review never changes a reference"
    );
}

#[test]
fn a_literature_review_without_a_collection_is_an_empty_matrix() {
    let lib = library(5);
    let review = create_literature_review(&lib.db, &lib.workspace_id, None).expect("review");
    assert_eq!(review.database.name, "Literature review");
    assert_eq!(review.row_count, 0);
    assert_eq!(
        list_properties(&lib.db, &review.database.id)
            .expect("properties")
            .len(),
        8
    );
    assert_eq!(
        query_rows(&lib.db, &review.database.id, &QuerySpec::default())
            .expect("query")
            .total,
        0
    );
}

#[test]
fn a_literature_review_refuses_unknown_or_foreign_collections() {
    let lib = library(5);
    assert!(matches!(
        create_literature_review(&lib.db, &lib.workspace_id, Some("nope")),
        Err(AppError::NotFound { .. })
    ));
    assert!(matches!(
        create_literature_review(&lib.db, "no-such-workspace", None),
        Err(AppError::NotFound { .. })
    ));
    // A collection of another workspace is not a collection of this one.
    let other = create_workspace(
        &lib.db,
        CreateWorkspaceInput {
            name: "Other".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("other workspace");
    let foreign = format!("col-{}-0", lib.workspace_id);
    assert!(matches!(
        create_literature_review(&lib.db, &other.id, Some(&foreign)),
        Err(AppError::NotFound { .. })
    ));
    assert_eq!(
        lib.db
            .with_reader(|conn| Ok(conn.query_row(
                "SELECT COUNT(*) FROM database WHERE name LIKE 'Literature review%'",
                [],
                |r| r.get::<_, i64>(0)
            )?))
            .unwrap(),
        0,
        "a refused request leaves nothing behind"
    );
}

#[test]
fn the_browser_preview_describes_the_same_reference_fields_as_the_app() {
    // The browser preview (used by the Playwright tests) builds the References database from
    // `referenceFields.ts`. It must name the same fields in the same order, with the same names,
    // kinds and editability, or the tests would pass against a different library than the app's.
    let ts = with_words(include_str!("../../src/lib/database/referenceFields.ts"));
    let mut last = 0;
    for field in Field::ALL {
        let marker = format!("key: '{}'", field.key());
        let at = ts[last..]
            .find(&marker)
            .map(|i| i + last)
            .unwrap_or_else(|| {
                panic!(
                    "referenceFields.ts is missing or misorders '{}'",
                    field.key()
                )
            });
        last = at;
        let entry = &ts[at..(at + 420).min(ts.len())];
        let entry = entry.split("},").next().unwrap_or(entry);
        for expected in [
            format!("name: '{}'", field.name()),
            format!("kind: '{}'", field.kind()),
            format!("writable: {}", field.writable()),
        ] {
            assert!(
                entry.contains(&expected),
                "'{}' differs in referenceFields.ts: expected {expected} in {entry}",
                field.key()
            );
        }
    }
    for slug in ["view-all", "view-to-read", "view-reading", "view-by-status"] {
        assert!(
            ts.contains(&format!("slug: '{slug}'")),
            "missing default view {slug}"
        );
    }
}
