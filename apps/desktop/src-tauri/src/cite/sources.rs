// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The library side of citing: which reference a citation stands for now, its CSL item, and
//! citation keys.

use std::collections::{BTreeMap, HashMap, HashSet};

use citationberg::json::Item;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;

use super::entry::to_item;
use crate::citation_key::generate_collision_safe_citation_key_with_cache;
use crate::db::references::get_items_for_export;
use crate::db::Db;
use crate::error::AppError;
use crate::importers::latex;
use crate::models::{generate_hlc, now_rfc3339, Creator, Reference};

/// A merge can be followed by another merge. This many steps is far more than anyone does.
const MAX_MERGE_STEPS: usize = 20;

/// The reference an id stands for now: itself, or the one it was merged into as a duplicate.
/// `None` when it is not in the library.
pub fn resolve(
    conn: &Connection,
    workspace_id: &str,
    reference_id: &str,
) -> Result<Option<String>, AppError> {
    let mut id = reference_id.to_string();
    for _ in 0..MAX_MERGE_STEPS {
        let live = conn
            .prepare_cached(
                "SELECT 1 FROM reference \
                 WHERE id = ?1 AND workspace_id = ?2 AND deleted_at IS NULL",
            )?
            .exists(params![id, workspace_id])?;
        if live {
            return Ok(Some(id));
        }
        let merged_into: Option<String> = conn
            .prepare_cached(
                "SELECT primary_reference_id FROM merge_log \
                 WHERE merged_reference_id = ?1 AND workspace_id = ?2 \
                 ORDER BY merged_at DESC LIMIT 1",
            )?
            .query_row(params![id, workspace_id], |row| row.get(0))
            .optional()?;
        match merged_into {
            Some(primary) => id = primary,
            None => return Ok(None),
        }
    }
    Ok(None)
}

fn imported_from_bibtex(
    db: &Db,
    workspace_id: &str,
    reference_ids: &[String],
) -> Result<HashSet<String>, AppError> {
    let ids = serde_json::to_string(reference_ids).unwrap_or_default();
    db.with_reader(|conn| {
        let found = conn
            .prepare_cached(
                "SELECT entity_id FROM source_record \
                 WHERE workspace_id = ?1 AND source_system = 'bibtex' AND entity_type = 'reference' \
                 AND entity_id IN (SELECT value FROM json_each(?2))",
            )?
            .query_map(params![workspace_id, ids], |row| row.get(0))?
            .collect::<Result<_, _>>()?;
        Ok(found)
    })
}

/// Earlier versions stored BibTeX fields as LaTeX. What is stored is left as it is; only what is
/// printed is read.
fn without_latex(reference: &mut Reference, creators: &mut [Creator]) {
    reference.title = latex::text(&reference.title);
    for field in [&mut reference.publication_title, &mut reference.publisher] {
        *field = field.as_deref().map(latex::text);
    }
    for field in [&mut reference.doi, &mut reference.url] {
        *field = field.as_deref().map(latex::address);
    }
    reference.extra_fields = reference.extra_fields.as_deref().map(|json| {
        let Ok(mut fields) = serde_json::from_str::<BTreeMap<String, Value>>(json) else {
            return json.to_string();
        };
        for value in fields.values_mut() {
            if let Value::String(text) = value {
                *text = latex::text(text);
            }
        }
        serde_json::to_string(&fields).unwrap_or_else(|_| json.to_string())
    });
    for creator in creators {
        for name in [
            &mut creator.first_name,
            &mut creator.last_name,
            &mut creator.literal_name,
        ] {
            *name = name.as_deref().map(latex::stored_name);
        }
    }
}

/// The CSL items for the ids a document cites. A merged duplicate gives the item of the reference
/// it was merged into, so the two are listed once. An id that is not in the map is not in the
/// library.
pub fn load_items(
    db: &Db,
    workspace_id: &str,
    reference_ids: &[String],
) -> Result<HashMap<String, Item>, AppError> {
    let resolved: Vec<(String, String)> = db.with_reader(|conn| {
        let mut out = Vec::new();
        for id in reference_ids {
            if let Some(target) = resolve(conn, workspace_id, id)? {
                out.push((id.clone(), target));
            }
        }
        Ok(out)
    })?;
    if resolved.is_empty() {
        return Ok(HashMap::new());
    }
    let mut targets: Vec<String> = resolved.iter().map(|(_, t)| t.clone()).collect();
    targets.sort();
    targets.dedup();
    let from_bibtex = imported_from_bibtex(db, workspace_id, &targets)?;
    let by_id: HashMap<String, Item> =
        get_items_for_export(db, workspace_id, Some(&targets), None)?
            .into_iter()
            .map(|(mut reference, mut creators)| {
                if from_bibtex.contains(&reference.id) {
                    without_latex(&mut reference, &mut creators);
                }
                (reference.id.clone(), to_item(&reference, &creators))
            })
            .collect();
    Ok(resolved
        .into_iter()
        .filter_map(|(asked, target)| by_id.get(&target).map(|item| (asked, item.clone())))
        .collect())
}

/// Gives every one of these references a citation key that no other reference in the workspace
/// has, and returns the key of each. A key the person already has is never changed.
pub fn ensure_citation_keys(
    db: &Db,
    workspace_id: &str,
    reference_ids: &[String],
) -> Result<HashMap<String, String>, AppError> {
    if reference_ids.is_empty() {
        return Ok(HashMap::new());
    }
    let items = get_items_for_export(db, workspace_id, Some(reference_ids), None)?;
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let mut taken: HashSet<String> = tx
            .prepare(
                "SELECT citation_key FROM reference \
                 WHERE workspace_id = ?1 AND deleted_at IS NULL AND citation_key IS NOT NULL",
            )?
            .query_map(params![workspace_id], |row| row.get(0))?
            .collect::<Result<_, _>>()?;
        let mut counters = HashMap::new();
        let mut keys = HashMap::new();
        for (reference, creators) in &items {
            let current = reference
                .citation_key
                .as_deref()
                .map(str::trim)
                .filter(|k| !k.is_empty());
            let key = match current {
                Some(key) => key.to_string(),
                None => {
                    let key = generate_collision_safe_citation_key_with_cache(
                        "authorYYYYtitleword",
                        creators,
                        reference.date.as_deref(),
                        &reference.title,
                        &mut taken,
                        &mut counters,
                    );
                    tx.execute(
                        "UPDATE reference SET citation_key = ?1, updated_at = ?2, hlc = ?3 \
                         WHERE id = ?4",
                        params![key, now_rfc3339(), generate_hlc("node0"), reference.id],
                    )?;
                    key
                }
            };
            keys.insert(reference.id.clone(), key);
        }
        tx.commit()?;
        Ok(keys)
    })
}

/// References whose citation key starts with what was typed, newest first.
pub fn find_by_citation_key(
    db: &Db,
    workspace_id: &str,
    prefix: &str,
    limit: u32,
) -> Result<Vec<(String, String)>, AppError> {
    let prefix = prefix.trim();
    if prefix.is_empty() {
        return Ok(Vec::new());
    }
    let pattern = format!(
        "{}%",
        prefix
            .replace('\\', "\\\\")
            .replace('%', "\\%")
            .replace('_', "\\_")
    );
    db.with_reader(|conn| {
        let found = conn
            .prepare_cached(
                "SELECT id, citation_key FROM reference \
                 WHERE workspace_id = ?1 AND deleted_at IS NULL \
                 AND citation_key LIKE ?2 ESCAPE '\\' ORDER BY updated_at DESC LIMIT ?3",
            )?
            .query_map(params![workspace_id, pattern, limit.min(50)], |row| {
                Ok((row.get(0)?, row.get(1)?))
            })?
            .collect::<Result<_, _>>()?;
        Ok(found)
    })
}
