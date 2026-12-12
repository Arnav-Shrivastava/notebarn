// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::error::AppError;
use notebarn_lib::fractional_index::FractionalIndex;
use notebarn_lib::models::*;
use tempfile::tempdir;

fn setup_test_db() -> (Db, tempfile::TempDir, Workspace) {
    let dir = tempdir().expect("Failed to create tempdir");
    let paths = DbPaths::from_base_dir(dir.path().to_path_buf()).expect("Failed to create paths");
    let (db, _) = Db::init(paths).expect("Failed to init database");

    let ws = notebarn_lib::db::workspaces::create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Research Workspace".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("Failed to create workspace");

    (db, dir, ws)
}

#[test]
fn test_page_fractional_indexing_reordering() {
    let (db, _dir, ws) = setup_test_db();

    // 1. Create initial pages in order
    let p1 = notebarn_lib::db::pages::create_page(
        &db,
        CreatePageInput {
            workspace_id: ws.id.clone(),
            parent_page_id: None,
            title: "Page 1".to_string(),
            icon: None,
            cover_url: None,
            position: None,
            order_key: Some("a0".to_string()),
            page_font: None,
            width: None,
            is_locked: None,
        },
    )
    .expect("Create p1");

    let p2 = notebarn_lib::db::pages::create_page(
        &db,
        CreatePageInput {
            workspace_id: ws.id.clone(),
            parent_page_id: None,
            title: "Page 2".to_string(),
            icon: None,
            cover_url: None,
            position: None,
            order_key: Some("a1".to_string()),
            page_font: None,
            width: None,
            is_locked: None,
        },
    )
    .expect("Create p2");

    // 2. Insert page between p1 and p2 using FractionalIndex midpoint
    let mid_key = FractionalIndex::midpoint(Some(&p1.order_key), Some(&p2.order_key));
    assert!(p1.order_key < mid_key);
    assert!(mid_key < p2.order_key);

    let p_mid = notebarn_lib::db::pages::create_page(
        &db,
        CreatePageInput {
            workspace_id: ws.id.clone(),
            parent_page_id: None,
            title: "Page 1.5".to_string(),
            icon: None,
            cover_url: None,
            position: None,
            order_key: Some(mid_key.clone()),
            page_font: None,
            width: None,
            is_locked: None,
        },
    )
    .expect("Create p_mid");

    // 3. List pages and verify deterministic order
    let pages = notebarn_lib::db::pages::list_pages(&db, &ws.id).expect("List pages");
    assert_eq!(pages.len(), 3);
    assert_eq!(pages[0].id, p1.id);
    assert_eq!(pages[1].id, p_mid.id);
    assert_eq!(pages[2].id, p2.id);

    // 4. Verify deterministic tie-breaking by ID when order_key is identical
    let _p_tie = notebarn_lib::db::pages::create_page(
        &db,
        CreatePageInput {
            workspace_id: ws.id.clone(),
            parent_page_id: None,
            title: "Page 1.5 Tie".to_string(),
            icon: None,
            cover_url: None,
            position: None,
            order_key: Some(mid_key),
            page_font: None,
            width: None,
            is_locked: None,
        },
    )
    .expect("Create p_tie");

    let pages_with_tie = notebarn_lib::db::pages::list_pages(&db, &ws.id).expect("List pages");
    assert_eq!(pages_with_tie.len(), 4);
    // Elements at idx 1 and 2 share the order_key, so they must be sorted by id ASC
    assert_eq!(pages_with_tie[1].order_key, pages_with_tie[2].order_key);
    assert!(pages_with_tie[1].id < pages_with_tie[2].id);
}

#[test]
fn test_page_reparenting_cycle_prevention() {
    let (db, _dir, ws) = setup_test_db();

    // Create tree: Root A -> Child B -> Grandchild C
    let page_a = notebarn_lib::db::pages::create_page(
        &db,
        CreatePageInput {
            workspace_id: ws.id.clone(),
            parent_page_id: None,
            title: "Page A".to_string(),
            icon: None,
            cover_url: None,
            position: None,
            order_key: None,
            page_font: None,
            width: None,
            is_locked: None,
        },
    )
    .expect("Create A");

    let page_b = notebarn_lib::db::pages::create_page(
        &db,
        CreatePageInput {
            workspace_id: ws.id.clone(),
            parent_page_id: Some(page_a.id.clone()),
            title: "Page B".to_string(),
            icon: None,
            cover_url: None,
            position: None,
            order_key: None,
            page_font: None,
            width: None,
            is_locked: None,
        },
    )
    .expect("Create B");

    let page_c = notebarn_lib::db::pages::create_page(
        &db,
        CreatePageInput {
            workspace_id: ws.id.clone(),
            parent_page_id: Some(page_b.id.clone()),
            title: "Page C".to_string(),
            icon: None,
            cover_url: None,
            position: None,
            order_key: None,
            page_font: None,
            width: None,
            is_locked: None,
        },
    )
    .expect("Create C");

    // 1. Move A into A (self-parent) -> must fail
    let err_self = notebarn_lib::db::pages::update_page(
        &db,
        &page_a.id,
        UpdatePageInput {
            title: None,
            parent_page_id: Some(page_a.id.clone()),
            icon: None,
            cover_url: None,
            is_favorite: None,
            position: None,
            order_key: None,
            page_font: None,
            width: None,
            is_locked: None,
        },
    );
    assert!(matches!(err_self, Err(AppError::Validation(_))));

    // 2. Move A into B (child) -> must fail
    let err_child = notebarn_lib::db::pages::update_page(
        &db,
        &page_a.id,
        UpdatePageInput {
            title: None,
            parent_page_id: Some(page_b.id.clone()),
            icon: None,
            cover_url: None,
            is_favorite: None,
            position: None,
            order_key: None,
            page_font: None,
            width: None,
            is_locked: None,
        },
    );
    assert!(matches!(err_child, Err(AppError::Validation(_))));

    // 3. Move A into C (grandchild) -> must fail
    let err_grandchild = notebarn_lib::db::pages::update_page(
        &db,
        &page_a.id,
        UpdatePageInput {
            title: None,
            parent_page_id: Some(page_c.id.clone()),
            icon: None,
            cover_url: None,
            is_favorite: None,
            position: None,
            order_key: None,
            page_font: None,
            width: None,
            is_locked: None,
        },
    );
    assert!(matches!(err_grandchild, Err(AppError::Validation(_))));

    // 4. Move C to root -> must succeed
    let moved_c = notebarn_lib::db::pages::update_page(
        &db,
        &page_c.id,
        UpdatePageInput {
            title: None,
            parent_page_id: Some(String::new()), // Empty string represents None/root
            icon: None,
            cover_url: None,
            is_favorite: None,
            position: None,
            order_key: None,
            page_font: None,
            width: None,
            is_locked: None,
        },
    )
    .expect("Move C to root");
    assert_eq!(moved_c.parent_page_id, None);
}

#[test]
fn test_page_cascading_soft_delete_and_restore() {
    let (db, _dir, ws) = setup_test_db();

    let page1 = notebarn_lib::db::pages::create_page(
        &db,
        CreatePageInput {
            workspace_id: ws.id.clone(),
            parent_page_id: None,
            title: "Parent".to_string(),
            icon: None,
            cover_url: None,
            position: None,
            order_key: None,
            page_font: None,
            width: None,
            is_locked: None,
        },
    )
    .expect("Create 1");

    let page2 = notebarn_lib::db::pages::create_page(
        &db,
        CreatePageInput {
            workspace_id: ws.id.clone(),
            parent_page_id: Some(page1.id.clone()),
            title: "Child".to_string(),
            icon: None,
            cover_url: None,
            position: None,
            order_key: None,
            page_font: None,
            width: None,
            is_locked: None,
        },
    )
    .expect("Create 2");

    let _page3 = notebarn_lib::db::pages::create_page(
        &db,
        CreatePageInput {
            workspace_id: ws.id.clone(),
            parent_page_id: Some(page2.id.clone()),
            title: "Grandchild".to_string(),
            icon: None,
            cover_url: None,
            position: None,
            order_key: None,
            page_font: None,
            width: None,
            is_locked: None,
        },
    )
    .expect("Create 3");

    // Cascading soft-delete page1
    notebarn_lib::db::pages::delete_page(&db, &page1.id).expect("Delete parent");

    // Active pages must be 0
    let active = notebarn_lib::db::pages::list_pages(&db, &ws.id).expect("List active");
    assert_eq!(active.len(), 0);

    // Trash must contain all 3 pages
    let trash = notebarn_lib::db::pages::list_trash(&db, &ws.id).expect("List trash");
    assert_eq!(trash.len(), 3);

    // Cascading restore
    let restored1 = notebarn_lib::db::pages::restore_page(&db, &page1.id).expect("Restore parent");
    assert!(restored1.deleted_at.is_none());

    let active_after = notebarn_lib::db::pages::list_pages(&db, &ws.id).expect("List active after");
    assert_eq!(active_after.len(), 3);

    // Test orphaned child restore: if parent is trashed, restoring child re-parents to root
    notebarn_lib::db::pages::delete_page(&db, &page1.id).expect("Delete parent again");

    // Restore child page2 directly while page1 remains trashed
    let restored2 = notebarn_lib::db::pages::restore_page(&db, &page2.id).expect("Restore child");
    assert_eq!(
        restored2.parent_page_id, None,
        "Orphaned child must be re-parented to root"
    );

    let active_partial = notebarn_lib::db::pages::list_pages(&db, &ws.id).expect("List active");
    assert_eq!(
        active_partial.len(),
        2,
        "Page 2 and Page 3 should be active"
    );
}

#[test]
fn test_yjs_binary_persistence_and_compaction() {
    let (db, _dir, ws) = setup_test_db();

    let page = notebarn_lib::db::pages::create_page(
        &db,
        CreatePageInput {
            workspace_id: ws.id.clone(),
            parent_page_id: None,
            title: "Yjs CRDT Document".to_string(),
            icon: None,
            cover_url: None,
            position: None,
            order_key: None,
            page_font: None,
            width: None,
            is_locked: None,
        },
    )
    .expect("Create page");

    // 1. Initial doc is empty
    let initial_doc = notebarn_lib::db::pages::get_page_yjs_doc(&db, &page.id).expect("Get doc");
    assert!(initial_doc.snapshot.is_none());
    assert_eq!(initial_doc.updates.len(), 0);

    // 2. Save incremental Yjs update with plain text extraction
    let delta1 = vec![0x00, 0x01, 0x02, 0x03];
    notebarn_lib::db::pages::save_page_yjs_update(
        &db,
        SavePageYjsUpdateInput {
            workspace_id: ws.id.clone(),
            page_id: page.id.clone(),
            update_binary: delta1.clone(),
            plain_text: Some("Surface codes enable topological quantum memory.".to_string()),
        },
    )
    .expect("Save update 1");

    let delta2 = vec![0x04, 0x05, 0x06];
    notebarn_lib::db::pages::save_page_yjs_update(
        &db,
        SavePageYjsUpdateInput {
            workspace_id: ws.id.clone(),
            page_id: page.id.clone(),
            update_binary: delta2.clone(),
            plain_text: Some(
                "Surface codes enable topological quantum memory with 1% threshold.".to_string(),
            ),
        },
    )
    .expect("Save update 2");

    // Verify updates returned in order
    let doc_with_updates =
        notebarn_lib::db::pages::get_page_yjs_doc(&db, &page.id).expect("Get doc");
    assert_eq!(doc_with_updates.updates.len(), 2);
    assert_eq!(doc_with_updates.updates[0], delta1);
    assert_eq!(doc_with_updates.updates[1], delta2);

    // Verify FTS search over extracted plain text
    db.with_reader(|conn| {
        let count: i64 = conn
            .query_row(
                "SELECT count(*) FROM page_fts WHERE page_fts MATCH 'topological';",
                [],
                |r| r.get(0),
            )
            .expect("FTS search");
        assert_eq!(count, 1);
        Ok(())
    })
    .expect("Check FTS");

    // 3. Compact incremental updates into a full snapshot
    let full_doc = vec![0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06];
    notebarn_lib::db::pages::compact_page_yjs_updates(
        &db,
        CompactPageYjsUpdatesInput {
            workspace_id: ws.id.clone(),
            page_id: page.id.clone(),
            doc_binary: full_doc.clone(),
            state_vector: Some(vec![0xAA, 0xBB]),
            plain_text: Some("Final compacted document plain text.".to_string()),
        },
    )
    .expect("Compact updates");

    // After compaction: snapshot exists, updates list is empty
    let compacted_doc =
        notebarn_lib::db::pages::get_page_yjs_doc(&db, &page.id).expect("Get doc after compaction");
    assert_eq!(compacted_doc.snapshot, Some(full_doc));
    assert_eq!(compacted_doc.updates.len(), 0);
}

#[test]
fn test_page_version_history_and_restore() {
    let (db, _dir, ws) = setup_test_db();

    let page = notebarn_lib::db::pages::create_page(
        &db,
        CreatePageInput {
            workspace_id: ws.id.clone(),
            parent_page_id: None,
            title: "Draft 1".to_string(),
            icon: None,
            cover_url: None,
            position: None,
            order_key: None,
            page_font: None,
            width: None,
            is_locked: None,
        },
    )
    .expect("Create page");

    let v1_doc = vec![0x01, 0x02, 0x03];
    let v1 = notebarn_lib::db::pages::create_page_version(
        &db,
        CreatePageVersionInput {
            workspace_id: ws.id.clone(),
            page_id: page.id.clone(),
            title: "Draft 1".to_string(),
            doc_binary: v1_doc.clone(),
            word_count: Some(150),
            snapshot_reason: Some("manual".to_string()),
        },
    )
    .expect("Create v1");

    let v2_doc = vec![0x01, 0x02, 0x03, 0x04, 0x05];
    let v2 = notebarn_lib::db::pages::create_page_version(
        &db,
        CreatePageVersionInput {
            workspace_id: ws.id.clone(),
            page_id: page.id.clone(),
            title: "Draft 2".to_string(),
            doc_binary: v2_doc.clone(),
            word_count: Some(300),
            snapshot_reason: Some("auto".to_string()),
        },
    )
    .expect("Create v2");

    // List versions
    let versions =
        notebarn_lib::db::pages::list_page_versions(&db, &page.id).expect("List versions");
    assert_eq!(versions.len(), 2);
    assert_eq!(versions[0].id, v2.id);
    assert_eq!(versions[1].id, v1.id);

    // Restore v1 non-destructively
    let restored_page =
        notebarn_lib::db::pages::restore_page_version(&db, &v1.id).expect("Restore v1");
    assert_eq!(restored_page.title, "Draft 1");

    let doc_after_restore =
        notebarn_lib::db::pages::get_page_yjs_doc(&db, &page.id).expect("Get doc after restore");
    assert_eq!(doc_after_restore.snapshot, Some(v1_doc));

    // Test retention policy (keep last 50 versions per page)
    for i in 3..=55 {
        notebarn_lib::db::pages::create_page_version(
            &db,
            CreatePageVersionInput {
                workspace_id: ws.id.clone(),
                page_id: page.id.clone(),
                title: format!("Draft {i}"),
                doc_binary: vec![i as u8],
                word_count: Some(i * 10),
                snapshot_reason: Some("auto".to_string()),
            },
        )
        .expect("Create version loop");
    }

    let capped_versions =
        notebarn_lib::db::pages::list_page_versions(&db, &page.id).expect("List capped");
    assert_eq!(
        capped_versions.len(),
        50,
        "Version history must be capped at 50 records per page"
    );
}

#[test]
fn test_page_deep_duplication_and_templates() {
    let (db, _dir, ws) = setup_test_db();

    // 1. Create page with child and Yjs snapshot
    let parent = notebarn_lib::db::pages::create_page(
        &db,
        CreatePageInput {
            workspace_id: ws.id.clone(),
            parent_page_id: None,
            title: "Original Parent".to_string(),
            icon: Some("📘".to_string()),
            cover_url: None,
            position: None,
            order_key: Some("a0".to_string()),
            page_font: Some("serif".to_string()),
            width: Some("wide".to_string()),
            is_locked: Some(false),
        },
    )
    .expect("Create parent");

    let _child = notebarn_lib::db::pages::create_page(
        &db,
        CreatePageInput {
            workspace_id: ws.id.clone(),
            parent_page_id: Some(parent.id.clone()),
            title: "Original Child".to_string(),
            icon: None,
            cover_url: None,
            position: None,
            order_key: Some("b0".to_string()),
            page_font: None,
            width: None,
            is_locked: None,
        },
    )
    .expect("Create child");

    // Save Yjs content on parent
    notebarn_lib::db::pages::compact_page_yjs_updates(
        &db,
        CompactPageYjsUpdatesInput {
            workspace_id: ws.id.clone(),
            page_id: parent.id.clone(),
            doc_binary: vec![0x10, 0x20, 0x30],
            state_vector: None,
            plain_text: Some("Parent content".to_string()),
        },
    )
    .expect("Save parent doc");

    // 2. Duplicate parent
    let duplicated =
        notebarn_lib::db::pages::duplicate_page(&db, &parent.id, None).expect("Duplicate");
    assert_eq!(duplicated.title, "Original Parent (Copy)");
    assert_eq!(duplicated.icon, Some("📘".to_string()));
    assert_eq!(duplicated.page_font, "serif");
    assert_eq!(duplicated.width, "wide");

    // Verify duplicated parent has duplicated Yjs doc
    let dup_doc =
        notebarn_lib::db::pages::get_page_yjs_doc(&db, &duplicated.id).expect("Get dup doc");
    assert_eq!(dup_doc.snapshot, Some(vec![0x10, 0x20, 0x30]));

    // Verify child was also duplicated under the new parent
    let all_pages = notebarn_lib::db::pages::list_pages(&db, &ws.id).expect("List pages");
    let dup_children: Vec<_> = all_pages
        .iter()
        .filter(|p| p.parent_page_id.as_deref() == Some(&duplicated.id))
        .collect();
    assert_eq!(dup_children.len(), 1);
    assert_eq!(dup_children[0].title, "Original Child (Copy)");

    // 3. Test template creation
    let lit_page = notebarn_lib::db::pages::create_page_from_template(
        &db,
        CreatePageFromTemplateInput {
            workspace_id: ws.id.clone(),
            parent_page_id: None,
            template_name: "literature_note".to_string(),
            title: None,
        },
    )
    .expect("Create from template");

    assert_eq!(lit_page.title, "Literature Review Note");
    assert_eq!(lit_page.icon, Some("📚".to_string()));
    assert_eq!(lit_page.page_font, "serif");
    assert_eq!(lit_page.width, "wide");
}
