// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::error::AppError;
use std::path::PathBuf;

/// The environment variable that points the app at a different data directory.
pub const DATA_DIR_VARIABLE: &str = "NOTEBARN_DATA_DIR";

#[derive(Debug, Clone)]
pub struct DbPaths {
    pub base_dir: PathBuf,
    pub db_path: PathBuf,
    pub library_dir: PathBuf,
    pub backups_dir: PathBuf,
}

impl DbPaths {
    /// Where the library lives. `NOTEBARN_DATA_DIR` overrides the usual place, so the app can be
    /// run against a throwaway directory for testing without touching a real library.
    pub fn default_paths() -> Result<Self, AppError> {
        if let Some(dir) = std::env::var_os(DATA_DIR_VARIABLE).filter(|d| !d.is_empty()) {
            return Self::from_base_dir(PathBuf::from(dir));
        }
        let app_data = dirs::data_dir().ok_or_else(|| {
            AppError::Internal("Could not determine system app-data directory".to_string())
        })?;
        let base_dir = app_data.join("Notebarn");
        Self::from_base_dir(base_dir)
    }

    pub fn from_base_dir(base_dir: PathBuf) -> Result<Self, AppError> {
        let db_path = base_dir.join("notebarn.db");
        let library_dir = base_dir.join("library");
        let backups_dir = base_dir.join("backups");

        let paths = Self {
            base_dir,
            db_path,
            library_dir,
            backups_dir,
        };

        paths.ensure_dirs()?;
        Ok(paths)
    }

    pub fn ensure_dirs(&self) -> Result<(), AppError> {
        std::fs::create_dir_all(&self.base_dir)?;
        std::fs::create_dir_all(&self.library_dir)?;
        std::fs::create_dir_all(&self.backups_dir)?;
        Ok(())
    }

    pub fn db_exists(&self) -> bool {
        self.db_path.exists()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_data_directory_can_be_overridden_for_testing() {
        let dir = tempfile::tempdir().expect("tempdir");
        let target = dir.path().join("elsewhere");
        // Only this test reads the variable, so setting it here cannot disturb the others.
        std::env::set_var(DATA_DIR_VARIABLE, &target);
        let paths = DbPaths::default_paths().expect("paths");
        std::env::remove_var(DATA_DIR_VARIABLE);
        assert_eq!(paths.base_dir, target);
        assert_eq!(paths.db_path, target.join("notebarn.db"));
        assert!(paths.backups_dir.exists(), "its folders are created");
    }
}
