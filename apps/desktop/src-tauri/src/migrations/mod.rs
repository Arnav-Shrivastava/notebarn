// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::db::paths::DbPaths;
use crate::error::AppError;
use chrono::Utc;
use rusqlite::{params, Connection};
use std::collections::HashSet;
use std::sync::atomic::{AtomicUsize, Ordering};

/// A count, so that one migration run ending does not hide another.
static MIGRATING: AtomicUsize = AtomicUsize::new(0);

/// True while a database migration is being applied. No update is installed then.
pub fn is_migrating() -> bool {
    MIGRATING.load(Ordering::SeqCst) > 0
}

/// Sets the flag for as long as it lives, also when a migration fails.
struct Migrating;

impl Migrating {
    fn start() -> Self {
        MIGRATING.fetch_add(1, Ordering::SeqCst);
        Self
    }
}

impl Drop for Migrating {
    fn drop(&mut self) {
        MIGRATING.fetch_sub(1, Ordering::SeqCst);
    }
}

pub struct Migration {
    pub version: i64,
    pub name: &'static str,
    pub sql: &'static str,
}

pub const MIGRATIONS: &[Migration] = &[
    Migration {
        version: 1,
        name: "0001_initial_schema",
        sql: include_str!("../../migrations/0001_initial_schema.sql"),
    },
    Migration {
        version: 2,
        name: "0002_reference_model",
        sql: include_str!("../../migrations/0002_reference_model.sql"),
    },
    Migration {
        version: 3,
        name: "0003_metadata_resolvers",
        sql: include_str!("../../migrations/0003_metadata_resolvers.sql"),
    },
    Migration {
        version: 4,
        name: "0004_reference_status",
        sql: include_str!("../../migrations/0004_reference_status.sql"),
    },
    Migration {
        version: 5,
        name: "0005_import_source_records",
        sql: include_str!("../../migrations/0005_import_source_records.sql"),
    },
    Migration {
        version: 6,
        name: "0006_pdf_pipeline",
        sql: include_str!("../../migrations/0006_pdf_pipeline.sql"),
    },
    Migration {
        version: 7,
        name: "0007_highlight_cards",
        sql: include_str!("../../migrations/0007_highlight_cards.sql"),
    },
    Migration {
        version: 8,
        name: "0008_unified_search",
        sql: include_str!("../../migrations/0008_unified_search.sql"),
    },
    Migration {
        version: 9,
        name: "0009_duplicate_detection_and_merge",
        sql: include_str!("../../migrations/0009_duplicate_detection_and_merge.sql"),
    },
    Migration {
        version: 10,
        name: "0010_page_persistence",
        sql: include_str!("../../migrations/0010_page_persistence.sql"),
    },
    Migration {
        version: 11,
        name: "0011_link_context",
        sql: include_str!("../../migrations/0011_link_context.sql"),
    },
    Migration {
        version: 12,
        name: "0012_database_engine",
        sql: include_str!("../../migrations/0012_database_engine.sql"),
    },
    Migration {
        version: 13,
        name: "0013_builtin_references_database",
        sql: include_str!("../../migrations/0013_builtin_references_database.sql"),
    },
    Migration {
        version: 14,
        name: "0014_workflow_databases",
        sql: include_str!("../../migrations/0014_workflow_databases.sql"),
    },
    Migration {
        version: 15,
        name: "0015_canvas_model",
        sql: include_str!("../../migrations/0015_canvas_model.sql"),
    },
    Migration {
        version: 16,
        name: "0016_canvas_trash",
        sql: include_str!("../../migrations/0016_canvas_trash.sql"),
    },
    Migration {
        version: 17,
        name: "0017_ai_settings",
        sql: include_str!("../../migrations/0017_ai_settings.sql"),
    },
    Migration {
        version: 18,
        name: "0018_ai_chat",
        sql: include_str!("../../migrations/0018_ai_chat.sql"),
    },
    Migration {
        version: 19,
        name: "0019_ai_cell_provenance",
        sql: include_str!("../../migrations/0019_ai_cell_provenance.sql"),
    },
    Migration {
        version: 20,
        name: "0020_study",
        sql: include_str!("../../migrations/0020_study.sql"),
    },
    Migration {
        version: 21,
        name: "0021_collect_run",
        sql: include_str!("../../migrations/0021_collect_run.sql"),
    },
    Migration {
        version: 22,
        name: "0022_integrity_checks",
        sql: include_str!("../../migrations/0022_integrity_checks.sql"),
    },
    Migration {
        version: 23,
        name: "0023_notifications_retractions",
        sql: include_str!("../../migrations/0023_notifications_retractions.sql"),
    },
    Migration {
        version: 24,
        name: "0024_source_notes",
        sql: include_str!("../../migrations/0024_source_notes.sql"),
    },
    Migration {
        version: 25,
        name: "0025_link_check",
        sql: include_str!("../../migrations/0025_link_check.sql"),
    },
    Migration {
        version: 26,
        name: "0026_follows",
        sql: include_str!("../../migrations/0026_follows.sql"),
    },
    Migration {
        version: 27,
        name: "0027_page_icons",
        sql: include_str!("../../migrations/0027_page_icons.sql"),
    },
];

pub fn max_known_version() -> i64 {
    MIGRATIONS.iter().map(|m| m.version).max().unwrap_or(0)
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct MigrationReport {
    pub initial_version: i64,
    pub current_version: i64,
    pub applied_count: usize,
    pub backup_created: Option<String>,
}

pub fn get_applied_versions(conn: &Connection) -> Result<Vec<i64>, AppError> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            applied_at TEXT NOT NULL
        );
        "#,
    )?;

    // Backward compatibility: If legacy _sqlx_migrations table exists, sync applied versions
    let has_sqlx: bool = conn
        .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '_sqlx_migrations';")?
        .exists([])?;
    if has_sqlx {
        conn.execute_batch(
            r#"
            INSERT OR IGNORE INTO schema_migrations (version, name, applied_at)
            SELECT version, description, installed_on
            FROM _sqlx_migrations
            WHERE success = 1;
            "#,
        )?;
    }

    let mut stmt = conn.prepare("SELECT version FROM schema_migrations ORDER BY version ASC;")?;
    let rows = stmt.query_map([], |row| row.get(0))?;
    let mut versions = Vec::new();
    for v in rows {
        versions.push(v?);
    }
    Ok(versions)
}

fn apply(conn: &mut Connection, migration: &Migration) -> Result<(), AppError> {
    let tx = conn.transaction()?;
    tx.execute_batch(migration.sql).map_err(|e| {
        AppError::Migration(format!(
            "Failed to execute migration v{}: {e}",
            migration.version
        ))
    })?;
    tx.execute(
        "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?1, ?2, ?3);",
        params![migration.version, migration.name, Utc::now().to_rfc3339()],
    )?;
    tx.commit()?;
    Ok(())
}

/// Builds the schema as it was at `version` in an empty database.
pub(crate) fn apply_through(conn: &mut Connection, version: i64) -> Result<(), AppError> {
    get_applied_versions(conn)?;
    for migration in MIGRATIONS.iter().filter(|m| m.version <= version) {
        apply(conn, migration)?;
    }
    Ok(())
}

pub fn run_migrations(conn: &mut Connection, paths: &DbPaths) -> Result<MigrationReport, AppError> {
    let applied_versions = get_applied_versions(conn)?;
    let applied_set: HashSet<i64> = applied_versions.iter().copied().collect();
    let initial_version = applied_versions.last().copied().unwrap_or(0);
    let app_version = max_known_version();

    if let Some(&highest_applied) = applied_versions.iter().max() {
        if highest_applied > app_version {
            return Err(AppError::DatabaseNewerVersion {
                db_version: highest_applied,
                app_version,
            });
        }
    }

    // Pending migrations
    let pending: Vec<&Migration> = MIGRATIONS
        .iter()
        .filter(|m| !applied_set.contains(&m.version))
        .collect();

    let mut backup_created = None;

    // Per acceptance criteria:
    // "Fresh install creates the database and applies migration 1; a backup is created before later migrations"
    // If the database already had migrations applied (>0) and has new migrations to apply, create backup first.
    if initial_version > 0 && !pending.is_empty() && paths.db_path.exists() {
        match crate::backups::create(paths, crate::backups::BackupKind::BeforeChange) {
            Ok(path) => {
                backup_created = path
                    .file_name()
                    .and_then(|s| s.to_str())
                    .map(str::to_string);
            }
            Err(err) => {
                log::error!("Failed to create backup prior to migration: {err:?}");
                return Err(AppError::Migration(format!(
                    "Could not create database backup prior to migration: {err}"
                )));
            }
        }
    }

    let mut applied_count = 0;
    let _migrating = (!pending.is_empty()).then(Migrating::start);

    for migration in pending {
        log::info!(
            "Applying database migration v{}: {}",
            migration.version,
            migration.name
        );

        apply(conn, migration)?;
        applied_count += 1;
    }

    let current_version = get_applied_versions(conn)?.into_iter().max().unwrap_or(0);

    Ok(MigrationReport {
        initial_version,
        current_version,
        applied_count,
        backup_created,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_update_is_installed_while_a_migration_runs() {
        let running = Migrating::start();
        assert!(is_migrating());
        assert!(matches!(
            crate::update::ready_to_install(),
            Err(crate::update::UpdateError::Migrating)
        ));
        drop(running);
    }

    /// Imports before 1.0 stored an icon's name, which the sidebar printed as text.
    #[test]
    fn pages_imported_with_an_icon_name_get_the_emoji() {
        let mut conn = Connection::open_in_memory().expect("database");
        apply_through(&mut conn, 26).expect("the schema before the repair");
        conn.execute_batch(
            "INSERT INTO workspace (id, name, slug, created_at, updated_at, hlc) VALUES ('w', 'W', 'w', 0, 0, '0');
             INSERT INTO page (id, workspace_id, title, icon, created_at, updated_at, hlc) VALUES
               ('report', 'w', 'Import report', 'clipboard-check', 0, 0, '0'),
               ('note', 'w', 'A note', 'sticky-note', 0, 0, '0'),
               ('own', 'w', 'Mine', '🌿', 0, 0, '0'),
               ('none', 'w', 'Plain', NULL, 0, 0, '0');",
        )
        .expect("pages");

        for migration in MIGRATIONS.iter().filter(|m| m.version > 26) {
            apply(&mut conn, migration).expect("repair");
        }

        let icon = |id: &str| -> Option<String> {
            conn.query_row("SELECT icon FROM page WHERE id = ?1", [id], |row| {
                row.get(0)
            })
            .expect("page")
        };
        assert_eq!(icon("report").as_deref(), Some("📋"));
        assert_eq!(icon("note").as_deref(), Some("📝"));
        assert_eq!(icon("own").as_deref(), Some("🌿"));
        assert_eq!(icon("none"), None);
    }
}
