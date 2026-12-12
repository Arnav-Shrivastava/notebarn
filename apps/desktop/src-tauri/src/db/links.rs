// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Link index: wikilinks, mentions, citations and quotes extracted from page documents.
//!
//! The webview parses links out of the editor document and sends the complete set for a page;
//! this module computes the difference against the `link` table and applies it atomically.

use crate::db::Db;
use crate::error::AppError;
use crate::models::{
    generate_hlc, generate_uuidv7, now_rfc3339, Backlink, BrokenLink, ExtractedLink, GraphData,
    GraphEdge, GraphNode, LinkSuggestion, SyncPageLinksInput, SyncPageLinksResult, UnlinkedMention,
};
use rusqlite::{params, OptionalExtension};
use std::collections::{HashMap, HashSet};

const SNIPPET_RADIUS: usize = 50;
const MIN_MENTION_TITLE_CHARS: usize = 3;
const MAX_UNLINKED_MENTIONS: usize = 50;
const MAX_SUGGESTIONS: usize = 3;

type LinkKey = (String, String, String);

fn key_of(link: &ExtractedLink) -> LinkKey {
    (
        link.target_id.clone(),
        link.target_type.clone(),
        link.link_type.clone(),
    )
}

struct ExistingLink {
    id: String,
    label: Option<String>,
    context: Option<String>,
    deleted: bool,
}

/// Replaces the set of links a page contains, touching only the rows that changed.
pub fn sync_page_links(
    db: &Db,
    input: SyncPageLinksInput,
) -> Result<SyncPageLinksResult, AppError> {
    let now = now_rfc3339();

    // The first occurrence of a link wins, so repeated links keep the earliest context.
    let mut wanted: HashMap<LinkKey, &ExtractedLink> = HashMap::new();
    for link in &input.links {
        if link.target_id == input.page_id && link.target_type == "page" {
            continue;
        }
        wanted.entry(key_of(link)).or_insert(link);
    }

    db.with_writer(|conn| {
        let tx = conn.transaction()?;

        let mut existing: HashMap<LinkKey, ExistingLink> = HashMap::new();
        {
            let mut stmt = tx.prepare(
                r#"
                SELECT id, target_id, target_type, link_type, label, context, deleted_at
                FROM link
                WHERE source_id = ?1 AND source_type = 'page';
                "#,
            )?;
            let mut rows = stmt.query(params![input.page_id])?;
            while let Some(row) = rows.next()? {
                let deleted_at: Option<String> = row.get(6)?;
                existing.insert(
                    (row.get(1)?, row.get(2)?, row.get(3)?),
                    ExistingLink {
                        id: row.get(0)?,
                        label: row.get(4)?,
                        context: row.get(5)?,
                        deleted: deleted_at.is_some(),
                    },
                );
            }
        }

        let mut result = SyncPageLinksResult {
            added: 0,
            updated: 0,
            removed: 0,
        };

        for (key, link) in &wanted {
            match existing.get(key) {
                None => {
                    tx.execute(
                        r#"
                        INSERT INTO link (
                            id, workspace_id, source_id, source_type, target_id, target_type,
                            link_type, label, context, created_at, updated_at, deleted_at, hlc
                        ) VALUES (?1, ?2, ?3, 'page', ?4, ?5, ?6, ?7, ?8, ?9, ?9, NULL, ?10);
                        "#,
                        params![
                            generate_uuidv7(),
                            input.workspace_id,
                            input.page_id,
                            link.target_id,
                            link.target_type,
                            link.link_type,
                            link.label,
                            link.context,
                            now,
                            generate_hlc("node0"),
                        ],
                    )?;
                    result.added += 1;
                }
                Some(row) if row.deleted => {
                    tx.execute(
                        r#"
                        UPDATE link
                        SET deleted_at = NULL, label = ?2, context = ?3, updated_at = ?4, hlc = ?5
                        WHERE id = ?1;
                        "#,
                        params![
                            row.id,
                            link.label,
                            link.context,
                            now,
                            generate_hlc("node0")
                        ],
                    )?;
                    result.added += 1;
                }
                Some(row) if row.label != link.label || row.context != link.context => {
                    tx.execute(
                        "UPDATE link SET label = ?2, context = ?3, updated_at = ?4, hlc = ?5 WHERE id = ?1;",
                        params![
                            row.id,
                            link.label,
                            link.context,
                            now,
                            generate_hlc("node0")
                        ],
                    )?;
                    result.updated += 1;
                }
                Some(_) => {}
            }
        }

        for (key, row) in &existing {
            if row.deleted || wanted.contains_key(key) {
                continue;
            }
            tx.execute(
                "UPDATE link SET deleted_at = ?2, updated_at = ?2, hlc = ?3 WHERE id = ?1;",
                params![row.id, now, generate_hlc("node0")],
            )?;
            result.removed += 1;
        }

        tx.commit()?;
        Ok(result)
    })
}

/// Everything that links to `target_id`, ordered by the title of the linking page.
pub fn get_backlinks(
    db: &Db,
    target_id: &str,
    target_type: &str,
) -> Result<Vec<Backlink>, AppError> {
    db.with_reader(|conn| {
        let mut stmt = conn.prepare(
            r#"
            SELECT l.id, l.source_id, l.source_type, p.title, l.link_type, l.context
            FROM link l
            JOIN page p ON p.id = l.source_id AND l.source_type = 'page'
            WHERE l.target_id = ?1 AND l.target_type = ?2
              AND l.deleted_at IS NULL AND p.deleted_at IS NULL
            ORDER BY p.title COLLATE NOCASE, l.created_at;
            "#,
        )?;
        let rows = stmt.query_map(params![target_id, target_type], |row| {
            Ok(Backlink {
                link_id: row.get(0)?,
                source_id: row.get(1)?,
                source_type: row.get(2)?,
                source_title: row.get(3)?,
                link_type: row.get(4)?,
                context: row.get(5)?,
            })
        })?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    })
}

fn escape_like(text: &str) -> String {
    text.replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_")
}

fn suggest_pages(
    conn: &rusqlite::Connection,
    workspace_id: &str,
    label: &str,
    exclude_id: &str,
) -> Result<Vec<LinkSuggestion>, rusqlite::Error> {
    let needle = label.trim();
    if needle.chars().count() < 2 {
        return Ok(Vec::new());
    }
    let mut stmt = conn.prepare(
        r#"
        SELECT id, title FROM page
        WHERE workspace_id = ?1 AND deleted_at IS NULL AND id != ?2
          AND (title LIKE '%' || ?3 || '%' ESCAPE '\' OR ?4 LIKE '%' || title || '%')
        ORDER BY length(title) LIMIT ?5;
        "#,
    )?;
    let rows = stmt.query_map(
        params![
            workspace_id,
            exclude_id,
            escape_like(needle),
            needle,
            MAX_SUGGESTIONS as i64
        ],
        |row| {
            Ok(LinkSuggestion {
                id: row.get(0)?,
                target_type: "page".to_string(),
                title: row.get(1)?,
            })
        },
    )?;
    rows.collect()
}

/// Active links whose target was deleted or no longer exists, with repair suggestions.
pub fn list_broken_links(
    db: &Db,
    workspace_id: &str,
    source_page_id: Option<&str>,
) -> Result<Vec<BrokenLink>, AppError> {
    db.with_reader(|conn| {
        let mut stmt = conn.prepare(
            r#"
            SELECT l.id, l.source_id, sp.title, l.target_id, l.target_type, l.label,
                CASE l.target_type
                    WHEN 'page' THEN (SELECT CASE WHEN t.deleted_at IS NULL THEN 'ok' ELSE 'deleted' END FROM page t WHERE t.id = l.target_id)
                    WHEN 'reference' THEN (SELECT CASE WHEN t.deleted_at IS NULL THEN 'ok' ELSE 'deleted' END FROM reference t WHERE t.id = l.target_id)
                    WHEN 'highlight_card' THEN (SELECT CASE WHEN t.deleted_at IS NULL THEN 'ok' ELSE 'deleted' END FROM highlight_card t WHERE t.id = l.target_id)
                    WHEN 'canvas' THEN (SELECT CASE WHEN t.deleted_at IS NULL THEN 'ok' ELSE 'deleted' END FROM canvas t WHERE t.id = l.target_id)
                    WHEN 'annotation' THEN (SELECT CASE WHEN t.deleted_at IS NULL THEN 'ok' ELSE 'deleted' END FROM annotation t WHERE t.id = l.target_id)
                    ELSE 'ok'
                END AS target_state
            FROM link l
            JOIN page sp ON sp.id = l.source_id AND l.source_type = 'page'
            WHERE l.workspace_id = ?1 AND l.deleted_at IS NULL AND sp.deleted_at IS NULL
              AND (?2 IS NULL OR l.source_id = ?2)
            ORDER BY sp.title COLLATE NOCASE, l.created_at;
            "#,
        )?;

        let mut broken = Vec::new();
        let mut rows = stmt.query(params![workspace_id, source_page_id])?;
        while let Some(row) = rows.next()? {
            let state: Option<String> = row.get(6)?;
            let reason = match state.as_deref() {
                Some("ok") => continue,
                Some(other) => other.to_string(),
                None => "missing".to_string(),
            };
            let target_id: String = row.get(3)?;
            let label: Option<String> = row.get(5)?;
            let suggestions = match label.as_deref() {
                Some(text) => suggest_pages(conn, workspace_id, text, &target_id)?,
                None => Vec::new(),
            };
            broken.push(BrokenLink {
                link_id: row.get(0)?,
                source_id: row.get(1)?,
                source_title: row.get(2)?,
                target_id,
                target_type: row.get(4)?,
                label,
                reason,
                suggestions,
            });
        }
        Ok(broken)
    })
}

/// Cuts about `SNIPPET_RADIUS` characters either side of the first case-insensitive match.
fn snippet_around(body: &str, needle: &str) -> Option<String> {
    let lower_body: Vec<char> = body.chars().flat_map(|c| c.to_lowercase()).collect();
    let chars: Vec<char> = body.chars().collect();
    // Lowercasing can change length for a few scripts; fall back to the plain text start then.
    if lower_body.len() != chars.len() {
        return Some(chars.iter().take(SNIPPET_RADIUS * 2).collect::<String>());
    }
    let needle_chars: Vec<char> = needle.chars().flat_map(|c| c.to_lowercase()).collect();
    if needle_chars.is_empty() || needle_chars.len() > lower_body.len() {
        return None;
    }
    let start = (0..=lower_body.len() - needle_chars.len())
        .find(|&i| lower_body[i..i + needle_chars.len()] == needle_chars[..])?;
    let from = start.saturating_sub(SNIPPET_RADIUS);
    let to = (start + needle_chars.len() + SNIPPET_RADIUS).min(chars.len());
    let text: String = chars[from..to].iter().collect();
    let collapsed = text.split_whitespace().collect::<Vec<_>>().join(" ");
    Some(format!(
        "{}{}{}",
        if from > 0 { "…" } else { "" },
        collapsed,
        if to < chars.len() { "…" } else { "" }
    ))
}

/// Pages whose text mentions this page's title without linking to it.
pub fn scan_unlinked_mentions(db: &Db, page_id: &str) -> Result<Vec<UnlinkedMention>, AppError> {
    db.with_reader(|conn| {
        let target: Option<(String, String)> = conn
            .query_row(
                "SELECT workspace_id, title FROM page WHERE id = ?1 AND deleted_at IS NULL;",
                params![page_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;
        let Some((workspace_id, title)) = target else {
            return Ok(Vec::new());
        };
        let title = title.trim().to_string();
        if title.chars().count() < MIN_MENTION_TITLE_CHARS {
            return Ok(Vec::new());
        }

        let mut stmt = conn.prepare(
            r#"
            SELECT p.id, p.title, f.body
            FROM page p
            JOIN page_fts f ON f.rowid = p.rowid
            WHERE p.workspace_id = ?1 AND p.id != ?2 AND p.deleted_at IS NULL
              AND f.body LIKE '%' || ?3 || '%' ESCAPE '\'
              AND NOT EXISTS (
                SELECT 1 FROM link l
                WHERE l.source_id = p.id AND l.source_type = 'page'
                  AND l.target_id = ?2 AND l.target_type = 'page' AND l.deleted_at IS NULL
              )
            ORDER BY p.title COLLATE NOCASE
            LIMIT ?4;
            "#,
        )?;
        let mut rows = stmt.query(params![
            workspace_id,
            page_id,
            escape_like(&title),
            MAX_UNLINKED_MENTIONS as i64
        ])?;
        let mut mentions = Vec::new();
        while let Some(row) = rows.next()? {
            let body: String = row.get(2)?;
            if let Some(snippet) = snippet_around(&body, &title) {
                mentions.push(UnlinkedMention {
                    page_id: row.get(0)?,
                    page_title: row.get(1)?,
                    snippet,
                });
            }
        }
        Ok(mentions)
    })
}

/// Pages, references and highlight cards with the links between them.
pub fn get_graph_data(db: &Db, workspace_id: &str) -> Result<GraphData, AppError> {
    db.with_reader(|conn| {
        let mut nodes: Vec<GraphNode> = Vec::new();
        let mut index: HashMap<String, usize> = HashMap::new();

        {
            let mut stmt = conn.prepare(
                "SELECT id, title FROM page WHERE workspace_id = ?1 AND deleted_at IS NULL;",
            )?;
            let mut rows = stmt.query(params![workspace_id])?;
            while let Some(row) = rows.next()? {
                let id: String = row.get(0)?;
                index.insert(id.clone(), nodes.len());
                nodes.push(GraphNode {
                    id,
                    node_type: "page".to_string(),
                    label: row.get(1)?,
                    group: None,
                    degree: 0,
                });
            }
        }

        {
            let mut stmt = conn.prepare(
                r#"
                SELECT r.id, r.title,
                    (SELECT c.name FROM collection_item ci
                       JOIN collection c ON c.id = ci.collection_id
                      WHERE ci.reference_id = r.id AND c.deleted_at IS NULL
                      ORDER BY c.name LIMIT 1)
                FROM reference r
                WHERE r.workspace_id = ?1 AND r.deleted_at IS NULL;
                "#,
            )?;
            let mut rows = stmt.query(params![workspace_id])?;
            while let Some(row) = rows.next()? {
                let id: String = row.get(0)?;
                index.insert(id.clone(), nodes.len());
                nodes.push(GraphNode {
                    id,
                    node_type: "reference".to_string(),
                    label: row.get(1)?,
                    group: row.get(2)?,
                    degree: 0,
                });
            }
        }

        let mut edges: Vec<GraphEdge> = Vec::new();
        let mut seen: HashSet<(String, String, String)> = HashSet::new();
        let mut push_edge = |nodes: &mut Vec<GraphNode>,
                             index: &HashMap<String, usize>,
                             source: String,
                             target: String,
                             edge_type: &str| {
            if source == target {
                return;
            }
            let (Some(&a), Some(&b)) = (index.get(&source), index.get(&target)) else {
                return;
            };
            if !seen.insert((source.clone(), target.clone(), edge_type.to_string())) {
                return;
            }
            if let Some(node) = nodes.get_mut(a) {
                node.degree += 1;
            }
            if let Some(node) = nodes.get_mut(b) {
                node.degree += 1;
            }
            edges.push(GraphEdge {
                source,
                target,
                edge_type: edge_type.to_string(),
            });
        };

        // Highlight cards join the graph only once they are placed on a page or cite a reference.
        {
            let mut stmt = conn.prepare(
                r#"
                SELECT id, quote, page_id, reference_id FROM highlight_card
                WHERE workspace_id = ?1 AND deleted_at IS NULL;
                "#,
            )?;
            let mut rows = stmt.query(params![workspace_id])?;
            let mut cards: Vec<(String, String, Option<String>, Option<String>)> = Vec::new();
            while let Some(row) = rows.next()? {
                cards.push((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?));
            }
            for (id, quote, page_id, reference_id) in cards {
                let linked = page_id.as_ref().is_some_and(|p| index.contains_key(p))
                    || reference_id.as_ref().is_some_and(|r| index.contains_key(r));
                if !linked {
                    continue;
                }
                let label: String = quote.chars().take(60).collect();
                index.insert(id.clone(), nodes.len());
                nodes.push(GraphNode {
                    id: id.clone(),
                    node_type: "highlight_card".to_string(),
                    label,
                    group: None,
                    degree: 0,
                });
                if let Some(p) = page_id {
                    push_edge(&mut nodes, &index, p, id.clone(), "quote");
                }
                if let Some(r) = reference_id {
                    push_edge(&mut nodes, &index, id, r, "quote");
                }
            }
        }

        {
            let mut stmt = conn.prepare(
                r#"
                SELECT source_id, target_id, link_type FROM link
                WHERE workspace_id = ?1 AND deleted_at IS NULL AND source_type = 'page';
                "#,
            )?;
            let mut rows = stmt.query(params![workspace_id])?;
            let mut links: Vec<(String, String, String)> = Vec::new();
            while let Some(row) = rows.next()? {
                links.push((row.get(0)?, row.get(1)?, row.get(2)?));
            }
            for (source, target, link_type) in links {
                let edge_type = match link_type.as_str() {
                    "citation" => "citation",
                    "quote" => "quote",
                    _ => "link",
                };
                push_edge(&mut nodes, &index, source, target, edge_type);
            }
        }

        {
            let mut stmt = conn.prepare(
                r#"
                SELECT source_reference_id, target_reference_id FROM reference_relation
                WHERE workspace_id = ?1 AND deleted_at IS NULL;
                "#,
            )?;
            let mut rows = stmt.query(params![workspace_id])?;
            let mut relations: Vec<(String, String)> = Vec::new();
            while let Some(row) = rows.next()? {
                relations.push((row.get(0)?, row.get(1)?));
            }
            for (source, target) in relations {
                push_edge(&mut nodes, &index, source, target, "relation");
            }
        }

        Ok(GraphData { nodes, edges })
    })
}
