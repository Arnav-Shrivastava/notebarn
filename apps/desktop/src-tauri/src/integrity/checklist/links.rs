// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Which DOIs and addresses a link check asks about, and what it remembers (`link_check`).

use chrono::{DateTime, Duration, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use ts_rs::TS;
use url::Url;

use super::probe::{is_local, Checked};
use crate::db::databases::NODE_ID;
use crate::error::AppError;
use crate::models::{generate_hlc, generate_uuidv7};
use crate::resolvers::types::ResolverSettings;

/// How long a result is used before the address is asked again.
pub const REMEMBERED_DAYS: i64 = 7;

/// The switch in Online lookups for checking web addresses (the DOI check uses `doi`).
pub const WEB_SWITCH: &str = "web_links";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum LinkKind {
    Doi,
    Web,
}

impl LinkKind {
    fn as_str(self) -> &'static str {
        match self {
            Self::Doi => "doi",
            Self::Web => "web",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum LinkStatus {
    Ok,
    Redirect,
    NotFound,
    Blocked,
    Error,
}

impl LinkStatus {
    fn as_str(self) -> &'static str {
        match self {
            Self::Ok => "ok",
            Self::Redirect => "redirect",
            Self::NotFound => "not_found",
            Self::Blocked => "blocked",
            Self::Error => "error",
        }
    }

    fn parse(value: &str) -> Self {
        match value {
            "ok" => Self::Ok,
            "redirect" => Self::Redirect,
            "not_found" => Self::NotFound,
            "blocked" => Self::Blocked,
            _ => Self::Error,
        }
    }
}

/// A DOI or a web address as the checklist found it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct LinkInput {
    pub kind: LinkKind,
    pub value: String,
}

/// One thing to ask: the address results are filed under, and what to ask.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Target {
    pub kind: LinkKind,
    pub url: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct LinkResult {
    /// The DOI or address as it was asked about.
    pub target: String,
    pub kind: LinkKind,
    pub status: LinkStatus,
    pub http_status: Option<u16>,
    pub final_url: Option<String>,
    pub checked_at: String,
}

/// What a run would send, shown before anything is sent.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct LinkPlan {
    /// DOIs to ask doi.org about.
    pub dois: u32,
    /// Web addresses to ask, and how many different sites they are on.
    pub addresses: u32,
    pub sites: u32,
    /// Checked in the last seven days: not asked again.
    pub remembered: u32,
    /// On this computer or network, or not a web address: never asked.
    pub not_asked: u32,
    /// DOIs left out because doi.org is switched off in Online lookups.
    pub dois_off: u32,
    /// Addresses left out because web checks are switched off in Online lookups.
    pub addresses_off: u32,
}

fn bare_doi(value: &str) -> Option<String> {
    let mut doi = value.trim().to_ascii_lowercase();
    for prefix in [
        "https://doi.org/",
        "http://doi.org/",
        "https://dx.doi.org/",
        "http://dx.doi.org/",
        "doi:",
    ] {
        if let Some(rest) = doi.strip_prefix(prefix) {
            doi = rest.trim().to_string();
        }
    }
    (doi.starts_with("10.") && doi.contains('/') && !doi.contains(char::is_whitespace))
        .then_some(doi)
}

fn web_url(value: &str) -> Option<Url> {
    let mut url = Url::parse(value.trim()).ok()?;
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none() {
        return None;
    }
    // A fragment is never sent, and a name or password written into an address is not either.
    url.set_fragment(None);
    let _ = url.set_username("");
    let _ = url.set_password(None);
    Some(url)
}

/// The address a result is filed under, or `None` when the input is neither a DOI nor an address.
pub fn target_of(input: &LinkInput) -> Option<Target> {
    let url = match input.kind {
        LinkKind::Doi => format!("https://doi.org/{}", bare_doi(&input.value)?),
        LinkKind::Web => web_url(&input.value)?.to_string(),
    };
    Some(Target {
        kind: input.kind,
        url,
    })
}

/// The doi.org Handle API address for a DOI filed as `https://doi.org/<doi>`.
pub fn handle_url(target: &Target) -> Option<Url> {
    let doi = target.url.strip_prefix("https://doi.org/")?;
    let mut url = Url::parse("https://doi.org/").ok()?;
    url.path_segments_mut()
        .ok()?
        .clear()
        .extend(["api", "handles"])
        .extend(doi.split('/'));
    Some(url)
}

struct Stored {
    status: LinkStatus,
    http_status: Option<u16>,
    final_url: Option<String>,
    checked_at: String,
}

/// The result kept for a target, when it is no older than [`REMEMBERED_DAYS`].
fn stored(
    conn: &Connection,
    workspace_id: &str,
    target: &Target,
    now: DateTime<Utc>,
) -> Result<Option<Stored>, AppError> {
    let found = conn
        .prepare_cached(
            "SELECT status, http_status, final_url, checked_at FROM link_check \
             WHERE workspace_id = ?1 AND kind = ?2 AND url = ?3 AND deleted_at IS NULL",
        )?
        .query_row(
            params![workspace_id, target.kind.as_str(), target.url],
            |row| {
                Ok(Stored {
                    status: LinkStatus::parse(&row.get::<_, String>(0)?),
                    http_status: row.get(1)?,
                    final_url: row.get(2)?,
                    checked_at: row.get(3)?,
                })
            },
        )
        .optional()?;
    Ok(found.filter(|s| {
        DateTime::parse_from_rfc3339(&s.checked_at)
            .is_ok_and(|at| now - at.with_timezone(&Utc) < Duration::days(REMEMBERED_DAYS))
    }))
}

/// The remembered results for these inputs. Makes no request.
pub fn results(
    conn: &Connection,
    workspace_id: &str,
    inputs: &[LinkInput],
    now: DateTime<Utc>,
) -> Result<Vec<LinkResult>, AppError> {
    let mut found = Vec::new();
    for input in inputs {
        let Some(target) = target_of(input) else {
            continue;
        };
        if let Some(s) = stored(conn, workspace_id, &target, now)? {
            found.push(LinkResult {
                target: input.value.clone(),
                kind: input.kind,
                status: s.status,
                http_status: s.http_status,
                final_url: s.final_url,
                checked_at: s.checked_at,
            });
        }
    }
    Ok(found)
}

/// What to ask now. Web addresses are left out unless `also_web` is true. A result that could not
/// be had last time is always asked again.
pub fn plan(
    conn: &Connection,
    workspace_id: &str,
    inputs: &[LinkInput],
    also_web: bool,
    settings: &ResolverSettings,
    now: DateTime<Utc>,
) -> Result<(Vec<Target>, LinkPlan), AppError> {
    let mut targets: Vec<Target> = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut sites = std::collections::HashSet::new();
    let mut plan = LinkPlan::default();
    for input in inputs {
        if input.kind == LinkKind::Web && !also_web {
            continue;
        }
        let Some(target) = target_of(input) else {
            plan.not_asked += 1;
            continue;
        };
        if !seen.insert((target.kind, target.url.clone())) {
            continue;
        }
        let parsed = (target.kind == LinkKind::Web)
            .then(|| Url::parse(&target.url).ok())
            .flatten();
        if parsed.as_ref().is_some_and(is_local) {
            plan.not_asked += 1;
            continue;
        }
        match target.kind {
            LinkKind::Doi if !settings.is_enabled("doi") => plan.dois_off += 1,
            LinkKind::Web if !settings.is_enabled(WEB_SWITCH) => plan.addresses_off += 1,
            kind => {
                let known = stored(conn, workspace_id, &target, now)?;
                if known.is_some_and(|s| s.status != LinkStatus::Error) {
                    plan.remembered += 1;
                    continue;
                }
                if kind == LinkKind::Doi {
                    plan.dois += 1;
                } else {
                    plan.addresses += 1;
                    if let Some(host) = parsed.as_ref().and_then(Url::host_str) {
                        sites.insert(host.to_string());
                    }
                }
                targets.push(target);
            }
        }
    }
    plan.sites = sites.len() as u32;
    Ok((targets, plan))
}

pub fn save(
    conn: &Connection,
    workspace_id: &str,
    target: &Target,
    checked: &Checked,
    now: DateTime<Utc>,
) -> Result<(), AppError> {
    let at = now.to_rfc3339();
    let changed = conn.execute(
        "UPDATE link_check SET status = ?1, http_status = ?2, final_url = ?3, checked_at = ?4, \
         updated_at = ?4, hlc = ?5 \
         WHERE workspace_id = ?6 AND kind = ?7 AND url = ?8 AND deleted_at IS NULL",
        params![
            checked.status.as_str(),
            checked.http_status,
            checked.final_url,
            at,
            generate_hlc(NODE_ID),
            workspace_id,
            target.kind.as_str(),
            target.url
        ],
    )?;
    if changed == 0 {
        conn.execute(
            "INSERT INTO link_check (id, workspace_id, url, kind, status, http_status, final_url, \
             checked_at, created_at, updated_at, hlc) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8, ?8, ?9)",
            params![
                generate_uuidv7(),
                workspace_id,
                target.url,
                target.kind.as_str(),
                checked.status.as_str(),
                checked.http_status,
                checked.final_url,
                at,
                generate_hlc(NODE_ID)
            ],
        )?;
    }
    Ok(())
}
