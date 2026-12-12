// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Retraction notices against made-up rows in the format of the Retraction Watch list (see
//! `tests/fixtures/retraction/README.md`), a control set, a title lookalike, and a
//! local web server that records exactly what a download sends.

use std::collections::BTreeSet;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use notebarn_lib::db::references::create_item;
use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::models::{CreateItemInput, CreateWorkspaceInput};
use notebarn_lib::retraction::download::{
    self, DownloadError, Fetched, HttpListSource, ListSource, Probe, Validators,
};
use notebarn_lib::retraction::list_file::{self, ListReader};
use notebarn_lib::retraction::notice::{self, Nature, Notice, ParseError};
use notebarn_lib::retraction::schedule::{self, Context, Interval, State, Tick};
use tempfile::{tempdir, TempDir};

const SAMPLE: &str = include_str!("fixtures/retraction/retraction_watch_sample.csv");

fn fixture_notices() -> Vec<Notice> {
    let mut all = Vec::new();
    notice::read::<_, ParseError>(SAMPLE.as_bytes(), |n| {
        all.push(n);
        Ok(())
    })
    .unwrap();
    all
}

struct Library {
    _tmp: TempDir,
    db: Db,
    workspace: String,
}

fn library() -> Library {
    let tmp = tempdir().unwrap();
    let (db, _) = Db::init(DbPaths::from_base_dir(tmp.path().to_path_buf()).unwrap()).unwrap();
    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Retractions".into(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .unwrap();
    Library {
        _tmp: tmp,
        db,
        workspace: ws.id,
    }
}

fn add(l: &Library, title: &str, doi: Option<&str>) -> String {
    create_item(
        &l.db,
        CreateItemInput {
            workspace_id: l.workspace.clone(),
            item_type: "journalArticle".into(),
            title: title.into(),
            abstract_text: None,
            publication_title: None,
            date: None,
            volume: None,
            issue: None,
            pages: None,
            publisher: None,
            language: None,
            doi: doi.map(str::to_string),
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
    .unwrap()
    .reference
    .id
}

fn build_sample_list(library_dir: &Path) {
    let csv = library_dir.join("sample.csv");
    std::fs::create_dir_all(library_dir).unwrap();
    std::fs::write(&csv, SAMPLE).unwrap();
    list_file::build(
        &csv,
        &list_file::list_path(library_dir),
        &list_file::Source {
            downloaded_at: "2026-12-04T10:00:00Z".into(),
            ..list_file::Source::default()
        },
        1,
    )
    .unwrap();
}

fn alert_reference_ids(l: &Library) -> BTreeSet<String> {
    l.db.with_reader(|c| {
        let mut s = c.prepare("SELECT DISTINCT reference_id FROM retraction_alert")?;
        let rows = s.query_map([], |r| r.get(0))?;
        Ok(rows.collect::<Result<BTreeSet<String>, _>>()?)
    })
    .unwrap()
}

/// The same DOI written five ways a person might have pasted it.
fn written(doi: &str, i: usize) -> String {
    match i % 5 {
        0 => doi.to_string(),
        1 => doi.to_uppercase(),
        2 => format!("https://doi.org/{doi}"),
        3 => format!("doi:{doi}"),
        _ => format!("  {doi}  "),
    }
}

#[test]
fn every_fixture_paper_is_matched_no_control_paper_is_and_a_title_lookalike_is_not() {
    let l = library();
    let notices = fixture_notices();
    let fixture_dois: BTreeSet<String> = notices
        .iter()
        .filter_map(|n| n.original_doi.clone())
        .collect();
    assert_eq!(fixture_dois.len(), 26, "the fixture holds 26 papers");

    let mut in_library = Vec::new();
    for (i, doi) in fixture_dois.iter().enumerate() {
        in_library.push(add(
            &l,
            &format!("A retracted paper {i}"),
            Some(&written(doi, i)),
        ));
    }
    let mut controls = Vec::new();
    let mut control_dois = vec![
        "10.1038/nature12373".to_string(),
        "10.5555/3295222.3295349".to_string(),
    ];
    control_dois.extend((0..28).map(|i| format!("10.1000/control-{i}")));
    for (i, doi) in control_dois.iter().enumerate() {
        assert!(
            !fixture_dois.contains(doi),
            "{doi} must not be in the fixture"
        );
        controls.push(add(&l, &format!("A sound paper {i}"), Some(doi)));
    }
    // The title of a retracted paper, under a different DOI and under no DOI.
    let retracted_title = "Invented breakdown of reactive dyes with a made-up CoFe2O4/g-CN heterostructure–mediated catalyst";
    let lookalikes = [
        add(&l, retracted_title, Some("10.7777/not-the-same-paper")),
        add(&l, retracted_title, None),
    ];

    let dir = l.db.paths().library_dir.clone();
    build_sample_list(&dir);
    let list = ListReader::open(&list_file::list_path(&dir)).unwrap();
    let summary =
        notebarn_lib::retraction::alerts::match_library(&l.db, &list, "2026-12-04").unwrap();

    let flagged = alert_reference_ids(&l);
    let matched = in_library.iter().filter(|id| flagged.contains(*id)).count();
    let wrongly_controls = controls.iter().filter(|id| flagged.contains(*id)).count();
    let wrongly_lookalikes = lookalikes.iter().filter(|id| flagged.contains(*id)).count();
    eprintln!(
        "fixture papers matched: {matched}/{}; control papers matched: {wrongly_controls}/{}; \
         title lookalikes matched: {wrongly_lookalikes}/{}",
        in_library.len(),
        controls.len(),
        lookalikes.len()
    );
    assert_eq!(matched, 26);
    assert_eq!(wrongly_controls, 0);
    assert_eq!(wrongly_lookalikes, 0);
    assert_eq!(summary.papers_matched, 26);
    // 16 retractions, 4 expressions of concern and 4 corrections are open; the 2 reinstatements
    // are history.
    assert_eq!(summary.new_alerts, 24);
    assert_eq!(
        summary.notifications, 1,
        "24 papers are grouped into one notification"
    );
}

#[test]
fn a_paper_with_a_notice_links_to_every_page_that_cites_it() {
    use rusqlite::params;
    let l = library();
    let doi = fixture_notices()[1].original_doi.clone().unwrap();
    let reference = add(&l, "Cited twice", Some(&doi));
    let mut pages = Vec::new();
    for title in ["Beta essay", "Alpha notes"] {
        let id = format!("page-{title}");
        l.db.with_writer(|c| {
            c.execute(
                "INSERT INTO page (id, workspace_id, title, created_at, updated_at, hlc) \
                 VALUES (?1, ?2, ?3, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', 'h')",
                params![id, l.workspace, title],
            )?;
            c.execute(
                "INSERT INTO link (id, workspace_id, source_id, source_type, target_id, target_type, \
                 link_type, created_at, updated_at, hlc) \
                 VALUES (?1, ?2, ?3, 'page', ?4, 'reference', 'citation', '2026-01-01T00:00:00Z', \
                 '2026-01-01T00:00:00Z', 'h')",
                params![format!("link-{id}"), l.workspace, id, reference],
            )?;
            Ok(())
        })
        .unwrap();
        pages.push(id);
    }
    let dir = l.db.paths().library_dir.clone();
    build_sample_list(&dir);
    schedule::match_now(&l.db, &list_file::list_path(&dir), "2026-12-04T10:00:00Z").unwrap();

    let views =
        l.db.with_reader(|c| notebarn_lib::retraction::alerts::alerts_for_reference(c, &reference))
            .unwrap();
    assert_eq!(views.len(), 1);
    let titles: Vec<&str> = views[0].pages.iter().map(|p| p.title.as_str()).collect();
    assert_eq!(titles, ["Alpha notes", "Beta essay"]);
    let links_json: String =
        l.db.with_reader(|c| {
            Ok(c.query_row("SELECT links_json FROM app_notification", [], |r| r.get(0))?)
        })
        .unwrap();
    let links: Vec<notebarn_lib::notifications::store::Link> =
        serde_json::from_str(&links_json).unwrap();
    assert_eq!(links[0].kind, "reference");
    assert_eq!(links[0].id, reference);
    let page_links: Vec<_> = links.iter().filter(|l| l.kind == "page").collect();
    assert_eq!(page_links.len(), 2);
    assert!(page_links
        .iter()
        .all(|l| l.reference_id.as_deref() == Some(reference.as_str())));
    assert!(pages.iter().all(|p| page_links.iter().any(|l| &l.id == p)));
}

#[test]
fn a_notice_with_the_wrong_kind_of_id_never_matches_and_titles_are_never_used() {
    let l = library();
    // A PubMed id of 0 and a blank DOI are "none" in the list, so a reference with the same
    // emptiness must not match them.
    add(&l, "No identifiers at all", None);
    let dir = l.db.paths().library_dir.clone();
    build_sample_list(&dir);
    let summary =
        schedule::match_now(&l.db, &list_file::list_path(&dir), "2026-12-04T10:00:00Z").unwrap();
    assert_eq!(summary.papers_matched, 0);
}

/// A source that must never be asked.
struct Silent;

#[async_trait::async_trait]
impl ListSource for Silent {
    async fn probe(&self) -> Result<Probe, DownloadError> {
        panic!("the check must not ask the network");
    }
    async fn fetch(&self, _: &Path, _: &Validators) -> Result<Fetched, DownloadError> {
        panic!("the check must not ask the network");
    }
}

#[tokio::test]
async fn after_one_download_the_check_works_with_no_network_and_with_no_list_the_app_says_so() {
    let l = library();
    let dir = l.db.paths().library_dir.clone();
    let path = list_file::list_path(&dir);

    // No list was downloaded: nothing matches, nothing is asked, and the status says there is none.
    add(&l, "Before the download", Some("10.5555/RW-TEST-00"));
    assert!(ListReader::open(&path).is_none());
    let none = schedule::match_now(&l.db, &path, "2026-12-04T10:00:00Z").unwrap();
    assert_eq!(none.papers_matched, 0);
    schedule::save(
        &l.db,
        &State {
            interval: Interval::Daily,
            ..State::default()
        },
    )
    .unwrap();
    let cx = Context {
        db: &l.db,
        source: &Silent,
        library_dir: &dir,
        now: chrono::DateTime::parse_from_rfc3339("2027-06-01T10:00:00Z")
            .unwrap()
            .into(),
        started_at: chrono::DateTime::parse_from_rfc3339("2027-06-01T09:00:00Z")
            .unwrap()
            .into(),
        paused: false,
        min_rows: 1,
    };
    assert_eq!(schedule::tick(&cx).await.unwrap(), Tick::Idle);

    // The one download; from here on the match needs nothing but the file.
    build_sample_list(&dir);
    let found = schedule::match_now(&l.db, &path, "2026-12-04T10:00:00Z").unwrap();
    assert_eq!(found.new_alerts, 1);
    add(&l, "Added later", Some("10.5555/rw-test-01"));
    let later = schedule::match_now(&l.db, &path, "2026-12-05T10:00:00Z").unwrap();
    assert_eq!(later.new_alerts, 1);
}

type Seen = Arc<Mutex<Vec<(String, String, Vec<(String, String)>)>>>;

/// A web server on this computer that serves the sample list and writes down every request.
fn serve_list(etag: &'static str) -> (String, Seen, Arc<std::sync::atomic::AtomicBool>) {
    let server = tiny_http::Server::http("127.0.0.1:0").unwrap();
    let address = format!("http://{}/list.csv", server.server_addr().to_ip().unwrap());
    let seen: Seen = Arc::new(Mutex::new(Vec::new()));
    let stop = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let (seen2, stop2) = (seen.clone(), stop.clone());
    std::thread::spawn(move || {
        while !stop2.load(std::sync::atomic::Ordering::SeqCst) {
            let Ok(Some(request)) = server.recv_timeout(Duration::from_millis(200)) else {
                continue;
            };
            let headers: Vec<(String, String)> = request
                .headers()
                .iter()
                .map(|h| (h.field.to_string().to_lowercase(), h.value.to_string()))
                .collect();
            seen2.lock().unwrap().push((
                request.method().to_string(),
                request.url().to_string(),
                headers.clone(),
            ));
            let unchanged = headers
                .iter()
                .any(|(k, v)| k == "if-none-match" && v == etag);
            let etag_header = tiny_http::Header::from_bytes(&b"ETag"[..], etag.as_bytes()).unwrap();
            let response = if unchanged {
                tiny_http::Response::from_string("")
                    .with_status_code(304)
                    .with_header(etag_header)
            } else {
                tiny_http::Response::from_string(SAMPLE).with_header(etag_header)
            };
            let _ = request.respond(response);
        }
    });
    (address, seen, stop)
}

#[tokio::test]
async fn a_download_and_a_refresh_send_nothing_about_the_library() {
    let l = library();
    // A library whose every title and DOI is unmistakable.
    add(
        &l,
        "SecretTitleMarker 4242",
        Some("10.4242/secret-doi-marker"),
    );
    let (address, seen, stop) = serve_list("\"v1\"");
    let source = HttpListSource::with_url(&address);
    let dir = l.db.paths().library_dir.clone();
    let path = list_file::list_path(&dir);

    let probe = source.probe().await.unwrap();
    assert_eq!(probe.content_length, Some(SAMPLE.len() as u64));
    let mut state = State::default();
    let cx = Context {
        db: &l.db,
        source: &source,
        library_dir: &dir,
        now: chrono::Utc::now(),
        started_at: chrono::Utc::now(),
        paused: false,
        min_rows: 1,
    };
    let first = schedule::run(&cx, &mut state, &path, false).await.unwrap();
    assert!(matches!(first, Tick::Checked { updated: true, .. }));
    // A refresh: the server says it has not changed, and the old list is kept.
    let second = schedule::run(&cx, &mut state, &path, false).await.unwrap();
    assert!(matches!(second, Tick::Checked { updated: false, .. }));
    assert_eq!(
        download::refresh(&source, &path, "t", false, 1)
            .await
            .unwrap(),
        download::Refreshed::NotModified
    );
    stop.store(true, std::sync::atomic::Ordering::SeqCst);

    let requests = seen.lock().unwrap().clone();
    let methods: Vec<&str> = requests.iter().map(|(m, _, _)| m.as_str()).collect();
    assert_eq!(methods, ["HEAD", "GET", "GET", "GET"]);
    for (method, url, headers) in &requests {
        assert_eq!(
            url, "/list.csv",
            "{method} asked for something other than the file"
        );
        for (name, value) in headers {
            let allowed = [
                "host",
                "user-agent",
                "accept",
                "accept-encoding",
                "if-none-match",
                "if-modified-since",
                "connection",
                "content-length",
            ];
            assert!(
                allowed.contains(&name.as_str()),
                "{method} sent header {name}"
            );
            let lower = value.to_lowercase();
            assert!(
                !lower.contains("secret") && !lower.contains("10.4242"),
                "{name}: {value}"
            );
        }
        let agent = headers
            .iter()
            .find(|(k, _)| k == "user-agent")
            .map(|(_, v)| v.as_str());
        assert!(agent.is_some_and(|a| a.starts_with("Notebarn/") && !a.contains('@')));
    }
    assert!(requests[2]
        .2
        .iter()
        .any(|(k, v)| k == "if-none-match" && v == "\"v1\""));
}

#[test]
fn the_list_is_never_part_of_the_library_database() {
    let l = library();
    let dir = l.db.paths().library_dir.clone();
    build_sample_list(&dir);
    let path = list_file::list_path(&dir);
    assert!(
        path.ends_with("index/retractions.sqlite") || path.ends_with("index\\retractions.sqlite")
    );
    let tables: Vec<String> =
        l.db.with_reader(|c| {
            let mut s = c.prepare("SELECT name FROM sqlite_master WHERE type = 'table'")?;
            let rows = s.query_map([], |r| r.get(0))?;
            Ok(rows.collect::<Result<Vec<_>, _>>()?)
        })
        .unwrap();
    assert!(!tables.iter().any(|t| t == "notice"));
    assert!(tables.iter().any(|t| t == "retraction_alert"));
    assert_eq!(
        fixture_notices()
            .iter()
            .filter(|n| n.nature == Nature::Reinstatement)
            .count(),
        2
    );
}
