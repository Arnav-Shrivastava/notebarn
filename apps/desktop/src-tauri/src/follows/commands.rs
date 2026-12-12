// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The commands the interface calls for follows and the feed, and the timer that checks follows
//! while the app is open. A check is made by the timer only if the person turned it on, and by
//! "Check now" only when they press it.

use std::sync::Arc;

use chrono::Utc;
use tauri::State;

use super::io::Imported;
use super::lookup::{self, AuthorChoice, TopicChoice};
use super::schedule::{self, Context, RunSummary, Tick};
use super::store;
use super::types::{FeedFilter, FeedItem, FeedState, Follow, FollowError, NewFollow};
use crate::db::Db;
use crate::discovery::Discovery;
use crate::error::UserSafeError;
use crate::queue::control::WorkerControl;
use crate::resolvers::transport::ReqwestTransport;
use crate::retraction::commands::StartedAt;

impl From<FollowError> for UserSafeError {
    fn from(error: FollowError) -> Self {
        let code = match &error {
            FollowError::NoLabel
            | FollowError::BadId
            | FollowError::NoWords
            | FollowError::BadType => "FOLLOW_INVALID",
            FollowError::IntervalTooShort => "FOLLOW_INTERVAL",
            FollowError::NotFound => "FOLLOW_NOT_FOUND",
            FollowError::BadFile => "FOLLOW_BAD_FILE",
            FollowError::Storage(_) => "FOLLOW_STORAGE",
        };
        Self {
            code: code.to_string(),
            message: error.to_string(),
            recoverable: true,
            suggestion: None,
        }
    }
}

fn session(db: &Db) -> (crate::resolvers::types::ResolverSettings, ReqwestTransport) {
    let settings = crate::db::settings::get_resolver_settings(db).unwrap_or_default();
    let transport = ReqwestTransport::new(&settings.contact_email, settings.timeout_seconds);
    (settings, transport)
}

#[tauri::command]
pub async fn follow_create(db: State<'_, Db>, input: NewFollow) -> Result<Follow, UserSafeError> {
    store::create(&db, &input).map_err(Into::into)
}

#[tauri::command]
pub async fn follow_list(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<Vec<Follow>, UserSafeError> {
    store::list(&db, &workspace_id).map_err(Into::into)
}

#[tauri::command]
pub async fn follow_set_enabled(
    db: State<'_, Db>,
    id: String,
    enabled: bool,
) -> Result<(), UserSafeError> {
    store::set_enabled(&db, &id, enabled).map_err(Into::into)
}

/// Deletes a follow and its unsaved items. Returns how many items went with it.
#[tauri::command]
pub async fn follow_delete(db: State<'_, Db>, id: String) -> Result<u32, UserSafeError> {
    store::delete(&db, &id).map_err(Into::into)
}

#[tauri::command]
pub async fn follow_schedule_get(db: State<'_, Db>) -> Result<schedule::State, UserSafeError> {
    schedule::load(&db).map_err(Into::into)
}

/// Turns the check on or off, and records that the one-time offer was answered.
#[tauri::command]
pub async fn follow_schedule_set(
    db: State<'_, Db>,
    enabled: bool,
    system_notifications: Option<bool>,
) -> Result<schedule::State, UserSafeError> {
    let mut state = schedule::load(&db)?;
    state.enabled = enabled;
    state.offered = true;
    if let Some(system) = system_notifications {
        state.system_notifications = system;
    }
    schedule::save(&db, &state)?;
    Ok(state)
}

#[tauri::command]
pub async fn follow_check_now(
    db: State<'_, Db>,
    started: State<'_, StartedAt>,
    workspace_id: String,
    follow_id: Option<String>,
) -> Result<RunSummary, UserSafeError> {
    let (settings, transport) = session(&db);
    let cx = Context {
        db: &db,
        transport: &transport,
        settings: &settings,
        now: Utc::now(),
        started_at: started.0,
        // The person pressed the button, so background-work pause does not apply.
        paused: false,
    };
    schedule::check_now(&cx, &workspace_id, follow_id.as_deref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn feed_list(
    db: State<'_, Db>,
    workspace_id: String,
    filter: Option<FeedFilter>,
) -> Result<Vec<FeedItem>, UserSafeError> {
    store::feed(&db, &workspace_id, &filter.unwrap_or_default()).map_err(Into::into)
}

#[tauri::command]
pub async fn feed_new_count(db: State<'_, Db>, workspace_id: String) -> Result<u32, UserSafeError> {
    store::new_count(&db, &workspace_id).map_err(Into::into)
}

#[tauri::command]
pub async fn feed_set_state(
    db: State<'_, Db>,
    item_id: String,
    state: FeedState,
) -> Result<(), UserSafeError> {
    store::set_state(&db, &item_id, state).map_err(Into::into)
}

#[tauri::command]
pub async fn feed_mark_all_seen(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<u32, UserSafeError> {
    store::mark_all_seen(&db, &workspace_id).map_err(Into::into)
}

/// Authors OpenAlex lists for a name. One search request, shown in the dialog first.
#[tauri::command]
pub async fn follow_search_authors(
    db: State<'_, Db>,
    name: String,
) -> Result<Vec<AuthorChoice>, UserSafeError> {
    let (settings, transport) = session(&db);
    let discovery = Discovery {
        db: &db,
        transport: &transport,
        settings: &settings,
        now: Utc::now(),
    };
    lookup::authors(&discovery, &name).await.map_err(Into::into)
}

#[tauri::command]
pub async fn follow_search_topics(
    db: State<'_, Db>,
    words: String,
) -> Result<Vec<TopicChoice>, UserSafeError> {
    let (settings, transport) = session(&db);
    let discovery = Discovery {
        db: &db,
        transport: &transport,
        settings: &settings,
        now: Utc::now(),
    };
    lookup::topics(&discovery, &words).await.map_err(Into::into)
}

/// OpenAlex's id for a paper of the library, so "Follow new papers that cite this" can be made.
/// One request at most (a work by DOI is free), and a saved answer is used when there is one.
#[tauri::command]
pub async fn follow_resolve_paper(
    db: State<'_, Db>,
    reference_id: String,
) -> Result<String, UserSafeError> {
    let (work, _) = crate::discovery::commands::resolve(
        &db,
        &crate::discovery::commands::Target {
            reference_id: Some(reference_id),
            openalex_id: None,
        },
    )?;
    let (settings, transport) = session(&db);
    let discovery = Discovery {
        db: &db,
        transport: &transport,
        settings: &settings,
        now: Utc::now(),
    };
    discovery.openalex_id_of(&work).await.map_err(Into::into)
}

/// The follows of a workspace as the text of a small JSON file. The screen saves it.
#[tauri::command]
pub async fn follows_export(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<String, UserSafeError> {
    let follows = store::list(&db, &workspace_id)?;
    Ok(super::io::export(&follows))
}

/// Adds the follows in the text of a file the person chose. Ones already followed are not added
/// twice.
#[tauri::command]
pub async fn follows_import(
    db: State<'_, Db>,
    workspace_id: String,
    content: String,
) -> Result<Imported, UserSafeError> {
    super::io::import(&db, &workspace_id, &content).map_err(Into::into)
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
            log::warn!("could not start the follow check timer");
            return;
        };
        loop {
            std::thread::sleep(std::time::Duration::from_secs(60));
            let (settings, transport) = session(&db);
            let cx = Context {
                db: &db,
                transport: &transport,
                settings: &settings,
                now: Utc::now(),
                started_at,
                paused: control.is_paused(),
            };
            match runtime.block_on(schedule::tick(&cx)) {
                Ok(Tick::Ran(summary)) if summary.new_papers > 0 => {
                    let wants_system = schedule::load(&db)
                        .map(|s| s.system_notifications)
                        .unwrap_or(false);
                    if wants_system {
                        let _ = app
                            .notification()
                            .builder()
                            .title("New papers from your follows")
                            .body("Open Notebarn to read the feed.")
                            .show();
                    }
                }
                Ok(_) => {}
                Err(e) => log::warn!("the follow check failed: {e}"),
            }
        }
    });
}
