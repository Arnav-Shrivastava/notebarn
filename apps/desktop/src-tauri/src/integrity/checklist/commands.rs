// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The commands the checklist panel calls. Only `start_link_check` leads to a request, and only by
//! queuing the job for exactly what `plan_link_check` listed.

use chrono::Utc;
use tauri::State;

use super::data::{self, ChecklistData, ChecklistDismissal, ChecklistPageSettings};
use super::links::{self, LinkInput, LinkPlan, LinkResult};
use crate::db::Db;
use crate::error::UserSafeError;
use crate::models::BackgroundJob;

#[tauri::command]
pub async fn get_checklist_data(
    db: State<'_, Db>,
    workspace_id: String,
    reference_ids: Vec<String>,
    reading_list_id: Option<String>,
) -> Result<ChecklistData, UserSafeError> {
    data::load(
        &db,
        &workspace_id,
        &reference_ids,
        reading_list_id.as_deref(),
    )
    .map_err(Into::into)
}

#[tauri::command]
pub async fn get_checklist_page_settings(
    db: State<'_, Db>,
    workspace_id: String,
    page_id: String,
) -> Result<ChecklistPageSettings, UserSafeError> {
    db.with_reader(|conn| data::page_settings(conn, &workspace_id, &page_id))
        .map_err(Into::into)
}

#[tauri::command]
pub async fn save_checklist_page_settings(
    db: State<'_, Db>,
    workspace_id: String,
    page_id: String,
    settings: ChecklistPageSettings,
) -> Result<(), UserSafeError> {
    db.with_writer(|conn| data::save_page_settings(conn, &workspace_id, &page_id, &settings))
        .map_err(Into::into)
}

#[tauri::command]
pub async fn list_checklist_dismissals(
    db: State<'_, Db>,
    workspace_id: String,
    page_ids: Vec<String>,
) -> Result<Vec<ChecklistDismissal>, UserSafeError> {
    db.with_reader(|conn| data::dismissals(conn, &workspace_id, &page_ids))
        .map_err(Into::into)
}

/// Hides one item. Undo and the optional reason use the commands every integrity check shares.
#[tauri::command]
pub async fn dismiss_checklist_item(
    db: State<'_, Db>,
    workspace_id: String,
    page_id: String,
    fingerprint: String,
) -> Result<String, UserSafeError> {
    db.with_writer(|conn| data::dismiss(conn, &workspace_id, &page_id, &fingerprint))
        .map_err(Into::into)
}

/// The results remembered from earlier checks. Makes no request.
#[tauri::command]
pub async fn get_link_results(
    db: State<'_, Db>,
    workspace_id: String,
    inputs: Vec<LinkInput>,
) -> Result<Vec<LinkResult>, UserSafeError> {
    db.with_reader(|conn| links::results(conn, &workspace_id, &inputs, Utc::now()))
        .map_err(Into::into)
}

/// What a link check would send, before anything is sent.
#[tauri::command]
pub async fn plan_link_check(
    db: State<'_, Db>,
    workspace_id: String,
    inputs: Vec<LinkInput>,
    also_web: bool,
) -> Result<LinkPlan, UserSafeError> {
    let settings = crate::db::settings::get_resolver_settings(&db)?;
    db.with_reader(|conn| {
        links::plan(
            conn,
            &workspace_id,
            &inputs,
            also_web,
            &settings,
            Utc::now(),
        )
    })
    .map(|(_, plan)| plan)
    .map_err(Into::into)
}

#[tauri::command]
pub async fn start_link_check(
    db: State<'_, Db>,
    workspace_id: String,
    inputs: Vec<LinkInput>,
    also_web: bool,
) -> Result<BackgroundJob, UserSafeError> {
    let settings = crate::db::settings::get_resolver_settings(&db)?;
    let (targets, _) = db.with_reader(|conn| {
        links::plan(
            conn,
            &workspace_id,
            &inputs,
            also_web,
            &settings,
            Utc::now(),
        )
    })?;
    super::job::enqueue(&db, &workspace_id, targets).map_err(Into::into)
}
