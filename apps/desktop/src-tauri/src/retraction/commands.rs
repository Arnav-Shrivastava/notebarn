// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The commands the interface calls for retraction notices. Matching and the schedule run on this
//! computer. The only requests are the list download (the person's action, or the schedule they
//! turned on) and the one-paper live check (the person's action).

use std::path::PathBuf;
use std::sync::Arc;

use chrono::Utc;
use tauri::State;

use super::alerts::{self, AlertView, RunSummary};
use super::download::{HttpListSource, ListSource, LIST_URL};
use super::list_file::{self, ListInfo, ListReader, PLAUSIBLE_MIN_ROWS};
use super::live::{self, Outcome};
use super::notice::Nature;
use super::schedule::{self, Context, Interval, State as ScheduleState, Tick};
use crate::db::Db;
use crate::error::{AppError, UserSafeError};
use crate::queue::control::WorkerControl;
use crate::resolvers::transport::ReqwestTransport;
use serde::Serialize;
use ts_rs::TS;

/// When the app started, so the schedule can wait a few minutes before its first check.
pub struct StartedAt(pub chrono::DateTime<Utc>);

fn path_of(db: &Db) -> PathBuf {
    list_file::list_path(&db.paths().library_dir)
}

/// What the Settings page shows about the list and the schedule.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "RetractionStatus")]
pub struct Status {
    /// The list on this computer, or none.
    #[ts(optional)]
    pub list: Option<ListInfo>,
    pub schedule: ScheduleState,
    /// When the next scheduled check may run, RFC 3339; empty when none will (off, or no list).
    #[ts(optional)]
    pub next_check_at: Option<String>,
    pub source_url: String,
}

fn build_status(db: &Db, started: chrono::DateTime<Utc>) -> Result<Status, AppError> {
    let list = ListReader::open(&path_of(db)).and_then(|l| l.info());
    let state = schedule::load(db)?;
    let next = schedule::next_check(&state, list.is_some(), started)
        .map(|t| t.to_rfc3339_opts(chrono::SecondsFormat::Secs, true));
    Ok(Status {
        list,
        schedule: state,
        next_check_at: next,
        source_url: LIST_URL.to_string(),
    })
}

#[tauri::command]
pub async fn get_retraction_status(
    db: State<'_, Db>,
    started: State<'_, StartedAt>,
) -> Result<Status, UserSafeError> {
    Ok(build_status(&db, started.0)?)
}

/// What the person is told before the list is downloaded.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "RetractionDownloadPlan")]
pub struct DownloadPlan {
    pub host: String,
    /// The size the server reports, in bytes, when it does.
    #[ts(optional)]
    pub size_bytes: Option<f64>,
}

/// Asks the server how big the file is (a request for headers only), so the person can decide.
#[tauri::command]
pub async fn plan_retraction_download() -> Result<DownloadPlan, UserSafeError> {
    let probe = HttpListSource::new()
        .probe()
        .await
        .map_err(|e| AppError::Validation(e.to_string()))?;
    Ok(DownloadPlan {
        host: "gitlab.com".to_string(),
        size_bytes: probe.content_length.map(|n| n as f64),
    })
}

/// Downloads the list on the person's action, matches it to the library, and returns what it found.
#[tauri::command]
pub async fn download_retraction_list(
    db: State<'_, Db>,
    started: State<'_, StartedAt>,
) -> Result<RunSummary, UserSafeError> {
    let source = HttpListSource::new();
    let path = path_of(&db);
    let now = Utc::now();
    let mut state = schedule::load(&db)?;
    let cx = Context {
        db: &db,
        source: &source,
        library_dir: &db.paths().library_dir,
        now,
        started_at: started.0,
        paused: false,
        min_rows: PLAUSIBLE_MIN_ROWS,
    };
    match schedule::run(&cx, &mut state, &path, true).await? {
        Tick::Checked { summary, .. } => Ok(summary),
        _ => Err(AppError::Validation(
            state
                .last_error
                .unwrap_or_else(|| "The list could not be downloaded. Try again later.".into()),
        )
        .into()),
    }
}

/// Matches the library against the list already on this computer. Makes no request.
#[tauri::command]
pub async fn match_retractions_now(db: State<'_, Db>) -> Result<RunSummary, UserSafeError> {
    let now = Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
    Ok(schedule::match_now(&db, &path_of(&db), &now)?)
}

#[tauri::command]
pub async fn remove_retraction_list(db: State<'_, Db>) -> Result<(), UserSafeError> {
    list_file::remove(&path_of(&db))?;
    Ok(())
}

#[tauri::command]
pub async fn set_retraction_schedule(
    db: State<'_, Db>,
    started: State<'_, StartedAt>,
    interval: Interval,
    system_notifications: bool,
) -> Result<Status, UserSafeError> {
    let mut state = schedule::load(&db)?;
    state.interval = interval;
    state.system_notifications = system_notifications;
    state.offered = true;
    schedule::save(&db, &state)?;
    Ok(build_status(&db, started.0)?)
}

/// Records that the one-time offer was shown and answered "not now".
#[tauri::command]
pub async fn decline_retraction_offer(db: State<'_, Db>) -> Result<(), UserSafeError> {
    let mut state = schedule::load(&db)?;
    state.offered = true;
    schedule::save(&db, &state)?;
    Ok(())
}

#[tauri::command]
pub async fn check_paper_for_retraction(
    db: State<'_, Db>,
    reference_id: String,
) -> Result<Outcome, UserSafeError> {
    let settings = crate::db::settings::get_resolver_settings(&db)?;
    let transport = ReqwestTransport::new(settings.contact().unwrap_or(""), 20);
    let today = Utc::now().format("%Y-%m-%d").to_string();
    Ok(live::check_paper(&db, &transport, &settings, &reference_id, &today).await?)
}

#[tauri::command]
pub async fn list_retraction_alerts(
    db: State<'_, Db>,
    reference_id: String,
) -> Result<Vec<AlertView>, UserSafeError> {
    Ok(db.with_reader(|c| alerts::alerts_for_reference(c, &reference_id))?)
}

/// The most serious open notice for each reference of a workspace.
#[tauri::command]
pub async fn list_open_retraction_notices(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<std::collections::BTreeMap<String, Nature>, UserSafeError> {
    Ok(db.with_reader(|c| alerts::open_notices(c, &workspace_id))?)
}

#[tauri::command]
pub async fn mark_retraction_alerts_seen(
    db: State<'_, Db>,
    reference_id: String,
) -> Result<(), UserSafeError> {
    Ok(db.with_writer(|c| alerts::mark_seen(c, &reference_id))?)
}

#[tauri::command]
pub async fn dismiss_retraction_alert(
    db: State<'_, Db>,
    alert_id: String,
    reason_code: String,
    reason_text: Option<String>,
) -> Result<String, UserSafeError> {
    Ok(db.with_writer(|c| alerts::dismiss(c, &alert_id, &reason_code, reason_text.as_deref()))?)
}

#[tauri::command]
pub async fn undo_retraction_dismissal(
    db: State<'_, Db>,
    alert_id: String,
) -> Result<(), UserSafeError> {
    Ok(db.with_writer(|c| alerts::undo_dismissal(c, &alert_id))?)
}

/// The timer: looks at the clock every minute while the app is open. Off by default; with the
/// switch off, a look makes no request.
pub fn start_timer<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    db: Db,
    control: Arc<WorkerControl>,
    started_at: chrono::DateTime<Utc>,
) {
    use tauri_plugin_notification::NotificationExt;
    std::thread::spawn(move || {
        let Ok(runtime) = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
        else {
            log::warn!("could not start the retraction check timer");
            return;
        };
        let source = HttpListSource::new();
        loop {
            std::thread::sleep(std::time::Duration::from_secs(60));
            let library_dir = db.paths().library_dir.clone();
            let cx = Context {
                db: &db,
                source: &source,
                library_dir: &library_dir,
                now: Utc::now(),
                started_at,
                paused: control.is_paused(),
                min_rows: PLAUSIBLE_MIN_ROWS,
            };
            match runtime.block_on(schedule::tick(&cx)) {
                Ok(Tick::Checked { summary, .. }) if summary.new_alerts > 0 => {
                    let wants_system = schedule::load(&db)
                        .map(|s| s.system_notifications)
                        .unwrap_or(false);
                    if wants_system {
                        let _ = app
                            .notification()
                            .builder()
                            .title("Retraction notices")
                            .body(
                                "Open Notebarn to see which papers in your library have a notice.",
                            )
                            .show();
                    }
                }
                Ok(_) => {}
                Err(e) => log::warn!("the retraction check failed: {e}"),
            }
        }
    });
}
