// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The verification job, its saved results, dismissals and "accept their value", on a real
//! database and a recorded transport. No request leaves the computer.

use std::sync::Arc;
use std::time::Duration;

use notebarn_lib::db::references::{create_item, get_item};
use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::integrity::job::{enqueue, run_with};
use notebarn_lib::integrity::matching::Field;
use notebarn_lib::integrity::store;
use notebarn_lib::integrity::verify::Status;
use notebarn_lib::models::{
    AddCreatorInput, BackgroundJob, CreateItemInput, CreateWorkspaceInput, Workspace,
};
use notebarn_lib::queue::background::{cancel_background_job, JobFailure};
use notebarn_lib::queue::control::{JobContext, JobStop};
use notebarn_lib::resolvers::limits::Identity;
use notebarn_lib::resolvers::rate_limiter::{Clock, Limiter, ManualClock};
use notebarn_lib::resolvers::transport::{HttpResponse, MockTransport, Transport, TransportError};
use notebarn_lib::resolvers::types::ResolverSettings;
use serde_json::json;
use tempfile::{tempdir, TempDir};

const TITLE: &str = "Effects of school start time on adolescent sleep duration";

fn database() -> (TempDir, Db, Workspace) {
    let tmp = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths).expect("init db");
    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Checks".into(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("workspace");
    (tmp, db, ws)
}

fn add(db: &Db, ws: &Workspace, title: &str, doi: Option<&str>, year: &str) -> String {
    create_item(
        db,
        CreateItemInput {
            workspace_id: ws.id.clone(),
            item_type: "journalArticle".into(),
            title: title.into(),
            abstract_text: Some("PRIVATE-ABSTRACT-MARKER".into()),
            publication_title: Some("Journal of Sleep Research".into()),
            date: Some(year.into()),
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
            creators: Some(vec![AddCreatorInput {
                creator_type: "author".into(),
                first_name: Some("Kyla".into()),
                last_name: Some("Wahlstrom".into()),
                literal_name: None,
                orcid: None,
                position: Some(0),
            }]),
            collection_ids: None,
            tags: Some(vec!["PRIVATE-TAG-MARKER".into()]),
        },
    )
    .expect("create item")
    .reference
    .id
}

fn crossref_work(title: &str, year: i32) -> serde_json::Value {
    json!({
        "DOI": "10.1000/abc",
        "title": [title],
        "type": "journal-article",
        "container-title": ["Journal of Sleep Research"],
        "author": [{"given": "Kyla", "family": "Wahlstrom"}],
        "issued": {"date-parts": [[year]]}
    })
}

async fn fixtures(mock: &MockTransport) {
    mock.register_fixture(
        "api.crossref.org/works/10.1000%2Fabc",
        200,
        json!({"message": crossref_work(TITLE, 2019)}).to_string(),
    )
    .await;
}

fn context<'a>(db: &'a Db, job: &'a BackgroundJob) -> JobContext<'a> {
    JobContext::new(db, &job.id, None)
}

fn settings() -> ResolverSettings {
    ResolverSettings::default()
}

#[tokio::test]
async fn a_run_saves_a_result_per_reference_and_a_second_pass_asks_nobody() {
    let (_tmp, db, ws) = database();
    let good = add(&db, &ws, TITLE, Some("10.1000/abc"), "2019");
    let altered = add(&db, &ws, TITLE, Some("10.1000/abc"), "2014");
    let mock = MockTransport::new();
    fixtures(&mock).await;

    let job = enqueue(&db, &ws.id, vec![good.clone(), altered.clone()], 50).expect("enqueue");
    run_with(&db, &job, &context(&db, &job), &mock, &settings())
        .await
        .map_err(|_| "job failed")
        .unwrap();

    let first = db.with_reader(|c| store::get(c, &good)).unwrap().unwrap();
    let second = db
        .with_reader(|c| store::get(c, &altered))
        .unwrap()
        .unwrap();
    assert_eq!(first.status, Status::Verified);
    assert_eq!(second.status, Status::DetailsDiffer);
    assert!(second.summary.contains("year"), "{}", second.summary);
    let asked = mock.requests().len();
    assert!(asked <= 2);

    // The same job after a restart repeats nothing it finished.
    run_with(&db, &job, &context(&db, &job), &mock, &settings())
        .await
        .map_err(|_| "job failed")
        .unwrap();
    assert_eq!(mock.requests().len(), asked);
}

#[tokio::test]
async fn a_cancelled_run_stops_before_asking_anybody() {
    let (_tmp, db, ws) = database();
    let id = add(&db, &ws, TITLE, Some("10.1000/abc"), "2019");
    let mock = MockTransport::new();
    fixtures(&mock).await;
    let job = enqueue(&db, &ws.id, vec![id.clone()], 50).unwrap();
    db.with_writer(|c| cancel_background_job(c, &job.id))
        .unwrap();
    let outcome = run_with(&db, &job, &context(&db, &job), &mock, &settings()).await;
    assert!(matches!(
        outcome,
        Err(JobFailure::Stopped(JobStop::Cancelled))
    ));
    assert!(mock.requests().is_empty());
    assert!(db.with_reader(|c| store::get(c, &id)).unwrap().is_none());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_paused_worker_asks_nobody_until_background_work_resumes() {
    use notebarn_lib::queue::control::WorkerControl;

    let (_tmp, db, ws) = database();
    let id = add(&db, &ws, TITLE, Some("10.1000/abc"), "2019");
    let mock = Arc::new(MockTransport::new());
    fixtures(&mock).await;
    let job = enqueue(&db, &ws.id, vec![id.clone()], 50).unwrap();

    let control = WorkerControl::new(true);
    let watcher = {
        let (control, mock) = (control.clone(), mock.clone());
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(400));
            let asked_while_paused = mock.requests().len();
            control.set_paused(false);
            asked_while_paused
        })
    };
    let ctx = JobContext::new(&db, &job.id, Some(&control));
    run_with(&db, &job, &ctx, mock.as_ref(), &settings())
        .await
        .map_err(|_| "job failed")
        .unwrap();

    assert_eq!(watcher.join().unwrap(), 0, "a paused worker made a request");
    assert!(!mock.requests().is_empty());
    let result = db.with_reader(|c| store::get(c, &id)).unwrap().unwrap();
    assert_eq!(result.status, Status::Verified);
}

#[tokio::test]
async fn everything_switched_off_gives_could_not_check_never_not_found() {
    let (_tmp, db, ws) = database();
    let id = add(&db, &ws, TITLE, None, "2019");
    let mock = MockTransport::new();
    let mut off = settings();
    for key in ["crossref", "openalex", "pubmed", "arxiv", "doi"] {
        off.provider_enabled.insert(key.into(), false);
    }
    let job = enqueue(&db, &ws.id, vec![id.clone()], 50).unwrap();
    run_with(&db, &job, &context(&db, &job), &mock, &off)
        .await
        .map_err(|_| "job failed")
        .unwrap();
    let stored = db.with_reader(|c| store::get(c, &id)).unwrap().unwrap();
    assert_eq!(stored.status, Status::CouldNotCheck);
    assert!(mock.requests().is_empty());
}

#[tokio::test]
async fn could_not_check_never_replaces_a_real_result() {
    let (_tmp, db, ws) = database();
    let id = add(&db, &ws, TITLE, Some("10.1000/abc"), "2019");
    let mock = MockTransport::new();
    fixtures(&mock).await;
    let job = enqueue(&db, &ws.id, vec![id.clone()], 50).unwrap();
    run_with(&db, &job, &context(&db, &job), &mock, &settings())
        .await
        .map_err(|_| "job failed")
        .unwrap();

    let offline = MockTransport::new();
    offline.go_offline();
    let again = enqueue(&db, &ws.id, vec![id.clone()], 50).unwrap();
    run_with(&db, &again, &context(&db, &again), &offline, &settings())
        .await
        .map_err(|_| "job failed")
        .unwrap();
    let stored = db.with_reader(|c| store::get(c, &id)).unwrap().unwrap();
    assert_eq!(
        stored.status,
        Status::Verified,
        "the earlier result is kept"
    );
}

#[tokio::test]
async fn a_dismissed_flag_stays_dismissed_until_the_title_changes_and_undo_brings_it_back() {
    let (_tmp, db, ws) = database();
    let id = add(&db, &ws, TITLE, Some("10.1000/abc"), "2014");
    let mock = MockTransport::new();
    fixtures(&mock).await;
    let job = enqueue(&db, &ws.id, vec![id.clone()], 50).unwrap();
    run_with(&db, &job, &context(&db, &job), &mock, &settings())
        .await
        .map_err(|_| "job failed")
        .unwrap();

    let dismissal = db
        .with_writer(|c| store::dismiss(c, &id, "i_checked_it", Some("  I read the paper  ")))
        .unwrap();
    let hidden = db.with_reader(|c| store::get(c, &id)).unwrap().unwrap();
    assert!(hidden.dismissed);
    assert_eq!(hidden.dismissal_id.as_deref(), Some(dismissal.as_str()));

    // Dismissing twice is the same dismissal.
    let again = db
        .with_writer(|c| store::dismiss(c, &id, "i_checked_it", None))
        .unwrap();
    assert_eq!(again, dismissal);

    // A changed title brings the flag back by itself.
    db.with_writer(|c| {
        c.execute(
            "UPDATE reference SET title = 'A different title' WHERE id = ?1",
            [&id],
        )?;
        Ok(())
    })
    .unwrap();
    let returned = db.with_reader(|c| store::get(c, &id)).unwrap().unwrap();
    assert!(!returned.dismissed);
    assert!(returned.out_of_date);

    // Change it back: it is hidden again. Undo shows it.
    db.with_writer(|c| {
        c.execute(
            "UPDATE reference SET title = ?2 WHERE id = ?1",
            [&id, TITLE],
        )?;
        Ok(())
    })
    .unwrap();
    assert!(
        db.with_reader(|c| store::get(c, &id))
            .unwrap()
            .unwrap()
            .dismissed
    );
    db.with_writer(|c| store::undo_dismissal(c, &dismissal))
        .unwrap();
    assert!(
        !db.with_reader(|c| store::get(c, &id))
            .unwrap()
            .unwrap()
            .dismissed
    );

    let bad = db.with_writer(|c| store::dismiss(c, &id, "because", None));
    assert!(bad.is_err());
}

#[tokio::test]
async fn accepting_their_value_changes_one_field_notes_the_source_and_can_be_undone() {
    let (_tmp, db, ws) = database();
    let id = add(&db, &ws, TITLE, Some("10.1000/abc"), "2014");
    let mock = MockTransport::new();
    fixtures(&mock).await;
    let job = enqueue(&db, &ws.id, vec![id.clone()], 50).unwrap();
    run_with(&db, &job, &context(&db, &job), &mock, &settings())
        .await
        .map_err(|_| "job failed")
        .unwrap();

    let before = get_item(&db, &id).unwrap();
    let receipt = store::accept_value(&db, &id, Field::Year).expect("accept");
    let after = get_item(&db, &id).unwrap();
    assert_eq!(after.reference.date.as_deref(), Some("2019"));
    assert_eq!(after.reference.title, before.reference.title);
    assert_eq!(after.reference.doi, before.reference.doi);
    let extra = after.reference.extra_fields.clone().unwrap();
    assert!(
        extra.contains("provenance") && extra.contains("Crossref"),
        "{extra}"
    );

    store::undo_accept(&db, &receipt).expect("undo");
    let undone = get_item(&db, &id).unwrap();
    assert_eq!(undone.reference.date.as_deref(), Some("2014"));
    assert_eq!(undone.reference.extra_fields, before.reference.extra_fields);

    assert!(store::accept_value(&db, &id, Field::Authors).is_err());
}

#[tokio::test]
async fn only_the_identifier_or_the_title_and_surname_are_sent_never_the_abstract_or_tags() {
    let (_tmp, db, ws) = database();
    let with_doi = add(&db, &ws, TITLE, Some("10.1000/abc"), "2019");
    let without = add(
        &db,
        &ws,
        "A paper nobody has written about sleep",
        None,
        "2020",
    );
    let mock = MockTransport::new();
    fixtures(&mock).await;
    let job = enqueue(&db, &ws.id, vec![with_doi, without], 50).unwrap();
    run_with(&db, &job, &context(&db, &job), &mock, &settings())
        .await
        .map_err(|_| "job failed")
        .unwrap();
    for request in mock.requests() {
        let seen = format!("{} {:?}", request.url, request.headers).to_lowercase();
        for forbidden in [
            "private-abstract",
            "private-tag",
            "hello@notebarn",
            "mailto",
            "@",
        ] {
            assert!(!seen.contains(forbidden), "{forbidden} in {seen}");
        }
        assert!(request
            .headers
            .iter()
            .all(|(k, _)| !k.eq_ignore_ascii_case("authorization")));
    }
}

#[tokio::test]
async fn an_email_goes_only_to_crossref_and_pubmed_and_never_to_openalex_arxiv_or_doi_org() {
    let (_tmp, db, ws) = database();
    let id = add(
        &db,
        &ws,
        "A paper nobody has written about sleep",
        None,
        "2020",
    );
    let mock = MockTransport::new();
    let job = enqueue(&db, &ws.id, vec![id], 50).unwrap();
    let with_email = ResolverSettings {
        contact_email: "me@example.org".into(),
        ..ResolverSettings::default()
    };
    run_with(&db, &job, &context(&db, &job), &mock, &with_email)
        .await
        .map_err(|_| "job failed")
        .unwrap();

    let requests = mock.requests();
    let providers: std::collections::HashSet<_> = requests.iter().map(|r| r.provider).collect();
    for expected in ["crossref", "pubmed", "openalex"] {
        assert!(
            providers.contains(expected),
            "no {expected} request was made"
        );
    }
    for request in &requests {
        let seen = format!("{} {:?}", request.url, request.headers).to_lowercase();
        let has_email = seen.contains("example.org");
        match request.provider {
            "crossref" => assert!(seen.contains("mailto="), "{seen}"),
            "pubmed" => assert!(has_email, "{seen}"),
            other => assert!(
                !has_email && !seen.contains("mailto"),
                "an email reached {other}: {seen}"
            ),
        }
        assert!(!seen.contains("notebarn.in"), "{seen}");
    }
}

#[tokio::test]
async fn a_computer_with_no_key_checks_references_and_asks_only_public_services() {
    // A new database has no account and no AI key.
    let (_tmp, db, ws) = database();
    let a = add(&db, &ws, TITLE, Some("10.1000/abc"), "2019");
    let b = add(
        &db,
        &ws,
        "A paper nobody has written about sleep",
        None,
        "2020",
    );
    let mock = MockTransport::new();
    fixtures(&mock).await;
    let job = enqueue(&db, &ws.id, vec![a.clone(), b], 50).unwrap();
    run_with(&db, &job, &context(&db, &job), &mock, &settings())
        .await
        .map_err(|_| "job failed")
        .unwrap();

    let result = db.with_reader(|c| store::get(c, &a)).unwrap().unwrap();
    assert_eq!(result.status, Status::Verified);
    let requests = mock.requests();
    assert!(!requests.is_empty());
    for request in requests {
        let host = notebarn_lib::net_hosts::for_provider(request.provider)
            .unwrap_or_else(|| panic!("{} is not a listed lookup host", request.provider));
        assert!(
            matches!(host.switch, notebarn_lib::net_hosts::Switch::Provider(_)),
            "{} is not a lookup service with its own switch",
            request.url
        );
        assert!(!request.url.contains("/v1/"), "{}", request.url);
    }
}

/// A transport that makes every request wait for its turn at the real limits, on a clock that
/// only moves when something waits.
struct PacedMock {
    inner: MockTransport,
    limiter: Limiter,
}

#[async_trait::async_trait]
impl Transport for PacedMock {
    async fn fetch(
        &self,
        provider: &'static str,
        url: &str,
        headers: &[(&str, &str)],
    ) -> Result<HttpResponse, TransportError> {
        let kind = notebarn_lib::resolvers::transport::classify(provider, url);
        let _turn = self
            .limiter
            .acquire(provider, kind, Identity::default())
            .await;
        self.inner.fetch(provider, url, headers).await
    }
}

#[tokio::test]
async fn a_run_over_three_hundred_references_keeps_the_limits_and_finishes_quickly() {
    let (_tmp, db, ws) = database();
    let ids: Vec<String> = (0..300)
        .map(|i| add(&db, &ws, TITLE, Some(&format!("10.1000/abc{i}")), "2019"))
        .collect();
    let inner = MockTransport::new();
    inner
        .register_fixture(
            "api.crossref.org/works/",
            200,
            json!({"message": crossref_work(TITLE, 2019)}).to_string(),
        )
        .await;
    let clock = Arc::new(ManualClock::default());
    let paced = PacedMock {
        inner,
        limiter: Limiter::with_clock(clock.clone()),
    };
    let job = enqueue(&db, &ws.id, ids.clone(), 50).unwrap();
    let wall = std::time::Instant::now();
    run_with(&db, &job, &context(&db, &job), &paced, &settings())
        .await
        .map_err(|_| "job failed")
        .unwrap();
    assert!(
        wall.elapsed() < Duration::from_secs(60),
        "{:?}",
        wall.elapsed()
    );
    // 300 single lookups at 5 a second cannot take less than 59.8 seconds.
    assert!(
        clock.now() >= Duration::from_millis(299 * 200),
        "{:?}",
        clock.now()
    );
    let saved = db.with_reader(|c| store::list(c, &ws.id)).unwrap();
    assert_eq!(saved.len(), 300);
}
