// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use notebarn_lib::db::{self, Db};
use notebarn_lib::models::{
    AddAttachmentInput, AddCreatorInput, AddNoteInput, CreateItemInput, CreateWorkspaceInput,
    DismissDuplicateInput, MergeFieldChoices, MergeReferencesInput,
};
use tempfile::tempdir;

fn setup_test_db() -> (Db, tempfile::TempDir) {
    let dir = tempdir().expect("Failed to create tempdir");
    let base_path = dir.path().to_path_buf();
    let paths = db::DbPaths::from_base_dir(base_path).expect("Failed to create paths");
    let (db, _) = Db::init(paths).expect("Failed to init database");
    (db, dir)
}

#[test]
fn test_identifier_and_fuzzy_duplicate_detection() {
    let (db, _dir) = setup_test_db();
    let ws = db::workspaces::create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Duplicate Test WS".to_string(),
            slug: None,
            description: None,
            icon: None,
        },
    )
    .expect("Failed to create workspace");

    // 1. Create two items with identical DOI
    let item1 = db::references::create_item(
        &db,
        CreateItemInput {
            workspace_id: ws.id.clone(),
            item_type: "journalArticle".to_string(),
            title: "Attention Is All You Need".to_string(),
            doi: Some("10.1145/1234567".to_string()),
            creators: Some(vec![AddCreatorInput {
                creator_type: "author".to_string(),
                first_name: Some("Ashish".to_string()),
                last_name: Some("Vaswani".to_string()),
                literal_name: None,
                orcid: None,
                position: Some(0),
            }]),
            date: Some("2017".to_string()),
            abstract_text: None,
            publication_title: Some("NeurIPS".to_string()),
            volume: None,
            issue: None,
            pages: None,
            publisher: None,
            language: None,
            isbn: None,
            arxiv_id: None,
            pmid: None,
            url: None,
            citation_key: None,
            extra_fields: None,
            status: None,
            collection_ids: None,
            tags: None,
        },
    )
    .expect("Failed to create item 1");

    let item2 = db::references::create_item(
        &db,
        CreateItemInput {
            workspace_id: ws.id.clone(),
            item_type: "journalArticle".to_string(),
            title: "Attention is all you need (Preprint)".to_string(),
            doi: Some("10.1145/1234567".to_string()), // Exact same DOI
            creators: Some(vec![AddCreatorInput {
                creator_type: "author".to_string(),
                first_name: Some("A.".to_string()),
                last_name: Some("Vaswani".to_string()),
                literal_name: None,
                orcid: None,
                position: Some(0),
            }]),
            date: Some("2017".to_string()),
            abstract_text: None,
            publication_title: None,
            volume: None,
            issue: None,
            pages: None,
            publisher: None,
            language: None,
            isbn: None,
            arxiv_id: None,
            pmid: None,
            url: None,
            citation_key: None,
            extra_fields: None,
            status: None,
            collection_ids: None,
            tags: None,
        },
    )
    .expect("Failed to create item 2");

    // 2. Create two items with fuzzy title + author + year (no DOI)
    let item3 = db::references::create_item(
        &db,
        CreateItemInput {
            workspace_id: ws.id.clone(),
            item_type: "book".to_string(),
            title: "Deep Learning with Python, Second Edition".to_string(),
            doi: None,
            creators: Some(vec![AddCreatorInput {
                creator_type: "author".to_string(),
                first_name: Some("Francois".to_string()),
                last_name: Some("Chollet".to_string()),
                literal_name: None,
                orcid: None,
                position: Some(0),
            }]),
            date: Some("2021".to_string()),
            abstract_text: None,
            publication_title: None,
            volume: None,
            issue: None,
            pages: None,
            publisher: Some("Manning".to_string()),
            language: None,
            isbn: None,
            arxiv_id: None,
            pmid: None,
            url: None,
            citation_key: None,
            extra_fields: None,
            status: None,
            collection_ids: None,
            tags: None,
        },
    )
    .expect("Failed to create item 3");

    let item4 = db::references::create_item(
        &db,
        CreateItemInput {
            workspace_id: ws.id.clone(),
            item_type: "book".to_string(),
            title: "Deep Learning with Python, 2nd Edition".to_string(),
            doi: None,
            creators: Some(vec![AddCreatorInput {
                creator_type: "author".to_string(),
                first_name: Some("F.".to_string()),
                last_name: Some("Chollet".to_string()),
                literal_name: None,
                orcid: None,
                position: Some(0),
            }]),
            date: Some("2021".to_string()),
            abstract_text: None,
            publication_title: None,
            volume: None,
            issue: None,
            pages: None,
            publisher: None,
            language: None,
            isbn: None,
            arxiv_id: None,
            pmid: None,
            url: None,
            citation_key: None,
            extra_fields: None,
            status: None,
            collection_ids: None,
            tags: None,
        },
    )
    .expect("Failed to create item 4");

    // Run duplicate detection
    let dups = db::duplicates::detect_duplicates(&db, &ws.id, Some(0.70))
        .expect("Failed to detect duplicates");

    assert!(!dups.is_empty(), "Should detect at least 1 duplicate group");

    // Verify DOI match group
    let doi_group = dups
        .iter()
        .find(|g| g.items.iter().any(|it| it.id == item1.reference.id))
        .expect("Should find DOI duplicate group");
    assert_eq!(doi_group.confidence, 1.0);
    assert_eq!(doi_group.match_type, "identifier");
    assert!(doi_group.items.iter().any(|it| it.id == item2.reference.id));

    // Verify Fuzzy title match group
    let fuzzy_group = dups
        .iter()
        .find(|g| g.items.iter().any(|it| it.id == item3.reference.id))
        .expect("Should find fuzzy duplicate group");
    assert!(
        fuzzy_group.confidence >= 0.85,
        "Fuzzy confidence should be >= 0.85, got {}",
        fuzzy_group.confidence
    );
    assert!(fuzzy_group
        .items
        .iter()
        .any(|it| it.id == item4.reference.id));

    // Test Dismissal ("Not a duplicate")
    db::duplicates::dismiss_duplicate(
        &db,
        DismissDuplicateInput {
            workspace_id: ws.id.clone(),
            reference_a_id: item3.reference.id.clone(),
            reference_b_id: item4.reference.id.clone(),
        },
    )
    .expect("Failed to dismiss duplicate");

    let dismissals =
        db::duplicates::list_duplicate_dismissals(&db, &ws.id).expect("Failed to list dismissals");
    assert_eq!(dismissals.len(), 1);

    // Re-run duplicate detection; item3 and item4 should no longer be returned!
    let dups_after = db::duplicates::detect_duplicates(&db, &ws.id, Some(0.70))
        .expect("Failed to detect duplicates after dismissal");
    assert!(
        !dups_after
            .iter()
            .any(|g| g.items.iter().any(|it| it.id == item3.reference.id)),
        "Dismissed items should not be returned as duplicates"
    );
}

#[test]
fn test_merge_references_and_undo() {
    let (db, _dir) = setup_test_db();
    let ws = db::workspaces::create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Merge Test WS".to_string(),
            slug: None,
            description: None,
            icon: None,
        },
    )
    .expect("Failed to create workspace");

    // Create item A (primary)
    let item_a = db::references::create_item(
        &db,
        CreateItemInput {
            workspace_id: ws.id.clone(),
            item_type: "journalArticle".to_string(),
            title: "Original Primary Paper Title".to_string(),
            doi: Some("10.1000/182".to_string()),
            creators: None,
            date: Some("2020".to_string()),
            abstract_text: Some("Primary abstract".to_string()),
            publication_title: Some("Nature".to_string()),
            volume: None,
            issue: None,
            pages: None,
            publisher: None,
            language: None,
            isbn: None,
            arxiv_id: None,
            pmid: None,
            url: None,
            citation_key: None,
            extra_fields: None,
            status: None,
            collection_ids: None,
            tags: None,
        },
    )
    .expect("Failed to create item A");

    // Create item B (secondary to be merged) with attachment and note
    let item_b = db::references::create_item(
        &db,
        CreateItemInput {
            workspace_id: ws.id.clone(),
            item_type: "journalArticle".to_string(),
            title: "Duplicate Paper Title with Better Abstract".to_string(),
            doi: Some("10.1000/182".to_string()),
            creators: None,
            date: Some("2020-05".to_string()),
            abstract_text: Some("Richer secondary abstract with extra details".to_string()),
            publication_title: None,
            volume: Some("42".to_string()),
            issue: Some("3".to_string()),
            pages: Some("100-110".to_string()),
            publisher: Some("Springer".to_string()),
            language: Some("en".to_string()),
            isbn: None,
            arxiv_id: None,
            pmid: None,
            url: Some("https://example.com/paper".to_string()),
            citation_key: None,
            extra_fields: None,
            status: None,
            collection_ids: None,
            tags: None,
        },
    )
    .expect("Failed to create item B");

    // Add attachment to item B
    let att_b = db::references::add_attachment(
        &db,
        AddAttachmentInput {
            workspace_id: ws.id.clone(),
            reference_id: item_b.reference.id.clone(),
            filename: "paper.pdf".to_string(),
            mime_type: "application/pdf".to_string(),
            file_size: 1024,
            path: Some("/test/paper.pdf".to_string()),
            attachment_type: Some("pdf".to_string()),
        },
    )
    .expect("Failed to add attachment to item B");

    // Add note to item B
    let note_b = db::references::add_note(
        &db,
        AddNoteInput {
            workspace_id: ws.id.clone(),
            reference_id: item_b.reference.id.clone(),
            title: Some("Reading notes".to_string()),
            content: "Crucial finding on page 4".to_string(),
        },
    )
    .expect("Failed to add note to item B");

    // Perform Merge: Choose richer abstract and volume from item B, keep title from item A
    let merge_res = db::duplicates::merge_references(
        &db,
        MergeReferencesInput {
            workspace_id: ws.id.clone(),
            primary_reference_id: item_a.reference.id.clone(),
            secondary_reference_id: item_b.reference.id.clone(),
            field_choices: MergeFieldChoices {
                title: Some("Original Primary Paper Title".to_string()),
                abstract_text: Some("Richer secondary abstract with extra details".to_string()),
                volume: Some("42".to_string()),
                issue: Some("3".to_string()),
                pages: Some("100-110".to_string()),
                publisher: Some("Springer".to_string()),
                ..Default::default()
            },
        },
    )
    .expect("Failed to merge references");

    // Verify primary item has merged fields
    let updated_primary = merge_res.primary_item;
    assert_eq!(
        updated_primary.reference.abstract_text.as_deref(),
        Some("Richer secondary abstract with extra details")
    );
    assert_eq!(updated_primary.reference.volume.as_deref(), Some("42"));
    assert_eq!(
        updated_primary.reference.publisher.as_deref(),
        Some("Springer")
    );

    // Verify attachment and note were re-parented to primary
    assert!(
        updated_primary.attachments.iter().any(|a| a.id == att_b.id),
        "Primary should now own secondary's attachment"
    );
    assert!(
        updated_primary.notes.iter().any(|n| n.id == note_b.id),
        "Primary should now own secondary's note"
    );

    // Verify secondary item is soft-deleted
    assert!(db::references::get_item(&db, &item_b.reference.id).is_err());

    // Verify merge log recorded
    let logs = db::duplicates::list_merge_logs(&db, &ws.id).expect("Failed to list merge logs");
    assert_eq!(logs.len(), 1);
    assert_eq!(logs[0].id, merge_res.merge_log_id);

    // Test Undo Merge
    let undo_res = db::duplicates::undo_merge(&db, &ws.id, &merge_res.merge_log_id)
        .expect("Failed to undo merge");
    assert_eq!(undo_res.reference.id, item_a.reference.id);

    // Secondary item should be restored
    let restored_b = db::references::get_item(&db, &item_b.reference.id)
        .expect("Secondary item should be restored after undo");
    assert_eq!(restored_b.reference.id, item_b.reference.id);

    // Secondary attachment should be back on secondary item
    assert!(
        restored_b.attachments.iter().any(|a| a.id == att_b.id),
        "Attachment should be back on restored secondary item"
    );

    // Merge log should be cleared
    let logs_after =
        db::duplicates::list_merge_logs(&db, &ws.id).expect("Failed to list merge logs");
    assert!(logs_after.is_empty(), "Merge log should be cleared on undo");
}
