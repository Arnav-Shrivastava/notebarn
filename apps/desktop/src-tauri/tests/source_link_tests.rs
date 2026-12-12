// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use notebarn_lib::db::annotations::{create_annotation, delete_annotation};
use notebarn_lib::db::cards::{
    create_card, delete_card, get_card, list_all_annotations, list_cards,
};
use notebarn_lib::db::references::create_item;
use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::filestore::attach_file;
use notebarn_lib::models::{
    CreateAnnotationInput, CreateHighlightCardInput, CreateItemInput, CreateWorkspaceInput,
};
use notebarn_lib::reader::extractor::create_test_pdf_bytes;
use tempfile::tempdir;

#[test]
fn test_source_link_integrity_and_missing_source_indicator() {
    let tmp = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths.clone()).expect("init db");

    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Source Link Test Workspace".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("create workspace");

    let item_detail = create_item(
        &db,
        CreateItemInput {
            workspace_id: ws.id.clone(),
            item_type: "journalArticle".to_string(),
            title: "Verifying Highlight-to-Thought Data Pipelines".to_string(),
            abstract_text: Some(
                "Study on persistent deep links between highlights and cards".to_string(),
            ),
            publication_title: Some("Journal of Local-First Systems".to_string()),
            date: Some("2026".to_string()),
            volume: None,
            issue: None,
            pages: Some("1-20".to_string()),
            publisher: None,
            language: Some("en".to_string()),
            doi: Some("10.1000/hl-test-2026".to_string()),
            isbn: None,
            arxiv_id: None,
            pmid: None,
            url: None,
            citation_key: Some("turner2026verifying".to_string()),
            extra_fields: None,
            status: Some("reading".to_string()),
            creators: None,
            collection_ids: None,
            tags: Some(vec!["integrity".to_string()]),
        },
    )
    .expect("create item");

    let item = item_detail.reference;

    let pdf_bytes = create_test_pdf_bytes(
        "Verifying Highlight-to-Thought Data Pipelines",
        &["Page 1: In offline-first systems, highlights must remain intact even when notes reorganize."],
    )
    .expect("generate test pdf");

    let pdf_path = tmp.path().join("source_link.pdf");
    std::fs::write(&pdf_path, &pdf_bytes).expect("write pdf");

    let att = db
        .with_writer(|conn| {
            attach_file(
                conn,
                &paths.library_dir,
                &ws.id,
                Some(&item.id),
                &pdf_path,
                "copy",
            )
        })
        .expect("attach file");

    // 1. Create a highlight annotation
    let ann = create_annotation(
        &db,
        CreateAnnotationInput {
            workspace_id: ws.id.clone(),
            attachment_id: att.id.clone(),
            page_number: 1,
            annotation_type: "highlight".to_string(),
            text: Some("highlights must remain intact".to_string()),
            comment: Some("Crucial offline guarantee".to_string()),
            color: Some("yellow".to_string()),
            position_data: Some(
                r#"{"normalizedRects":[{"x":0.2,"y":0.3,"width":0.5,"height":0.02}]}"#.to_string(),
            ),
        },
    )
    .expect("create annotation");

    // 2. Create card linked to {item id, page, annotation id}
    let card = create_card(
        &db,
        CreateHighlightCardInput {
            workspace_id: ws.id.clone(),
            reference_id: Some(item.id.clone()),
            attachment_id: Some(att.id.clone()),
            page_id: None,
            annotation_id: Some(ann.id.clone()),
            page_number: 1,
            quote: ann.text.clone().unwrap(),
            comment: ann.comment.clone(),
            color: ann.color.clone(),
            citation_chip: Some("@turner2026verifying".to_string()),
            tags: None,
        },
    )
    .expect("create card");

    assert_eq!(card.reference_id, Some(item.id.clone()));
    assert_eq!(card.annotation_id, Some(ann.id.clone()));
    assert_eq!(card.page_number, 1);
    assert!(
        !card.is_source_missing,
        "Source must NOT be missing initially"
    );

    // Query card via get_card
    let fetched = get_card(&db, &card.id).expect("get card");
    assert!(!fetched.is_source_missing);

    // Query via list_cards
    let cards = list_cards(&db, Some(&item.id), None).expect("list cards");
    assert_eq!(cards.len(), 1);
    assert!(!cards[0].is_source_missing);

    // Verify in library highlights view
    let all_anns = list_all_annotations(&db).expect("list all annotations");
    assert_eq!(all_anns.len(), 1);
    assert_eq!(all_anns[0].card_id, Some(card.id.clone()));
    assert_eq!(all_anns[0].reference_title, Some(item.title.clone()));

    // 3. Delete the highlight annotation (simulate user deleting highlight in reader)
    delete_annotation(&db, &ann.id).expect("delete annotation");

    // 4. Verify card STILL EXISTS and shows "source missing" state
    let card_after_deletion = get_card(&db, &card.id).expect("card must NOT be deleted");
    assert_eq!(card_after_deletion.id, card.id);
    assert_eq!(card_after_deletion.quote, "highlights must remain intact");
    assert!(
        card_after_deletion.is_source_missing,
        "Card must indicate source highlight is missing after annotation deletion"
    );

    let listed_after = list_cards(&db, Some(&item.id), None).expect("list cards after deletion");
    assert_eq!(listed_after.len(), 1);
    assert!(listed_after[0].is_source_missing);

    // 5. Deleting the card does soft-delete it
    delete_card(&db, &card.id).expect("delete card");
    let cards_after_card_del = list_cards(&db, Some(&item.id), None).expect("list cards");
    assert_eq!(cards_after_card_del.len(), 0);
}
