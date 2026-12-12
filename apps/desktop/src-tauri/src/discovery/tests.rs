// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use std::sync::Mutex;

use chrono::{DateTime, Utc};
use serde_json::{json, Value};

use super::library::{LibraryIndex, MatchedBy};
use super::*;
use crate::cited::{self, CitedFrom, CitedWork};
use crate::db::workspaces::create_workspace;
use crate::db::{Db, DbPaths};
use crate::models::CreateWorkspaceInput;
use crate::resolvers::transport::{HttpResponse, MockTransport, Transport, TransportError};
use crate::resolvers::types::ResolverSettings;

const SEED_LINKS: &str = include_str!("../../tests/fixtures/openalex_discovery/seed_links.json");
const REFERENCES: &str = include_str!("../../tests/fixtures/openalex_discovery/references.json");
const RELATED: &str = include_str!("../../tests/fixtures/openalex_discovery/related.json");
const CITED_BY_1: &str =
    include_str!("../../tests/fixtures/openalex_discovery/cited_by_page1.json");
const CITED_BY_2: &str =
    include_str!("../../tests/fixtures/openalex_discovery/cited_by_page2.json");
const NO_RESULTS: &str = include_str!("../../tests/fixtures/openalex_discovery/no_results.json");

const SEED_DOI: &str = "10.9999/seed.2024.001";

fn at(text: &str) -> DateTime<Utc> {
    DateTime::parse_from_rfc3339(text)
        .unwrap()
        .with_timezone(&Utc)
}

struct World {
    _tmp: tempfile::TempDir,
    db: Db,
    workspace: String,
    settings: ResolverSettings,
}

fn world() -> World {
    let tmp = tempfile::tempdir().unwrap();
    let (db, _) = Db::init(DbPaths::from_base_dir(tmp.path().to_path_buf()).unwrap()).unwrap();
    let workspace = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Discovery".into(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .unwrap()
    .id;
    World {
        _tmp: tmp,
        db,
        workspace,
        settings: ResolverSettings::default(),
    }
}

impl World {
    fn discovery<'a>(&'a self, transport: &'a dyn Transport, now: &str) -> Discovery<'a> {
        Discovery {
            db: &self.db,
            transport,
            settings: &self.settings,
            now: at(now),
        }
    }
}

async fn seeded_transport() -> MockTransport {
    let t = MockTransport::new();
    t.register_fixture(
        &format!("works/https://doi.org/{SEED_DOI}"),
        200,
        SEED_LINKS.into(),
    )
    .await;
    t.register_fixture(
        "filter=openalex:W9000000201|W9000000202|W9000000203",
        200,
        REFERENCES.into(),
    )
    .await;
    t.register_fixture(
        "filter=openalex:W9000000301|W9000000302",
        200,
        RELATED.into(),
    )
    .await;
    t.register_fixture(
        "filter=cites:W9000000100&sort=cited_by_count:desc&per_page=25&page=1",
        200,
        CITED_BY_1.into(),
    )
    .await;
    t.register_fixture(
        "filter=cites:W9000000100&sort=cited_by_count:desc&per_page=25&page=2",
        200,
        CITED_BY_2.into(),
    )
    .await;
    t
}

fn seed() -> WorkRef {
    WorkRef::Doi(SEED_DOI.to_string())
}

const NOW: &str = "2026-12-10T09:00:00Z";

#[tokio::test]
async fn references_come_back_in_the_order_the_paper_lists_them_without_repeats() {
    let w = world();
    let t = seeded_transport().await;
    let list = w
        .discovery(&t, NOW)
        .references_of(&seed(), false)
        .await
        .unwrap();
    let ids: Vec<&str> = list.works.iter().map(|x| x.openalex_id.as_str()).collect();
    // The paper lists 201, 202, 203 (201 twice); the fixture answers in another order.
    assert_eq!(ids, ["W9000000201", "W9000000202", "W9000000203"]);
    assert_eq!(list.total, Some(3));
    assert_eq!(list.left_out, 0);
    assert!(!list.from_cache && !list.stale);
    let first = &list.works[0];
    assert_eq!(first.doi.as_deref(), Some("10.9999/ref.201"));
    assert_eq!(first.cited_by_count, 210);
    assert_eq!(first.year, Some(2017));
    assert_eq!(first.venue.as_deref(), Some("Journal of Imaginary Studies"));
    assert_eq!(first.authors[0].name, "Tomas Lindqvist");
    assert_eq!(first.authors[0].openalex_id.as_deref(), Some("A9000000002"));
    assert_eq!(list.works[1].doi, None);
}

#[tokio::test]
async fn related_works_come_from_the_related_works_field() {
    let w = world();
    let t = seeded_transport().await;
    let list = w.discovery(&t, NOW).related(&seed(), false).await.unwrap();
    assert_eq!(list.works.len(), 2);
    assert_eq!(list.works[0].openalex_id, "W9000000301");
    assert_eq!(list.total, Some(2));
}

#[tokio::test]
async fn references_and_related_share_one_lookup_of_the_paper() {
    let w = world();
    let t = seeded_transport().await;
    let d = w.discovery(&t, NOW);
    d.references_of(&seed(), false).await.unwrap();
    d.related(&seed(), false).await.unwrap();
    let singles = t
        .requests()
        .iter()
        .filter(|r| r.url.contains("works/https://doi.org/"))
        .count();
    assert_eq!(singles, 1, "the paper's own record is asked once");
}

#[tokio::test]
async fn citing_works_page_by_page_and_say_when_there_are_more() {
    let w = world();
    let t = seeded_transport().await;
    let d = w.discovery(&t, NOW);
    let first = d
        .cited_by(&seed(), 1, CitedBySort::MostCited, false)
        .await
        .unwrap();
    assert_eq!(first.works.len(), 25);
    assert_eq!(first.total, Some(30));
    assert!(first.has_more);
    let second = d
        .cited_by(&seed(), 2, CitedBySort::MostCited, false)
        .await
        .unwrap();
    assert_eq!(second.works.len(), 5);
    assert!(!second.has_more);
    let urls: Vec<String> = t.requests().iter().map(|r| r.url.clone()).collect();
    assert!(urls.iter().any(|u| u.contains("page=2")), "{urls:?}");
    assert!(
        urls.iter().all(|u| !u.contains("cursor")),
        "cursor paging needs a key, so it is never used"
    );
}

#[tokio::test]
async fn the_newest_sort_is_asked_for_by_name() {
    let w = world();
    let t = seeded_transport().await;
    t.register_fixture("sort=publication_date:desc", 200, NO_RESULTS.into())
        .await;
    let list = w
        .discovery(&t, NOW)
        .cited_by(&seed(), 1, CitedBySort::Newest, false)
        .await
        .unwrap();
    assert!(list.works.is_empty());
    assert!(!list.has_more);
}

fn doi_list(n: usize) -> Vec<String> {
    (0..n).map(|i| format!("10.9999/batch.{i:03}")).collect()
}

#[tokio::test]
async fn a_hundred_dois_are_one_request_and_a_hundred_and_one_are_two() {
    let w = world();
    let t = MockTransport::new();
    t.register_fixture("filter=doi:", 200, NO_RESULTS.into())
        .await;
    let d = w.discovery(&t, NOW);
    d.works_by_dois(&doi_list(100), false).await.unwrap();
    assert_eq!(t.requests().len(), 1);
    d.works_by_dois(&doi_list(101), true).await.unwrap();
    let urls: Vec<String> = t.requests().iter().map(|r| r.url.clone()).collect();
    assert_eq!(urls.len(), 3, "100 in one filter, then 100 and 1");
    let first = &urls[1];
    assert_eq!(first.matches('|').count(), 99, "{first}");
}

#[tokio::test]
async fn a_doi_with_a_comma_is_asked_for_on_its_own_not_in_the_filter() {
    let w = world();
    let t = MockTransport::new();
    t.register_fixture("filter=doi:", 200, NO_RESULTS.into())
        .await;
    let body = json!({"id":"https://openalex.org/W9000000777","title":"A paper with an awkward DOI in its address"});
    t.register_fixture(
        "works/https://doi.org/10.9999/odd%2C1",
        200,
        body.to_string(),
    )
    .await;
    let list = w
        .discovery(&t, NOW)
        .works_by_dois(&["10.9999/odd,1".into(), "10.9999/plain".into()], false)
        .await
        .unwrap();
    assert_eq!(list.works.len(), 1);
    assert_eq!(list.works[0].openalex_id, "W9000000777");
    let urls: Vec<String> = t.requests().iter().map(|r| r.url.clone()).collect();
    let filter = urls.iter().find(|u| u.contains("filter=doi:")).unwrap();
    assert!(
        !filter.contains("odd,1") && !filter.contains("odd%2C1"),
        "{filter}"
    );
}

#[tokio::test]
async fn a_doi_openalex_does_not_know_is_absent_and_an_empty_answer_is_empty() {
    let w = world();
    let t = MockTransport::new();
    t.register_fixture("filter=doi:", 200, NO_RESULTS.into())
        .await;
    let list = w
        .discovery(&t, NOW)
        .works_by_dois(&["10.9999/unknown".into()], false)
        .await
        .unwrap();
    assert!(list.works.is_empty());
    // A paper OpenAlex has never heard of says so, rather than showing three empty lists.
    let error = w
        .discovery(&t, NOW)
        .references_of(&WorkRef::Doi("10.9999/never".into()), false)
        .await
        .unwrap_err();
    assert_eq!(error, DiscoveryError::NotKnown);
}

#[tokio::test]
async fn a_paper_with_no_doi_cannot_be_asked_about() {
    let w = world();
    let t = MockTransport::new();
    let error = w
        .discovery(&t, NOW)
        .references_of(&WorkRef::Doi("  ".into()), false)
        .await
        .unwrap_err();
    assert_eq!(error, DiscoveryError::NoIdentifier);
    assert!(error.to_string().contains("Find it by title"));
    assert!(t.requests().is_empty());
}

#[tokio::test]
async fn a_second_ask_is_answered_from_the_saved_copy_and_refresh_asks_again() {
    let w = world();
    let t = seeded_transport().await;
    let d = w.discovery(&t, NOW);
    d.references_of(&seed(), false).await.unwrap();
    let after_first = t.requests().len();
    let again = d.references_of(&seed(), false).await.unwrap();
    assert!(again.from_cache && !again.stale);
    assert_eq!(again.fetched_at, "2026-12-10T09:00:00Z");
    assert_eq!(t.requests().len(), after_first, "nothing was asked");
    let refreshed = d.references_of(&seed(), true).await.unwrap();
    assert!(!refreshed.from_cache);
    assert!(t.requests().len() > after_first);
}

fn expire_saved_answers(w: &World) {
    w.db.with_writer(|c| {
        c.execute(
            "UPDATE metadata_cache SET expires_at = '2000-01-01T00:00:00+00:00'",
            [],
        )?;
        Ok(())
    })
    .unwrap();
}

#[tokio::test]
async fn offline_an_older_copy_still_opens_with_its_date() {
    let w = world();
    let t = seeded_transport().await;
    w.discovery(&t, NOW)
        .references_of(&seed(), false)
        .await
        .unwrap();
    expire_saved_answers(&w);
    t.go_offline();
    let list = w
        .discovery(&t, "2026-12-20T09:00:00Z")
        .references_of(&seed(), false)
        .await
        .unwrap();
    assert_eq!(list.works.len(), 3);
    assert!(list.from_cache && list.stale);
    assert_eq!(list.fetched_at, "2026-12-10T09:00:00Z");
}

#[tokio::test]
async fn offline_with_nothing_saved_says_so_plainly() {
    let w = world();
    let t = seeded_transport().await;
    t.go_offline();
    let error = w
        .discovery(&t, NOW)
        .references_of(&seed(), false)
        .await
        .unwrap_err();
    assert_eq!(error, DiscoveryError::Offline);
    assert!(error.to_string().contains("could not reach OpenAlex"));
}

struct Limited {
    daily: bool,
    asked: Mutex<u32>,
}

#[async_trait::async_trait]
impl Transport for Limited {
    async fn fetch(
        &self,
        _: &'static str,
        _: &str,
        _: &[(&str, &str)],
    ) -> Result<HttpResponse, TransportError> {
        *self.asked.lock().unwrap() += 1;
        Err(TransportError::LimitReached {
            service: "openalex",
            retry_after: Some(3600),
            daily: self.daily,
        })
    }
}

#[tokio::test]
async fn when_the_free_allowance_is_used_up_the_person_is_told_and_nothing_is_retried() {
    let w = world();
    let limited = Limited {
        daily: true,
        asked: Mutex::new(0),
    };
    let error = w
        .discovery(&limited, NOW)
        .references_of(&seed(), false)
        .await
        .unwrap_err();
    assert_eq!(
        error,
        DiscoveryError::DailyLimit {
            resets_in_seconds: Some(3600)
        }
    );
    assert!(error.to_string().contains("used up"));
    assert_eq!(
        *limited.asked.lock().unwrap(),
        1,
        "one request, no retry loop"
    );
}

#[tokio::test]
async fn when_the_allowance_is_used_up_saved_answers_stay_on_screen() {
    let w = world();
    let t = seeded_transport().await;
    w.discovery(&t, NOW)
        .references_of(&seed(), false)
        .await
        .unwrap();
    expire_saved_answers(&w);
    let limited = Limited {
        daily: true,
        asked: Mutex::new(0),
    };
    let list = w
        .discovery(&limited, "2026-12-20T09:00:00Z")
        .references_of(&seed(), false)
        .await
        .unwrap();
    assert_eq!(list.works.len(), 3);
    assert!(list.stale);
}

#[tokio::test]
async fn a_switched_off_service_is_never_asked() {
    let mut w = world();
    w.settings.provider_enabled.insert("openalex".into(), false);
    let t = seeded_transport().await;
    let error = w
        .discovery(&t, NOW)
        .references_of(&seed(), false)
        .await
        .unwrap_err();
    assert_eq!(error, DiscoveryError::Off);
    assert!(t.requests().is_empty());
}

#[tokio::test]
async fn requests_name_only_identifiers_and_filters_never_a_title_or_an_email() {
    let w = world();
    let settings = ResolverSettings {
        contact_email: "reader@example.org".into(),
        ..ResolverSettings::default()
    };
    let t = seeded_transport().await;
    let d = Discovery {
        db: &w.db,
        transport: &t,
        settings: &settings,
        now: at(NOW),
    };
    d.references_of(&seed(), false).await.unwrap();
    d.related(&seed(), false).await.unwrap();
    d.cited_by(&seed(), 1, CitedBySort::MostCited, false)
        .await
        .unwrap();
    for request in t.requests() {
        assert!(
            request.url.starts_with("https://api.openalex.org/"),
            "{}",
            request.url
        );
        assert!(!request.url.contains("mailto") && !request.url.contains("reader"));
        assert!(!request.url.contains("sleep") && !request.url.contains("search="));
        assert!(!request.url.contains("api_key"));
        let headers = format!("{:?}", request.headers);
        assert!(!headers.contains("reader@example.org"), "{headers}");
    }
}

#[test]
fn text_from_openalex_is_made_plain() {
    let hidden: String = "obey"
        .chars()
        .map(|c| char::from_u32(0xE0000 + c as u32).unwrap())
        .collect();
    let work: Value = json!({
        "id": "https://openalex.org/W1",
        "title": format!("A\u{200B} title\u{202E}  with   gaps{hidden}"),
        "cited_by_count": 4,
    });
    assert_eq!(parse_work(&work).unwrap().title, "A title with gaps");
    assert!(parse_work(&json!({"id": "https://openalex.org/W2"})).is_none());
    assert!(parse_work(&json!({"id": "not-an-id", "title": "A title"})).is_none());
}

fn add_to_library(w: &World, title: &str, doi: Option<&str>, key: Option<&str>) -> String {
    let work = CitedWork {
        key: key.unwrap_or("entry").to_string(),
        title: title.to_string(),
        authors: vec!["Rina Okafor".into()],
        year: Some(2020),
        doi: doi.map(str::to_string),
        from: if key.is_some() {
            CitedFrom::OpenAlex
        } else {
            CitedFrom::PaperList
        },
    };
    cited::add(&w.db, &w.workspace, &work).unwrap().reference_id
}

fn work(id: &str, title: &str, doi: Option<&str>) -> DiscoveryWork {
    DiscoveryWork {
        openalex_id: id.to_string(),
        doi: doi.map(str::to_string),
        title: title.to_string(),
        authors: Vec::new(),
        year: None,
        venue: None,
        cited_by_count: 0,
    }
}

#[test]
fn the_library_flag_matches_by_doi_then_openalex_id_then_whole_title() {
    let w = world();
    let by_doi = add_to_library(
        &w,
        "Matched by its DOI alone",
        Some("10.9999/Match.1"),
        None,
    );
    let by_id = add_to_library(
        &w,
        "Matched through the OpenAlex id kept when it was added",
        None,
        Some("https://openalex.org/W9000000555"),
    );
    let by_title = add_to_library(&w, "Matched by its whole title only", None, None);
    let index =
        w.db.with_reader(|c| LibraryIndex::load(c, &w.workspace))
            .unwrap();

    let found = index
        .find(&work(
            "W1",
            "Some other title entirely",
            Some("10.9999/match.1"),
        ))
        .unwrap();
    assert_eq!(
        (found.reference_id.as_str(), found.by),
        (by_doi.as_str(), MatchedBy::Doi)
    );

    let found = index
        .find(&work(
            "W9000000555",
            "A different heading",
            Some("10.9999/elsewhere"),
        ))
        .unwrap();
    assert_eq!(
        (found.reference_id.as_str(), found.by),
        (by_id.as_str(), MatchedBy::OpenAlexId)
    );

    let found = index
        .find(&work("W2", "Matched, by its WHOLE title only!", None))
        .unwrap();
    assert_eq!(
        (found.reference_id.as_str(), found.by),
        (by_title.as_str(), MatchedBy::Title)
    );
}

#[test]
fn a_title_that_only_looks_alike_does_not_match() {
    let w = world();
    add_to_library(
        &w,
        "Sleep timing and school performance in adolescents",
        None,
        None,
    );
    let index =
        w.db.with_reader(|c| LibraryIndex::load(c, &w.workspace))
            .unwrap();
    for lookalike in [
        "Sleep timing and school performance in adults",
        "Sleep timing and school performance in adolescents: a replication",
        "Sleep timing and school performance",
    ] {
        assert!(!index.has(&work("W3", lookalike, None)), "{lookalike}");
    }
    // A title this short is too common to match on its own.
    add_to_library(&w, "Sleep study", None, None);
    let index =
        w.db.with_reader(|c| LibraryIndex::load(c, &w.workspace))
            .unwrap();
    assert!(!index.has(&work("W4", "Sleep study", None)));
}

// ---- adding a discovered work ----

use super::relations::{add_discovered, Direction};
use crate::cited::AddStatus;

fn relations_of(w: &World) -> Vec<(String, String, String)> {
    w.db.with_reader(|c| {
        let mut s = c.prepare(
            "SELECT source_reference_id, target_reference_id, relation_type \
             FROM reference_relation WHERE deleted_at IS NULL ORDER BY relation_type",
        )?;
        let rows = s.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    })
    .unwrap()
}

fn reference_row(w: &World, id: &str) -> (String, String, String) {
    w.db.with_reader(|c| {
        Ok(c.query_row(
            "SELECT title, updated_at, hlc FROM reference WHERE id = ?1",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )?)
    })
    .unwrap()
}

fn found_work() -> DiscoveryWork {
    work(
        "W9000000201",
        "A randomised trial of later school start times",
        Some("10.9999/ref.201"),
    )
}

#[test]
fn adding_a_cited_work_stores_both_relations_and_never_touches_the_paper_it_came_from() {
    let w = world();
    let seed = add_to_library(
        &w,
        "The paper the work was found from",
        Some("10.9999/seed.2024.001"),
        None,
    );
    let before = reference_row(&w, &seed);
    let added = add_discovered(
        &w.db,
        &w.workspace,
        Some(&seed),
        Direction::CitedByPaper,
        &found_work(),
    )
    .unwrap();
    assert_eq!(added.status, AddStatus::Added);
    assert_eq!(
        reference_row(&w, &seed),
        before,
        "the existing reference is unchanged"
    );
    let mut rows = relations_of(&w);
    rows.sort();
    assert_eq!(
        rows,
        vec![
            (
                seed.clone(),
                added.reference_id.clone(),
                "cites".to_string()
            ),
            (
                added.reference_id.clone(),
                seed.clone(),
                "cited-by".to_string()
            ),
        ]
    );
    // Added a second time: nothing new is made and no relation is repeated.
    let again = add_discovered(
        &w.db,
        &w.workspace,
        Some(&seed),
        Direction::CitedByPaper,
        &found_work(),
    )
    .unwrap();
    assert_eq!(again.status, AddStatus::AlreadyInLibrary);
    assert_eq!(again.reference_id, added.reference_id);
    assert_eq!(relations_of(&w).len(), 2);
}

#[test]
fn a_citing_work_is_stored_the_other_way_round_and_a_related_one_writes_no_relation() {
    let w = world();
    let seed = add_to_library(
        &w,
        "The paper the work was found from",
        Some("10.9999/seed.2024.001"),
        None,
    );
    let citing = add_discovered(
        &w.db,
        &w.workspace,
        Some(&seed),
        Direction::CitesPaper,
        &found_work(),
    )
    .unwrap();
    let mut rows = relations_of(&w);
    rows.sort();
    let mut expected = vec![
        (
            citing.reference_id.clone(),
            seed.clone(),
            "cites".to_string(),
        ),
        (
            seed.clone(),
            citing.reference_id.clone(),
            "cited-by".to_string(),
        ),
    ];
    expected.sort();
    assert_eq!(rows, expected);
    let other = work(
        "W9000000301",
        "Light exposure and the adolescent body clock",
        Some("10.9999/rel.301"),
    );
    add_discovered(
        &w.db,
        &w.workspace,
        Some(&seed),
        Direction::Unrelated,
        &other,
    )
    .unwrap();
    assert_eq!(relations_of(&w).len(), 2);
}

#[test]
fn a_work_added_from_discovery_is_recognised_afterwards_even_under_another_doi() {
    let w = world();
    add_discovered(
        &w.db,
        &w.workspace,
        None,
        Direction::Unrelated,
        &found_work(),
    )
    .unwrap();
    let index =
        w.db.with_reader(|c| LibraryIndex::load(c, &w.workspace))
            .unwrap();
    let same_id_other_doi = work("W9000000201", "A retitled version", Some("10.9999/other"));
    assert_eq!(
        index.find(&same_id_other_doi).unwrap().by,
        MatchedBy::OpenAlexId
    );
}
