// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The whole library as one file that the app can read back: a zip holding a manifest, the
//! database and the library's files. The format is described in `docs/export-format.md`.
//!
//! Reading one back treats it as hostile. It is unpacked into a staging folder and checked there,
//! and the library is only touched at the next start, after the current one has been backed up.

use crate::backups::restore::{schema_version, set_aside, RestoreNotice};
use crate::backups::{copy_database, files_under, snapshot};
use crate::db::paths::DbPaths;
use crate::error::AppError;
use crate::filestore::{hex_lower, library_path, linked_path, store_file};
use crate::importers::{DROP_FTS_TRIGGERS_SQL, RECREATE_FTS_TRIGGERS_SQL};
use crate::migrations::{apply_through, max_known_version};
use crate::models::now_rfc3339;
use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

const FORMAT: &str = "notebarn-export";
const FORMAT_VERSION: u32 = 1;
const DATABASE: &str = "database.sqlite";
const MANIFEST: &str = "manifest.json";
const EXPORT_WORK: &str = "export_tmp";
const STAGING: &str = "import_staging";
const READY: &str = "ready";
const MAX_MANIFEST_BYTES: u64 = 256 * 1024 * 1024;
/// An export may unpack to this many times its own size, plus the slack. Text and databases
/// shrink a few times over; a zip built to fill the disk shrinks thousands of times.
const MAX_EXPANSION: u64 = 200;
const EXPANSION_SLACK: u64 = 1024 * 1024 * 1024;

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Manifest {
    format: String,
    format_version: u32,
    app_version: String,
    schema_version: i64,
    created_at: String,
    references: i64,
    attachments: i64,
    files: Vec<Entry>,
    #[serde(default)]
    linked_files: Vec<LinkedFile>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Entry {
    path: String,
    sha256: String,
    size_bytes: u64,
}

/// A file the library links to in the person's own folders, carried in the export.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LinkedFile {
    attachment_id: String,
    path: String,
}

/// The manifest of the first "full backup" zips, which can still be imported.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FirstManifest {
    database_sha256: String,
    database_size_bytes: u64,
    files: Vec<FirstEntry>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FirstEntry {
    relative_path: String,
    sha256: String,
    size_bytes: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct LibraryExportSummary {
    pub references: u32,
    pub attachments: u32,
    /// Files carried in the export, the database not counted.
    pub files: u32,
    /// Files the library refers to that could not be found, so the export does not hold them.
    pub missing_files: u32,
}

fn invalid(message: &str) -> AppError {
    AppError::Validation(message.to_string())
}

fn damaged() -> AppError {
    invalid("This export is damaged or incomplete. Your library was not changed.")
}

/// Copies and returns the SHA-256 and length of what was copied.
fn copy_hashing(mut from: impl Read, mut to: impl Write) -> io::Result<(String, u64)> {
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 128 * 1024];
    let mut total = 0u64;
    loop {
        let read = from.read(&mut buffer)?;
        if read == 0 {
            return Ok((hex_lower(&hasher.finalize()), total));
        }
        hasher.update(&buffer[..read]);
        to.write_all(&buffer[..read])?;
        total += read as u64;
    }
}

/// A name that is the same file on every system and stays in the folder it is put in.
fn is_safe_name(name: &str) -> bool {
    if matches!(name, "" | "." | "..") || name.ends_with(['.', ' ']) {
        return false;
    }
    if name
        .chars()
        .any(|c| c.is_control() || "\\/:*?\"<>|".contains(c))
    {
        return false;
    }
    let stem = name.split('.').next().unwrap_or_default().trim_end();
    let stem = stem.to_ascii_uppercase();
    let numbered_device = stem.len() == 4
        && (stem.starts_with("COM") || stem.starts_with("LPT"))
        && stem.ends_with(|c: char| c.is_ascii_digit());
    !numbered_device && !matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
}

/// Where an entry may be unpacked, relative to the staging folder. Anything else is refused.
fn entry_target(path: &str) -> Option<PathBuf> {
    let parts: Vec<&str> = path.split('/').collect();
    let allowed = match parts.as_slice() {
        [only] => *only == DATABASE,
        ["library", rest @ ..] => !rest.is_empty() && rest.iter().all(|part| is_safe_name(part)),
        ["linked", id, name] => is_safe_name(id) && is_safe_name(name),
        _ => false,
    };
    allowed.then(|| parts.iter().collect())
}

fn is_already_compressed(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|ext| {
            ["pdf", "epub", "png", "jpg", "jpeg", "webp"]
                .iter()
                .any(|kind| ext.eq_ignore_ascii_case(kind))
        })
}

fn add_file(zip: &mut ZipWriter<File>, name: String, source: &Path) -> Result<Entry, AppError> {
    let size = fs::metadata(source)?.len();
    let method = if is_already_compressed(source) {
        CompressionMethod::Stored
    } else {
        CompressionMethod::Deflated
    };
    let options = SimpleFileOptions::default()
        .compression_method(method)
        .large_file(size >= u64::from(u32::MAX) - EXPANSION_SLACK);
    zip.start_file(name.as_str(), options)?;
    let (sha256, size_bytes) = copy_hashing(File::open(source)?, zip)?;
    Ok(Entry {
        path: name,
        sha256,
        size_bytes,
    })
}

/// Files that are only part of a write in progress, or belong to an open database.
fn is_transient(name: &str) -> bool {
    [".partial", ".tmp", "-wal", "-shm", "-journal"]
        .iter()
        .any(|end| name.ends_with(end))
}

/// The library's files as entry names and where to read them. An open database is copied through
/// SQLite first, so that the copy is whole.
fn library_files(paths: &DbPaths, work: &Path) -> Result<Vec<(String, PathBuf)>, AppError> {
    let mut found = Vec::new();
    for file in files_under(&paths.library_dir)? {
        let Ok(relative) = file.strip_prefix(&paths.library_dir) else {
            continue;
        };
        let name = format!("library/{}", relative.to_string_lossy().replace('\\', "/"));
        if is_transient(&name) {
            continue;
        }
        if entry_target(&name).is_none() {
            log::warn!("A file in the library has a name an export cannot hold; it was left out");
            continue;
        }
        if name.ends_with(".sqlite") {
            let copy = work.join(format!("{}.sqlite", found.len()));
            match copy_database(&file, &copy) {
                Ok(()) => found.push((name, copy)),
                // Everything under index/ is made again when it is missing.
                Err(error) => log::warn!("An index was left out of the export: {error}"),
            }
        } else {
            found.push((name, file));
        }
    }
    found.sort();
    Ok(found)
}

struct Linked {
    attachment_id: String,
    name: String,
    source: PathBuf,
}

/// The linked files that are there to be carried, and how many are not.
fn linked_files(conn: &Connection) -> Result<(Vec<Linked>, u32), AppError> {
    let mut statement = conn.prepare(
        "SELECT id, path, filename FROM attachment
         WHERE blob_id IS NULL AND path IS NOT NULL ORDER BY id",
    )?;
    let rows = statement
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut carried = Vec::new();
    let mut missing = 0;
    for (attachment_id, path, filename) in rows {
        let source = Path::new(&path)
            .is_absolute()
            .then(|| linked_path(&path).ok())
            .flatten()
            .filter(|source| source.is_file());
        let Some(source) = source else {
            missing += 1;
            continue;
        };
        let extension = source.extension().and_then(|e| e.to_str()).unwrap_or("pdf");
        let name = if is_safe_name(&filename) && filename.ends_with(extension) {
            filename
        } else {
            format!("file.{extension}")
        };
        if is_safe_name(&attachment_id) {
            carried.push(Linked {
                attachment_id,
                name,
                source,
            });
        } else {
            missing += 1;
        }
    }
    Ok((carried, missing))
}

fn write_export(
    paths: &DbPaths,
    work: &Path,
    partial: &Path,
) -> Result<LibraryExportSummary, AppError> {
    let database = work.join(DATABASE);
    snapshot(&paths.db_path, &database)?;

    let conn = Connection::open_with_flags(&database, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    let count = |sql: &str| conn.query_row(sql, [], |row| row.get::<_, i64>(0));
    let references = count("SELECT count(*) FROM reference WHERE deleted_at IS NULL")?;
    let attachments = count("SELECT count(*) FROM attachment WHERE deleted_at IS NULL")?;

    let mut missing = 0;
    let mut statement = conn.prepare("SELECT storage_path FROM blob")?;
    for stored in statement.query_map([], |row| row.get::<_, String>(0))? {
        if !library_path(&paths.library_dir, &stored?).is_ok_and(|file| file.is_file()) {
            missing += 1;
        }
    }
    let (linked, missing_linked) = linked_files(&conn)?;

    let mut zip = ZipWriter::new(File::create(partial)?);
    let mut files = vec![add_file(&mut zip, DATABASE.to_string(), &database)?];
    for (name, source) in library_files(paths, work)? {
        files.push(add_file(&mut zip, name, &source)?);
    }
    let mut linked_entries = Vec::new();
    for file in linked {
        let path = format!("linked/{}/{}", file.attachment_id, file.name);
        files.push(add_file(&mut zip, path.clone(), &file.source)?);
        linked_entries.push(LinkedFile {
            attachment_id: file.attachment_id,
            path,
        });
    }

    let manifest = Manifest {
        format: FORMAT.to_string(),
        format_version: FORMAT_VERSION,
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        schema_version: schema_version(&database)?,
        created_at: now_rfc3339(),
        references,
        attachments,
        files,
        linked_files: linked_entries,
    };
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    zip.start_file(MANIFEST, options)?;
    serde_json::to_writer_pretty(&mut zip, &manifest)
        .map_err(|e| AppError::Internal(format!("Failed to write the manifest: {e}")))?;
    zip.finish()?.sync_all()?;

    let small = |n: i64| u32::try_from(n).unwrap_or(u32::MAX);
    Ok(LibraryExportSummary {
        references: small(references),
        attachments: small(attachments),
        files: u32::try_from(manifest.files.len() - 1).unwrap_or(u32::MAX),
        missing_files: missing + missing_linked,
    })
}

/// Writes the whole library to `destination`. The file takes its name only once it is complete.
pub fn export(paths: &DbPaths, destination: &Path) -> Result<LibraryExportSummary, AppError> {
    let work = paths.base_dir.join(EXPORT_WORK);
    let _ = fs::remove_dir_all(&work);
    fs::create_dir_all(&work)?;
    let mut partial = destination.as_os_str().to_os_string();
    partial.push(".partial");
    let partial = PathBuf::from(partial);

    let written = write_export(paths, &work, &partial).and_then(|summary| {
        fs::rename(&partial, destination)?;
        Ok(summary)
    });
    let _ = fs::remove_dir_all(&work);
    if written.is_err() {
        let _ = fs::remove_file(&partial);
    }
    written
}

fn read_manifest(archive: &mut ZipArchive<File>) -> Result<Manifest, AppError> {
    let not_an_export = || invalid("This file is not a Notebarn export.");
    let mut text = Vec::new();
    archive
        .by_name(MANIFEST)
        .map_err(|_| not_an_export())?
        .take(MAX_MANIFEST_BYTES)
        .read_to_end(&mut text)?;
    let value: serde_json::Value = serde_json::from_slice(&text).map_err(|_| damaged())?;

    if value.get("format").and_then(|f| f.as_str()) == Some(FORMAT) {
        let newer = value
            .get("formatVersion")
            .and_then(serde_json::Value::as_u64)
            .is_some_and(|version| version > u64::from(FORMAT_VERSION));
        if newer {
            return Err(invalid(
                "This export was made by a newer version of Notebarn. Update the app first.",
            ));
        }
        return serde_json::from_value(value).map_err(|_| damaged());
    }

    let first: FirstManifest = serde_json::from_value(value).map_err(|_| not_an_export())?;
    let mut files = vec![Entry {
        path: DATABASE.to_string(),
        sha256: first.database_sha256,
        size_bytes: first.database_size_bytes,
    }];
    files.extend(
        first
            .files
            .into_iter()
            .filter(|file| file.relative_path.starts_with("library/"))
            .map(|file| Entry {
                path: file.relative_path,
                sha256: file.sha256,
                size_bytes: file.size_bytes,
            }),
    );
    Ok(Manifest {
        format: FORMAT.to_string(),
        format_version: FORMAT_VERSION,
        app_version: String::new(),
        schema_version: 0,
        created_at: String::new(),
        references: 0,
        attachments: 0,
        files,
        linked_files: Vec::new(),
    })
}

/// Unpacks every entry the manifest lists into `staging`, each no larger than the manifest says
/// and matching its checksum.
fn unpack(
    archive: &mut ZipArchive<File>,
    manifest: &Manifest,
    archive_bytes: u64,
    staging: &Path,
) -> Result<(), AppError> {
    let limit = archive_bytes
        .saturating_mul(MAX_EXPANSION)
        .saturating_add(EXPANSION_SLACK);
    let mut total = 0u64;
    let mut seen = HashSet::new();
    let mut targets = Vec::with_capacity(manifest.files.len());
    for entry in &manifest.files {
        let target = entry_target(&entry.path).ok_or_else(|| {
            invalid("This export names a file outside the library. It was not imported.")
        })?;
        // Two names that differ only in case are one file on most computers.
        if !seen.insert(entry.path.to_lowercase()) {
            return Err(damaged());
        }
        total = total.saturating_add(entry.size_bytes);
        targets.push(staging.join(target));
    }
    if total > limit {
        return Err(invalid(
            "This export would unpack to far more than its size. It was not imported.",
        ));
    }

    for (entry, target) in manifest.files.iter().zip(targets) {
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)?;
        }
        let packed = archive.by_name(&entry.path).map_err(|_| damaged())?;
        let mut out = File::create_new(&target)?;
        let (sha256, size) =
            copy_hashing(packed.take(entry.size_bytes + 1), &mut out).map_err(|_| damaged())?;
        if size != entry.size_bytes || sha256 != entry.sha256 {
            return Err(damaged());
        }
    }
    Ok(())
}

type SchemaObject = (String, String, String);

/// The parts of a database that run SQL by themselves: triggers, views and virtual tables.
fn active_objects(conn: &Connection) -> Result<Vec<SchemaObject>, AppError> {
    let mut statement = conn.prepare(
        "SELECT type, name, sql FROM sqlite_master
         WHERE type IN ('trigger', 'view')
            OR (type = 'table' AND upper(ltrim(sql)) LIKE 'CREATE VIRTUAL%')",
    )?;
    let objects = statement
        .query_map([], |row| {
            let sql: String = row.get(2)?;
            let sql = sql.split_whitespace().collect::<Vec<_>>().join(" ");
            Ok((row.get(0)?, row.get(1)?, sql.replace(" IF NOT EXISTS", "")))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(objects)
}

/// Every active object Notebarn itself creates up to `version`.
fn expected_objects(version: i64) -> Result<HashSet<SchemaObject>, AppError> {
    let mut reference = Connection::open_in_memory()?;
    apply_through(&mut reference, version)?;
    let mut expected: HashSet<SchemaObject> = active_objects(&reference)?.into_iter().collect();
    // A bulk import takes the search triggers down and puts them back in these words.
    if version >= 2 {
        reference.execute_batch(DROP_FTS_TRIGGERS_SQL)?;
        reference.execute_batch(RECREATE_FTS_TRIGGERS_SQL)?;
        expected.extend(active_objects(&reference)?);
    }
    Ok(expected)
}

/// Refuses a database that is not Notebarn's, is damaged, is from a newer version, or carries SQL
/// of its own that would run when the app uses it.
fn check_database(database: &Path) -> Result<(), AppError> {
    let not_ours = || invalid("The database in this export is not a Notebarn library.");
    {
        let conn = Connection::open_with_flags(database, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        conn.execute_batch("PRAGMA trusted_schema = OFF;")?;
        let tables: i64 = conn
            .query_row(
                "SELECT count(*) FROM sqlite_master
                 WHERE type = 'table' AND name IN ('schema_migrations', 'workspace')",
                [],
                |row| row.get(0),
            )
            .map_err(|_| damaged())?;
        if tables != 2 {
            return Err(not_ours());
        }
    }
    let version = schema_version(database)?;
    let app_version = max_known_version();
    if version > app_version {
        return Err(AppError::DatabaseNewerVersion {
            db_version: version,
            app_version,
        });
    }
    if version < 1 {
        return Err(not_ours());
    }
    let expected = expected_objects(version)?;
    let conn = Connection::open_with_flags(database, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    conn.execute_batch("PRAGMA trusted_schema = OFF;")?;
    if !active_objects(&conn)?
        .iter()
        .all(|object| expected.contains(object))
    {
        return Err(invalid(
            "The database in this export has been altered. It was not imported.",
        ));
    }
    drop(conn);
    crate::backups::verify(database)
}

fn has_table(conn: &Connection, name: &str) -> Result<bool, AppError> {
    Ok(conn.query_row(
        "SELECT count(*) > 0 FROM sqlite_master WHERE type = 'table' AND name = ?1",
        params![name],
        |row| row.get(0),
    )?)
}

/// Points each linked attachment at a file this computer has: the original where it still is and
/// is the same file, otherwise the carried copy, taken into the library.
fn place_linked_files(
    conn: &Connection,
    manifest: &Manifest,
    staging: &Path,
) -> Result<(), AppError> {
    let listed: HashSet<&str> = manifest.files.iter().map(|e| e.path.as_str()).collect();
    for linked in &manifest.linked_files {
        if !linked.path.starts_with("linked/") || !listed.contains(linked.path.as_str()) {
            return Err(damaged());
        }
        let Some(target) = entry_target(&linked.path) else {
            return Err(damaged());
        };
        let carried = staging.join(target);
        let row: Option<(String, Option<String>)> = conn
            .query_row(
                "SELECT workspace_id, path FROM attachment WHERE id = ?1 AND blob_id IS NULL",
                params![linked.attachment_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;
        let Some((workspace_id, original)) = row else {
            continue;
        };
        let carried_hash = crate::filestore::compute_file_sha256(&carried)?.0;
        let still_there = original
            .as_deref()
            .filter(|path| Path::new(path).is_absolute())
            .and_then(|path| linked_path(path).ok())
            .is_some_and(|path| {
                crate::filestore::compute_file_sha256(&path)
                    .is_ok_and(|(hash, _)| hash == carried_hash)
            });
        if still_there {
            continue;
        }
        let (blob, _, _) = store_file(&staging.join("library"), conn, &workspace_id, &carried)?;
        conn.execute(
            "UPDATE attachment
             SET blob_id = ?2, path = ?3, source = 'copied', content_hash = ?4, file_size = ?5
             WHERE id = ?1",
            params![
                linked.attachment_id,
                blob.id,
                blob.storage_path,
                blob.sha256,
                blob.byte_size
            ],
        )?;
    }
    Ok(())
}

/// Whether an index holds nothing that would run by itself, beyond its own vector table.
fn is_plain_index(database: &Path) -> bool {
    let check = || -> Result<bool, AppError> {
        let conn = Connection::open_with_flags(database, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        conn.execute_batch("PRAGMA trusted_schema = OFF;")?;
        Ok(active_objects(&conn)?.iter().all(|(kind, name, sql)| {
            kind == "table" && name == "embedding_vec" && sql.contains("USING vec0(")
        }))
    };
    check().unwrap_or(false)
}

fn fill_staging(source: &Path, staging: &Path) -> Result<(), AppError> {
    let file = File::open(source)?;
    let archive_bytes = file.metadata()?.len();
    let mut archive =
        ZipArchive::new(file).map_err(|_| invalid("This file is not a Notebarn export."))?;
    let manifest = read_manifest(&mut archive)?;
    unpack(&mut archive, &manifest, archive_bytes, staging)?;

    let database = staging.join(DATABASE);
    if !database.is_file() {
        return Err(damaged());
    }
    check_database(&database)?;
    {
        let conn = Connection::open(&database)?;
        // "Don't ask again" was said on the computer the export came from, not on this one.
        if has_table(&conn, "ai_workspace_setting")? {
            conn.execute(
                "UPDATE ai_workspace_setting SET skip_preview_destination = NULL",
                [],
            )?;
        }
        place_linked_files(&conn, &manifest, staging)?;
        conn.query_row("PRAGMA journal_mode = DELETE", [], |row| {
            row.get::<_, String>(0)
        })?;
    }
    let _ = fs::remove_dir_all(staging.join("linked"));
    for file in files_under(&staging.join("library").join("index"))? {
        if file.extension().is_some_and(|e| e == "sqlite") && !is_plain_index(&file) {
            log::warn!("An index in the export was not used; it will be made again");
            fs::remove_file(file)?;
        }
    }
    fs::write(staging.join(READY), "")?;
    Ok(())
}

/// Unpacks and checks an export, ready to take the library's place at the next start. The library
/// is not touched.
pub fn stage_import(paths: &DbPaths, source: &Path) -> Result<(), AppError> {
    let staging = paths.base_dir.join(STAGING);
    let _ = fs::remove_dir_all(&staging);
    fs::create_dir_all(&staging)?;
    let filled = fill_staging(source, &staging);
    if filled.is_err() {
        let _ = fs::remove_dir_all(&staging);
    }
    filled
}

/// Moves the staged files whose place in the library passes `wanted`.
fn move_files(
    paths: &DbPaths,
    staging: &Path,
    wanted: impl Fn(&Path) -> bool,
) -> Result<(), AppError> {
    let root = staging.join("library");
    for file in files_under(&root)? {
        let Ok(relative) = file.strip_prefix(&root) else {
            continue;
        };
        if !wanted(relative) {
            continue;
        }
        let target = paths.library_dir.join(relative);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)?;
        }
        if target.extension().is_some_and(|e| e == "sqlite") {
            for suffix in ["-wal", "-shm"] {
                let mut sidecar = target.as_os_str().to_os_string();
                sidecar.push(suffix);
                let _ = fs::remove_file(sidecar);
            }
        }
        fs::rename(&file, &target)?;
    }
    Ok(())
}

fn put_in_place(paths: &DbPaths, staging: &Path) -> Result<(), AppError> {
    let is_stored = |relative: &Path| relative.starts_with("files");
    // Stored files are named by their content, so adding them changes nothing in the library
    // that is there now. The database goes in last: until then nothing has been replaced.
    move_files(paths, staging, is_stored)?;
    set_aside(paths)?;
    fs::rename(staging.join(DATABASE), &paths.db_path)?;
    move_files(paths, staging, |relative| !is_stored(relative))
}

/// Carries out an import that was staged and checked, if there is one. Nothing may hold the
/// database open. The library as it was is kept as a backup.
pub fn apply_import(paths: &DbPaths) -> Option<RestoreNotice> {
    let staging = paths.base_dir.join(STAGING);
    // Removed first, so that an import that fails is not tried again at every start.
    if fs::remove_file(staging.join(READY)).is_err() {
        let _ = fs::remove_dir_all(&staging);
        return None;
    }
    let applied = put_in_place(paths, &staging);
    if let Err(error) = &applied {
        log::error!("The import failed: {error}");
    }
    let _ = fs::remove_dir_all(&staging);
    Some(RestoreNotice {
        restored: applied.is_ok(),
        imported: true,
    })
}
