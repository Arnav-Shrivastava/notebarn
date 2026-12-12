// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Files and folders the person chose.
//!
//! The page cannot name a file on the computer. It asks for one, this module opens the system's
//! dialog, and a command that takes a path accepts it only if the person picked it there, in this
//! session, for that purpose. Script that got into the page could therefore not read, overwrite or
//! import anything the person did not hand over, and a file chosen to be read cannot be turned
//! into a place to write.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Deserialize;
use tauri::{Runtime, State};
use tauri_plugin_dialog::{DialogExt, FilePath};

use crate::error::{AppError, UserSafeError};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PathPurpose {
    /// A bibliography file to import.
    ImportFile,
    /// A Zotero data folder to import.
    ZoteroFolder,
    /// Where to save an export of the library.
    ExportDestination,
    /// An export to restore.
    ExportSource,
}

#[derive(Default)]
pub struct PickedPaths {
    picked: Mutex<HashSet<(PathPurpose, PathBuf)>>,
}

impl PickedPaths {
    pub fn grant(&self, purpose: PathPurpose, path: PathBuf) {
        self.picked
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert((purpose, path));
    }

    /// `path` as a path, if the person chose it for `purpose`.
    pub fn check(&self, purpose: PathPurpose, path: &str) -> Result<PathBuf, AppError> {
        let path = PathBuf::from(path);
        let granted = self
            .picked
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .contains(&(purpose, path.clone()));
        if granted {
            Ok(path)
        } else {
            Err(AppError::Validation(
                "Choose the file or folder again, then retry.".to_string(),
            ))
        }
    }
}

/// The name offered when saving an export.
fn export_file_name(today: &str) -> String {
    format!("notebarn-export-{today}.zip")
}

/// Opens the dialog for `purpose` and remembers what the person chose. `None` when they close it.
#[tauri::command]
pub async fn choose_path<R: Runtime>(
    app: tauri::AppHandle<R>,
    picked: State<'_, PickedPaths>,
    purpose: PathPurpose,
) -> Result<Option<String>, UserSafeError> {
    let dialog = app.dialog().file();
    // The blocking forms are meant for a thread other than the window's, which a command is on.
    let chosen: Option<FilePath> = match purpose {
        PathPurpose::ZoteroFolder => dialog.blocking_pick_folder(),
        PathPurpose::ImportFile => dialog
            .add_filter("Bibliography", &["bib", "ris", "json", "xml", "txt", "csv"])
            .add_filter("All files", &["*"])
            .blocking_pick_file(),
        PathPurpose::ExportSource => dialog
            .add_filter("Notebarn export", &["zip"])
            .blocking_pick_file(),
        PathPurpose::ExportDestination => {
            let today = chrono::Local::now().format("%Y-%m-%d").to_string();
            dialog
                .add_filter("Notebarn export", &["zip"])
                .set_file_name(export_file_name(&today))
                .blocking_save_file()
        }
    };
    let Some(chosen) = chosen else {
        return Ok(None);
    };
    let path = chosen
        .into_path()
        .map_err(|_| AppError::Validation("That location cannot be used.".to_string()))?;
    let text = text_of(&path)?;
    picked.grant(purpose, path);
    Ok(Some(text))
}

/// A path as text the page can hold and give back unchanged.
fn text_of(path: &Path) -> Result<String, AppError> {
    path.to_str().map(str::to_string).ok_or_else(|| {
        AppError::Validation("That file's name cannot be read. Rename it and retry.".to_string())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_chosen_path_is_accepted_and_only_for_its_purpose() {
        let picked = PickedPaths::default();
        assert!(picked
            .check(PathPurpose::ImportFile, "C:/Users/someone/secret.txt")
            .is_err());

        picked.grant(
            PathPurpose::ImportFile,
            PathBuf::from("C:/Papers/library.bib"),
        );
        assert!(picked
            .check(PathPurpose::ImportFile, "C:/Papers/library.bib")
            .is_ok());
        // Chosen to be read: it cannot become a place to write, or a different file.
        for (purpose, path) in [
            (PathPurpose::ExportDestination, "C:/Papers/library.bib"),
            (PathPurpose::ImportFile, "C:/Papers/other.bib"),
            (PathPurpose::ImportFile, "C:/Papers/../library.bib"),
            (PathPurpose::ImportFile, "C:/Papers"),
        ] {
            assert!(picked.check(purpose, path).is_err(), "{path}");
        }
    }

    /// The dialog plugin replaces `window.confirm` and `window.alert` with asynchronous ones. A
    /// `confirm` used in an `if` would then always say yes, so the page must not use either.
    #[test]
    fn the_page_asks_for_confirmation_with_its_own_dialogs() {
        fn check(folder: &Path) {
            for entry in std::fs::read_dir(folder).unwrap() {
                let path = entry.unwrap().path();
                if path.is_dir() {
                    check(&path);
                } else if path.extension().is_some_and(|e| e == "ts" || e == "tsx") {
                    let text = std::fs::read_to_string(&path).unwrap();
                    for call in ["window.confirm", "window.alert"] {
                        assert!(!text.contains(call), "{} uses {call}", path.display());
                    }
                }
            }
        }
        let root = Path::new(env!("CARGO_MANIFEST_DIR"));
        check(&root.join("..").join("src"));
        check(&root.join("../../../packages/ui/src"));
    }
}
