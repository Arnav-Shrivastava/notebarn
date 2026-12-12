// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::db::paths::DbPaths;
use crate::db::pool::{ReadPool, SqliteReadConnectionManager};
use crate::db::pragmas::apply_writer_pragmas;
use crate::error::AppError;
use crate::migrations::{run_migrations, MigrationReport};
use chrono::Utc;
use rusqlite::Connection;
use std::sync::{Arc, Mutex};

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct IntegrityCheckResult {
    pub ok: bool,
    pub details: Vec<String>,
    pub checked_at: String,
}

#[derive(Clone)]
pub struct Db {
    paths: DbPaths,
    writer: Arc<Mutex<Connection>>,
    read_pool: ReadPool,
}

impl std::fmt::Debug for Db {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Db").field("paths", &self.paths).finish()
    }
}

impl Db {
    pub fn init(paths: DbPaths) -> Result<(Self, MigrationReport), AppError> {
        paths.ensure_dirs()?;

        // 1. Open writer connection
        let mut writer_conn = Connection::open(&paths.db_path)?;
        apply_writer_pragmas(&writer_conn)?;

        // 2. Startup quick_check if database file existed before
        // If PRAGMA quick_check fails, return recoverable error
        Self::execute_quick_check(&writer_conn)?;

        // 3. Apply migrations in a transaction with rolling backups
        let report = run_migrations(&mut writer_conn, &paths)?;

        // Checkpoint WAL to flush migration changes to base file
        let _ = writer_conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");

        // 4. Initialize read pool
        let manager = SqliteReadConnectionManager::new(paths.db_path.clone());
        let read_pool = r2d2::Pool::builder().max_size(8).build(manager)?;

        let db = Self {
            paths,
            writer: Arc::new(Mutex::new(writer_conn)),
            read_pool,
        };

        // Workspaces that existed before the workflow databases were added get them now.
        crate::db::workflow::ensure_for_all_workspaces(&db)?;

        Ok((db, report))
    }

    pub fn paths(&self) -> &DbPaths {
        &self.paths
    }

    pub fn checkpoint(&self) -> Result<(), AppError> {
        self.with_writer(|conn| {
            conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")?;
            Ok(())
        })
    }

    pub fn create_backup(&self) -> Result<std::path::PathBuf, AppError> {
        crate::backups::create(&self.paths, crate::backups::BackupKind::BeforeChange)
    }

    pub fn with_writer<F, R>(&self, f: F) -> Result<R, AppError>
    where
        F: FnOnce(&mut Connection) -> Result<R, AppError>,
    {
        let mut conn = self
            .writer
            .lock()
            .map_err(|_| AppError::Internal("Database writer lock poisoned".to_string()))?;
        f(&mut conn)
    }

    pub fn with_reader<F, R>(&self, f: F) -> Result<R, AppError>
    where
        F: FnOnce(&Connection) -> Result<R, AppError>,
    {
        let conn = self.read_pool.get()?;
        f(&conn)
    }

    fn execute_quick_check(conn: &Connection) -> Result<(), AppError> {
        let mut stmt = conn.prepare("PRAGMA quick_check;")?;
        let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
        let mut errors = Vec::new();

        for row in rows {
            let msg = row?;
            if msg.to_lowercase() != "ok" {
                errors.push(msg);
            }
        }

        if !errors.is_empty() {
            let summary = errors.join("; ");
            return Err(AppError::IntegrityCheckFailed(summary));
        }

        Ok(())
    }

    pub fn run_integrity_check(&self) -> Result<IntegrityCheckResult, AppError> {
        self.with_reader(|conn| {
            let mut stmt = conn.prepare("PRAGMA integrity_check;")?;
            let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
            let mut details = Vec::new();
            let mut ok = true;

            for row in rows {
                let msg = row?;
                if msg.to_lowercase() != "ok" {
                    ok = false;
                    details.push(msg);
                } else {
                    details.push("ok".to_string());
                }
            }

            Ok(IntegrityCheckResult {
                ok,
                details,
                checked_at: Utc::now().to_rfc3339(),
            })
        })
    }
}
