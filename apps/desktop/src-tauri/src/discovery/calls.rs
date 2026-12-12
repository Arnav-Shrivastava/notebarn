// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use chrono::{DateTime, SecondsFormat, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};

use super::parse::{ids_of, parse_list, short_id};
use super::types::{CitedBySort, DiscoveryError, WorkList, WorkRef};
use super::{
    BATCH, CACHE_PROVIDER, CACHE_TTL_SECONDS, HOST, MAX_PAGED_RESULTS, MAX_REFERENCES, PAGE_SIZE,
    SELECT,
};
use crate::db::Db;
use crate::identifiers::normalize_identifier;
use crate::resolvers::cache::{get_dated, replace_cache};
use crate::resolvers::openalex_budget;
use crate::resolvers::search::encode_doi;
use crate::resolvers::transport::{Transport, TransportError};
use crate::resolvers::types::ResolverSettings;

const ACCEPT: &[(&str, &str)] = &[("Accept", "application/json")];

/// One discovery session: the library database (for saved answers), the transport, the person's
/// settings and the clock. The clock is passed in so the cache age and the daily reset are tested
/// on a fake one.
pub struct Discovery<'a> {
    pub db: &'a Db,
    pub transport: &'a dyn Transport,
    pub settings: &'a ResolverSettings,
    pub now: DateTime<Utc>,
}

/// The ids a work object links to. Saved on its own so the references and the related list of one
/// paper cost one request between them.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct Links {
    openalex_id: String,
    referenced: Vec<String>,
    related: Vec<String>,
    fetched_at: String,
}

/// One paper of the library as OpenAlex knows it, with the ids of the works it cites.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RefEntry {
    pub doi: String,
    pub openalex_id: String,
    pub referenced: Vec<String>,
}

/// The reference lists of up to 100 papers, as one request answered them.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct RefBatch {
    entries: Vec<RefEntry>,
    fetched_at: String,
}

/// The answer to one batch of reference lists.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RefBatchAnswer {
    pub entries: Vec<RefEntry>,
    pub fetched_at: String,
    /// The answer was the saved copy: no request was made.
    pub from_cache: bool,
}

/// The DOIs that can go in one filter, and how many were left for a lookup on their own.
pub fn filterable_dois(dois: &[String]) -> (Vec<String>, usize) {
    let mut kept: Vec<String> = Vec::new();
    let mut left_out = 0;
    for doi in dois {
        let doi = normalize_identifier("doi", doi);
        if doi.is_empty() || kept.contains(&doi) {
            continue;
        }
        if is_plain_for_filter(&doi) {
            kept.push(doi);
        } else {
            left_out += 1;
        }
    }
    (kept, left_out)
}

fn stamp(now: DateTime<Utc>) -> String {
    now.to_rfc3339_opts(SecondsFormat::Secs, true)
}

fn cache_type(kind: &str) -> String {
    format!("discovery:{kind}")
}

/// A DOI as it goes inside a `doi:` filter. A slash and a colon stay as they are; every other odd
/// character is escaped.
fn filter_value(doi: &str) -> String {
    url::form_urlencoded::byte_serialize(doi.as_bytes())
        .collect::<String>()
        .replace("%2F", "/")
        .replace("%3A", ":")
}

/// A comma starts the next filter, a bar separates values, a quote or a space needs quoting:
/// such a DOI is asked for on its own (a lookup of one work is free).
fn is_plain_for_filter(doi: &str) -> bool {
    !doi.chars()
        .any(|c| matches!(c, ',' | '|' | '"') || c.is_whitespace())
}

fn key_of(parts: &[String]) -> String {
    let mut sorted: Vec<&str> = parts.iter().map(String::as_str).collect();
    sorted.sort_unstable();
    let digest = Sha256::digest(sorted.join("\n").as_bytes());
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

/// Several answers as one. The date is the oldest, and the list says it came from saved copies
/// only if every part did.
fn merge(parts: Vec<WorkList>, now: DateTime<Utc>) -> WorkList {
    let mut seen = std::collections::HashSet::new();
    let from_cache = !parts.is_empty() && parts.iter().all(|p| p.from_cache);
    let stale = parts.iter().any(|p| p.stale);
    let fetched_at = parts
        .iter()
        .map(|p| p.fetched_at.clone())
        .min()
        .unwrap_or_else(|| stamp(now));
    let works = parts
        .into_iter()
        .flat_map(|p| p.works)
        .filter(|w| seen.insert(w.openalex_id.clone()))
        .collect();
    WorkList {
        works,
        total: None,
        page: 1,
        has_more: false,
        fetched_at,
        from_cache,
        stale,
        left_out: 0,
    }
}

impl Discovery<'_> {
    fn check_enabled(&self) -> Result<(), DiscoveryError> {
        if self.settings.is_enabled("openalex") {
            Ok(())
        } else {
            Err(DiscoveryError::Off)
        }
    }

    fn read_cache<T: serde::de::DeserializeOwned>(
        &self,
        kind: &str,
        key: &str,
    ) -> Result<Option<(T, bool)>, DiscoveryError> {
        let entry = self
            .db
            .with_reader(|c| get_dated(c, CACHE_PROVIDER, &cache_type(kind), key))?;
        Ok(entry.and_then(|e| {
            serde_json::from_str::<T>(&e.response_body)
                .ok()
                .map(|v| (v, e.expired))
        }))
    }

    fn write_cache<T: Serialize>(
        &self,
        kind: &str,
        key: &str,
        value: &T,
    ) -> Result<(), DiscoveryError> {
        let body = serde_json::to_string(value)
            .map_err(|e| DiscoveryError::Storage(format!("could not save an answer: {e}")))?;
        self.db.with_writer(|c| {
            replace_cache(
                c,
                CACHE_PROVIDER,
                &cache_type(kind),
                key,
                200,
                &body,
                CACHE_TTL_SECONDS,
            )
        })?;
        Ok(())
    }

    fn map_error(&self, error: TransportError) -> DiscoveryError {
        match error {
            TransportError::LimitReached {
                daily: true,
                retry_after,
                ..
            } => DiscoveryError::DailyLimit {
                resets_in_seconds: retry_after
                    .or_else(|| Some(openalex_budget::seconds_until_reset(self.now))),
            },
            TransportError::LimitReached { retry_after, .. } => DiscoveryError::SlowDown {
                retry_after_seconds: retry_after,
            },
            _ => DiscoveryError::Offline,
        }
    }

    /// What a failed request means for the person. A saved answer, however old, is better than
    /// nothing: it is returned and marked as saved.
    fn failure<T>(
        &self,
        error: TransportError,
        saved: Option<T>,
    ) -> Result<(T, bool), DiscoveryError> {
        match saved {
            Some(saved) => Ok((saved, true)),
            None => Err(self.map_error(error)),
        }
    }

    /// One request that is not saved: the body of the answer. A follow's check uses it, because a
    /// check wants today's answer, not last week's.
    pub async fn fetch_fresh(&self, url: &str) -> Result<String, DiscoveryError> {
        self.check_enabled()?;
        match self.transport.fetch("openalex", url, ACCEPT).await {
            Ok(response) => Ok(response.body),
            Err(TransportError::NotFound) => Err(DiscoveryError::NotKnown),
            Err(error) => Err(self.map_error(error)),
        }
    }

    /// One list request, with the saved answer in front of it.
    async fn list_call(
        &self,
        kind: &str,
        key: &str,
        url: &str,
        page: u32,
        paged: bool,
        refresh: bool,
    ) -> Result<WorkList, DiscoveryError> {
        self.check_enabled()?;
        let saved: Option<(WorkList, bool)> = self.read_cache(kind, key)?;
        if let Some((list, expired)) = &saved {
            if !refresh && !expired {
                return Ok(WorkList {
                    from_cache: true,
                    stale: false,
                    ..list.clone()
                });
            }
        }
        let saved_list = saved.map(|(list, _)| list);
        match self.transport.fetch("openalex", url, ACCEPT).await {
            Ok(response) => {
                let (works, total) = parse_list(&response.body)?;
                let has_more = paged
                    && total.is_some_and(|t| {
                        let seen = page as usize * PAGE_SIZE;
                        seen < t as usize && seen < MAX_PAGED_RESULTS
                    });
                let list = WorkList {
                    works,
                    total,
                    page,
                    has_more,
                    fetched_at: stamp(self.now),
                    from_cache: false,
                    stale: false,
                    left_out: 0,
                };
                self.write_cache(kind, key, &list)?;
                Ok(list)
            }
            Err(TransportError::NotFound) => Ok(WorkList {
                works: Vec::new(),
                total: Some(0),
                page,
                has_more: false,
                fetched_at: stamp(self.now),
                from_cache: false,
                stale: false,
                left_out: 0,
            }),
            Err(error) => {
                let (list, _) = self.failure(error, saved_list)?;
                Ok(WorkList {
                    from_cache: true,
                    stale: true,
                    ..list
                })
            }
        }
    }

    /// Works by DOI, asked in filters of up to 100. A DOI OpenAlex does not know is simply absent.
    pub async fn works_by_dois(
        &self,
        dois: &[String],
        refresh: bool,
    ) -> Result<WorkList, DiscoveryError> {
        self.check_enabled()?;
        let mut wanted: Vec<String> = Vec::new();
        for doi in dois {
            let doi = normalize_identifier("doi", doi);
            if !doi.is_empty() && !wanted.contains(&doi) {
                wanted.push(doi);
            }
        }
        let (plain, odd): (Vec<String>, Vec<String>) =
            wanted.into_iter().partition(|d| is_plain_for_filter(d));
        let mut parts = Vec::new();
        for batch in plain.chunks(BATCH) {
            let value = batch
                .iter()
                .map(|d| filter_value(d))
                .collect::<Vec<_>>()
                .join("|");
            let url =
                format!("https://{HOST}/works?filter=doi:{value}&per_page={BATCH}&select={SELECT}");
            parts.push(
                self.list_call("by_dois", &key_of(batch), &url, 1, false, refresh)
                    .await?,
            );
        }
        for doi in &odd {
            let url = format!(
                "https://{HOST}/works/https://doi.org/{}?select={SELECT}",
                encode_doi(doi)
            );
            parts.push(self.single_work("by_doi", doi, &url, refresh).await?);
        }
        Ok(merge(parts, self.now))
    }

    /// A lookup of one work (free of charge), as a list of one or none.
    async fn single_work(
        &self,
        kind: &str,
        key: &str,
        url: &str,
        refresh: bool,
    ) -> Result<WorkList, DiscoveryError> {
        self.check_enabled()?;
        let saved: Option<(WorkList, bool)> = self.read_cache(kind, key)?;
        if let Some((list, expired)) = &saved {
            if !refresh && !expired {
                return Ok(WorkList {
                    from_cache: true,
                    stale: false,
                    ..list.clone()
                });
            }
        }
        let saved_list = saved.map(|(list, _)| list);
        match self.transport.fetch("openalex", url, ACCEPT).await {
            Ok(response) => {
                let work: Value =
                    serde_json::from_str(&response.body).map_err(|_| DiscoveryError::BadReply)?;
                let works = super::parse::parse_work(&work).into_iter().collect();
                let list = WorkList {
                    works,
                    total: None,
                    page: 1,
                    has_more: false,
                    fetched_at: stamp(self.now),
                    from_cache: false,
                    stale: false,
                    left_out: 0,
                };
                self.write_cache(kind, key, &list)?;
                Ok(list)
            }
            Err(TransportError::NotFound) => Ok(merge(Vec::new(), self.now)),
            Err(error) => {
                let (list, _) = self.failure(error, saved_list)?;
                Ok(WorkList {
                    from_cache: true,
                    stale: true,
                    ..list
                })
            }
        }
    }

    /// Works by OpenAlex id, asked in filters of up to 100, in the order the ids were given.
    pub async fn works_by_ids(
        &self,
        ids: &[String],
        refresh: bool,
    ) -> Result<WorkList, DiscoveryError> {
        self.check_enabled()?;
        let ids: Vec<String> = ids.iter().filter_map(|i| short_id(i)).collect();
        let mut parts = Vec::new();
        for batch in ids.chunks(BATCH) {
            let url = format!(
                "https://{HOST}/works?filter=openalex:{}&per_page={BATCH}&select={SELECT}",
                batch.join("|")
            );
            parts.push(
                self.list_call("by_ids", &key_of(batch), &url, 1, false, refresh)
                    .await?,
            );
        }
        let mut list = merge(parts, self.now);
        list.works.sort_by_key(|w| {
            ids.iter()
                .position(|id| *id == w.openalex_id)
                .unwrap_or(usize::MAX)
        });
        Ok(list)
    }

    fn work_path(work: &WorkRef) -> Result<(String, String), DiscoveryError> {
        match work {
            WorkRef::Doi(doi) => {
                let doi = normalize_identifier("doi", doi);
                if doi.is_empty() {
                    return Err(DiscoveryError::NoIdentifier);
                }
                Ok((
                    format!("https://doi.org/{}", encode_doi(&doi)),
                    format!("doi:{doi}"),
                ))
            }
            WorkRef::OpenAlexId(id) => {
                let id = short_id(id).ok_or(DiscoveryError::NoIdentifier)?;
                Ok((id.clone(), format!("id:{id}")))
            }
        }
    }

    /// The ids a work links to (its references and its related works), asked once.
    async fn links(
        &self,
        work: &WorkRef,
        refresh: bool,
    ) -> Result<(Links, bool, bool), DiscoveryError> {
        self.check_enabled()?;
        let (path, key) = Self::work_path(work)?;
        let saved: Option<(Links, bool)> = self.read_cache("links", &key)?;
        if let Some((links, expired)) = &saved {
            if !refresh && !expired {
                return Ok((links.clone(), true, false));
            }
        }
        let saved_links = saved.map(|(l, _)| l);
        let url = format!("https://{HOST}/works/{path}?select=id,referenced_works,related_works");
        match self.transport.fetch("openalex", &url, ACCEPT).await {
            Ok(response) => {
                let body: Value =
                    serde_json::from_str(&response.body).map_err(|_| DiscoveryError::BadReply)?;
                let openalex_id = body
                    .get("id")
                    .and_then(Value::as_str)
                    .and_then(short_id)
                    .ok_or(DiscoveryError::BadReply)?;
                let links = Links {
                    openalex_id,
                    referenced: ids_of(body.get("referenced_works")),
                    related: ids_of(body.get("related_works")),
                    fetched_at: stamp(self.now),
                };
                self.write_cache("links", &key, &links)?;
                Ok((links, false, false))
            }
            Err(TransportError::NotFound) => Err(DiscoveryError::NotKnown),
            Err(error) => {
                let (links, _) = self.failure(error, saved_links)?;
                Ok((links, true, true))
            }
        }
    }

    /// The reference lists of up to [`BATCH`] library papers in one request: each answer carries
    /// the OpenAlex id of the paper and the ids it cites. The answer is saved by batch, so a run
    /// that stops (the day's allowance, the app closing) carries on without asking again for the
    /// batches it finished.
    pub async fn reference_batch(
        &self,
        dois: &[String],
        refresh: bool,
    ) -> Result<RefBatchAnswer, DiscoveryError> {
        self.check_enabled()?;
        let (dois, _) = filterable_dois(dois);
        let dois = &dois[..dois.len().min(BATCH)];
        if dois.is_empty() {
            return Ok(RefBatchAnswer {
                entries: Vec::new(),
                fetched_at: stamp(self.now),
                from_cache: true,
            });
        }
        let key = key_of(dois);
        let saved: Option<(RefBatch, bool)> = self.read_cache("ref_lists", &key)?;
        if let Some((batch, expired)) = &saved {
            if !refresh && !expired {
                return Ok(RefBatchAnswer {
                    entries: batch.entries.clone(),
                    fetched_at: batch.fetched_at.clone(),
                    from_cache: true,
                });
            }
        }
        let saved_batch = saved.map(|(b, _)| b);
        let value = dois
            .iter()
            .map(|d| filter_value(d))
            .collect::<Vec<_>>()
            .join("|");
        let url = format!(
            "https://{HOST}/works?filter=doi:{value}&per_page={BATCH}&select=id,doi,referenced_works"
        );
        match self.transport.fetch("openalex", &url, ACCEPT).await {
            Ok(response) => {
                let body: Value =
                    serde_json::from_str(&response.body).map_err(|_| DiscoveryError::BadReply)?;
                let results = body
                    .get("results")
                    .and_then(Value::as_array)
                    .ok_or(DiscoveryError::BadReply)?;
                let entries = results
                    .iter()
                    .filter_map(|work| {
                        Some(RefEntry {
                            openalex_id: short_id(work.get("id")?.as_str()?)?,
                            doi: normalize_identifier("doi", work.get("doi")?.as_str()?),
                            referenced: ids_of(work.get("referenced_works")),
                        })
                    })
                    .collect();
                let batch = RefBatch {
                    entries,
                    fetched_at: stamp(self.now),
                };
                self.write_cache("ref_lists", &key, &batch)?;
                Ok(RefBatchAnswer {
                    entries: batch.entries,
                    fetched_at: batch.fetched_at,
                    from_cache: false,
                })
            }
            Err(error) => {
                let (batch, _) = self.failure(error, saved_batch)?;
                Ok(RefBatchAnswer {
                    entries: batch.entries,
                    fetched_at: batch.fetched_at,
                    from_cache: true,
                })
            }
        }
    }

    /// OpenAlex's id for a paper, from its DOI when needed.
    pub async fn openalex_id_of(&self, work: &WorkRef) -> Result<String, DiscoveryError> {
        if let WorkRef::OpenAlexId(id) = work {
            return short_id(id).ok_or(DiscoveryError::NoIdentifier);
        }
        Ok(self.links(work, false).await?.0.openalex_id)
    }

    /// What the paper cites, from its reference list. Cut at [`MAX_REFERENCES`].
    pub async fn references_of(
        &self,
        work: &WorkRef,
        refresh: bool,
    ) -> Result<WorkList, DiscoveryError> {
        let (links, from_cache, stale) = self.links(work, refresh).await?;
        let total = links.referenced.len();
        let kept = &links.referenced[..total.min(MAX_REFERENCES)];
        let mut list = self.works_by_ids(kept, refresh).await?;
        list.left_out = u32::try_from(total - kept.len()).unwrap_or(u32::MAX);
        list.total = Some(u32::try_from(total).unwrap_or(u32::MAX));
        if kept.is_empty() {
            list.fetched_at = links.fetched_at;
            list.from_cache = from_cache;
            list.stale = stale;
        } else {
            list.fetched_at = list.fetched_at.min(links.fetched_at);
            list.from_cache = list.from_cache && from_cache;
            list.stale = list.stale || stale;
        }
        Ok(list)
    }

    /// The works OpenAlex puts closest in meaning (up to ten), from the work's `related_works`.
    pub async fn related(&self, work: &WorkRef, refresh: bool) -> Result<WorkList, DiscoveryError> {
        let (links, from_cache, stale) = self.links(work, refresh).await?;
        let mut list = self.works_by_ids(&links.related, refresh).await?;
        if links.related.is_empty() {
            list.fetched_at = links.fetched_at;
            list.from_cache = from_cache;
            list.stale = stale;
        } else {
            list.fetched_at = list.fetched_at.min(links.fetched_at);
            list.from_cache = list.from_cache && from_cache;
            list.stale = list.stale || stale;
        }
        list.total = Some(u32::try_from(links.related.len()).unwrap_or(u32::MAX));
        Ok(list)
    }

    /// The works that cite this one, one page of [`PAGE_SIZE`], most cited or newest first. Each
    /// further page is one more filtered request.
    pub async fn cited_by(
        &self,
        work: &WorkRef,
        page: u32,
        sort: CitedBySort,
        refresh: bool,
    ) -> Result<WorkList, DiscoveryError> {
        self.check_enabled()?;
        let page = page.max(1);
        let id = self.openalex_id_of(work).await?;
        let url = format!(
            "https://{HOST}/works?filter=cites:{id}&sort={}&per_page={PAGE_SIZE}&page={page}&select={SELECT}",
            sort.parameter()
        );
        let key = format!("{id}:{}:{page}", sort.parameter());
        self.list_call("cited_by", &key, &url, page, true, refresh)
            .await
    }
}
