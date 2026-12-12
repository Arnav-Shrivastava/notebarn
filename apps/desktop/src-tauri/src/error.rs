// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("Database error: {0}")]
    Sqlite(#[from] rusqlite::Error),

    #[error("Connection pool error: {0}")]
    Pool(#[from] r2d2::Error),

    #[error("Migration failed: {0}")]
    Migration(String),

    #[error("Database schema version {db_version} is newer than supported version {app_version}")]
    DatabaseNewerVersion { db_version: i64, app_version: i64 },

    #[error("Database integrity check failed: {0}")]
    IntegrityCheckFailed(String),

    #[error("Entity '{entity}' with ID '{id}' was not found")]
    NotFound { entity: &'static str, id: String },

    #[error("Validation failed: {0}")]
    Validation(String),

    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),

    #[error("Zip error: {0}")]
    Zip(#[from] zip::result::ZipError),

    #[error("Internal error: {0}")]
    Internal(String),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct UserSafeError {
    pub code: String,
    pub message: String,
    pub recoverable: bool,
    pub suggestion: Option<String>,
}

impl From<AppError> for UserSafeError {
    fn from(err: AppError) -> Self {
        log::error!("Internal error encountered: {err:?}");

        match err {
            AppError::Sqlite(_) => Self {
                code: "DB_ERROR".to_string(),
                message: "A database error occurred while processing your request.".to_string(),
                recoverable: true,
                suggestion: Some(
                    "Try again. If the problem persists, run an integrity check or restore from a backup."
                        .to_string(),
                ),
            },
            AppError::Pool(_) => Self {
                code: "DB_POOL_BUSY".to_string(),
                message: "The database is currently busy. Please retry shortly.".to_string(),
                recoverable: true,
                suggestion: Some("Wait a moment before retrying the operation.".to_string()),
            },
            AppError::Migration(details) => {
                log::error!("Migration failure details: {details}");
                Self {
                    code: "MIGRATION_FAILED".to_string(),
                    message: "Database schema migration failed.".to_string(),
                    recoverable: true,
                    suggestion: Some(
                        "You can restore your library from a recent backup.".to_string(),
                    ),
                }
            }
            AppError::DatabaseNewerVersion {
                db_version,
                app_version,
            } => Self {
                code: "DB_NEWER_VERSION".to_string(),
                message: format!(
                    "This database (version {db_version}) was created by a newer version of Notebarn."
                ),
                recoverable: false,
                suggestion: Some(
                    format!("Please update Notebarn to the latest version to open this library (app version supports up to {app_version})."),
                ),
            },
            AppError::IntegrityCheckFailed(msg) => {
                log::error!("Integrity check failure output: {msg}");
                Self {
                    code: "DB_CORRUPTED".to_string(),
                    message: "Database integrity check detected inconsistencies in the database file."
                        .to_string(),
                    recoverable: true,
                    suggestion: Some(
                        "Restore your library from a recent backup in the backups folder.".to_string(),
                    ),
                }
            }
            AppError::NotFound { entity, .. } => Self {
                code: "NOT_FOUND".to_string(),
                message: format!("The requested {entity} could not be found."),
                recoverable: false,
                suggestion: None,
            },
            AppError::Validation(msg) => {
                // Ensure no file paths or raw user queries leak in validation messages
                let clean_msg = if msg.contains('\\') || msg.contains('/') {
                    "Invalid input provided.".to_string()
                } else {
                    msg
                };
                Self {
                    code: "VALIDATION_ERROR".to_string(),
                    message: clean_msg,
                    recoverable: false,
                    suggestion: None,
                }
            }
            AppError::Io(_) | AppError::Zip(_) => Self {
                code: "STORAGE_ERROR".to_string(),
                message: "A storage error occurred while accessing app data files.".to_string(),
                recoverable: true,
                suggestion: Some("Verify disk space and folder permissions.".to_string()),
            },
            AppError::Internal(_) => Self {
                code: "INTERNAL_ERROR".to_string(),
                message: "An unexpected error occurred.".to_string(),
                recoverable: false,
                suggestion: Some("Please try again or restart the application.".to_string()),
            },
        }
    }
}
