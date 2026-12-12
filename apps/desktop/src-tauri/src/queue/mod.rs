// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

pub mod background;
pub mod control;
pub mod worker;

use crate::db::Db;
use crate::error::AppError;
use crate::identifiers::parse_identifier;
use crate::models::{CreateItemInput, ItemDetail, UpdateItemInput};
use crate::resolvers::resolve_identifier_with_transport;
use crate::resolvers::transport::Transport;
use crate::resolvers::types::{ResolvedMetadata, ResolverSettings};
use chrono::{Duration, Utc};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use ts_rs::TS;
use uuid::Uuid;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct MetadataJob {
    pub id: String,
    pub workspace_id: String,
    pub reference_id: Option<String>,
    pub raw_input: String,
    pub identifier_type: String,
    pub identifier_value: String,
    pub status: String,
    pub attempts: i32,
    pub max_attempts: i32,
    pub next_retry_at: String,
    pub last_error: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AddItemResult {
    pub item: ItemDetail,
    pub status: String, // "resolved" or "queued"
    pub message: String,
    pub job_id: Option<String>,
    pub metadata: Option<ResolvedMetadata>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ProcessJobsSummary {
    pub processed: usize,
    pub succeeded: usize,
    pub failed: usize,
}

pub fn enqueue_job(
    conn: &Connection,
    workspace_id: &str,
    reference_id: Option<&str>,
    raw_input: &str,
    identifier_type: &str,
    identifier_value: &str,
) -> Result<MetadataJob, AppError> {
    let id = Uuid::now_v7().to_string();
    let now = Utc::now().to_rfc3339();

    conn.execute(
        r#"
        INSERT INTO metadata_queue (
            id, workspace_id, reference_id, raw_input, identifier_type, identifier_value,
            status, attempts, max_attempts, next_retry_at, last_error, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'pending', 0, 5, ?7, NULL, ?7, ?7);
        "#,
        params![
            id,
            workspace_id,
            reference_id,
            raw_input,
            identifier_type,
            identifier_value,
            now
        ],
    )?;

    Ok(MetadataJob {
        id,
        workspace_id: workspace_id.to_string(),
        reference_id: reference_id.map(str::to_string),
        raw_input: raw_input.to_string(),
        identifier_type: identifier_type.to_string(),
        identifier_value: identifier_value.to_string(),
        status: "pending".to_string(),
        attempts: 0,
        max_attempts: 5,
        next_retry_at: now.clone(),
        last_error: None,
        created_at: now.clone(),
        updated_at: now,
    })
}

pub fn list_pending_jobs(conn: &Connection, limit: usize) -> Result<Vec<MetadataJob>, AppError> {
    let now = Utc::now().to_rfc3339();
    let mut stmt = conn.prepare(
        r#"
        SELECT id, workspace_id, reference_id, raw_input, identifier_type, identifier_value,
               status, attempts, max_attempts, next_retry_at, last_error, created_at, updated_at
        FROM metadata_queue
        WHERE status = 'pending' AND next_retry_at <= ?1
        ORDER BY created_at ASC
        LIMIT ?2;
        "#,
    )?;

    let rows = stmt.query_map(params![now, limit as i64], |row| {
        Ok(MetadataJob {
            id: row.get(0)?,
            workspace_id: row.get(1)?,
            reference_id: row.get(2)?,
            raw_input: row.get(3)?,
            identifier_type: row.get(4)?,
            identifier_value: row.get(5)?,
            status: row.get(6)?,
            attempts: row.get(7)?,
            max_attempts: row.get(8)?,
            next_retry_at: row.get(9)?,
            last_error: row.get(10)?,
            created_at: row.get(11)?,
            updated_at: row.get(12)?,
        })
    })?;

    let mut jobs = Vec::new();
    for job in rows {
        jobs.push(job?);
    }
    Ok(jobs)
}

pub async fn add_item_by_identifier(
    db: &Db,
    workspace_id: &str,
    raw_input: &str,
    custom_settings: Option<ResolverSettings>,
    transport: &dyn Transport,
) -> Result<AddItemResult, AppError> {
    let parsed = parse_identifier(raw_input).ok_or_else(|| {
        AppError::Validation(format!(
            "Could not recognize any valid identifier in: {}",
            raw_input
        ))
    })?;

    let settings = custom_settings
        .unwrap_or_else(|| crate::db::settings::get_resolver_settings(db).unwrap_or_default());

    // Attempt online resolution
    let online_result =
        resolve_identifier_with_transport(Some(db), transport, &parsed, &settings).await;

    match online_result {
        Ok(resolved) if !resolved.title.trim().is_empty() => {
            let extra_json = serde_json::json!({
                "provenance": resolved.provenance,
                "openAccessPdfUrl": resolved.open_access_pdf_url,
            })
            .to_string();

            let input = CreateItemInput {
                workspace_id: workspace_id.to_string(),
                item_type: resolved.item_type.clone(),
                title: resolved.title.clone(),
                abstract_text: resolved.abstract_text.clone(),
                publication_title: resolved.publication_title.clone(),
                date: resolved.date.clone(),
                volume: resolved.volume.clone(),
                issue: resolved.issue.clone(),
                pages: resolved.pages.clone(),
                publisher: resolved.publisher.clone(),
                language: resolved.language.clone(),
                doi: resolved.doi.clone(),
                isbn: resolved.isbn.clone(),
                arxiv_id: resolved.arxiv_id.clone(),
                pmid: resolved.pmid.clone(),
                url: resolved.url.clone(),
                citation_key: None,
                extra_fields: Some(extra_json),
                status: None,
                creators: Some(resolved.creators.clone()),
                collection_ids: None,
                tags: None,
            };

            let item = crate::db::references::create_item(db, input)?;
            db.with_writer(|conn| {
                crate::integrity::source_hints::issn::add_if_none(
                    conn,
                    workspace_id,
                    &item.reference.id,
                    &resolved.issns,
                )
            })?;
            let item = crate::db::references::get_item(db, &item.reference.id)?;
            Ok(AddItemResult {
                item,
                status: "resolved".to_string(),
                message: "Resolved metadata successfully.".to_string(),
                job_id: None,
                metadata: Some(resolved),
            })
        }
        _ => {
            // Failed gracefully for offline / network outage:
            // "Saved. Details will fill in when you're online."
            let fallback_title = format!("{} (Lookup Queued)", parsed.normalized);
            let input = CreateItemInput {
                workspace_id: workspace_id.to_string(),
                item_type: match parsed.kind {
                    crate::identifiers::IdentifierKind::Isbn => "book".to_string(),
                    crate::identifiers::IdentifierKind::Arxiv => "preprint".to_string(),
                    _ => "journalArticle".to_string(),
                },
                title: fallback_title,
                abstract_text: None,
                publication_title: None,
                date: None,
                volume: None,
                issue: None,
                pages: None,
                publisher: None,
                language: None,
                doi: if parsed.kind == crate::identifiers::IdentifierKind::Doi {
                    Some(parsed.normalized.clone())
                } else {
                    None
                },
                isbn: if parsed.kind == crate::identifiers::IdentifierKind::Isbn {
                    Some(parsed.normalized.clone())
                } else {
                    None
                },
                arxiv_id: if parsed.kind == crate::identifiers::IdentifierKind::Arxiv {
                    Some(parsed.normalized.clone())
                } else {
                    None
                },
                pmid: if parsed.kind == crate::identifiers::IdentifierKind::Pmid {
                    Some(parsed.normalized.clone())
                } else {
                    None
                },
                url: parsed.canonical_url.clone(),
                citation_key: None,
                extra_fields: Some(
                    serde_json::json!({
                        "queued": true,
                        "rawInput": raw_input,
                    })
                    .to_string(),
                ),
                status: None,
                creators: None,
                collection_ids: None,
                tags: None,
            };

            let item = crate::db::references::create_item(db, input)?;

            let job = db.with_writer(|conn| {
                enqueue_job(
                    conn,
                    workspace_id,
                    Some(&item.reference.id),
                    raw_input,
                    parsed.kind.as_str(),
                    &parsed.normalized,
                )
            })?;

            Ok(AddItemResult {
                item,
                status: "queued".to_string(),
                message: "Saved. Details will fill in when you're online.".to_string(),
                job_id: Some(job.id),
                metadata: None,
            })
        }
    }
}

pub async fn process_queue(
    db: &Db,
    transport: &dyn Transport,
    settings: &ResolverSettings,
    limit: usize,
) -> Result<ProcessJobsSummary, AppError> {
    let pending_jobs = db.with_reader(|conn| list_pending_jobs(conn, limit))?;
    let mut succeeded = 0;
    let mut failed = 0;

    for job in &pending_jobs {
        let parsed = match parse_identifier(&job.raw_input) {
            Some(p) => p,
            None => {
                let now = Utc::now().to_rfc3339();
                let _ = db.with_writer(|conn| {
                    conn.execute(
                        "UPDATE metadata_queue SET status = 'failed', last_error = 'Unrecognized identifier', updated_at = ?1 WHERE id = ?2;",
                        params![now, job.id],
                    )?;
                    Ok(())
                });
                failed += 1;
                continue;
            }
        };

        // Try resolution
        match resolve_identifier_with_transport(Some(db), transport, &parsed, settings).await {
            Ok(resolved) if !resolved.title.trim().is_empty() => {
                // Resolution succeeded! Update the item
                if let Some(ref ref_id) = job.reference_id {
                    let update_input = UpdateItemInput {
                        item_type: Some(resolved.item_type.clone()),
                        title: Some(resolved.title.clone()),
                        abstract_text: resolved.abstract_text.clone(),
                        publication_title: resolved.publication_title.clone(),
                        date: resolved.date.clone(),
                        volume: resolved.volume.clone(),
                        issue: resolved.issue.clone(),
                        pages: resolved.pages.clone(),
                        publisher: resolved.publisher.clone(),
                        language: resolved.language.clone(),
                        doi: resolved.doi.clone(),
                        isbn: resolved.isbn.clone(),
                        arxiv_id: resolved.arxiv_id.clone(),
                        pmid: resolved.pmid.clone(),
                        url: resolved.url.clone(),
                        citation_key: None,
                        extra_fields: Some(
                            serde_json::json!({
                                "provenance": resolved.provenance,
                                "openAccessPdfUrl": resolved.open_access_pdf_url,
                            })
                            .to_string(),
                        ),
                        status: None,
                    };

                    let _ = crate::db::references::update_item(db, ref_id, update_input);

                    // Add creators
                    for creator_input in resolved.creators {
                        let _ = crate::db::references::add_creator(db, ref_id, creator_input);
                    }
                }

                let now = Utc::now().to_rfc3339();
                let _ = db.with_writer(|conn| {
                    conn.execute(
                        "UPDATE metadata_queue SET status = 'completed', updated_at = ?1 WHERE id = ?2;",
                        params![now, job.id],
                    )?;
                    Ok(())
                });
                succeeded += 1;
            }
            Err(err) => {
                let new_attempts = job.attempts + 1;
                let now = Utc::now();
                let delay = Duration::seconds(2i64.pow(new_attempts.min(6) as u32) * 5);
                let next_retry = (now + delay).to_rfc3339();
                let now_str = now.to_rfc3339();

                let new_status = if new_attempts >= job.max_attempts {
                    "failed"
                } else {
                    "pending"
                };

                let _ = db.with_writer(|conn| {
                    conn.execute(
                        r#"
                        UPDATE metadata_queue
                        SET status = ?1, attempts = ?2, next_retry_at = ?3, last_error = ?4, updated_at = ?5
                        WHERE id = ?6;
                        "#,
                        params![new_status, new_attempts, next_retry, err.to_string(), now_str, job.id],
                    )?;
                    Ok(())
                });
                failed += 1;
            }
            _ => {
                failed += 1;
            }
        }
    }

    Ok(ProcessJobsSummary {
        processed: pending_jobs.len(),
        succeeded,
        failed,
    })
}
