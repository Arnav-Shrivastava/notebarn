// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::error::AppError;
use rusqlite::Connection;

pub const BUSY_TIMEOUT_MS: u32 = 5000;

pub fn apply_writer_pragmas(conn: &Connection) -> Result<(), AppError> {
    conn.execute_batch(&format!(
        r#"
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;
        PRAGMA synchronous = NORMAL;
        PRAGMA busy_timeout = {BUSY_TIMEOUT_MS};
        "#
    ))?;
    Ok(())
}

pub fn apply_reader_pragmas(conn: &Connection) -> Result<(), AppError> {
    conn.execute_batch(&format!(
        r#"
        PRAGMA foreign_keys = ON;
        PRAGMA synchronous = NORMAL;
        PRAGMA busy_timeout = {BUSY_TIMEOUT_MS};
        "#
    ))?;
    Ok(())
}
