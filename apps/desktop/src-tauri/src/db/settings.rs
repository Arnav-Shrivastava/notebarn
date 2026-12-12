// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::db::databases::NODE_ID;
use crate::db::Db;
use crate::error::AppError;
use crate::models::{generate_hlc, generate_uuidv7, now_rfc3339};
use crate::resolvers::types::ResolverSettings;
use rusqlite::{params, OptionalExtension};

const RESOLVER_SETTINGS_KEY: &str = "metadata.resolver_settings";

/// The metadata lookup settings, or the defaults when none were saved or the saved value cannot be
/// read.
pub fn get_resolver_settings(db: &Db) -> Result<ResolverSettings, AppError> {
    db.with_reader(|conn| {
        let raw: Option<String> = conn
            .query_row(
                "SELECT value_json FROM settings \
                 WHERE workspace_id IS NULL AND key = ?1 AND deleted_at IS NULL",
                params![RESOLVER_SETTINGS_KEY],
                |r| r.get(0),
            )
            .optional()?;
        let mut settings: ResolverSettings = raw
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default();
        // Before Phase 7 every user sent one shared address, and no screen could change it.
        if settings.contact_email.trim() == crate::resolvers::types::RETIRED_SHARED_EMAIL {
            settings.contact_email.clear();
        }
        Ok(settings)
    })
}

/// Saves the metadata lookup settings, replacing any saved before.
pub fn save_resolver_settings(db: &Db, settings: &ResolverSettings) -> Result<(), AppError> {
    let json = serde_json::to_string(settings)
        .map_err(|e| AppError::Internal(format!("Failed to serialize resolver settings: {e}")))?;
    db.with_writer(|conn| {
        let now = now_rfc3339();
        conn.execute(
            "INSERT INTO settings (id, workspace_id, key, value_json, created_at, updated_at, hlc) \
             VALUES (?1, NULL, ?2, ?3, ?4, ?4, ?5) \
             ON CONFLICT(coalesce(workspace_id, '__GLOBAL__'), key) DO UPDATE SET \
                 value_json = excluded.value_json, updated_at = excluded.updated_at, \
                 deleted_at = NULL, hlc = excluded.hlc",
            params![
                generate_uuidv7(),
                RESOLVER_SETTINGS_KEY,
                json,
                now,
                generate_hlc(NODE_ID)
            ],
        )?;
        Ok(())
    })
}

/// An app-wide yes/no setting, or `None` when it was never saved.
pub fn get_global_flag(db: &Db, key: &str) -> Result<Option<bool>, AppError> {
    db.with_reader(|conn| {
        let raw: Option<String> = conn
            .query_row(
                "SELECT value_json FROM settings \
                 WHERE workspace_id IS NULL AND key = ?1 AND deleted_at IS NULL",
                params![key],
                |r| r.get(0),
            )
            .optional()?;
        Ok(raw.and_then(|text| serde_json::from_str(&text).ok()))
    })
}

/// Saves an app-wide yes/no setting.
pub fn set_global_flag(db: &Db, key: &str, value: bool) -> Result<(), AppError> {
    db.with_writer(|conn| {
        let now = now_rfc3339();
        conn.execute(
            "INSERT INTO settings (id, workspace_id, key, value_json, created_at, updated_at, hlc) \
             VALUES (?1, NULL, ?2, ?3, ?4, ?4, ?5) \
             ON CONFLICT(coalesce(workspace_id, '__GLOBAL__'), key) DO UPDATE SET \
                 value_json = excluded.value_json, updated_at = excluded.updated_at, \
                 deleted_at = NULL, hlc = excluded.hlc",
            params![
                generate_uuidv7(),
                key,
                if value { "true" } else { "false" },
                now,
                generate_hlc(NODE_ID)
            ],
        )?;
        Ok(())
    })
}

/// An app-wide setting stored as JSON, or `None` when it was never saved or cannot be read.
pub fn get_global_json<T: serde::de::DeserializeOwned>(
    db: &Db,
    key: &str,
) -> Result<Option<T>, AppError> {
    db.with_reader(|conn| {
        let raw: Option<String> = conn
            .query_row(
                "SELECT value_json FROM settings                  WHERE workspace_id IS NULL AND key = ?1 AND deleted_at IS NULL",
                params![key],
                |r| r.get(0),
            )
            .optional()?;
        Ok(raw.and_then(|text| serde_json::from_str(&text).ok()))
    })
}

/// Saves an app-wide setting as JSON.
pub fn set_global_json<T: serde::Serialize>(db: &Db, key: &str, value: &T) -> Result<(), AppError> {
    let json = serde_json::to_string(value)
        .map_err(|e| AppError::Internal(format!("Failed to serialize a setting: {e}")))?;
    db.with_writer(|conn| {
        let now = now_rfc3339();
        conn.execute(
            "INSERT INTO settings (id, workspace_id, key, value_json, created_at, updated_at, hlc)              VALUES (?1, NULL, ?2, ?3, ?4, ?4, ?5)              ON CONFLICT(coalesce(workspace_id, '__GLOBAL__'), key) DO UPDATE SET                  value_json = excluded.value_json, updated_at = excluded.updated_at,                  deleted_at = NULL, hlc = excluded.hlc",
            params![generate_uuidv7(), key, json, now, generate_hlc(NODE_ID)],
        )?;
        Ok(())
    })
}
