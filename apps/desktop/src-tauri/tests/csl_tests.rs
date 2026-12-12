// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use notebarn_lib::csl::{csl_to_reference, reference_to_csl, CslItem};
use notebarn_lib::db::references::{create_item, get_item, list_items};
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::models::{AddCreatorInput, CreateItemInput, CreateWorkspaceInput, ItemType};
use std::collections::HashSet;
use tempfile::tempdir;

const FIXTURES_JSON: &str = include_str!("fixtures/csl_50_items.json");

#[test]
fn test_50_fixtures_deserialization_and_type_coverage() {
    let items: Vec<CslItem> =
        serde_json::from_str(FIXTURES_JSON).expect("Failed to deserialize 50 CSL fixtures");

    assert_eq!(
        items.len(),
        50,
        "Fixtures file must contain exactly 50 items"
    );

    let mut covered_types = HashSet::new();

    for item in &items {
        assert!(!item.id.trim().is_empty(), "Item ID cannot be empty");
        assert!(item.title.is_some(), "Every fixture item must have a title");

        let (reference, creators, _, _, _) = csl_to_reference(item, "ws-test");
        let mapped_type = ItemType::from_str_lossy(&reference.item_type);
        covered_types.insert(mapped_type);

        // Verify creators display correctly
        for c in creators {
            assert!(!c.display_name().is_empty());
        }
    }

    // Verify all 15 item types are covered by the 50 fixtures
    let all_expected_types = [
        ItemType::JournalArticle,
        ItemType::Preprint,
        ItemType::ConferencePaper,
        ItemType::Book,
        ItemType::BookChapter,
        ItemType::Thesis,
        ItemType::Report,
        ItemType::Dataset,
        ItemType::Patent,
        ItemType::Webpage,
        ItemType::Video,
        ItemType::Podcast,
        ItemType::Software,
        ItemType::Standard,
        ItemType::Other,
    ];

    for expected in all_expected_types {
        assert!(
            covered_types.contains(&expected),
            "Expected fixtures to cover item type {:?}",
            expected
        );
    }
}

#[test]
fn test_50_fixtures_round_trip() {
    let items: Vec<CslItem> = serde_json::from_str(FIXTURES_JSON).expect("Deserialize fixtures");

    for original in &items {
        // 1. CslItem -> Domain Models
        let (reference, creators, identifiers, tag_names, notes) =
            csl_to_reference(original, "ws-test");

        let tags: Vec<notebarn_lib::models::Tag> = tag_names
            .into_iter()
            .map(|name| notebarn_lib::models::Tag {
                id: format!("tag-{}", name),
                workspace_id: "ws-test".to_string(),
                name,
                color: None,
                created_at: "2026-11-12T00:00:00Z".to_string(),
                updated_at: "2026-11-12T00:00:00Z".to_string(),
                deleted_at: None,
                hlc: "hlc0".to_string(),
            })
            .collect();

        // 2. Domain Models -> CslItem
        let roundtrip = reference_to_csl(&reference, &creators, &identifiers, &tags, &notes);

        // 3. Verify core attributes preserved
        assert_eq!(
            roundtrip.title, original.title,
            "Title must round-trip cleanly for {}",
            original.id
        );
        assert_eq!(
            roundtrip.type_, original.type_,
            "Type must round-trip cleanly for {}",
            original.id
        );
        assert_eq!(
            roundtrip.doi, original.doi,
            "DOI must round-trip cleanly for {}",
            original.id
        );
        assert_eq!(
            roundtrip.isbn, original.isbn,
            "ISBN must round-trip cleanly for {}",
            original.id
        );
        assert_eq!(
            roundtrip.arxiv, original.arxiv,
            "arXiv must round-trip cleanly for {}",
            original.id
        );
        assert_eq!(
            roundtrip.pmid, original.pmid,
            "PMID must round-trip cleanly for {}",
            original.id
        );
        assert_eq!(
            roundtrip.url, original.url,
            "URL must round-trip cleanly for {}",
            original.id
        );
        assert_eq!(
            roundtrip.abstract_text, original.abstract_text,
            "Abstract must round-trip cleanly for {}",
            original.id
        );

        // Verify author count and names
        if let Some(ref orig_authors) = original.author {
            let rt_authors = roundtrip
                .author
                .as_ref()
                .expect("Expected authors in roundtrip");
            assert_eq!(
                rt_authors.len(),
                orig_authors.len(),
                "Author count mismatch for {}",
                original.id
            );
            for (i, orig_a) in orig_authors.iter().enumerate() {
                assert_eq!(
                    rt_authors[i].family, orig_a.family,
                    "Author family mismatch for {}",
                    original.id
                );
                assert_eq!(
                    rt_authors[i].given, orig_a.given,
                    "Author given mismatch for {}",
                    original.id
                );
                assert_eq!(
                    rt_authors[i].literal, orig_a.literal,
                    "Author literal mismatch for {}",
                    original.id
                );
            }
        }
    }
}

#[test]
fn test_database_persistence_and_csl_export() {
    let tmp = tempdir().expect("Failed to create tempdir");
    let paths =
        DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("Failed to initialize DbPaths");
    let (db, _) = Db::init(paths).expect("Init DB");

    let ws = notebarn_lib::db::workspaces::create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "CSL Import WS".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("Create workspace");

    let fixtures: Vec<CslItem> = serde_json::from_str(FIXTURES_JSON).expect("Deserialize fixtures");

    let mut created_ids = Vec::new();

    // Ingest all 50 fixtures into SQLite
    for item in &fixtures {
        let (reference, creators, _, tag_names, _) = csl_to_reference(item, &ws.id);

        let input_creators: Vec<AddCreatorInput> = creators
            .into_iter()
            .map(|c| AddCreatorInput {
                creator_type: c.creator_type,
                first_name: c.first_name,
                last_name: c.last_name,
                literal_name: c.literal_name,
                orcid: c.orcid,
                position: Some(c.position),
            })
            .collect();

        let create_input = CreateItemInput {
            workspace_id: ws.id.clone(),
            item_type: reference.item_type,
            title: reference.title,
            abstract_text: reference.abstract_text,
            publication_title: reference.publication_title,
            date: reference.date,
            volume: reference.volume,
            issue: reference.issue,
            pages: reference.pages,
            publisher: reference.publisher,
            language: reference.language,
            doi: reference.doi,
            isbn: reference.isbn,
            arxiv_id: reference.arxiv_id,
            pmid: reference.pmid,
            url: reference.url,
            citation_key: reference.citation_key,
            extra_fields: None,
            status: None,
            creators: Some(input_creators),
            collection_ids: None,
            tags: Some(tag_names),
        };

        let detail = create_item(&db, create_input).expect("Create item in DB");
        created_ids.push(detail.reference.id);
    }

    assert_eq!(created_ids.len(), 50);

    // List items check
    let list = list_items(&db, &ws.id).expect("List items");
    assert_eq!(list.len(), 50, "All 50 items must be listed in SQLite");

    // FTS5 verification on imported items
    let fts_author_results: Vec<String> = db
        .with_reader(|conn| {
            let mut stmt = conn.prepare(
                "SELECT reference_id FROM reference_fts WHERE reference_fts MATCH 'Vaswani';",
            )?;
            let rows = stmt.query_map([], |r| r.get(0))?;
            Ok(rows.filter_map(Result::ok).collect())
        })
        .expect("FTS search");
    assert_eq!(fts_author_results.len(), 1);

    let fts_tag_results: Vec<String> = db
        .with_reader(|conn| {
            let mut stmt = conn.prepare(
                "SELECT reference_id FROM reference_fts WHERE reference_fts MATCH 'crdt';",
            )?;
            let rows = stmt.query_map([], |r| r.get(0))?;
            Ok(rows.filter_map(Result::ok).collect())
        })
        .expect("FTS search");
    assert!(fts_tag_results.len() >= 2);

    // Export back to CSL from database
    for ref_id in &created_ids {
        let detail = get_item(&db, ref_id).expect("Get item");
        let exported_csl = reference_to_csl(
            &detail.reference,
            &detail.creators,
            &detail.identifiers,
            &detail.tags,
            &detail.notes,
        );
        assert!(!exported_csl.title.unwrap().is_empty());
        assert!(!exported_csl.type_.is_empty());
    }
}
