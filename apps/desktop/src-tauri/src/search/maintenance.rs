// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::error::AppError;
use crate::models::{RebuildIndexReport, SearchIntegrityReport};
use rusqlite::{params, Connection};
use std::time::Instant;

pub fn check_search_index_integrity(
    conn: &Connection,
    workspace_id: &str,
) -> Result<SearchIntegrityReport, AppError> {
    let mut errors = Vec::new();

    // 1. Run FTS5 internal integrity checks
    for table in [
        "reference_fts",
        "annotation_fts",
        "pdf_page_fts",
        "page_fts",
        "note_fts",
    ] {
        let check_sql = format!("INSERT INTO {table}({table}) VALUES('integrity-check');");
        if let Err(e) = conn.execute_batch(&check_sql) {
            errors.push(format!("FTS5 integrity-check failed on {table}: {e}"));
        }
    }

    // 2. Count references vs reference_fts
    let ref_count: i64 = conn
        .query_row(
            "SELECT count(*) FROM reference WHERE workspace_id = ?1 AND deleted_at IS NULL;",
            params![workspace_id],
            |r| r.get(0),
        )
        .unwrap_or(0);

    let ref_fts_count: i64 = conn.query_row(
        "SELECT count(*) FROM reference_fts WHERE reference_id IN (SELECT id FROM reference WHERE workspace_id = ?1 AND deleted_at IS NULL);",
        params![workspace_id],
        |r| r.get(0),
    ).unwrap_or(0);

    if ref_count != ref_fts_count {
        errors.push(format!(
            "Reference FTS count mismatch: {ref_count} base items vs {ref_fts_count} indexed items"
        ));
    }

    // 3. Count PDF page text vs pdf_page_fts
    let pdf_count: i64 = conn.query_row(
        "SELECT count(*) FROM pdf_page_text p JOIN attachment a ON p.attachment_id = a.id WHERE a.workspace_id = ?1 AND a.deleted_at IS NULL;",
        params![workspace_id],
        |r| r.get(0),
    ).unwrap_or(0);

    let pdf_fts_count: i64 = conn.query_row(
        "SELECT count(*) FROM pdf_page_fts WHERE attachment_id IN (SELECT id FROM attachment WHERE workspace_id = ?1 AND deleted_at IS NULL);",
        params![workspace_id],
        |r| r.get(0),
    ).unwrap_or(0);

    if pdf_count != pdf_fts_count {
        errors.push(format!(
            "PDF page FTS count mismatch: {pdf_count} pages vs {pdf_fts_count} indexed pages"
        ));
    }

    // 4. Count annotations vs annotation_fts
    let ann_count: i64 = conn
        .query_row(
            "SELECT count(*) FROM annotation WHERE workspace_id = ?1 AND deleted_at IS NULL;",
            params![workspace_id],
            |r| r.get(0),
        )
        .unwrap_or(0);

    let ann_fts_count: i64 = conn.query_row(
        "SELECT count(*) FROM annotation_fts WHERE annotation_id IN (SELECT id FROM annotation WHERE workspace_id = ?1 AND deleted_at IS NULL);",
        params![workspace_id],
        |r| r.get(0),
    ).unwrap_or(0);

    if ann_count != ann_fts_count {
        errors.push(format!(
            "Annotation FTS count mismatch: {ann_count} annotations vs {ann_fts_count} indexed"
        ));
    }

    // 5. Count notes vs note_fts
    let note_count: i64 = conn
        .query_row(
            "SELECT count(*) FROM reference_note WHERE workspace_id = ?1 AND deleted_at IS NULL;",
            params![workspace_id],
            |r| r.get(0),
        )
        .unwrap_or(0);

    let note_fts_count: i64 = conn.query_row(
        "SELECT count(*) FROM note_fts WHERE reference_id IN (SELECT id FROM reference WHERE workspace_id = ?1 AND deleted_at IS NULL);",
        params![workspace_id],
        |r| r.get(0),
    ).unwrap_or(0);

    if note_count != note_fts_count {
        errors.push(format!(
            "Note FTS count mismatch: {note_count} notes vs {note_fts_count} indexed"
        ));
    }

    // 6. Count pages vs page_fts
    let page_count: i64 = conn
        .query_row(
            "SELECT count(*) FROM page WHERE workspace_id = ?1 AND deleted_at IS NULL;",
            params![workspace_id],
            |r| r.get(0),
        )
        .unwrap_or(0);

    let page_fts_count: i64 = conn.query_row(
        "SELECT count(*) FROM page_fts WHERE page_id IN (SELECT id FROM page WHERE workspace_id = ?1 AND deleted_at IS NULL);",
        params![workspace_id],
        |r| r.get(0),
    ).unwrap_or(0);

    if page_count != page_fts_count {
        errors.push(format!(
            "Page FTS count mismatch: {page_count} pages vs {page_fts_count} indexed"
        ));
    }

    let ok = errors.is_empty();

    Ok(SearchIntegrityReport {
        ok,
        reference_count: ref_fts_count,
        pdf_page_count: pdf_fts_count,
        annotation_count: ann_fts_count,
        note_count: note_fts_count,
        page_count: page_fts_count,
        errors,
        semantic_chunk_count: None,
    })
}

pub fn rebuild_search_index(
    conn: &mut Connection,
    workspace_id: &str,
) -> Result<RebuildIndexReport, AppError> {
    let start = Instant::now();
    let tx = conn.transaction()?;

    // 1. Rebuild reference_fts
    tx.execute(
        "DELETE FROM reference_fts WHERE reference_id IN (SELECT id FROM reference WHERE workspace_id = ?1);",
        params![workspace_id],
    )?;

    tx.execute(
        r#"
        INSERT INTO reference_fts(reference_id, title, creators, abstract, tags, notes)
        SELECT
            r.id,
            coalesce(r.title, ''),
            coalesce((SELECT group_concat(coalesce(nullif(c.last_name || ', ' || c.first_name, ', '), c.literal_name, ''), ' ') FROM creator c WHERE c.reference_id = r.id), ''),
            coalesce(r.abstract, ''),
            coalesce((SELECT group_concat(t.name, ' ') FROM reference_tag rt JOIN tag t ON rt.tag_id = t.id WHERE rt.reference_id = r.id), ''),
            coalesce((SELECT group_concat(rn.content, ' ') FROM reference_note rn WHERE rn.reference_id = r.id AND rn.deleted_at IS NULL), '')
        FROM reference r
        WHERE r.workspace_id = ?1 AND r.deleted_at IS NULL;
        "#,
        params![workspace_id],
    )?;

    // 2. Rebuild pdf_page_fts
    tx.execute(
        "DELETE FROM pdf_page_fts WHERE attachment_id IN (SELECT id FROM attachment WHERE workspace_id = ?1);",
        params![workspace_id],
    )?;

    tx.execute(
        r#"
        INSERT INTO pdf_page_fts(rowid, attachment_id, page_number, text)
        SELECT p.rowid, p.attachment_id, p.page_number, coalesce(p.text, '')
        FROM pdf_page_text p
        JOIN attachment a ON p.attachment_id = a.id
        WHERE a.workspace_id = ?1 AND a.deleted_at IS NULL;
        "#,
        params![workspace_id],
    )?;

    // 3. Rebuild annotation_fts
    tx.execute(
        "DELETE FROM annotation_fts WHERE annotation_id IN (SELECT id FROM annotation WHERE workspace_id = ?1);",
        params![workspace_id],
    )?;

    tx.execute(
        r#"
        INSERT INTO annotation_fts(rowid, annotation_id, text, comment)
        SELECT a.rowid, a.id, coalesce(a.text, ''), coalesce(a.comment, '')
        FROM annotation a
        WHERE a.workspace_id = ?1 AND a.deleted_at IS NULL;
        "#,
        params![workspace_id],
    )?;

    // 4. Rebuild note_fts
    tx.execute(
        "DELETE FROM note_fts WHERE reference_id IN (SELECT id FROM reference WHERE workspace_id = ?1);",
        params![workspace_id],
    )?;

    tx.execute(
        r#"
        INSERT INTO note_fts(rowid, note_id, reference_id, title, content)
        SELECT n.rowid, n.id, n.reference_id, coalesce(n.title, ''), coalesce(n.content, '')
        FROM reference_note n
        WHERE n.workspace_id = ?1 AND n.deleted_at IS NULL;
        "#,
        params![workspace_id],
    )?;

    // 5. Rebuild page_fts
    // A page's text is kept in this table as the editor saves it and exists nowhere else in
    // searchable form, so the rebuild keeps each page's text and rebuilds only the rest.
    let bodies: Vec<(String, String)> = {
        let mut statement = tx.prepare(
            "SELECT page_id, coalesce(body, '') FROM page_fts              WHERE page_id IN (SELECT id FROM page WHERE workspace_id = ?1)",
        )?;
        let rows = statement
            .query_map(params![workspace_id], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<Result<_, _>>()?;
        rows
    };
    tx.execute(
        "DELETE FROM page_fts WHERE page_id IN (SELECT id FROM page WHERE workspace_id = ?1);",
        params![workspace_id],
    )?;
    {
        let mut insert = tx.prepare(
            r#"
            INSERT INTO page_fts(rowid, page_id, title, body)
            SELECT p.rowid, p.id, coalesce(p.title, ''), ?2
            FROM page p
            WHERE p.id = ?1 AND p.deleted_at IS NULL;
            "#,
        )?;
        let kept: std::collections::HashMap<String, String> = bodies.into_iter().collect();
        let mut statement =
            tx.prepare("SELECT id FROM page WHERE workspace_id = ?1 AND deleted_at IS NULL")?;
        let ids: Vec<String> = statement
            .query_map(params![workspace_id], |r| r.get(0))?
            .collect::<Result<_, _>>()?;
        for id in ids {
            let body = kept.get(&id).map(String::as_str).unwrap_or("");
            insert.execute(params![id, body])?;
        }
    }

    let ref_indexed: i64 = tx.query_row(
        "SELECT count(*) FROM reference_fts WHERE reference_id IN (SELECT id FROM reference WHERE workspace_id = ?1 AND deleted_at IS NULL);",
        params![workspace_id],
        |r| r.get(0),
    ).unwrap_or(0);

    let pdf_indexed: i64 = tx.query_row(
        "SELECT count(*) FROM pdf_page_fts WHERE attachment_id IN (SELECT id FROM attachment WHERE workspace_id = ?1 AND deleted_at IS NULL);",
        params![workspace_id],
        |r| r.get(0),
    ).unwrap_or(0);

    let ann_indexed: i64 = tx.query_row(
        "SELECT count(*) FROM annotation_fts WHERE annotation_id IN (SELECT id FROM annotation WHERE workspace_id = ?1 AND deleted_at IS NULL);",
        params![workspace_id],
        |r| r.get(0),
    ).unwrap_or(0);

    let note_indexed: i64 = tx.query_row(
        "SELECT count(*) FROM note_fts WHERE reference_id IN (SELECT id FROM reference WHERE workspace_id = ?1 AND deleted_at IS NULL);",
        params![workspace_id],
        |r| r.get(0),
    ).unwrap_or(0);

    let page_indexed: i64 = tx.query_row(
        "SELECT count(*) FROM page_fts WHERE page_id IN (SELECT id FROM page WHERE workspace_id = ?1 AND deleted_at IS NULL);",
        params![workspace_id],
        |r| r.get(0),
    ).unwrap_or(0);

    tx.commit()?;

    let elapsed_ms = start.elapsed().as_secs_f64() * 1000.0;

    Ok(RebuildIndexReport {
        ok: true,
        references_indexed: ref_indexed,
        pdf_pages_indexed: pdf_indexed,
        annotations_indexed: ann_indexed,
        notes_indexed: note_indexed,
        pages_indexed: page_indexed,
        elapsed_ms,
        semantic_job_id: None,
    })
}
