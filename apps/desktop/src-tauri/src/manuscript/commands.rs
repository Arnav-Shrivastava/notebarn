// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The manuscript commands the interface calls. None of them uses the network.

use std::sync::Arc;

use tauri::{AppHandle, Manager, State};

use super::export;
use super::model::{ExportOutcome, ExportRequest, ManuscriptSettings};
use super::settings;
use crate::cite::{resources_root, StyleStore};
use crate::db::Db;
use crate::error::{AppError, UserSafeError};

#[tauri::command]
pub async fn get_manuscript(
    db: State<'_, Db>,
    workspace_id: String,
    page_id: String,
) -> Result<Option<ManuscriptSettings>, UserSafeError> {
    Ok(db.with_reader(|conn| settings::load(conn, &workspace_id, &page_id))?)
}

#[tauri::command]
pub async fn save_manuscript(
    db: State<'_, Db>,
    workspace_id: String,
    page_id: String,
    manuscript: ManuscriptSettings,
) -> Result<(), UserSafeError> {
    Ok(db.with_writer(|conn| settings::save(conn, &workspace_id, &page_id, &manuscript))?)
}

/// Writes the manuscript to the Downloads folder.
#[tauri::command]
pub async fn export_manuscript(
    app: AppHandle,
    db: State<'_, Db>,
    styles: State<'_, Arc<StyleStore>>,
    request: ExportRequest,
) -> Result<ExportOutcome, UserSafeError> {
    let folder = app
        .path()
        .download_dir()
        .map_err(|e| AppError::Internal(format!("Could not find your Downloads folder: {e}")))?;
    let resources = resources_root(app.path().resource_dir().ok().as_deref());
    let db = db.inner().clone();
    let styles = styles.inner().clone();
    // A long manuscript takes a moment to lay out; the window stays responsive meanwhile.
    let outcome = tauri::async_runtime::spawn_blocking(move || {
        let mut rendered = export::produce(&db, &styles, &resources, &request)?;
        let path = export::save(
            &folder,
            &export::file_stem(&request.title),
            rendered.extension,
            &rendered.bytes,
        )?;
        rendered.outcome.path = path.display().to_string();
        Ok::<_, AppError>(rendered.outcome)
    })
    .await
    .map_err(|e| AppError::Internal(format!("The export stopped: {e}")))??;
    Ok(outcome)
}
