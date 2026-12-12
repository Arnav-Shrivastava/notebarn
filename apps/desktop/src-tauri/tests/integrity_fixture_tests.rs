// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Each status, for each of the four services, against the recorded responses in
//! `tests/fixtures/integrity/` (see its manifest): found, details differ, nothing found, a service
//! that errors and a service at its limit. No request leaves the computer.

use std::path::Path;

use notebarn_lib::db::references::create_item;
use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::integrity::job::{enqueue, run_with};
use notebarn_lib::integrity::store;
use notebarn_lib::integrity::verify::Status;
use notebarn_lib::models::{
    AddCreatorInput, BackgroundJob, CreateItemInput, CreateWorkspaceInput, Workspace,
};
use notebarn_lib::queue::control::JobContext;
use notebarn_lib::resolvers::transport::MockTransport;
use notebarn_lib::resolvers::types::ResolverSettings;
use tempfile::{tempdir, TempDir};

const CROSSREF_FOUND: &str = include_str!("fixtures/crossref_10_1038_nature12373.json");
const OPENALEX_FOUND: &str = include_str!("fixtures/openalex_nature12373.json");
const PUBMED_FOUND: &str = include_str!("fixtures/pubmed_33242416.json");
const ARXIV_FOUND: &str = include_str!("fixtures/arxiv_1706_03762.xml");
const CROSSREF_EMPTY: &str = include_str!("fixtures/integrity/crossref_search_empty.json");
const OPENALEX_EMPTY: &str = include_str!("fixtures/integrity/openalex_search_empty.json");
const PUBMED_EMPTY: &str = include_str!("fixtures/integrity/pubmed_esearch_empty.json");
const ARXIV_EMPTY: &str = include_str!("fixtures/integrity/arxiv_search_empty.xml");

const CROSSREF: &str = "api.crossref.org";
const OPENALEX: &str = "api.openalex.org";
const PUBMED: &str = "eutils.ncbi.nlm.nih.gov";
const ARXIV: &str = "export.arxiv.org";

/// A reference as a person might have typed it.
#[derive(Clone)]
struct Spec {
    item_type: &'static str,
    title: &'static str,
    family: &'static str,
    given: &'static str,
    year: &'static str,
    venue: Option<&'static str>,
    doi: Option<&'static str>,
    pmid: Option<&'static str>,
    arxiv: Option<&'static str>,
}

const NATURE: Spec = Spec {
    item_type: "journalArticle",
    title: "Nanometre-scale thermometry in a living cell",
    family: "Kucsko",
    given: "G.",
    year: "2013",
    venue: Some("Nature"),
    doi: Some("10.1038/nature12373"),
    pmid: None,
    arxiv: None,
};

const PROTEIN: Spec = Spec {
    item_type: "journalArticle",
    title: "Improved protein structure prediction using potentials from deep learning",
    family: "Senior",
    given: "AW",
    year: "2020",
    venue: Some("Nature"),
    doi: None,
    pmid: Some("33242416"),
    arxiv: None,
};

const ATTENTION: Spec = Spec {
    item_type: "preprint",
    title: "Attention Is All You Need",
    family: "Vaswani",
    given: "Ashish",
    year: "2017",
    venue: None,
    doi: None,
    pmid: None,
    arxiv: Some("1706.03762"),
};

/// An article that nobody has written, with no identifier.
const INVENTED: Spec = Spec {
    item_type: "journalArticle",
    title: "Lunar phase and the grading of undergraduate chemistry examinations",
    family: "Okonkwo",
    given: "Ifeoma",
    year: "2018",
    venue: Some("Journal of Chemical Education"),
    doi: None,
    pmid: None,
    arxiv: None,
};

fn database() -> (TempDir, Db, Workspace) {
    let tmp = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths).expect("init db");
    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Fixtures".into(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("workspace");
    (tmp, db, ws)
}

fn add(db: &Db, ws: &Workspace, spec: &Spec) -> String {
    create_item(
        db,
        CreateItemInput {
            workspace_id: ws.id.clone(),
            item_type: spec.item_type.into(),
            title: spec.title.into(),
            abstract_text: None,
            publication_title: spec.venue.map(str::to_string),
            date: Some(spec.year.into()),
            volume: None,
            issue: None,
            pages: None,
            publisher: None,
            language: None,
            doi: spec.doi.map(str::to_string),
            isbn: None,
            arxiv_id: spec.arxiv.map(str::to_string),
            pmid: spec.pmid.map(str::to_string),
            url: None,
            citation_key: None,
            extra_fields: None,
            status: None,
            creators: Some(vec![AddCreatorInput {
                creator_type: "author".into(),
                first_name: Some(spec.given.into()),
                last_name: Some(spec.family.into()),
                literal_name: None,
                orcid: None,
                position: Some(0),
            }]),
            collection_ids: None,
            tags: None,
        },
    )
    .expect("create item")
    .reference
    .id
}

async fn check(spec: &Spec, mock: &MockTransport, settings: &ResolverSettings) -> Status {
    let (_tmp, db, ws) = database();
    let id = add(&db, &ws, spec);
    let job: BackgroundJob = enqueue(&db, &ws.id, vec![id.clone()], 50).expect("enqueue");
    run_with(
        &db,
        &job,
        &JobContext::new(&db, &job.id, None),
        mock,
        settings,
    )
    .await
    .map_err(|_| "the job failed")
    .unwrap();
    db.with_reader(|c| store::get(c, &id))
        .unwrap()
        .expect("a result")
        .status
}

/// Every service answers "nothing" to a search.
async fn nothing_anywhere(mock: &MockTransport) {
    mock.register_fixture(CROSSREF, 200, CROSSREF_EMPTY.into())
        .await;
    mock.register_fixture(OPENALEX, 200, OPENALEX_EMPTY.into())
        .await;
    mock.register_fixture(PUBMED, 200, PUBMED_EMPTY.into())
        .await;
    mock.register_fixture(ARXIV, 200, ARXIV_EMPTY.into()).await;
}

fn only(service: &str) -> ResolverSettings {
    let mut settings = ResolverSettings::default();
    for (name, on) in settings.provider_enabled.iter_mut() {
        *on = name == service;
    }
    settings
}

#[test]
fn the_manifest_names_files_that_exist_and_says_where_each_came_from() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/integrity");
    let manifest: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(dir.join("manifest.json")).unwrap()).unwrap();
    let files = manifest["files"].as_array().unwrap();
    assert!(files.len() >= 8);
    for entry in files {
        let file = entry["file"].as_str().unwrap();
        assert!(dir.join(file).exists(), "{file} is missing");
        for key in ["service", "request", "kind", "origin"] {
            assert!(
                entry[key].as_str().is_some_and(|v| !v.is_empty()),
                "{file}: {key}"
            );
        }
    }
    assert!(manifest["note"]
        .as_str()
        .unwrap()
        .contains("The 7.1 bodies are not recordings"));
    // A body that is a recording says on which day it was made.
    for entry in files {
        let origin = entry["origin"].as_str().unwrap();
        if let Some(rest) = origin.strip_prefix("recorded ") {
            assert!(
                rest.starts_with("20") && rest.get(4..5) == Some("-"),
                "{origin}"
            );
        }
    }
}

#[tokio::test]
async fn crossref_found_and_details_differ() {
    let mock = MockTransport::new();
    mock.register_fixture(CROSSREF, 200, CROSSREF_FOUND.into())
        .await;
    assert_eq!(
        check(&NATURE, &mock, &only("crossref")).await,
        Status::Verified
    );
    let altered = Spec {
        year: "2009",
        ..NATURE
    };
    assert_eq!(
        check(&altered, &mock, &only("crossref")).await,
        Status::DetailsDiffer
    );
}

#[tokio::test]
async fn openalex_found_and_details_differ() {
    let mock = MockTransport::new();
    mock.register_fixture(OPENALEX, 200, OPENALEX_FOUND.into())
        .await;
    assert_eq!(
        check(&NATURE, &mock, &only("openalex")).await,
        Status::Verified
    );
    let altered = Spec {
        family: "Nobody",
        year: "2009",
        ..NATURE
    };
    assert_eq!(
        check(&altered, &mock, &only("openalex")).await,
        Status::DetailsDiffer
    );
}

#[tokio::test]
async fn pubmed_found_and_details_differ() {
    let mock = MockTransport::new();
    mock.register_fixture(PUBMED, 200, PUBMED_FOUND.into())
        .await;
    assert_eq!(
        check(&PROTEIN, &mock, &only("pubmed")).await,
        Status::Verified
    );
    let altered = Spec {
        year: "2011",
        ..PROTEIN
    };
    assert_eq!(
        check(&altered, &mock, &only("pubmed")).await,
        Status::DetailsDiffer
    );
}

#[tokio::test]
async fn arxiv_found_and_details_differ() {
    let mock = MockTransport::new();
    mock.register_fixture(ARXIV, 200, ARXIV_FOUND.into()).await;
    assert_eq!(
        check(&ATTENTION, &mock, &only("arxiv")).await,
        Status::Verified
    );
    let altered = Spec {
        year: "2012",
        ..ATTENTION
    };
    assert_eq!(
        check(&altered, &mock, &only("arxiv")).await,
        Status::DetailsDiffer
    );
}

#[tokio::test]
async fn when_every_service_answers_with_nothing_an_article_is_flagged_and_a_book_is_not() {
    let mock = MockTransport::new();
    nothing_anywhere(&mock).await;
    let settings = ResolverSettings::default();
    assert_eq!(
        check(&INVENTED, &mock, &settings).await,
        Status::PossiblyHallucinated
    );
    let book = Spec {
        item_type: "book",
        venue: None,
        ..INVENTED
    };
    assert_eq!(check(&book, &mock, &settings).await, Status::NotFound);
    let thesis = Spec {
        item_type: "thesis",
        ..INVENTED
    };
    assert_eq!(check(&thesis, &mock, &settings).await, Status::NotFound);
}

#[tokio::test]
async fn one_service_that_errors_or_is_at_its_limit_never_gives_not_found() {
    for service in [CROSSREF, OPENALEX, PUBMED] {
        for (code, text) in [(500, "server error"), (429, "slow down")] {
            let mock = MockTransport::new();
            nothing_anywhere(&mock).await;
            mock.register_fixture(service, code, text.into()).await;
            let status = check(&INVENTED, &mock, &ResolverSettings::default()).await;
            assert_eq!(status, Status::CouldNotCheck, "{service} answered {code}");
        }
    }
    // A preprint also asks arXiv.
    for (code, text) in [(500, "server error"), (429, "slow down")] {
        let mock = MockTransport::new();
        nothing_anywhere(&mock).await;
        mock.register_fixture(ARXIV, code, text.into()).await;
        let preprint = Spec {
            item_type: "preprint",
            venue: None,
            arxiv: None,
            ..INVENTED
        };
        assert_eq!(
            check(&preprint, &mock, &ResolverSettings::default()).await,
            Status::CouldNotCheck,
            "arXiv answered {code}"
        );
    }
}
