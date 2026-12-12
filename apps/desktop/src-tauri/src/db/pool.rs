// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use rusqlite::OpenFlags;
use std::path::PathBuf;

#[derive(Debug)]
pub struct SqliteReadConnectionManager {
    path: PathBuf,
}

impl SqliteReadConnectionManager {
    pub fn new(path: PathBuf) -> Self {
        Self { path }
    }
}

impl r2d2::ManageConnection for SqliteReadConnectionManager {
    type Connection = rusqlite::Connection;
    type Error = rusqlite::Error;

    fn connect(&self) -> Result<Self::Connection, Self::Error> {
        let conn = rusqlite::Connection::open_with_flags(
            &self.path,
            OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
        )?;

        // Apply reader pragmas
        if let Err(e) = crate::db::pragmas::apply_reader_pragmas(&conn) {
            log::error!("Error applying reader pragmas on pooled connection: {e:?}");
        }

        Ok(conn)
    }

    fn is_valid(&self, conn: &mut Self::Connection) -> Result<(), Self::Error> {
        conn.execute_batch("SELECT 1;")
    }

    fn has_broken(&self, _conn: &mut Self::Connection) -> bool {
        false
    }
}

pub type ReadPool = r2d2::Pool<SqliteReadConnectionManager>;
