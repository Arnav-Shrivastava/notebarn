// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Seed expansion and "Missing from my library", against recorded answers and a fake clock.

use std::collections::HashSet;
use std::sync::Mutex;

use chrono::{DateTime, Utc};
use serde_json::{json, Value};

use super::library::LibraryIndex;
use super::missing::{self, RunStatus};
use super::seeds::{self, Seed};
use super::*;
use crate::cited::{self, CitedFrom, CitedWork};
use crate::db::workspaces::create_workspace;
use crate::db::{Db, DbPaths};
use crate::models::CreateWorkspaceInput;
use crate::queue::control::JobContext;
use crate::resolvers::transport::{HttpResponse, MockTransport, Transport, TransportError};
use crate::resolvers::types::ResolverSettings;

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
            name: "Jobs".into(),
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

    fn add(&self, title: &str, doi: &str) -> String {
        let work = CitedWork {
            key: "entry".into(),
            title: title.into(),
            authors: vec!["Rina Okafor".into()],
            year: Some(2020),
            doi: Some(doi.into()),
            from: CitedFrom::PaperList,
        };
        cited::add(&self.db, &self.workspace, &work)
            .unwrap()
            .reference_id
    }
}

fn work_json(n: u64, title: &str, doi: Option<&str>, cites: u64) -> Value {
    let mut w = json!({
        "id": format!("https://openalex.org/W{n}"),
        "title": title,
        "publication_year": 2020,
        "cited_by_count": cites,
        "authorships": [{"author": {"id": "https://openalex.org/A9000000001", "display_name": "Rina Okafor"}}],
    });
    if let Some(doi) = doi {
        w["doi"] = json!(format!("https://doi.org/{doi}"));
    }
    w
}

fn list(works: Vec<Value>) -> String {
    json!({"meta": {"count": works.len(), "page": 1, "per_page": 100}, "results": works})
        .to_string()
}

fn links(id: u64, referenced: &[u64]) -> String {
    json!({
        "id": format!("https://openalex.org/W{id}"),
        "referenced_works": referenced.iter().map(|r| format!("https://openalex.org/W{r}")).collect::<Vec<_>>(),
        "related_works": [],
    })
    .to_string()
}

const NOW: &str = "2026-12-10T09:00:00Z";

// ---- seed expansion ----

const A: u64 = 9_100_000_001;
const B: u64 = 9_100_000_002;
const C: u64 = 9_100_000_003;
const X: u64 = 9_200_000_001;
const Y: u64 = 9_200_000_002;
const Z: u64 = 9_200_000_003;
const HELD: u64 = 9_200_000_004;
const DISMISSED: u64 = 9_200_000_005;

async fn seed_transport() -> MockTransport {
    let t = MockTransport::new();
    for (doi, id, refs) in [
        ("10.9999/seed.a", A, vec![X, Y, Z, HELD, DISMISSED, B]),
        ("10.9999/seed.b", B, vec![X, Y]),
        ("10.9999/seed.c", C, vec![X]),
    ] {
        t.register_fixture(
            &format!("works/https://doi.org/{doi}"),
            200,
            links(id, &refs),
        )
        .await;
    }
    let w = |n: u64, cites: u64, doi: Option<&str>| {
        work_json(
            n,
            &format!("Candidate work number {n} on sleep"),
            doi,
            cites,
        )
    };
    t.register_fixture(
        &format!("filter=openalex:W{X}|W{Y}|W{Z}|W{HELD}|W{DISMISSED}|W{B}"),
        200,
        list(vec![
            w(X, 50, Some("10.9999/x")),
            w(Y, 80, Some("10.9999/y")),
            w(Z, 10, None),
            w(HELD, 5, Some("10.9999/held")),
            w(DISMISSED, 99, None),
            w(B, 1, Some("10.9999/seed.b")),
        ]),
    )
    .await;
    t.register_fixture(
        &format!("filter=openalex:W{X}|W{Y}"),
        200,
        list(vec![
            w(X, 50, Some("10.9999/x")),
            w(Y, 80, Some("10.9999/y")),
        ]),
    )
    .await;
    t.register_fixture(
        &format!("filter=openalex:W{X}&"),
        200,
        list(vec![w(X, 50, Some("10.9999/x"))]),
    )
    .await;
    t.register_fixture("filter=cites:", 200, list(Vec::new()))
        .await;
    t
}

#[tokio::test]
async fn candidates_are_ranked_by_how_many_seeds_connect_to_them_and_held_works_are_left_out() {
    let w = world();
    let a = w.add("Seed paper A on sleep and school", "10.9999/seed.a");
    let b = w.add("Seed paper B on sleep and school", "10.9999/seed.b");
    let c = w.add("Seed paper C on sleep and school", "10.9999/seed.c");
    w.add("A paper the library already holds", "10.9999/held");
    let t = seed_transport().await;
    w.db.with_writer(|conn| seeds::dismiss(conn, &w.workspace, &format!("W{DISMISSED}")))
        .unwrap();
    let library =
        w.db.with_reader(|c| LibraryIndex::load(c, &w.workspace))
            .unwrap();
    let dismissed =
        w.db.with_reader(|c| seeds::dismissed(c, &w.workspace))
            .unwrap();
    let seeds_in = vec![
        Seed {
            reference_id: a.clone(),
            doi: "10.9999/seed.a".into(),
        },
        Seed {
            reference_id: b.clone(),
            doi: "10.9999/seed.b".into(),
        },
        Seed {
            reference_id: c.clone(),
            doi: "10.9999/seed.c".into(),
        },
    ];
    let result = seeds::find_related(
        &w.discovery(&t, NOW),
        &seeds_in,
        &library,
        &dismissed,
        false,
    )
    .await
    .unwrap();
    let order: Vec<(String, u32)> = result
        .candidates
        .iter()
        .map(|c| (c.work.openalex_id.clone(), c.seed_count))
        .collect();
    assert_eq!(
        order,
        vec![
            (format!("W{X}"), 3),
            (format!("W{Y}"), 2),
            (format!("W{Z}"), 1)
        ],
        "ranked by seed count; the held, dismissed and seed works are absent"
    );
    assert_eq!(result.seeds_used, 3);
    let mut who = result.candidates[0].seed_reference_ids.clone();
    who.sort();
    let mut expected = vec![a, b, c];
    expected.sort();
    assert_eq!(who, expected);
}

#[tokio::test]
async fn a_dismissed_candidate_stays_dismissed_and_can_be_brought_back() {
    let w = world();
    let id = w
        .db
        .with_writer(|conn| seeds::dismiss(conn, &w.workspace, "https://openalex.org/W9200000009"))
        .unwrap();
    let again =
        w.db.with_writer(|conn| seeds::dismiss(conn, &w.workspace, "W9200000009"))
            .unwrap();
    assert_eq!(id, again, "dismissing twice is one dismissal");
    let set: HashSet<String> =
        w.db.with_reader(|c| seeds::dismissed(c, &w.workspace))
            .unwrap();
    assert!(set.contains("W9200000009"));
    w.db.with_writer(|conn| crate::integrity::store::undo_dismissal(conn, &id))
        .unwrap();
    let set =
        w.db.with_reader(|c| seeds::dismissed(c, &w.workspace))
            .unwrap();
    assert!(set.is_empty());
}

#[tokio::test]
async fn a_seed_openalex_does_not_know_is_counted_not_fatal() {
    let w = world();
    let a = w.add("Seed paper A on sleep and school", "10.9999/seed.a");
    let gone = w.add("A seed OpenAlex has never heard of", "10.9999/gone");
    let t = seed_transport().await;
    let library =
        w.db.with_reader(|c| LibraryIndex::load(c, &w.workspace))
            .unwrap();
    let result = seeds::find_related(
        &w.discovery(&t, NOW),
        &[
            Seed {
                reference_id: a,
                doi: "10.9999/seed.a".into(),
            },
            Seed {
                reference_id: gone,
                doi: "10.9999/gone".into(),
            },
        ],
        &library,
        &HashSet::new(),
        false,
    )
    .await
    .unwrap();
    assert_eq!(result.seeds_used, 1);
    assert_eq!(result.seeds_unknown, 1);
}

// ---- missing from my library ----

const PAPERS: usize = 300;
const LIB_ID: u64 = 9_300_000_000;
const OUTSIDE_A: u64 = 9_400_000_000; // cited by papers i % 10 == k : 30 papers each
const OUTSIDE_B: u64 = 9_500_000_000; // cited by papers i % 3 == k : 100 papers each

fn doi_of(i: usize) -> String {
    format!("10.9999/lib.{i:03}")
}

fn refs_of(i: usize) -> Vec<u64> {
    let mut refs = vec![
        OUTSIDE_A + (i % 10) as u64,
        OUTSIDE_B + (i % 3) as u64,
        // Every paper cites one work cited by nobody else: below the threshold.
        9_600_000_000 + i as u64,
    ];
    if i == 0 {
        // A library paper citing another library paper is not a missing work.
        refs.push(LIB_ID + 1);
    }
    refs
}

fn batch_answer(range: std::ops::Range<usize>) -> String {
    let results: Vec<Value> = range
        .map(|i| {
            json!({
                "id": format!("https://openalex.org/W{}", LIB_ID + i as u64),
                "doi": format!("https://doi.org/{}", doi_of(i)),
                "referenced_works": refs_of(i).iter().map(|r| format!("https://openalex.org/W{r}")).collect::<Vec<_>>(),
            })
        })
        .collect();
    json!({"meta": {"count": results.len()}, "results": results}).to_string()
}

fn details_answer() -> String {
    let mut works = Vec::new();
    for k in 0..10u64 {
        works.push(work_json(
            OUTSIDE_A + k,
            &format!("Work cited by thirty papers, number {k}"),
            Some(&format!("10.9999/out.a{k}")),
            100 + k,
        ));
    }
    for k in 0..3u64 {
        works.push(work_json(
            OUTSIDE_B + k,
            &format!("Work cited by a hundred papers, number {k}"),
            Some(&format!("10.9999/out.b{k}")),
            10 + k,
        ));
    }
    list(works)
}

fn library_of_300(w: &World) {
    for i in 0..PAPERS {
        w.add(
            &format!("Library paper number {i} on adolescent sleep"),
            &doi_of(i),
        );
    }
}

async fn library_transport() -> MockTransport {
    let t = MockTransport::new();
    t.register_fixture("lib.000", 200, batch_answer(0..100))
        .await;
    t.register_fixture("lib.100", 200, batch_answer(100..200))
        .await;
    t.register_fixture("lib.200", 200, batch_answer(200..300))
        .await;
    t.register_fixture("filter=openalex:", 200, details_answer())
        .await;
    t
}

#[tokio::test]
async fn a_300_paper_library_lists_exactly_the_expected_works_in_about_four_requests() {
    let w = world();
    library_of_300(&w);
    let t = library_transport().await;
    let ctx = JobContext::new(&w.db, "no-such-job", None);
    let report = missing::run_with(&w.discovery(&t, NOW), &ctx, &w.workspace, None, 2)
        .await
        .unwrap();
    assert_eq!(report.status, RunStatus::Done);
    assert_eq!(report.papers_checked, 300);
    assert_eq!((report.batches_total, report.batches_done), (3, 3));
    assert!(t.requests().len() <= 10, "{} requests", t.requests().len());
    assert_eq!(
        t.requests().len(),
        4,
        "three batches of reference lists and one of details"
    );
    assert_eq!(report.requests_made, 4);
    // Three works cited by 100 papers each come first, then ten cited by 30 each; the 300 works
    // cited once and the library's own paper are not listed.
    let counts: Vec<u32> = report.items.iter().map(|i| i.cited_by_library).collect();
    assert_eq!(counts.len(), 13);
    assert_eq!(&counts[..3], &[100, 100, 100]);
    assert!(counts[3..].iter().all(|c| *c == 30));
    assert!(report
        .items
        .iter()
        .all(|i| i.work.openalex_id != format!("W{}", LIB_ID + 1)));
    assert_eq!(report.items[0].cited_by_reference_ids.len(), 100);
    assert_eq!(report.computed_at.as_deref(), Some("2026-12-10T09:00:00Z"));
    // The result is saved with its date and opens without a request.
    let saved = missing::load(&w.db, &w.workspace, None).unwrap().unwrap();
    assert_eq!(saved, report);
}

#[tokio::test]
async fn the_threshold_decides_which_works_are_listed() {
    let w = world();
    library_of_300(&w);
    let t = library_transport().await;
    let ctx = JobContext::new(&w.db, "no-such-job", None);
    let report = missing::run_with(&w.discovery(&t, NOW), &ctx, &w.workspace, None, 31)
        .await
        .unwrap();
    assert_eq!(
        report.items.len(),
        3,
        "only the works cited by 100 papers reach 31"
    );
}

#[tokio::test]
async fn a_work_the_library_holds_under_another_rule_is_not_listed() {
    let w = world();
    library_of_300(&w);
    // The library holds the first outside work by its DOI (it was added from elsewhere).
    w.add("Work cited by thirty papers, number 0", "10.9999/out.a0");
    let t = library_transport().await;
    // OpenAlex has no record of that one library paper under its DOI, so only the DOI rule can
    // tell the library already holds the work.
    t.register_fixture("out.a0", 200, list(Vec::new())).await;
    let ctx = JobContext::new(&w.db, "no-such-job", None);
    let report = missing::run_with(&w.discovery(&t, NOW), &ctx, &w.workspace, None, 2)
        .await
        .unwrap();
    assert_eq!(report.items.len(), 12);
    assert!(report
        .items
        .iter()
        .all(|i| i.work.doi.as_deref() != Some("10.9999/out.a0")));
}

/// Answers like the mock, but says the day's allowance is used up for addresses that contain the
/// blocked text, for as long as it is set.
struct Gate {
    inner: MockTransport,
    blocked: Mutex<Option<String>>,
}

#[async_trait::async_trait]
impl Transport for Gate {
    async fn fetch(
        &self,
        provider: &'static str,
        url: &str,
        headers: &[(&str, &str)],
    ) -> Result<HttpResponse, TransportError> {
        if self
            .blocked
            .lock()
            .unwrap()
            .as_deref()
            .is_some_and(|b| url.contains(b))
        {
            self.inner.requests.lock().unwrap().push(
                crate::resolvers::transport::RecordedRequest {
                    provider,
                    url: url.to_string(),
                    headers: Vec::new(),
                },
            );
            return Err(TransportError::LimitReached {
                service: "openalex",
                retry_after: Some(10 * 3600),
                daily: true,
            });
        }
        self.inner.fetch(provider, url, headers).await
    }
}

#[tokio::test]
async fn when_the_allowance_runs_out_the_run_stops_and_resumes_after_the_reset_without_repeating() {
    let w = world();
    library_of_300(&w);
    let gate = Gate {
        inner: library_transport().await,
        blocked: Mutex::new(Some("lib.200".into())),
    };
    let ctx = JobContext::new(&w.db, "no-such-job", None);

    // 22:00 on the 10th: two batches answer, the third is refused for the day.
    let first = missing::run_with(
        &w.discovery(&gate, "2026-12-10T22:00:00Z"),
        &ctx,
        &w.workspace,
        None,
        2,
    )
    .await
    .unwrap();
    assert_eq!(first.status, RunStatus::WaitingForReset);
    assert_eq!(first.batches_done, 2);
    assert_eq!(first.resets_at.as_deref(), Some("2026-12-11T08:00:00Z"));
    assert!(first.items.is_empty());
    let asked_first = gate.inner.requests().len();
    assert_eq!(
        asked_first, 3,
        "two answered and the one that was refused: no retry loop"
    );

    // 23:00, before the reset: nothing at all is asked.
    let early = missing::run_with(
        &w.discovery(&gate, "2026-12-10T23:00:00Z"),
        &ctx,
        &w.workspace,
        None,
        2,
    )
    .await
    .unwrap();
    assert_eq!(early.status, RunStatus::WaitingForReset);
    assert_eq!(gate.inner.requests().len(), asked_first);

    // The next day the allowance is back: only the third batch and the details are asked.
    *gate.blocked.lock().unwrap() = None;
    let done = missing::run_with(
        &w.discovery(&gate, "2026-12-11T09:00:00Z"),
        &ctx,
        &w.workspace,
        None,
        2,
    )
    .await
    .unwrap();
    assert_eq!(done.status, RunStatus::Done);
    assert_eq!(done.items.len(), 13);
    let after: Vec<String> = gate
        .inner
        .requests()
        .iter()
        .skip(asked_first)
        .map(|r| r.url.clone())
        .collect();
    assert_eq!(after.len(), 2, "{after:?}");
    assert!(after[0].contains("lib.200") && after[1].contains("filter=openalex:"));
    assert_eq!(done.requests_made, 4);
}

#[tokio::test]
async fn a_collection_run_asks_only_about_the_papers_in_the_collection() {
    let w = world();
    let mut ids = Vec::new();
    for i in 0..4 {
        ids.push(w.add(
            &format!("Library paper number {i} on adolescent sleep"),
            &doi_of(i),
        ));
    }
    let collection =
        crate::db::references::create_collection(&w.db, &w.workspace, "Two of them", None).unwrap();
    crate::db::references::bulk_add_collection(&w.db, &ids[..2], &collection.id).unwrap();
    let t = library_transport().await;
    let ctx = JobContext::new(&w.db, "no-such-job", None);
    let report = missing::run_with(
        &w.discovery(&t, NOW),
        &ctx,
        &w.workspace,
        Some(&collection.id),
        1,
    )
    .await
    .unwrap();
    assert_eq!(report.papers_checked, 2);
    let url = &t.requests()[0].url;
    assert!(
        url.contains("lib.000") && url.contains("lib.001") && !url.contains("lib.002"),
        "{url}"
    );
}
