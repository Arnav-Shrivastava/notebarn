// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::filestore::{
    attach_file, check_attachment_status, compute_file_sha256, compute_sha256, relink_attachment,
    resolve_attachment_disk_path, store_file,
};
use notebarn_lib::models::CreateWorkspaceInput;
use tempfile::tempdir;

#[test]
fn test_compute_sha256_and_deduplication() {
    let tmp = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths.clone()).expect("init db");

    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Test Workspace".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("create workspace");

    let content_a = b"%PDF-1.4 test monograph content a";
    let sha256_a = compute_sha256(content_a);

    let file_a1 = tmp.path().join("source1.pdf");
    std::fs::write(&file_a1, content_a).expect("write a1");

    let file_a2 = tmp.path().join("source2.pdf");
    std::fs::write(&file_a2, content_a).expect("write a2");

    // Compute file sha256
    let (hash1, size1) = compute_file_sha256(&file_a1).expect("hash1");
    assert_eq!(hash1, sha256_a);
    assert_eq!(size1, content_a.len() as u64);

    db.with_writer(|conn| {
        // Store first file
        let (blob1, dest1, is_dup1) =
            store_file(&paths.library_dir, conn, &ws.id, &file_a1).expect("store1");
        assert_eq!(blob1.sha256, sha256_a);
        assert!(!is_dup1);
        assert!(dest1.exists());

        // Store second file with identical content -> should deduplicate
        let (blob2, dest2, is_dup2) =
            store_file(&paths.library_dir, conn, &ws.id, &file_a2).expect("store2");
        assert_eq!(blob2.id, blob1.id);
        assert_eq!(blob2.sha256, blob1.sha256);
        assert!(is_dup2);
        assert_eq!(dest1, dest2);

        // Verify original files were NOT modified
        assert_eq!(std::fs::read(&file_a1).expect("read a1"), content_a);
        assert_eq!(std::fs::read(&file_a2).expect("read a2"), content_a);
        Ok(())
    })
    .expect("writer");
}

#[test]
fn test_link_vs_copy_and_relink() {
    let tmp = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths.clone()).expect("init db");

    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Test Workspace 2".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("create workspace");

    let sample_pdf_bytes = b"%PDF-1.4 sample content for link vs copy";
    let sample_file = tmp.path().join("paper.pdf");
    std::fs::write(&sample_file, sample_pdf_bytes).expect("write sample");

    db.with_writer(|conn| {
        // 1. Copy mode: file copied to content store
        let copied_att = attach_file(conn, &paths.library_dir, &ws.id, None, &sample_file, "copy")
            .expect("attach copy");

        assert_eq!(copied_att.source, "copied");
        assert!(copied_att.blob_id.is_some());
        let disk_path =
            resolve_attachment_disk_path(&paths.library_dir, conn, &copied_att.id).expect("path");
        assert!(disk_path.exists());

        let status_copied =
            check_attachment_status(conn, &paths.library_dir, &copied_att.id).expect("status");
        assert!(status_copied.exists_on_disk);
        assert!(!status_copied.is_missing);

        // 2. Link mode: file referenced in external place
        let external_file = tmp.path().join("external_paper.pdf");
        std::fs::write(&external_file, b"%PDF-1.4 external paper").expect("write external");

        let linked_att = attach_file(
            conn,
            &paths.library_dir,
            &ws.id,
            None,
            &external_file,
            "link",
        )
        .expect("attach link");

        assert_eq!(linked_att.source, "linked");
        assert_eq!(
            linked_att.path,
            Some(external_file.to_string_lossy().to_string())
        );

        let status_linked =
            check_attachment_status(conn, &paths.library_dir, &linked_att.id).expect("status");
        assert!(status_linked.exists_on_disk);
        assert!(!status_linked.is_missing);

        // 3. Relink flow: move external file, verify missing, then relink
        let moved_file = tmp.path().join("moved_paper.pdf");
        std::fs::rename(&external_file, &moved_file).expect("rename");

        let status_missing =
            check_attachment_status(conn, &paths.library_dir, &linked_att.id).expect("status");
        assert!(!status_missing.exists_on_disk);
        assert!(status_missing.is_missing);

        let status_relinked =
            relink_attachment(conn, &paths.library_dir, &linked_att.id, &moved_file)
                .expect("relink");
        assert!(status_relinked.exists_on_disk);
        assert!(!status_relinked.is_missing);
        assert_eq!(
            status_relinked.storage_path,
            Some(moved_file.to_string_lossy().to_string())
        );
        Ok(())
    })
    .expect("writer");
}
