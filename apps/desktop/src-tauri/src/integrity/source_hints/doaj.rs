// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Downloading the DOAJ journal list, only on the person's action. The request carries nothing
//! about the library: it is a plain GET of one public file.
//!
//! `doaj.org/csv` answers with a redirect to the file in DOAJ's storage at Amazon, so both hosts
//! are in the host list and a redirect anywhere else is not followed. The storage refuses a
//! request for headers only, so the size is read from a request for the first byte.
//!
//! The journal metadata is CC0 (DOAJ terms, version 1.6, read on 2026-12-08).

use std::path::Path;
use std::time::Duration;

use super::lists::{self, JournalList, ListKind, NewList};
use crate::retraction::download::{DownloadError, Fetched, ListSource, Probe, Validators};

pub const LIST_URL: &str = "https://doaj.org/csv";
/// Where `doaj.org/csv` sends the download (seen on 2026-12-08).
pub const FILE_HOST: &str = "doaj-live-journal-csv.s3.amazonaws.com";
/// No download may be larger than this. The file was 26 MB on 2026-12-08.
pub const MAX_BYTES: u64 = 200 * 1024 * 1024;

pub struct HttpDoajSource {
    client: reqwest::Client,
    url: String,
}

impl HttpDoajSource {
    pub fn new() -> Self {
        Self::with_url(LIST_URL)
    }

    /// The same, for another address. Only a test calls it, to read what a request carries.
    pub fn with_url(url: &str) -> Self {
        let first_host = url::Url::parse(url)
            .ok()
            .and_then(|u| u.host_str().map(str::to_string))
            .unwrap_or_default();
        let redirect = reqwest::redirect::Policy::custom(move |attempt| {
            let host = attempt.url().host_str().unwrap_or("");
            if (host == first_host || host == FILE_HOST) && attempt.previous().len() < 5 {
                attempt.follow()
            } else {
                attempt.stop()
            }
        });
        let client = reqwest::Client::builder()
            .user_agent(crate::resolvers::transport::user_agent(""))
            .connect_timeout(Duration::from_secs(20))
            .read_timeout(Duration::from_secs(60))
            .redirect(redirect)
            .build()
            .unwrap_or_default();
        Self {
            client,
            url: url.to_string(),
        }
    }
}

impl Default for HttpDoajSource {
    fn default() -> Self {
        Self::new()
    }
}

fn header(resp: &reqwest::Response, name: reqwest::header::HeaderName) -> Option<String> {
    resp.headers()
        .get(name)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string)
}

fn unreachable(_: reqwest::Error) -> DownloadError {
    DownloadError::Unreachable
}

#[async_trait::async_trait]
impl ListSource for HttpDoajSource {
    async fn probe(&self) -> Result<Probe, DownloadError> {
        let resp = self
            .client
            .get(&self.url)
            .header(reqwest::header::RANGE, "bytes=0-0")
            .send()
            .await
            .map_err(unreachable)?;
        if !resp.status().is_success() {
            return Err(DownloadError::Server(resp.status().as_u16()));
        }
        // "bytes 0-0/26097161" for a part; a server that ignores the range sends the length.
        let total = header(&resp, reqwest::header::CONTENT_RANGE)
            .and_then(|range| range.rsplit('/').next().and_then(|n| n.trim().parse().ok()));
        let content_length = total.or_else(|| {
            (resp.status() == reqwest::StatusCode::OK)
                .then(|| resp.content_length())
                .flatten()
        });
        Ok(Probe {
            content_length,
            etag: header(&resp, reqwest::header::ETAG),
            last_modified: header(&resp, reqwest::header::LAST_MODIFIED),
        })
    }

    async fn fetch(&self, to: &Path, _have: &Validators) -> Result<Fetched, DownloadError> {
        use std::io::Write;
        let mut resp = self
            .client
            .get(&self.url)
            .send()
            .await
            .map_err(unreachable)?;
        if !resp.status().is_success() {
            return Err(DownloadError::Server(resp.status().as_u16()));
        }
        if resp.content_length().is_some_and(|n| n > MAX_BYTES) {
            return Err(DownloadError::TooLarge);
        }
        let etag = header(&resp, reqwest::header::ETAG);
        let last_modified = header(&resp, reqwest::header::LAST_MODIFIED);
        let disk = |e: std::io::Error| DownloadError::Disk(e.to_string());
        let mut file = std::fs::File::create(to).map_err(disk)?;
        let mut bytes = 0u64;
        while let Some(chunk) = resp.chunk().await.map_err(unreachable)? {
            bytes += chunk.len() as u64;
            if bytes > MAX_BYTES {
                return Err(DownloadError::TooLarge);
            }
            file.write_all(&chunk).map_err(disk)?;
        }
        file.flush().map_err(disk)?;
        Ok(Fetched::Saved {
            etag,
            last_modified,
            bytes,
        })
    }
}

#[derive(Debug, thiserror::Error)]
pub enum DoajError {
    #[error("The DOAJ journal list could not be downloaded. {0}")]
    Download(#[from] DownloadError),
    #[error("The downloaded file was not used, and your earlier list is unchanged. {0}")]
    Unusable(String),
}

/// The date of the file: what the server says it was last changed, or the day it was downloaded.
fn file_date(last_modified: Option<&str>, today: chrono::NaiveDate) -> String {
    last_modified
        .and_then(|text| chrono::DateTime::parse_from_rfc2822(text).ok())
        .map(|moment| moment.date_naive())
        .unwrap_or(today)
        .format("%Y-%m-%d")
        .to_string()
}

/// Downloads the list and replaces the one on this computer when the new one is whole. Any failure
/// leaves the old list as it was. `min_rows` is [`lists::DOAJ_MIN_ROWS`] outside tests.
pub async fn download(
    source: &dyn ListSource,
    lists_path: &Path,
    today: chrono::NaiveDate,
    min_rows: usize,
) -> Result<JournalList, DoajError> {
    if let Some(dir) = lists_path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| DownloadError::Disk(e.to_string()))?;
    }
    let part = lists_path.with_extension("doaj.part");
    let _ = std::fs::remove_file(&part);
    let result = async {
        let fetched = source.fetch(&part, &Validators::default()).await?;
        let Fetched::Saved { last_modified, .. } = fetched else {
            return Err(DoajError::Unusable("The server sent no file.".into()));
        };
        let parsed = lists::parse_doaj(&part).map_err(DoajError::Unusable)?;
        if parsed.rows.len() < min_rows {
            return Err(DoajError::Unusable(format!(
                "It has only {} journals; the real list has many thousands.",
                parsed.rows.len()
            )));
        }
        lists::add(
            lists_path,
            &NewList {
                kind: ListKind::Doaj,
                name: lists::DOAJ_LIST_NAME,
                source_url: LIST_URL,
                list_date: &file_date(last_modified.as_deref(), today),
            },
            &parsed.rows,
        )
        .map_err(|e| DoajError::Unusable(e.to_string()))
    }
    .await;
    let _ = std::fs::remove_file(&part);
    result
}
