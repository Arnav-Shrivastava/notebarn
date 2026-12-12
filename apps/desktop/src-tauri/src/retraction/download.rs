// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Downloading the Retraction Watch list, only on the person's action or on the schedule they
//! turned on. The request carries nothing about the library: it is a plain GET of one public file.
//!
//! The file goes to a temporary place first and replaces the list only when it is whole (see
//! `list_file::build`). A refresh asks the server whether the file changed (`If-None-Match` or
//! `If-Modified-Since`) and keeps the old list when anything fails.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::Duration;

use super::list_file::{self, BuildError, ListInfo, ListReader, Source, PLAUSIBLE_MIN_ROWS};
use crate::error::AppError;

/// The list, as the raw file in the public repository Crossref keeps for it. The address and the
/// size were read on 2026-12-04 (68,558,182 bytes, an `ETag` and no `Last-Modified`).
pub const LIST_URL: &str =
    "https://gitlab.com/crossref/retraction-watch-data/-/raw/main/retraction_watch.csv";

/// No download may be larger than this. The real list is about 70 MB.
pub const MAX_BYTES: u64 = 400 * 1024 * 1024;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Probe {
    pub content_length: Option<u64>,
    pub etag: Option<String>,
    pub last_modified: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Validators {
    pub etag: Option<String>,
    pub last_modified: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Fetched {
    NotModified,
    Saved {
        etag: Option<String>,
        last_modified: Option<String>,
        bytes: u64,
    },
}

#[derive(Debug, Clone, thiserror::Error, PartialEq, Eq)]
pub enum DownloadError {
    /// The computer is offline or the server could not be reached.
    #[error("The retraction list could not be reached. Check your internet connection.")]
    Unreachable,
    #[error("The server answered with an error ({0}).")]
    Server(u16),
    #[error("The file is larger than expected, so it was not saved.")]
    TooLarge,
    #[error("The file could not be saved on this computer: {0}")]
    Disk(String),
}

#[async_trait::async_trait]
pub trait ListSource: Send + Sync {
    /// Asks the server for the file's size, without downloading it.
    async fn probe(&self) -> Result<Probe, DownloadError>;
    /// Downloads the file to `to`, unless the server says it has not changed.
    async fn fetch(&self, to: &Path, have: &Validators) -> Result<Fetched, DownloadError>;
}

/// The real source: one public file over https.
pub struct HttpListSource {
    client: reqwest::Client,
    url: String,
}

impl HttpListSource {
    pub fn new() -> Self {
        Self::with_url(LIST_URL)
    }

    /// The same, for another address. Only a test calls it, to read what a request carries.
    pub fn with_url(url: &str) -> Self {
        let client = reqwest::Client::builder()
            .user_agent(crate::resolvers::transport::user_agent(""))
            .connect_timeout(Duration::from_secs(20))
            .read_timeout(Duration::from_secs(60))
            .build()
            .unwrap_or_default();
        Self {
            client,
            url: url.to_string(),
        }
    }
}

impl Default for HttpListSource {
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
impl ListSource for HttpListSource {
    async fn probe(&self) -> Result<Probe, DownloadError> {
        let resp = self
            .client
            .head(&self.url)
            .send()
            .await
            .map_err(unreachable)?;
        if !resp.status().is_success() {
            return Err(DownloadError::Server(resp.status().as_u16()));
        }
        Ok(Probe {
            content_length: header(&resp, reqwest::header::CONTENT_LENGTH)
                .and_then(|v| v.trim().parse().ok()),
            etag: header(&resp, reqwest::header::ETAG),
            last_modified: header(&resp, reqwest::header::LAST_MODIFIED),
        })
    }

    async fn fetch(&self, to: &Path, have: &Validators) -> Result<Fetched, DownloadError> {
        let mut request = self.client.get(&self.url);
        if let Some(etag) = &have.etag {
            request = request.header(reqwest::header::IF_NONE_MATCH, etag);
        } else if let Some(date) = &have.last_modified {
            request = request.header(reqwest::header::IF_MODIFIED_SINCE, date);
        }
        let mut resp = request.send().await.map_err(unreachable)?;
        if resp.status() == reqwest::StatusCode::NOT_MODIFIED {
            return Ok(Fetched::NotModified);
        }
        if !resp.status().is_success() {
            return Err(DownloadError::Server(resp.status().as_u16()));
        }
        if resp.content_length().is_some_and(|n| n > MAX_BYTES) {
            return Err(DownloadError::TooLarge);
        }
        let etag = header(&resp, reqwest::header::ETAG);
        let last_modified = header(&resp, reqwest::header::LAST_MODIFIED);
        let mut file = std::fs::File::create(to).map_err(|e| DownloadError::Disk(e.to_string()))?;
        let mut bytes = 0u64;
        while let Some(chunk) = resp.chunk().await.map_err(unreachable)? {
            bytes += chunk.len() as u64;
            if bytes > MAX_BYTES {
                return Err(DownloadError::TooLarge);
            }
            file.write_all(&chunk)
                .map_err(|e| DownloadError::Disk(e.to_string()))?;
        }
        file.flush()
            .map_err(|e| DownloadError::Disk(e.to_string()))?;
        Ok(Fetched::Saved {
            etag,
            last_modified,
            bytes,
        })
    }
}

#[derive(Debug, thiserror::Error)]
pub enum RefreshError {
    #[error(transparent)]
    Download(#[from] DownloadError),
    #[error("The downloaded file was not used, and your earlier list is unchanged. {0}")]
    Unusable(String),
}

impl From<AppError> for RefreshError {
    fn from(e: AppError) -> Self {
        Self::Unusable(e.to_string())
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum Refreshed {
    /// The server said the file is the same; the list on this computer is unchanged.
    NotModified,
    Updated(ListInfo),
}

fn part_path(list: &Path) -> PathBuf {
    list.with_extension("download.part")
}

/// Downloads the list and replaces the one on this computer when the new one is whole. Any failure
/// leaves the old list as it was. `force` asks for the whole file even if the server says it has
/// not changed.
pub async fn refresh(
    source: &dyn ListSource,
    list_path: &Path,
    now_rfc3339: &str,
    force: bool,
    min_rows: usize,
) -> Result<Refreshed, RefreshError> {
    if let Some(dir) = list_path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| DownloadError::Disk(e.to_string()))?;
    }
    let have = if force {
        Validators::default()
    } else {
        ListReader::open(list_path)
            .and_then(|l| l.info())
            .map(|i| Validators {
                etag: i.etag,
                last_modified: i.last_modified,
            })
            .unwrap_or_default()
    };
    let part = part_path(list_path);
    let _ = std::fs::remove_file(&part);
    let fetched = source.fetch(&part, &have).await;
    let (etag, last_modified, bytes) = match fetched {
        Ok(Fetched::NotModified) => return Ok(Refreshed::NotModified),
        Ok(Fetched::Saved {
            etag,
            last_modified,
            bytes,
        }) => (etag, last_modified, bytes),
        Err(e) => {
            let _ = std::fs::remove_file(&part);
            return Err(e.into());
        }
    };
    let info = list_file::build(
        &part,
        list_path,
        &Source {
            url: LIST_URL.to_string(),
            etag,
            last_modified,
            size_bytes: bytes,
            downloaded_at: now_rfc3339.to_string(),
        },
        min_rows,
    );
    let _ = std::fs::remove_file(&part);
    match info {
        Ok(info) => Ok(Refreshed::Updated(info)),
        Err(BuildError::TooFewRows { .. } | BuildError::Parse(_)) => Err(RefreshError::Unusable(
            "It does not look like the Retraction Watch list.".into(),
        )),
        Err(BuildError::Store(e)) => Err(RefreshError::Unusable(e)),
    }
}

/// [`refresh`] with the row count a real list has.
pub async fn refresh_real(
    source: &dyn ListSource,
    list_path: &Path,
    now_rfc3339: &str,
    force: bool,
) -> Result<Refreshed, RefreshError> {
    refresh(source, list_path, now_rfc3339, force, PLAUSIBLE_MIN_ROWS).await
}

#[cfg(test)]
pub(crate) mod test_support {
    use super::*;
    use std::sync::Mutex;

    /// A source that serves text from memory and counts what was asked.
    pub struct FakeSource {
        pub body: Mutex<Result<String, DownloadError>>,
        pub etag: Option<String>,
        pub size: Option<u64>,
        pub probes: Mutex<u32>,
        pub fetches: Mutex<u32>,
        pub seen_validators: Mutex<Vec<Validators>>,
    }

    impl FakeSource {
        pub fn serving(body: &str) -> Self {
            Self {
                body: Mutex::new(Ok(body.to_string())),
                etag: Some("\"v1\"".into()),
                size: Some(body.len() as u64),
                probes: Mutex::new(0),
                fetches: Mutex::new(0),
                seen_validators: Mutex::new(Vec::new()),
            }
        }
        pub fn failing(error: DownloadError) -> Self {
            let s = Self::serving("");
            *s.body.lock().unwrap() = Err(error);
            s
        }
        pub fn requests(&self) -> u32 {
            *self.probes.lock().unwrap() + *self.fetches.lock().unwrap()
        }
    }

    #[async_trait::async_trait]
    impl ListSource for FakeSource {
        async fn probe(&self) -> Result<Probe, DownloadError> {
            *self.probes.lock().unwrap() += 1;
            Ok(Probe {
                content_length: self.size,
                etag: self.etag.clone(),
                last_modified: None,
            })
        }
        async fn fetch(&self, to: &Path, have: &Validators) -> Result<Fetched, DownloadError> {
            *self.fetches.lock().unwrap() += 1;
            self.seen_validators.lock().unwrap().push(have.clone());
            let body = self.body.lock().unwrap().clone()?;
            if self.etag.is_some() && have.etag == self.etag {
                return Ok(Fetched::NotModified);
            }
            std::fs::write(to, &body).map_err(|e| DownloadError::Disk(e.to_string()))?;
            Ok(Fetched::Saved {
                etag: self.etag.clone(),
                last_modified: None,
                bytes: body.len() as u64,
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::test_support::FakeSource;
    use super::*;
    use crate::retraction::list_file::test_support::HEADER;

    fn csv(rows: &[&str]) -> String {
        let mut text = format!("{HEADER}\n");
        for (i, doi) in rows.iter().enumerate() {
            text.push_str(&format!("{i},T,,,,,,,,,,,,,{doi},0,Retraction,,,,\n"));
        }
        text
    }

    #[tokio::test]
    async fn a_whole_file_replaces_the_list_and_the_second_ask_says_not_modified() {
        let tmp = tempfile::tempdir().unwrap();
        let path = list_file::list_path(tmp.path());
        let source = FakeSource::serving(&csv(&["10.1/a", "10.1/b"]));
        let first = refresh(&source, &path, "2026-12-04T00:00:00Z", false, 2)
            .await
            .unwrap();
        assert!(matches!(first, Refreshed::Updated(ref i) if i.row_count == 2));
        let again = refresh(&source, &path, "2026-12-05T00:00:00Z", false, 2)
            .await
            .unwrap();
        assert_eq!(again, Refreshed::NotModified);
        let seen = source.seen_validators.lock().unwrap().clone();
        assert_eq!(seen[0], Validators::default());
        assert_eq!(seen[1].etag.as_deref(), Some("\"v1\""));
        assert!(!part_path(&path).exists());
    }

    #[tokio::test]
    async fn forcing_asks_for_the_whole_file_again() {
        let tmp = tempfile::tempdir().unwrap();
        let path = list_file::list_path(tmp.path());
        let source = FakeSource::serving(&csv(&["10.1/a"]));
        refresh(&source, &path, "t", false, 1).await.unwrap();
        let forced = refresh(&source, &path, "t2", true, 1).await.unwrap();
        assert!(matches!(forced, Refreshed::Updated(_)));
    }

    #[tokio::test]
    async fn a_failed_download_keeps_the_old_list() {
        let tmp = tempfile::tempdir().unwrap();
        let path = list_file::list_path(tmp.path());
        let good = FakeSource::serving(&csv(&["10.1/a"]));
        refresh(&good, &path, "t", false, 1).await.unwrap();
        let before = std::fs::read(&path).unwrap();
        for error in [DownloadError::Unreachable, DownloadError::Server(500)] {
            let bad = FakeSource::failing(error.clone());
            let result = refresh(&bad, &path, "t2", false, 1).await;
            assert!(matches!(result, Err(RefreshError::Download(e)) if e == error));
            assert_eq!(std::fs::read(&path).unwrap(), before);
        }
    }

    #[tokio::test]
    async fn a_file_that_is_not_the_list_keeps_the_old_list_and_leaves_no_part_file() {
        let tmp = tempfile::tempdir().unwrap();
        let path = list_file::list_path(tmp.path());
        refresh(
            &FakeSource::serving(&csv(&["10.1/a"])),
            &path,
            "t",
            false,
            1,
        )
        .await
        .unwrap();
        let before = std::fs::read(&path).unwrap();
        let mut html = FakeSource::serving("<html>Please sign in</html>");
        html.etag = None;
        let result = refresh(&html, &path, "t2", false, 1).await;
        assert!(matches!(result, Err(RefreshError::Unusable(_))));
        assert_eq!(std::fs::read(&path).unwrap(), before);
        assert!(!part_path(&path).exists());
        let mut short = FakeSource::serving(&csv(&["10.1/a"]));
        short.etag = None;
        let result = refresh(&short, &path, "t3", false, 5).await;
        assert!(matches!(result, Err(RefreshError::Unusable(_))));
        assert_eq!(std::fs::read(&path).unwrap(), before);
    }

    #[test]
    fn the_address_is_one_public_file_on_the_listed_host() {
        assert!(LIST_URL.starts_with("https://gitlab.com/"));
        assert!(crate::net_hosts::find("retraction_list").is_some_and(|h| h.host == "gitlab.com"));
    }
}
