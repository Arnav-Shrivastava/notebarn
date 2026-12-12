// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! "Canvas from collection" (prompt 4.6, R3): one transaction, one `reference` card per live
//! paper in a deterministic grid, optional sub-collections and highlights, and the library is
//! only read.

use notebarn_lib::db::annotations::create_annotation;
use notebarn_lib::db::canvas::{
    create_canvas_from_collection, list_canvas_contents, list_canvases,
};
use notebarn_lib::db::references::{
    create_collection, create_item, delete_item, set_item_collections,
};
use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::filestore::attach_file;
use notebarn_lib::models::*;
use notebarn_lib::reader::extractor::create_test_pdf_bytes;
use tempfile::{tempdir, TempDir};

struct Fx {
    db: Db,
    paths: DbPaths,
    dir: TempDir,
    ws: String,
}

fn setup() -> Fx {
    let dir = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(dir.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths.clone()).expect("init db");
    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Collections".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("workspace")
    .id;
    Fx { db, paths, dir, ws }
}

impl Fx {
    fn paper(&self, title: &str, date: &str, collections: &[&str]) -> String {
        let id = create_item(
            &self.db,
            CreateItemInput {
                workspace_id: self.ws.clone(),
                item_type: "journalArticle".to_string(),
                title: title.to_string(),
                abstract_text: None,
                publication_title: None,
                date: Some(date.to_string()),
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
                citation_key: Some(format!("key-{title}")),
                extra_fields: None,
                status: None,
                creators: Some(vec![AddCreatorInput {
                    creator_type: "author".to_string(),
                    first_name: Some("Ada".to_string()),
                    last_name: Some("Lovelace".to_string()),
                    literal_name: None,
                    orcid: None,
                    position: Some(0),
                }]),
                collection_ids: None,
                tags: None,
            },
        )
        .expect("paper")
        .reference
        .id;
        let ids: Vec<String> = collections.iter().map(|c| c.to_string()).collect();
        set_item_collections(&self.db, &id, &ids).expect("collections");
        id
    }

    fn highlight(&self, reference_id: &str, page: i32, text: &str) -> String {
        let pdf = create_test_pdf_bytes("Paper", &["Page 1 text"]).expect("pdf");
        let path = self
            .dir
            .path()
            .join(format!("{reference_id}-{page}-{}.pdf", text.len()));
        std::fs::write(&path, pdf).expect("write pdf");
        let attachment = self
            .db
            .with_writer(|conn| {
                attach_file(
                    conn,
                    &self.paths.library_dir,
                    &self.ws,
                    Some(reference_id),
                    &path,
                    "copy",
                )
            })
            .expect("attach");
        create_annotation(
            &self.db,
            CreateAnnotationInput {
                workspace_id: self.ws.clone(),
                attachment_id: attachment.id,
                page_number: page,
                annotation_type: "highlight".to_string(),
                text: Some(text.to_string()),
                comment: None,
                color: Some("yellow".to_string()),
                position_data: None,
            },
        )
        .expect("annotation")
        .id
    }

    /// Every row of the library tables, as text, so "nothing changed" is one comparison.
    fn library_fingerprint(&self) -> Vec<String> {
        self.db
            .with_reader(|conn| {
                let mut out = Vec::new();
                for (table, order) in [
                    ("reference", "id"),
                    ("collection", "id"),
                    ("collection_item", "id"),
                    ("link", "id"),
                    ("annotation", "id"),
                    ("attachment", "id"),
                ] {
                    let mut stmt =
                        conn.prepare(&format!("SELECT * FROM {table} ORDER BY {order}"))?;
                    let columns = stmt.column_count();
                    let rows = stmt.query_map([], |r| {
                        let mut cells = Vec::with_capacity(columns);
                        for i in 0..columns {
                            let v: rusqlite::types::Value = r.get(i)?;
                            cells.push(format!("{v:?}"));
                        }
                        Ok(format!("{table}|{}", cells.join("|")))
                    })?;
                    for row in rows {
                        out.push(row?);
                    }
                }
                Ok(out)
            })
            .expect("fingerprint")
    }
}

fn input(f: &Fx, collection: &str, subs: bool, highlights: bool) -> CanvasFromCollectionInput {
    CanvasFromCollectionInput {
        workspace_id: f.ws.clone(),
        collection_id: collection.to_string(),
        include_subcollections: subs,
        include_highlights: highlights,
    }
}

#[test]
fn makes_one_card_per_live_paper_in_a_deterministic_grid_and_never_changes_the_library() {
    let f = setup();
    let col = create_collection(&f.db, &f.ws, "Attention", None).unwrap();
    let sub = create_collection(&f.db, &f.ws, "Sub", Some(col.id.clone())).unwrap();
    let names = ["Zebra", "alpha", "Beta", "Gamma", "delta"];
    let mut ids = Vec::new();
    for n in names {
        ids.push(f.paper(n, "2020-05-01", &[col.id.as_str()]));
    }
    // A paper in the sub-collection only, a paper in the Trash, and one in no collection.
    let sub_paper = f.paper("Epsilon", "2019", &[sub.id.as_str()]);
    let trashed = f.paper("Trashed", "2018", &[col.id.as_str()]);
    delete_item(&f.db, &trashed).unwrap();
    f.paper("Elsewhere", "2017", &[]);
    let before = f.library_fingerprint();

    let made = create_canvas_from_collection(&f.db, input(&f, &col.id, false, false)).unwrap();
    assert_eq!(made.canvas.name, "Attention");
    assert_eq!(made.paper_count, 5);
    let contents = list_canvas_contents(&f.db, &made.canvas.id).unwrap();
    assert_eq!(contents.items.len(), 5);
    assert!(contents.items.iter().all(|i| i.item_type == "reference"));
    assert!(contents
        .items
        .iter()
        .all(|i| i.source_type.as_deref() == Some("reference")));
    // Each paper once: the live papers of the collection and nothing else.
    let mut linked: Vec<String> = contents
        .items
        .iter()
        .map(|i| i.source_id.clone().unwrap())
        .collect();
    linked.sort();
    let mut expected = ids.clone();
    expected.sort();
    assert_eq!(linked, expected);
    assert!(!linked.contains(&trashed));
    assert!(!linked.contains(&sub_paper));
    // The grid is alphabetical (ignoring case): 3 columns for 5 papers.
    let mut by_place: Vec<_> = contents.items.iter().collect();
    by_place.sort_by(|a, b| {
        (a.y, a.x)
            .partial_cmp(&(b.y, b.x))
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    let titles: Vec<String> = by_place
        .iter()
        .map(|i| {
            serde_json::from_str::<serde_json::Value>(i.source_snapshot.as_deref().unwrap())
                .unwrap()["title"]
                .as_str()
                .unwrap()
                .to_string()
        })
        .collect();
    assert_eq!(titles, ["alpha", "Beta", "delta", "Gamma", "Zebra"]);
    assert_eq!(by_place[0].x, 0.0);
    assert!(by_place[1].x > by_place[0].x && by_place[3].y > by_place[0].y);
    // The snapshot carries what the card shows.
    let snapshot: serde_json::Value =
        serde_json::from_str(by_place[0].source_snapshot.as_deref().unwrap()).unwrap();
    assert_eq!(snapshot["authors"], "Ada Lovelace");
    assert_eq!(snapshot["year"], "2020");
    assert_eq!(snapshot["citationKey"], "key-alpha");

    // The library was only read.
    assert_eq!(f.library_fingerprint(), before);

    // Same input, same layout, on a second canvas; the first is untouched.
    let again = create_canvas_from_collection(&f.db, input(&f, &col.id, false, false)).unwrap();
    assert_ne!(again.canvas.id, made.canvas.id);
    let second = list_canvas_contents(&f.db, &again.canvas.id).unwrap();
    let place = |c: &CanvasContents| {
        let mut v: Vec<(String, f64, f64)> = c
            .items
            .iter()
            .map(|i| (i.source_id.clone().unwrap(), i.x, i.y))
            .collect();
        v.sort_by(|a, b| a.0.cmp(&b.0));
        v
    };
    assert_eq!(place(&second), place(&contents));
    assert_eq!(
        list_canvas_contents(&f.db, &made.canvas.id)
            .unwrap()
            .items
            .len(),
        5
    );
    assert_eq!(list_canvases(&f.db, &f.ws).unwrap().len(), 2);
    assert_eq!(f.library_fingerprint(), before);

    // Sub-collections are included when asked.
    let with_sub = create_canvas_from_collection(&f.db, input(&f, &col.id, true, false)).unwrap();
    assert_eq!(with_sub.paper_count, 6);
    assert!(list_canvas_contents(&f.db, &with_sub.canvas.id)
        .unwrap()
        .items
        .iter()
        .any(|i| i.source_id.as_deref() == Some(sub_paper.as_str())));
}

#[test]
fn highlights_go_in_a_section_per_paper_and_an_unknown_collection_is_refused() {
    let f = setup();
    let col = create_collection(&f.db, &f.ws, "Reading", None).unwrap();
    let one = f.paper("One", "2021", &[col.id.as_str()]);
    f.paper("Two", "2022", &[col.id.as_str()]);
    f.highlight(&one, 3, "First quote");
    f.highlight(&one, 9, "Second quote");
    f.highlight(&one, 5, "Middle quote");
    let before = f.library_fingerprint();

    let made = create_canvas_from_collection(&f.db, input(&f, &col.id, false, true)).unwrap();
    assert_eq!(made.paper_count, 2);
    assert_eq!(made.highlight_count, 3);
    let items = list_canvas_contents(&f.db, &made.canvas.id).unwrap().items;
    let sections: Vec<_> = items.iter().filter(|i| i.item_type == "section").collect();
    assert_eq!(sections.len(), 2, "one section per paper");
    assert_eq!(
        items.iter().filter(|i| i.item_type == "highlight").count(),
        3
    );
    assert_eq!(
        items.iter().filter(|i| i.item_type == "reference").count(),
        2
    );
    for section in &sections {
        let members: Vec<_> = items
            .iter()
            .filter(|i| i.parent_item_id.as_deref() == Some(section.id.as_str()))
            .collect();
        // Every member sits inside its section.
        for m in &members {
            assert!(m.x >= section.x && m.x + m.width <= section.x + section.width);
            assert!(m.y >= section.y && m.y + m.height <= section.y + section.height);
        }
        let title = section.content.as_deref().unwrap();
        let expected = if title == "One" { 4 } else { 1 };
        assert_eq!(members.len(), expected, "{title}");
    }
    // Highlights follow page order after the paper's own card.
    let section_one = sections
        .iter()
        .find(|s| s.content.as_deref() == Some("One"))
        .unwrap();
    let mut quotes: Vec<_> = items
        .iter()
        .filter(|i| {
            i.item_type == "highlight"
                && i.parent_item_id.as_deref() == Some(section_one.id.as_str())
        })
        .map(|i| (i.y, i.x, i.text_preview.clone().unwrap()))
        .collect();
    quotes.sort_by(|a, b| a.partial_cmp(b).unwrap());
    assert_eq!(
        quotes.iter().map(|q| q.2.as_str()).collect::<Vec<_>>(),
        ["First quote", "Middle quote", "Second quote"]
    );
    assert_eq!(f.library_fingerprint(), before);

    // An unknown collection, or one from another workspace, is refused and makes nothing.
    let canvases = list_canvases(&f.db, &f.ws).unwrap().len();
    assert!(create_canvas_from_collection(&f.db, input(&f, "nope", false, false)).is_err());
    assert_eq!(list_canvases(&f.db, &f.ws).unwrap().len(), canvases);
}
