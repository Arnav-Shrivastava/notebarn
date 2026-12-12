// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::error::AppError;
use crate::models::{
    now_rfc3339, CreateSavedSearchInput, RecentSearch, SavedSearch, SearchFilters, SearchScope,
    UpdateSavedSearchInput,
};
use crate::search::parser::ParsedSearchQuery;
use rusqlite::{params, Connection};
use uuid::Uuid;

pub fn list_saved_searches(
    conn: &Connection,
    workspace_id: &str,
) -> Result<Vec<SavedSearch>, AppError> {
    let mut stmt = conn.prepare(
        r#"
        SELECT id, workspace_id, name, query, scopes, filters, created_at, updated_at
        FROM saved_search
        WHERE workspace_id = ?1
        ORDER BY name ASC;
        "#,
    )?;

    let rows = stmt.query_map(params![workspace_id], |row| {
        let id: String = row.get(0)?;
        let workspace_id: String = row.get(1)?;
        let name: String = row.get(2)?;
        let query: String = row.get(3)?;
        let scopes_json: String = row.get(4)?;
        let filters_json: String = row.get(5)?;
        let created_at: String = row.get(6)?;
        let updated_at: String = row.get(7)?;

        let scopes: Vec<SearchScope> = serde_json::from_str(&scopes_json)
            .unwrap_or_else(|_| crate::search::parser::all_scopes());
        let filters: SearchFilters = serde_json::from_str(&filters_json).unwrap_or_default();

        Ok((
            id,
            workspace_id,
            name,
            query,
            scopes,
            filters,
            created_at,
            updated_at,
        ))
    })?;

    let mut saved_searches = Vec::new();
    for r in rows {
        let (id, ws_id, name, query, scopes, filters, created_at, updated_at) = r?;
        // Calculate matching count for smart collection badge
        let parsed = ParsedSearchQuery::parse(&query, Some(scopes.clone()), Some(filters.clone()));
        let count = count_matches(conn, &ws_id, &parsed).ok();

        saved_searches.push(SavedSearch {
            id,
            workspace_id: ws_id,
            name,
            query,
            scopes,
            filters,
            count,
            created_at,
            updated_at,
        });
    }

    Ok(saved_searches)
}

pub fn create_saved_search(
    conn: &Connection,
    input: CreateSavedSearchInput,
) -> Result<SavedSearch, AppError> {
    let id = Uuid::now_v7().to_string();
    let now = now_rfc3339();
    let scopes_json = serde_json::to_string(&input.scopes).unwrap_or_else(|_| "[]".to_string());
    let filters = input.filters.unwrap_or_default();
    let filters_json = serde_json::to_string(&filters).unwrap_or_else(|_| "{}".to_string());

    conn.execute(
        r#"
        INSERT INTO saved_search (id, workspace_id, name, query, scopes, filters, created_at, updated_at)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8);
        "#,
        params![
            &id,
            &input.workspace_id,
            &input.name,
            &input.query,
            &scopes_json,
            &filters_json,
            &now,
            &now
        ],
    )?;

    let parsed = ParsedSearchQuery::parse(
        &input.query,
        Some(input.scopes.clone()),
        Some(filters.clone()),
    );
    let count = count_matches(conn, &input.workspace_id, &parsed).ok();

    Ok(SavedSearch {
        id,
        workspace_id: input.workspace_id,
        name: input.name,
        query: input.query,
        scopes: input.scopes,
        filters,
        count,
        created_at: now.clone(),
        updated_at: now,
    })
}

pub fn update_saved_search(
    conn: &Connection,
    input: UpdateSavedSearchInput,
) -> Result<SavedSearch, AppError> {
    let now = now_rfc3339();

    // Fetch existing
    let mut stmt = conn.prepare(
        "SELECT workspace_id, name, query, scopes, filters, created_at FROM saved_search WHERE id = ?1;",
    )?;
    let (
        workspace_id,
        existing_name,
        existing_query,
        existing_scopes_json,
        existing_filters_json,
        created_at,
    ): (String, String, String, String, String, String) =
        stmt.query_row(params![&input.id], |row| {
            Ok((
                row.get(0)?,
                row.get(1)?,
                row.get(2)?,
                row.get(3)?,
                row.get(4)?,
                row.get(5)?,
            ))
        })?;

    let name = input.name.unwrap_or(existing_name);
    let query = input.query.unwrap_or(existing_query);
    let scopes = input.scopes.unwrap_or_else(|| {
        serde_json::from_str(&existing_scopes_json)
            .unwrap_or_else(|_| crate::search::parser::all_scopes())
    });
    let filters = input
        .filters
        .unwrap_or_else(|| serde_json::from_str(&existing_filters_json).unwrap_or_default());

    let scopes_json = serde_json::to_string(&scopes).unwrap_or_else(|_| "[]".to_string());
    let filters_json = serde_json::to_string(&filters).unwrap_or_else(|_| "{}".to_string());

    conn.execute(
        r#"
        UPDATE saved_search
        SET name = ?1, query = ?2, scopes = ?3, filters = ?4, updated_at = ?5
        WHERE id = ?6;
        "#,
        params![&name, &query, &scopes_json, &filters_json, &now, &input.id],
    )?;

    let parsed = ParsedSearchQuery::parse(&query, Some(scopes.clone()), Some(filters.clone()));
    let count = count_matches(conn, &workspace_id, &parsed).ok();

    Ok(SavedSearch {
        id: input.id,
        workspace_id,
        name,
        query,
        scopes,
        filters,
        count,
        created_at,
        updated_at: now,
    })
}

pub fn delete_saved_search(
    conn: &Connection,
    workspace_id: &str,
    id: &str,
) -> Result<(), AppError> {
    conn.execute(
        "DELETE FROM saved_search WHERE id = ?1 AND workspace_id = ?2;",
        params![id, workspace_id],
    )?;
    Ok(())
}

pub fn list_recent_searches(
    conn: &Connection,
    workspace_id: &str,
    limit: usize,
) -> Result<Vec<RecentSearch>, AppError> {
    let mut stmt = conn.prepare(
        r#"
        SELECT id, workspace_id, query, scopes, filters, used_at
        FROM recent_search
        WHERE workspace_id = ?1
        ORDER BY used_at DESC
        LIMIT ?2;
        "#,
    )?;

    let rows = stmt.query_map(params![workspace_id, limit as i64], |row| {
        let id: String = row.get(0)?;
        let workspace_id: String = row.get(1)?;
        let query: String = row.get(2)?;
        let scopes_json: String = row.get(3)?;
        let filters_json: String = row.get(4)?;
        let used_at: String = row.get(5)?;

        let scopes: Vec<SearchScope> = serde_json::from_str(&scopes_json)
            .unwrap_or_else(|_| crate::search::parser::all_scopes());
        let filters: SearchFilters = serde_json::from_str(&filters_json).unwrap_or_default();

        Ok(RecentSearch {
            id,
            workspace_id,
            query,
            scopes,
            filters,
            used_at,
        })
    })?;

    let mut searches = Vec::new();
    for r in rows {
        searches.push(r?);
    }
    Ok(searches)
}

pub fn record_recent_search(
    conn: &Connection,
    workspace_id: &str,
    query: &str,
    scopes: &[SearchScope],
    filters: &SearchFilters,
) -> Result<RecentSearch, AppError> {
    let clean_query = query.trim();
    if clean_query.is_empty() {
        return Err(AppError::Validation("Query cannot be empty".to_string()));
    }

    // Delete existing duplicate for same workspace and query to prevent clutter
    conn.execute(
        "DELETE FROM recent_search WHERE workspace_id = ?1 AND query = ?2;",
        params![workspace_id, clean_query],
    )?;

    let id = Uuid::now_v7().to_string();
    let now = now_rfc3339();
    let scopes_json = serde_json::to_string(scopes).unwrap_or_else(|_| "[]".to_string());
    let filters_json = serde_json::to_string(filters).unwrap_or_else(|_| "{}".to_string());

    conn.execute(
        r#"
        INSERT INTO recent_search (id, workspace_id, query, scopes, filters, used_at)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6);
        "#,
        params![
            &id,
            workspace_id,
            clean_query,
            &scopes_json,
            &filters_json,
            &now
        ],
    )?;

    // Keep only last 25 recent searches per workspace
    conn.execute(
        r#"
        DELETE FROM recent_search
        WHERE workspace_id = ?1 AND id NOT IN (
            SELECT id FROM recent_search WHERE workspace_id = ?1 ORDER BY used_at DESC LIMIT 25
        );
        "#,
        params![workspace_id],
    )?;

    Ok(RecentSearch {
        id,
        workspace_id: workspace_id.to_string(),
        query: clean_query.to_string(),
        scopes: scopes.to_vec(),
        filters: filters.clone(),
        used_at: now,
    })
}

pub fn clear_recent_searches(conn: &Connection, workspace_id: &str) -> Result<(), AppError> {
    conn.execute(
        "DELETE FROM recent_search WHERE workspace_id = ?1;",
        params![workspace_id],
    )?;
    Ok(())
}

fn count_matches(
    conn: &Connection,
    workspace_id: &str,
    parsed: &ParsedSearchQuery,
) -> Result<usize, AppError> {
    use crate::search::provider::{SearchProvider, SqliteFtsSearchProvider};
    let provider = SqliteFtsSearchProvider::new();
    let resp = provider.search(conn, workspace_id, parsed, 1, 0)?;
    Ok(resp.total_count)
}
