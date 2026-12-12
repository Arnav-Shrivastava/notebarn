// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! "What this paper cites that I don't have" against OpenAlex fixtures and a throwaway library.
//! None of it needs a plan, a key or an account: there is no gateway anywhere in this module.

use std::sync::atomic::{AtomicUsize, Ordering};

use async_trait::async_trait;
use serde_json::json;

use super::*;
use crate::ai::testing::Fx;
use crate::resolvers::transport::{HttpResponse, MockTransport};

const MAIN_DOI: &str = "10.1000/main";

/// Counts every request and answers none, to prove nothing was asked.
struct Counting(AtomicUsize);

#[async_trait]
impl Transport for Counting {
    async fn fetch(
        &self,
        _provider: &'static str,
        _url: &str,
        _headers: &[(&str, &str)],
    ) -> Result<HttpResponse, TransportError> {
        self.0.fetch_add(1, Ordering::SeqCst);
        Err(TransportError::Network("offline".to_string()))
    }
}

fn work(
    id: &str,
    doi: Option<&str>,
    title: &str,
    year: i64,
    authors: &[&str],
) -> serde_json::Value {
    json!({
        "id": format!("https://openalex.org/{id}"),
        "doi": doi.map(|d| format!("https://doi.org/{d}")),
        "title": title,
        "publication_year": year,
        "authorships": authors.iter().map(|a| json!({"author": {"display_name": a}})).collect::<Vec<_>>()
    })
}

struct Lib {
    fx: Fx,
    main: String,
}

impl Lib {
    /// A library with the paper whose references are looked up, one cited paper it already has by
    /// DOI and one it already has by title (with no DOI).
    fn new() -> Self {
        let fx = Fx::new();
        let main = fx.reference("The paper being read", "");
        set_doi(&fx, &main, MAIN_DOI);
        let by_doi = fx.reference("A different title for the same work", "");
        set_doi(&fx, &by_doi, "10.1000/Alpha");
        fx.reference("Beta results on sleep and memory consolidation", "");
        Self { fx, main }
    }
}

fn set_doi(fx: &Fx, reference: &str, doi: &str) {
    fx.db
        .with_writer(|c| {
            c.execute(
                "UPDATE reference SET doi = ?1 WHERE id = ?2",
                params![doi, reference],
            )?;
            Ok(())
        })
        .unwrap();
}

async fn openalex() -> MockTransport {
    let transport = MockTransport::new();
    transport
        .register_fixture(
            &format!("works/https://doi.org/{MAIN_DOI}"),
            200,
            json!({"referenced_works": [
                "https://openalex.org/W1", "https://openalex.org/W2", "https://openalex.org/W3"
            ]})
            .to_string(),
        )
        .await;
    transport
        .register_fixture(
            "filter=openalex:W1|W2|W3",
            200,
            json!({"results": [
                // Returned in another order than the paper lists them.
                work("W3", Some("10.1000/gamma"), "Gamma: a method for studying coral reefs", 2020, &["Cora Reef", "Alan Turing"]),
                work("W1", Some("10.1000/alpha"), "Alpha findings", 2018, &["Ada Lovelace"]),
                work("W2", None, "Beta Results on Sleep and Memory Consolidation!", 2019, &[]),
            ]})
            .to_string(),
        )
        .await;
    transport
}

#[tokio::test]
async fn the_works_a_paper_cites_are_split_into_the_ones_the_library_has_and_the_ones_it_does_not()
{
    let lib = Lib::new();
    let found = find(
        &lib.fx.db,
        &openalex().await,
        &ResolverSettings::default(),
        &lib.main,
    )
    .await
    .unwrap();
    assert_eq!(found.status, LookupStatus::Found);
    assert_eq!(found.from, Some(CitedFrom::OpenAlex));
    assert_eq!(found.total, 3);
    assert_eq!(
        found.in_library, 2,
        "one matched by DOI (any case), one by title"
    );
    assert_eq!(found.missing.len(), 1);
    let gamma = &found.missing[0];
    assert_eq!(gamma.title, "Gamma: a method for studying coral reefs");
    assert_eq!(gamma.doi.as_deref(), Some("10.1000/gamma"));
    assert_eq!(gamma.year, Some(2020));
    assert_eq!(gamma.authors, vec!["Cora Reef", "Alan Turing"]);
}

#[tokio::test]
async fn the_missing_works_keep_the_order_of_the_paper() {
    let lib = Lib::new();
    let transport = MockTransport::new();
    transport
        .register_fixture(
            &format!("works/https://doi.org/{MAIN_DOI}"),
            200,
            json!({"referenced_works": ["https://openalex.org/W9", "https://openalex.org/W8"]})
                .to_string(),
        )
        .await;
    transport
        .register_fixture(
            "filter=openalex:W9|W8",
            200,
            json!({"results": [
                work("W8", None, "Second listed work in the paper", 2001, &[]),
                work("W9", None, "First listed work in the paper", 2000, &[]),
            ]})
            .to_string(),
        )
        .await;
    let found = find(
        &lib.fx.db,
        &transport,
        &ResolverSettings::default(),
        &lib.main,
    )
    .await
    .unwrap();
    let titles: Vec<_> = found.missing.iter().map(|w| w.title.as_str()).collect();
    assert_eq!(
        titles,
        vec![
            "First listed work in the paper",
            "Second listed work in the paper"
        ]
    );
}

#[tokio::test]
async fn a_paper_with_no_doi_asks_nobody() {
    let fx = Fx::new();
    let paper = fx.reference("No identifier", "");
    let transport = Counting(AtomicUsize::new(0));
    let found = find(&fx.db, &transport, &ResolverSettings::default(), &paper)
        .await
        .unwrap();
    assert_eq!(found.status, LookupStatus::NoDoi);
    assert_eq!(transport.0.load(Ordering::SeqCst), 0);
}

#[tokio::test]
async fn with_openalex_switched_off_in_settings_nobody_is_asked() {
    let lib = Lib::new();
    let mut settings = ResolverSettings::default();
    settings
        .provider_enabled
        .insert("openalex".to_string(), false);
    let transport = Counting(AtomicUsize::new(0));
    let found = find(&lib.fx.db, &transport, &settings, &lib.main)
        .await
        .unwrap();
    assert_eq!(found.status, LookupStatus::OpenAlexOff);
    assert_eq!(transport.0.load(Ordering::SeqCst), 0);
}

#[tokio::test]
async fn a_paper_openalex_does_not_know_says_so() {
    let lib = Lib::new();
    let transport = MockTransport::new(); // every url is 404
    let found = find(
        &lib.fx.db,
        &transport,
        &ResolverSettings::default(),
        &lib.main,
    )
    .await
    .unwrap();
    assert_eq!(found.status, LookupStatus::NoOpenAlexData);
    assert!(found.missing.is_empty());
}

#[tokio::test]
async fn a_paper_with_an_empty_reference_list_says_so() {
    let lib = Lib::new();
    let transport = MockTransport::new();
    transport
        .register_fixture(
            &format!("works/https://doi.org/{MAIN_DOI}"),
            200,
            json!({"referenced_works": []}).to_string(),
        )
        .await;
    let found = find(
        &lib.fx.db,
        &transport,
        &ResolverSettings::default(),
        &lib.main,
    )
    .await
    .unwrap();
    assert_eq!(found.status, LookupStatus::NoOpenAlexData);
}

#[tokio::test]
async fn a_network_failure_is_explained_and_changes_nothing() {
    let lib = Lib::new();
    let transport = Counting(AtomicUsize::new(0));
    let error = find(
        &lib.fx.db,
        &transport,
        &ResolverSettings::default(),
        &lib.main,
    )
    .await
    .unwrap_err();
    assert!(
        error.to_string().contains("could not reach OpenAlex"),
        "{error}"
    );
    let count = lib.fx.db.with_reader(|c| {
        Ok(c.query_row("SELECT count(*) FROM reference", [], |r| r.get::<_, i64>(0))?)
    });
    assert_eq!(count.unwrap(), 3, "nothing was added");
}

#[tokio::test]
async fn a_long_list_is_cut_and_the_answer_says_how_many_were_left_out() {
    let lib = Lib::new();
    let ids: Vec<String> = (1..=450)
        .map(|n| format!("https://openalex.org/W{n}"))
        .collect();
    let transport = MockTransport::new();
    transport
        .register_fixture(
            &format!("works/https://doi.org/{MAIN_DOI}"),
            200,
            json!({ "referenced_works": ids }).to_string(),
        )
        .await;
    transport
        .register_fixture("filter=openalex:", 200, json!({"results": []}).to_string())
        .await;
    let found = find(
        &lib.fx.db,
        &transport,
        &ResolverSettings::default(),
        &lib.main,
    )
    .await
    .unwrap();
    assert_eq!(found.total, 450);
    assert_eq!(found.left_out, 50);
}

// ---- adding -----------------------------------------------------------------------------------

fn gamma() -> CitedWork {
    CitedWork {
        key: "k".to_string(),
        title: "Gamma: a method for studying coral reefs".to_string(),
        authors: vec!["Cora Reef".to_string(), "Plato".to_string()],
        year: Some(2020),
        doi: Some("10.1000/gamma".to_string()),
        from: CitedFrom::OpenAlex,
    }
}

fn count(lib: &Lib) -> i64 {
    lib.fx
        .db
        .with_reader(|c| {
            Ok(c.query_row(
                "SELECT count(*) FROM reference WHERE deleted_at IS NULL",
                [],
                |r| r.get(0),
            )?)
        })
        .unwrap()
}

#[test]
fn adding_a_missing_work_makes_one_paper_and_a_second_add_does_not_make_another() {
    let lib = Lib::new();
    let before = count(&lib);
    let first = add(&lib.fx.db, &lib.fx.ws, &gamma()).unwrap();
    assert_eq!(first.status, AddStatus::Added);
    assert_eq!(count(&lib), before + 1);

    let second = add(&lib.fx.db, &lib.fx.ws, &gamma()).unwrap();
    assert_eq!(second.status, AddStatus::AlreadyInLibrary);
    assert_eq!(second.reference_id, first.reference_id);
    assert_eq!(count(&lib), before + 1, "no duplicate");

    let stored = lib
        .fx
        .db
        .with_reader(|c| {
            Ok(c.query_row(
                "SELECT doi, date FROM reference WHERE id = ?1",
                params![first.reference_id],
                |r| {
                    Ok((
                        r.get::<_, Option<String>>(0)?,
                        r.get::<_, Option<String>>(1)?,
                    ))
                },
            )?)
        })
        .unwrap();
    assert_eq!(
        stored,
        (Some("10.1000/gamma".to_string()), Some("2020".to_string()))
    );
}

#[test]
fn a_work_the_library_has_by_doi_or_by_title_is_not_added_again() {
    let lib = Lib::new();
    let before = count(&lib);
    let mut by_doi = gamma();
    by_doi.title = "Some other title entirely".to_string();
    by_doi.doi = Some("https://doi.org/10.1000/ALPHA".to_string());
    assert_eq!(
        add(&lib.fx.db, &lib.fx.ws, &by_doi).unwrap().status,
        AddStatus::AlreadyInLibrary
    );
    let mut by_title = gamma();
    by_title.doi = None;
    by_title.title = "Beta results on sleep and memory consolidation".to_string();
    assert_eq!(
        add(&lib.fx.db, &lib.fx.ws, &by_title).unwrap().status,
        AddStatus::AlreadyInLibrary
    );
    assert_eq!(count(&lib), before);
}

#[test]
fn an_entry_without_a_title_is_not_added() {
    let lib = Lib::new();
    let mut empty = gamma();
    empty.title = "  ".to_string();
    assert!(add(&lib.fx.db, &lib.fx.ws, &empty).is_err());
}

#[test]
fn works_read_from_the_papers_own_list_are_compared_and_marked_unchecked_when_added() {
    let lib = Lib::new();
    let listed = vec![
        CitedWork {
            key: "entry-0".to_string(),
            title: "Alpha".to_string(),
            authors: vec![],
            year: None,
            doi: Some("10.1000/alpha".to_string()),
            from: CitedFrom::PaperList,
        },
        CitedWork {
            key: "entry-1".to_string(),
            title: "A work only the paper knows about".to_string(),
            authors: vec!["Ada Lovelace".to_string()],
            year: Some(1843),
            doi: None,
            from: CitedFrom::PaperList,
        },
    ];
    let found = lib
        .fx
        .db
        .with_reader(|c| compare(c, &lib.fx.ws, listed))
        .unwrap();
    assert_eq!(
        (found.total, found.in_library, found.missing.len()),
        (2, 1, 1)
    );
    assert_eq!(found.from, Some(CitedFrom::PaperList));

    let added = add(&lib.fx.db, &lib.fx.ws, &found.missing[0]).unwrap();
    let extra: String = lib
        .fx
        .db
        .with_reader(|c| {
            Ok(c.query_row(
                "SELECT extra_fields FROM reference WHERE id = ?1",
                params![added.reference_id],
                |r| r.get(0),
            )?)
        })
        .unwrap();
    assert!(extra.contains("paper_reference_list_unchecked"), "{extra}");
}

/// The own-key-free route must stay that way: no gateway, no key, no AI anywhere in this module.
#[test]
fn this_module_has_no_way_to_use_ai() {
    let source = include_str!("mod.rs");
    for forbidden in ["gateway", "crate::ai", "OpenAiKey"] {
        assert!(
            !source.contains(forbidden),
            "cited/mod.rs mentions {forbidden}"
        );
    }
}
