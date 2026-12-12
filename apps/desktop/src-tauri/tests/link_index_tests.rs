// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use notebarn_lib::db::links::{
    get_backlinks, get_graph_data, list_broken_links, scan_unlinked_mentions, sync_page_links,
};
use notebarn_lib::db::pages::{
    compact_page_yjs_updates, create_page, delete_page, restore_page, update_page,
};
use notebarn_lib::db::references::{create_item, delete_item};
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::models::*;
use std::time::Instant;
use tempfile::tempdir;

fn setup() -> (Db, tempfile::TempDir, Workspace) {
    let dir = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(dir.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths).expect("init db");
    let ws = notebarn_lib::db::workspaces::create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Links".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("workspace");
    (db, dir, ws)
}

fn page(db: &Db, ws: &Workspace, title: &str) -> Page {
    create_page(
        db,
        CreatePageInput {
            workspace_id: ws.id.clone(),
            parent_page_id: None,
            title: title.to_string(),
            icon: None,
            cover_url: None,
            position: None,
            order_key: None,
            page_font: None,
            width: None,
            is_locked: None,
        },
    )
    .expect("create page")
}

fn set_body(db: &Db, ws: &Workspace, page: &Page, text: &str) {
    compact_page_yjs_updates(
        db,
        CompactPageYjsUpdatesInput {
            workspace_id: ws.id.clone(),
            page_id: page.id.clone(),
            doc_binary: vec![0],
            state_vector: None,
            plain_text: Some(text.to_string()),
        },
    )
    .expect("set body");
}

fn reference(db: &Db, ws: &Workspace, title: &str) -> ItemDetail {
    create_item(
        db,
        CreateItemInput {
            workspace_id: ws.id.clone(),
            item_type: "journalArticle".to_string(),
            title: title.to_string(),
            abstract_text: None,
            publication_title: None,
            date: Some("2020".to_string()),
            volume: None,
            issue: None,
            pages: None,
            publisher: None,
            language: None,
            doi: None,
            isbn: None,
            arxiv_id: None,
            pmid: None,
            url: None,
            citation_key: None,
            extra_fields: None,
            status: None,
            creators: None,
            collection_ids: None,
            tags: None,
        },
    )
    .expect("create item")
}

fn wikilink(target: &Page, context: &str) -> ExtractedLink {
    ExtractedLink {
        target_id: target.id.clone(),
        target_type: "page".to_string(),
        link_type: "wikilink".to_string(),
        label: Some(target.title.clone()),
        context: Some(context.to_string()),
    }
}

fn sync(db: &Db, ws: &Workspace, source: &Page, links: Vec<ExtractedLink>) -> SyncPageLinksResult {
    sync_page_links(
        db,
        SyncPageLinksInput {
            workspace_id: ws.id.clone(),
            page_id: source.id.clone(),
            links,
        },
    )
    .expect("sync links")
}

#[test]
fn sync_applies_only_the_difference_between_saves() {
    let (db, _dir, ws) = setup();
    let a = page(&db, &ws, "Page A");
    let b = page(&db, &ws, "Page B");
    let c = page(&db, &ws, "Page C");

    let first = sync(
        &db,
        &ws,
        &a,
        vec![wikilink(&b, "see B here"), wikilink(&c, "and C")],
    );
    assert_eq!((first.added, first.updated, first.removed), (2, 0, 0));

    // Saving the same document again changes nothing.
    let again = sync(
        &db,
        &ws,
        &a,
        vec![wikilink(&b, "see B here"), wikilink(&c, "and C")],
    );
    assert_eq!((again.added, again.updated, again.removed), (0, 0, 0));

    // Editing the sentence around B updates it; dropping C removes it.
    let edited = sync(&db, &ws, &a, vec![wikilink(&b, "now different text")]);
    assert_eq!((edited.added, edited.updated, edited.removed), (0, 1, 1));

    assert_eq!(get_backlinks(&db, &b.id, "page").unwrap().len(), 1);
    assert!(get_backlinks(&db, &c.id, "page").unwrap().is_empty());

    // Re-adding a removed link revives it instead of failing the unique index.
    let revived = sync(
        &db,
        &ws,
        &a,
        vec![
            wikilink(&b, "now different text"),
            wikilink(&c, "back again"),
        ],
    );
    assert_eq!((revived.added, revived.updated, revived.removed), (1, 0, 0));
    assert_eq!(get_backlinks(&db, &c.id, "page").unwrap().len(), 1);
}

#[test]
fn repeated_links_to_one_target_keep_a_single_row_and_self_links_are_ignored() {
    let (db, _dir, ws) = setup();
    let a = page(&db, &ws, "Alpha");
    let b = page(&db, &ws, "Beta");
    let result = sync(
        &db,
        &ws,
        &a,
        vec![
            wikilink(&b, "first mention"),
            wikilink(&b, "second mention"),
            wikilink(&a, "link to myself"),
        ],
    );
    assert_eq!(result.added, 1);
    let backlinks = get_backlinks(&db, &b.id, "page").unwrap();
    assert_eq!(backlinks.len(), 1);
    assert_eq!(backlinks[0].context.as_deref(), Some("first mention"));
}

#[test]
fn backlinks_are_grouped_by_source_with_context_and_follow_renames() {
    let (db, _dir, ws) = setup();
    let target = page(&db, &ws, "Page B");
    let z = page(&db, &ws, "Zebra notes");
    let a = page(&db, &ws, "Apple notes");
    sync(&db, &ws, &z, vec![wikilink(&target, "zebra context")]);
    sync(&db, &ws, &a, vec![wikilink(&target, "apple context")]);

    let backlinks = get_backlinks(&db, &target.id, "page").unwrap();
    let titles: Vec<_> = backlinks.iter().map(|b| b.source_title.as_str()).collect();
    assert_eq!(titles, vec!["Apple notes", "Zebra notes"]);
    assert_eq!(backlinks[0].context.as_deref(), Some("apple context"));

    // Renaming the target changes nothing about the stored links (they point at its id).
    update_page(
        &db,
        &target.id,
        UpdatePageInput {
            title: Some("Page C".to_string()),
            parent_page_id: None,
            icon: None,
            cover_url: None,
            is_favorite: None,
            position: None,
            order_key: None,
            page_font: None,
            width: None,
            is_locked: None,
        },
    )
    .unwrap();
    assert_eq!(get_backlinks(&db, &target.id, "page").unwrap().len(), 2);

    // Renaming a source page shows its new title in the panel.
    update_page(
        &db,
        &a.id,
        UpdatePageInput {
            title: Some("Avocado notes".to_string()),
            parent_page_id: None,
            icon: None,
            cover_url: None,
            is_favorite: None,
            position: None,
            order_key: None,
            page_font: None,
            width: None,
            is_locked: None,
        },
    )
    .unwrap();
    let renamed = get_backlinks(&db, &target.id, "page").unwrap();
    assert_eq!(renamed[0].source_title, "Avocado notes");

    // A page in the trash no longer counts as a source.
    delete_page(&db, &z.id).unwrap();
    assert_eq!(get_backlinks(&db, &target.id, "page").unwrap().len(), 1);
    restore_page(&db, &z.id).unwrap();
    assert_eq!(get_backlinks(&db, &target.id, "page").unwrap().len(), 2);
}

#[test]
fn deleting_a_target_leaves_a_tombstone_with_repair_suggestions() {
    let (db, _dir, ws) = setup();
    let source = page(&db, &ws, "Source");
    let doomed = page(&db, &ws, "Quantum error correction");
    let replacement = page(&db, &ws, "Quantum error correction notes");
    let item = reference(&db, &ws, "Surface codes");

    sync(
        &db,
        &ws,
        &source,
        vec![
            wikilink(&doomed, "relies on quantum error correction"),
            ExtractedLink {
                target_id: item.reference.id.clone(),
                target_type: "reference".to_string(),
                link_type: "citation".to_string(),
                label: Some("Fowler, 2012".to_string()),
                context: None,
            },
        ],
    );
    assert!(list_broken_links(&db, &ws.id, None).unwrap().is_empty());

    delete_page(&db, &doomed.id).unwrap();
    delete_item(&db, &item.reference.id).unwrap();

    let broken = list_broken_links(&db, &ws.id, Some(&source.id)).unwrap();
    assert_eq!(broken.len(), 2);
    let page_link = broken.iter().find(|l| l.target_type == "page").unwrap();
    assert_eq!(page_link.reason, "deleted");
    assert_eq!(page_link.label.as_deref(), Some("Quantum error correction"));
    assert_eq!(page_link.suggestions.len(), 1);
    assert_eq!(page_link.suggestions[0].id, replacement.id);
    let ref_link = broken
        .iter()
        .find(|l| l.target_type == "reference")
        .unwrap();
    assert_eq!(ref_link.reason, "deleted");

    // The link row is kept so the tombstone survives, and restoring the page heals it.
    restore_page(&db, &doomed.id).unwrap();
    let healed = list_broken_links(&db, &ws.id, Some(&source.id)).unwrap();
    assert_eq!(healed.len(), 1);
    assert_eq!(healed[0].target_type, "reference");
}

#[test]
fn unlinked_mentions_find_title_text_and_stop_once_linked() {
    let (db, _dir, ws) = setup();
    let target = page(&db, &ws, "Surface codes");
    let mentions = page(&db, &ws, "Reading log");
    let unrelated = page(&db, &ws, "Groceries");
    let linked = page(&db, &ws, "Lab notebook");

    set_body(
        &db,
        &ws,
        &mentions,
        "Today I read the original paper. Surface codes are the leading approach to fault tolerance, \
         and I want to compare them with other families before the group meeting on Friday.",
    );
    set_body(&db, &ws, &unrelated, "Milk, eggs and bread.");
    set_body(
        &db,
        &ws,
        &linked,
        "Notes on [[Surface codes]] from the seminar.",
    );
    sync(&db, &ws, &linked, vec![wikilink(&target, "Notes on")]);

    let found = scan_unlinked_mentions(&db, &target.id).unwrap();
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].page_id, mentions.id);
    assert!(found[0].snippet.contains("Surface codes"));
    assert!(found[0].snippet.chars().count() <= 130);
    assert!(found[0].snippet.starts_with('…') || found[0].snippet.starts_with("Today"));

    sync(
        &db,
        &ws,
        &mentions,
        vec![wikilink(&target, "Surface codes")],
    );
    assert!(scan_unlinked_mentions(&db, &target.id).unwrap().is_empty());
}

#[test]
fn unlinked_mention_search_treats_titles_literally() {
    let (db, _dir, ws) = setup();
    let target = page(&db, &ws, "100%_done");
    let other = page(&db, &ws, "Other");
    set_body(
        &db,
        &ws,
        &other,
        "Anything is 100 percent but never 100%_done.",
    );
    let _noise = page(&db, &ws, "Noise");
    let found = scan_unlinked_mentions(&db, &target.id).unwrap();
    assert_eq!(found.len(), 1);
    assert!(found[0].snippet.contains("100%_done"));
}

#[test]
fn graph_data_contains_pages_references_and_typed_edges() {
    let (db, _dir, ws) = setup();
    let a = page(&db, &ws, "Page A");
    let b = page(&db, &ws, "Page B");
    let item = reference(&db, &ws, "Surface codes");
    sync(
        &db,
        &ws,
        &a,
        vec![
            wikilink(&b, "link"),
            ExtractedLink {
                target_id: item.reference.id.clone(),
                target_type: "reference".to_string(),
                link_type: "citation".to_string(),
                label: None,
                context: None,
            },
        ],
    );

    let graph = get_graph_data(&db, &ws.id).unwrap();
    assert_eq!(graph.nodes.len(), 3);
    assert_eq!(graph.edges.len(), 2);
    assert!(graph.edges.iter().any(|e| e.edge_type == "link"));
    assert!(graph.edges.iter().any(|e| e.edge_type == "citation"));
    let node_a = graph.nodes.iter().find(|n| n.id == a.id).unwrap();
    assert_eq!(node_a.degree, 2);
    assert_eq!(node_a.node_type, "page");

    // A deleted page disappears from the graph along with its edges.
    delete_page(&db, &b.id).unwrap();
    let after = get_graph_data(&db, &ws.id).unwrap();
    assert_eq!(after.nodes.len(), 2);
    assert_eq!(after.edges.len(), 1);
}

#[test]
fn backlinks_panel_query_stays_under_100ms_with_500_links() {
    let (db, _dir, ws) = setup();
    let hub = page(&db, &ws, "Hub");
    let mut sources = Vec::new();
    for i in 0..500 {
        let p = page(&db, &ws, &format!("Source {i:03}"));
        sync(
            &db,
            &ws,
            &p,
            vec![wikilink(
                &hub,
                "A sentence about the hub page that provides some surrounding context to read.",
            )],
        );
        sources.push(p);
    }

    let mut worst = std::time::Duration::ZERO;
    for _ in 0..5 {
        let started = Instant::now();
        let backlinks = get_backlinks(&db, &hub.id, "page").unwrap();
        let elapsed = started.elapsed();
        assert_eq!(backlinks.len(), 500);
        worst = worst.max(elapsed);
    }
    println!("BENCH backlinks (500 links, worst of 5): {worst:?}");
    assert!(
        worst.as_millis() < 100,
        "backlinks took {worst:?}, budget is 100 ms"
    );
}

#[test]
fn graph_query_handles_5000_nodes() {
    let (db, _dir, ws) = setup();
    let mut pages = Vec::new();
    for i in 0..5000 {
        pages.push(page(&db, &ws, &format!("Node {i}")));
    }
    // A ring plus long-range links: roughly two links per page.
    for i in 0..pages.len() {
        let source = &pages[i];
        let next = &pages[(i + 1) % pages.len()];
        let far = &pages[(i * 37 + 11) % pages.len()];
        sync(
            &db,
            &ws,
            source,
            vec![wikilink(next, "next"), wikilink(far, "far")],
        );
    }

    let started = Instant::now();
    let graph = get_graph_data(&db, &ws.id).unwrap();
    let elapsed = started.elapsed();
    println!(
        "BENCH graph data ({} nodes, {} edges): {elapsed:?}",
        graph.nodes.len(),
        graph.edges.len()
    );
    assert_eq!(graph.nodes.len(), 5000);
    assert!(graph.edges.len() >= 9000);
    assert!(elapsed.as_millis() < 1000, "graph query took {elapsed:?}");
}
