// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use notebarn_lib::db::annotations::{
    create_annotation, delete_annotation, get_annotation, list_annotations, update_annotation,
};
use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::filestore::attach_file;
use notebarn_lib::models::{CreateAnnotationInput, CreateWorkspaceInput, UpdateAnnotationInput};
use notebarn_lib::reader::extractor::create_test_pdf_bytes;
use tempfile::tempdir;

#[test]
fn test_annotation_crud_and_fts5() {
    let tmp = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths.clone()).expect("init db");

    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Annotation Test Workspace".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("create workspace");

    let pdf_bytes = create_test_pdf_bytes(
        "Annotation Test Document",
        &["Page 1 text about distributed consensus protocols."],
    )
    .expect("generate test pdf");

    let pdf_path = tmp.path().join("consensus.pdf");
    std::fs::write(&pdf_path, &pdf_bytes).expect("write pdf");

    let att = db
        .with_writer(|conn| attach_file(conn, &paths.library_dir, &ws.id, None, &pdf_path, "copy"))
        .expect("attach file");

    // 1. Create highlight annotation
    let ann = create_annotation(
        &db,
        CreateAnnotationInput {
            workspace_id: ws.id.clone(),
            attachment_id: att.id.clone(),
            page_number: 1,
            annotation_type: "highlight".to_string(),
            text: Some("distributed consensus protocols".to_string()),
            comment: Some("Critical foundation for local-first sync".to_string()),
            color: Some("yellow".to_string()),
            position_data: Some(
                r#"{"normalizedRects":[{"x":0.1,"y":0.2,"width":0.4,"height":0.03}],"textAnchor":{"exact":"distributed consensus protocols","prefix":"text about ","suffix":"."}}"#.to_string(),
            ),
        },
    )
    .expect("create annotation");

    assert_eq!(ann.attachment_id, att.id);
    assert_eq!(ann.page_number, 1);
    assert_eq!(ann.annotation_type, "highlight");
    assert_eq!(ann.text.as_deref(), Some("distributed consensus protocols"));

    // 2. List annotations
    let list = list_annotations(&db, &att.id).expect("list annotations");
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].id, ann.id);

    // 3. Get annotation
    let fetched = get_annotation(&db, &ann.id).expect("get annotation");
    assert_eq!(fetched.id, ann.id);
    assert_eq!(
        fetched.comment.as_deref(),
        Some("Critical foundation for local-first sync")
    );

    // 4. Verify FTS5 search on annotation table
    db.with_reader(|conn| {
        let count: i64 = conn.query_row(
            "SELECT count(*) FROM annotation_fts WHERE annotation_fts MATCH 'consensus';",
            [],
            |r| r.get(0),
        )?;
        assert_eq!(count, 1, "FTS5 index should find 'consensus' in annotation");
        Ok(())
    })
    .expect("FTS query");

    // 5. Update annotation
    let updated = update_annotation(
        &db,
        &ann.id,
        UpdateAnnotationInput {
            comment: Some("Updated note: verified Byzantine fault tolerance".to_string()),
            color: Some("green".to_string()),
            position_data: None,
        },
    )
    .expect("update annotation");

    assert_eq!(updated.color.as_deref(), Some("green"));
    assert_eq!(
        updated.comment.as_deref(),
        Some("Updated note: verified Byzantine fault tolerance")
    );

    // Verify FTS5 updated
    db.with_reader(|conn| {
        let count: i64 = conn.query_row(
            "SELECT count(*) FROM annotation_fts WHERE annotation_fts MATCH 'Byzantine';",
            [],
            |r| r.get(0),
        )?;
        assert_eq!(
            count, 1,
            "FTS5 index should find 'Byzantine' in updated comment"
        );
        Ok(())
    })
    .expect("FTS query");

    // 6. Delete annotation
    delete_annotation(&db, &ann.id).expect("delete annotation");

    let list_after_delete = list_annotations(&db, &att.id).expect("list annotations");
    assert_eq!(list_after_delete.len(), 0);

    let get_res = get_annotation(&db, &ann.id);
    assert!(
        get_res.is_err(),
        "Deleted annotation should return NotFound"
    );
}
