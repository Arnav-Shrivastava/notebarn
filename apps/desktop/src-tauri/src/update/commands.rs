// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, State};
use ts_rs::TS;

use super::settings::{self, UpdateSettings};
use super::{guard, Mode, Update, UpdateError, RELEASES_PAGE};
use crate::db::DbPaths;
use crate::error::UserSafeError;

/// The newer version the last check found.
#[derive(Default)]
pub struct Offered(pub Mutex<Option<Update>>);

impl Offered {
    fn set(&self, update: Option<Update>) {
        *self
            .0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner()) = update;
    }
    fn get(&self) -> Option<Update> {
        self.0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone()
    }
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "UpdateStatus")]
pub struct Status {
    pub settings: UpdateSettings,
    pub mode: Mode,
    pub current_version: String,
    pub releases_page: String,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "UpdateOffer")]
pub struct Offer {
    pub version: String,
    pub mode: Mode,
}

#[tauri::command]
pub fn get_update_status(app: AppHandle, paths: State<'_, DbPaths>) -> Status {
    Status {
        settings: settings::load(&paths.base_dir),
        mode: super::current_mode(),
        current_version: app.package_info().version.to_string(),
        releases_page: RELEASES_PAGE.to_string(),
    }
}

#[tauri::command]
pub fn set_update_settings(
    settings: UpdateSettings,
    paths: State<'_, DbPaths>,
    offered: State<'_, Offered>,
) -> Result<(), UserSafeError> {
    offered.set(None);
    settings::save(&paths.base_dir, settings).map_err(UserSafeError::from)
}

#[tauri::command]
pub async fn check_for_update(
    app: AppHandle,
    paths: State<'_, DbPaths>,
    offered: State<'_, Offered>,
) -> Result<Option<Offer>, UserSafeError> {
    let found = super::check(&app, settings::load(&paths.base_dir)).await?;
    let offer = found.as_ref().map(|update| Offer {
        version: update.version.clone(),
        mode: super::current_mode(),
    });
    offered.set(found);
    Ok(offer)
}

/// Installs the version the person was just shown. Never called on its own.
#[tauri::command]
pub async fn install_update(
    app: AppHandle,
    paths: State<'_, DbPaths>,
    offered: State<'_, Offered>,
) -> Result<(), UserSafeError> {
    super::ready_to_install()?;
    let (Mode::Install, Some(update)) = (super::current_mode(), offered.get()) else {
        return Err(UpdateError::NotInstallable.into());
    };
    let exe =
        std::env::current_exe().map_err(|error| UpdateError::NotPrepared(error.to_string()))?;
    let bytes = super::download(&update).await?;
    super::install(&paths, &exe, &app.package_info().name, &update, &bytes)?;
    Ok(())
}

/// The window is up and the library is open: a new version has started properly.
#[tauri::command]
pub fn confirm_app_started(app: AppHandle, paths: State<'_, DbPaths>) {
    guard::on_ready(&paths.base_dir, &app.package_info().version.to_string());
}

#[tauri::command]
pub fn take_update_notice(paths: State<'_, DbPaths>) -> Option<guard::Notice> {
    guard::take_notice(&paths.base_dir)
}
