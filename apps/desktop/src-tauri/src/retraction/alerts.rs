// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Matching the list to the library, and the alerts that come of it.
//!
//! An alert says that a notice exists for a paper in the library. It records what a list or a
//! service said; it never says the paper is wrong. Everything here runs on this computer.
//!
//! A repeat never makes a second alert: a notice is one row, found by (reference, nature, notice
//! DOI). A **reinstatement** resolves an earlier retraction or expression of concern for the same
//! paper. A **dismissed** alert stays dismissed; a new notice for the same paper is a new row and
//! returns.
//!
//! OpenAlex says only that a work is retracted, with no notice DOI, date or reasons. Beside a
//! retraction from the list or from Crossref it is **the same notice**, shown once.

use std::collections::{BTreeMap, BTreeSet};

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use ts_rs::TS;

use super::list_file::ListReader;
use super::notice::{Nature, Notice};
use crate::db::Db;
use crate::error::AppError;
use crate::integrity::matching::normalize_doi;
use crate::integrity::store::REASON_CODES;
use crate::models::{generate_hlc, generate_uuidv7, now_rfc3339};
use crate::notifications::store::{self as inbox, Kind, Link, NewNotification, Severity};

/// `integrity_dismissal.check_kind` for a retraction alert.
pub const CHECK_KIND: &str = "retraction";

/// Above this many papers in one run the notifications are grouped into one.
const GROUP_ABOVE: usize = 5;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(rename = "AlertSource")]
pub enum Source {
    RetractionWatch,
    Crossref,
    #[serde(rename = "openalex")]
    OpenAlex,
}

impl Source {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::RetractionWatch => "retraction_watch",
            Self::Crossref => "crossref",
            Self::OpenAlex => "openalex",
        }
    }
    fn from_stored(text: &str) -> Self {
        match text {
            "crossref" => Self::Crossref,
            "openalex" => Self::OpenAlex,
            _ => Self::RetractionWatch,
        }
    }
    /// The name used in a sentence ("Retraction Watch lists this paper as retracted").
    fn name(self) -> &'static str {
        match self {
            Self::RetractionWatch => "Retraction Watch",
            Self::Crossref => "Crossref",
            Self::OpenAlex => "OpenAlex",
        }
    }
}

/// A notice as it arrives, from the list or from a live check.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Incoming {
    pub nature: Nature,
    /// The DOI of the notice, or empty when none is known.
    pub notice_doi: String,
    pub notice_date: Option<String>,
    pub original_doi: Option<String>,
    pub reasons: String,
    pub source: Source,
}

impl Incoming {
    pub fn from_list(n: Notice) -> Self {
        Self {
            nature: n.nature,
            notice_doi: n.notice_doi.unwrap_or_default(),
            notice_date: n.notice_date,
            original_doi: n.original_doi,
            reasons: n.reasons,
            source: Source::RetractionWatch,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Created {
    pub alert_id: String,
    pub reference_id: String,
    pub nature: Nature,
    pub source: Source,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Applied {
    pub created: Vec<Created>,
    pub resolved: u32,
}

/// Records the notices for one paper. Safe to repeat.
pub fn apply(
    conn: &Connection,
    workspace_id: &str,
    reference_id: &str,
    incoming: &[Incoming],
    dataset_date: &str,
) -> Result<Applied, AppError> {
    let mut applied = Applied::default();
    let now = now_rfc3339();
    let reinstated_on: Option<Option<&str>> = incoming
        .iter()
        .filter(|n| n.nature == Nature::Reinstatement)
        .map(|n| n.notice_date.as_deref())
        .fold(None, |latest, date| match (latest, date) {
            (None, d) => Some(d),
            // A reinstatement with no date is treated as the latest.
            (Some(None), _) | (_, None) => Some(None),
            (Some(Some(a)), Some(b)) => Some(Some(a.max(b))),
        });
    // A reinstatement answers a retraction or an expression of concern; a correction stands.
    let superseded = |n: &Incoming| {
        matches!(n.nature, Nature::Retraction | Nature::ExpressionOfConcern)
            && match (reinstated_on, n.notice_date.as_deref()) {
                (None, _) => false,
                (Some(None), _) | (Some(Some(_)), None) => true,
                (Some(Some(r)), Some(d)) => r >= d,
            }
    };

    let mut inserted: BTreeSet<String> = BTreeSet::new();
    for n in incoming {
        if n.source == Source::OpenAlex && repeated_notice(conn, reference_id, n.nature)?.is_some()
        {
            continue;
        }
        let state = if n.nature == Nature::Reinstatement || superseded(n) {
            "resolved"
        } else {
            "new"
        };
        let existing: Option<(String, String)> = conn
            .query_row(
                "SELECT id, state FROM retraction_alert \
                 WHERE reference_id = ?1 AND nature = ?2 AND notice_doi = ?3 AND deleted_at IS NULL",
                params![reference_id, n.nature.as_str(), n.notice_doi],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        match existing {
            None => {
                let id = generate_uuidv7();
                conn.execute(
                    "INSERT INTO retraction_alert (id, workspace_id, reference_id, nature, notice_doi, \
                     notice_date, original_doi, reasons_text, source, dataset_date, state, \
                     first_seen_at, created_at, updated_at, hlc) \
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12, ?12, ?13)",
                    params![
                        id,
                        workspace_id,
                        reference_id,
                        n.nature.as_str(),
                        n.notice_doi,
                        n.notice_date,
                        n.original_doi,
                        (!n.reasons.is_empty()).then_some(&n.reasons),
                        n.source.as_str(),
                        dataset_date,
                        state,
                        now,
                        generate_hlc("node0")
                    ],
                )?;
                inserted.insert(id.clone());
                if state == "new" {
                    applied.created.push(Created {
                        alert_id: id,
                        reference_id: reference_id.to_string(),
                        nature: n.nature,
                        source: n.source,
                    });
                }
            }
            Some((id, current)) => {
                if state == "resolved" && (current == "new" || current == "seen") {
                    conn.execute(
                        "UPDATE retraction_alert SET state = 'resolved', updated_at = ?1, hlc = ?2 \
                         WHERE id = ?3",
                        params![now, generate_hlc("node0"), id],
                    )?;
                    applied.resolved += 1;
                }
            }
        }
    }

    // A reinstatement also resolves an alert that an earlier check made from another source.
    if let Some(latest) = reinstated_on {
        let changed = conn.execute(
            "UPDATE retraction_alert SET state = 'resolved', updated_at = ?1, hlc = ?2 \
             WHERE reference_id = ?3 AND deleted_at IS NULL AND state IN ('new', 'seen') \
               AND nature IN ('retraction', 'expression_of_concern') \
               AND (?4 IS NULL OR notice_date IS NULL OR notice_date <= ?4)",
            params![now, generate_hlc("node0"), reference_id, latest],
        )?;
        applied.resolved += u32::try_from(changed).unwrap_or(0);
    }
    // Nothing is announced twice: not the folded alert, and not one that takes the place of an
    // alert the person was already told about.
    let folded = fold_openalex_repeats(conn, reference_id)?;
    applied.created.retain(|c| {
        !folded.iter().any(|(repeat, kept)| {
            &c.alert_id == repeat || (&c.alert_id == kept && !inserted.contains(repeat))
        })
    });
    Ok(applied)
}

/// The alert from the list or from Crossref that an OpenAlex answer of this kind repeats: its id,
/// notice DOI and state. A resolved alert is history and is not repeated.
fn repeated_notice(
    conn: &Connection,
    reference_id: &str,
    nature: Nature,
) -> Result<Option<(String, String, String)>, AppError> {
    Ok(conn
        .query_row(
            "SELECT id, notice_doi, state FROM retraction_alert \
             WHERE reference_id = ?1 AND nature = ?2 AND source <> 'openalex' \
               AND state IN ('new', 'seen', 'dismissed') AND deleted_at IS NULL \
             ORDER BY CASE state WHEN 'dismissed' THEN 1 ELSE 0 END, notice_date DESC, id LIMIT 1",
            params![reference_id, nature.as_str()],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?)
}

/// Folds an OpenAlex alert into the alert it repeats. What the person dismissed or saw stays so.
/// The folded row is kept, marked deleted. Returns (folded, kept) ids.
fn fold_openalex_repeats(
    conn: &Connection,
    reference_id: &str,
) -> Result<Vec<(String, String)>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT id, nature, state FROM retraction_alert \
         WHERE reference_id = ?1 AND source = 'openalex' AND notice_doi = '' \
           AND deleted_at IS NULL",
    )?;
    let from_openalex: Vec<(String, String, String)> = stmt
        .query_map(params![reference_id], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?))
        })?
        .collect::<Result<_, _>>()?;
    let mut folded = Vec::new();
    for (repeat, nature, state) in from_openalex {
        let Some(nature) = Nature::from_stored(&nature) else {
            continue;
        };
        let Some((kept, kept_doi, kept_state)) = repeated_notice(conn, reference_id, nature)?
        else {
            continue;
        };
        let now = now_rfc3339();
        let kept_open = kept_state == "new" || kept_state == "seen";
        if state == "dismissed" && kept_open {
            // The dismissal, with its reason, moves to the notice that stays, so undo works.
            conn.execute(
                "UPDATE OR IGNORE integrity_dismissal SET fingerprint = ?1, updated_at = ?2, \
                 hlc = ?3 WHERE subject_type = 'reference' AND subject_id = ?4 \
                   AND check_kind = ?5 AND fingerprint = ?6 AND deleted_at IS NULL",
                params![
                    fingerprint(reference_id, nature, &kept_doi),
                    now,
                    generate_hlc("node0"),
                    reference_id,
                    CHECK_KIND,
                    fingerprint(reference_id, nature, "")
                ],
            )?;
        }
        let carried = match (state.as_str(), kept_state.as_str()) {
            ("dismissed", "new" | "seen") => Some("dismissed"),
            ("seen", "new") => Some("seen"),
            _ => None,
        };
        if let Some(carried) = carried {
            conn.execute(
                "UPDATE retraction_alert SET state = ?1, updated_at = ?2, hlc = ?3 WHERE id = ?4",
                params![carried, now, generate_hlc("node0"), kept],
            )?;
        }
        conn.execute(
            "UPDATE retraction_alert SET deleted_at = ?1, updated_at = ?1, hlc = ?2 WHERE id = ?3",
            params![now, generate_hlc("node0"), repeat],
        )?;
        folded.push((repeat, kept));
    }
    Ok(folded)
}

/// Puts right a library written before the two were seen as one notice. Normally finds nothing.
/// Returns how many alerts were folded.
pub fn fold_all_openalex_repeats(db: &Db) -> Result<usize, AppError> {
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let mut stmt = tx.prepare(
            "SELECT DISTINCT reference_id FROM retraction_alert \
             WHERE source = 'openalex' AND deleted_at IS NULL",
        )?;
        let references: Vec<String> = stmt
            .query_map([], |r| r.get(0))?
            .collect::<Result<_, _>>()?;
        drop(stmt);
        let mut folded = 0;
        for reference_id in references {
            folded += fold_openalex_repeats(&tx, &reference_id)?.len();
        }
        tx.commit()?;
        Ok(folded)
    })
}

/// What one run found.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "RetractionRunSummary")]
pub struct RunSummary {
    /// Papers in the library that the list has a notice for.
    pub papers_matched: u32,
    pub new_alerts: u32,
    pub resolved: u32,
    pub notifications: u32,
}

struct Paper {
    id: String,
    workspace_id: String,
    doi: Option<String>,
    pmid: Option<String>,
}

/// Matches every reference in the library against the list and records what is new. No request is
/// made: the list is a file on this computer, and a title is never used to match.
pub fn match_library(
    db: &Db,
    list: &ListReader,
    dataset_date: &str,
) -> Result<RunSummary, AppError> {
    let papers: Vec<Paper> = db.with_reader(|conn| {
        let mut stmt = conn.prepare(
            "SELECT id, workspace_id, doi, pmid FROM reference WHERE deleted_at IS NULL",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(Paper {
                id: r.get(0)?,
                workspace_id: r.get(1)?,
                doi: r.get(2)?,
                pmid: r.get(3)?,
            })
        })?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    })?;

    let mut matched = Vec::new();
    for paper in papers {
        let doi = paper
            .doi
            .as_deref()
            .map(normalize_doi)
            .filter(|d| !d.is_empty());
        let pmid = paper
            .pmid
            .as_deref()
            .map(|p| p.trim().trim_start_matches('0').to_string())
            .filter(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit()));
        let notices = list.notices_for(doi.as_deref(), pmid.as_deref())?;
        if !notices.is_empty() {
            matched.push((paper, notices));
        }
    }

    let mut summary = RunSummary {
        papers_matched: u32::try_from(matched.len()).unwrap_or(u32::MAX),
        ..RunSummary::default()
    };
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let mut created: Vec<Created> = Vec::new();
        for (paper, notices) in matched {
            let incoming: Vec<Incoming> = notices.into_iter().map(Incoming::from_list).collect();
            let applied = apply(&tx, &paper.workspace_id, &paper.id, &incoming, dataset_date)?;
            summary.resolved += applied.resolved;
            created.extend(applied.created);
        }
        summary.new_alerts = u32::try_from(created.len()).unwrap_or(u32::MAX);
        summary.notifications = notify(&tx, &created)?;
        tx.commit()?;
        Ok(())
    })?;
    Ok(summary)
}

fn citing_pages(conn: &Connection, reference_id: &str) -> Result<Vec<(String, String)>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT DISTINCT p.id, p.title FROM link l \
         JOIN page p ON p.id = l.source_id AND l.source_type = 'page' \
         WHERE l.target_id = ?1 AND l.target_type = 'reference' AND l.link_type = 'citation' \
           AND l.deleted_at IS NULL AND p.deleted_at IS NULL \
         ORDER BY p.title COLLATE NOCASE",
    )?;
    let rows = stmt.query_map(params![reference_id], |r| Ok((r.get(0)?, r.get(1)?)))?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

fn short(title: &str) -> String {
    let t = title.trim();
    if t.chars().count() <= 110 {
        t.to_string()
    } else {
        format!("{}…", t.chars().take(109).collect::<String>())
    }
}

/// One notification per paper, or one for the whole run when more than [`GROUP_ABOVE`] papers.
/// The text says what a list or service says and where to look; it never says why a paper is wrong.
pub fn notify(conn: &Connection, created: &[Created]) -> Result<u32, AppError> {
    let mut titles: BTreeMap<String, String> = BTreeMap::new();
    let mut workspaces: BTreeMap<String, String> = BTreeMap::new();
    for c in created {
        if workspaces.contains_key(&c.reference_id) {
            continue;
        }
        let found: Option<(String, String)> = conn
            .query_row(
                "SELECT workspace_id, title FROM reference WHERE id = ?1",
                params![c.reference_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        if let Some((workspace_id, title)) = found {
            workspaces.insert(c.reference_id.clone(), workspace_id);
            titles.insert(c.reference_id.clone(), title);
        }
    }
    let mut by_workspace: BTreeMap<&str, Vec<&Created>> = BTreeMap::new();
    for c in created {
        if let Some(ws) = workspaces.get(&c.reference_id) {
            by_workspace.entry(ws.as_str()).or_default().push(c);
        }
    }
    let mut made = 0;
    for (workspace_id, alerts) in by_workspace {
        let papers: std::collections::BTreeSet<&str> =
            alerts.iter().map(|c| c.reference_id.as_str()).collect();
        if papers.len() > GROUP_ABOVE {
            let mut ids: Vec<&str> = alerts.iter().map(|c| c.alert_id.as_str()).collect();
            ids.sort_unstable();
            let digest = Sha256::digest(ids.join(",").as_bytes());
            let key = format!("retraction-group:{}", hex_prefix(&digest));
            let severity = if alerts.iter().any(|c| c.nature == Nature::Retraction) {
                Severity::Warning
            } else {
                Severity::Info
            };
            let links = papers
                .iter()
                .take(50)
                .map(|id| Link {
                    kind: "reference".into(),
                    id: (*id).to_string(),
                    label: short(titles.get(*id).map_or("", String::as_str)),
                    reference_id: None,
                })
                .collect();
            let made_one = inbox::create(
                conn,
                &NewNotification {
                    workspace_id: workspace_id.to_string(),
                    kind: Kind::Retraction,
                    severity,
                    title: format!(
                        "{} papers in your library have retraction notices",
                        papers.len()
                    ),
                    body: "Retraction Watch lists notices for these papers. Check each notice."
                        .into(),
                    links,
                    source_key: key,
                },
            )?;
            made += u32::from(made_one);
            continue;
        }
        for c in alerts {
            let title = titles.get(&c.reference_id).map_or("", String::as_str);
            let (heading, body, severity) = wording(c.nature, c.source);
            let mut links = vec![Link {
                kind: "reference".into(),
                id: c.reference_id.clone(),
                label: short(title),
                reference_id: None,
            }];
            for (page_id, page_title) in citing_pages(conn, &c.reference_id)? {
                links.push(Link {
                    kind: "page".into(),
                    id: page_id,
                    label: short(&page_title),
                    reference_id: Some(c.reference_id.clone()),
                });
            }
            let made_one = inbox::create(
                conn,
                &NewNotification {
                    workspace_id: workspace_id.to_string(),
                    kind: Kind::Retraction,
                    severity,
                    title: format!("{heading}: {}", short(title)),
                    body,
                    links,
                    source_key: format!("retraction:{}", c.alert_id),
                },
            )?;
            made += u32::from(made_one);
        }
    }
    Ok(made)
}

fn hex_prefix(bytes: &[u8]) -> String {
    bytes.iter().take(8).map(|b| format!("{b:02x}")).collect()
}

fn wording(nature: Nature, source: Source) -> (&'static str, String, Severity) {
    let who = source.name();
    match nature {
        Nature::Retraction => (
            "Retraction notice",
            format!("{who} lists this paper as retracted. Check the notice."),
            Severity::Warning,
        ),
        Nature::ExpressionOfConcern => (
            "Expression of concern",
            format!("{who} lists an expression of concern for this paper. Check the notice."),
            Severity::Info,
        ),
        Nature::Correction => (
            "Correction notice",
            format!("{who} lists a correction for this paper. Check the notice."),
            Severity::Info,
        ),
        Nature::Reinstatement => (
            "Reinstatement",
            format!("{who} lists this paper as reinstated. Check the notice."),
            Severity::Info,
        ),
    }
}

/// A page that cites a reference.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "CitingPage")]
pub struct CitingPage {
    pub id: String,
    pub title: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "RetractionAlertView")]
pub struct AlertView {
    pub id: String,
    pub reference_id: String,
    pub nature: Nature,
    #[ts(optional)]
    pub notice_doi: Option<String>,
    #[ts(optional)]
    pub notice_date: Option<String>,
    #[ts(optional)]
    pub original_doi: Option<String>,
    /// The reasons as the list gives them. A list, not a finding.
    #[ts(optional)]
    pub reasons_text: Option<String>,
    pub source: Source,
    #[ts(optional)]
    pub dataset_date: Option<String>,
    /// `new`, `seen` or `dismissed`.
    pub state: String,
    #[ts(optional)]
    pub dismissal_id: Option<String>,
    pub pages: Vec<CitingPage>,
}

/// The alerts of a reference that are open or dismissed (a resolved one is history).
pub fn alerts_for_reference(
    conn: &Connection,
    reference_id: &str,
) -> Result<Vec<AlertView>, AppError> {
    let pages: Vec<CitingPage> = citing_pages(conn, reference_id)?
        .into_iter()
        .map(|(id, title)| CitingPage { id, title })
        .collect();
    let mut stmt = conn.prepare(
        "SELECT id, reference_id, nature, notice_doi, notice_date, original_doi, reasons_text, \
                source, dataset_date, state \
         FROM retraction_alert \
         WHERE reference_id = ?1 AND deleted_at IS NULL AND state IN ('new', 'seen', 'dismissed') \
         ORDER BY CASE nature WHEN 'retraction' THEN 0 WHEN 'expression_of_concern' THEN 1 ELSE 2 END, \
                  notice_date DESC",
    )?;
    let rows = stmt.query_map(params![reference_id], |r| {
        let nature: String = r.get(2)?;
        let source: String = r.get(7)?;
        let notice_doi: String = r.get(3)?;
        Ok(AlertView {
            id: r.get(0)?,
            reference_id: r.get(1)?,
            nature: Nature::from_stored(&nature).unwrap_or(Nature::Retraction),
            notice_doi: (!notice_doi.is_empty()).then_some(notice_doi),
            notice_date: r.get(4)?,
            original_doi: r.get(5)?,
            reasons_text: r.get(6)?,
            source: Source::from_stored(&source),
            dataset_date: r.get(8)?,
            state: r.get(9)?,
            dismissal_id: None,
            pages: pages.clone(),
        })
    })?;
    let mut views = rows.collect::<Result<Vec<_>, _>>()?;
    for view in &mut views {
        if view.state == "dismissed" {
            view.dismissal_id = dismissal_id(conn, view)?;
        }
    }
    Ok(views)
}

/// A short hash of the notice a dismissal was about: the paper, the kind and the notice.
fn fingerprint(reference_id: &str, nature: Nature, notice_doi: &str) -> String {
    let text = format!("{reference_id}\u{1f}{}\u{1f}{notice_doi}", nature.as_str());
    hex_prefix(&Sha256::digest(text.as_bytes()))
}

fn dismissal_id(conn: &Connection, view: &AlertView) -> Result<Option<String>, AppError> {
    let fp = fingerprint(
        &view.reference_id,
        view.nature,
        view.notice_doi.as_deref().unwrap_or(""),
    );
    Ok(conn
        .query_row(
            "SELECT id FROM integrity_dismissal WHERE subject_type = 'reference' AND subject_id = ?1 \
             AND check_kind = ?2 AND fingerprint = ?3 AND deleted_at IS NULL",
            params![view.reference_id, CHECK_KIND, fp],
            |r| r.get(0),
        )
        .optional()?)
}

/// Dismisses one alert, with a reason the person chose (or none). The same notice stays dismissed;
/// a new notice for the paper is a new alert and appears.
pub fn dismiss(
    conn: &Connection,
    alert_id: &str,
    reason_code: &str,
    reason_text: Option<&str>,
) -> Result<String, AppError> {
    if !REASON_CODES.contains(&reason_code) {
        return Err(AppError::Validation(
            "Choose one of the reasons in the list, or leave the reason empty.".into(),
        ));
    }
    let (workspace_id, reference_id, nature, notice_doi): (String, String, String, String) = conn
        .query_row(
            "SELECT workspace_id, reference_id, nature, notice_doi FROM retraction_alert \
             WHERE id = ?1 AND deleted_at IS NULL",
            params![alert_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()?
        .ok_or_else(|| AppError::NotFound {
            entity: "retraction_alert",
            id: alert_id.to_string(),
        })?;
    let nature = Nature::from_stored(&nature).unwrap_or(Nature::Retraction);
    let fp = fingerprint(&reference_id, nature, &notice_doi);
    let now = now_rfc3339();
    let id = generate_uuidv7();
    let note = reason_text
        .map(|t| t.trim().chars().take(500).collect::<String>())
        .filter(|t| !t.is_empty());
    conn.execute(
        "INSERT OR IGNORE INTO integrity_dismissal (id, workspace_id, subject_type, subject_id, \
         check_kind, fingerprint, reason_code, reason_text, created_at, updated_at, hlc) \
         VALUES (?1, ?2, 'reference', ?3, ?4, ?5, ?6, ?7, ?8, ?8, ?9)",
        params![
            id,
            workspace_id,
            reference_id,
            CHECK_KIND,
            fp,
            reason_code,
            note,
            now,
            generate_hlc("node0")
        ],
    )?;
    conn.execute(
        "UPDATE retraction_alert SET state = 'dismissed', updated_at = ?1, hlc = ?2 WHERE id = ?3",
        params![now, generate_hlc("node0"), alert_id],
    )?;
    let kept: String = conn.query_row(
        "SELECT id FROM integrity_dismissal WHERE subject_type = 'reference' AND subject_id = ?1 \
         AND check_kind = ?2 AND fingerprint = ?3 AND deleted_at IS NULL",
        params![reference_id, CHECK_KIND, fp],
        |r| r.get(0),
    )?;
    Ok(kept)
}

/// Brings a dismissed alert back.
pub fn undo_dismissal(conn: &Connection, alert_id: &str) -> Result<(), AppError> {
    let (reference_id, nature, notice_doi): (String, String, String) = conn
        .query_row(
            "SELECT reference_id, nature, notice_doi FROM retraction_alert \
             WHERE id = ?1 AND deleted_at IS NULL",
            params![alert_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?
        .ok_or_else(|| AppError::NotFound {
            entity: "retraction_alert",
            id: alert_id.to_string(),
        })?;
    let nature = Nature::from_stored(&nature).unwrap_or(Nature::Retraction);
    let fp = fingerprint(&reference_id, nature, &notice_doi);
    let now = now_rfc3339();
    conn.execute(
        "UPDATE integrity_dismissal SET deleted_at = ?1, updated_at = ?1, hlc = ?2 \
         WHERE subject_type = 'reference' AND subject_id = ?3 AND check_kind = ?4 \
           AND fingerprint = ?5 AND deleted_at IS NULL",
        params![now, generate_hlc("node0"), reference_id, CHECK_KIND, fp],
    )?;
    conn.execute(
        "UPDATE retraction_alert SET state = 'seen', updated_at = ?1, hlc = ?2 \
         WHERE id = ?3 AND state = 'dismissed'",
        params![now, generate_hlc("node0"), alert_id],
    )?;
    Ok(())
}

/// The most serious open notice for each reference of a workspace, for the warning on a citation.
pub fn open_notices(
    conn: &Connection,
    workspace_id: &str,
) -> Result<BTreeMap<String, Nature>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT reference_id, nature FROM retraction_alert \
         WHERE workspace_id = ?1 AND deleted_at IS NULL AND state IN ('new', 'seen') \
           AND nature IN ('retraction', 'expression_of_concern', 'correction')",
    )?;
    let rows = stmt.query_map(params![workspace_id], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
    })?;
    let rank = |n: Nature| match n {
        Nature::Retraction => 0,
        Nature::ExpressionOfConcern => 1,
        _ => 2,
    };
    let mut worst: BTreeMap<String, Nature> = BTreeMap::new();
    for row in rows {
        let (reference_id, nature) = row?;
        let Some(nature) = Nature::from_stored(&nature) else {
            continue;
        };
        worst
            .entry(reference_id)
            .and_modify(|current| {
                if rank(nature) < rank(*current) {
                    *current = nature;
                }
            })
            .or_insert(nature);
    }
    Ok(worst)
}

/// Marks the open alerts of a reference as seen (the person opened it).
pub fn mark_seen(conn: &Connection, reference_id: &str) -> Result<(), AppError> {
    conn.execute(
        "UPDATE retraction_alert SET state = 'seen', updated_at = ?1, hlc = ?2 \
         WHERE reference_id = ?3 AND deleted_at IS NULL AND state = 'new'",
        params![now_rfc3339(), generate_hlc("node0"), reference_id],
    )?;
    Ok(())
}
