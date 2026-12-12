// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use std::sync::Mutex;

use chrono::{DateTime, Duration, Utc};
use serde_json::{json, Value};

use super::io;
use super::schedule::{self, Context, State, Stop, Tick};
use super::store::{self, Outcome};
use super::types::{FeedFilter, FeedState, Filters, Follow, FollowError, FollowKind, NewFollow};
use crate::cited::{self, CitedFrom, CitedWork};
use crate::db::workspaces::create_workspace;
use crate::db::{Db, DbPaths};
use crate::models::CreateWorkspaceInput;
use crate::resolvers::transport::{HttpResponse, MockTransport, Transport, TransportError};
use crate::resolvers::types::ResolverSettings;

fn at(text: &str) -> DateTime<Utc> {
    DateTime::parse_from_rfc3339(text)
        .unwrap()
        .with_timezone(&Utc)
}

const STARTED: &str = "2026-12-10T08:00:00Z";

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
            name: "Follows".into(),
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
    fn cx<'a>(&'a self, transport: &'a dyn Transport, now: &str) -> Context<'a> {
        Context {
            db: &self.db,
            transport,
            settings: &self.settings,
            now: at(now),
            started_at: at(STARTED),
            paused: false,
        }
    }

    fn follow(
        &self,
        kind: FollowKind,
        label: &str,
        id: Option<&str>,
        words: Option<&str>,
    ) -> Follow {
        store::create(
            &self.db,
            &NewFollow {
                workspace_id: self.workspace.clone(),
                kind,
                label: label.into(),
                openalex_id: id.map(str::to_string),
                query_text: words.map(str::to_string),
                filters: Filters::default(),
            },
        )
        .unwrap()
    }

    fn switch(&self, on: bool) {
        schedule::save(
            &self.db,
            &State {
                enabled: on,
                offered: true,
                ..State::default()
            },
        )
        .unwrap();
    }
}

fn paper(n: u64, doi: Option<&str>) -> Value {
    let mut w = json!({
        "id": format!("https://openalex.org/W{n}"),
        "title": format!("A new paper number {n} about adolescent sleep"),
        "publication_year": 2026,
        "cited_by_count": 0,
        "authorships": [{"author": {"id": "https://openalex.org/A9000000001", "display_name": "Rina Okafor"}}],
        "abstract_inverted_index": {"We": [0], "measured": [1], "sleep": [2]},
    });
    if let Some(doi) = doi {
        w["doi"] = json!(format!("https://doi.org/{doi}"));
    }
    w
}

fn page(works: Vec<Value>) -> String {
    json!({"meta": {"count": works.len()}, "results": works}).to_string()
}

fn requests(t: &MockTransport) -> usize {
    t.requests().len()
}

// ---- making follows ----

#[test]
fn each_kind_of_follow_is_made_from_what_it_needs_and_nothing_else() {
    let w = world();
    let author = w.follow(
        FollowKind::Author,
        "Rina Okafor",
        Some("https://openalex.org/A9000000001"),
        None,
    );
    assert_eq!(author.openalex_id.as_deref(), Some("A9000000001"));
    assert_eq!(author.interval_hours, 24);
    assert!(author.enabled && author.last_checked_at.is_none());
    let topic = w.follow(FollowKind::Topic, "Sleep", Some("T9000000002"), None);
    assert_eq!(topic.openalex_id.as_deref(), Some("T9000000002"));
    let seed = w.follow(
        FollowKind::Seed,
        "Cites the school start paper",
        Some("W9000000100"),
        None,
    );
    assert_eq!(seed.kind, FollowKind::Seed);
    let search = w.follow(
        FollowKind::Search,
        "Sleep and school",
        None,
        Some("  sleep   and school  "),
    );
    assert_eq!(search.query_text.as_deref(), Some("sleep and school"));
    assert_eq!(store::list(&w.db, &w.workspace).unwrap().len(), 4);
}

#[test]
fn a_follow_with_the_wrong_kind_of_id_or_no_words_is_refused_with_a_reason() {
    let w = world();
    let make = |kind, label: &str, id: Option<&str>, words: Option<&str>| {
        store::create(
            &w.db,
            &NewFollow {
                workspace_id: w.workspace.clone(),
                kind,
                label: label.into(),
                openalex_id: id.map(str::to_string),
                query_text: words.map(str::to_string),
                filters: Filters::default(),
            },
        )
    };
    assert_eq!(
        make(FollowKind::Author, "x", Some("T123"), None).unwrap_err(),
        FollowError::BadId
    );
    assert_eq!(
        make(FollowKind::Topic, "x", None, None).unwrap_err(),
        FollowError::BadId
    );
    assert_eq!(
        make(FollowKind::Search, "x", None, Some("   ")).unwrap_err(),
        FollowError::NoWords
    );
    assert_eq!(
        make(FollowKind::Search, "  ", None, Some("sleep")).unwrap_err(),
        FollowError::NoLabel
    );
    let mut with_type = NewFollow {
        workspace_id: w.workspace.clone(),
        kind: FollowKind::Search,
        label: "x".into(),
        openalex_id: None,
        query_text: Some("sleep".into()),
        filters: Filters {
            work_type: Some("poem".into()),
            ..Filters::default()
        },
    };
    assert_eq!(
        store::create(&w.db, &with_type).unwrap_err(),
        FollowError::BadType
    );
    with_type.filters.work_type = Some("article".into());
    assert!(store::create(&w.db, &with_type).is_ok());
}

#[test]
fn following_the_same_thing_twice_is_one_follow_and_the_interval_has_a_floor() {
    let w = world();
    let a = w.follow(FollowKind::Author, "Rina", Some("A9000000001"), None);
    let b = w.follow(FollowKind::Author, "Rina again", Some("A9000000001"), None);
    assert_eq!(a.id, b.id);
    assert_eq!(store::list(&w.db, &w.workspace).unwrap().len(), 1);
    assert_eq!(
        store::set_interval(&w.db, &a.id, 12),
        Err(FollowError::IntervalTooShort)
    );
    store::set_interval(&w.db, &a.id, 48).unwrap();
    assert_eq!(store::get(&w.db, &a.id).unwrap().interval_hours, 48);
}

// ---- the schedule ----

#[test]
fn a_new_follow_is_due_after_the_start_delay_and_later_ones_a_day_plus_a_fixed_offset_after() {
    let w = world();
    let f = w.follow(FollowKind::Author, "Rina", Some("A9000000001"), None);
    let started = at(STARTED);
    assert_eq!(
        schedule::due_at(&f, started, None),
        started + Duration::minutes(5)
    );

    let mut checked = f.clone();
    checked.last_checked_at = Some("2026-12-10T09:00:00Z".into());
    let due = schedule::due_at(&checked, started, None);
    let offset = due - (at("2026-12-10T09:00:00Z") + Duration::hours(24));
    assert!(
        offset >= Duration::zero() && offset <= Duration::minutes(120),
        "{offset}"
    );
    assert_eq!(
        schedule::due_at(&checked, started, None),
        due,
        "the same offset every time"
    );

    // Two follows are not due at the same moment: the offsets spread them.
    let other = w.follow(FollowKind::Topic, "Sleep", Some("T9000000002"), None);
    let mut other_checked = other;
    other_checked.last_checked_at = Some("2026-12-10T09:00:00Z".into());
    assert_ne!(
        schedule::due_at(&checked, started, None),
        schedule::due_at(&other_checked, started, None)
    );

    // A failed check waits six hours however due it was.
    checked.last_error_kind = Some("offline".into());
    checked.last_attempt_at = Some("2026-12-11T12:00:00Z".into());
    assert!(schedule::due_at(&checked, started, None) >= at("2026-12-11T18:00:00Z"));
}

#[tokio::test]
async fn with_the_switch_off_an_open_app_makes_no_request_however_long_it_stays_open() {
    let w = world();
    w.follow(FollowKind::Author, "Rina", Some("A9000000001"), None);
    w.follow(FollowKind::Search, "Sleep", None, Some("sleep"));
    let t = MockTransport::new();
    t.register_fixture("works?", 200, page(vec![paper(9_000_000_001, None)]))
        .await;
    // The switch was never turned on, and then explicitly off.
    for day in 0..8 {
        let now = (at(STARTED) + Duration::days(day)).to_rfc3339();
        assert_eq!(schedule::tick(&w.cx(&t, &now)).await.unwrap(), Tick::Idle);
    }
    w.switch(false);
    let later = (at(STARTED) + Duration::days(7)).to_rfc3339();
    assert_eq!(schedule::tick(&w.cx(&t, &later)).await.unwrap(), Tick::Idle);
    assert_eq!(requests(&t), 0);
}

#[tokio::test]
async fn paused_background_work_and_the_start_delay_both_hold_the_timer() {
    let w = world();
    w.follow(FollowKind::Author, "Rina", Some("A9000000001"), None);
    w.switch(true);
    let t = MockTransport::new();
    t.register_fixture("works?", 200, page(vec![])).await;
    assert_eq!(
        schedule::tick(&w.cx(&t, "2026-12-10T08:03:00Z"))
            .await
            .unwrap(),
        Tick::Idle
    );
    let mut paused = w.cx(&t, "2026-12-10T09:00:00Z");
    paused.paused = true;
    assert_eq!(schedule::tick(&paused).await.unwrap(), Tick::Idle);
    assert_eq!(requests(&t), 0);
}

#[tokio::test]
async fn the_first_check_is_a_baseline_over_the_last_year_and_one_request_per_follow() {
    let w = world();
    let author = w.follow(FollowKind::Author, "Rina", Some("A9000000001"), None);
    let topic = w.follow(FollowKind::Topic, "Sleep", Some("T9000000002"), None);
    w.switch(true);
    let t = MockTransport::new();
    t.register_fixture(
        "authorships.author.id:A9000000001",
        200,
        page(vec![
            paper(9_000_000_001, Some("10.9999/new.1")),
            paper(9_000_000_002, None),
        ]),
    )
    .await;
    t.register_fixture(
        "topics.id:T9000000002",
        200,
        page(vec![paper(9_000_000_003, None)]),
    )
    .await;
    let Tick::Ran(summary) = schedule::tick(&w.cx(&t, "2026-12-10T08:10:00Z"))
        .await
        .unwrap()
    else {
        panic!("a check was due");
    };
    assert_eq!(summary.checked, 2);
    assert_eq!(summary.new_papers, 3);
    assert_eq!(summary.baselines.get(&author.id), Some(&2));
    assert_eq!(summary.baselines.get(&topic.id), Some(&1));
    assert_eq!(requests(&t), 2, "one request per follow");
    for r in t.requests() {
        assert!(
            r.url.contains("from_publication_date:2025-12-10"),
            "a year back: {}",
            r.url
        );
        assert!(r.url.contains("per_page=25") && r.url.contains("sort=publication_date:desc"));
        assert!(
            !r.url.contains("from_created_date"),
            "that filter is not free"
        );
    }
    let feed = store::feed(&w.db, &w.workspace, &FeedFilter::default()).unwrap();
    assert_eq!(feed.len(), 3);
    assert!(feed.iter().all(|i| i.state == FeedState::New));
    assert_eq!(
        feed[0].abstract_snippet.as_deref(),
        Some("We measured sleep")
    );
    assert_eq!(store::new_count(&w.db, &w.workspace).unwrap(), 3);
}

#[tokio::test]
async fn a_follow_is_asked_at_most_once_per_interval_and_looks_back_to_the_last_check() {
    let w = world();
    let f = w.follow(FollowKind::Author, "Rina", Some("A9000000001"), None);
    w.switch(true);
    let t = MockTransport::new();
    t.register_fixture("works?", 200, page(vec![])).await;
    schedule::tick(&w.cx(&t, "2026-12-10T08:10:00Z"))
        .await
        .unwrap();
    assert_eq!(requests(&t), 1);
    // An hour later, and nearly a day later: nothing.
    for now in [
        "2026-12-10T09:10:00Z",
        "2026-12-11T08:00:00Z",
        "2026-12-11T08:09:00Z",
    ] {
        assert_eq!(
            schedule::tick(&w.cx(&t, now)).await.unwrap(),
            Tick::Idle,
            "{now}"
        );
    }
    assert_eq!(requests(&t), 1);
    // Past a day and the follow's fixed offset: one more, from the day of the last check.
    let due = schedule::due_at(&store::get(&w.db, &f.id).unwrap(), at(STARTED), None);
    schedule::tick(&w.cx(&t, &(due + Duration::minutes(1)).to_rfc3339()))
        .await
        .unwrap();
    assert_eq!(requests(&t), 2);
    assert!(
        t.requests()[1]
            .url
            .contains("from_publication_date:2026-12-10"),
        "{}",
        t.requests()[1].url
    );
}

#[tokio::test]
async fn a_paper_seen_before_or_already_in_the_library_never_appears_twice() {
    let w = world();
    w.follow(FollowKind::Search, "Sleep", None, Some("sleep"));
    cited::add(
        &w.db,
        &w.workspace,
        &CitedWork {
            key: "entry".into(),
            title: "A held paper about adolescent sleep".into(),
            authors: vec![],
            year: Some(2026),
            doi: Some("10.9999/held".into()),
            from: CitedFrom::PaperList,
        },
    )
    .unwrap();
    w.switch(true);
    let t = MockTransport::new();
    t.register_fixture(
        "works?",
        200,
        page(vec![
            paper(9_000_000_001, None),
            paper(9_000_000_002, Some("10.9999/held")),
            paper(9_000_000_001, None),
        ]),
    )
    .await;
    schedule::tick(&w.cx(&t, "2026-12-10T08:10:00Z"))
        .await
        .unwrap();
    let feed = store::feed(&w.db, &w.workspace, &FeedFilter::default()).unwrap();
    assert_eq!(
        feed.len(),
        1,
        "the held paper and the repeat are not listed"
    );
    assert_eq!(feed[0].openalex_id, "W9000000001");
    // A dismissed paper stays dismissed when a later check lists it again.
    store::set_state(&w.db, &feed[0].id, FeedState::Dismissed).unwrap();
    let later = (at("2026-12-10T08:10:00Z") + Duration::days(2)).to_rfc3339();
    schedule::tick(&w.cx(&t, &later)).await.unwrap();
    assert!(store::feed(&w.db, &w.workspace, &FeedFilter::default())
        .unwrap()
        .is_empty());
    let dismissed = store::feed(
        &w.db,
        &w.workspace,
        &FeedFilter {
            state: Some(FeedState::Dismissed),
            ..FeedFilter::default()
        },
    )
    .unwrap();
    assert_eq!(dismissed.len(), 1);
}

#[tokio::test]
async fn one_check_adds_at_most_twenty_papers() {
    let w = world();
    w.follow(FollowKind::Topic, "Sleep", Some("T9000000002"), None);
    w.switch(true);
    let t = MockTransport::new();
    t.register_fixture(
        "works?",
        200,
        page((0..25).map(|i| paper(9_100_000_000 + i, None)).collect()),
    )
    .await;
    let Tick::Ran(summary) = schedule::tick(&w.cx(&t, "2026-12-10T08:10:00Z"))
        .await
        .unwrap()
    else {
        panic!("due");
    };
    assert_eq!(summary.new_papers, 20);
}

#[tokio::test]
async fn a_run_that_found_papers_makes_one_notification_and_a_repeat_makes_none() {
    let w = world();
    w.follow(FollowKind::Author, "Rina", Some("A9000000001"), None);
    w.follow(FollowKind::Topic, "Sleep", Some("T9000000002"), None);
    w.switch(true);
    let t = MockTransport::new();
    t.register_fixture(
        "authorships.author.id",
        200,
        page(vec![paper(9_000_000_001, None), paper(9_000_000_002, None)]),
    )
    .await;
    t.register_fixture("topics.id", 200, page(vec![paper(9_000_000_003, None)]))
        .await;
    schedule::tick(&w.cx(&t, "2026-12-10T08:10:00Z"))
        .await
        .unwrap();
    let notes = |db: &Db| -> Vec<(String, String)> {
        db.with_reader(|c| {
            let mut s =
                c.prepare("SELECT kind, body FROM app_notification WHERE deleted_at IS NULL")?;
            let rows = s.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
            Ok(rows.collect::<Result<Vec<_>, _>>()?)
        })
        .unwrap()
    };
    assert_eq!(
        notes(&w.db),
        vec![(
            "follow_feed".to_string(),
            "3 new papers from 2 follows".to_string()
        )]
    );
    // The same run announced again would carry the same key and make nothing.
    let again = super::schedule::tick(&w.cx(&t, "2026-12-10T08:10:30Z"))
        .await
        .unwrap();
    assert_eq!(again, Tick::Idle);
    assert_eq!(notes(&w.db).len(), 1);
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
            retry_after: Some(10 * 3600),
            daily: self.daily,
        })
    }
}

#[tokio::test]
async fn when_the_allowance_is_used_up_the_run_stops_once_and_resumes_after_the_reset() {
    let w = world();
    w.follow(FollowKind::Author, "Rina", Some("A9000000001"), None);
    w.follow(FollowKind::Topic, "Sleep", Some("T9000000002"), None);
    w.switch(true);
    let limited = Limited {
        daily: true,
        asked: Mutex::new(0),
    };
    let Tick::Ran(first) = schedule::tick(&w.cx(&limited, "2026-12-10T22:00:00Z"))
        .await
        .unwrap()
    else {
        panic!("due");
    };
    assert_eq!(first.stopped, Some(Stop::AllowanceUsed));
    assert_eq!(
        *limited.asked.lock().unwrap(),
        1,
        "the second follow was not asked, and nothing was retried"
    );
    // Later the same day: held, nothing asked.
    assert_eq!(
        schedule::tick(&w.cx(&limited, "2026-12-10T23:30:00Z"))
            .await
            .unwrap(),
        Tick::Idle
    );
    assert_eq!(*limited.asked.lock().unwrap(), 1);
    // After the reset the checks go ahead again.
    let t = MockTransport::new();
    t.register_fixture("works?", 200, page(vec![paper(9_000_000_001, None)]))
        .await;
    let Tick::Ran(next) = schedule::tick(&w.cx(&t, "2026-12-11T09:00:00Z"))
        .await
        .unwrap()
    else {
        panic!("due after the reset");
    };
    assert!(next.checked >= 1 && next.stopped.is_none());
}

#[tokio::test]
async fn offline_nothing_is_lost_and_a_failed_follow_waits_six_hours() {
    let w = world();
    let f = w.follow(FollowKind::Author, "Rina", Some("A9000000001"), None);
    w.switch(true);
    let t = MockTransport::new();
    t.go_offline();
    let Tick::Ran(run) = schedule::tick(&w.cx(&t, "2026-12-10T08:10:00Z"))
        .await
        .unwrap()
    else {
        panic!("due");
    };
    assert_eq!(run.stopped, Some(Stop::Offline));
    assert_eq!(
        store::get(&w.db, &f.id).unwrap().last_error_kind.as_deref(),
        Some("offline")
    );
    assert_eq!(
        schedule::tick(&w.cx(&t, "2026-12-10T10:00:00Z"))
            .await
            .unwrap(),
        Tick::Idle
    );
    assert_eq!(requests(&t), 1);
    let online = MockTransport::new();
    online.register_fixture("works?", 200, page(vec![])).await;
    assert!(matches!(
        schedule::tick(&w.cx(&online, "2026-12-10T14:30:00Z"))
            .await
            .unwrap(),
        Tick::Ran(_)
    ));
    assert!(store::get(&w.db, &f.id).unwrap().last_error_kind.is_none());
}

#[tokio::test]
async fn check_now_runs_for_one_follow_whatever_the_switch_and_the_schedule_say() {
    let w = world();
    let a = w.follow(FollowKind::Author, "Rina", Some("A9000000001"), None);
    w.follow(FollowKind::Topic, "Sleep", Some("T9000000002"), None);
    w.switch(false);
    let t = MockTransport::new();
    t.register_fixture("works?", 200, page(vec![paper(9_000_000_001, None)]))
        .await;
    let summary = schedule::check_now(&w.cx(&t, "2026-12-10T08:01:00Z"), &w.workspace, Some(&a.id))
        .await
        .unwrap();
    assert_eq!((summary.checked, summary.new_papers), (1, 1));
    assert_eq!(requests(&t), 1);
    let all = schedule::check_now(&w.cx(&t, "2026-12-10T08:02:00Z"), &w.workspace, None)
        .await
        .unwrap();
    assert_eq!(all.checked, 2);
}

#[tokio::test]
async fn a_search_follow_sends_the_words_and_the_filters_and_never_an_email() {
    let w = world();
    let settings = ResolverSettings {
        contact_email: "reader@example.org".into(),
        ..ResolverSettings::default()
    };
    store::create(
        &w.db,
        &NewFollow {
            workspace_id: w.workspace.clone(),
            kind: FollowKind::Search,
            label: "Sleep".into(),
            openalex_id: None,
            query_text: Some("sleep & school".into()),
            filters: Filters {
                year_from: Some(2024),
                year_to: Some(2026),
                work_type: Some("article".into()),
            },
        },
    )
    .unwrap();
    w.switch(true);
    let t = MockTransport::new();
    t.register_fixture("works?", 200, page(vec![])).await;
    let cx = Context {
        settings: &settings,
        ..w.cx(&t, "2026-12-10T08:10:00Z")
    };
    schedule::tick(&cx).await.unwrap();
    let url = t.requests()[0].url.clone();
    assert!(url.contains("search=sleep+%26+school"), "{url}");
    assert!(
        url.contains("from_publication_date:2025-12-10")
            || url.contains("from_publication_date:2025"),
        "{url}"
    );
    assert!(
        url.contains("to_publication_date:2026-12-31") && url.contains("type:article"),
        "{url}"
    );
    assert!(!url.contains("reader") && !url.contains("mailto"));
}

// ---- the feed ----

#[tokio::test]
async fn deleting_a_follow_removes_its_unread_items_and_keeps_the_saved_ones() {
    let w = world();
    let f = w.follow(FollowKind::Topic, "Sleep", Some("T9000000002"), None);
    w.switch(true);
    let t = MockTransport::new();
    t.register_fixture(
        "works?",
        200,
        page((0..4).map(|i| paper(9_200_000_000 + i, None)).collect()),
    )
    .await;
    schedule::tick(&w.cx(&t, "2026-12-10T08:10:00Z"))
        .await
        .unwrap();
    let items = store::feed(&w.db, &w.workspace, &FeedFilter::default()).unwrap();
    store::set_state(&w.db, &items[0].id, FeedState::Saved).unwrap();
    store::set_state(&w.db, &items[1].id, FeedState::Seen).unwrap();
    let removed = store::delete(&w.db, &f.id).unwrap();
    assert_eq!(removed, 3, "two new and one seen go; the saved one stays");
    let left = store::feed(&w.db, &w.workspace, &FeedFilter::default()).unwrap();
    assert_eq!(left.len(), 1);
    assert_eq!(left[0].state, FeedState::Saved);
    assert_eq!(left[0].follow_label, "A follow you deleted");
    assert!(store::list(&w.db, &w.workspace).unwrap().is_empty());
}

#[test]
fn the_feed_filters_by_follow_and_state_and_marks_everything_seen() {
    let w = world();
    let a = w.follow(FollowKind::Topic, "Sleep", Some("T9000000002"), None);
    let b = w.follow(FollowKind::Author, "Rina", Some("A9000000001"), None);
    let items = |work: u64| super::store::NewItem {
        work: crate::discovery::parse_work(&paper(work, None)).unwrap(),
        abstract_snippet: None,
    };
    store::add_items(
        &w.db,
        &a,
        &[items(9_300_000_001), items(9_300_000_002)],
        "2026-12-10T09:00:00Z",
    )
    .unwrap();
    store::add_items(&w.db, &b, &[items(9_300_000_003)], "2026-12-10T10:00:00Z").unwrap();
    let all = store::feed(&w.db, &w.workspace, &FeedFilter::default()).unwrap();
    assert_eq!(all.len(), 3);
    assert_eq!(all[0].follow_label, "Rina", "newest first");
    let only_a = store::feed(
        &w.db,
        &w.workspace,
        &FeedFilter {
            follow_id: Some(a.id.clone()),
            state: None,
        },
    )
    .unwrap();
    assert_eq!(only_a.len(), 2);
    assert_eq!(store::mark_all_seen(&w.db, &w.workspace).unwrap(), 3);
    assert_eq!(store::new_count(&w.db, &w.workspace).unwrap(), 0);
    let seen = store::feed(
        &w.db,
        &w.workspace,
        &FeedFilter {
            follow_id: None,
            state: Some(FeedState::Seen),
        },
    )
    .unwrap();
    assert_eq!(seen.len(), 3);
    store::record_attempt(
        &w.db,
        &a.id,
        "2026-12-10T11:00:00Z",
        &Outcome::Checked { found: 2 },
    )
    .unwrap();
    assert_eq!(store::get(&w.db, &a.id).unwrap().last_result_count, Some(2));
}

// ---- keeping follows across computers ----

#[test]
fn follows_survive_an_export_and_an_import_and_importing_twice_adds_nothing() {
    let w = world();
    w.follow(FollowKind::Author, "Rina", Some("A9000000001"), None);
    let topic = w.follow(FollowKind::Topic, "Sleep", Some("T9000000002"), None);
    store::set_enabled(&w.db, &topic.id, false).unwrap();
    w.follow(
        FollowKind::Search,
        "Sleep and school",
        None,
        Some("sleep and school"),
    );
    let file = io::export(&store::list(&w.db, &w.workspace).unwrap());
    assert!(
        !file.contains("lastChecked") && !file.contains("feed"),
        "only what is followed"
    );

    let other = world();
    let result = io::import(&other.db, &other.workspace, &file).unwrap();
    assert_eq!(
        (result.added, result.already_followed, result.skipped),
        (3, 0, 0)
    );
    let restored = store::list(&other.db, &other.workspace).unwrap();
    assert_eq!(restored.len(), 3);
    assert!(
        !restored
            .iter()
            .find(|f| f.label == "Sleep")
            .unwrap()
            .enabled,
        "a paused follow stays paused"
    );
    let again = io::import(&other.db, &other.workspace, &file).unwrap();
    assert_eq!((again.added, again.already_followed), (0, 3));
}

#[test]
fn a_file_that_is_not_a_list_of_follows_is_refused() {
    let w = world();
    for bad in [
        "not json",
        r#"{"format":"something-else","version":1,"follows":[]}"#,
        r#"{"format":"notebarn-follows","version":9,"follows":[]}"#,
    ] {
        assert_eq!(
            io::import(&w.db, &w.workspace, bad).unwrap_err(),
            FollowError::BadFile,
            "{bad}"
        );
    }
    let one_bad = r#"{"format":"notebarn-follows","version":1,"follows":[{"kind":"author","label":"No id"},{"kind":"search","label":"Fine","queryText":"sleep"}]}"#;
    let result = io::import(&w.db, &w.workspace, one_bad).unwrap();
    assert_eq!((result.added, result.skipped), (1, 1));
}

// ---- what the person is told ----

#[test]
fn the_no_email_sentence_says_what_the_prompt_requires() {
    let s = super::NO_EMAIL_SENTENCE;
    assert!(s.starts_with("Notebarn checks your follows only while it is open and sends no email."));
    assert!(s.contains("An email digest would need a copy of what you follow on a server, and Notebarn keeps none."));
}

#[test]
fn announcing_the_same_run_twice_makes_one_notification() {
    let w = world();
    schedule::notify(&w.db, &w.workspace, 1, 1, "2026-12-10T08:10:00Z").unwrap();
    schedule::notify(&w.db, &w.workspace, 1, 1, "2026-12-10T08:10:00Z").unwrap();
    let rows: i64 =
        w.db.with_reader(|c| {
            Ok(c.query_row(
                "SELECT count(*) FROM app_notification WHERE kind = 'follow_feed'",
                [],
                |r| r.get(0),
            )?)
        })
        .unwrap();
    assert_eq!(rows, 1);
    let body: String = w
        .db
        .with_reader(|c| Ok(c.query_row("SELECT body FROM app_notification", [], |r| r.get(0))?))
        .unwrap();
    assert_eq!(body, "1 new paper from 1 follow", "one is singular");
    // A later run is a different announcement.
    schedule::notify(&w.db, &w.workspace, 2, 1, "2026-12-11T08:10:00Z").unwrap();
    let rows: i64 =
        w.db.with_reader(|c| {
            Ok(c.query_row("SELECT count(*) FROM app_notification", [], |r| r.get(0))?)
        })
        .unwrap();
    assert_eq!(rows, 2);
}

#[test]
fn a_file_over_a_megabyte_is_refused_before_it_is_read() {
    let w = world();
    let big = format!(
        r#"{{"format":"notebarn-follows","version":1,"follows":[],"padding":"{}"}}"#,
        "x".repeat(1_100_000)
    );
    assert_eq!(
        io::import(&w.db, &w.workspace, &big).unwrap_err(),
        FollowError::BadFile
    );
}
