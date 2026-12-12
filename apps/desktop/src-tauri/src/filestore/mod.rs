// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::error::AppError;
use crate::models::{
    generate_hlc, generate_uuidv7, now_rfc3339, Attachment, AttachmentStatus, BlobRecord,
};
use rusqlite::{params, Connection};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Component, Path, PathBuf};

/// Lowercase hexadecimal text of a digest.
pub fn hex_lower(bytes: &[u8]) -> String {
    use std::fmt::Write;
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        let _ = write!(out, "{byte:02x}");
    }
    out
}

pub fn compute_sha256(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hex_lower(&hasher.finalize())
}

pub fn compute_file_sha256(path: &Path) -> Result<(String, u64), AppError> {
    if !path.exists() {
        return Err(AppError::NotFound {
            entity: "file",
            id: path.to_string_lossy().to_string(),
        });
    }
    let bytes = fs::read(path)?;
    let size = bytes.len() as u64;
    let hash = compute_sha256(&bytes);
    Ok((hash, size))
}

pub fn ensure_store_layout(library_dir: &Path) -> Result<(PathBuf, PathBuf), AppError> {
    let files_dir = library_dir.join("files");
    let thumbnails_dir = library_dir.join("thumbnails");
    fs::create_dir_all(&files_dir)?;
    fs::create_dir_all(&thumbnails_dir)?;
    Ok((files_dir, thumbnails_dir))
}

pub fn get_blob_storage_relpath(sha256: &str, ext: &str) -> String {
    let prefix = if sha256.len() >= 2 {
        &sha256[0..2]
    } else {
        "00"
    };
    let clean_ext = ext.trim_start_matches('.');
    if clean_ext.is_empty() {
        format!("files/{prefix}/{sha256}")
    } else {
        format!("files/{prefix}/{sha256}.{clean_ext}")
    }
}

pub fn store_file(
    library_dir: &Path,
    conn: &Connection,
    workspace_id: &str,
    source_path: &Path,
) -> Result<(BlobRecord, PathBuf, bool), AppError> {
    if !source_path.exists() {
        return Err(AppError::NotFound {
            entity: "source_file",
            id: source_path.to_string_lossy().to_string(),
        });
    }

    let bytes = fs::read(source_path)?;
    let filename = source_path
        .file_name()
        .map(|f| f.to_string_lossy().to_string())
        .unwrap_or_else(|| "document.pdf".to_string());

    let ext = source_path
        .extension()
        .map(|e| e.to_string_lossy().to_string())
        .unwrap_or_else(|| "pdf".to_string());

    let mime_type = if ext.eq_ignore_ascii_case("pdf") {
        "application/pdf".to_string()
    } else {
        "application/octet-stream".to_string()
    };

    store_bytes(
        library_dir,
        conn,
        workspace_id,
        &bytes,
        &filename,
        &mime_type,
    )
}

pub fn store_bytes(
    library_dir: &Path,
    conn: &Connection,
    workspace_id: &str,
    bytes: &[u8],
    filename: &str,
    mime_type: &str,
) -> Result<(BlobRecord, PathBuf, bool), AppError> {
    ensure_store_layout(library_dir)?;

    let sha256 = compute_sha256(bytes);
    let byte_size = bytes.len() as i64;
    let ext = Path::new(filename)
        .extension()
        .map(|e| e.to_string_lossy().to_string())
        .unwrap_or_else(|| "pdf".to_string());

    let rel_path = get_blob_storage_relpath(&sha256, &ext);
    let target_path = library_dir.join(&rel_path);

    if let Some(parent) = target_path.parent() {
        fs::create_dir_all(parent)?;
    }

    // Check if blob already exists in database
    let existing_blob: Option<BlobRecord> = conn
        .query_row(
            "SELECT id, workspace_id, sha256, byte_size, mime_type, storage_path, created_at, updated_at, deleted_at, hlc FROM blob WHERE sha256 = ?1",
            params![sha256],
            |row| {
                Ok(BlobRecord {
                    id: row.get(0)?,
                    workspace_id: row.get(1)?,
                    sha256: row.get(2)?,
                    byte_size: row.get(3)?,
                    mime_type: row.get(4)?,
                    storage_path: row.get(5)?,
                    created_at: row.get(6)?,
                    updated_at: row.get(7)?,
                    deleted_at: row.get(8)?,
                    hlc: row.get(9)?,
                })
            },
        )
        .ok();

    let is_duplicate = existing_blob.is_some() || target_path.exists();

    if !target_path.exists() {
        fs::write(&target_path, bytes)?;
    }

    // A record can point at a file that is not there, as after an earlier version's Zotero import.
    // The bytes are here now, so the record is pointed at them.
    let existing_blob = match existing_blob {
        Some(mut blob)
            if !library_path(library_dir, &blob.storage_path).is_ok_and(|p| p.is_file()) =>
        {
            conn.execute(
                "UPDATE blob SET storage_path = ?1 WHERE id = ?2",
                params![rel_path, blob.id],
            )?;
            blob.storage_path = rel_path.clone();
            Some(blob)
        }
        other => other,
    };

    let blob = match existing_blob {
        Some(b) => b,
        None => {
            let id = generate_uuidv7();
            let now = now_rfc3339();
            let hlc = generate_hlc("node0");

            let inserted = conn.execute(
                r#"
                INSERT INTO blob (
                    id, workspace_id, sha256, byte_size, mime_type, storage_path,
                    created_at, updated_at, deleted_at, hlc
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, NULL, ?9);
                "#,
                params![
                    id,
                    workspace_id,
                    sha256,
                    byte_size,
                    mime_type,
                    rel_path,
                    now,
                    now,
                    hlc
                ],
            );
            if let Err(err) = inserted {
                // A file written by this call is not kept without its record.
                if !is_duplicate {
                    let _ = fs::remove_file(&target_path);
                }
                return Err(err.into());
            }

            BlobRecord {
                id,
                workspace_id: Some(workspace_id.to_string()),
                sha256,
                byte_size,
                mime_type: mime_type.to_string(),
                storage_path: rel_path,
                created_at: now.clone(),
                updated_at: now,
                deleted_at: None,
                hlc,
            }
        }
    };

    Ok((blob, target_path, is_duplicate))
}

pub fn attach_file(
    conn: &Connection,
    library_dir: &Path,
    workspace_id: &str,
    reference_id: Option<&str>,
    source_path: &Path,
    link_mode: &str, // "copy" or "link"
) -> Result<Attachment, AppError> {
    if !source_path.exists() {
        return Err(AppError::NotFound {
            entity: "source_file",
            id: source_path.to_string_lossy().to_string(),
        });
    }

    let (content_hash, file_size) = compute_file_sha256(source_path)?;
    let filename = source_path
        .file_name()
        .map(|f| f.to_string_lossy().to_string())
        .unwrap_or_else(|| "document.pdf".to_string());

    let ext = source_path
        .extension()
        .map(|e| e.to_string_lossy().to_string())
        .unwrap_or_else(|| "pdf".to_string());

    let mime_type = if ext.eq_ignore_ascii_case("pdf") {
        "application/pdf".to_string()
    } else {
        "application/octet-stream".to_string()
    };

    let att_id = generate_uuidv7();
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    let (blob_id, stored_path, source) = if link_mode.eq_ignore_ascii_case("link") {
        // Linked attachment: original file remains in external location
        let path_str = source_path.to_string_lossy().to_string();
        (None, Some(path_str), "linked".to_string())
    } else {
        // Copied attachment: safely store into content-addressed file store
        let (blob, _, _) = store_file(library_dir, conn, workspace_id, source_path)?;
        (Some(blob.id), Some(blob.storage_path), "copied".to_string())
    };

    conn.execute(
        r#"
        INSERT INTO attachment (
            id, workspace_id, reference_id, page_id, blob_id, filename,
            mime_type, file_size, path, created_at, updated_at, deleted_at, hlc,
            attachment_type, content_hash, source, text_extraction_status
        ) VALUES (
            ?1, ?2, ?3, NULL, ?4, ?5, ?6, ?7, ?8, ?9, ?10, NULL, ?11, 'pdf', ?12, ?13, 'pending'
        );
        "#,
        params![
            att_id,
            workspace_id,
            reference_id,
            blob_id,
            filename,
            mime_type,
            file_size as i64,
            stored_path,
            now,
            now,
            hlc,
            content_hash,
            source,
        ],
    )?;

    Ok(Attachment {
        id: att_id,
        workspace_id: workspace_id.to_string(),
        reference_id: reference_id.map(str::to_string),
        page_id: None,
        blob_id,
        filename,
        mime_type,
        file_size: file_size as i64,
        path: stored_path,
        attachment_type: "pdf".to_string(),
        content_hash: Some(content_hash),
        source,
        text_extraction_status: "pending".to_string(),
        created_at: now.clone(),
        updated_at: now,
        deleted_at: None,
        hlc,
    })
}

/// A path inside the library, from a stored record. A record can come from an imported or edited
/// library, so only plain names are accepted: no `..`, no drive and no leading slash.
pub fn library_path(library_dir: &Path, relative: &str) -> Result<PathBuf, AppError> {
    let path = Path::new(relative);
    if relative.is_empty()
        || !path
            .components()
            .all(|part| matches!(part, Component::Normal(_)))
    {
        return Err(refused_path());
    }
    Ok(library_dir.join(path))
}

fn is_network_path(stored: &str) -> bool {
    stored.starts_with("\\") || stored.starts_with("//")
}

/// A linked file keeps its own place on the computer. Only a document on a local drive is opened: a
/// network path would send the person's Windows user name and password hash to whoever runs that server, and another
/// kind of file is not a paper.
pub(crate) fn linked_path(stored: &str) -> Result<PathBuf, AppError> {
    let path = PathBuf::from(stored);
    let network = is_network_path(stored);
    let document = path.extension().and_then(|e| e.to_str()).is_some_and(|e| {
        ["pdf", "epub", "html", "htm"]
            .iter()
            .any(|kind| e.eq_ignore_ascii_case(kind))
    });
    if network || !document {
        return Err(refused_path());
    }
    Ok(path)
}

fn refused_path() -> AppError {
    AppError::Validation("This attachment points somewhere Notebarn will not open.".to_string())
}

pub fn resolve_attachment_disk_path(
    library_dir: &Path,
    conn: &Connection,
    attachment_id: &str,
) -> Result<PathBuf, AppError> {
    let (path_col, blob_id): (Option<String>, Option<String>) = conn.query_row(
        "SELECT path, blob_id FROM attachment WHERE id = ?1",
        params![attachment_id],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?;

    if let Some(ref bid) = blob_id {
        let storage_path: Option<String> = conn
            .query_row(
                "SELECT storage_path FROM blob WHERE id = ?1",
                params![bid],
                |row| row.get(0),
            )
            .ok();

        if let Some(sp) = storage_path {
            return library_path(library_dir, &sp);
        }
    }

    if let Some(ref p) = path_col {
        // A Windows network path is not "absolute" to macOS or Linux, and is refused there too.
        return if is_network_path(p) || Path::new(p).is_absolute() {
            linked_path(p)
        } else {
            library_path(library_dir, p)
        };
    }

    Err(AppError::NotFound {
        entity: "attachment_path",
        id: attachment_id.to_string(),
    })
}

type AttachmentRow = (
    String,
    String,
    Option<String>,
    Option<String>,
    i64,
    Option<String>,
    String,
    String,
);

pub fn check_attachment_status(
    conn: &Connection,
    library_dir: &Path,
    attachment_id: &str,
) -> Result<AttachmentStatus, AppError> {
    let row: AttachmentRow = conn.query_row(
        "SELECT id, filename, path, blob_id, file_size, content_hash, source, text_extraction_status FROM attachment WHERE id = ?1",
        params![attachment_id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?)),
    )?;

    let target_disk_path = resolve_attachment_disk_path(library_dir, conn, attachment_id).ok();
    let exists = target_disk_path
        .as_ref()
        .map(|p| p.exists())
        .unwrap_or(false);

    Ok(AttachmentStatus {
        attachment_id: row.0,
        filename: row.1,
        exists_on_disk: exists,
        is_missing: !exists,
        storage_path: target_disk_path.map(|p| p.to_string_lossy().to_string()),
        file_size: row.4,
        content_hash: row.5,
        source: row.6,
        text_extraction_status: row.7,
    })
}

pub fn relink_attachment(
    conn: &Connection,
    library_dir: &Path,
    attachment_id: &str,
    new_path: &Path,
) -> Result<AttachmentStatus, AppError> {
    if !new_path.exists() {
        return Err(AppError::NotFound {
            entity: "relink_file",
            id: new_path.to_string_lossy().to_string(),
        });
    }

    let (hash, size) = compute_file_sha256(new_path)?;
    let now = now_rfc3339();
    let new_path_str = new_path.to_string_lossy().to_string();

    conn.execute(
        r#"
        UPDATE attachment
        SET path = ?1, file_size = ?2, content_hash = ?3, updated_at = ?4
        WHERE id = ?5;
        "#,
        params![new_path_str, size as i64, hash, now, attachment_id],
    )?;

    check_attachment_status(conn, library_dir, attachment_id)
}

#[cfg(test)]
mod tests {
    use super::{library_path, linked_path};
    use std::path::Path;

    #[test]
    fn a_stored_path_stays_inside_the_library() {
        let library = Path::new("library");
        assert!(library_path(library, "files/ab/abcdef.pdf").is_ok());
        for escape in [
            "../notebarn.db",
            "files/../../notebarn.db",
            "/etc/passwd",
            "",
            #[cfg(windows)]
            "C:\\Windows\\win.ini",
            #[cfg(windows)]
            "..\\notebarn.db",
        ] {
            assert!(library_path(library, escape).is_err(), "{escape}");
        }
    }

    #[test]
    fn a_linked_file_must_be_a_local_document() {
        assert!(linked_path("C:/Papers/a.PDF").is_ok());
        for refused in [
            "\\\\attacker.example\\share\\a.pdf",
            "//attacker.example/share/a.pdf",
            "\\\\?\\C:\\a.pdf",
            "C:/Users/someone/.ssh/id_rsa",
            "C:/Users/someone/notes.txt",
        ] {
            assert!(linked_path(refused).is_err(), "{refused}");
        }
    }
}
