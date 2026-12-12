// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Whether to look for new versions, and which ones. Kept in a small file beside the library, not
//! in the database, so it does not travel with a backup or an export to another computer.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::error::AppError;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "UpdateChannel")]
pub enum Channel {
    #[default]
    Stable,
    Beta,
}

/// Everything is off until the person turns it on.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(rename = "UpdateSettings")]
pub struct UpdateSettings {
    pub check_automatically: bool,
    pub channel: Channel,
}

/// The folder for everything the updater keeps.
pub fn folder(base_dir: &Path) -> PathBuf {
    base_dir.join("updates")
}

fn file(base_dir: &Path) -> PathBuf {
    folder(base_dir).join("settings.json")
}

/// A missing or unreadable file means the settings were never turned on.
pub fn load(base_dir: &Path) -> UpdateSettings {
    fs::read(file(base_dir))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

pub fn save(base_dir: &Path, settings: UpdateSettings) -> Result<(), AppError> {
    fs::create_dir_all(folder(base_dir))?;
    let json = serde_json::to_vec_pretty(&settings)
        .map_err(|error| AppError::Internal(error.to_string()))?;
    fs::write(file(base_dir), json)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_are_off_until_the_person_turns_them_on() {
        let base = tempfile::tempdir().expect("tempdir");
        assert_eq!(load(base.path()), UpdateSettings::default());
        assert!(!load(base.path()).check_automatically);

        let on = UpdateSettings {
            check_automatically: true,
            channel: Channel::Beta,
        };
        save(base.path(), on).expect("save");
        assert_eq!(load(base.path()), on);

        fs::write(file(base.path()), b"not json").expect("damage");
        assert_eq!(load(base.path()), UpdateSettings::default());
    }
}
