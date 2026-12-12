// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use std::collections::{HashMap, HashSet};

use rusqlite::{params, OptionalExtension};

use crate::db::Db;
use crate::error::AppError;
use crate::models::{
    generate_hlc, generate_uuidv7, normalize_identifier, now_rfc3339, DismissDuplicateInput,
    DuplicateDismissal, DuplicateGroup, ItemDetail, ItemSummary, MergeLogEntry,
    MergeReferencesInput, MergeResult,
};

/// Normalizes a reference title for duplicate comparison:
/// - lowercases and trims
/// - removes leading English articles ("the ", "a ", "an ")
/// - replaces punctuation/special characters with spaces
/// - collapses multiple spaces into a single space
pub fn normalize_title(raw: &str) -> String {
    let lower = raw.trim().to_lowercase();
    let stripped = if let Some(rest) = lower.strip_prefix("the ") {
        rest
    } else if let Some(rest) = lower.strip_prefix("a ") {
        rest
    } else if let Some(rest) = lower.strip_prefix("an ") {
        rest
    } else {
        &lower
    };

    let mut result = String::with_capacity(stripped.len());
    let mut last_was_space = false;
    for c in stripped.chars() {
        if c.is_alphanumeric() {
            result.push(c);
            last_was_space = false;
        } else if !last_was_space {
            result.push(' ');
            last_was_space = true;
        }
    }
    result.trim().to_string()
}

/// Normalizes the primary creator/author name:
/// Extracts the surname/last name, lowercases, and strips non-alpha characters.
pub fn normalize_author(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }

    let token = if let Some((last, _)) = trimmed.split_once(',') {
        last
    } else if let Some(last) = trimmed.split_whitespace().last() {
        last
    } else {
        trimmed
    };

    token
        .to_lowercase()
        .chars()
        .filter(|c| c.is_alphanumeric())
        .collect()
}

/// Extracts a 4-digit year from date or year string (1800..=2100).
pub fn extract_year_int(date_str: Option<&str>, year_str: Option<&str>) -> Option<i32> {
    if let Some(y) = year_str {
        if let Ok(val) = y.trim().parse::<i32>() {
            if (1800..=2100).contains(&val) {
                return Some(val);
            }
        }
    }

    if let Some(d) = date_str {
        let chars: Vec<char> = d.chars().collect();
        for i in 0..chars.len().saturating_sub(3) {
            if chars[i].is_ascii_digit()
                && chars[i + 1].is_ascii_digit()
                && chars[i + 2].is_ascii_digit()
                && chars[i + 3].is_ascii_digit()
            {
                let slice: String = chars[i..i + 4].iter().collect();
                if let Ok(val) = slice.parse::<i32>() {
                    if (1800..=2100).contains(&val) {
                        return Some(val);
                    }
                }
            }
        }
    }

    None
}

/// Computes Levenshtein distance between two strings using stack-allocated buffers.
pub fn levenshtein_distance(s1: &str, s2: &str) -> usize {
    if s1 == s2 {
        return 0;
    }
    let chars1: Vec<char> = s1.chars().collect();
    let chars2: Vec<char> = s2.chars().collect();

    let len1 = chars1.len();
    let len2 = chars2.len();

    if len1 == 0 {
        return len2;
    }
    if len2 == 0 {
        return len1;
    }

    let (c1, c2, l1, l2) = if len1 < len2 {
        (&chars2, &chars1, len2, len1)
    } else {
        (&chars1, &chars2, len1, len2)
    };

    if l2 > 255 {
        // Fallback for very long strings
        return len1.max(len2);
    }

    let mut prev_row: [usize; 256] = [0; 256];
    let mut curr_row: [usize; 256] = [0; 256];

    for (j, cell) in prev_row.iter_mut().enumerate().take(l2 + 1) {
        *cell = j;
    }

    for i in 1..=l1 {
        curr_row[0] = i;
        let c1_char = c1[i - 1];
        for j in 1..=l2 {
            let cost = if c1_char == c2[j - 1] { 0 } else { 1 };
            curr_row[j] = (prev_row[j] + 1)
                .min(curr_row[j - 1] + 1)
                .min(prev_row[j - 1] + cost);
        }
        prev_row[..=l2].copy_from_slice(&curr_row[..=l2]);
    }

    prev_row[l2]
}

/// Normalized Levenshtein similarity between 0.0 and 1.0.
pub fn string_similarity(s1: &str, s2: &str) -> f64 {
    if s1 == s2 {
        return 1.0;
    }
    let len1 = s1.chars().count();
    let len2 = s2.chars().count();
    if len1 == 0 || len2 == 0 {
        return 0.0;
    }
    let dist = levenshtein_distance(s1, s2);
    let max_len = len1.max(len2);
    (1.0 - (dist as f64 / max_len as f64)).max(0.0)
}

#[derive(Debug, Clone)]
#[allow(dead_code)]
struct RefMeta {
    id: String,
    raw_title: String,
    norm_title: String,
    author: String,
    year: Option<i32>,
    doi: Option<String>,
    preprint: bool,
}

#[derive(Debug, Clone)]
struct CandidatePair {
    ref_a_id: String,
    ref_b_id: String,
    confidence: f64,
    match_type: String,
    match_details: String,
}

/// Detects duplicates within a workspace.
/// 1. Identifier match first (DOI/arXiv/PMID/ISBN) with confidence = 1.0.
/// 2. Normalized title + first author + year with fuzzy tolerance.
/// 3. Filters out dismissed pairs from `duplicate_dismissal`.
/// 4. Groups connected pairs into `DuplicateGroup` clusters.
pub fn detect_duplicates(
    db: &Db,
    workspace_id: &str,
    min_confidence: Option<f64>,
) -> Result<Vec<DuplicateGroup>, AppError> {
    let min_conf = min_confidence.unwrap_or(0.70);

    db.with_reader(|conn| {
        // 1. Load dismissals
        let mut dismiss_stmt = conn.prepare(
            "SELECT reference_a_id, reference_b_id FROM duplicate_dismissal WHERE workspace_id = ?1",
        )?;
        let dismiss_rows = dismiss_stmt.query_map(params![workspace_id], |row| {
            let a: String = row.get(0)?;
            let b: String = row.get(1)?;
            if a < b {
                Ok((a, b))
            } else {
                Ok((b, a))
            }
        })?;

        let mut dismissals: HashSet<(String, String)> = HashSet::new();
        for r in dismiss_rows {
            dismissals.insert(r?);
        }

        let mut candidate_pairs: Vec<CandidatePair> = Vec::new();
        let mut seen_pairs: HashSet<(String, String)> = HashSet::new();

        // Helper to register a candidate pair
        let mut add_pair = |a: &str, b: &str, conf: f64, match_type: &str, details: &str| {
            if a == b {
                return;
            }
            let key = if a < b {
                (a.to_string(), b.to_string())
            } else {
                (b.to_string(), a.to_string())
            };
            if dismissals.contains(&key) {
                return;
            }
            if seen_pairs.insert(key.clone()) {
                candidate_pairs.push(CandidatePair {
                    ref_a_id: key.0,
                    ref_b_id: key.1,
                    confidence: conf,
                    match_type: match_type.to_string(),
                    match_details: details.to_string(),
                });
            }
        };

        // 2. PHASE 1: Canonical Identifier Matching
        // Query explicit reference_identifier table
        let mut ident_stmt = conn.prepare(
            r#"
            SELECT ri.identifier_type, ri.normalized_value, ri.reference_id
            FROM reference_identifier ri
            JOIN reference r ON ri.reference_id = r.id
            WHERE ri.workspace_id = ?1 
              AND ri.deleted_at IS NULL 
              AND r.deleted_at IS NULL
              AND trim(ri.normalized_value) != ''
              -- An ISSN names a journal, not a work: two papers in one journal are not copies.
              AND ri.identifier_type != 'issn'
            ORDER BY ri.identifier_type, ri.normalized_value
            "#,
        )?;

        let mut id_map: HashMap<(String, String), Vec<String>> = HashMap::new();
        let mut ident_rows = ident_stmt.query(params![workspace_id])?;
        while let Some(row) = ident_rows.next()? {
            let id_type: String = row.get(0)?;
            let norm_val: String = row.get(1)?;
            let ref_id: String = row.get(2)?;
            id_map.entry((id_type, norm_val)).or_default().push(ref_id);
        }

        // Also query fallback identifier columns on reference
        let mut ref_ident_stmt = conn.prepare(
            r#"
            SELECT id, doi, arxiv_id, pmid, isbn
            FROM reference
            WHERE workspace_id = ?1 AND deleted_at IS NULL
            "#,
        )?;
        let mut ref_ident_rows = ref_ident_stmt.query(params![workspace_id])?;
        while let Some(row) = ref_ident_rows.next()? {
            let ref_id: String = row.get(0)?;
            let doi: Option<String> = row.get(1)?;
            let arxiv: Option<String> = row.get(2)?;
            let pmid: Option<String> = row.get(3)?;
            let isbn: Option<String> = row.get(4)?;

            if let Some(d) = doi {
                let norm = normalize_identifier("doi", &d);
                if !norm.is_empty() {
                    id_map.entry(("doi".to_string(), norm)).or_default().push(ref_id.clone());
                }
            }
            if let Some(a) = arxiv {
                let norm = normalize_identifier("arxiv", &a);
                if !norm.is_empty() {
                    id_map.entry(("arxiv".to_string(), norm)).or_default().push(ref_id.clone());
                }
            }
            if let Some(p) = pmid {
                let norm = normalize_identifier("pmid", &p);
                if !norm.is_empty() {
                    id_map.entry(("pmid".to_string(), norm)).or_default().push(ref_id.clone());
                }
            }
            if let Some(i) = isbn {
                let norm = normalize_identifier("isbn", &i);
                if !norm.is_empty() {
                    id_map.entry(("isbn".to_string(), norm)).or_default().push(ref_id);
                }
            }
        }

        for ((id_type, norm_val), mut ref_ids) in id_map {
            ref_ids.sort();
            ref_ids.dedup();
            if ref_ids.len() >= 2 {
                for i in 0..ref_ids.len() {
                    for j in (i + 1)..ref_ids.len() {
                        add_pair(
                            &ref_ids[i],
                            &ref_ids[j],
                            1.0,
                            "identifier",
                            &format!("Shared {}: {}", id_type.to_uppercase(), norm_val),
                        );
                    }
                }
            }
        }

        // 3. PHASE 2: Title + First Author + Year with Fuzzy Tolerance
        // Load first creators for all active references
        let mut creator_stmt = conn.prepare(
            r#"
            SELECT c.reference_id, coalesce(c.literal_name, trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))), c.last_name
            FROM creator c
            WHERE c.workspace_id = ?1 AND c.deleted_at IS NULL AND c.position = 0
            "#,
        )?;
        let mut author_map: HashMap<String, String> = HashMap::new();
        let mut creator_rows = creator_stmt.query(params![workspace_id])?;
        while let Some(row) = creator_rows.next()? {
            let ref_id: String = row.get(0)?;
            let raw_full: Option<String> = row.get(1)?;
            let last_name: Option<String> = row.get(2)?;
            let author_norm = if let Some(last) = last_name {
                normalize_author(&last)
            } else if let Some(full) = raw_full {
                normalize_author(&full)
            } else {
                String::new()
            };
            author_map.insert(ref_id, author_norm);
        }

        // Load reference metadata
        let mut meta_stmt = conn.prepare(
            r#"
            SELECT id, title, date, volume, doi, item_type, arxiv_id, publication_title
            FROM reference
            WHERE workspace_id = ?1 AND deleted_at IS NULL
            "#,
        )?;

        let mut items_meta: Vec<RefMeta> = Vec::new();
        let mut meta_rows = meta_stmt.query(params![workspace_id])?;
        while let Some(row) = meta_rows.next()? {
            let id: String = row.get(0)?;
            let raw_title: String = row.get(1)?;
            let date_str: Option<String> = row.get(2)?;
            let year_str: Option<String> = row.get(3)?;
            let doi: Option<String> = row.get(4)?;

            let item_type: String = row.get(5)?;
            let arxiv: Option<String> = row.get(6)?;
            let journal: Option<String> = row.get(7)?;
            let preprint = crate::integrity::source_hints::preprint::detect(
                &item_type,
                doi.as_deref(),
                arxiv.as_deref(),
                journal.as_deref(),
                false,
            )
            .is_some();

            let norm_title = normalize_title(&raw_title);
            let author = author_map.get(&id).cloned().unwrap_or_default();
            let year = extract_year_int(date_str.as_deref(), year_str.as_deref());

            items_meta.push(RefMeta {
                id,
                raw_title,
                norm_title,
                author,
                year,
                doi,
                preprint,
            });
        }

        // A preprint and its published version have different DOIs. What the person linked comes
        // first, then pairs with the same first author, the same title and years one apart at most.
        let mut linked_stmt = conn.prepare(
            "SELECT rr.source_reference_id, rr.target_reference_id FROM reference_relation rr \
             JOIN reference a ON a.id = rr.source_reference_id AND a.deleted_at IS NULL \
             JOIN reference b ON b.id = rr.target_reference_id AND b.deleted_at IS NULL \
             WHERE rr.workspace_id = ?1 AND rr.relation_type = 'preprint-of' \
             AND rr.deleted_at IS NULL",
        )?;
        let mut linked_rows = linked_stmt.query(params![workspace_id])?;
        while let Some(row) = linked_rows.next()? {
            let preprint: String = row.get(0)?;
            let published: String = row.get(1)?;
            add_pair(
                &preprint,
                &published,
                1.0,
                "preprint_published",
                "Linked as a preprint and its published version",
            );
        }

        let mut published_by_author: HashMap<&str, Vec<usize>> = HashMap::new();
        for (idx, item) in items_meta.iter().enumerate() {
            if !item.preprint && !item.author.is_empty() && !item.norm_title.is_empty() {
                published_by_author
                    .entry(item.author.as_str())
                    .or_default()
                    .push(idx);
            }
        }
        for early in items_meta.iter().filter(|i| i.preprint) {
            let Some(year) = early.year else { continue };
            let candidates = published_by_author
                .get(early.author.as_str())
                .map(Vec::as_slice)
                .unwrap_or_default();
            for &idx in candidates {
                let late = &items_meta[idx];
                let close_year = late.year.is_some_and(|y| (y - year).abs() <= 1);
                if !close_year || early.norm_title.len().abs_diff(late.norm_title.len()) > 15 {
                    continue;
                }
                let similarity = string_similarity(&early.norm_title, &late.norm_title);
                if similarity >= 0.85 {
                    let confidence = 0.72 + similarity * 0.23;
                    if confidence >= min_conf {
                        add_pair(
                            &early.id,
                            &late.id,
                            confidence,
                            "preprint_published",
                            "A preprint and a published version: same first author and title",
                        );
                    }
                }
            }
        }

        // Indexing:
        // A. Exact normalized title index
        let mut exact_title_index: HashMap<String, Vec<usize>> = HashMap::new();
        // B. Same primary author + Year bucket index for fuzzy candidates
        let mut author_year_index: HashMap<(String, i32), Vec<usize>> = HashMap::new();
        // C. Fallback for items with no author: first 8 chars of title + Year
        let mut no_author_index: HashMap<(String, Option<i32>), Vec<usize>> = HashMap::new();

        for (idx, item) in items_meta.iter().enumerate() {
            if item.norm_title.is_empty() {
                continue;
            }
            exact_title_index
                .entry(item.norm_title.clone())
                .or_default()
                .push(idx);

            if !item.author.is_empty() {
                if let Some(yr) = item.year {
                    author_year_index
                        .entry((item.author.clone(), yr))
                        .or_default()
                        .push(idx);
                }
            } else {
                let first_word = item
                    .norm_title
                    .split_whitespace()
                    .next()
                    .unwrap_or("")
                    .to_string();
                if first_word.len() >= 3 {
                    no_author_index
                        .entry((first_word, item.year))
                        .or_default()
                        .push(idx);
                }
            }
        }

        // Compare exact title matches
        for (_title, indices) in exact_title_index {
            if indices.len() < 2 {
                continue;
            }
            for i in 0..indices.len() {
                for j in (i + 1)..indices.len() {
                    let a = &items_meta[indices[i]];
                    let b = &items_meta[indices[j]];

                    let same_author = !a.author.is_empty()
                        && !b.author.is_empty()
                        && (a.author == b.author || levenshtein_distance(&a.author, &b.author) <= 1);
                    let same_year = match (a.year, b.year) {
                        (Some(ya), Some(yb)) => (ya - yb).abs() <= 1,
                        _ => false,
                    };

                    let (conf, details) = if same_author && same_year {
                        (0.98, "Identical title, matching author & year".to_string())
                    } else if same_author {
                        (0.95, "Identical title, matching author".to_string())
                    } else if same_year {
                        (0.92, "Identical title, matching year".to_string())
                    } else if a.norm_title.len() >= 15 {
                        (0.88, "Identical long title".to_string())
                    } else {
                        (0.80, "Identical title".to_string())
                    };

                    if conf >= min_conf {
                        add_pair(
                            &a.id,
                            &b.id,
                            conf,
                            "title_author_year",
                            &details,
                        );
                    }
                }
            }
        }

        // Compare fuzzy candidates inside author + year buckets
        for ((_author, _year), indices) in author_year_index {
            if indices.len() < 2 {
                continue;
            }
            for i in 0..indices.len() {
                for j in (i + 1)..indices.len() {
                    let a = &items_meta[indices[i]];
                    let b = &items_meta[indices[j]];

                    // If identical title, already handled above
                    if a.norm_title == b.norm_title {
                        continue;
                    }

                    // Fast length filter
                    if a.norm_title.len().abs_diff(b.norm_title.len()) > 15 {
                        continue;
                    }

                    // Check title similarity
                    let sim = string_similarity(&a.norm_title, &b.norm_title);
                    if sim >= 0.85 {
                        let conf = 0.72 + (sim * 0.23);
                        let details = format!(
                            "Matching author & year, fuzzy title ({:.0}% similarity)",
                            sim * 100.0
                        );
                        if conf >= min_conf {
                            add_pair(&a.id, &b.id, conf, "title_fuzzy", &details);
                        }
                    }
                }
            }
        }

        // Compare fuzzy candidates with no author
        for ((_first_word, _year), indices) in no_author_index {
            if indices.len() < 2 {
                continue;
            }
            for i in 0..indices.len() {
                for j in (i + 1)..indices.len() {
                    let a = &items_meta[indices[i]];
                    let b = &items_meta[indices[j]];

                    if a.norm_title == b.norm_title {
                        continue;
                    }

                    if a.norm_title.len().abs_diff(b.norm_title.len()) > 10 {
                        continue;
                    }

                    let sim = string_similarity(&a.norm_title, &b.norm_title);
                    if sim >= 0.90 {
                        let conf = 0.70 + (sim * 0.20);
                        let details = format!(
                            "Fuzzy title without author ({:.0}% similarity)",
                            sim * 100.0
                        );
                        if conf >= min_conf {
                            add_pair(&a.id, &b.id, conf, "title_fuzzy", &details);
                        }
                    }
                }
            }
        }

        // 4. Cluster candidate pairs into DuplicateGroup components using Disjoint-Set / Union-Find
        let mut parent: HashMap<String, String> = HashMap::new();
        fn find(parent: &mut HashMap<String, String>, x: &str) -> String {
            let p = parent.entry(x.to_string()).or_insert_with(|| x.to_string()).clone();
            if p == x {
                x.to_string()
            } else {
                let root = find(parent, &p);
                parent.insert(x.to_string(), root.clone());
                root
            }
        }

        fn union(parent: &mut HashMap<String, String>, a: &str, b: &str) {
            let root_a = find(parent, a);
            let root_b = find(parent, b);
            if root_a != root_b {
                parent.insert(root_b, root_a);
            }
        }

        for pair in &candidate_pairs {
            union(&mut parent, &pair.ref_a_id, &pair.ref_b_id);
        }

        // Group items and determine aggregate confidence and reason
        let mut cluster_items: HashMap<String, HashSet<String>> = HashMap::new();
        let mut cluster_conf: HashMap<String, f64> = HashMap::new();
        let mut cluster_type: HashMap<String, String> = HashMap::new();
        let mut cluster_details: HashMap<String, String> = HashMap::new();

        for pair in &candidate_pairs {
            let root = find(&mut parent, &pair.ref_a_id);
            let items = cluster_items.entry(root.clone()).or_default();
            items.insert(pair.ref_a_id.clone());
            items.insert(pair.ref_b_id.clone());

            let curr_conf = cluster_conf.entry(root.clone()).or_insert(0.0);
            if pair.confidence > *curr_conf {
                *curr_conf = pair.confidence;
                cluster_type.insert(root.clone(), pair.match_type.clone());
                cluster_details.insert(root.clone(), pair.match_details.clone());
            }
        }

        // Fetch ItemSummary for each reference in clusters
        let mut all_cluster_ref_ids: HashSet<String> = HashSet::new();
        for set in cluster_items.values() {
            all_cluster_ref_ids.extend(set.iter().cloned());
        }

        let mut summary_map: HashMap<String, ItemSummary> = HashMap::new();
        if !all_cluster_ref_ids.is_empty() {
            let all_ids: Vec<String> = all_cluster_ref_ids.into_iter().collect();
            for chunk in all_ids.chunks(200) {
                let placeholders = chunk.iter().map(|_| "?").collect::<Vec<_>>().join(",");

                let summary_sql = format!(
                    r#"
                    SELECT
                        r.id,
                        r.workspace_id,
                        r.item_type,
                        r.title,
                        coalesce((
                            SELECT group_concat(coalesce(c.literal_name, trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))), ', ')
                            FROM creator c
                            WHERE c.reference_id = r.id AND c.deleted_at IS NULL
                            ORDER BY c.position ASC
                        ), '') as creators_summary,
                        r.date,
                        r.publication_title,
                        r.citation_key,
                        r.doi,
                        r.status,
                        coalesce((
                            SELECT json_group_array(t.name)
                            FROM reference_tag rt
                            JOIN tag t ON rt.tag_id = t.id
                            WHERE rt.reference_id = r.id AND rt.deleted_at IS NULL
                        ), '[]') as tags_json,
                        coalesce((
                            SELECT json_group_array(ci.collection_id)
                            FROM collection_item ci
                            WHERE ci.reference_id = r.id AND ci.deleted_at IS NULL
                        ), '[]') as collections_json,
                        (
                            SELECT count(*)
                            FROM attachment a
                            WHERE a.reference_id = r.id AND a.deleted_at IS NULL
                        ) as attachments_count,
                        r.created_at,
                        r.updated_at
                    FROM reference r
                    WHERE r.id IN ({placeholders}) AND r.deleted_at IS NULL
                    "#
                );

                let mut summary_stmt = conn.prepare(&summary_sql)?;
                let mut params_vec: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();
                for id in chunk {
                    params_vec.push(Box::new(id.clone()));
                }

                let params_refs: Vec<&dyn rusqlite::ToSql> =
                    params_vec.iter().map(|b| b.as_ref()).collect();
                let mut summary_rows = summary_stmt.query(params_refs.as_slice())?;

                while let Some(row) = summary_rows.next()? {
                    let tags_json: String = row.get(10)?;
                    let collections_json: String = row.get(11)?;
                    let tags: Vec<String> = serde_json::from_str(&tags_json).unwrap_or_default();
                    let collection_ids: Vec<String> =
                        serde_json::from_str(&collections_json).unwrap_or_default();

                    let summary = ItemSummary {
                        id: row.get(0)?,
                        workspace_id: row.get(1)?,
                        item_type: row.get(2)?,
                        title: row.get(3)?,
                        creators_summary: row.get(4)?,
                        date: row.get(5)?,
                        publication_title: row.get(6)?,
                        citation_key: row.get(7)?,
                        doi: row.get(8)?,
                        status: row.get(9)?,
                        tags,
                        collection_ids,
                        attachments_count: row.get(12)?,
                        created_at: row.get(13)?,
                        updated_at: row.get(14)?,
                    };
                    summary_map.insert(summary.id.clone(), summary);
                }
            }
        }

        // Construct final DuplicateGroup objects
        let mut groups: Vec<DuplicateGroup> = Vec::new();
        for (root, ids) in cluster_items {
            let mut items: Vec<ItemSummary> = Vec::new();
            for id in ids {
                if let Some(sum) = summary_map.get(&id) {
                    items.push(sum.clone());
                }
            }

            if items.len() >= 2 {
                let confidence = cluster_conf.get(&root).copied().unwrap_or(0.85);
                let match_type = cluster_type
                    .get(&root)
                    .cloned()
                    .unwrap_or_else(|| "fuzzy".to_string());
                let match_details = cluster_details
                    .get(&root)
                    .cloned()
                    .unwrap_or_else(|| "Potential duplicate detected".to_string());

                groups.push(DuplicateGroup {
                    id: format!("dup-group-{}", root),
                    items,
                    confidence,
                    match_type,
                    match_details,
                });
            }
        }

        // Sort groups by confidence descending, then by number of items descending
        groups.sort_by(|a, b| {
            b.confidence
                .partial_cmp(&a.confidence)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| b.items.len().cmp(&a.items.len()))
        });

        Ok(groups)
    })
}

/// Dismisses a pair of references as "Not a duplicate" and remembers this dismissal permanently.
pub fn dismiss_duplicate(db: &Db, input: DismissDuplicateInput) -> Result<(), AppError> {
    if input.workspace_id.trim().is_empty() {
        return Err(AppError::Validation(
            "Workspace ID cannot be empty".to_string(),
        ));
    }
    if input.reference_a_id == input.reference_b_id {
        return Err(AppError::Validation(
            "Cannot dismiss duplicate against itself".to_string(),
        ));
    }

    let (a, b) = if input.reference_a_id < input.reference_b_id {
        (input.reference_a_id, input.reference_b_id)
    } else {
        (input.reference_b_id, input.reference_a_id)
    };

    let id = generate_uuidv7();
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    db.with_writer(|conn| {
        conn.execute(
            r#"
            INSERT OR IGNORE INTO duplicate_dismissal (
                id, workspace_id, reference_a_id, reference_b_id, created_at, hlc
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6);
            "#,
            params![id, input.workspace_id, a, b, now, hlc],
        )?;
        Ok(())
    })
}

/// Lists all duplicate dismissals for a workspace.
pub fn list_duplicate_dismissals(
    db: &Db,
    workspace_id: &str,
) -> Result<Vec<DuplicateDismissal>, AppError> {
    db.with_reader(|conn| {
        let mut stmt = conn.prepare(
            r#"
            SELECT id, workspace_id, reference_a_id, reference_b_id, created_at, hlc
            FROM duplicate_dismissal
            WHERE workspace_id = ?1
            ORDER BY created_at DESC;
            "#,
        )?;
        let rows = stmt.query_map(params![workspace_id], |row| {
            Ok(DuplicateDismissal {
                id: row.get(0)?,
                workspace_id: row.get(1)?,
                reference_a_id: row.get(2)?,
                reference_b_id: row.get(3)?,
                created_at: row.get(4)?,
                hlc: row.get(5)?,
            })
        })?;

        let mut list = Vec::new();
        for r in rows {
            list.push(r?);
        }
        Ok(list)
    })
}

/// Merges a secondary reference into a primary reference.
/// Preserves attachments, notes, tags, collections, annotations, highlight cards, source records.
/// Applies per-field choices to the primary reference.
/// Soft-deletes secondary reference and records a complete merge log entry with snapshot for undo.
pub fn merge_references(db: &Db, input: MergeReferencesInput) -> Result<MergeResult, AppError> {
    if input.workspace_id.trim().is_empty() {
        return Err(AppError::Validation(
            "Workspace ID cannot be empty".to_string(),
        ));
    }
    if input.primary_reference_id == input.secondary_reference_id {
        return Err(AppError::Validation(
            "Primary and secondary references cannot be identical".to_string(),
        ));
    }

    // 1. Fetch complete ItemDetail for secondary reference and original primary reference
    let secondary_detail = crate::db::references::get_item(db, &input.secondary_reference_id)?;
    let primary_detail = crate::db::references::get_item(db, &input.primary_reference_id)?;

    if primary_detail.reference.workspace_id != input.workspace_id
        || secondary_detail.reference.workspace_id != input.workspace_id
    {
        return Err(AppError::Validation(
            "References do not belong to the specified workspace".to_string(),
        ));
    }

    let merge_log_id = generate_uuidv7();
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    let secondary_snapshot_json = serde_json::to_string(&secondary_detail)
        .map_err(|e| AppError::Internal(format!("Failed to serialize secondary snapshot: {e}")))?;
    let field_choices_json = serde_json::to_string(&input.field_choices)
        .map_err(|e| AppError::Internal(format!("Failed to serialize field choices: {e}")))?;

    db.with_writer(|conn| {
        let tx = conn.transaction()?;

        // A. Re-parent attachments
        tx.execute(
            r#"
            UPDATE attachment
            SET reference_id = ?1, updated_at = ?2, hlc = ?3
            WHERE reference_id = ?4;
            "#,
            params![input.primary_reference_id, now, hlc, input.secondary_reference_id],
        )?;

        // B. Re-parent notes
        tx.execute(
            r#"
            UPDATE reference_note
            SET reference_id = ?1, updated_at = ?2, hlc = ?3
            WHERE reference_id = ?4;
            "#,
            params![input.primary_reference_id, now, hlc, input.secondary_reference_id],
        )?;

        // C. Re-parent highlight cards
        tx.execute(
            r#"
            UPDATE highlight_card
            SET reference_id = ?1, updated_at = ?2, hlc = ?3
            WHERE reference_id = ?4;
            "#,
            params![input.primary_reference_id, now, hlc, input.secondary_reference_id],
        )?;

        // D. Merge tags (avoid duplicates)
        for tag in &secondary_detail.tags {
            let tag_row_id = generate_uuidv7();
            tx.execute(
                r#"
                INSERT OR IGNORE INTO reference_tag (id, workspace_id, reference_id, tag_id, created_at, updated_at, deleted_at, hlc)
                VALUES (?1, ?2, ?3, ?4, ?5, ?5, NULL, ?6);
                "#,
                params![tag_row_id, input.workspace_id, input.primary_reference_id, tag.id, now, hlc],
            )?;
        }
        tx.execute(
            "DELETE FROM reference_tag WHERE reference_id = ?1;",
            params![input.secondary_reference_id],
        )?;

        // E. Merge collections (avoid duplicates)
        for col in &secondary_detail.collections {
            let col_row_id = generate_uuidv7();
            tx.execute(
                r#"
                INSERT OR IGNORE INTO collection_item (id, workspace_id, collection_id, reference_id, created_at, updated_at, deleted_at, hlc)
                VALUES (?1, ?2, ?3, ?4, ?5, ?5, NULL, ?6);
                "#,
                params![col_row_id, input.workspace_id, col.id, input.primary_reference_id, now, hlc],
            )?;
        }
        tx.execute(
            "DELETE FROM collection_item WHERE reference_id = ?1;",
            params![input.secondary_reference_id],
        )?;

        // G. Merge canonical identifiers (re-parent if not duplicate)
        for ident in &secondary_detail.identifiers {
            let exists: bool = tx.query_row(
                r#"
                SELECT EXISTS(
                    SELECT 1 FROM reference_identifier 
                    WHERE workspace_id = ?1 AND reference_id = ?2 
                      AND identifier_type = ?3 AND normalized_value = ?4
                      AND deleted_at IS NULL
                );
                "#,
                params![
                    input.workspace_id,
                    input.primary_reference_id,
                    ident.identifier_type,
                    ident.normalized_value
                ],
                |row| row.get(0),
            )?;

            if !exists {
                tx.execute(
                    r#"
                    UPDATE reference_identifier
                    SET reference_id = ?1, updated_at = ?2, hlc = ?3
                    WHERE id = ?4;
                    "#,
                    params![input.primary_reference_id, now, hlc, ident.id],
                )?;
            } else {
                tx.execute(
                    "DELETE FROM reference_identifier WHERE id = ?1;",
                    params![ident.id],
                )?;
            }
        }

        // H. Re-point source records
        tx.execute(
            r#"
            UPDATE source_record
            SET entity_id = ?1, updated_at = ?2, hlc = ?3
            WHERE entity_id = ?4 AND entity_type = 'reference';
            "#,
            params![input.primary_reference_id, now, hlc, input.secondary_reference_id],
        )?;

        // I. Re-point relations. A preprint link between the two is kept aside, so that undoing
        // the merge brings it back.
        tx.execute(
            "UPDATE reference_relation SET deleted_at = ?1, updated_at = ?1, hlc = ?2 \
             WHERE relation_type = 'preprint-of' AND deleted_at IS NULL \
             AND source_reference_id IN (?3, ?4) AND target_reference_id IN (?3, ?4)",
            params![now, hlc, input.primary_reference_id, input.secondary_reference_id],
        )?;
        tx.execute(
            r#"
            UPDATE reference_relation
            SET source_reference_id = ?1, updated_at = ?2, hlc = ?3
            WHERE source_reference_id = ?4 AND target_reference_id != ?1;
            "#,
            params![input.primary_reference_id, now, hlc, input.secondary_reference_id],
        )?;
        tx.execute(
            r#"
            UPDATE reference_relation
            SET target_reference_id = ?1, updated_at = ?2, hlc = ?3
            WHERE target_reference_id = ?4 AND source_reference_id != ?1;
            "#,
            params![input.primary_reference_id, now, hlc, input.secondary_reference_id],
        )?;
        tx.execute(
            r#"
            DELETE FROM reference_relation
            WHERE (source_reference_id = ?1 OR target_reference_id = ?1)
              AND NOT (relation_type = 'preprint-of'
                       AND source_reference_id IN (?1, ?2) AND target_reference_id IN (?1, ?2));
            "#,
            params![input.secondary_reference_id, input.primary_reference_id],
        )?;

        // J. Apply field choices to primary reference
        let fc = &input.field_choices;
        let p_ref = &primary_detail.reference;

        let title = fc.title.as_deref().unwrap_or(&p_ref.title);
        let item_type = fc.item_type.as_deref().unwrap_or(&p_ref.item_type);
        let abstract_text = fc.abstract_text.as_ref().or(p_ref.abstract_text.as_ref());
        let pub_title = fc.publication_title.as_ref().or(p_ref.publication_title.as_ref());
        let date = fc.date.as_ref().or(p_ref.date.as_ref());
        let volume = fc.volume.as_ref().or(p_ref.volume.as_ref());
        let issue = fc.issue.as_ref().or(p_ref.issue.as_ref());
        let pages = fc.pages.as_ref().or(p_ref.pages.as_ref());
        let publisher = fc.publisher.as_ref().or(p_ref.publisher.as_ref());
        let language = fc.language.as_ref().or(p_ref.language.as_ref());
        let doi = fc.doi.as_ref().or(p_ref.doi.as_ref());
        let isbn = fc.isbn.as_ref().or(p_ref.isbn.as_ref());
        let arxiv_id = fc.arxiv_id.as_ref().or(p_ref.arxiv_id.as_ref());
        let pmid = fc.pmid.as_ref().or(p_ref.pmid.as_ref());
        let url = fc.url.as_ref().or(p_ref.url.as_ref());
        let citation_key = fc.citation_key.as_ref().or(p_ref.citation_key.as_ref());
        let extra_fields = fc.extra_fields.as_ref().or(p_ref.extra_fields.as_ref());

        tx.execute(
            r#"
            UPDATE reference
            SET title = ?1,
                item_type = ?2,
                abstract = ?3,
                publication_title = ?4,
                date = ?5,
                volume = ?6,
                issue = ?7,
                pages = ?8,
                publisher = ?9,
                language = ?10,
                doi = ?11,
                isbn = ?12,
                arxiv_id = ?13,
                pmid = ?14,
                url = ?15,
                citation_key = ?16,
                extra_fields = ?17,
                updated_at = ?18,
                hlc = ?19
            WHERE id = ?20;
            "#,
            params![
                title,
                item_type,
                abstract_text,
                pub_title,
                date,
                volume,
                issue,
                pages,
                publisher,
                language,
                doi,
                isbn,
                arxiv_id,
                pmid,
                url,
                citation_key,
                extra_fields,
                now,
                hlc,
                input.primary_reference_id
            ],
        )?;

        // K. Soft-delete secondary reference
        tx.execute(
            r#"
            UPDATE reference
            SET deleted_at = ?1, updated_at = ?1, hlc = ?2
            WHERE id = ?3;
            "#,
            params![now, hlc, input.secondary_reference_id],
        )?;

        // L. Record in merge_log
        tx.execute(
            r#"
            INSERT INTO merge_log (
                id, workspace_id, primary_reference_id, merged_reference_id,
                merged_snapshot_json, field_choices_json, merged_at, hlc
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8);
            "#,
            params![
                merge_log_id,
                input.workspace_id,
                input.primary_reference_id,
                input.secondary_reference_id,
                secondary_snapshot_json,
                field_choices_json,
                now,
                hlc
            ],
        )?;

        // M. Remove any dismissal pair involving primary and secondary
        let (a, b) = if input.primary_reference_id < input.secondary_reference_id {
            (&input.primary_reference_id, &input.secondary_reference_id)
        } else {
            (&input.secondary_reference_id, &input.primary_reference_id)
        };
        tx.execute(
            r#"
            DELETE FROM duplicate_dismissal
            WHERE workspace_id = ?1 AND reference_a_id = ?2 AND reference_b_id = ?3;
            "#,
            params![input.workspace_id, a, b],
        )?;

        tx.commit()?;
        Ok(())
    })?;

    let updated_primary = crate::db::references::get_item(db, &input.primary_reference_id)?;
    Ok(MergeResult {
        merge_log_id,
        primary_item: updated_primary,
    })
}

/// Undoes a previous merge using the saved snapshot in merge_log.
pub fn undo_merge(db: &Db, workspace_id: &str, merge_log_id: &str) -> Result<ItemDetail, AppError> {
    let (primary_id, secondary_id, snapshot_json) = db.with_reader(|conn| {
        let mut stmt = conn.prepare(
            r#"
            SELECT primary_reference_id, merged_reference_id, merged_snapshot_json
            FROM merge_log
            WHERE id = ?1 AND workspace_id = ?2;
            "#,
        )?;
        stmt.query_row(params![merge_log_id, workspace_id], |row| {
            let p: String = row.get(0)?;
            let s: String = row.get(1)?;
            let snap: String = row.get(2)?;
            Ok((p, s, snap))
        })
        .optional()?
        .ok_or_else(|| AppError::NotFound {
            entity: "merge_log",
            id: merge_log_id.to_string(),
        })
    })?;

    let secondary_detail: ItemDetail = serde_json::from_str(&snapshot_json)
        .map_err(|e| AppError::Internal(format!("Failed to deserialize snapshot: {e}")))?;

    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    db.with_writer(|conn| {
        let tx = conn.transaction()?;

        // 1. Restore secondary reference
        tx.execute(
            r#"
            UPDATE reference
            SET deleted_at = NULL, updated_at = ?1, hlc = ?2
            WHERE id = ?3;
            "#,
            params![now, hlc, secondary_id],
        )?;

        // 2. Re-point secondary attachments back
        for att in &secondary_detail.attachments {
            tx.execute(
                r#"
                UPDATE attachment
                SET reference_id = ?1, updated_at = ?2, hlc = ?3
                WHERE id = ?4;
                "#,
                params![secondary_id, now, hlc, att.id],
            )?;
        }

        // 3. Re-point secondary notes back
        for note in &secondary_detail.notes {
            tx.execute(
                r#"
                UPDATE reference_note
                SET reference_id = ?1, updated_at = ?2, hlc = ?3
                WHERE id = ?4;
                "#,
                params![secondary_id, now, hlc, note.id],
            )?;
        }

        // 4. Re-point highlight cards back
        tx.execute(
            r#"
            UPDATE highlight_card
            SET reference_id = ?1, updated_at = ?2, hlc = ?3
            WHERE attachment_id IN (
                SELECT id FROM attachment WHERE reference_id = ?1
            );
            "#,
            params![secondary_id, now, hlc],
        )?;

        // 5. Restore secondary tags
        for tag in &secondary_detail.tags {
            let tag_row_id = generate_uuidv7();
            tx.execute(
                r#"
                INSERT OR IGNORE INTO reference_tag (id, workspace_id, reference_id, tag_id, created_at, updated_at, deleted_at, hlc)
                VALUES (?1, ?2, ?3, ?4, ?5, ?5, NULL, ?6);
                "#,
                params![tag_row_id, workspace_id, secondary_id, tag.id, now, hlc],
            )?;
        }

        // 6. Restore secondary collections
        for col in &secondary_detail.collections {
            let col_row_id = generate_uuidv7();
            tx.execute(
                r#"
                INSERT OR IGNORE INTO collection_item (id, workspace_id, collection_id, reference_id, created_at, updated_at, deleted_at, hlc)
                VALUES (?1, ?2, ?3, ?4, ?5, ?5, NULL, ?6);
                "#,
                params![col_row_id, workspace_id, col.id, secondary_id, now, hlc],
            )?;
        }

        // 7. Bring back a preprint link the merge set aside
        tx.execute(
            "UPDATE reference_relation SET deleted_at = NULL, updated_at = ?1, hlc = ?2 \
             WHERE relation_type = 'preprint-of' \
             AND source_reference_id IN (?3, ?4) AND target_reference_id IN (?3, ?4) \
             AND deleted_at = (SELECT merged_at FROM merge_log WHERE id = ?5)",
            params![now, hlc, primary_id, secondary_id, merge_log_id],
        )?;

        // 8. Delete merge log entry
        tx.execute(
            "DELETE FROM merge_log WHERE id = ?1;",
            params![merge_log_id],
        )?;

        tx.commit()?;
        Ok(())
    })?;

    crate::db::references::get_item(db, &primary_id)
}

/// Lists merge log entries for a workspace.
pub fn list_merge_logs(db: &Db, workspace_id: &str) -> Result<Vec<MergeLogEntry>, AppError> {
    db.with_reader(|conn| {
        let mut stmt = conn.prepare(
            r#"
            SELECT id, workspace_id, primary_reference_id, merged_reference_id,
                   merged_snapshot_json, field_choices_json, merged_at, hlc
            FROM merge_log
            WHERE workspace_id = ?1
            ORDER BY merged_at DESC;
            "#,
        )?;

        let rows = stmt.query_map(params![workspace_id], |row| {
            Ok(MergeLogEntry {
                id: row.get(0)?,
                workspace_id: row.get(1)?,
                primary_reference_id: row.get(2)?,
                merged_reference_id: row.get(3)?,
                merged_snapshot_json: row.get(4)?,
                field_choices_json: row.get(5)?,
                merged_at: row.get(6)?,
                hlc: row.get(7)?,
            })
        })?;

        let mut list = Vec::new();
        for r in rows {
            list.push(r?);
        }
        Ok(list)
    })
}
