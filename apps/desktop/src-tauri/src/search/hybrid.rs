// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Search by words and by meaning together.
//!
//! The keyword search (FTS5, BM25) and the vector search each give a ranked list. They are merged
//! by reciprocal rank fusion: a result's score is the sum, over the lists it is in, of
//! `1 / (k + rank)` with `k = 60`. A result near the top of both lists beats one at the top of a
//! single list, and neither list's raw scores (which are not comparable) are used.
//!
//! Without the model, or with a query that is only filters, this is exactly the keyword search.

use crate::error::AppError;
use crate::models::{MatchedBy, SearchResponse, SearchResultItem, SearchScope};
use crate::search::embedding::sources::{self, SourceKind};
use crate::search::embedding::EmbeddingRuntime;
use crate::search::parser::ParsedSearchQuery;
use crate::search::provider::{reference_filters, SearchProvider, SqliteFtsSearchProvider};
use rusqlite::{params, Connection, OptionalExtension};
use std::collections::HashMap;
use std::sync::Arc;
use std::time::Instant;

/// The constant in reciprocal rank fusion. Larger values flatten the difference between ranks.
pub const RRF_K: f64 = 60.0;

/// How many passages the vector search is asked for.
const NEAREST: usize = 60;

/// The furthest a passage may be from the question, as cosine distance, and still count as a
/// match by meaning. Nearer than this is "about the same thing" for this model; further is a
/// nearest neighbour that is not a match. Chosen on the fixture set in `docs/ai.md`.
pub const MAX_DISTANCE: f64 = 0.42;

const SNIPPET_CHARS: usize = 220;

pub struct HybridSearchProvider {
    runtime: Arc<EmbeddingRuntime>,
    keyword: SqliteFtsSearchProvider,
}

impl HybridSearchProvider {
    pub fn new(runtime: Arc<EmbeddingRuntime>) -> Self {
        Self {
            runtime,
            keyword: SqliteFtsSearchProvider::new(),
        }
    }
}

fn scope_of(kind: SourceKind) -> Option<SearchScope> {
    match kind {
        SourceKind::PdfPages => Some(SearchScope::PdfText),
        SourceKind::Highlight => Some(SearchScope::Highlight),
        SourceKind::Note => Some(SearchScope::Note),
        SourceKind::Page => Some(SearchScope::Page),
        SourceKind::Reference => Some(SearchScope::Library),
        // Canvas cards are indexed for AI retrieval; search has no place to show them.
        SourceKind::CanvasCard => None,
    }
}

fn scope_name(scope: &SearchScope) -> &'static str {
    match scope {
        SearchScope::Library => "library",
        SearchScope::PdfText => "pdf_text",
        SearchScope::Highlight => "highlight",
        SearchScope::Note => "note",
        SearchScope::Page => "page",
    }
}

fn escape_html(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn snippet_of(text: &str) -> String {
    let flat: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut short: String = flat.chars().take(SNIPPET_CHARS).collect();
    if flat.chars().count() > SNIPPET_CHARS {
        short.push_str("...");
    }
    escape_html(&short)
}

impl HybridSearchProvider {
    /// Passages near the question in meaning, as results, nearest first. Empty when search by
    /// meaning is not ready or the query has no words to read.
    fn by_meaning(
        &self,
        conn: &Connection,
        workspace_id: &str,
        query: &ParsedSearchQuery,
    ) -> Result<Vec<SearchResultItem>, AppError> {
        let Some(embedder) = self.runtime.embedder() else {
            return Ok(Vec::new());
        };
        let question = query
            .phrases
            .iter()
            .chain(query.terms.iter())
            .cloned()
            .collect::<Vec<_>>()
            .join(" ");
        if question.trim().is_empty() {
            return Ok(Vec::new());
        }
        let vector = match embedder.embed_query(&question) {
            Ok(v) => v,
            Err(e) => {
                log::warn!("Search by meaning could not read the question: {e}");
                return Ok(Vec::new());
            }
        };
        let near = self.runtime.with_store(|store| {
            let mut found = Vec::new();
            for (key, distance) in store.nearest(&vector, NEAREST, None)? {
                if distance <= MAX_DISTANCE {
                    if let Some(chunk) = store.chunk(key)? {
                        found.push((chunk, distance));
                    }
                }
            }
            Ok(found)
        });
        let near = match near {
            Some(Ok(near)) => near,
            Some(Err(e)) => {
                log::warn!("Search by meaning failed: {e}");
                return Ok(Vec::new());
            }
            None => return Ok(Vec::new()),
        };

        let mut results: Vec<SearchResultItem> = Vec::new();
        let mut seen: HashMap<String, ()> = HashMap::new();
        for (chunk, distance) in near {
            if chunk.workspace_id != workspace_id {
                continue;
            }
            let Some(kind) = SourceKind::parse(&chunk.source_type) else {
                continue;
            };
            let Some(scope) = scope_of(kind) else {
                continue;
            };
            if !query.scopes.contains(&scope) {
                continue;
            }
            let id = match kind {
                SourceKind::PdfPages => format!(
                    "{}:{}",
                    chunk.attachment_id.as_deref().unwrap_or(&chunk.source_id),
                    chunk.page_number.unwrap_or(0)
                ),
                _ => chunk.source_id.clone(),
            };
            if seen.contains_key(&format!("{}:{id}", scope_name(&scope))) {
                continue;
            }
            // The passage must still be there, unchanged since it was indexed.
            let Some(loaded) =
                sources::load_for_passage(conn, kind, &chunk.source_id, chunk.page_number)?
            else {
                continue;
            };
            let Some(text) =
                sources::passage_text(&loaded, chunk.page_number, chunk.char_start, chunk.char_end)
            else {
                continue;
            };
            if sources::text_hash(&text) != chunk.text_hash {
                continue;
            }
            if scope == SearchScope::Library
                && !paper_passes_filters(conn, workspace_id, &chunk.source_id, query)?
            {
                continue;
            }
            let Some((title, subtitle, date)) = describe(conn, kind, &chunk)? else {
                continue;
            };
            seen.insert(format!("{}:{id}", scope_name(&scope)), ());
            results.push(SearchResultItem {
                id,
                entity_type: scope,
                title,
                subtitle: Some(subtitle),
                snippet: Some(snippet_of(&text)),
                page_number: chunk.page_number.map(|p| p as i32),
                reference_id: chunk.reference_id.clone(),
                attachment_id: chunk.attachment_id.clone(),
                annotation_id: (kind == SourceKind::Highlight).then(|| chunk.source_id.clone()),
                score: distance,
                date,
                tags: Vec::new(),
                matched_by: MatchedBy::Meaning,
            });
        }
        Ok(results)
    }
}

fn paper_passes_filters(
    conn: &Connection,
    workspace_id: &str,
    reference_id: &str,
    query: &ParsedSearchQuery,
) -> Result<bool, AppError> {
    let (filter_sql, values) = reference_filters(query, 3);
    let sql = format!(
        "SELECT 1 FROM reference r WHERE r.id = ?1 AND r.workspace_id = ?2 AND r.deleted_at IS NULL{filter_sql}"
    );
    let mut bound: Vec<&dyn rusqlite::ToSql> = vec![&reference_id, &workspace_id];
    bound.extend(values.iter().map(|v| v.as_ref()));
    Ok(conn
        .query_row(&sql, rusqlite::params_from_iter(bound), |_| Ok(()))
        .optional()?
        .is_some())
}

/// The title, the line under it and the date shown for a result.
fn describe(
    conn: &Connection,
    kind: SourceKind,
    chunk: &crate::search::embedding::store::StoredChunk,
) -> Result<Option<(String, String, Option<String>)>, AppError> {
    let page = chunk.page_number.unwrap_or(0);
    Ok(match kind {
        SourceKind::PdfPages => conn
            .query_row(
                "SELECT coalesce(r.title, a.filename), a.created_at FROM attachment a \
                 LEFT JOIN reference r ON r.id = a.reference_id WHERE a.id = ?1",
                params![chunk.source_id],
                |r| Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?)),
            )
            .optional()?
            .map(|(title, date)| (title, format!("Page {page}"), date)),
        SourceKind::Highlight => conn
            .query_row(
                "SELECT coalesce(r.title, 'Highlight'), an.created_at FROM annotation an \
                 JOIN attachment a ON a.id = an.attachment_id \
                 LEFT JOIN reference r ON r.id = a.reference_id WHERE an.id = ?1",
                params![chunk.source_id],
                |r| Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?)),
            )
            .optional()?
            .map(|(title, date)| (title, format!("Page {page} · Highlight"), date)),
        SourceKind::Note => conn
            .query_row(
                "SELECT coalesce(nullif(n.title, ''), r.title, 'Note'), r.title, n.created_at \
                 FROM reference_note n LEFT JOIN reference r ON r.id = n.reference_id \
                 WHERE n.id = ?1",
                params![chunk.source_id],
                |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, Option<String>>(1)?,
                        r.get::<_, Option<String>>(2)?,
                    ))
                },
            )
            .optional()?
            .map(|(title, paper, date)| {
                (
                    title,
                    paper.map_or_else(|| "Note".to_string(), |t| format!("Note on {t}")),
                    date,
                )
            }),
        SourceKind::Page => conn
            .query_row(
                "SELECT title, updated_at FROM page WHERE id = ?1",
                params![chunk.source_id],
                |r| Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?)),
            )
            .optional()?
            .map(|(title, date)| (title, "Page".to_string(), date)),
        SourceKind::Reference => conn
            .query_row(
                "SELECT title, item_type, date, publication_title FROM reference WHERE id = ?1",
                params![chunk.source_id],
                |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, Option<String>>(2)?,
                        r.get::<_, Option<String>>(3)?,
                    ))
                },
            )
            .optional()?
            .map(|(title, item_type, date, publication)| {
                let mut parts = Vec::new();
                if let Some(year) = date
                    .as_deref()
                    .map(|d| d.trim().chars().take(4).collect::<String>())
                {
                    if !year.is_empty() {
                        parts.push(year);
                    }
                }
                if let Some(p) = publication.filter(|p| !p.is_empty()) {
                    parts.push(p);
                }
                parts.push(item_type);
                (title, parts.join(" · "), date)
            }),
        SourceKind::CanvasCard => None,
    })
}

impl SearchProvider for HybridSearchProvider {
    fn name(&self) -> &'static str {
        "hybrid_fts5_vector"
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
        let by_words = self
            .keyword
            .search(conn, workspace_id, query, usize::MAX >> 1, 0)?
            .results;
        let by_meaning = self.by_meaning(conn, workspace_id, query)?;
        if by_meaning.is_empty() {
            let total_count = by_words.len();
            return Ok(SearchResponse {
                results: by_words.into_iter().skip(offset).take(limit).collect(),
                total_count,
                execution_time_ms: start.elapsed().as_secs_f64() * 1000.0,
            });
        }

        // Reciprocal rank fusion over the two ranked lists.
        struct Entry {
            score: f64,
            item: SearchResultItem,
            words: bool,
            meaning: bool,
        }
        let key =
            |item: &SearchResultItem| format!("{}:{}", scope_name(&item.entity_type), item.id);
        let mut merged: HashMap<String, Entry> = HashMap::new();
        for (rank, item) in by_words.into_iter().enumerate() {
            merged.insert(
                key(&item),
                Entry {
                    score: 1.0 / (RRF_K + rank as f64 + 1.0),
                    item,
                    words: true,
                    meaning: false,
                },
            );
        }
        for (rank, item) in by_meaning.into_iter().enumerate() {
            let gain = 1.0 / (RRF_K + rank as f64 + 1.0);
            match merged.get_mut(&key(&item)) {
                Some(entry) => {
                    entry.score += gain;
                    entry.meaning = true;
                }
                None => {
                    merged.insert(
                        key(&item),
                        Entry {
                            score: gain,
                            item,
                            words: false,
                            meaning: true,
                        },
                    );
                }
            }
        }
        let mut fused: Vec<SearchResultItem> = merged
            .into_values()
            .map(|entry| {
                let mut item = entry.item;
                item.matched_by = match (entry.words, entry.meaning) {
                    (true, true) => MatchedBy::Both,
                    (false, true) => MatchedBy::Meaning,
                    _ => MatchedBy::Words,
                };
                // Lower is better, as for the keyword search.
                item.score = -entry.score;
                item
            })
            .collect();
        fused.sort_by(|a, b| {
            a.score
                .total_cmp(&b.score)
                .then_with(|| b.date.cmp(&a.date))
                .then_with(|| a.id.cmp(&b.id))
        });
        let total_count = fused.len();
        Ok(SearchResponse {
            results: fused.into_iter().skip(offset).take(limit).collect(),
            total_count,
            execution_time_ms: start.elapsed().as_secs_f64() * 1000.0,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::testing::Fx;
    use crate::search::all_scopes;
    use crate::search::embedding::indexer::{index_source, NoPace};
    use crate::search::embedding::model::tests::shared;

    /// (title, body). Each is about one thing, in words a question can avoid.
    const DOCS: [(&str, &str); 12] = [
        ("Feline notes", "Cats purr when they feel content and relaxed, and kittens learn to purr in their first days."),
        ("Quantum errors", "Stabilizer codes detect and correct errors in fragile qubits so quantum computers can run longer."),
        ("Sourdough", "A sourdough starter needs flour and water fed daily; the wild yeast makes the bread rise slowly."),
        ("Heart disease", "Statins lower cholesterol and reduce the risk of heart attacks in older patients."),
        ("Inflation", "Central banks raise interest rates to slow rising consumer prices and cool the economy."),
        ("Glaciers", "Melting glaciers contribute to sea level rise and threaten coastal cities."),
        ("Neural networks", "Backpropagation adjusts the weights of a deep network to minimise the training loss."),
        ("Medieval trade", "Merchants along the Silk Road exchanged spices, silk and ideas between Asia and Europe."),
        ("Sleep research", "Adults who sleep less than six hours show worse memory and slower reaction times."),
        ("Photosynthesis", "Plants convert sunlight, water and carbon dioxide into sugar and oxygen in their chloroplasts."),
        ("Vaccines", "Vaccination trains the immune system to recognise a virus before an infection takes hold."),
        ("Urban transport", "Cities that invest in cycling lanes and trams reduce congestion and air pollution."),
    ];

    /// (question, the title it should find, whether the question shares words with it).
    const QUESTIONS: [(&str, &str, &str); 15] = [
        ("chloroplasts", "Photosynthesis", "words"),
        ("Silk Road", "Medieval trade", "words"),
        ("backpropagation", "Neural networks", "words"),
        (
            "domestic pets making soft sounds when happy",
            "Feline notes",
            "meaning",
        ),
        (
            "protecting quantum hardware from noise",
            "Quantum errors",
            "meaning",
        ),
        (
            "baking loaves using natural fermentation",
            "Sourdough",
            "meaning",
        ),
        (
            "drugs that prevent cardiac events",
            "Heart disease",
            "meaning",
        ),
        (
            "monetary tightening against the cost of living crisis",
            "Inflation",
            "meaning",
        ),
        (
            "ice sheets shrinking and oceans swelling",
            "Glaciers",
            "meaning",
        ),
        (
            "getting too little rest hurts cognition",
            "Sleep research",
            "meaning",
        ),
        (
            "preventing illness by priming the body's defences",
            "Vaccines",
            "meaning",
        ),
        (
            "reducing traffic jams and smog in towns",
            "Urban transport",
            "meaning",
        ),
        ("purr kittens", "Feline notes", "both"),
        ("quantum errors correct", "Quantum errors", "both"),
        ("sourdough bread rise", "Sourdough", "both"),
    ];

    fn library() -> (Fx, Arc<EmbeddingRuntime>) {
        let fx = Fx::new();
        let runtime = EmbeddingRuntime::ready_with(fx.db.paths().library_dir.clone(), shared());
        for (title, body) in DOCS {
            fx.page(title, None, body);
        }
        let live = fx
            .db
            .with_reader(|c| sources::live_sources(c, &fx.ws))
            .unwrap();
        for source in live {
            fx.db
                .with_reader(|c| {
                    index_source(&runtime, c, source.kind, &source.id, &NoPace).expect("indexed");
                    Ok(())
                })
                .unwrap();
        }
        (fx, runtime)
    }

    fn titles(provider: &dyn SearchProvider, fx: &Fx, question: &str) -> Vec<(String, MatchedBy)> {
        let query = ParsedSearchQuery::parse(question, Some(all_scopes()), None);
        provider
            .search_response(fx, &query)
            .results
            .into_iter()
            .map(|r| (r.title, r.matched_by))
            .collect()
    }

    trait Respond {
        fn search_response(&self, fx: &Fx, query: &ParsedSearchQuery) -> SearchResponse;
    }
    impl Respond for &dyn SearchProvider {
        fn search_response(&self, fx: &Fx, query: &ParsedSearchQuery) -> SearchResponse {
            fx.db
                .with_reader(|c| self.search(c, &fx.ws, query, 20, 0))
                .unwrap()
        }
    }

    fn recall_at(provider: &dyn SearchProvider, fx: &Fx, top: usize) -> Vec<(&'static str, bool)> {
        QUESTIONS
            .iter()
            .map(|(question, expected, kind)| {
                let found = titles(provider, fx, question)
                    .iter()
                    .take(top)
                    .any(|(title, _)| title == expected);
                (*kind, found)
            })
            .collect()
    }

    #[test]
    fn meaning_search_beats_keyword_search_on_the_fixture_set() {
        let (fx, runtime) = library();
        let keyword = SqliteFtsSearchProvider::new();
        let hybrid = HybridSearchProvider::new(runtime);
        let (keyword, hybrid): (&dyn SearchProvider, &dyn SearchProvider) = (&keyword, &hybrid);

        let count = |rows: &[(&str, bool)], kind: &str| {
            rows.iter()
                .filter(|(k, found)| *found && (kind.is_empty() || *k == kind))
                .count()
        };
        let by_words = recall_at(keyword, &fx, 3);
        let by_both = recall_at(hybrid, &fx, 3);
        eprintln!(
            "fixture recall in the top 3 (15 questions): keyword {} / hybrid {} \
             (word questions {} / {}, meaning questions {} / {}, both {} / {})",
            count(&by_words, ""),
            count(&by_both, ""),
            count(&by_words, "words"),
            count(&by_both, "words"),
            count(&by_words, "meaning"),
            count(&by_both, "meaning"),
            count(&by_words, "both"),
            count(&by_both, "both"),
        );
        assert_eq!(
            count(&by_both, "words"),
            3,
            "word questions are still found"
        );
        assert_eq!(count(&by_both, "both"), 3);
        assert_eq!(
            count(&by_both, "meaning"),
            9,
            "all nine meaning questions are found, though they share no words with their page"
        );
        assert_eq!(
            count(&by_words, "meaning"),
            0,
            "and keyword search finds none of them"
        );
        assert!(
            count(&by_both, "") >= count(&by_words, "") + 9,
            "hybrid {} against keyword {}",
            count(&by_both, ""),
            count(&by_words, "")
        );
    }

    #[test]
    fn each_result_says_whether_it_matched_by_words_meaning_or_both() {
        let (fx, runtime) = library();
        let hybrid = HybridSearchProvider::new(runtime);
        let provider: &dyn SearchProvider = &hybrid;

        let by_word = titles(provider, &fx, "chloroplasts");
        assert_eq!(by_word[0].0, "Photosynthesis");
        assert!(
            matches!(by_word[0].1, MatchedBy::Words | MatchedBy::Both),
            "the word is in the page, so it matched by words (and perhaps meaning too)"
        );
        let meaning_only = titles(provider, &fx, "drugs that prevent cardiac events");
        assert_eq!(meaning_only[0].0, "Heart disease");
        assert_eq!(meaning_only[0].1, MatchedBy::Meaning);
        let both = titles(provider, &fx, "purr kittens");
        assert_eq!(both[0], ("Feline notes".to_string(), MatchedBy::Both));
    }

    #[test]
    fn nonsense_finds_nothing_by_meaning() {
        let (fx, runtime) = library();
        let hybrid = HybridSearchProvider::new(runtime);
        let provider: &dyn SearchProvider = &hybrid;
        let results = titles(provider, &fx, "zzqx wvvk plorb");
        assert!(
            results.is_empty(),
            "a nearest neighbour that is not a match is not shown: {results:?}"
        );
    }

    #[test]
    fn without_the_model_the_results_are_the_keyword_results() {
        let (fx, _runtime) = library();
        let not_loaded = EmbeddingRuntime::new(fx.db.paths().library_dir.clone(), None);
        let hybrid = HybridSearchProvider::new(not_loaded);
        let keyword = SqliteFtsSearchProvider::new();
        let (hybrid, keyword): (&dyn SearchProvider, &dyn SearchProvider) = (&hybrid, &keyword);
        for question in [
            "chloroplasts",
            "silk road",
            "drugs that prevent cardiac events",
        ] {
            let a = titles(hybrid, &fx, question);
            let b = titles(keyword, &fx, question);
            assert_eq!(a, b, "{question}");
            assert!(a.iter().all(|(_, how)| *how == MatchedBy::Words));
        }
    }

    #[test]
    fn a_trashed_page_is_not_found_even_before_the_index_notices() {
        let (fx, runtime) = library();
        let hybrid = HybridSearchProvider::new(runtime);
        let provider: &dyn SearchProvider = &hybrid;
        assert_eq!(
            titles(provider, &fx, "drugs that prevent cardiac events")[0].0,
            "Heart disease"
        );
        fx.db
            .with_writer(|c| {
                c.execute("UPDATE page SET deleted_at = '2026-12-02T00:00:00.000Z' WHERE title = 'Heart disease'", [])?;
                Ok(())
            })
            .unwrap();
        assert!(titles(provider, &fx, "drugs that prevent cardiac events")
            .iter()
            .all(|(title, _)| title != "Heart disease"));
    }

    #[test]
    fn other_workspaces_never_show_up() {
        let (fx, runtime) = library();
        let other = fx.second_workspace();
        let hybrid = HybridSearchProvider::new(runtime);
        let query = ParsedSearchQuery::parse(
            "drugs that prevent cardiac events",
            Some(all_scopes()),
            None,
        );
        let response = fx
            .db
            .with_reader(|c| hybrid.search(c, &other, &query, 20, 0))
            .unwrap();
        assert!(response.results.is_empty());
    }
}
