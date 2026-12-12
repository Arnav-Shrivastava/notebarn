// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The checklist's data, dismissals and link check: what is read, what is remembered, and what
//! leaves the computer.

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::net::TcpListener;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use chrono::{Duration as Days, Utc};
use tempfile::{tempdir, TempDir};
use url::Url;

use super::data::{self, ChecklistPageSettings, ReferenceCheck};
use super::job::{self, Web};
use super::links::{self, LinkInput, LinkKind, LinkStatus};
use super::probe::{
    check_address, is_local, Checked, HostPacer, HttpProbe, LinkProbe, Method, ProbeReply,
    Unreachable,
};
use crate::db::duplicates::{dismiss_duplicate, merge_references};
use crate::db::references::{
    bulk_add_collection, create_collection, create_item, delete_collection, delete_item,
};
use crate::db::workspaces::create_workspace;
use crate::db::{Db, DbPaths};
use crate::integrity::verify::{Status, Verdict};
use crate::integrity::{store, subject};
use crate::models::{
    AddCreatorInput, CreateItemInput, CreateWorkspaceInput, DismissDuplicateInput,
    MergeFieldChoices, MergeReferencesInput,
};
use crate::queue::control::JobContext;
use crate::resolvers::rate_limiter::{Clock, ManualClock, SystemClock};
use crate::resolvers::transport::MockTransport;
use crate::resolvers::types::ResolverSettings;

const REGISTERED: &str =
    include_str!("../../../tests/fixtures/integrity/doi_handle_registered.json");
const NOT_REGISTERED: &str =
    include_str!("../../../tests/fixtures/integrity/doi_handle_not_found.json");

struct Library {
    _tmp: TempDir,
    db: Db,
    workspace: String,
}

fn workspace(db: &Db, name: &str) -> String {
    create_workspace(
        db,
        CreateWorkspaceInput {
            name: name.into(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .unwrap()
    .id
}

fn library() -> Library {
    let tmp = tempdir().unwrap();
    let (db, _) = Db::init(DbPaths::from_base_dir(tmp.path().to_path_buf()).unwrap()).unwrap();
    let workspace = workspace(&db, "Draft");
    Library {
        _tmp: tmp,
        db,
        workspace,
    }
}

fn add(db: &Db, workspace_id: &str, title: &str) -> String {
    let creator = |creator_type: &str, last: &str, position| AddCreatorInput {
        creator_type: creator_type.into(),
        first_name: Some("A".into()),
        last_name: Some(last.into()),
        literal_name: None,
        orcid: None,
        position: Some(position),
    };
    create_item(
        db,
        CreateItemInput {
            workspace_id: workspace_id.into(),
            item_type: "journalArticle".into(),
            title: title.into(),
            abstract_text: Some("An abstract the checklist has no use for.".into()),
            publication_title: Some("Journal of Examples".into()),
            date: Some("2020-03-14".into()),
            volume: Some("3".into()),
            issue: None,
            pages: None,
            publisher: None,
            language: None,
            doi: Some("10.5555/one".into()),
            isbn: None,
            arxiv_id: None,
            pmid: None,
            url: Some("https://example.org/one".into()),
            citation_key: None,
            extra_fields: None,
            status: None,
            creators: Some(vec![
                creator("author", "Okafor", 0),
                creator("translator", "Lind", 1),
            ]),
            collection_ids: None,
            tags: None,
        },
    )
    .unwrap()
    .reference
    .id
}

// --- what the checks read ----------------------------------------------------------------------

#[test]
fn a_deleted_or_foreign_reference_is_not_returned() {
    let l = library();
    let kept = add(&l.db, &l.workspace, "Kept");
    let deleted = add(&l.db, &l.workspace, "Deleted");
    let elsewhere = add(&l.db, &workspace(&l.db, "Other"), "Elsewhere");
    delete_item(&l.db, &deleted).unwrap();

    let ids = vec![kept.clone(), deleted, elsewhere, "never-existed".into()];
    let found = data::load(&l.db, &l.workspace, &ids, None).unwrap();

    assert_eq!(found.references.len(), 1);
    let reference = &found.references[0];
    assert_eq!(reference.id, kept);
    assert_eq!(reference.date.as_deref(), Some("2020-03-14"));
    // Translators are not part of a citation.
    assert_eq!(reference.creators.len(), 1);
    assert_eq!(reference.creators[0].family.as_deref(), Some("Okafor"));
    assert_eq!(found.reading_list, None);
}

#[test]
fn the_reading_list_is_the_collection_and_its_sub_collections() {
    let l = library();
    let top = create_collection(&l.db, &l.workspace, "Reading list", None).unwrap();
    let inner = create_collection(&l.db, &l.workspace, "Methods", Some(top.id.clone())).unwrap();
    let b = add(&l.db, &l.workspace, "B paper");
    let a = add(&l.db, &l.workspace, "A paper");
    let gone = add(&l.db, &l.workspace, "Removed paper");
    add(&l.db, &l.workspace, "Not on the list");
    bulk_add_collection(&l.db, &[b.clone(), gone.clone()], &top.id).unwrap();
    bulk_add_collection(&l.db, &[a.clone(), b.clone()], &inner.id).unwrap();
    delete_item(&l.db, &gone).unwrap();

    let titles = |list: &str| {
        data::load(&l.db, &l.workspace, &[], Some(list))
            .unwrap()
            .reading_list
            .map(|entries| entries.into_iter().map(|e| e.id).collect::<Vec<_>>())
    };
    assert_eq!(titles(&top.id), Some(vec![a, b]));

    delete_collection(&l.db, &top.id).unwrap();
    assert_eq!(titles(&top.id), None, "a deleted list is said to be gone");
}

#[test]
fn the_choices_for_a_page_are_remembered_for_that_page_only() {
    let l = library();
    let read = |page: &str| {
        l.db.with_reader(|c| data::page_settings(c, &l.workspace, page))
            .unwrap()
    };
    assert_eq!(read("page-1"), ChecklistPageSettings::default());

    for include_subpages in [false, true] {
        let chosen = ChecklistPageSettings {
            reading_list_id: Some("list-1".into()),
            include_subpages,
        };
        l.db.with_writer(|c| data::save_page_settings(c, &l.workspace, "page-1", &chosen))
            .unwrap();
        assert_eq!(read("page-1"), chosen);
    }
    assert_eq!(read("page-2"), ChecklistPageSettings::default());
}

#[test]
fn a_dismissed_item_can_be_brought_back_and_dismissed_again() {
    let l = library();
    let pages = vec!["page-1".to_string(), "page-2".to_string()];
    let list = || {
        l.db.with_reader(|c| data::dismissals(c, &l.workspace, &pages))
            .unwrap()
    };
    let dismiss = || {
        l.db.with_writer(|c| data::dismiss(c, &l.workspace, "page-1", "abc"))
            .unwrap()
    };

    let first = dismiss();
    assert_eq!(dismiss(), first, "dismissing twice is one dismissal");
    l.db.with_writer(|c| store::set_dismissal_reason(c, &first, "i_checked_it", Some("fine")))
        .unwrap();
    let kept = list();
    assert_eq!(kept.len(), 1);
    assert_eq!(kept[0].page_id, "page-1");
    assert_eq!(kept[0].fingerprint, "abc");
    assert_eq!(kept[0].reason_code, "i_checked_it");
    assert_eq!(kept[0].reason_text.as_deref(), Some("fine"));

    l.db.with_writer(|c| store::undo_dismissal(c, &first))
        .unwrap();
    assert!(list().is_empty());
    assert_ne!(dismiss(), first);
    assert_eq!(list().len(), 1);
}

// --- what a link check would send --------------------------------------------------------------

fn doi(value: &str) -> LinkInput {
    LinkInput {
        kind: LinkKind::Doi,
        value: value.into(),
    }
}

fn web(value: &str) -> LinkInput {
    LinkInput {
        kind: LinkKind::Web,
        value: value.into(),
    }
}

fn inputs() -> Vec<LinkInput> {
    vec![
        doi("10.5555/ONE"),
        doi("https://doi.org/10.5555/one"),
        doi("10.5555/two"),
        web("https://example.org/a#part"),
        web("https://example.org/b"),
        web("https://other.example.net/c"),
        web("http://localhost:3000/private"),
        web("http://192.168.1.1/admin"),
        web("file:///etc/hosts"),
    ]
}

#[test]
fn the_plan_counts_what_would_be_sent_and_leaves_web_addresses_out_unless_ticked() {
    let l = library();
    let settings = ResolverSettings::default();
    let plan = |also_web| {
        l.db.with_reader(|c| {
            links::plan(c, &l.workspace, &inputs(), also_web, &settings, Utc::now())
        })
        .unwrap()
    };

    let (targets, only_dois) = plan(false);
    assert_eq!(
        (only_dois.dois, only_dois.addresses, only_dois.sites),
        (2, 0, 0)
    );
    assert!(targets.iter().all(|t| t.kind == LinkKind::Doi));

    let (targets, both) = plan(true);
    assert_eq!((both.dois, both.addresses, both.sites), (2, 3, 2));
    assert_eq!(both.not_asked, 3, "this computer, this network and a file");
    assert_eq!(targets.len(), 5);
    assert_eq!(targets[2].url, "https://example.org/a");
}

#[test]
fn a_switch_turned_off_leaves_that_kind_out() {
    let l = library();
    let mut settings = ResolverSettings::default();
    settings.provider_enabled.insert("doi".into(), false);
    settings.provider_enabled.insert("web_links".into(), false);
    let (targets, plan) =
        l.db.with_reader(|c| links::plan(c, &l.workspace, &inputs(), true, &settings, Utc::now()))
            .unwrap();
    assert!(targets.is_empty());
    assert_eq!((plan.dois_off, plan.addresses_off), (2, 3));
}

#[test]
fn a_result_is_remembered_for_seven_days_and_a_failure_is_asked_again() {
    let l = library();
    let settings = ResolverSettings::default();
    let now = Utc::now();
    let asked = vec![doi("10.5555/one"), doi("10.5555/two")];
    let save = |value: &str, status, at| {
        let target = links::target_of(&doi(value)).unwrap();
        let checked = Checked {
            status,
            http_status: None,
            final_url: None,
        };
        l.db.with_writer(|c| links::save(c, &l.workspace, &target, &checked, at))
            .unwrap();
    };
    save("10.5555/one", LinkStatus::Ok, now);
    save("10.5555/two", LinkStatus::Error, now);

    let plan_at = |at| {
        l.db.with_reader(|c| links::plan(c, &l.workspace, &asked, false, &settings, at))
            .unwrap()
            .1
    };
    let results_at = |at| {
        l.db.with_reader(|c| links::results(c, &l.workspace, &asked, at))
            .unwrap()
    };
    assert_eq!((plan_at(now).dois, plan_at(now).remembered), (1, 1));
    assert_eq!(results_at(now).len(), 2);
    let later = now + Days::days(8);
    assert_eq!((plan_at(later).dois, plan_at(later).remembered), (2, 0));
    assert!(results_at(later).is_empty());

    // A second result for the same DOI replaces the first.
    save("10.5555/one", LinkStatus::NotFound, now);
    assert_eq!(results_at(now)[0].status, LinkStatus::NotFound);
    assert_eq!(results_at(now)[0].target, "10.5555/one");
}

#[test]
fn a_doi_with_awkward_characters_stays_in_the_path() {
    let target = links::target_of(&doi("10.1002/(sici)1096#8?x")).unwrap();
    assert_eq!(
        links::handle_url(&target).unwrap().as_str(),
        "https://doi.org/api/handles/10.1002/(sici)1096%238%3Fx"
    );
    assert_eq!(links::target_of(&doi("not a doi")), None);
}

#[test]
fn addresses_on_this_computer_or_network_are_recognised() {
    for local in [
        "http://localhost/",
        "http://printer/",
        "http://nas.local/",
        "http://127.0.0.1:8080/",
        "http://10.0.0.4/",
        "http://172.16.3.1/",
        "http://192.168.0.1/",
        "http://169.254.1.1/",
        "http://100.80.0.1/",
        "http://[::1]/",
        "http://[fd00::1]/",
        "http://[fe80::1]/",
        "http://[::ffff:192.168.0.1]/",
    ] {
        assert!(is_local(&Url::parse(local).unwrap()), "{local}");
    }
    for public in [
        "https://example.org/",
        "http://93.184.216.34/",
        "http://[2606:2800::1]/",
    ] {
        assert!(!is_local(&Url::parse(public).unwrap()), "{public}");
    }
}

// --- the job -----------------------------------------------------------------------------------

/// A probe that records what it was asked and answers 200.
#[derive(Default)]
struct Spy {
    asked: Mutex<Vec<(Method, String)>>,
}

#[async_trait::async_trait]
impl LinkProbe for Spy {
    async fn send(&self, method: Method, url: &Url) -> Result<ProbeReply, Unreachable> {
        self.asked.lock().unwrap().push((method, url.to_string()));
        Ok(ProbeReply {
            status: 200,
            location: None,
        })
    }
}

async fn run_check(
    l: &Library,
    asked: &[LinkInput],
    also_web: bool,
    transport: &MockTransport,
    probe: &dyn LinkProbe,
) {
    let settings = ResolverSettings::default();
    let (targets, _) =
        l.db.with_reader(|c| links::plan(c, &l.workspace, asked, also_web, &settings, Utc::now()))
            .unwrap();
    let queued = job::enqueue(&l.db, &l.workspace, targets).unwrap();
    let context = JobContext::new(&l.db, &queued.id, None);
    let mut pacer = HostPacer::new(Arc::new(ManualClock::default()));
    let web = Web {
        probe,
        pacer: &mut pacer,
        allow_local: false,
    };
    job::run_with(&l.db, &queued, &context, transport, web, &settings)
        .await
        .unwrap();
}

fn statuses(l: &Library, asked: &[LinkInput]) -> Vec<(String, LinkStatus)> {
    l.db.with_reader(|c| links::results(c, &l.workspace, asked, Utc::now()))
        .unwrap()
        .into_iter()
        .map(|r| (r.target, r.status))
        .collect()
}

#[tokio::test]
async fn with_web_addresses_unticked_only_dois_go_out_and_only_to_doi_org() {
    let l = library();
    let transport = MockTransport::new();
    transport
        .register_fixture("api/handles/10.1038/nphys1170", 200, REGISTERED.into())
        .await;
    transport
        .register_fixture(
            "api/handles/10.5555/this-does-not-exist-0000",
            404,
            NOT_REGISTERED.into(),
        )
        .await;
    transport
        .register_fixture(
            "api/handles/10.5555/empty",
            200,
            r#"{"responseCode":200}"#.into(),
        )
        .await;
    transport
        .register_fixture(
            "api/handles/10.5555/broken",
            200,
            r#"{"responseCode":2}"#.into(),
        )
        .await;
    let asked = vec![
        doi("10.1038/nphys1170"),
        doi("10.5555/this-does-not-exist-0000"),
        doi("10.5555/empty"),
        doi("10.5555/broken"),
        web("https://example.org/a"),
    ];
    let spy = Spy::default();

    run_check(&l, &asked, false, &transport, &spy).await;

    assert!(
        spy.asked.lock().unwrap().is_empty(),
        "no web address was asked"
    );
    let sent = transport.requests();
    assert_eq!(sent.len(), 4);
    for request in &sent {
        assert_eq!(request.provider, "doi");
        assert!(request.url.starts_with("https://doi.org/api/handles/10."));
        assert!(request.headers.is_empty());
    }
    assert_eq!(
        statuses(&l, &asked),
        vec![
            ("10.1038/nphys1170".into(), LinkStatus::Ok),
            (
                "10.5555/this-does-not-exist-0000".into(),
                LinkStatus::NotFound
            ),
            ("10.5555/empty".into(), LinkStatus::Ok),
            ("10.5555/broken".into(), LinkStatus::Error),
        ]
    );
}

#[tokio::test]
async fn offline_every_doi_is_could_not_check_and_doi_org_is_not_hammered() {
    let l = library();
    let transport = MockTransport::new();
    transport.go_offline();
    let asked: Vec<LinkInput> = (0..8).map(|i| doi(&format!("10.5555/{i}"))).collect();

    run_check(&l, &asked, false, &transport, &Spy::default()).await;

    assert_eq!(transport.requests().len(), 3);
    let found = statuses(&l, &asked);
    assert_eq!(found.len(), 8);
    assert!(found.iter().all(|(_, status)| *status == LinkStatus::Error));
}

#[tokio::test]
async fn a_doi_org_limit_is_could_not_check_asked_again_and_ends_the_run() {
    let l = library();
    let transport = MockTransport::new();
    transport
        .register_fixture("api/handles/", 429, "{}".into())
        .await;
    let asked: Vec<LinkInput> = (0..8).map(|i| doi(&format!("10.5555/{i}"))).collect();

    run_check(&l, &asked, false, &transport, &Spy::default()).await;

    assert_eq!(transport.requests().len(), 3, "it stops asking after three");
    let found = statuses(&l, &asked);
    assert!(found.iter().all(|(_, status)| *status == LinkStatus::Error));
    // Nothing was settled, so a second run asks again instead of saying "nothing new".
    let (again, _) =
        l.db.with_reader(|c| {
            links::plan(
                c,
                &l.workspace,
                &asked,
                false,
                &ResolverSettings::default(),
                Utc::now(),
            )
        })
        .unwrap();
    assert_eq!(again.len(), 8);
}

#[tokio::test]
async fn a_ticked_run_asks_web_addresses_with_head() {
    let l = library();
    let spy = Spy::default();
    let asked = vec![web("https://example.org/a"), web("http://192.168.1.1/")];

    run_check(&l, &asked, true, &MockTransport::new(), &spy).await;

    assert_eq!(
        *spy.asked.lock().unwrap(),
        vec![(Method::Head, "https://example.org/a".to_string())]
    );
    assert_eq!(
        statuses(&l, &asked),
        vec![("https://example.org/a".into(), LinkStatus::Ok)]
    );
}

#[test]
fn a_run_with_nothing_new_is_refused() {
    let l = library();
    assert!(job::enqueue(&l.db, &l.workspace, Vec::new()).is_err());
}

// --- the web check against a local server ------------------------------------------------------

/// A server on this computer that answers by path, and remembers the requests it saw.
fn server() -> (String, Arc<Mutex<Vec<String>>>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let seen = Arc::new(Mutex::new(Vec::new()));
    let log = seen.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { continue };
            let log = log.clone();
            std::thread::spawn(move || {
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut head = String::new();
                loop {
                    let mut line = String::new();
                    if reader.read_line(&mut line).unwrap_or(0) == 0 || line == "\r\n" {
                        break;
                    }
                    head.push_str(&line);
                }
                let mut first = head.split_whitespace();
                let method = first.next().unwrap_or("").to_string();
                let path = first.next().unwrap_or("").to_string();
                log.lock().unwrap().push(head.clone());
                let (status, location) = match path.as_str() {
                    "/ok" | "/moved-here" | "/slash/" => ("200 OK", None),
                    "/moved" => ("301 Moved Permanently", Some("/moved-here")),
                    "/slash" => ("301 Moved Permanently", Some("/slash/")),
                    "/missing" => ("404 Not Found", None),
                    "/gone" => ("410 Gone", None),
                    "/forbidden" => ("403 Forbidden", None),
                    "/limited" => ("429 Too Many Requests", None),
                    "/no-head" if method == "HEAD" => ("405 Method Not Allowed", None),
                    "/no-head" => ("200 OK", None),
                    "/loop" => ("302 Found", Some("/loop")),
                    "/slow" => {
                        std::thread::sleep(Duration::from_secs(3));
                        ("200 OK", None)
                    }
                    _ => ("500 Internal Server Error", None),
                };
                let location = location
                    .map(|to| format!("Location: {to}\r\n"))
                    .unwrap_or_default();
                let _ = write!(
                    stream,
                    "HTTP/1.1 {status}\r\n{location}Set-Cookie: a=b\r\n\
                     Content-Length: 0\r\nConnection: close\r\n\r\n"
                );
            });
        }
    });
    (base, seen)
}

#[tokio::test]
async fn a_name_that_points_at_this_computer_is_never_connected_to() {
    let (base, seen) = server();
    let port = base.rsplit(':').next().unwrap();
    let probe = HttpProbe::new(Duration::from_millis(500));

    let by_name = Url::parse(&format!("http://localhost:{port}/ok")).unwrap();
    assert!(probe.send(Method::Head, &by_name).await.is_err());
    assert!(
        seen.lock().unwrap().is_empty(),
        "nothing reached the server"
    );

    // An address written as a number is refused before it is asked, so the probe on its own still
    // reaches the test server this way.
    let by_number = Url::parse(&format!("{base}/ok")).unwrap();
    assert!(probe.send(Method::Head, &by_number).await.is_ok());
}

#[tokio::test]
async fn each_kind_of_answer_is_told_apart() {
    let (base, seen) = server();
    let probe = HttpProbe::new(Duration::from_millis(500));
    let mut pacer = HostPacer::new(Arc::new(ManualClock::default()));
    let mut check = Vec::new();
    for path in [
        "/ok",
        "/moved",
        "/slash",
        "/missing",
        "/gone",
        "/forbidden",
        "/limited",
        "/no-head",
        "/loop",
        "/slow",
        "/broken",
    ] {
        let url = Url::parse(&format!("{base}{path}")).unwrap();
        let found = check_address(&probe, &mut pacer, &url, true).await;
        check.push((path, found.status, found.http_status, found.final_url));
    }
    let at = |path: &str| Some(format!("{base}{path}"));
    assert_eq!(
        check,
        vec![
            ("/ok", LinkStatus::Ok, Some(200), None),
            ("/moved", LinkStatus::Redirect, Some(200), at("/moved-here")),
            // A slash added at the end is the same place.
            ("/slash", LinkStatus::Ok, Some(200), None),
            ("/missing", LinkStatus::NotFound, Some(404), None),
            ("/gone", LinkStatus::NotFound, Some(410), None),
            ("/forbidden", LinkStatus::Blocked, Some(403), None),
            ("/limited", LinkStatus::Blocked, Some(429), None),
            ("/no-head", LinkStatus::Ok, Some(200), None),
            ("/loop", LinkStatus::Error, Some(302), None),
            ("/slow", LinkStatus::Error, None, None),
            ("/broken", LinkStatus::Error, Some(500), None),
        ]
    );

    let seen = seen.lock().unwrap();
    let methods = |path: &str| {
        seen.iter()
            .filter(|head| head.split_whitespace().nth(1) == Some(path))
            .map(|head| head.split_whitespace().next().unwrap().to_string())
            .collect::<Vec<_>>()
    };
    assert_eq!(methods("/ok"), vec!["HEAD"]);
    assert_eq!(methods("/missing"), vec!["HEAD"]);
    assert_eq!(methods("/no-head"), vec!["HEAD", "GET"]);
    assert_eq!(methods("/loop").len(), 6, "the address and five redirects");
    // No cookie is sent back, and no referrer or contact address goes out.
    for head in seen.iter() {
        let lower = head.to_ascii_lowercase();
        assert!(!lower.contains("cookie:"), "{head}");
        assert!(!lower.contains("referer:"), "{head}");
        assert!(!lower.contains("mailto"), "{head}");
    }
}

#[tokio::test]
async fn without_the_test_allowance_nothing_is_sent_to_this_computer() {
    let (base, seen) = server();
    let probe = HttpProbe::new(Duration::from_millis(500));
    let mut pacer = HostPacer::new(Arc::new(SystemClock::default()));
    let url = Url::parse(&format!("{base}/ok")).unwrap();
    let found = check_address(&probe, &mut pacer, &url, false).await;
    assert_eq!(found.status, LinkStatus::Error);
    assert!(seen.lock().unwrap().is_empty());
}

#[tokio::test]
async fn requests_to_one_host_are_a_second_apart_and_hosts_do_not_wait_for_each_other() {
    let clock = Arc::new(ManualClock::default());
    let mut pacer = HostPacer::new(clock.clone());
    let started = Instant::now();
    let mut times = Vec::new();
    for host in ["a.example", "b.example", "a.example", "a.example"] {
        pacer.wait(host).await;
        times.push(clock.now());
    }
    assert_eq!(times[1], Duration::ZERO, "another host goes at once");
    assert!(times[2] >= Duration::from_secs(1));
    assert!(times[3] - times[2] >= Duration::from_secs(1));
    assert!(
        started.elapsed() < Duration::from_millis(500),
        "the clock is a fake"
    );
}

// --- the budget --------------------------------------------------------------------------------

/// The database part of the five checks for a document with 100 citations: the cited references, a
/// reading list of 200 and their remembered link results. The checks themselves are timed in
/// `packages/citations` (`checklist/budget.test.ts`).
#[test]
fn reading_what_a_long_draft_needs_stays_far_inside_a_second() {
    let l = library();
    let list = create_collection(&l.db, &l.workspace, "Reading list", None).unwrap();
    let ids: Vec<String> = (0..200)
        .map(|i| add(&l.db, &l.workspace, &format!("Paper {i}")))
        .collect();
    bulk_add_collection(&l.db, &ids, &list.id).unwrap();
    let cited = ids[..100].to_vec();
    let asked: Vec<LinkInput> = (0..100)
        .flat_map(|i| {
            [
                doi(&format!("10.5555/{i}")),
                web(&format!("https://example.org/{i}")),
            ]
        })
        .collect();
    let pages = vec!["page-1".to_string()];

    let started = Instant::now();
    let found = data::load(&l.db, &l.workspace, &cited, Some(&list.id)).unwrap();
    let (dismissed, results) =
        l.db.with_reader(|c| {
            Ok((
                data::dismissals(c, &l.workspace, &pages)?,
                links::results(c, &l.workspace, &asked, Utc::now())?,
            ))
        })
        .unwrap();
    let took = started.elapsed();

    println!("checklist data: {took:?}");
    assert_eq!(found.references.len(), 100);
    assert_eq!(found.reading_list.map(|r| r.len()), Some(200));
    assert!(dismissed.is_empty() && results.is_empty());
    assert!(took < Duration::from_millis(500), "{took:?}");
}

// --- a library with every problem the reference checks look for ----------------------------------

const SEEDED: &str = "../../../packages/citations/src/checklist/seeded.fixture.json";

fn work(l: &Library, title: &str, family: &str, doi: &str) -> String {
    create_item(
        &l.db,
        CreateItemInput {
            workspace_id: l.workspace.clone(),
            item_type: "journalArticle".into(),
            title: title.into(),
            abstract_text: None,
            publication_title: Some("Journal of Examples".into()),
            date: Some("2020".into()),
            volume: Some("3".into()),
            issue: None,
            pages: Some("1-9".into()),
            publisher: None,
            language: None,
            doi: Some(doi.into()),
            isbn: None,
            arxiv_id: None,
            pmid: None,
            url: None,
            citation_key: None,
            extra_fields: None,
            status: None,
            creators: Some(vec![AddCreatorInput {
                creator_type: "author".into(),
                first_name: Some("Ada".into()),
                last_name: Some(family.into()),
                literal_name: None,
                orcid: None,
                position: Some(0),
            }]),
            collection_ids: None,
            tags: None,
        },
    )
    .unwrap()
    .reference
    .id
}

fn checked(l: &Library, id: &str, status: Status) {
    l.db.with_writer(|c| {
        let subject = subject::load(c, id)?;
        store::save(
            c,
            &subject,
            &Verdict {
                status,
                summary: "Set by a test.".into(),
                similarity: None,
                fields: Vec::new(),
                found: None,
                asked: Vec::new(),
                unseen: Vec::new(),
            },
        )?;
        Ok(())
    })
    .unwrap();
}

fn notice(l: &Library, id: &str, nature: &str) {
    l.db.with_writer(|c| {
        c.execute(
            "INSERT INTO retraction_alert (id, workspace_id, reference_id, nature, source, state, \
             first_seen_at, created_at, updated_at, hlc) \
             VALUES (?1, ?2, ?3, ?4, 'retraction_watch', 'new', ?5, ?5, ?5, '0')",
            rusqlite::params![
                format!("alert-{id}"),
                l.workspace,
                id,
                nature,
                "2026-01-01T00:00:00Z"
            ],
        )?;
        Ok(())
    })
    .unwrap();
}

/// Seeds one of each problem, reads it back as the app would, and keeps the result as the file the
/// TypeScript checks are tested with. Run with `NOTEBARN_WRITE_GOLDEN=1` to write the file again.
#[test]
fn a_seeded_library_gives_the_checks_every_problem_they_look_for() {
    let l = library();
    let works = [
        ("clean", "A sound study", "Okafor", "10.5555/clean"),
        (
            "retracted",
            "A retracted trial",
            "Rivera",
            "10.5555/retracted",
        ),
        (
            "concern",
            "A trial under question",
            "Sato",
            "10.5555/concern",
        ),
        (
            "altered",
            "An altered measurement",
            "Lind",
            "10.5555/altered",
        ),
        (
            "invented",
            "Findings nobody published",
            "Moreau",
            "10.5555/invented",
        ),
        (
            "unfound",
            "A paper no service knows",
            "Haas",
            "10.5555/unfound",
        ),
        (
            "accepted",
            "A report of my own",
            "Mbeki",
            "10.5555/accepted",
        ),
        (
            "unchecked",
            "Not looked up yet",
            "Novak",
            "10.5555/unchecked",
        ),
        ("copy-a", "The same study twice", "Duarte", "10.5555/same"),
        ("copy-b", "The same study twice", "Duarte", "10.5555/same"),
        ("kept", "A merged work", "Kaya", "10.5555/merged"),
        (
            "merged",
            "A merged work, saved again",
            "Kaya",
            "10.5555/merged-2",
        ),
        ("deleted", "A deleted work", "Berg", "10.5555/deleted"),
        ("unread", "Never cited", "Okeke", "10.5555/unread"),
    ];
    let ids: HashMap<&str, String> = works
        .iter()
        .map(|(name, title, family, doi)| (*name, work(&l, title, family, doi)))
        .collect();
    let id = |name: &str| ids[name].clone();

    checked(&l, &id("clean"), Status::Verified);
    checked(&l, &id("altered"), Status::DetailsDiffer);
    checked(&l, &id("invented"), Status::PossiblyHallucinated);
    checked(&l, &id("unfound"), Status::NotFound);
    checked(&l, &id("accepted"), Status::NotFound);
    l.db.with_writer(|c| store::dismiss(c, &id("accepted"), "my_own_source", None))
        .unwrap();
    notice(&l, &id("retracted"), "retraction");
    notice(&l, &id("concern"), "expression_of_concern");
    merge_references(
        &l.db,
        MergeReferencesInput {
            workspace_id: l.workspace.clone(),
            primary_reference_id: id("kept"),
            secondary_reference_id: id("merged"),
            field_choices: MergeFieldChoices::default(),
        },
    )
    .unwrap();
    delete_item(&l.db, &id("deleted")).unwrap();
    let list = create_collection(&l.db, &l.workspace, "Reading list", None).unwrap();
    bulk_add_collection(&l.db, &[id("clean"), id("kept"), id("unread")], &list.id).unwrap();

    let cited = [
        "clean",
        "retracted",
        "concern",
        "altered",
        "invented",
        "unfound",
        "accepted",
        "unchecked",
        "copy-a",
        "copy-b",
        "merged",
        "deleted",
    ];
    let asked: Vec<String> = cited.iter().map(|name| id(name)).collect();
    let data = data::load(&l.db, &l.workspace, &asked, Some(&list.id)).unwrap();

    let mut written = serde_json::to_string(&data).unwrap();
    for (name, uuid) in &ids {
        written = written.replace(uuid.as_str(), name);
    }
    let mut data: serde_json::Value = serde_json::from_str(&written).unwrap();
    for group in data["duplicates"].as_array_mut().unwrap() {
        group["ids"]
            .as_array_mut()
            .unwrap()
            .sort_by_key(|v| v.as_str().map(str::to_string));
    }

    let mut content: Vec<serde_json::Value> = cited
        .iter()
        .map(|name| {
            serde_json::json!({"type": "paragraph", "content": [
                {"type": "text", "text": format!("A claim about {name} ")},
                {"type": "citation", "attrs": {"referenceId": name, "fallbackLabel": name}},
                {"type": "text", "text": "."}]})
        })
        .collect();
    content.push(serde_json::json!({"type": "paragraph", "content": [
        {"type": "text", "text": "Typed by hand (Lind, 2018). Still to do [citation needed]."}]}));
    let fixture = serde_json::json!({
        "doc": {"type": "doc", "content": content},
        "data": data,
    });
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join(SEEDED);
    if std::env::var_os("NOTEBARN_WRITE_GOLDEN").is_some() {
        let mut text = serde_json::to_string_pretty(&fixture).unwrap();
        text.push('\n');
        std::fs::write(&path, text).unwrap();
    }
    let kept: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(&path).expect("the fixture")).unwrap();
    assert_eq!(
        fixture, kept,
        "run with NOTEBARN_WRITE_GOLDEN=1 and look at the change"
    );

    let state = |name: &str| {
        data["references"]
            .as_array()
            .unwrap()
            .iter()
            .find(|r| r["id"] == name)
            .cloned()
    };
    assert_eq!(state("retracted").unwrap()["retracted"], true);
    assert_eq!(state("concern").unwrap()["retracted"], false);
    assert_eq!(state("altered").unwrap()["checkState"], "altered");
    assert_eq!(state("invented").unwrap()["checkState"], "not_found");
    assert_eq!(state("unfound").unwrap()["checkState"], "not_found");
    assert_eq!(state("accepted").unwrap()["checkState"], "accepted");
    assert_eq!(state("unchecked").unwrap()["checkState"], "unchecked");
    assert_eq!(state("merged").unwrap()["workId"], "kept");
    assert_eq!(state("deleted"), None);
    assert_eq!(data["duplicates"].as_array().unwrap().len(), 1);
    assert_eq!(
        data["duplicates"][0]["ids"],
        serde_json::json!(["copy-a", "copy-b"])
    );
    assert_eq!(data["duplicates"][0]["certain"], true);
}

#[test]
fn near_titles_are_only_maybe_duplicates_until_you_say_they_differ() {
    let l = library();
    let first = work(
        &l,
        "Comb building in cold weather",
        "Okafor",
        "10.5555/first",
    );
    let second = work(
        &l,
        "Comb building in cold weather.",
        "Okafor",
        "10.5555/second",
    );
    let asked = vec![first.clone(), second.clone()];

    let found = data::load(&l.db, &l.workspace, &asked, None).unwrap();
    assert_eq!(found.duplicates.len(), 1);
    assert!(!found.duplicates[0].certain);

    dismiss_duplicate(
        &l.db,
        DismissDuplicateInput {
            workspace_id: l.workspace.clone(),
            reference_a_id: first,
            reference_b_id: second,
        },
    )
    .unwrap();
    let found = data::load(&l.db, &l.workspace, &asked, None).unwrap();
    assert!(found.duplicates.is_empty());
}

#[test]
fn a_result_about_old_details_does_not_judge_the_reference() {
    let l = library();
    let id = work(&l, "A study", "Okafor", "10.5555/old");
    checked(&l, &id, Status::NotFound);
    l.db.with_writer(|c| {
        c.execute(
            "UPDATE reference SET title = 'A corrected title' WHERE id = ?1",
            [&id],
        )?;
        Ok(())
    })
    .unwrap();

    let found = data::load(&l.db, &l.workspace, std::slice::from_ref(&id), None).unwrap();
    assert_eq!(found.references[0].check_state, ReferenceCheck::Unchecked);
}
