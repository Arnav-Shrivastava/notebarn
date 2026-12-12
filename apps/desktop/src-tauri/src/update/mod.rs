// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Looking for a newer version and, for an installed copy on Windows, installing it
//! (docs/updater-design.md, stage O7). Release builds are not code-signed. What is checked here is
//! the signature of the update key: that the download is the file the maintainers published for
//! that version. It does not make Windows or macOS know the maintainers.
//!
//! Nothing here runs unless the person turned update checks on.

pub mod commands;
pub mod guard;
mod processes;
pub mod settings;

use std::path::Path;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Manager, Runtime};
pub use tauri_plugin_updater::Update;
use tauri_plugin_updater::UpdaterExt;
use ts_rs::TS;
use url::Url;

use crate::error::{AppError, UserSafeError};
use settings::{Channel, UpdateSettings};

/// Where a person reads about and downloads releases.
pub const RELEASES_PAGE: &str = "https://github.com/Arnav-Shrivastava/notebarn/releases";
/// An update is downloaded from this project's releases and from nowhere else.
const DOWNLOADS: &str = "https://github.com/Arnav-Shrivastava/notebarn/releases/download/";
const USER_AGENT: &str = "Notebarn";
const CHECK_TIMEOUT: Duration = Duration::from_secs(30);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(60 * 60);

#[derive(Debug, thiserror::Error)]
pub enum UpdateError {
    #[error("Update checks are off. Turn them on in Settings, About.")]
    ChecksOff,
    #[error("Notebarn could not reach the release page. Check your connection and try again.")]
    Unreachable(String),
    #[error("The update did not pass its checks, so nothing was installed.")]
    Refused(String),
    #[error("This copy of Notebarn does not install updates itself.")]
    NotInstallable,
    #[error("Notebarn is updating your library. Try again when it has finished.")]
    Migrating,
    #[error("Notebarn could not prepare for the update, so it did not install it.")]
    NotPrepared(String),
    #[error("Notebarn could not start the installer, so nothing changed. Your antivirus or Windows may have stopped it.")]
    NotStarted(String),
}

impl From<UpdateError> for UserSafeError {
    fn from(error: UpdateError) -> Self {
        let (code, suggestion) = match &error {
            UpdateError::ChecksOff => ("UPDATE_CHECKS_OFF", None),
            UpdateError::Unreachable(detail) => {
                log::warn!("update: {detail}");
                (
                    "UPDATE_UNREACHABLE",
                    Some("You can look at the release page in your browser instead."),
                )
            }
            UpdateError::Refused(detail) => {
                log::error!("update refused: {detail}");
                (
                    "UPDATE_REFUSED",
                    Some("Download the new version from the release page and check its SHA-256."),
                )
            }
            UpdateError::NotInstallable => (
                "UPDATE_NOT_INSTALLABLE",
                Some("Download the new version from the release page."),
            ),
            UpdateError::Migrating => ("UPDATE_WHILE_MIGRATING", None),
            UpdateError::NotPrepared(detail) => {
                log::error!("update not prepared: {detail}");
                (
                    "UPDATE_NOT_PREPARED",
                    Some("Free some disk space and try again."),
                )
            }
            UpdateError::NotStarted(detail) => {
                log::error!("update installer not started: {detail}");
                (
                    "UPDATE_NOT_STARTED",
                    Some("Download the new version from the release page and check its SHA-256."),
                )
            }
        };
        Self {
            code: code.to_string(),
            message: error.to_string(),
            recoverable: true,
            suggestion: suggestion.map(str::to_string),
        }
    }
}

/// The updater plugin. It is only reached from Rust: the page is given no permission for it.
pub fn plugin<R: Runtime>() -> tauri::plugin::TauriPlugin<R, tauri_plugin_updater::Config> {
    tauri_plugin_updater::Builder::new().build()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "UpdateMode")]
pub enum Mode {
    /// The app can download and install a new version.
    Install,
    /// The app says there is a new version and the person downloads it.
    NotifyOnly,
}

/// Only a copy the Windows installer made installs in place. A portable copy, a build from source
/// and every macOS build only say that there is a new version.
pub fn mode_of(windows: bool, exe: &Path) -> Mode {
    let installed = exe
        .parent()
        .is_some_and(|folder| folder.join("uninstall.exe").is_file());
    if windows && installed {
        Mode::Install
    } else {
        Mode::NotifyOnly
    }
}

/// Whether a copy may install a new version itself. **Off for v1.0** (docs/adr/0012-handoff.md): the
/// project is not actively developed, so no one is promised to hold the update key, and a copy
/// that installs what a key signs should not depend on that. Every copy says that a new version
/// exists, when the person turned the check on, and links to the releases page. The key is kept
/// (docs/releasing.md); turning this on and releasing a new version re-enables installing.
pub const IN_APP_INSTALL: bool = false;

pub fn current_mode() -> Mode {
    if !IN_APP_INSTALL {
        return Mode::NotifyOnly;
    }
    std::env::current_exe().map_or(Mode::NotifyOnly, |exe| mode_of(cfg!(windows), &exe))
}

fn config_value<'a, R: Runtime>(app: &'a AppHandle<R>, key: &str) -> Option<&'a serde_json::Value> {
    app.config().plugins.0.get("updater")?.get(key)
}

/// True only in a test build, which reads its updates from a server on the same computer. The
/// shipped configuration does not set this (`tests/network_capture_tests.rs`).
fn allows_http<R: Runtime>(app: &AppHandle<R>) -> bool {
    config_value(app, "dangerousInsecureTransportProtocol")
        .and_then(serde_json::Value::as_bool)
        .unwrap_or(false)
}

/// The beta channel is a second file, in a release of its own that stable releases also update.
pub fn endpoint_for(channel: Channel, stable: &str) -> String {
    match channel {
        Channel::Stable => stable.to_string(),
        Channel::Beta => stable.replace(
            "/latest/download/latest.json",
            "/download/update-beta/beta.json",
        ),
    }
}

/// What the signature check does not cover.
pub fn vet(
    channel: Channel,
    version: &str,
    download: &Url,
    test_build: bool,
) -> Result<(), UpdateError> {
    if channel == Channel::Stable && version.contains('-') {
        return Err(UpdateError::Refused(format!(
            "{version} is a pre-release and the channel is stable"
        )));
    }
    if !test_build && !download.as_str().starts_with(DOWNLOADS) {
        return Err(UpdateError::Refused(
            "the download is not one of this project's releases".to_string(),
        ));
    }
    Ok(())
}

/// Asks the release page whether there is a newer version. Sends nothing when checks are off.
pub async fn check<R: Runtime>(
    app: &AppHandle<R>,
    settings: UpdateSettings,
) -> Result<Option<Update>, UpdateError> {
    if !settings.check_automatically {
        return Err(UpdateError::ChecksOff);
    }
    let stable = config_value(app, "endpoints")
        .and_then(|list| list.get(0))
        .and_then(serde_json::Value::as_str)
        .ok_or_else(|| UpdateError::Unreachable("no update address is set".to_string()))?;
    let address = Url::parse(&endpoint_for(settings.channel, stable))
        .map_err(|error| UpdateError::Unreachable(error.to_string()))?;
    let test_build = allows_http(app);
    let stopping = app.clone();

    let updater = app
        .updater_builder()
        .endpoints(vec![address])
        .and_then(|builder| builder.header("User-Agent", USER_AGENT))
        .map(|builder| {
            builder
                .timeout(CHECK_TIMEOUT)
                .configure_client(move |client| client.https_only(!test_build))
                .on_before_exit(move || before_exit(&stopping))
        })
        .and_then(tauri_plugin_updater::UpdaterBuilder::build)
        .map_err(|error| UpdateError::Unreachable(error.to_string()))?;
    let found = updater
        .check()
        .await
        .map_err(|error| UpdateError::Unreachable(error.to_string()))?;

    let Some(mut update) = found else {
        return Ok(None);
    };
    vet(
        settings.channel,
        &update.version,
        &update.download_url,
        test_build,
    )?;
    update.timeout = Some(DOWNLOAD_TIMEOUT);
    Ok(Some(update))
}

/// Downloads the installer. The plugin refuses it unless the update key signed these bytes for
/// this version.
pub async fn download(update: &Update) -> Result<Vec<u8>, UpdateError> {
    use tauri_plugin_updater::Error;
    let bytes = update
        .download(|_, _| {}, || {})
        .await
        .map_err(|error| match error {
            Error::Reqwest(_) | Error::Network(_) => UpdateError::Unreachable(error.to_string()),
            other => UpdateError::Refused(other.to_string()),
        })?;
    if !bytes.starts_with(b"MZ") {
        return Err(UpdateError::Refused(
            "the download is not a Windows installer".to_string(),
        ));
    }
    Ok(bytes)
}

/// Runs before the installer is started. Nothing is switched off here, because starting can fail
/// and the app then carries on. Ending the process stops the background work, and a job in
/// progress starts again next time, as when the window is closed.
fn before_exit<R: Runtime>(app: &AppHandle<R>) {
    if let Some(db) = app.try_state::<crate::db::Db>() {
        if let Err(error) = db.checkpoint() {
            log::warn!("Could not finish writing the database before the update: {error}");
        }
    }
}

/// No update is installed while the library's database is being changed.
pub fn ready_to_install() -> Result<(), UpdateError> {
    if crate::migrations::is_migrating() {
        return Err(UpdateError::Migrating);
    }
    Ok(())
}

/// Backs up, keeps a copy of this version and runs the installer. On success the process ends.
pub fn install(
    paths: &crate::db::DbPaths,
    exe: &Path,
    product: &str,
    update: &Update,
    bytes: &[u8],
) -> Result<(), UpdateError> {
    let not_prepared = |error: AppError| UpdateError::NotPrepared(error.to_string());
    // `create` checks the copy before it gets its name, so a backup that exists can be restored.
    let backup = crate::backups::create(paths, crate::backups::BackupKind::BeforeChange)
        .map_err(not_prepared)?;
    let backup = backup
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| UpdateError::NotPrepared("the backup has no name".to_string()))?;
    let (from, to) = (&update.current_version, &update.version);
    guard::prepare(paths, exe, from, to, backup, product)
        .and_then(|()| guard::spawn(&paths.base_dir))
        .map_err(not_prepared)?;
    update.install(bytes).map_err(|error| {
        // The guard sees that nothing is pending and leaves.
        guard::clear(&paths.base_dir);
        UpdateError::NotStarted(error.to_string())
    })
}
