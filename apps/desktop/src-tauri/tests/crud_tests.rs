// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use notebarn_lib::backups::restore::restore;
use notebarn_lib::db::pages::{
    create_page, delete_page, get_page, list_pages, list_trash, restore_page, update_page,
};
use notebarn_lib::db::workspaces::{
    create_workspace, delete_workspace, get_workspace, list_workspaces, update_workspace,
};
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::error::AppError;
use notebarn_lib::models::{
    generate_hlc, generate_uuidv7, now_rfc3339, CreatePageInput, CreateWorkspaceInput,
    UpdatePageInput, UpdateWorkspaceInput,
};
use rusqlite::params;
use tempfile::tempdir;

#[test]
fn test_workspace_crud() {
    let tmp = tempdir().expect("Failed to create tempdir");
    let paths =
        DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("Failed to initialize DbPaths");
    let (db, _) = Db::init(paths).expect("Init DB");

    // 1. Create workspace
    let created = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Research Lab".to_string(),
            slug: None,
            icon: Some("book".to_string()),
            description: Some("Academic research notes".to_string()),
        },
    )
    .expect("Create workspace");

    assert_eq!(created.name, "Research Lab");
    assert_eq!(created.slug, "research-lab");
    assert_eq!(created.icon.as_deref(), Some("book"));
    assert!(created.deleted_at.is_none());

    // 2. Get workspace
    let fetched = get_workspace(&db, &created.id).expect("Get workspace");
    assert_eq!(fetched.id, created.id);
    assert_eq!(fetched.name, "Research Lab");

    // 3. List workspaces
    let list = list_workspaces(&db).expect("List workspaces");
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].id, created.id);

    // 4. Update workspace
    let updated = update_workspace(
        &db,
        &created.id,
        UpdateWorkspaceInput {
            name: Some("Advanced Research Lab".to_string()),
            slug: None,
            icon: None,
            description: Some("Updated description".to_string()),
        },
    )
    .expect("Update workspace");

    assert_eq!(updated.name, "Advanced Research Lab");
    assert_eq!(updated.description.as_deref(), Some("Updated description"));
    assert!(updated.updated_at >= created.updated_at);

    // 5. Delete workspace (soft delete)
    delete_workspace(&db, &created.id).expect("Delete workspace");

    let list_after_delete = list_workspaces(&db).expect("List after delete");
    assert_eq!(list_after_delete.len(), 0);

    let get_after_delete = get_workspace(&db, &created.id);
    match get_after_delete {
        Err(AppError::NotFound { entity, id }) => {
            assert_eq!(entity, "workspace");
            assert_eq!(id, created.id);
        }
        other => panic!("Expected NotFound, got {:?}", other),
    }
}

#[test]
fn test_page_crud() {
    let tmp = tempdir().expect("Failed to create tempdir");
    let paths =
        DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("Failed to initialize DbPaths");
    let (db, _) = Db::init(paths).expect("Init DB");

    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Physics".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("Create workspace");

    // Create page
    let page1 = create_page(
        &db,
        CreatePageInput {
            workspace_id: ws.id.clone(),
            parent_page_id: None,
            title: "Quantum Mechanics Notes".to_string(),
            icon: Some("atom".to_string()),
            cover_url: None,
            position: Some(1.0),
            order_key: None,
            page_font: None,
            width: None,
            is_locked: None,
        },
    )
    .expect("Create page 1");

    assert_eq!(page1.title, "Quantum Mechanics Notes");
    assert_eq!(page1.workspace_id, ws.id);

    let page2 = create_page(
        &db,
        CreatePageInput {
            workspace_id: ws.id.clone(),
            parent_page_id: Some(page1.id.clone()),
            title: "Schrodinger Equation".to_string(),
            icon: None,
            cover_url: None,
            position: Some(2.0),
            order_key: None,
            page_font: None,
            width: None,
            is_locked: None,
        },
    )
    .expect("Create page 2");

    assert_eq!(page2.parent_page_id.as_deref(), Some(page1.id.as_str()));

    // Get page
    let fetched = get_page(&db, &page1.id).expect("Get page 1");
    assert_eq!(fetched.id, page1.id);
    assert_eq!(fetched.title, "Quantum Mechanics Notes");

    // List pages
    let pages = list_pages(&db, &ws.id).expect("List pages");
    assert_eq!(pages.len(), 2);
    assert_eq!(pages[0].id, page1.id);
    assert_eq!(pages[1].id, page2.id);

    // Update page 1
    let updated_p1 = update_page(
        &db,
        &page1.id,
        UpdatePageInput {
            title: Some("Quantum Field Theory".to_string()),
            parent_page_id: None,
            icon: Some("microscope".to_string()),
            cover_url: Some("https://example.com/banner.png".to_string()),
            is_favorite: Some(true),
            position: Some(0.5),
            order_key: None,
            page_font: None,
            width: None,
            is_locked: None,
        },
    )
    .expect("Update page 1");
    assert_eq!(updated_p1.title, "Quantum Field Theory");
    assert_eq!(updated_p1.icon.as_deref(), Some("microscope"));
    assert_eq!(
        updated_p1.cover_url.as_deref(),
        Some("https://example.com/banner.png")
    );
    assert!(updated_p1.is_favorite);
    assert_eq!(updated_p1.position, 0.5);

    // Soft delete page 2
    delete_page(&db, &page2.id).expect("Delete page 2");

    let pages_after_delete = list_pages(&db, &ws.id).expect("List after delete");
    assert_eq!(pages_after_delete.len(), 1);
    assert_eq!(pages_after_delete[0].id, page1.id);

    // Check trash
    let trash = list_trash(&db, &ws.id).expect("List trash");
    assert_eq!(trash.len(), 1);
    assert_eq!(trash[0].id, page2.id);

    // Restore page 2
    let restored = restore_page(&db, &page2.id).expect("Restore page 2");
    assert!(restored.deleted_at.is_none());

    let pages_after_restore = list_pages(&db, &ws.id).expect("List after restore");
    assert_eq!(pages_after_restore.len(), 2);

    let trash_after_restore = list_trash(&db, &ws.id).expect("List trash after restore");
    assert_eq!(trash_after_restore.len(), 0);
}

#[test]
fn test_fts5_virtual_tables_and_triggers() {
    let tmp = tempdir().expect("Failed to create tempdir");
    let paths =
        DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("Failed to initialize DbPaths");
    let (db, _) = Db::init(paths).expect("Init DB");

    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Literature".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("Create workspace");

    let ref_id = generate_uuidv7();
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    // 1. Insert reference
    db.with_writer(|conn| {
        conn.execute(
            r#"
            INSERT INTO reference (id, workspace_id, item_type, title, abstract, publication_title, citation_key, created_at, updated_at, deleted_at, hlc)
            VALUES (?1, ?2, 'journalArticle', 'Quantum Teleportation Across Cosmic Distances', 'Experimental verification of quantum entanglement.', 'Physical Review Letters', 'quantum2026', ?3, ?3, NULL, ?4);
            "#,
            params![ref_id, ws.id, now, hlc],
        )?;
        Ok(())
    })
    .expect("Insert reference");

    // 2. Query FTS5 for title term "Teleportation"
    let matches = db
        .with_reader(|conn| {
            let mut stmt = conn.prepare(
                "SELECT reference_id FROM reference_fts WHERE reference_fts MATCH 'Teleportation';",
            )?;
            let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
            let mut list = Vec::new();
            for r in rows {
                list.push(r?);
            }
            Ok(list)
        })
        .expect("FTS search");

    assert_eq!(matches.len(), 1);
    assert_eq!(matches[0], ref_id);

    // 3. Query FTS5 for abstract term "entanglement"
    let abstract_matches = db
        .with_reader(|conn| {
            let mut stmt = conn.prepare(
                "SELECT reference_id FROM reference_fts WHERE reference_fts MATCH 'entanglement';",
            )?;
            let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
            let mut list = Vec::new();
            for r in rows {
                list.push(r?);
            }
            Ok(list)
        })
        .expect("FTS search");

    assert_eq!(abstract_matches.len(), 1);
    assert_eq!(abstract_matches[0], ref_id);

    // 4. Update reference title via trigger
    db.with_writer(|conn| {
        conn.execute(
            "UPDATE reference SET title = 'Relativistic Thermodynamics in Stars' WHERE id = ?1;",
            params![ref_id],
        )?;
        Ok(())
    })
    .expect("Update reference");

    let old_matches = db
        .with_reader(|conn| {
            let mut stmt = conn.prepare(
                "SELECT reference_id FROM reference_fts WHERE reference_fts MATCH 'Teleportation';",
            )?;
            let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
            let mut list = Vec::new();
            for r in rows {
                list.push(r?);
            }
            Ok(list)
        })
        .expect("FTS search");
    assert_eq!(
        old_matches.len(),
        0,
        "Old title term must no longer match after update"
    );

    let new_matches = db
        .with_reader(|conn| {
            let mut stmt = conn.prepare(
                "SELECT reference_id FROM reference_fts WHERE reference_fts MATCH 'Thermodynamics';",
            )?;
            let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
            let mut list = Vec::new();
            for r in rows {
                list.push(r?);
            }
            Ok(list)
        })
        .expect("FTS search");
    assert_eq!(new_matches.len(), 1);

    // 5. Delete reference via trigger
    db.with_writer(|conn| {
        conn.execute("DELETE FROM reference WHERE id = ?1;", params![ref_id])?;
        Ok(())
    })
    .expect("Delete reference");

    let deleted_matches = db
        .with_reader(|conn| {
            let mut stmt = conn.prepare(
                "SELECT reference_id FROM reference_fts WHERE reference_fts MATCH 'Thermodynamics';",
            )?;
            let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
            let mut list = Vec::new();
            for r in rows {
                list.push(r?);
            }
            Ok(list)
        })
        .expect("FTS search");
    assert_eq!(
        deleted_matches.len(),
        0,
        "Deleted row must be purged from FTS5 index"
    );
}

#[test]
fn test_database_integrity_check_and_restore() {
    let tmp = tempdir().expect("Failed to create tempdir");
    let paths =
        DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("Failed to initialize DbPaths");
    let (db, _) = Db::init(paths.clone()).expect("Init DB");

    // 1. Run integrity check
    let check = db.run_integrity_check().expect("Integrity check");
    assert!(check.ok);
    assert_eq!(check.details, vec!["ok"]);

    // 2. Create a backup
    let backup_path = db.create_backup().expect("Create backup");
    assert!(backup_path.exists());

    // 3. Create a workspace after backup
    let _ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Before Restore Workspace".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("Create workspace");
    assert_eq!(list_workspaces(&db).expect("List").len(), 1);

    // A restore is carried out with the library closed.
    drop(db);

    // The page cannot name a database anywhere but the backup list.
    let elsewhere = paths.base_dir.join("elsewhere.db");
    std::fs::copy(&backup_path, &elsewhere).expect("Copy a database outside the backups");
    for name in ["../elsewhere.db", elsewhere.to_str().expect("Path")] {
        assert!(restore(&paths, name).is_err(), "{name}");
    }

    // 4. Restore from the earlier backup (which had 0 workspaces)
    let backup_file_name = backup_path
        .file_name()
        .and_then(|s| s.to_str())
        .expect("Filename");
    restore(&paths, backup_file_name).expect("Restore from backup");

    // Verify workspace created after backup is gone
    let (db, _) = Db::init(paths.clone()).expect("Open the restored library");
    let list_after_restore = list_workspaces(&db).expect("List after restore");
    assert_eq!(list_after_restore.len(), 0);

    // Verify integrity is intact after restore
    let check_after = db
        .run_integrity_check()
        .expect("Integrity check after restore");
    assert!(check_after.ok);
}

#[test]
fn test_item_reference_crud_and_fts5_creators_tags_notes() {
    use notebarn_lib::db::references::*;
    use notebarn_lib::models::*;

    let tmp = tempdir().expect("Failed to create tempdir");
    let paths =
        DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("Failed to initialize DbPaths");
    let (db, _) = Db::init(paths).expect("Init DB");

    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Library WS".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("Create workspace");

    // Pre-create a collection
    let col_id = generate_uuidv7();
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");
    db.with_writer(|conn| {
        conn.execute(
            "INSERT INTO collection (id, workspace_id, name, created_at, updated_at, hlc) VALUES (?1, ?2, 'Quantum Computing', ?3, ?3, ?4);",
            params![col_id, ws.id, now, hlc],
        )?;
        Ok(())
    })
    .expect("Insert collection");

    // 1. Create item with creators, tags, identifiers, collections
    let item_input = CreateItemInput {
        workspace_id: ws.id.clone(),
        item_type: "journalArticle".to_string(),
        title: "Fault-Tolerant Quantum Computation with Surface Codes".to_string(),
        abstract_text: Some(
            "We describe surface codes for scalable quantum error correction.".to_string(),
        ),
        publication_title: Some("Physical Review A".to_string()),
        date: Some("2012".to_string()),
        volume: Some("86".to_string()),
        issue: Some("3".to_string()),
        pages: Some("032324".to_string()),
        publisher: Some("APS".to_string()),
        language: Some("en".to_string()),
        doi: Some("https://doi.org/10.1103/PhysRevA.86.032324".to_string()),
        isbn: None,
        arxiv_id: Some("arXiv:1208.0928".to_string()),
        pmid: None,
        url: Some("https://journals.aps.org/pra/abstract/10.1103/PhysRevA.86.032324".to_string()),
        citation_key: Some("fowler2012surface".to_string()),
        extra_fields: Some(r#"{"openAccess":true}"#.to_string()),
        status: Some("reading".to_string()),
        creators: Some(vec![
            AddCreatorInput {
                creator_type: "author".to_string(),
                first_name: Some("Austin G.".to_string()),
                last_name: Some("Fowler".to_string()),
                literal_name: None,
                orcid: Some("0000-0002-1234-5678".to_string()),
                position: Some(0),
            },
            AddCreatorInput {
                creator_type: "author".to_string(),
                first_name: None,
                last_name: None,
                literal_name: Some("Google Quantum AI Team".to_string()),
                orcid: None,
                position: Some(1),
            },
        ]),
        collection_ids: Some(vec![col_id.clone()]),
        tags: Some(vec!["quantum".to_string(), "error-correction".to_string()]),
    };

    let item_detail = create_item(&db, item_input).expect("Create item");
    let ref_id = item_detail.reference.id.clone();

    assert_eq!(
        item_detail.reference.title,
        "Fault-Tolerant Quantum Computation with Surface Codes"
    );
    assert_eq!(item_detail.reference.volume.as_deref(), Some("86"));
    assert_eq!(item_detail.creators.len(), 2);
    assert_eq!(item_detail.creators[0].display_name(), "Austin G. Fowler");
    assert_eq!(
        item_detail.creators[1].display_name(),
        "Google Quantum AI Team"
    );
    assert_eq!(item_detail.collections.len(), 1);
    assert_eq!(item_detail.tags.len(), 2);

    // 2. Canonical identifiers and duplicate detection
    assert_eq!(item_detail.identifiers.len(), 2); // DOI and arXiv
    let dup_doi = find_duplicate_by_identifier(&db, &ws.id, "doi", "10.1103/PhysRevA.86.032324")
        .expect("Find duplicate DOI");
    assert_eq!(dup_doi.as_deref(), Some(ref_id.as_str()));

    let dup_arxiv =
        find_duplicate_by_identifier(&db, &ws.id, "arxiv", "https://arxiv.org/abs/1208.0928")
            .expect("Find duplicate arXiv");
    assert_eq!(dup_arxiv.as_deref(), Some(ref_id.as_str()));

    // 3. FTS5 Indexing across title, creators, tags, and notes
    // Search by title term
    let title_matches: Vec<String> = db
        .with_reader(|conn| {
            let mut stmt = conn.prepare(
                "SELECT reference_id FROM reference_fts WHERE reference_fts MATCH 'Surface';",
            )?;
            let rows = stmt.query_map([], |r| r.get(0))?;
            Ok(rows.filter_map(Result::ok).collect())
        })
        .expect("FTS title");
    assert_eq!(title_matches, vec![ref_id.clone()]);

    // Search by creator name
    let creator_matches: Vec<String> = db
        .with_reader(|conn| {
            let mut stmt = conn.prepare(
                "SELECT reference_id FROM reference_fts WHERE reference_fts MATCH 'Fowler';",
            )?;
            let rows = stmt.query_map([], |r| r.get(0))?;
            Ok(rows.filter_map(Result::ok).collect())
        })
        .expect("FTS creator");
    assert_eq!(creator_matches, vec![ref_id.clone()]);

    // Search by literal creator name
    let team_matches: Vec<String> = db
        .with_reader(|conn| {
            let mut stmt = conn.prepare(
                "SELECT reference_id FROM reference_fts WHERE reference_fts MATCH 'Google';",
            )?;
            let rows = stmt.query_map([], |r| r.get(0))?;
            Ok(rows.filter_map(Result::ok).collect())
        })
        .expect("FTS team");
    assert_eq!(team_matches, vec![ref_id.clone()]);

    // Search by tag
    let tag_matches: Vec<String> = db
        .with_reader(|conn| {
            let mut stmt = conn.prepare(
                "SELECT reference_id FROM reference_fts WHERE reference_fts MATCH 'correction';",
            )?;
            let rows = stmt.query_map([], |r| r.get(0))?;
            Ok(rows.filter_map(Result::ok).collect())
        })
        .expect("FTS tag");
    assert_eq!(tag_matches, vec![ref_id.clone()]);

    // Attach note and test note FTS
    let note_id = generate_uuidv7();
    db.with_writer(|conn| {
        conn.execute(
            "INSERT INTO reference_note (id, workspace_id, reference_id, title, content, created_at, updated_at, hlc) VALUES (?1, ?2, ?3, 'Syndrome extraction', 'Lattice surgery methodology detailed.', ?4, ?4, ?5);",
            params![note_id, ws.id, ref_id, now, hlc],
        )?;
        Ok(())
    }).expect("Insert note");

    let note_matches: Vec<String> = db
        .with_reader(|conn| {
            let mut stmt = conn.prepare(
                "SELECT reference_id FROM reference_fts WHERE reference_fts MATCH 'surgery';",
            )?;
            let rows = stmt.query_map([], |r| r.get(0))?;
            Ok(rows.filter_map(Result::ok).collect())
        })
        .expect("FTS note");
    assert_eq!(note_matches, vec![ref_id.clone()]);

    // 4. Update item
    let updated = update_item(
        &db,
        &ref_id,
        UpdateItemInput {
            item_type: None,
            title: Some("Surface Codes for Scalable Quantum Computation".to_string()),
            abstract_text: None,
            publication_title: None,
            date: None,
            volume: None,
            issue: None,
            pages: None,
            publisher: None,
            language: None,
            doi: None,
            isbn: None,
            arxiv_id: None,
            pmid: None,
            url: None,
            citation_key: None,
            extra_fields: None,
            status: Some("done".to_string()),
        },
    )
    .expect("Update item");
    assert_eq!(
        updated.reference.title,
        "Surface Codes for Scalable Quantum Computation"
    );

    // 5. Add / remove creator
    let new_creator = add_creator(
        &db,
        &ref_id,
        AddCreatorInput {
            creator_type: "author".to_string(),
            first_name: Some("John M.".to_string()),
            last_name: Some("Martinis".to_string()),
            literal_name: None,
            orcid: None,
            position: None,
        },
    )
    .expect("Add creator");
    assert_eq!(new_creator.display_name(), "John M. Martinis");

    remove_creator(&db, &new_creator.id).expect("Remove creator");

    // 6. Set collections & tags
    set_item_collections(&db, &ref_id, &[]).expect("Clear collections");
    let fetched_empty_cols = get_item(&db, &ref_id).expect("Get item");
    assert_eq!(fetched_empty_cols.collections.len(), 0);

    let updated_tags = set_item_tags(
        &db,
        &ref_id,
        &["physics".to_string(), "superconducting".to_string()],
    )
    .expect("Set tags");
    assert_eq!(updated_tags.len(), 2);

    // 7. List items
    let list = list_items(&db, &ws.id).expect("List items");
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].id, ref_id);

    // 8. Delete item
    delete_item(&db, &ref_id).expect("Delete item");
    let list_after_delete = list_items(&db, &ws.id).expect("List items after delete");
    assert_eq!(list_after_delete.len(), 0);
}

#[test]
fn test_collections_tags_attachments_and_bulk_operations() {
    use notebarn_lib::db::references::*;
    use notebarn_lib::models::*;

    let tmp = tempdir().expect("Failed to create tempdir");
    let paths =
        DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("Failed to initialize DbPaths");
    let (db, _) = Db::init(paths).expect("Init DB");

    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Collection Test Workspace".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("Create workspace");

    // Collections CRUD
    let root_col =
        create_collection(&db, &ws.id, "Machine Learning", None).expect("Create root collection");
    assert_eq!(root_col.name, "Machine Learning");
    assert!(root_col.parent_id.is_none());

    let child_col = create_collection(&db, &ws.id, "Transformers", Some(root_col.id.clone()))
        .expect("Create child collection");
    assert_eq!(child_col.parent_id.as_deref(), Some(root_col.id.as_str()));

    let updated_child = update_collection(
        &db,
        &child_col.id,
        Some("Large Language Models".to_string()),
        None,
    )
    .expect("Update col");
    assert_eq!(updated_child.name, "Large Language Models");

    let cols = list_collections(&db, &ws.id).expect("List collections");
    assert_eq!(cols.len(), 2);

    // Tags CRUD
    let tag = create_tag(&db, &ws.id, "ml", Some("#3b82f6".to_string())).expect("Create tag");
    assert_eq!(tag.name, "ml");
    let tags = list_tags(&db, &ws.id).expect("List tags");
    assert_eq!(tags.len(), 1);

    // Create 2 items
    let it1 = create_item(
        &db,
        CreateItemInput {
            workspace_id: ws.id.clone(),
            item_type: "journalArticle".to_string(),
            title: "Paper 1".to_string(),
            abstract_text: None,
            publication_title: None,
            date: Some("2023".to_string()),
            volume: None,
            issue: None,
            pages: None,
            publisher: None,
            language: None,
            doi: None,
            isbn: None,
            arxiv_id: None,
            pmid: None,
            url: None,
            citation_key: None,
            extra_fields: None,
            status: Some("to_read".to_string()),
            creators: None,
            collection_ids: None,
            tags: None,
        },
    )
    .expect("Create item 1");

    let it2 = create_item(
        &db,
        CreateItemInput {
            workspace_id: ws.id.clone(),
            item_type: "conferencePaper".to_string(),
            title: "Paper 2".to_string(),
            abstract_text: None,
            publication_title: None,
            date: Some("2024".to_string()),
            volume: None,
            issue: None,
            pages: None,
            publisher: None,
            language: None,
            doi: None,
            isbn: None,
            arxiv_id: None,
            pmid: None,
            url: None,
            citation_key: None,
            extra_fields: None,
            status: Some("to_read".to_string()),
            creators: None,
            collection_ids: None,
            tags: None,
        },
    )
    .expect("Create item 2");

    let item_ids = vec![it1.reference.id.clone(), it2.reference.id.clone()];

    // Bulk actions: status, tags, collections
    bulk_update_status(&db, &item_ids, "reading").expect("Bulk update status");
    let items_after_status = list_items(&db, &ws.id).expect("List items");
    assert_eq!(items_after_status[0].status, "reading");
    assert_eq!(items_after_status[1].status, "reading");

    bulk_add_collection(&db, &item_ids, &root_col.id).expect("Bulk add collection");
    let cols_with_counts = list_collections(&db, &ws.id).expect("List cols with count");
    let ml_col = cols_with_counts
        .iter()
        .find(|c| c.id == root_col.id)
        .unwrap();
    assert_eq!(ml_col.item_count, 2);

    bulk_add_tag(&db, &item_ids, "neural-nets").expect("Bulk add tag");
    let tags_with_counts = list_tags(&db, &ws.id).expect("List tags with count");
    let nn_tag = tags_with_counts
        .iter()
        .find(|t| t.name == "neural-nets")
        .unwrap();
    assert_eq!(nn_tag.item_count, 2);

    bulk_remove_tag(&db, &item_ids, "neural-nets").expect("Bulk remove tag");
    let tags_after_remove = list_tags(&db, &ws.id).expect("List tags");
    let nn_tag_after = tags_after_remove
        .iter()
        .find(|t| t.name == "neural-nets")
        .unwrap();
    assert_eq!(nn_tag_after.item_count, 0);

    // Attachment
    let att = add_attachment(
        &db,
        AddAttachmentInput {
            workspace_id: ws.id.clone(),
            reference_id: it1.reference.id.clone(),
            filename: "paper1.pdf".to_string(),
            mime_type: "application/pdf".to_string(),
            file_size: 10240,
            path: Some("/path/to/paper1.pdf".to_string()),
            attachment_type: Some("pdf".to_string()),
        },
    )
    .expect("Add attachment");
    assert_eq!(att.filename, "paper1.pdf");

    let it1_detail = get_item(&db, &it1.reference.id).expect("Get item detail");
    assert_eq!(it1_detail.attachments.len(), 1);

    delete_attachment(&db, &att.id).expect("Delete attachment");
    let it1_detail2 = get_item(&db, &it1.reference.id).expect("Get item detail after delete att");
    assert_eq!(it1_detail2.attachments.len(), 0);

    // Note
    let note = add_note(
        &db,
        AddNoteInput {
            workspace_id: ws.id.clone(),
            reference_id: it1.reference.id.clone(),
            title: Some("Key insight".to_string()),
            content: "Very interesting paper!".to_string(),
        },
    )
    .expect("Add note");
    assert_eq!(note.content, "Very interesting paper!");

    delete_note(&db, &note.id).expect("Delete note");

    // Bulk delete
    bulk_delete_items(&db, &item_ids).expect("Bulk delete");
    let items_after_del = list_items(&db, &ws.id).expect("List items");
    assert_eq!(items_after_del.len(), 0);
}
