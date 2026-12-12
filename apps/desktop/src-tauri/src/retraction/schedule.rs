// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! "Check for retractions while Notebarn is open": the timer that refreshes the list and matches
//! it against the library.
//!
//! It is off until the person turns it on. It runs only while the app is open, at most once per
//! chosen interval, a few minutes after the app starts so start-up is never slowed, never while
//! background work is paused, never offline or without a downloaded list, and after a failure it
//! asks again no sooner than six hours later. With the switch off it makes no request at all.
//!
//! The clock is passed in, so the whole schedule is tested on a fake one.

use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::alerts::{self, RunSummary};
use super::download::{self, DownloadError, ListSource, RefreshError, Refreshed};
use super::list_file::{self, ListReader};
use crate::db::{settings, Db};
use crate::error::AppError;

const STATE_KEY: &str = "retraction.schedule";

/// How long after the app starts before the first scheduled check may run.
pub const START_DELAY_MINUTES: i64 = 5;

/// The least time between two requests while the last one failed.
pub const BACKOFF_HOURS: i64 = 6;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(rename = "RetractionInterval")]
pub enum Interval {
    #[default]
    Off,
    Daily,
    Weekly,
}

impl Interval {
    fn length(self) -> Option<Duration> {
        match self {
            Self::Off => None,
            Self::Daily => Some(Duration::days(1)),
            Self::Weekly => Some(Duration::weeks(1)),
        }
    }
}

/// What is saved about the schedule.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(rename = "RetractionSchedule")]
pub struct State {
    pub interval: Interval,
    /// The one-time offer was shown (and answered either way).
    pub offered: bool,
    /// Show an operating-system notification when a check finds a new notice. Off until chosen.
    pub system_notifications: bool,
    #[ts(optional)]
    pub last_checked_at: Option<String>,
    #[ts(optional)]
    pub last_attempt_at: Option<String>,
    pub failures: u32,
    /// A sentence saying why the last attempt failed, or empty.
    #[ts(optional)]
    pub last_error: Option<String>,
}

pub fn load(db: &Db) -> Result<State, AppError> {
    Ok(settings::get_global_json(db, STATE_KEY)?.unwrap_or_default())
}

pub fn save(db: &Db, state: &State) -> Result<(), AppError> {
    settings::set_global_json(db, STATE_KEY, state)
}

fn parse(time: &Option<String>) -> Option<DateTime<Utc>> {
    time.as_deref()
        .and_then(|t| DateTime::parse_from_rfc3339(t).ok())
        .map(|t| t.with_timezone(&Utc))
}

/// Development builds only: this many minutes (2 to 60) stand in for the interval and the start
/// delay, so the schedule can be watched in the real app. A release build never reads it.
pub const DEV_MINUTES_VARIABLE: &str = "NOTEBARN_DEV_RETRACTION_MINUTES";

fn development_minutes(value: Option<&str>) -> Option<i64> {
    if !cfg!(debug_assertions) {
        return None;
    }
    value?
        .trim()
        .parse()
        .ok()
        .filter(|minutes| (2..=60).contains(minutes))
}

/// When the next check may run, or `None` when none will (off, or no list yet).
pub fn next_check(
    state: &State,
    list_downloaded: bool,
    started_at: DateTime<Utc>,
) -> Option<DateTime<Utc>> {
    let short = std::env::var(DEV_MINUTES_VARIABLE).ok();
    next_check_after(
        state,
        list_downloaded,
        started_at,
        development_minutes(short.as_deref()),
    )
}

fn next_check_after(
    state: &State,
    list_downloaded: bool,
    started_at: DateTime<Utc>,
    short: Option<i64>,
) -> Option<DateTime<Utc>> {
    // Off stays off, whatever the development value says.
    let chosen = state.interval.length()?;
    if !list_downloaded {
        return None;
    }
    let every = short.map_or(chosen, Duration::minutes);
    let start = started_at + Duration::minutes(short.unwrap_or(START_DELAY_MINUTES));
    let by_interval = parse(&state.last_checked_at).map_or(start, |last| last + every);
    let mut at = by_interval.max(start);
    if state.failures > 0 {
        if let Some(attempt) = parse(&state.last_attempt_at) {
            at = at.max(attempt + Duration::hours(BACKOFF_HOURS));
        }
    }
    Some(at)
}

/// What a tick did.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Tick {
    /// Nothing was asked: off, paused, no list, not due, or too soon after a failure.
    Idle,
    /// The list was refreshed (or confirmed unchanged) and matched.
    Checked { summary: RunSummary, updated: bool },
    /// The attempt failed; the old list is kept.
    Failed,
}

pub struct Context<'a> {
    pub db: &'a Db,
    pub source: &'a dyn ListSource,
    pub library_dir: &'a std::path::Path,
    pub now: DateTime<Utc>,
    pub started_at: DateTime<Utc>,
    /// "Pause background work" is on.
    pub paused: bool,
    pub min_rows: usize,
}

/// One look at the clock. Makes a request only when a check is due.
pub async fn tick(cx: &Context<'_>) -> Result<Tick, AppError> {
    let mut state = load(cx.db)?;
    if state.interval == Interval::Off || cx.paused {
        return Ok(Tick::Idle);
    }
    let path = list_file::list_path(cx.library_dir);
    let list_present = ListReader::open(&path).is_some();
    match next_check(&state, list_present, cx.started_at) {
        Some(at) if cx.now >= at => {}
        _ => return Ok(Tick::Idle),
    }
    run(cx, &mut state, &path, false).await
}

/// Refreshes the list and matches it now, whatever the schedule says. Used by the person's own
/// "Download" and "Check now" buttons, and by [`tick`] when a check is due.
pub async fn run(
    cx: &Context<'_>,
    state: &mut State,
    path: &std::path::Path,
    force: bool,
) -> Result<Tick, AppError> {
    let now_text = cx.now.to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
    let outcome = download::refresh(cx.source, path, &now_text, force, cx.min_rows).await;
    state.last_attempt_at = Some(now_text.clone());
    let updated = match outcome {
        Ok(Refreshed::Updated(_)) => true,
        Ok(Refreshed::NotModified) => false,
        Err(e) => {
            state.failures = state.failures.saturating_add(1);
            state.last_error = Some(match &e {
                RefreshError::Download(DownloadError::Unreachable) => {
                    "Notebarn could not reach the list. It will try again later.".to_string()
                }
                other => other.to_string(),
            });
            save(cx.db, state)?;
            return Ok(Tick::Failed);
        }
    };
    state.failures = 0;
    state.last_error = None;
    state.last_checked_at = Some(now_text.clone());
    save(cx.db, state)?;
    let summary = match_now(cx.db, path, &now_text)?;
    Ok(Tick::Checked { summary, updated })
}

/// Matches the library against the list on this computer. No request is made.
pub fn match_now(
    db: &Db,
    path: &std::path::Path,
    checked_at: &str,
) -> Result<RunSummary, AppError> {
    let Some(list) = ListReader::open(path) else {
        return Ok(RunSummary::default());
    };
    let dataset_date = list
        .info()
        .map(|i| i.downloaded_at.chars().take(10).collect::<String>())
        .unwrap_or_else(|| checked_at.chars().take(10).collect());
    alerts::match_library(db, &list, &dataset_date)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::workspaces::create_workspace;
    use crate::db::{references::create_item, DbPaths};
    use crate::models::{CreateItemInput, CreateWorkspaceInput};
    use crate::retraction::download::test_support::FakeSource;
    use crate::retraction::list_file::test_support::HEADER;

    fn at(text: &str) -> DateTime<Utc> {
        DateTime::parse_from_rfc3339(text)
            .unwrap()
            .with_timezone(&Utc)
    }

    #[test]
    fn a_development_build_can_shorten_the_interval_and_off_stays_off() {
        let started = at("2026-12-09T10:00:00Z");
        let mut state = State {
            interval: Interval::Weekly,
            ..State::default()
        };
        let next = |state: &State| next_check_after(state, true, started, Some(2));
        assert_eq!(next(&state), Some(at("2026-12-09T10:02:00Z")));
        state.last_checked_at = Some("2026-12-09T10:10:00Z".into());
        assert_eq!(next(&state), Some(at("2026-12-09T10:12:00Z")));
        state.interval = Interval::Off;
        assert_eq!(next(&state), None);

        assert_eq!(development_minutes(Some(" 2 ")), Some(2));
        for refused in [
            None,
            Some(""),
            Some("0"),
            Some("1"),
            Some("61"),
            Some("soon"),
        ] {
            assert_eq!(development_minutes(refused), None, "{refused:?}");
        }
    }

    fn csv(rows: &[(&str, &str)]) -> String {
        let mut text = format!("{HEADER}\n");
        for (i, (doi, nature)) in rows.iter().enumerate() {
            text.push_str(&format!(
                "{i},T,,,,,,,,,2/3/2024 0:00,10.9/n{i},0,1/1/2020 0:00,{doi},0,{nature},Error in Data;,No,,\n"
            ));
        }
        text
    }

    struct World {
        _tmp: tempfile::TempDir,
        db: Db,
        workspace: String,
        library: std::path::PathBuf,
    }

    fn world() -> World {
        let tmp = tempfile::tempdir().unwrap();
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
        let library = db.paths().library_dir.clone();
        World {
            _tmp: tmp,
            db,
            workspace: ws.id,
            library,
        }
    }

    fn add_reference(w: &World, title: &str, doi: &str) -> String {
        create_item(
            &w.db,
            CreateItemInput {
                workspace_id: w.workspace.clone(),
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
                doi: Some(doi.into()),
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

    fn cx<'a>(w: &'a World, source: &'a dyn ListSource, now: &str, paused: bool) -> Context<'a> {
        Context {
            db: &w.db,
            source,
            library_dir: &w.library,
            now: at(now),
            started_at: at("2026-12-04T09:00:00Z"),
            paused,
            min_rows: 1,
        }
    }

    fn alert_states(w: &World) -> Vec<(String, String)> {
        w.db.with_reader(|c| {
            let mut s =
                c.prepare("SELECT nature, state FROM retraction_alert ORDER BY nature, state")?;
            let rows = s.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
            Ok(rows.collect::<Result<Vec<_>, _>>()?)
        })
        .unwrap()
    }

    fn notification_count(w: &World) -> i64 {
        w.db.with_reader(|c| {
            Ok(c.query_row("SELECT count(*) FROM app_notification", [], |r| r.get(0))?)
        })
        .unwrap()
    }

    #[tokio::test]
    async fn with_the_schedule_off_nothing_is_asked_even_after_a_week_a_month_a_year() {
        let w = world();
        add_reference(&w, "A paper", "10.1000/a");
        let source = FakeSource::serving(&csv(&[("10.1000/a", "Retraction")]));
        for now in [
            "2026-12-11T09:00:00Z",
            "2027-01-04T09:00:00Z",
            "2027-12-04T09:00:00Z",
        ] {
            assert_eq!(
                tick(&cx(&w, &source, now, false)).await.unwrap(),
                Tick::Idle
            );
        }
        assert_eq!(source.requests(), 0);
        assert!(alert_states(&w).is_empty());
    }

    #[tokio::test]
    async fn a_retraction_that_appears_in_the_list_gives_an_alert_and_a_notification_within_the_interval(
    ) {
        let w = world();
        add_reference(&w, "A paper that will be retracted", "10.1000/a");
        // The person downloaded a list on day 0 that does not hold the paper.
        let old = FakeSource::serving(&csv(&[("10.5555/other", "Retraction")]));
        let mut state = State {
            interval: Interval::Weekly,
            ..State::default()
        };
        let path = list_file::list_path(&w.library);
        run(
            &cx(&w, &old, "2026-12-04T09:00:00Z", false),
            &mut state,
            &path,
            false,
        )
        .await
        .unwrap();
        assert!(alert_states(&w).is_empty());
        // A week later the list on the server holds it.
        let mut new = FakeSource::serving(&csv(&[
            ("10.5555/other", "Retraction"),
            ("10.1000/A", "Retraction"),
        ]));
        new.etag = Some("\"v2\"".into());
        // Not due before the interval.
        assert_eq!(
            tick(&cx(&w, &new, "2026-12-10T09:00:00Z", false))
                .await
                .unwrap(),
            Tick::Idle
        );
        assert_eq!(new.requests(), 0);
        // Due one interval after the last check.
        let done = tick(&cx(&w, &new, "2026-12-11T09:00:01Z", false))
            .await
            .unwrap();
        assert!(
            matches!(done, Tick::Checked { updated: true, summary } if summary.new_alerts == 1)
        );
        assert_eq!(
            alert_states(&w),
            [("retraction".to_string(), "new".to_string())]
        );
        assert_eq!(notification_count(&w), 1);
        let (title, body, severity): (String, String, String) =
            w.db.with_reader(|c| {
                Ok(c.query_row(
                    "SELECT title, body, severity FROM app_notification",
                    [],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )?)
            })
            .unwrap();
        assert!(title.contains("A paper that will be retracted"));
        assert_eq!(
            body,
            "Retraction Watch lists this paper as retracted. Check the notice."
        );
        assert_eq!(severity, "warning");
    }

    #[tokio::test]
    async fn running_twice_gives_one_alert_and_one_notification() {
        let w = world();
        add_reference(&w, "Twice", "10.1000/a");
        let source = FakeSource::serving(&csv(&[("10.1000/a", "Retraction")]));
        let path = list_file::list_path(&w.library);
        let mut state = State::default();
        for now in ["2026-12-04T10:00:00Z", "2026-12-04T11:00:00Z"] {
            run(&cx(&w, &source, now, false), &mut state, &path, true)
                .await
                .unwrap();
        }
        assert_eq!(alert_states(&w).len(), 1);
        assert_eq!(notification_count(&w), 1);
    }

    #[tokio::test]
    async fn the_first_run_alerts_every_match_and_groups_the_notification_above_five_papers() {
        let w = world();
        let rows: Vec<(String, &str)> = (0..7)
            .map(|i| (format!("10.1000/p{i}"), "Retraction"))
            .collect();
        for (i, (doi, _)) in rows.iter().enumerate() {
            add_reference(&w, &format!("Paper {i}"), doi);
        }
        let borrowed: Vec<(&str, &str)> = rows.iter().map(|(d, n)| (d.as_str(), *n)).collect();
        let source = FakeSource::serving(&csv(&borrowed));
        let path = list_file::list_path(&w.library);
        let mut state = State::default();
        let done = run(
            &cx(&w, &source, "2026-12-04T10:00:00Z", false),
            &mut state,
            &path,
            true,
        )
        .await
        .unwrap();
        assert!(
            matches!(done, Tick::Checked { summary, .. } if summary.new_alerts == 7 && summary.notifications == 1)
        );
        let title: String =
            w.db.with_reader(|c| {
                Ok(c.query_row("SELECT title FROM app_notification", [], |r| r.get(0))?)
            })
            .unwrap();
        assert_eq!(title, "7 papers in your library have retraction notices");
    }

    #[tokio::test]
    async fn pausing_background_work_and_having_no_list_both_ask_nobody() {
        let w = world();
        let source = FakeSource::serving(&csv(&[("10.1000/a", "Retraction")]));
        save(
            &w.db,
            &State {
                interval: Interval::Daily,
                ..State::default()
            },
        )
        .unwrap();
        // No list was ever downloaded.
        assert_eq!(
            tick(&cx(&w, &source, "2026-12-20T09:00:00Z", false))
                .await
                .unwrap(),
            Tick::Idle
        );
        // A list exists but background work is paused.
        let path = list_file::list_path(&w.library);
        let mut state = load(&w.db).unwrap();
        run(
            &cx(&w, &source, "2026-12-04T09:00:00Z", false),
            &mut state,
            &path,
            true,
        )
        .await
        .unwrap();
        let before = source.requests();
        assert_eq!(
            tick(&cx(&w, &source, "2026-12-20T09:00:00Z", true))
                .await
                .unwrap(),
            Tick::Idle
        );
        assert_eq!(source.requests(), before);
    }

    #[tokio::test]
    async fn nothing_runs_in_the_first_minutes_after_start() {
        let w = world();
        let source = FakeSource::serving(&csv(&[("10.1000/a", "Retraction")]));
        let path = list_file::list_path(&w.library);
        let mut state = State {
            interval: Interval::Daily,
            ..State::default()
        };
        run(
            &cx(&w, &source, "2026-11-01T09:00:00Z", false),
            &mut state,
            &path,
            true,
        )
        .await
        .unwrap();
        let before = source.requests();
        assert_eq!(
            tick(&cx(&w, &source, "2026-12-04T09:04:00Z", false))
                .await
                .unwrap(),
            Tick::Idle
        );
        assert_eq!(source.requests(), before);
        assert!(matches!(
            tick(&cx(&w, &source, "2026-12-04T09:05:01Z", false))
                .await
                .unwrap(),
            Tick::Checked { .. }
        ));
    }

    #[tokio::test]
    async fn a_failure_keeps_the_old_list_and_waits_six_hours_before_the_next_request() {
        let w = world();
        let good = FakeSource::serving(&csv(&[("10.1000/a", "Retraction")]));
        let path = list_file::list_path(&w.library);
        let mut state = State {
            interval: Interval::Daily,
            ..State::default()
        };
        run(
            &cx(&w, &good, "2026-12-01T09:00:00Z", false),
            &mut state,
            &path,
            true,
        )
        .await
        .unwrap();
        save(&w.db, &state).unwrap();
        let before = std::fs::read(&path).unwrap();
        let down = FakeSource::failing(DownloadError::Unreachable);
        assert_eq!(
            tick(&cx(&w, &down, "2026-12-04T09:10:00Z", false))
                .await
                .unwrap(),
            Tick::Failed
        );
        assert_eq!(down.requests(), 1);
        assert_eq!(std::fs::read(&path).unwrap(), before);
        // Five hours later: still waiting. Six hours later: tries once more.
        assert_eq!(
            tick(&cx(&w, &down, "2026-12-04T14:00:00Z", false))
                .await
                .unwrap(),
            Tick::Idle
        );
        assert_eq!(down.requests(), 1);
        assert_eq!(
            tick(&cx(&w, &down, "2026-12-04T15:11:00Z", false))
                .await
                .unwrap(),
            Tick::Failed
        );
        assert_eq!(down.requests(), 2);
        let state = load(&w.db).unwrap();
        assert_eq!(state.failures, 2);
        assert!(state.last_error.unwrap().contains("could not reach"));
    }

    #[tokio::test]
    async fn a_reinstatement_resolves_an_earlier_retraction_and_a_dismissed_alert_stays_dismissed()
    {
        let w = world();
        let reference = add_reference(&w, "Reinstated", "10.1000/a");
        let path = list_file::list_path(&w.library);
        let mut state = State::default();
        let retracted = FakeSource::serving(&csv(&[("10.1000/a", "Retraction")]));
        run(
            &cx(&w, &retracted, "2026-12-04T10:00:00Z", false),
            &mut state,
            &path,
            true,
        )
        .await
        .unwrap();
        let alert: String = w
            .db
            .with_reader(|c| Ok(c.query_row("SELECT id FROM retraction_alert", [], |r| r.get(0))?))
            .unwrap();
        w.db.with_writer(|c| alerts::dismiss(c, &alert, "i_checked_it", None))
            .unwrap();
        // The same list again: the alert stays dismissed and no notification is added.
        run(
            &cx(&w, &retracted, "2026-12-05T10:00:00Z", false),
            &mut state,
            &path,
            true,
        )
        .await
        .unwrap();
        assert_eq!(
            alert_states(&w),
            [("retraction".to_string(), "dismissed".to_string())]
        );
        assert_eq!(notification_count(&w), 1);
        // A correction is a new notice for the same paper: it returns as a new alert.
        let corrected = FakeSource::serving(&csv(&[
            ("10.1000/a", "Retraction"),
            ("10.1000/a", "Correction"),
        ]));
        run(
            &cx(&w, &corrected, "2026-12-06T10:00:00Z", false),
            &mut state,
            &path,
            true,
        )
        .await
        .unwrap();
        assert_eq!(
            alert_states(&w),
            [
                ("correction".to_string(), "new".to_string()),
                ("retraction".to_string(), "dismissed".to_string())
            ]
        );
        // The paper is reinstated: the open alert and the dismissed one are resolved or kept as history.
        let reinstated = FakeSource::serving(&csv(&[
            ("10.1000/a", "Retraction"),
            ("10.1000/a", "Correction"),
            ("10.1000/a", "Reinstatement"),
        ]));
        run(
            &cx(&w, &reinstated, "2026-12-07T10:00:00Z", false),
            &mut state,
            &path,
            true,
        )
        .await
        .unwrap();
        let open =
            w.db.with_reader(|c| alerts::open_notices(c, &w.workspace))
                .unwrap();
        assert_eq!(
            open.get(&reference),
            Some(&super::super::notice::Nature::Correction)
        );
        let states = alert_states(&w);
        assert!(states.contains(&("reinstatement".to_string(), "resolved".to_string())));
        assert!(
            states.contains(&("correction".to_string(), "new".to_string())),
            "a correction is not undone by a reinstatement: {states:?}"
        );
    }
}
