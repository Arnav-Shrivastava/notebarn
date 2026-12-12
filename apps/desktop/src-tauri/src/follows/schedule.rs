// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! "Check my follows while Notebarn is open": the timer and the person's own "Check now".
//!
//! It is off until the person turns it on (offered once, in the first follow dialog). With it off,
//! an open app makes no request at all, however long it stays open. With it on, each follow is
//! checked at most once per its interval (a day at least), a few minutes after the app starts so
//! start-up is never slowed, spread by a small fixed offset per follow so many follows never burst,
//! never while background work is paused, never in a loop after a failure (a failed follow waits six
//! hours) and not at all for the rest of a day on which OpenAlex said the free allowance is used up.
//!
//! The clock is passed in, so the whole schedule is tested on a fake one.

use std::collections::HashMap;

use chrono::{DateTime, Duration, SecondsFormat, Utc};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use ts_rs::TS;

use super::check::{self, Found};
use super::store::{self, Outcome};
use super::types::{Follow, FollowError};
use crate::db::{settings, Db};
use crate::discovery::library::LibraryIndex;
use crate::discovery::{Discovery, DiscoveryError};
use crate::notifications::store::{self as notifications, Kind, NewNotification, Severity};
use crate::resolvers::openalex_budget;
use crate::resolvers::transport::Transport;
use crate::resolvers::types::ResolverSettings;

const STATE_KEY: &str = "follows.schedule";

/// How long after the app starts before the first scheduled check may run.
pub const START_DELAY_MINUTES: i64 = 5;

/// How long a follow waits after a failed check.
pub const BACKOFF_HOURS: i64 = 6;

/// The largest offset added to a follow's due time, in minutes. It is the same for the same
/// follow every time, so the schedule is predictable and a test can state it.
pub const JITTER_MINUTES: u64 = 120;

/// At most this many follows are checked in one look at the clock.
pub const MAX_PER_TICK: usize = 10;

/// What is saved about the schedule.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(rename = "FollowSchedule")]
pub struct State {
    /// "Check my follows while Notebarn is open".
    pub enabled: bool,
    /// The one-time offer in the first follow dialog was answered, either way.
    pub offered: bool,
    /// Show an operating-system notification when a check finds new papers. Off until chosen.
    pub system_notifications: bool,
    /// Nothing is asked before this time: OpenAlex said the day's allowance is used up.
    #[ts(optional)]
    pub hold_until: Option<String>,
}

pub fn load(db: &Db) -> Result<State, FollowError> {
    Ok(settings::get_global_json(db, STATE_KEY)?.unwrap_or_default())
}

pub fn save(db: &Db, state: &State) -> Result<(), FollowError> {
    Ok(settings::set_global_json(db, STATE_KEY, state)?)
}

fn parse(time: &Option<String>) -> Option<DateTime<Utc>> {
    time.as_deref()
        .and_then(|t| DateTime::parse_from_rfc3339(t).ok())
        .map(|t| t.with_timezone(&Utc))
}

fn stamp(now: DateTime<Utc>) -> String {
    now.to_rfc3339_opts(SecondsFormat::Secs, true)
}

/// Development builds only: this many minutes (2 to 60) stand in for the interval, the start delay
/// and the backoff, so the schedule can be watched in the real app. A release build never reads it.
pub const DEV_MINUTES_VARIABLE: &str = "NOTEBARN_DEV_FOLLOW_MINUTES";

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

/// The same small offset for the same follow, from its id.
pub fn jitter(follow_id: &str, short: Option<i64>) -> Duration {
    let digest = Sha256::digest(follow_id.as_bytes());
    let value = u64::from(digest[0]) << 8 | u64::from(digest[1]);
    match short {
        Some(_) => Duration::seconds(i64::try_from(value % 60).unwrap_or(0)),
        None => Duration::minutes(i64::try_from(value % (JITTER_MINUTES + 1)).unwrap_or(0)),
    }
}

/// When a follow may next be checked by the timer.
pub fn due_at(follow: &Follow, started_at: DateTime<Utc>, short: Option<i64>) -> DateTime<Utc> {
    let delay = Duration::minutes(short.unwrap_or(START_DELAY_MINUTES));
    let start = started_at + delay;
    let interval = short.map_or_else(
        || {
            Duration::hours(i64::from(
                follow.interval_hours.max(super::MIN_INTERVAL_HOURS),
            ))
        },
        Duration::minutes,
    );
    let mut at = match parse(&follow.last_checked_at) {
        // A follow never checked is due as soon as the app has settled: its baseline.
        None => start,
        Some(last) => (last + interval + jitter(&follow.id, short)).max(start),
    };
    if follow.last_error_kind.is_some() {
        if let Some(attempt) = parse(&follow.last_attempt_at) {
            let wait = short.map_or_else(|| Duration::hours(BACKOFF_HOURS), Duration::minutes);
            at = at.max(attempt + wait);
        }
    }
    at
}

/// Why a run ended before every follow was checked.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(rename = "FollowRunStop")]
pub enum Stop {
    /// OpenAlex said the day's free allowance is used up.
    AllowanceUsed,
    /// The computer could not reach OpenAlex.
    Offline,
    /// OpenAlex asked Notebarn to slow down.
    SlowDown,
}

/// What a run of checks did.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "FollowRunSummary")]
pub struct RunSummary {
    pub checked: u32,
    pub new_papers: u32,
    pub follows_with_new: u32,
    /// For a first check: how many papers from the last year it found, by follow id.
    pub baselines: HashMap<String, u32>,
    #[ts(optional)]
    pub stopped: Option<Stop>,
}

pub struct Context<'a> {
    pub db: &'a Db,
    pub transport: &'a dyn Transport,
    pub settings: &'a ResolverSettings,
    pub now: DateTime<Utc>,
    pub started_at: DateTime<Utc>,
    /// "Pause background work" is on.
    pub paused: bool,
}

/// What a look at the clock did.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Tick {
    /// Nothing was asked: off, paused, too soon after start, held for the day, or nothing is due.
    Idle,
    Ran(RunSummary),
}

fn enabled_follows(db: &Db) -> Result<Vec<Follow>, FollowError> {
    let workspaces: Vec<String> = db.with_reader(|conn| {
        let mut statement =
            conn.prepare("SELECT DISTINCT workspace_id FROM follow WHERE deleted_at IS NULL")?;
        let rows = statement.query_map([], |r| r.get::<_, String>(0))?;
        Ok(rows.collect::<Result<_, _>>()?)
    })?;
    let mut all = Vec::new();
    for workspace in workspaces {
        all.extend(
            store::list(db, &workspace)?
                .into_iter()
                .filter(|f| f.enabled),
        );
    }
    Ok(all)
}

/// One look at the clock. Makes a request only when a follow is due.
pub async fn tick(cx: &Context<'_>) -> Result<Tick, FollowError> {
    let state = load(cx.db)?;
    if !state.enabled || cx.paused {
        return Ok(Tick::Idle);
    }
    if parse(&state.hold_until).is_some_and(|until| cx.now < until) {
        return Ok(Tick::Idle);
    }
    let short = development_minutes(std::env::var(DEV_MINUTES_VARIABLE).ok().as_deref());
    let mut due: Vec<(DateTime<Utc>, Follow)> = enabled_follows(cx.db)?
        .into_iter()
        .map(|f| (due_at(&f, cx.started_at, short), f))
        .filter(|(at, _)| cx.now >= *at)
        .collect();
    if due.is_empty() {
        return Ok(Tick::Idle);
    }
    due.sort_by_key(|(at, _)| *at);
    let follows = due.into_iter().take(MAX_PER_TICK).map(|(_, f)| f).collect();
    Ok(Tick::Ran(run(cx, follows).await?))
}

/// The person's own "Check now": one follow, or every enabled follow of a workspace. It runs
/// whatever the schedule says, because the person asked.
pub async fn check_now(
    cx: &Context<'_>,
    workspace_id: &str,
    follow_id: Option<&str>,
) -> Result<RunSummary, FollowError> {
    let follows = match follow_id {
        Some(id) => vec![store::get(cx.db, id)?],
        None => store::list(cx.db, workspace_id)?
            .into_iter()
            .filter(|f| f.enabled)
            .collect(),
    };
    run(cx, follows).await
}

async fn run(cx: &Context<'_>, follows: Vec<Follow>) -> Result<RunSummary, FollowError> {
    let discovery = Discovery {
        db: cx.db,
        transport: cx.transport,
        settings: cx.settings,
        now: cx.now,
    };
    let now_text = stamp(cx.now);
    let mut summary = RunSummary::default();
    let mut libraries: HashMap<String, LibraryIndex> = HashMap::new();
    // Per workspace: new papers and the follows that found them.
    let mut found_by_workspace: HashMap<String, (u32, u32)> = HashMap::new();
    for follow in follows {
        if !libraries.contains_key(&follow.workspace_id) {
            let index = cx
                .db
                .with_reader(|conn| LibraryIndex::load(conn, &follow.workspace_id))?;
            libraries.insert(follow.workspace_id.clone(), index);
        }
        let known = store::known_works(cx.db, &follow.id)?;
        let result = check::check(
            &discovery,
            &follow,
            &libraries[&follow.workspace_id],
            &known,
        )
        .await;
        match result {
            Ok(Found {
                items, baseline, ..
            }) => {
                let added = store::add_items(cx.db, &follow, &items, &now_text)?;
                store::record_attempt(
                    cx.db,
                    &follow.id,
                    &now_text,
                    &Outcome::Checked { found: added },
                )?;
                summary.checked += 1;
                summary.new_papers += added;
                if added > 0 {
                    summary.follows_with_new += 1;
                    let entry = found_by_workspace
                        .entry(follow.workspace_id.clone())
                        .or_default();
                    entry.0 += added;
                    entry.1 += 1;
                }
                if baseline {
                    summary.baselines.insert(follow.id.clone(), added);
                }
            }
            Err(DiscoveryError::DailyLimit { resets_in_seconds }) => {
                store::record_attempt(
                    cx.db,
                    &follow.id,
                    &now_text,
                    &Outcome::Failed { kind: "limit" },
                )?;
                let seconds = resets_in_seconds
                    .map(|s| i64::try_from(s).unwrap_or(0))
                    .unwrap_or_else(|| {
                        i64::try_from(openalex_budget::seconds_until_reset(cx.now)).unwrap_or(0)
                    });
                let mut state = load(cx.db)?;
                state.hold_until = Some(stamp(cx.now + Duration::seconds(seconds.max(0))));
                save(cx.db, &state)?;
                summary.stopped = Some(Stop::AllowanceUsed);
                break;
            }
            Err(DiscoveryError::SlowDown {
                retry_after_seconds,
            }) => {
                store::record_attempt(
                    cx.db,
                    &follow.id,
                    &now_text,
                    &Outcome::Failed { kind: "limit" },
                )?;
                let mut state = load(cx.db)?;
                let wait = i64::try_from(retry_after_seconds.unwrap_or(3600)).unwrap_or(3600);
                state.hold_until = Some(stamp(cx.now + Duration::seconds(wait)));
                save(cx.db, &state)?;
                summary.stopped = Some(Stop::SlowDown);
                break;
            }
            Err(DiscoveryError::Offline) => {
                store::record_attempt(
                    cx.db,
                    &follow.id,
                    &now_text,
                    &Outcome::Failed { kind: "offline" },
                )?;
                summary.stopped = Some(Stop::Offline);
                break;
            }
            Err(DiscoveryError::Off) => {
                summary.stopped = Some(Stop::Offline);
                break;
            }
            Err(_) => {
                store::record_attempt(
                    cx.db,
                    &follow.id,
                    &now_text,
                    &Outcome::Failed { kind: "unreadable" },
                )?;
            }
        }
    }
    for (workspace_id, (papers, follows)) in found_by_workspace {
        notify(cx.db, &workspace_id, papers, follows, &now_text)?;
    }
    Ok(summary)
}

/// One notification for the run, worded by count. The key is the run's time, so the same run is
/// never announced twice.
pub(super) fn notify(
    db: &Db,
    workspace_id: &str,
    papers: u32,
    follows: u32,
    run_at: &str,
) -> Result<(), FollowError> {
    let body = format!(
        "{papers} new {} from {follows} {}",
        if papers == 1 { "paper" } else { "papers" },
        if follows == 1 { "follow" } else { "follows" },
    );
    db.with_writer(|conn| {
        notifications::create(
            conn,
            &NewNotification {
                workspace_id: workspace_id.to_string(),
                kind: Kind::FollowFeed,
                severity: Severity::Info,
                title: "New papers from your follows".to_string(),
                body,
                links: Vec::new(),
                source_key: format!("follows:{run_at}"),
            },
        )
        .map(|_| ())
    })?;
    Ok(())
}
