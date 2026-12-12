// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The person's AI choices: the app-wide switch and the per-workspace settings (migration 17).
//!
//! Migration 17 also has a `mode` column and a `skip_preview_destination` that can say `hosted`,
//! from the time Notebarn offered hosted AI. The `mode` column is never read or written now, and
//! a stored `hosted` in `skip_preview_destination` counts as "ask", never as consent.
//!
//! The app-wide switch is a `settings` row with no workspace, written here directly rather than
//! through `db/settings.rs`, which belongs to the metadata lookups.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::models;
use super::AiError;
use crate::db::databases::NODE_ID;
use crate::db::Db;
use crate::models::{generate_hlc, generate_uuidv7, now_rfc3339};

const APP_SWITCH_KEY: &str = "ai_app_enabled";

/// What `skip_preview_destination` holds when the person chose "Don't ask again". Any other value
/// (an old `hosted`, say) means the preview is shown.
const OWN_KEY: &str = "own_key";

/// "Use AI in Notebarn". On by default (P-3): with no key saved, nothing can run anyway.
pub fn app_enabled(db: &Db) -> Result<bool, AiError> {
    db.with_reader(|conn| {
        let raw: Option<String> = conn
            .query_row(
                "SELECT value_json FROM settings \
                 WHERE workspace_id IS NULL AND key = ?1 AND deleted_at IS NULL",
                params![APP_SWITCH_KEY],
                |r| r.get(0),
            )
            .optional()?;
        Ok(raw
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or(true))
    })
    .map_err(Into::into)
}

pub fn set_app_enabled(db: &Db, enabled: bool) -> Result<(), AiError> {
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
                APP_SWITCH_KEY,
                serde_json::to_string(&enabled).unwrap_or_else(|_| "true".to_string()),
                now,
                generate_hlc(NODE_ID)
            ],
        )?;
        Ok(())
    })
    .map_err(Into::into)
}

/// What the person chose for one workspace.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AiWorkspaceSettings {
    pub workspace_id: String,
    pub ai_enabled: bool,
    pub model: Option<String>,
    /// True when this workspace chose "Don't ask again": requests are sent without a preview.
    pub skip_preview: bool,
}

impl AiWorkspaceSettings {
    fn defaults(workspace_id: &str) -> Self {
        Self {
            workspace_id: workspace_id.to_string(),
            ai_enabled: false,
            model: None,
            skip_preview: false,
        }
    }
}

/// A change to a workspace's settings. Left out means unchanged.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceAiPatch {
    pub ai_enabled: Option<bool>,
    pub model: Option<String>,
    /// True turns the preview back on ("Ask before sending").
    pub ask_before_sending: Option<bool>,
}

fn read(
    conn: &Connection,
    workspace_id: &str,
) -> Result<Option<AiWorkspaceSettings>, rusqlite::Error> {
    conn.query_row(
        "SELECT ai_enabled, model, skip_preview_destination FROM ai_workspace_setting \
         WHERE workspace_id = ?1 AND deleted_at IS NULL",
        params![workspace_id],
        |r| {
            Ok(AiWorkspaceSettings {
                workspace_id: workspace_id.to_string(),
                ai_enabled: r.get::<_, i64>(0)? != 0,
                model: r.get(1)?,
                skip_preview: r.get::<_, Option<String>>(2)?.as_deref() == Some(OWN_KEY),
            })
        },
    )
    .optional()
}

pub fn get_workspace(db: &Db, workspace_id: &str) -> Result<AiWorkspaceSettings, AiError> {
    db.with_reader(|conn| {
        Ok(
            read(conn, workspace_id)?
                .unwrap_or_else(|| AiWorkspaceSettings::defaults(workspace_id)),
        )
    })
    .map_err(Into::into)
}

fn workspace_exists(conn: &Connection, workspace_id: &str) -> Result<bool, rusqlite::Error> {
    conn.query_row(
        "SELECT 1 FROM workspace WHERE id = ?1 AND deleted_at IS NULL",
        params![workspace_id],
        |_| Ok(()),
    )
    .optional()
    .map(|found| found.is_some())
}

fn write(conn: &Connection, settings: &AiWorkspaceSettings) -> Result<(), rusqlite::Error> {
    let now = now_rfc3339();
    let updated = conn.execute(
        "UPDATE ai_workspace_setting SET ai_enabled = ?2, model = ?3, \
         skip_preview_destination = ?4, updated_at = ?5, hlc = ?6 \
         WHERE workspace_id = ?1 AND deleted_at IS NULL",
        params![
            settings.workspace_id,
            i64::from(settings.ai_enabled),
            settings.model,
            settings.skip_preview.then_some(OWN_KEY),
            now,
            generate_hlc(NODE_ID)
        ],
    )?;
    if updated == 0 {
        conn.execute(
            "INSERT INTO ai_workspace_setting (id, workspace_id, ai_enabled, model, \
             skip_preview_destination, created_at, updated_at, hlc) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6, ?7)",
            params![
                generate_uuidv7(),
                settings.workspace_id,
                i64::from(settings.ai_enabled),
                settings.model,
                settings.skip_preview.then_some(OWN_KEY),
                now,
                generate_hlc(NODE_ID)
            ],
        )?;
    }
    Ok(())
}

pub fn update_workspace(
    db: &Db,
    workspace_id: &str,
    patch: &WorkspaceAiPatch,
) -> Result<AiWorkspaceSettings, AiError> {
    if let Some(model) = &patch.model {
        if !models::is_known(model) {
            return Err(AiError::Invalid(
                "That model is not on the list. Choose one from Settings, AI.".to_string(),
            ));
        }
    }
    let patch = patch.clone();
    db.with_writer(|conn| {
        if !workspace_exists(conn, workspace_id)? {
            return Err(crate::error::AppError::NotFound {
                entity: "workspace",
                id: workspace_id.to_string(),
            });
        }
        let mut settings = read(conn, workspace_id)?
            .unwrap_or_else(|| AiWorkspaceSettings::defaults(workspace_id));
        if let Some(enabled) = patch.ai_enabled {
            settings.ai_enabled = enabled;
        }
        if let Some(model) = patch.model {
            settings.model = Some(model);
        }
        if patch.ask_before_sending == Some(true) {
            settings.skip_preview = false;
        }
        write(conn, &settings)?;
        Ok(settings)
    })
    .map_err(Into::into)
}

/// "Don't ask again" in one workspace.
pub(super) fn set_skip_preview(db: &Db, workspace_id: &str) -> Result<(), AiError> {
    db.with_writer(|conn| {
        let mut settings = read(conn, workspace_id)?
            .unwrap_or_else(|| AiWorkspaceSettings::defaults(workspace_id));
        settings.skip_preview = true;
        write(conn, &settings)?;
        Ok(())
    })
    .map_err(Into::into)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::models;
    use crate::db::DbPaths;
    use crate::models::CreateWorkspaceInput;

    pub(crate) fn test_db() -> (Db, String, tempfile::TempDir) {
        let dir = tempfile::tempdir().unwrap();
        let (db, _) = Db::init(DbPaths::from_base_dir(dir.path().to_path_buf()).unwrap()).unwrap();
        let ws = crate::db::workspaces::create_workspace(
            &db,
            CreateWorkspaceInput {
                name: "Test".into(),
                slug: None,
                icon: None,
                description: None,
            },
        )
        .unwrap();
        (db, ws.id, dir)
    }

    #[test]
    fn app_switch_is_on_by_default_and_remembers_off() {
        let (db, _, _dir) = test_db();
        assert!(app_enabled(&db).unwrap());
        set_app_enabled(&db, false).unwrap();
        assert!(!app_enabled(&db).unwrap());
        set_app_enabled(&db, true).unwrap();
        assert!(app_enabled(&db).unwrap());
    }

    #[test]
    fn a_workspace_starts_with_ai_off_and_asks_before_sending() {
        let (db, ws, _dir) = test_db();
        let settings = get_workspace(&db, &ws).unwrap();
        assert!(!settings.ai_enabled);
        assert!(!settings.skip_preview);
    }

    #[test]
    fn dont_ask_again_is_remembered_until_ask_before_sending() {
        let (db, ws, _dir) = test_db();
        set_skip_preview(&db, &ws).unwrap();
        assert!(get_workspace(&db, &ws).unwrap().skip_preview);
        let after = update_workspace(
            &db,
            &ws,
            &WorkspaceAiPatch {
                ask_before_sending: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        assert!(!after.skip_preview);
        assert!(!get_workspace(&db, &ws).unwrap().skip_preview);
    }

    #[test]
    fn a_dont_ask_again_stored_for_hosted_ai_is_not_consent() {
        // A library from the time hosted AI existed can hold `hosted` here. It must show the
        // preview, because the person never agreed to skip it for their own key.
        let (db, ws, _dir) = test_db();
        update_workspace(
            &db,
            &ws,
            &WorkspaceAiPatch {
                ai_enabled: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        db.with_writer(|conn| {
            conn.execute(
                "UPDATE ai_workspace_setting SET mode = 'hosted', \
                 skip_preview_destination = 'hosted' WHERE workspace_id = ?1",
                params![ws],
            )?;
            Ok(())
        })
        .unwrap();
        let settings = get_workspace(&db, &ws).unwrap();
        assert!(settings.ai_enabled);
        assert!(!settings.skip_preview);
    }

    #[test]
    fn a_dont_ask_again_stored_for_the_own_key_still_counts() {
        let (db, ws, _dir) = test_db();
        db.with_writer(|conn| {
            let now = now_rfc3339();
            conn.execute(
                "INSERT INTO ai_workspace_setting (id, workspace_id, ai_enabled, mode, \
                 skip_preview_destination, created_at, updated_at, hlc) \
                 VALUES (?1, ?2, 1, 'own_key', 'own_key', ?3, ?3, ?4)",
                params![generate_uuidv7(), ws, now, generate_hlc(NODE_ID)],
            )?;
            Ok(())
        })
        .unwrap();
        assert!(get_workspace(&db, &ws).unwrap().skip_preview);
    }

    #[test]
    fn an_unknown_model_or_workspace_is_refused() {
        let (db, ws, _dir) = test_db();
        let bad_model = WorkspaceAiPatch {
            model: Some("not-a-model".into()),
            ..Default::default()
        };
        assert!(update_workspace(&db, &ws, &bad_model).is_err());
        let good = WorkspaceAiPatch {
            model: Some(models::DEFAULT_MODEL.into()),
            ..Default::default()
        };
        assert!(update_workspace(&db, "missing", &good).is_err());
        assert!(update_workspace(&db, &ws, &good).is_ok());
    }
}
