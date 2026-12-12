// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The commands the interface calls for source notes and journal lists. The only requests are the
//! DOAJ download and "Look for a published version", both on the person's action.

use std::path::PathBuf;

use serde::Serialize;
use tauri::State;
use ts_rs::TS;

use super::doaj::{self, HttpDoajSource};
use super::lists::{self, JournalList, ListKind, NewList};
use super::lookup::{self, Asked};
use super::notes::{self, Kind, NotesView};
use crate::db::Db;
use crate::error::{AppError, UserSafeError};
use crate::resolvers::transport::ReqwestTransport;
use crate::retraction::download::ListSource;

fn path_of(db: &Db) -> PathBuf {
    lists::lists_path(&db.paths().library_dir)
}

#[tauri::command]
pub async fn list_journal_lists(db: State<'_, Db>) -> Result<Vec<JournalList>, UserSafeError> {
    Ok(lists::all(&path_of(&db)))
}

/// What the person is told before the DOAJ list is downloaded.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "DoajDownloadPlan")]
pub struct DownloadPlan {
    pub host: String,
    /// The host the download is sent on to.
    pub file_host: String,
    /// The size the server reports, in bytes, when it does.
    #[ts(optional)]
    pub size_bytes: Option<f64>,
}

/// Runs work that reads or writes the journal lists or every reference away from the threads that
/// answer other commands, so a large library does not freeze the window.
async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, AppError> + Send + 'static,
) -> Result<T, UserSafeError> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| AppError::Internal(format!("The journal lists could not be updated: {e}")))?
        .map_err(Into::into)
}

/// Asks how big the file is (a request for its first byte), so the person can decide.
#[tauri::command]
pub async fn plan_doaj_download() -> Result<DownloadPlan, UserSafeError> {
    let probe = HttpDoajSource::new()
        .probe()
        .await
        .map_err(|e| AppError::Validation(doaj::DoajError::from(e).to_string()))?;
    Ok(DownloadPlan {
        host: "doaj.org".to_string(),
        file_host: doaj::FILE_HOST.to_string(),
        size_bytes: probe.content_length.map(|n| n as f64),
    })
}

#[tauri::command]
pub async fn download_doaj_list(db: State<'_, Db>) -> Result<JournalList, UserSafeError> {
    let list = doaj::download(
        &HttpDoajSource::new(),
        &path_of(&db),
        chrono::Utc::now().date_naive(),
        lists::DOAJ_MIN_ROWS,
    )
    .await
    .map_err(|e| AppError::Validation(e.to_string()))?;
    let db = db.inner().clone();
    blocking(move || notes::refresh_all(&db)).await?;
    Ok(list)
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "ImportedJournalList")]
pub struct Imported {
    pub list: JournalList,
    /// Lines that could not be used.
    pub skipped: u32,
}

/// Imports a list from the text of a file the person chose. Makes no request.
#[tauri::command]
pub async fn import_journal_list(
    db: State<'_, Db>,
    name: String,
    source_url: String,
    list_date: String,
    content: String,
) -> Result<Imported, UserSafeError> {
    if content.len() > lists::MAX_IMPORT_BYTES {
        return Err(AppError::Validation(
            "That file is larger than 8 MB. Split it into smaller lists.".into(),
        )
        .into());
    }
    let path = path_of(&db);
    let db = db.inner().clone();
    blocking(move || {
        let parsed = lists::parse_import(&content);
        let list = lists::add(
            &path,
            &NewList {
                kind: ListKind::Imported,
                name: &name,
                source_url: &source_url,
                list_date: &list_date,
            },
            &parsed.rows,
        )?;
        notes::refresh_all(&db)?;
        Ok(Imported {
            list,
            skipped: parsed.skipped,
        })
    })
    .await
}

#[tauri::command]
pub async fn remove_journal_list(db: State<'_, Db>, list_id: String) -> Result<(), UserSafeError> {
    let path = path_of(&db);
    let db = db.inner().clone();
    blocking(move || {
        lists::remove(&path, &list_id)?;
        notes::refresh_all(&db)
    })
    .await
}

#[tauri::command]
pub async fn get_source_notes(
    db: State<'_, Db>,
    reference_id: String,
) -> Result<NotesView, UserSafeError> {
    Ok(notes::view(&db, &reference_id)?)
}

/// Works out the notes of a workspace again, for the Library column. Returns how many changed.
#[tauri::command]
pub async fn refresh_source_notes(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<u32, UserSafeError> {
    let db = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || notes::refresh(&db, &workspace_id, None, true))
        .await
        .map_err(|e| AppError::Internal(format!("Source notes could not be worked out: {e}")))?
        .map_err(Into::into)
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "PublishedLookup")]
pub struct Lookup {
    pub asked: Vec<Asked>,
    pub found: bool,
}

#[tauri::command]
pub async fn look_for_published_version(
    db: State<'_, Db>,
    reference_id: String,
) -> Result<Lookup, UserSafeError> {
    let item = db.with_reader(|conn| notes::load_item(conn, &reference_id))?;
    if item.doi.is_none() && item.arxiv_id.is_none() {
        return Err(AppError::Validation(
            "Add the DOI or arXiv id of this preprint first, then look again.".into(),
        )
        .into());
    }
    let settings = crate::db::settings::get_resolver_settings(&db)?;
    let transport = ReqwestTransport::new(&settings.contact_email, settings.timeout_seconds);
    let looked = lookup::look(
        &transport,
        &settings,
        item.doi.as_deref(),
        item.arxiv_id.as_deref(),
    )
    .await;
    if let Some(published) = &looked.published {
        db.with_writer(|conn| notes::record_published(conn, &item, published))?;
    }
    Ok(Lookup {
        found: looked.published.is_some(),
        asked: looked.asked,
    })
}

#[tauri::command]
pub async fn link_preprint_versions(
    db: State<'_, Db>,
    preprint_id: String,
    published_id: String,
) -> Result<(), UserSafeError> {
    Ok(notes::link(&db, &preprint_id, &published_id)?)
}

#[tauri::command]
pub async fn unlink_preprint_versions(
    db: State<'_, Db>,
    preprint_id: String,
    published_id: String,
) -> Result<(), UserSafeError> {
    Ok(notes::unlink(&db, &preprint_id, &published_id)?)
}

#[tauri::command]
pub async fn dismiss_source_note(
    db: State<'_, Db>,
    reference_id: String,
    kind: Kind,
    key: String,
) -> Result<String, UserSafeError> {
    db.with_writer(|conn| notes::dismiss(conn, &reference_id, kind, &key))
        .map_err(Into::into)
}
