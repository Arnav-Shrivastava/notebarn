// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::error::AppError;
use crate::models::{MatchedBy, SearchResponse, SearchResultItem, SearchScope};
use crate::search::parser::ParsedSearchQuery;
use rusqlite::{params, Connection};
use std::time::Instant;

pub trait SearchProvider: Send + Sync {
    fn name(&self) -> &'static str;
    fn search(
        &self,
        conn: &Connection,
        workspace_id: &str,
        query: &ParsedSearchQuery,
        limit: usize,
        offset: usize,
    ) -> Result<SearchResponse, AppError>;
}

pub struct SqliteFtsSearchProvider;

impl Default for SqliteFtsSearchProvider {
    fn default() -> Self {
        Self::new()
    }
}

impl SqliteFtsSearchProvider {
    pub fn new() -> Self {
        Self
    }
}

impl SearchProvider for SqliteFtsSearchProvider {
    fn name(&self) -> &'static str {
        "sqlite_fts5"
    }

    fn search(
        &self,
        conn: &Connection,
        workspace_id: &str,
        query: &ParsedSearchQuery,
        limit: usize,
        offset: usize,
    ) -> Result<SearchResponse, AppError> {
        let start = Instant::now();
        let mut all_results: Vec<SearchResultItem> = Vec::new();
        let fts_expr = query.build_fts5_expression();

        // 1. Library Scope (References)
        if query.scopes.contains(&SearchScope::Library) {
            let ref_results = search_references(conn, workspace_id, query, fts_expr.as_deref())?;
            all_results.extend(ref_results);
        }

        // 2. PDF Text Scope
        if query.scopes.contains(&SearchScope::PdfText) {
            if let Some(expr) = &fts_expr {
                let pdf_results = search_pdf_pages(conn, workspace_id, expr)?;
                all_results.extend(pdf_results);
            }
        }

        // 3. Highlight Scope
        if query.scopes.contains(&SearchScope::Highlight) {
            if let Some(expr) = &fts_expr {
                let hl_results = search_highlights(conn, workspace_id, expr)?;
                all_results.extend(hl_results);
            }
        }

        // 4. Note Scope
        if query.scopes.contains(&SearchScope::Note) {
            if let Some(expr) = &fts_expr {
                let note_results = search_notes(conn, workspace_id, expr)?;
                all_results.extend(note_results);
            }
        }

        // 5. Page Scope
        if query.scopes.contains(&SearchScope::Page) {
            if let Some(expr) = &fts_expr {
                let page_results = search_pages(conn, workspace_id, expr)?;
                all_results.extend(page_results);
            }
        }

        // Sort combined results: lower score is better in FTS5 rank (most negative), tie-breaker is date/updated_at desc
        all_results.sort_by(|a, b| {
            a.score
                .partial_cmp(&b.score)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| b.date.cmp(&a.date))
        });

        let total_count = all_results.len();
        let paged_results = all_results.into_iter().skip(offset).take(limit).collect();

        let elapsed = start.elapsed().as_secs_f64() * 1000.0;

        Ok(SearchResponse {
            results: paged_results,
            total_count,
            execution_time_ms: elapsed,
        })
    }
}

/// The extra conditions a search's filters put on a paper (`r` is the reference), and the values
/// they bind, numbered from `first_index`. Used by the keyword search and by search by meaning, so
/// both apply the same filters.
pub(crate) fn reference_filters(
    query: &ParsedSearchQuery,
    first_index: usize,
) -> (String, Vec<Box<dyn rusqlite::ToSql>>) {
    let mut sql = String::new();
    let mut param_index = first_index;
    let mut dyn_params: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();

    if let Some(author) = &query.author {
        sql.push_str(&format!(
            " AND EXISTS (SELECT 1 FROM creator c WHERE c.reference_id = r.id AND (c.last_name LIKE ?{idx} OR c.literal_name LIKE ?{idx}))",
            idx = param_index
        ));
        dyn_params.push(Box::new(format!("%{}%", author)));
        param_index += 1;
    }

    if let Some(tag) = &query.tag {
        sql.push_str(&format!(
            " AND EXISTS (SELECT 1 FROM reference_tag rt JOIN tag t ON rt.tag_id = t.id WHERE rt.reference_id = r.id AND t.name LIKE ?{idx})",
            idx = param_index
        ));
        dyn_params.push(Box::new(format!("%{}%", tag)));
        param_index += 1;
    }

    if let Some(col_id) = &query.collection_id {
        sql.push_str(&format!(
            " AND EXISTS (SELECT 1 FROM collection_item ci WHERE ci.reference_id = r.id AND ci.collection_id = ?{idx})",
            idx = param_index
        ));
        dyn_params.push(Box::new(col_id.clone()));
        param_index += 1;
    }

    if let Some(item_type) = &query.item_type {
        sql.push_str(&format!(" AND r.item_type = ?{idx}", idx = param_index));
        dyn_params.push(Box::new(item_type.clone()));
        param_index += 1;
    }

    if let Some(status) = &query.status {
        sql.push_str(&format!(" AND r.status = ?{idx}", idx = param_index));
        dyn_params.push(Box::new(status.clone()));
        param_index += 1;
    }

    if let Some(y_min) = query.year_min {
        sql.push_str(&format!(
            " AND (CAST(substr(coalesce(r.date, ''), 1, 4) AS INTEGER) >= ?{idx})",
            idx = param_index
        ));
        dyn_params.push(Box::new(y_min));
        param_index += 1;
    }

    if let Some(y_max) = query.year_max {
        sql.push_str(&format!(
            " AND (CAST(substr(coalesce(r.date, ''), 1, 4) AS INTEGER) <= ?{idx})",
            idx = param_index
        ));
        dyn_params.push(Box::new(y_max));
    }

    (sql, dyn_params)
}

fn search_references(
    conn: &Connection,
    workspace_id: &str,
    query: &ParsedSearchQuery,
    fts_expr: Option<&str>,
) -> Result<Vec<SearchResultItem>, AppError> {
    let mut sql = String::from(
        r#"
        SELECT
            r.id,
            r.title,
            r.item_type,
            r.date,
            r.publication_title,
            r.updated_at,
        "#,
    );

    if fts_expr.is_some() {
        sql.push_str(
            r#"
            bm25(reference_fts, 10.0, 5.0, 1.0, 2.0, 1.0) AS score,
            snippet(reference_fts, 1, '<b>', '</b>', '...', 20) AS title_snip,
            snippet(reference_fts, 3, '<b>', '</b>', '...', 25) AS abstract_snip,
            snippet(reference_fts, 4, '<b>', '</b>', '...', 20) AS tags_snip
            FROM reference r
            JOIN reference_fts ON reference_fts.reference_id = r.id
            WHERE r.workspace_id = ?1 AND r.deleted_at IS NULL
            AND reference_fts MATCH ?2
            "#,
        );
    } else {
        sql.push_str(
            r#"
            0.0 AS score,
            r.title AS title_snip,
            r.abstract AS abstract_snip,
            '' AS tags_snip
            FROM reference r
            WHERE r.workspace_id = ?1 AND r.deleted_at IS NULL
            "#,
        );
    }

    let first_filter_index = if fts_expr.is_some() { 3 } else { 2 };
    let (filter_sql, dyn_params) = reference_filters(query, first_filter_index);
    sql.push_str(&filter_sql);

    if fts_expr.is_some() {
        sql.push_str(" ORDER BY score ASC, r.updated_at DESC LIMIT 200;");
    } else {
        sql.push_str(" ORDER BY r.updated_at DESC LIMIT 200;");
    }

    let mut stmt = conn.prepare(&sql)?;

    let mut query_params: Vec<&dyn rusqlite::ToSql> = Vec::new();
    let ws_id = workspace_id;
    query_params.push(&ws_id);

    let expr_val = fts_expr.unwrap_or("");
    if fts_expr.is_some() {
        query_params.push(&expr_val);
    }

    for p in &dyn_params {
        query_params.push(p.as_ref());
    }

    let rows = stmt.query_map(rusqlite::params_from_iter(query_params), |row| {
        let id: String = row.get(0)?;
        let title: String = row.get(1)?;
        let item_type: String = row.get(2)?;
        let date: Option<String> = row.get(3)?;
        let publication_title: Option<String> = row.get(4)?;
        let _updated_at: String = row.get(5)?;
        let score: f64 = row.get(6)?;
        let title_snip: Option<String> = row.get(7)?;
        let abstract_snip: Option<String> = row.get(8)?;
        let tags_snip: Option<String> = row.get(9)?;

        let mut snippet = None;
        if let Some(s) = abstract_snip {
            if s.contains("<b>") {
                snippet = Some(s);
            }
        }
        if snippet.is_none() {
            if let Some(s) = tags_snip {
                if s.contains("<b>") {
                    snippet = Some(format!("Tag: {s}"));
                }
            }
        }
        if snippet.is_none() {
            if let Some(s) = title_snip {
                if s.contains("<b>") {
                    snippet = Some(s);
                }
            }
        }

        let mut subtitle_parts = Vec::new();
        if let Some(d) = &date {
            let year = d.trim().chars().take(4).collect::<String>();
            if !year.is_empty() {
                subtitle_parts.push(year);
            }
        }
        if let Some(pub_title) = &publication_title {
            if !pub_title.is_empty() {
                subtitle_parts.push(pub_title.clone());
            }
        }
        subtitle_parts.push(item_type);

        Ok(SearchResultItem {
            id: id.clone(),
            entity_type: SearchScope::Library,
            title,
            subtitle: Some(subtitle_parts.join(" · ")),
            snippet,
            page_number: None,
            reference_id: Some(id),
            attachment_id: None,
            annotation_id: None,
            score,
            date,
            tags: Vec::new(),
            matched_by: MatchedBy::Words,
        })
    })?;

    let mut results = Vec::new();
    for r in rows {
        results.push(r?);
    }
    Ok(results)
}

fn search_pdf_pages(
    conn: &Connection,
    workspace_id: &str,
    fts_expr: &str,
) -> Result<Vec<SearchResultItem>, AppError> {
    let sql = r#"
        SELECT
            f.attachment_id,
            a.reference_id,
            coalesce(r.title, a.filename) AS title,
            f.page_number,
            snippet(pdf_page_fts, 2, '<b>', '</b>', '...', 25) AS snippet,
            bm25(pdf_page_fts) AS score,
            a.created_at
        FROM pdf_page_fts f
        JOIN attachment a ON f.attachment_id = a.id
        LEFT JOIN reference r ON a.reference_id = r.id
        WHERE a.workspace_id = ?1 AND a.deleted_at IS NULL AND pdf_page_fts MATCH ?2
        ORDER BY score ASC
        LIMIT 100;
    "#;

    let mut stmt = conn.prepare(sql)?;
    let rows = stmt.query_map(params![workspace_id, fts_expr], |row| {
        let attachment_id: String = row.get(0)?;
        let reference_id: Option<String> = row.get(1)?;
        let title: String = row.get(2)?;
        let page_number: i32 = row.get(3)?;
        let snippet: Option<String> = row.get(4)?;
        let score: f64 = row.get(5)?;
        let created_at: Option<String> = row.get(6)?;

        Ok(SearchResultItem {
            id: format!("{}:{}", attachment_id, page_number),
            entity_type: SearchScope::PdfText,
            title,
            subtitle: Some(format!("Page {}", page_number)),
            snippet,
            page_number: Some(page_number),
            reference_id,
            attachment_id: Some(attachment_id),
            annotation_id: None,
            score,
            date: created_at,
            tags: Vec::new(),
            matched_by: MatchedBy::Words,
        })
    })?;

    let mut results = Vec::new();
    for r in rows {
        results.push(r?);
    }
    Ok(results)
}

fn search_highlights(
    conn: &Connection,
    workspace_id: &str,
    fts_expr: &str,
) -> Result<Vec<SearchResultItem>, AppError> {
    let sql = r#"
        SELECT
            ann.id,
            ann.attachment_id,
            a.reference_id,
            coalesce(r.title, 'Highlight') AS title,
            ann.page_number,
            coalesce(snippet(annotation_fts, 1, '<b>', '</b>', '...', 25), snippet(annotation_fts, 2, '<b>', '</b>', '...', 25)) AS snippet,
            bm25(annotation_fts) AS score,
            ann.created_at,
            ann.comment
        FROM annotation_fts f
        JOIN annotation ann ON f.rowid = ann.rowid
        JOIN attachment a ON ann.attachment_id = a.id
        LEFT JOIN reference r ON a.reference_id = r.id
        WHERE ann.workspace_id = ?1 AND ann.deleted_at IS NULL AND annotation_fts MATCH ?2
        ORDER BY score ASC
        LIMIT 100;
    "#;

    let mut stmt = conn.prepare(sql)?;
    let rows = stmt.query_map(params![workspace_id, fts_expr], |row| {
        let id: String = row.get(0)?;
        let attachment_id: String = row.get(1)?;
        let reference_id: Option<String> = row.get(2)?;
        let title: String = row.get(3)?;
        let page_number: i32 = row.get(4)?;
        let snippet: Option<String> = row.get(5)?;
        let score: f64 = row.get(6)?;
        let created_at: Option<String> = row.get(7)?;
        let comment: Option<String> = row.get(8)?;

        let subtitle = match comment {
            Some(c) if !c.is_empty() => format!("Page {} · Comment: {}", page_number, c),
            _ => format!("Page {} · Highlight", page_number),
        };

        Ok(SearchResultItem {
            id: id.clone(),
            entity_type: SearchScope::Highlight,
            title,
            subtitle: Some(subtitle),
            snippet,
            page_number: Some(page_number),
            reference_id,
            attachment_id: Some(attachment_id),
            annotation_id: Some(id),
            score,
            date: created_at,
            tags: Vec::new(),
            matched_by: MatchedBy::Words,
        })
    })?;

    let mut results = Vec::new();
    for r in rows {
        results.push(r?);
    }
    Ok(results)
}

fn search_notes(
    conn: &Connection,
    workspace_id: &str,
    fts_expr: &str,
) -> Result<Vec<SearchResultItem>, AppError> {
    let sql = r#"
        SELECT
            n.id,
            n.reference_id,
            coalesce(nullif(n.title, ''), r.title, 'Note') AS title,
            snippet(note_fts, 3, '<b>', '</b>', '...', 25) AS snippet,
            bm25(note_fts) AS score,
            n.created_at,
            r.title AS ref_title
        FROM note_fts f
        JOIN reference_note n ON f.rowid = n.rowid
        LEFT JOIN reference r ON n.reference_id = r.id
        WHERE n.workspace_id = ?1 AND n.deleted_at IS NULL AND note_fts MATCH ?2
        ORDER BY score ASC
        LIMIT 100;
    "#;

    let mut stmt = conn.prepare(sql)?;
    let rows = stmt.query_map(params![workspace_id, fts_expr], |row| {
        let id: String = row.get(0)?;
        let reference_id: String = row.get(1)?;
        let title: String = row.get(2)?;
        let snippet: Option<String> = row.get(3)?;
        let score: f64 = row.get(4)?;
        let created_at: Option<String> = row.get(5)?;
        let ref_title: Option<String> = row.get(6)?;

        Ok(SearchResultItem {
            id,
            entity_type: SearchScope::Note,
            title,
            subtitle: ref_title.map(|t| format!("Note on {t}")),
            snippet,
            page_number: None,
            reference_id: Some(reference_id),
            attachment_id: None,
            annotation_id: None,
            score,
            date: created_at,
            tags: Vec::new(),
            matched_by: MatchedBy::Words,
        })
    })?;

    let mut results = Vec::new();
    for r in rows {
        results.push(r?);
    }
    Ok(results)
}

fn search_pages(
    conn: &Connection,
    workspace_id: &str,
    fts_expr: &str,
) -> Result<Vec<SearchResultItem>, AppError> {
    let sql = r#"
        SELECT
            p.id,
            p.title,
            coalesce(snippet(page_fts, 2, '<b>', '</b>', '...', 25), snippet(page_fts, 1, '<b>', '</b>', '...', 20)) AS snippet,
            bm25(page_fts) AS score,
            p.updated_at
        FROM page_fts f
        JOIN page p ON f.rowid = p.rowid
        WHERE p.workspace_id = ?1 AND p.deleted_at IS NULL AND page_fts MATCH ?2
        ORDER BY score ASC
        LIMIT 50;
    "#;

    let mut stmt = conn.prepare(sql)?;
    let rows = stmt.query_map(params![workspace_id, fts_expr], |row| {
        let id: String = row.get(0)?;
        let title: String = row.get(1)?;
        let snippet: Option<String> = row.get(2)?;
        let score: f64 = row.get(3)?;
        let updated_at: Option<String> = row.get(4)?;

        Ok(SearchResultItem {
            id: id.clone(),
            entity_type: SearchScope::Page,
            title,
            subtitle: Some("Page".to_string()),
            snippet,
            page_number: None,
            reference_id: None,
            attachment_id: None,
            annotation_id: None,
            score,
            date: updated_at,
            tags: Vec::new(),
            matched_by: MatchedBy::Words,
        })
    })?;

    let mut results = Vec::new();
    for r in rows {
        results.push(r?);
    }
    Ok(results)
}
