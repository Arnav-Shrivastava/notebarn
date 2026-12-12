// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use notebarn_lib::db::references::get_items_for_export;
use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::error::AppError;
use notebarn_lib::exporters::export_library;
use notebarn_lib::exporters::library_archive::{apply_import, export, stage_import};
use notebarn_lib::importers::{execute_import, preview_import, zotero::ZoteroImporter};
use notebarn_lib::models::CreateWorkspaceInput;
use rusqlite::params;
use std::fs;
use std::path::Path;
use tempfile::tempdir;

fn setup_test_db() -> (Db, tempfile::TempDir, String) {
    let tmp = tempdir().expect("Failed to create tempdir");
    let paths = DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("Failed to init DbPaths");
    let (db, _) = Db::init(paths).expect("Init DB");

    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Test Import Export".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("Create workspace");

    (db, tmp, ws.id)
}

#[test]
fn test_bibtex_roundtrip() {
    let (db, _tmp, ws_id) = setup_test_db();
    let bib_path = Path::new("tests/fixtures/sample.bib");
    let bib_content = fs::read_to_string(bib_path).expect("Read sample.bib");

    // 1. Preview
    let preview = preview_import("bibtex", &bib_content).expect("Preview BibTeX");
    assert_eq!(preview.total_items, 3);
    assert_eq!(preview.sample_titles.len(), 3);

    // 2. Import into ws_id
    let report = db
        .with_writer(|conn| {
            execute_import(
                conn,
                &db.paths().library_dir,
                &ws_id,
                "bibtex",
                &bib_content,
            )
        })
        .expect("Execute BibTeX import");
    assert_eq!(report.imported_items, 3);
    assert_eq!(report.skipped_items, 0);

    // Check references in DB
    let items = get_items_for_export(&db, &ws_id, None, None).expect("Get items");
    assert_eq!(items.len(), 3);

    let keys: Vec<String> = items
        .iter()
        .map(|(r, _)| r.citation_key.clone().unwrap_or_default())
        .collect();
    assert!(keys.contains(&"vaswani2017attention".to_string()));
    assert!(keys.contains(&"knuth1984texbook".to_string()));
    assert!(keys.contains(&"turing1950computing".to_string()));

    // 3. Export to BibTeX
    let exported = export_library("bibtex", &items).expect("Export BibTeX");
    assert!(exported.contains("@article{vaswani2017attention"));
    assert!(exported.contains("@book{knuth1984texbook"));
    assert!(exported.contains("@inproceedings{turing1950computing"));

    // 4. Re-import exported BibTeX into second workspace
    let ws2 = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Second Workspace".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("Create ws2");

    let report2 = db
        .with_writer(|conn| {
            execute_import(conn, &db.paths().library_dir, &ws2.id, "bibtex", &exported)
        })
        .expect("Import exported BibTeX into ws2");
    assert_eq!(report2.imported_items, 3);

    let items2 = get_items_for_export(&db, &ws2.id, None, None).expect("Get items2");
    assert_eq!(items2.len(), 3);
}

#[test]
fn test_ris_roundtrip() {
    let (db, _tmp, ws_id) = setup_test_db();
    let ris_path = Path::new("tests/fixtures/sample.ris");
    let ris_content = fs::read_to_string(ris_path).expect("Read sample.ris");

    // 1. Preview
    let preview = preview_import("ris", &ris_content).expect("Preview RIS");
    assert_eq!(preview.total_items, 2);

    // 2. Import
    let report = db
        .with_writer(|conn| {
            execute_import(conn, &db.paths().library_dir, &ws_id, "ris", &ris_content)
        })
        .expect("Execute RIS import");
    assert_eq!(report.imported_items, 2);

    let items = get_items_for_export(&db, &ws_id, None, None).expect("Get items");
    assert_eq!(items.len(), 2);

    // Check authors
    let shannon = items
        .iter()
        .find(|(r, _)| r.title.contains("Mathematical Theory of Communication"))
        .expect("Found Shannon");
    assert_eq!(shannon.1.len(), 1);
    assert_eq!(shannon.1[0].last_name.as_deref(), Some("Shannon"));

    // 3. Export to RIS
    let exported = export_library("ris", &items).expect("Export RIS");
    assert!(exported.contains("TY  - JOUR"));
    assert!(exported.contains("AU  - Shannon, Claude E."));
    assert!(exported.contains("TI  - A Mathematical Theory of Communication"));
    assert!(exported.contains("ER  -"));

    // 4. Roundtrip import
    let ws2 = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "RIS Roundtrip".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("Create ws2");

    let report2 = db
        .with_writer(|conn| {
            execute_import(conn, &db.paths().library_dir, &ws2.id, "ris", &exported)
        })
        .expect("Re-import RIS");
    assert_eq!(report2.imported_items, 2);
}

#[test]
fn test_csl_json_roundtrip() {
    let (db, _tmp, ws_id) = setup_test_db();
    let csl_path = Path::new("tests/fixtures/csl_50_items.json");
    let csl_content = fs::read_to_string(csl_path).expect("Read csl fixture");

    // 1. Preview
    let preview = preview_import("csl-json", &csl_content).expect("Preview CSL");
    assert_eq!(preview.total_items, 50);

    // 2. Import
    let report = db
        .with_writer(|conn| {
            execute_import(
                conn,
                &db.paths().library_dir,
                &ws_id,
                "csl-json",
                &csl_content,
            )
        })
        .expect("Execute CSL import");
    assert_eq!(report.imported_items, 50);

    let items = get_items_for_export(&db, &ws_id, None, None).expect("Get items");
    assert_eq!(items.len(), 50);

    // 3. Export
    let exported = export_library("csl-json", &items).expect("Export CSL-JSON");
    let parsed: serde_json::Value = serde_json::from_str(&exported).expect("Valid JSON");
    assert!(parsed.is_array());
    assert_eq!(parsed.as_array().unwrap().len(), 50);
}

#[test]
fn test_endnote_xml_and_doi_list_import() {
    let (db, _tmp, ws_id) = setup_test_db();

    // 1. EndNote XML
    let xml_content = fs::read_to_string("tests/fixtures/sample_endnote.xml").expect("Read XML");
    let preview = preview_import("endnote-xml", &xml_content).expect("Preview EndNote");
    assert_eq!(preview.total_items, 1);

    let report = db
        .with_writer(|conn| {
            execute_import(
                conn,
                &db.paths().library_dir,
                &ws_id,
                "endnote-xml",
                &xml_content,
            )
        })
        .expect("Import EndNote");
    assert_eq!(report.imported_items, 1);

    // 2. DOI List
    let doi_content = fs::read_to_string("tests/fixtures/sample_dois.txt").expect("Read DOIs");
    let preview_doi = preview_import("doi-list", &doi_content).expect("Preview DOIs");
    assert_eq!(preview_doi.total_items, 3);

    let report_doi = db
        .with_writer(|conn| {
            execute_import(
                conn,
                &db.paths().library_dir,
                &ws_id,
                "doi-list",
                &doi_content,
            )
        })
        .expect("Import DOIs");
    assert_eq!(report_doi.imported_items, 3);

    // Verify metadata_queue entries
    let count: i64 = db
        .with_reader(|conn| {
            conn.query_row(
                "SELECT count(*) FROM metadata_queue WHERE workspace_id = ?1",
                params![ws_id],
                |r| r.get(0),
            )
            .map_err(AppError::from)
        })
        .expect("Count metadata queue");
    assert_eq!(count, 3);
}

/// A page's icon is drawn as it is stored, so an icon name would show up as words in the sidebar.
#[test]
fn the_pages_an_import_makes_have_an_emoji_for_an_icon() {
    let (db, tmp, ws_id) = setup_test_db();
    for (format, fixture) in [
        ("bibtex", "tests/fixtures/sample.bib"),
        ("ris", "tests/fixtures/sample.ris"),
        ("csl-json", "tests/fixtures/csl_50_items.json"),
        ("endnote-xml", "tests/fixtures/sample_endnote.xml"),
        ("doi-list", "tests/fixtures/sample_dois.txt"),
    ] {
        let content = fs::read_to_string(fixture).expect("Read fixture");
        db.with_writer(|conn| {
            execute_import(conn, &db.paths().library_dir, &ws_id, format, &content)
        })
        .expect("Import");
    }

    // A Zotero note with no parent becomes a page of its own, next to the report.
    let zotero = tmp.path().join("zotero");
    fs::create_dir_all(&zotero).unwrap();
    let source = rusqlite::Connection::open(zotero.join("zotero.sqlite")).unwrap();
    source
        .execute_batch(
            "CREATE TABLE itemTypes (itemTypeID INTEGER PRIMARY KEY, typeName TEXT);
             CREATE TABLE items (itemID INTEGER PRIMARY KEY, itemTypeID INT, key TEXT, dateAdded TEXT, dateModified TEXT);
             CREATE TABLE itemNotes (itemID INTEGER PRIMARY KEY, parentItemID INT, note TEXT, title TEXT);
             INSERT INTO itemTypes VALUES (1, 'note');
             INSERT INTO items VALUES (1, 1, 'NOTE0001', NULL, NULL);
             INSERT INTO itemNotes VALUES (1, NULL, '<p>A loose note</p>', 'A loose note');",
        )
        .unwrap();
    drop(source);
    db.with_writer(|conn| ZoteroImporter::import(conn, &db.paths().library_dir, &ws_id, &zotero))
        .expect("Import Zotero");

    let icons: Vec<(String, String)> = db
        .with_reader(|conn| {
            let mut statement =
                conn.prepare("SELECT title, icon FROM page WHERE workspace_id = ?1")?;
            let rows = statement.query_map(params![ws_id], |r| Ok((r.get(0)?, r.get(1)?)))?;
            rows.collect::<Result<_, _>>().map_err(AppError::from)
        })
        .expect("Read pages");
    assert!(
        icons
            .iter()
            .any(|(title, _)| title.contains("A loose note")),
        "{icons:?}"
    );
    assert!(icons.len() >= 2, "{icons:?}");
    for (title, icon) in &icons {
        assert!(!icon.is_ascii(), "{title} has the icon {icon:?}");
    }
}

#[test]
fn test_idempotent_reimport() {
    let (db, _tmp, ws_id) = setup_test_db();
    let bib_content = fs::read_to_string("tests/fixtures/sample.bib").expect("Read bib");

    // First import
    let rep1 = db
        .with_writer(|conn| {
            execute_import(
                conn,
                &db.paths().library_dir,
                &ws_id,
                "bibtex",
                &bib_content,
            )
        })
        .expect("First import");
    assert_eq!(rep1.imported_items, 3);
    assert_eq!(rep1.skipped_items, 0);

    let items1 = get_items_for_export(&db, &ws_id, None, None).expect("Get items1");
    assert_eq!(items1.len(), 3);

    // Second import with EXACT SAME file
    let rep2 = db
        .with_writer(|conn| {
            execute_import(
                conn,
                &db.paths().library_dir,
                &ws_id,
                "bibtex",
                &bib_content,
            )
        })
        .expect("Second import");
    assert_eq!(rep2.imported_items, 0);
    assert_eq!(rep2.skipped_items, 3);

    // Assert total items in DB is still exactly 3
    let items2 = get_items_for_export(&db, &ws_id, None, None).expect("Get items2");
    assert_eq!(items2.len(), 3);

    // Assert source_record table has exactly 3 records
    let src_count: i64 = db
        .with_reader(|conn| {
            conn.query_row(
                "SELECT count(*) FROM source_record WHERE workspace_id = ?1",
                params![ws_id],
                |r| r.get(0),
            )
            .map_err(AppError::from)
        })
        .expect("Query source_record");
    assert_eq!(src_count, 3);
}

#[test]
fn test_fuzz_malformed_bibtex_and_ris() {
    let (db, _tmp, ws_id) = setup_test_db();

    let malformed_inputs = [
        "",
        "   \n\t\r\n   ",
        "This is not a bibliography file at all.",
        "@article{unclosed, title = {Missing closing brace",
        "@article{bad_chars, title = {Unescaped % and $ and & and \x00 null}}",
        "@book{missing_key, = {Val}}",
        "TY  - JOUR\nTI  - Missing end of record\nAU  - No End",
        "TY  - \nTI  - \nER  - \n",
        "UNKNOWN  - Tag\nER  - \n",
        "@article{1,\n title = \"unterminated string\n}\n",
    ];

    for input in &malformed_inputs {
        // Must never panic!
        let _ = preview_import("bibtex", input);
        let _ = preview_import("ris", input);

        let _ = db.with_writer(|conn| {
            execute_import(conn, &db.paths().library_dir, &ws_id, "bibtex", input)
        });
        let _ = db.with_writer(|conn| {
            execute_import(conn, &db.paths().library_dir, &ws_id, "ris", input)
        });
    }
}

#[test]
fn test_real_zotero_import_if_present() {
    // Set NOTEBARN_ZOTERO_DIR to a copy of a large Zotero data folder to run this.
    let Some(folder) = std::env::var_os("NOTEBARN_ZOTERO_DIR") else {
        println!("Skipping the real Zotero test: NOTEBARN_ZOTERO_DIR is not set");
        return;
    };
    let zotero_backup_dir = Path::new(&folder);

    let (db, _tmp, ws_id) = setup_test_db();

    // 1. Preview
    let preview = ZoteroImporter::preview(zotero_backup_dir).expect("Preview real Zotero");
    println!(
        "Zotero preview: items={}, creators={}, collections={}, attachments={}, notes={}",
        preview.total_items,
        preview.creators_count,
        preview.collections_count,
        preview.attachments_count,
        preview.notes_count
    );
    assert!(
        preview.total_items >= 2900,
        "Expected >=2900 items in real Zotero library, found {}",
        preview.total_items
    );

    // 2. Import 1st time
    let start = std::time::Instant::now();
    let report = db
        .with_writer(|conn| {
            ZoteroImporter::import(conn, &db.paths().library_dir, &ws_id, zotero_backup_dir)
        })
        .expect("Import real Zotero");

    let duration = start.elapsed();
    println!(
        "Imported {} items in {:.2?} (rate: {:.0} items/sec)",
        report.imported_items,
        duration,
        (report.imported_items as f64) / duration.as_secs_f64()
    );

    println!("Warnings during import: {}", report.warnings.len());
    assert!(
        report.imported_items >= 2900,
        "Imported items: {}",
        report.imported_items
    );
    assert!(
        report.imported_collections > 0,
        "Collections imported: {}",
        report.imported_collections
    );
    assert!(
        report.imported_attachments > 0,
        "Attachments imported: {}",
        report.imported_attachments
    );
    assert!(
        report.imported_notes > 0,
        "Notes imported: {}",
        report.imported_notes
    );

    let items_count1: i64 = db
        .with_reader(|conn| {
            conn.query_row(
                "SELECT count(*) FROM reference WHERE workspace_id = ?1",
                params![ws_id],
                |r| r.get(0),
            )
            .map_err(AppError::from)
        })
        .expect("Count items 1");
    assert_eq!(items_count1, report.imported_items as i64);

    // 3. Import 2nd time (must be 100% IDEMPOTENT)
    println!("Testing idempotent re-import...");
    let report2 = db
        .with_writer(|conn| {
            ZoteroImporter::import(conn, &db.paths().library_dir, &ws_id, zotero_backup_dir)
        })
        .expect("Re-import real Zotero");

    assert_eq!(
        report2.imported_items, 0,
        "Second import should have imported 0 new items"
    );
    assert_eq!(
        report2.skipped_items, report.imported_items,
        "All items should have been skipped"
    );

    let items_count2: i64 = db
        .with_reader(|conn| {
            conn.query_row(
                "SELECT count(*) FROM reference WHERE workspace_id = ?1",
                params![ws_id],
                |r| r.get(0),
            )
            .map_err(AppError::from)
        })
        .expect("Count items 2");
    assert_eq!(
        items_count1, items_count2,
        "Item count changed after re-import! Expected duplicate protection."
    );

    // 4. Export the imported library and import it into an empty one
    let backup_dir = tempdir().expect("Export dir");
    let zip = backup_dir.path().join("zotero_export.zip");
    let summary = export(db.paths(), &zip).expect("Export Zotero library");
    println!(
        "Export: {} references, {} files, {} missing, {} bytes",
        summary.references,
        summary.files,
        summary.missing_files,
        fs::metadata(&zip).expect("Zip meta").len()
    );

    let target = tempdir().expect("Import dir");
    let paths = DbPaths::from_base_dir(target.path().to_path_buf()).expect("paths");
    stage_import(&paths, &zip).expect("Stage import");
    assert!(apply_import(&paths).expect("staged").restored);
    let (imported, _) = Db::init(paths).expect("Open imported library");
    let imported_count: i64 = imported
        .with_reader(|conn| {
            conn.query_row("SELECT count(*) FROM reference", [], |r| r.get(0))
                .map_err(AppError::from)
        })
        .expect("Count imported items");
    assert_eq!(imported_count, items_count1);
}
