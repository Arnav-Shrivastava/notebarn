// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use std::collections::HashMap;

use citationberg::json::Item;
use serde_json::{json, Value};

use super::commands::preview;
use super::entry::date_parts;
use super::render::{render, runs_text, CitationCluster, CitationRef, RenderedCitations};
use super::resources_root;
use super::sources;
use super::styles::{StyleKind, StyleStore, LOCALES};
use crate::db::duplicates::merge_references;
use crate::db::references::{create_item, delete_item, get_item, get_items_for_export};
use crate::db::workspaces::create_workspace;
use crate::db::{Db, DbPaths};
use crate::exporters::BibtexExporter;
use crate::importers::bibtex::BibtexImporter;
use crate::models::{
    AddCreatorInput, CreateItemInput, CreateWorkspaceInput, MergeFieldChoices, MergeReferencesInput,
};

fn store() -> (tempfile::TempDir, StyleStore) {
    let library = tempfile::tempdir().expect("temp folder");
    let store = StyleStore::new(&resources_root(None), library.path());
    (library, store)
}

fn items() -> HashMap<String, Item> {
    let works: Vec<Value> = serde_json::from_value(json!([
        {"id": "shannon", "type": "article-journal", "title": "A mathematical theory of communication",
         "author": [{"family": "Shannon", "given": "Claude Elwood"}],
         "container-title": "Bell System Technical Journal", "volume": "27", "issue": "3",
         "page": "379-423", "issued": {"date-parts": [[1948, 7]]},
         "DOI": "10.1002/j.1538-7305.1948.tb01338.x"},
        {"id": "knuth", "type": "book", "title": "The art of computer programming",
         "author": [{"family": "Knuth", "given": "Donald Ervin"}], "publisher": "Addison-Wesley",
         "edition": "3", "issued": {"date-parts": [[1997]]}},
        {"id": "berg", "type": "article-journal", "title": "Studies in the second sample",
         "author": [{"family": "Berg", "given": "Jan-Willem", "non-dropping-particle": "van der"},
                    {"family": "O'Neil", "given": "Mary"}],
         "container-title": "Journal of Examples", "volume": "5", "page": "11",
         "issued": {"date-parts": [[2020, 3, 14]]}},
        {"id": "who", "type": "report", "title": "A report about things",
         "author": [{"literal": "World Health Organization"}], "publisher": "Example Press",
         "issued": {"date-parts": [[2001]]}}
    ]))
    .expect("works");
    works
        .into_iter()
        .map(|work| {
            let id = work["id"].as_str().expect("id").to_string();
            (id, serde_json::from_value(work).expect("item"))
        })
        .collect()
}

fn one(id: &str, locator: Option<&str>) -> CitationCluster {
    CitationCluster {
        items: vec![CitationRef {
            reference_id: id.into(),
            locator: locator.map(str::to_string),
        }],
    }
}

fn run(style: &str) -> RenderedCitations {
    let (_dir, store) = store();
    let clusters = vec![
        one("shannon", Some("p. 14")),
        CitationCluster {
            items: vec![
                one("knuth", None).items.remove(0),
                one("berg", Some("pp. 5–7")).items.remove(0),
            ],
        },
        one("who", None),
        one("shannon", None),
    ];
    render(&store, style, None, &items(), &clusters, &[]).expect("render")
}

fn texts(rendered: &RenderedCitations) -> (Vec<String>, Vec<String>) {
    (
        rendered.clusters.iter().map(|c| runs_text(c)).collect(),
        rendered
            .bibliography
            .iter()
            .map(|e| format!("{}{}", runs_text(&e.label), runs_text(&e.runs)))
            .collect(),
    )
}

/// The text the seven styles named in the roadmap produce for the same four works. Read against
/// each style's rules when written; a change here is a change in what people's papers say.
#[test]
fn the_named_styles_format_the_same_works_as_expected() {
    let mut out = String::new();
    for style in [
        "apa",
        "modern-language-association",
        "chicago-author-date",
        "ieee",
        "elsevier-vancouver",
        "harvard-cite-them-right",
        "nature",
        "chicago-notes-bibliography",
    ] {
        let (citations, bibliography) = texts(&run(style));
        out.push_str(&format!("== {style}\n"));
        for citation in citations {
            out.push_str(&format!("C {citation}\n"));
        }
        for entry in bibliography {
            out.push_str(&format!("B {entry}\n"));
        }
    }
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures/citations/golden.txt");
    if std::env::var_os("NOTEBARN_WRITE_GOLDEN").is_some() {
        std::fs::create_dir_all(path.parent().expect("parent")).expect("folder");
        std::fs::write(&path, &out).expect("write");
    }
    let expected = std::fs::read_to_string(&path)
        .expect("golden file")
        .replace("\r\n", "\n");
    assert_eq!(out, expected);
}

#[test]
fn italics_and_links_survive_as_formatting() {
    let rendered = run("apa");
    let shannon = rendered
        .bibliography
        .iter()
        .find(|e| e.reference_id == "shannon")
        .expect("entry");
    assert!(shannon
        .runs
        .iter()
        .any(|r| r.italic && r.text.contains("Bell System Technical Journal")));
    assert!(shannon
        .runs
        .iter()
        .any(|r| r.url.as_deref() == Some("https://doi.org/10.1002/j.1538-7305.1948.tb01338.x")));
}

#[test]
fn every_bundled_style_lists_every_cited_work_with_its_authors_and_year() {
    let (_dir, store) = store();
    let styles: Vec<_> = store.list();
    assert_eq!(styles.len(), 22, "bundled styles");
    let clusters = vec![
        one("shannon", Some("p. 14")),
        one("knuth", None),
        one("berg", None),
        one("who", None),
    ];
    for style in styles {
        let rendered = render(&store, &style.id, None, &items(), &clusters, &[])
            .unwrap_or_else(|e| panic!("{}: {e}", style.id));
        assert_eq!(rendered.bibliography.len(), 4, "{}", style.id);
        assert!(
            rendered
                .clusters
                .iter()
                .all(|c| !runs_text(c).trim().is_empty()),
            "{}",
            style.id
        );
        for (id, name, year) in [
            ("shannon", "Shannon", "1948"),
            ("knuth", "Knuth", "1997"),
            ("berg", "Berg", "2020"),
            ("who", "World Health Organization", "2001"),
        ] {
            let entry = rendered
                .bibliography
                .iter()
                .find(|e| e.reference_id == id)
                .unwrap_or_else(|| panic!("{}: no entry for {id}", style.id));
            let text = runs_text(&entry.runs);
            // A note style or a numeric style may put names in capitals.
            assert!(
                text.to_lowercase().contains(&name.to_lowercase()),
                "{}: {text}",
                style.id
            );
            assert!(text.contains(year), "{}: {text}", style.id);
        }
    }
}

#[test]
fn a_numeric_style_numbers_works_in_the_order_they_are_first_cited() {
    let rendered = run("ieee");
    assert_eq!(rendered.kind, StyleKind::Numeric);
    let (citations, bibliography) = texts(&rendered);
    assert!(citations[0].starts_with("[1"), "{citations:?}");
    assert_eq!(citations[3], "[1]");
    assert!(bibliography[0].starts_with("[1]"), "{bibliography:?}");
    assert_eq!(rendered.bibliography[0].reference_id, "shannon");
}

#[test]
fn uncited_works_are_listed_without_changing_the_citations() {
    let (_dir, store) = store();
    let clusters = vec![one("shannon", None)];
    let rendered =
        render(&store, "apa", None, &items(), &clusters, &["knuth".into()]).expect("render");
    assert_eq!(rendered.clusters.len(), 1);
    let ids: Vec<&str> = rendered
        .bibliography
        .iter()
        .map(|e| e.reference_id.as_str())
        .collect();
    assert_eq!(ids, ["knuth", "shannon"]);
}

#[test]
fn a_work_that_is_not_in_the_library_is_reported_and_leaves_its_place_empty() {
    let (_dir, store) = store();
    let clusters = vec![one("gone", None), one("shannon", None)];
    let rendered = render(&store, "apa", None, &items(), &clusters, &[]).expect("render");
    assert!(rendered.clusters[0].is_empty());
    assert_eq!(runs_text(&rendered.clusters[1]), "(Shannon, 1948)");
    assert_eq!(rendered.missing, ["gone"]);
}

#[test]
fn the_chosen_language_changes_the_words_the_style_adds() {
    let (_dir, store) = store();
    let clusters = vec![one("berg", None)];
    let german = render(&store, "apa", Some("de-DE"), &items(), &clusters, &[]).expect("de");
    assert!(runs_text(&german.clusters[0]).contains('&'));
    let chicago_de = render(
        &store,
        "chicago-author-date",
        Some("de-DE"),
        &items(),
        &clusters,
        &[],
    )
    .expect("de");
    assert!(
        runs_text(&chicago_de.clusters[0]).contains("und"),
        "{}",
        runs_text(&chicago_de.clusters[0])
    );
    assert_eq!(LOCALES.len(), store.locales().len());
}

#[test]
fn a_style_the_person_adds_can_be_used_and_removed() {
    let (_dir, store) = store();
    let source = std::fs::read_to_string(resources_root(None).join("csl/styles/ieee.csl"))
        .expect("style")
        .replacen("<title>IEEE", "<title>My IEEE copy", 1);
    let added = store.import(&source).expect("import");
    assert!(added.custom);
    assert_eq!(
        added.id,
        "custom:my-ieee-copy-reference-guide-version-11-29-2023"
    );
    assert!(store.list().iter().any(|s| s.id == added.id));
    preview(&store, &added.id, None).expect("preview");
    store.remove(&added.id).expect("remove");
    assert!(!store.list().iter().any(|s| s.id == added.id));
    assert!(store.style(&added.id).is_err());
}

#[test]
fn files_that_are_not_styles_and_ids_that_leave_the_folder_are_refused() {
    let (_dir, store) = store();
    for bad in ["not xml", "<html></html>", ""] {
        assert!(store.import(bad).is_err(), "{bad:?}");
    }
    for id in ["../NOTICE", "custom:../../secret", "a/b", "a\\b", ""] {
        assert!(store.style(id).is_err(), "{id:?}");
    }
    assert!(store.remove("apa").is_err());
}

#[test]
fn stored_dates_are_read_however_they_were_written() {
    assert_eq!(date_parts("2020-03-14"), Some(vec![2020, 3, 14]));
    assert_eq!(date_parts("2020/3"), Some(vec![2020, 3]));
    assert_eq!(date_parts("2020-03-14T10:00:00Z"), Some(vec![2020, 3, 14]));
    assert_eq!(date_parts("March 14, 2020"), Some(vec![2020, 3, 14]));
    assert_eq!(date_parts("14th Mar 2020"), Some(vec![2020, 3, 14]));
    assert_eq!(date_parts("2020"), Some(vec![2020]));
    assert_eq!(date_parts("Spring 2020"), Some(vec![2020]));
    assert_eq!(date_parts("no date"), None);
}

fn library() -> (tempfile::TempDir, Db, String) {
    let tmp = tempfile::tempdir().expect("temp folder");
    let paths = DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths).expect("database");
    let workspace = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Paper".into(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("workspace")
    .id;
    (tmp, db, workspace)
}

fn add(db: &Db, workspace: &str, title: &str, key: Option<&str>) -> String {
    create_item(
        db,
        CreateItemInput {
            workspace_id: workspace.into(),
            item_type: "journalArticle".into(),
            title: title.into(),
            abstract_text: None,
            publication_title: Some("Journal of Examples".into()),
            date: Some("2020".into()),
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
            citation_key: key.map(str::to_string),
            extra_fields: None,
            status: None,
            creators: Some(vec![AddCreatorInput {
                creator_type: "author".into(),
                first_name: Some("Ada".into()),
                last_name: Some("Okafor".into()),
                literal_name: None,
                orcid: None,
                position: Some(0),
            }]),
            collection_ids: None,
            tags: None,
        },
    )
    .expect("item")
    .reference
    .id
}

#[test]
fn a_merged_duplicate_is_cited_as_the_reference_it_became_and_listed_once() {
    let (_tmp, db, workspace) = library();
    let kept = add(&db, &workspace, "Kept copy", None);
    let merged = add(&db, &workspace, "Second copy", None);
    merge_references(
        &db,
        MergeReferencesInput {
            workspace_id: workspace.clone(),
            primary_reference_id: kept.clone(),
            secondary_reference_id: merged.clone(),
            field_choices: MergeFieldChoices::default(),
        },
    )
    .expect("merge");

    let ids = [kept.clone(), merged.clone()];
    let items = sources::load_items(&db, &workspace, &ids).expect("items");
    let (_dir, store) = store();
    let clusters = vec![one(&merged, None), one(&kept, None)];
    let rendered = render(&store, "ieee", None, &items, &clusters, &[]).expect("render");

    assert_eq!(rendered.bibliography.len(), 1);
    assert_eq!(rendered.bibliography[0].reference_id, kept);
    assert_eq!(runs_text(&rendered.clusters[0]), "[1]");
    assert_eq!(runs_text(&rendered.clusters[1]), "[1]");
    assert_eq!(rendered.merged.get(&merged), Some(&kept));
    assert!(rendered.missing.is_empty());
}

#[test]
fn a_deleted_reference_and_one_from_another_workspace_are_not_cited() {
    let (_tmp, db, workspace) = library();
    let gone = add(&db, &workspace, "Deleted", None);
    delete_item(&db, &gone).expect("delete");
    let here = add(&db, &workspace, "Here", None);
    let items = sources::load_items(&db, &workspace, &[gone.clone(), here.clone()]).expect("items");
    assert_eq!(items.len(), 1);
    assert!(sources::load_items(&db, "another-workspace", &[here])
        .expect("items")
        .is_empty());
}

#[test]
fn citation_keys_are_given_once_never_changed_and_found_by_their_start() {
    let (_tmp, db, workspace) = library();
    let own = add(&db, &workspace, "Mine", Some("my_own%key"));
    let first = add(&db, &workspace, "Quantum notes", None);
    let second = add(&db, &workspace, "Quantum notes", None);
    let keys = sources::ensure_citation_keys(
        &db,
        &workspace,
        &[own.clone(), first.clone(), second.clone()],
    )
    .expect("keys");

    assert_eq!(keys[&own], "my_own%key");
    assert!(keys[&first].starts_with("okafor2020"), "{}", keys[&first]);
    assert_ne!(keys[&first], keys[&second]);
    let again = sources::ensure_citation_keys(&db, &workspace, std::slice::from_ref(&first))
        .expect("again");
    assert_eq!(again[&first], keys[&first]);
    let stored = get_item(&db, &first).expect("item").reference.citation_key;
    assert_eq!(stored.as_deref(), Some(keys[&first].as_str()));

    let found = sources::find_by_citation_key(&db, &workspace, "OKAFOR2020", 8).expect("find");
    assert_eq!(found.len(), 2);
    // What a person types is text, not a search pattern.
    for pattern in ["%", "_", "my%"] {
        let found = sources::find_by_citation_key(&db, &workspace, pattern, 8).expect("find");
        assert!(found.is_empty(), "{pattern}: {found:?}");
    }
    let found = sources::find_by_citation_key(&db, &workspace, "my_own%", 8).expect("find");
    assert_eq!(found.len(), 1);
}

/// A `.bib` file as people have them: `--` page ranges, journals with capitals inside the word,
/// and a conference paper that gives only a year.
const BIB: &str = r#"
@article{ioannidis2005, author = {Ioannidis, John P. A.}, title = {Why Most Published Research Findings Are False},
  journal = {PLoS Medicine}, year = {2005}, volume = {2}, number = {8}, pages = {e124},
  doi = {10.1371/journal.pmed.0020124}}
@article{codd1970, author = {Codd, E. F.}, title = {A Relational Model of Data},
  journal = {Communications of the ACM}, year = {1970}, volume = {13}, number = {6}, pages = {377--387}}
@article{doe2019, author = {Doe, Jane}, title = {A study of mRNA in iPhone microscopy},
  journal = {eLife}, year = {2019}, volume = {8}, number = {3--4}, pages = {101 -- 110},
  url = {https://elifesciences.org/articles/101}}
@inproceedings{kingma2015, author = {Kingma, Diederik P. and Ba, Jimmy}, title = {Adam},
  booktitle = {International Conference on Learning Representations}, year = {2015}}
"#;

#[test]
fn a_library_imported_from_bibtex_reads_cleanly_in_every_bundled_style() {
    let (_tmp, db, workspace) = library();
    let ids: Vec<String> = db
        .with_writer(|conn| {
            BibtexImporter::import(conn, &workspace, BIB)?;
            let mut statement = conn.prepare("SELECT id FROM reference ORDER BY citation_key")?;
            let rows = statement.query_map([], |row| row.get(0))?;
            Ok(rows.collect::<Result<_, _>>()?)
        })
        .expect("imported");
    assert_eq!(ids.len(), 4);
    let items = sources::load_items(&db, &workspace, &ids).expect("items");
    let clusters: Vec<CitationCluster> = ids.iter().map(|id| one(id, None)).collect();

    let (_dir, store) = store();
    let mut problems = Vec::new();
    for style in store.list() {
        let rendered = render(&store, &style.id, None, &items, &clusters, &[])
            .unwrap_or_else(|e| panic!("{}: {e}", style.id));
        let (citations, bibliography) = texts(&rendered);
        for text in citations.iter().chain(&bibliography) {
            for wrong in ["––", "——", "--", ",)", "Plos ", "Elife", "Mrna", "Iphone"] {
                if text.contains(wrong) {
                    problems.push(format!("{}: {wrong:?} in {text}", style.id));
                }
            }
        }
    }
    assert!(problems.is_empty(), "{}", problems.join("\n"));

    let entries =
        |style: &str| texts(&render(&store, style, None, &items, &clusters, &[]).expect("render"));
    let apa = entries("apa").1.join("\n");
    for right in ["377–387", "101–110", "PLoS Medicine", "eLife", "(2015)."] {
        assert!(apa.contains(right), "APA lacks {right}: {apa}");
    }
    let ieee = entries("ieee").1.join("\n");
    assert!(ieee.contains("pp. 377–387"), "{ieee}");
    // Addresses keep the capitals they were written with.
    assert!(
        apa.contains("https://elifesciences.org/articles/101"),
        "{apa}"
    );
}

/// What `.bib` files hold besides plain text: accents, case braces and escapes.
const LATEX_BIB: &str = r#"
@article{muller2020,
  author = {M{\"u}ller, Anna and Fran\c{c}ois, Ren{\'e} and {Smith \& Sons}},
  title = {The {DNA} of {\"U}ber studies in $x_{i}$},
  journal = {Journal of {B}races \& Accents}, year = {2020}, pages = {1--2},
  doi = {10.5555/a\_b}}
"#;

/// The one entry of a library, as APA prints it.
fn apa_entry(db: &Db, workspace: &str, id: &str) -> String {
    let ids = vec![id.to_string()];
    let items = sources::load_items(db, workspace, &ids).expect("items");
    let (_dir, store) = store();
    let rendered = render(&store, "apa", None, &items, &[one(id, None)], &[]).expect("render");
    texts(&rendered).1.remove(0)
}

fn only_reference(db: &Db) -> String {
    db.with_reader(|conn| Ok(conn.query_row("SELECT id FROM reference", [], |row| row.get(0))?))
        .expect("one reference")
}

const CLEAN: &[&str] = &[
    "Müller, A.",
    "François, R.",
    "Smith & Sons",
    "The DNA of Über studies in $x_{i}$",
    "Journal of Braces & Accents",
    "1–2",
    "https://doi.org/10.5555/a_b",
];

#[test]
fn latex_in_a_bib_file_is_read_as_text() {
    let (_tmp, db, workspace) = library();
    db.with_writer(|conn| BibtexImporter::import(conn, &workspace, LATEX_BIB))
        .expect("imported");
    let id = only_reference(&db);
    let stored = get_item(&db, &id).expect("item");
    assert_eq!(stored.reference.title, "The DNA of Über studies in $x_{i}$");
    let entry = apa_entry(&db, &workspace, &id);
    for right in CLEAN {
        assert!(entry.contains(right), "lacks {right}: {entry}");
    }
}

#[test]
fn a_reference_imported_while_latex_was_stored_prints_clean_and_is_not_changed() {
    let (_tmp, db, workspace) = library();
    db.with_writer(|conn| BibtexImporter::import(conn, &workspace, LATEX_BIB))
        .expect("imported");
    let id = only_reference(&db);
    // What the importer stored before it read LaTeX: braces in titles, and in names the braces
    // gone but the commands left.
    db.with_writer(|conn| {
        conn.execute(
            r#"UPDATE reference SET title = 'The {DNA} of {\"U}ber studies in $x_{i}$',
              publication_title = 'Journal of {B}races \& Accents', doi = '10.5555/a\_b'"#,
            [],
        )?;
        conn.execute(
            r#"UPDATE creator SET last_name = 'M\"uller' WHERE position = 0"#,
            [],
        )?;
        conn.execute(
            r"UPDATE creator SET last_name = 'Fran\ccois', first_name = 'Ren\''e' WHERE position = 1",
            [],
        )?;
        Ok(())
    })
    .expect("old values");
    let before = get_item(&db, &id).expect("item").reference.title;
    assert!(before.contains("{DNA}"), "{before}");

    let entry = apa_entry(&db, &workspace, &id);
    for right in CLEAN {
        assert!(entry.contains(right), "lacks {right}: {entry}");
    }
    assert_eq!(get_item(&db, &id).expect("item").reference.title, before);
}

#[test]
fn a_bib_export_reads_back_as_what_was_exported() {
    let (_tmp, db, workspace) = library();
    db.with_writer(|conn| BibtexImporter::import(conn, &workspace, LATEX_BIB))
        .expect("imported");
    let items = get_items_for_export(&db, &workspace, None, None).expect("items");
    let bib = BibtexExporter::export_all(&items);
    for written in [
        r"title = {The {DNA} of Über studies in $x_{i}$}",
        r"journal = {Journal of Braces \& Accents}",
        r"{Smith \& Sons}",
    ] {
        assert!(bib.contains(written), "lacks {written}: {bib}");
    }

    let (_tmp2, other, second) = library();
    other
        .with_writer(|conn| BibtexImporter::import(conn, &second, &bib))
        .expect("read back");
    let again = get_item(&other, &only_reference(&other)).expect("item");
    assert_eq!(again.reference.title, items[0].0.title);
    assert_eq!(
        again.reference.publication_title,
        items[0].0.publication_title
    );
}
