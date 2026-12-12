// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The commands the interface calls for the integrity checks and the Online lookups settings.
//! Nothing here sends a request by itself: a check is queued, and the background worker runs it.

use tauri::State;

use super::matching::Field;
use super::maturity::{self, MaturityView};
use super::plan::{plan, Plan};
use super::store::{self, AcceptReceipt, StoredVerification};
use super::subject;
use super::thresholds::DEFAULT_OPENALEX_SEARCH_CAP;
use crate::db::Db;
use crate::error::{AppError, UserSafeError};
use crate::models::BackgroundJob;
use crate::net_hosts::{NetHost, HOSTS};
use crate::resolvers::credentials::{self, OpenAlexKeyStatus};
use crate::resolvers::openalex_budget::{self, BudgetState};

/// Every host the app can call, for the Online lookups tab.
#[tauri::command]
pub async fn list_network_hosts() -> Vec<NetHost> {
    HOSTS.to_vec()
}

#[tauri::command]
pub async fn get_openalex_key_status() -> OpenAlexKeyStatus {
    credentials::status()
}

/// Saves the person's OpenAlex key in the keychain. It is never returned.
#[tauri::command]
pub async fn save_openalex_key(key: String) -> Result<OpenAlexKeyStatus, UserSafeError> {
    credentials::save(&key).map_err(|e| AppError::Validation(e.to_string()))?;
    Ok(credentials::status())
}

#[tauri::command]
pub async fn delete_openalex_key() -> Result<OpenAlexKeyStatus, UserSafeError> {
    credentials::delete().map_err(|e| AppError::Validation(e.to_string()))?;
    Ok(credentials::status())
}

/// Today's OpenAlex spending, by this app's own count.
#[tauri::command]
pub async fn get_openalex_budget() -> BudgetState {
    openalex_budget::snapshot(chrono::Utc::now(), credentials::read().is_some())
}

#[tauri::command]
pub async fn get_integrity_maturity() -> Vec<MaturityView> {
    maturity::all()
}

fn cap(requested: Option<u32>) -> u32 {
    requested.unwrap_or(DEFAULT_OPENALEX_SEARCH_CAP).min(500)
}

/// What a check of these references would ask, before anything is sent.
#[tauri::command]
pub async fn plan_verification(
    db: State<'_, Db>,
    reference_ids: Vec<String>,
    openalex_search_cap: Option<u32>,
) -> Result<Plan, UserSafeError> {
    let settings = crate::db::settings::get_resolver_settings(&db)?;
    let subjects = db.with_reader(|conn| {
        reference_ids
            .iter()
            .filter_map(|id| subject::load(conn, id).ok())
            .map(Ok)
            .collect::<Result<Vec<_>, AppError>>()
    })?;
    Ok(plan(
        &subjects,
        &settings,
        cap(openalex_search_cap),
        credentials::read().is_some(),
        chrono::Utc::now(),
    ))
}

/// Queues the check. Nothing is asked until the worker runs it.
#[tauri::command]
pub async fn start_verification(
    db: State<'_, Db>,
    workspace_id: String,
    reference_ids: Vec<String>,
    openalex_search_cap: Option<u32>,
) -> Result<BackgroundJob, UserSafeError> {
    super::job::enqueue(&db, &workspace_id, reference_ids, cap(openalex_search_cap))
        .map_err(Into::into)
}

#[tauri::command]
pub async fn get_verification(
    db: State<'_, Db>,
    reference_id: String,
) -> Result<Option<StoredVerification>, UserSafeError> {
    db.with_reader(|conn| store::get(conn, &reference_id))
        .map_err(Into::into)
}

#[tauri::command]
pub async fn list_verifications(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<Vec<StoredVerification>, UserSafeError> {
    db.with_reader(|conn| store::list(conn, &workspace_id))
        .map_err(Into::into)
}

#[tauri::command]
pub async fn dismiss_verification(
    db: State<'_, Db>,
    reference_id: String,
    reason_code: String,
    reason_text: Option<String>,
) -> Result<String, UserSafeError> {
    db.with_writer(|conn| store::dismiss(conn, &reference_id, &reason_code, reason_text.as_deref()))
        .map_err(Into::into)
}

/// Remembers why a dismissed flag of any check was dismissed.
#[tauri::command]
pub async fn set_dismissal_reason(
    db: State<'_, Db>,
    dismissal_id: String,
    reason_code: String,
    reason_text: Option<String>,
) -> Result<(), UserSafeError> {
    db.with_writer(|conn| {
        store::set_dismissal_reason(conn, &dismissal_id, &reason_code, reason_text.as_deref())
    })
    .map_err(Into::into)
}

#[tauri::command]
pub async fn undo_verification_dismissal(
    db: State<'_, Db>,
    dismissal_id: String,
) -> Result<(), UserSafeError> {
    db.with_writer(|conn| store::undo_dismissal(conn, &dismissal_id))
        .map_err(Into::into)
}

#[tauri::command]
pub async fn accept_verification_value(
    db: State<'_, Db>,
    reference_id: String,
    field: Field,
) -> Result<AcceptReceipt, UserSafeError> {
    store::accept_value(&db, &reference_id, field).map_err(Into::into)
}

#[tauri::command]
pub async fn undo_accept_verification_value(
    db: State<'_, Db>,
    receipt: AcceptReceipt,
) -> Result<(), UserSafeError> {
    store::undo_accept(&db, &receipt).map_err(Into::into)
}
