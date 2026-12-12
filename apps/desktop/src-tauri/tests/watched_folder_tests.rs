// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use notebarn_lib::db::references::create_item;
use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::models::{CreateItemInput, CreateWorkspaceInput, WatchedFolderConfig};
use notebarn_lib::reader::extractor::create_test_pdf_bytes;
use notebarn_lib::reader::watcher::{
    create_reference_from_unmatched, dismiss_unmatched_pdf, get_watched_folder_config,
    list_unmatched_pdfs, match_unmatched_pdf, save_watched_folder_config, scan_folder,
};
use tempfile::tempdir;

#[test]
fn test_watched_folder_config() {
    let tmp = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths.clone()).expect("init db");

    db.with_writer(|conn| {
        let default_config = get_watched_folder_config(conn).expect("get default");
        assert!(!default_config.enabled);
        assert!(default_config.folders.is_empty());

        let new_config = WatchedFolderConfig {
            folders: vec!["C:/Papers".to_string(), "C:/Downloads".to_string()],
            enabled: true,
        };
        save_watched_folder_config(conn, &new_config).expect("save config");

        let saved = get_watched_folder_config(conn).expect("get saved");
        assert!(saved.enabled);
        assert_eq!(saved.folders.len(), 2);
        assert_eq!(saved.folders[0], "C:/Papers");
        Ok(())
    })
    .expect("writer");
}

#[test]
fn test_folder_scanning_deduplication_automatch_and_review_inbox() {
    let tmp = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths.clone()).expect("init db");

    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Watched Workspace".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("create workspace");

    // 1. Create an existing reference in DB with DOI 10.1016/j.cell.2021.05.001
    let _existing_ref = create_item(
        &db,
        CreateItemInput {
            workspace_id: ws.id.clone(),
            item_type: "journalArticle".to_string(),
            title: "Cellular Automata in Morphogenesis".to_string(),
            doi: Some("10.1016/j.cell.2021.05.001".to_string()),
            abstract_text: None,
            publication_title: Some("Cell".to_string()),
            date: Some("2021".to_string()),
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
            creators: None,
            collection_ids: None,
            tags: None,
            status: None,
        },
    )
    .expect("create existing ref");

    // 2. Prepare watched folder with two PDFs:
    // PDF A has matching DOI -> should auto-match to existing_ref
    // PDF B has no matching DOI -> should land in unmatched review inbox
    let watch_dir = tmp.path().join("watched_drop");
    std::fs::create_dir_all(&watch_dir).expect("create watch dir");

    let pdf_a_bytes = create_test_pdf_bytes(
        "Cellular Automata in Morphogenesis",
        &["doi: 10.1016/j.cell.2021.05.001\nPublished in Cell 2021."],
    )
    .expect("pdf a");
    std::fs::write(watch_dir.join("paper_matching.pdf"), &pdf_a_bytes).expect("write a");

    let pdf_b_bytes = create_test_pdf_bytes(
        "Unknown Field Report on Agronomy",
        &["Field trial observations without registered DOI numbers."],
    )
    .expect("pdf b");
    std::fs::write(watch_dir.join("paper_unmatched.pdf"), &pdf_b_bytes).expect("write b");

    // 3. Scan watched folder
    let summary1 = db
        .with_writer(|conn| scan_folder(conn, &paths.library_dir, &ws.id, &watch_dir))
        .expect("scan folder 1");

    assert_eq!(summary1.discovered, 2);
    assert_eq!(summary1.matched, 1, "PDF A should auto-match existing ref");
    assert_eq!(summary1.unmatched, 1, "PDF B should go to review inbox");
    assert_eq!(summary1.duplicates, 0);

    // 4. Repeated scan on the same folder: deduplication must skip already imported files
    let summary2 = db
        .with_writer(|conn| scan_folder(conn, &paths.library_dir, &ws.id, &watch_dir))
        .expect("scan folder 2");

    assert_eq!(summary2.discovered, 2);
    assert_eq!(summary2.matched, 0);
    assert_eq!(summary2.unmatched, 0);
    assert_eq!(
        summary2.duplicates, 2,
        "Both files should be deduped on rescanning"
    );

    // 5. Review Inbox: verify unmatched PDF is listed
    let inbox = db
        .with_reader(|conn| list_unmatched_pdfs(conn, &ws.id))
        .expect("list unmatched");

    assert_eq!(inbox.len(), 1);
    assert_eq!(inbox[0].filename, "paper_unmatched.pdf");
    assert_eq!(inbox[0].status, "pending");

    // 6. Review Inbox action: create reference from unmatched PDF
    let new_item = db
        .with_writer(|conn| create_reference_from_unmatched(conn, &inbox[0].id))
        .expect("create from unmatched");

    assert!(new_item.title.contains("Unknown Field Report on Agronomy"));

    // Inbox should now be empty (status marked as 'matched')
    let inbox_after = db
        .with_reader(|conn| list_unmatched_pdfs(conn, &ws.id))
        .expect("list unmatched after");
    assert_eq!(inbox_after.len(), 0);
}

#[test]
fn test_unmatched_manual_match_and_dismiss() {
    let tmp = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths.clone()).expect("init db");

    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Match Dismiss Workspace".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("create workspace");

    let target_ref = create_item(
        &db,
        CreateItemInput {
            workspace_id: ws.id.clone(),
            item_type: "book".to_string(),
            title: "Handbook of Computational Neuroscience".to_string(),
            doi: None,
            abstract_text: None,
            publication_title: None,
            date: Some("2020".to_string()),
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
            creators: None,
            collection_ids: None,
            tags: None,
            status: None,
        },
    )
    .expect("create target ref");

    let watch_dir = tmp.path().join("drop2");
    std::fs::create_dir_all(&watch_dir).expect("create watch dir");

    let pdf_bytes1 =
        create_test_pdf_bytes("Neuroscience Notes", &["Chapter draft 1"]).expect("pdf 1");
    std::fs::write(watch_dir.join("neuro_notes.pdf"), &pdf_bytes1).expect("write 1");

    let pdf_bytes2 = create_test_pdf_bytes("Discarded Memo", &["To be dismissed"]).expect("pdf 2");
    std::fs::write(watch_dir.join("discarded.pdf"), &pdf_bytes2).expect("write 2");

    let summary = db
        .with_writer(|conn| scan_folder(conn, &paths.library_dir, &ws.id, &watch_dir))
        .expect("scan");
    assert_eq!(summary.unmatched, 2);

    let inbox = db
        .with_reader(|conn| list_unmatched_pdfs(conn, &ws.id))
        .expect("list");
    assert_eq!(inbox.len(), 2);

    let neuro_unmatched = inbox
        .iter()
        .find(|u| u.filename == "neuro_notes.pdf")
        .unwrap();
    let discard_unmatched = inbox
        .iter()
        .find(|u| u.filename == "discarded.pdf")
        .unwrap();

    // 1. Manually match neuro_notes to target_ref
    let att = db
        .with_writer(|conn| {
            match_unmatched_pdf(conn, &neuro_unmatched.id, &target_ref.reference.id)
        })
        .expect("match");
    assert_eq!(att.reference_id, Some(target_ref.reference.id.clone()));

    // 2. Dismiss discarded.pdf
    db.with_writer(|conn| dismiss_unmatched_pdf(conn, &discard_unmatched.id))
        .expect("dismiss");

    // Inbox should now be empty
    let inbox_end = db
        .with_reader(|conn| list_unmatched_pdfs(conn, &ws.id))
        .expect("list end");
    assert_eq!(inbox_end.len(), 0);
}
