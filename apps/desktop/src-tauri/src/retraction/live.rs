// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! "Check this paper now": asks OpenAlex and Crossref about one paper, on the person's action only.
//!
//! One DOI is sent to each service that is switched on. There is no library-wide live check: it
//! would send every DOI. A notice found here becomes an alert the same way as one from the list,
//! with the service named as its source.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::alerts::{self, Incoming, Source};
use super::notice::Nature;
use crate::db::Db;
use crate::error::AppError;
use crate::integrity::matching::normalize_doi;
use crate::resolvers::providers::{crossref, openalex};
use crate::resolvers::transport::{Transport, TransportError};
use crate::resolvers::types::ResolverSettings;

/// What happened when one service was asked.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(rename = "LiveAnswer")]
pub enum Answer {
    /// The service answered.
    Answered,
    /// The service is switched off in Online lookups.
    Off,
    /// The service could not be reached or was at its limit.
    Unavailable,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "LiveCheckResult")]
pub struct Outcome {
    pub crossref: Answer,
    pub openalex: Answer,
    /// Notices the services list for this paper (a notice already known is counted too).
    pub notices_found: u32,
    pub new_alerts: u32,
}

/// The notices in a Crossref work record: its `updated-by` list, read for retractions, expressions
/// of concern and corrections. Other update types (new versions, addenda) are not notices.
pub fn crossref_notices(body: &str) -> Vec<Incoming> {
    let Ok(value) = serde_json::from_str::<serde_json::Value>(body) else {
        return Vec::new();
    };
    let Some(updates) = value["message"]["updated-by"].as_array() else {
        return Vec::new();
    };
    updates
        .iter()
        .filter_map(|u| {
            let nature = match u["type"].as_str()?.to_ascii_lowercase().as_str() {
                "retraction" => Nature::Retraction,
                "expression_of_concern" => Nature::ExpressionOfConcern,
                "correction" | "corrigendum" | "erratum" => Nature::Correction,
                _ => return None,
            };
            let parts = u["updated"]["date-parts"][0].as_array();
            let number = |i: usize| parts.and_then(|p| p.get(i)).and_then(|n| n.as_u64());
            let date = number(0).map(|y| match (number(1), number(2)) {
                (Some(m), Some(d)) => format!("{y:04}-{m:02}-{d:02}"),
                (Some(m), None) => format!("{y:04}-{m:02}"),
                _ => format!("{y:04}"),
            });
            Some(Incoming {
                nature,
                notice_doi: u["DOI"].as_str().map(normalize_doi).unwrap_or_default(),
                notice_date: date,
                original_doi: None,
                reasons: String::new(),
                source: Source::Crossref,
            })
        })
        .collect()
}

/// Whether an OpenAlex work record says the work is retracted.
pub fn openalex_retracted(body: &str) -> bool {
    serde_json::from_str::<serde_json::Value>(body)
        .map(|v| v["is_retracted"].as_bool() == Some(true))
        .unwrap_or(false)
}

/// Asks the services about one reference and records what they list. The reference needs a DOI.
pub async fn check_paper(
    db: &Db,
    transport: &dyn Transport,
    settings: &ResolverSettings,
    reference_id: &str,
    today: &str,
) -> Result<Outcome, AppError> {
    let (workspace_id, doi): (String, Option<String>) = db.with_reader(|c| {
        c.query_row(
            "SELECT workspace_id, doi FROM reference WHERE id = ?1 AND deleted_at IS NULL",
            rusqlite::params![reference_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => AppError::NotFound {
                entity: "reference",
                id: reference_id.to_string(),
            },
            other => other.into(),
        })
    })?;
    let doi = doi
        .as_deref()
        .map(normalize_doi)
        .filter(|d| !d.is_empty())
        .ok_or_else(|| {
            AppError::Validation(
                "This reference has no DOI, so it cannot be checked now. Add its DOI and try again."
                    .into(),
            )
        })?;
    if !settings.is_enabled("crossref") && !settings.is_enabled("openalex") {
        return Err(AppError::Validation(
            "Crossref and OpenAlex are both switched off in Settings, Online lookups. Turn one on to check this paper."
                .into(),
        ));
    }

    let mut found: Vec<Incoming> = Vec::new();
    let mut openalex_answer = Answer::Off;
    let mut crossref_answer = Answer::Off;

    if settings.is_enabled("openalex") {
        openalex_answer = match openalex::resolve_openalex(transport, &doi).await {
            Ok(resp) if resp.status < 300 => {
                if openalex_retracted(&resp.body) {
                    found.push(Incoming {
                        nature: Nature::Retraction,
                        notice_doi: String::new(),
                        notice_date: None,
                        original_doi: Some(doi.clone()),
                        reasons: String::new(),
                        source: Source::OpenAlex,
                    });
                }
                Answer::Answered
            }
            Err(TransportError::NotFound) => Answer::Answered,
            _ => Answer::Unavailable,
        };
    }
    if settings.is_enabled("crossref") {
        crossref_answer =
            match crossref::resolve_crossref(transport, &doi, settings.contact()).await {
                Ok(resp) if resp.status < 300 => {
                    found.extend(crossref_notices(&resp.body).into_iter().map(|mut n| {
                        n.original_doi = Some(doi.clone());
                        n
                    }));
                    Answer::Answered
                }
                Err(TransportError::NotFound) => Answer::Answered,
                _ => Answer::Unavailable,
            };
    }

    // OpenAlex repeating a retraction that Crossref names is one notice, counted once.
    if found
        .iter()
        .any(|n| n.source == Source::Crossref && n.nature == Nature::Retraction)
    {
        found.retain(|n| n.source != Source::OpenAlex);
    }
    let notices_found = u32::try_from(found.len()).unwrap_or(u32::MAX);
    let new_alerts = db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let applied = alerts::apply(&tx, &workspace_id, reference_id, &found, today)?;
        alerts::notify(&tx, &applied.created)?;
        tx.commit()?;
        Ok(u32::try_from(applied.created.len()).unwrap_or(u32::MAX))
    })?;
    Ok(Outcome {
        crossref: crossref_answer,
        openalex: openalex_answer,
        notices_found,
        new_alerts,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::references::create_item;
    use crate::db::workspaces::create_workspace;
    use crate::db::DbPaths;
    use crate::models::{CreateItemInput, CreateWorkspaceInput};
    use crate::resolvers::transport::MockTransport;

    const CROSSREF_RETRACTED: &str = r#"{"message":{"DOI":"10.1000/a","updated-by":[
        {"DOI":"10.1000/a.retraction","type":"retraction","source":"retraction-watch","label":"Retraction","updated":{"date-parts":[[2024,4,11]]}},
        {"DOI":"10.1000/a.erratum","type":"correction","updated":{"date-parts":[[2023,1]]}},
        {"DOI":"10.1000/a.v2","type":"new_version","updated":{"date-parts":[[2023,2,2]]}}]}}"#;

    #[test]
    fn crossref_updates_are_read_as_notices_and_other_updates_are_not() {
        let notices = crossref_notices(CROSSREF_RETRACTED);
        assert_eq!(notices.len(), 2);
        assert_eq!(notices[0].nature, Nature::Retraction);
        assert_eq!(notices[0].notice_date.as_deref(), Some("2024-04-11"));
        assert_eq!(notices[0].notice_doi, "10.1000/a.retraction");
        assert_eq!(notices[1].nature, Nature::Correction);
        assert_eq!(notices[1].notice_date.as_deref(), Some("2023-01"));
        assert!(crossref_notices("not json").is_empty());
        assert!(crossref_notices(r#"{"message":{}}"#).is_empty());
    }

    #[test]
    fn openalex_is_retracted_is_read_and_anything_else_is_not() {
        assert!(openalex_retracted(r#"{"id":"W1","is_retracted":true}"#));
        assert!(!openalex_retracted(r#"{"id":"W1","is_retracted":false}"#));
        assert!(!openalex_retracted(r#"{"id":"W1"}"#));
        assert!(!openalex_retracted("<html>"));
    }

    fn setup(doi: Option<&str>) -> (tempfile::TempDir, Db, String) {
        let tmp = tempfile::tempdir().unwrap();
        let (db, _) = Db::init(DbPaths::from_base_dir(tmp.path().to_path_buf()).unwrap()).unwrap();
        let ws = create_workspace(
            &db,
            CreateWorkspaceInput {
                name: "Live".into(),
                slug: None,
                icon: None,
                description: None,
            },
        )
        .unwrap();
        let id = create_item(
            &db,
            CreateItemInput {
                workspace_id: ws.id,
                item_type: "journalArticle".into(),
                title: "A live paper".into(),
                abstract_text: None,
                publication_title: None,
                date: None,
                volume: None,
                issue: None,
                pages: None,
                publisher: None,
                language: None,
                doi: doi.map(str::to_string),
                isbn: None,
                arxiv_id: None,
                pmid: None,
                url: None,
                citation_key: None,
                extra_fields: None,
                status: None,
                creators: None,
                collection_ids: None,
                tags: None,
            },
        )
        .unwrap()
        .reference
        .id;
        (tmp, db, id)
    }

    #[tokio::test]
    async fn one_paper_is_asked_of_two_services_and_one_retraction_is_one_alert() {
        let (_tmp, db, id) = setup(Some("https://doi.org/10.1000/A"));
        let mock = MockTransport::new();
        mock.register_fixture("api.crossref.org", 200, CROSSREF_RETRACTED.into())
            .await;
        mock.register_fixture(
            "api.openalex.org",
            200,
            r#"{"id":"W1","is_retracted":true}"#.into(),
        )
        .await;
        let outcome = check_paper(&db, &mock, &ResolverSettings::default(), &id, "2026-12-04")
            .await
            .unwrap();
        assert_eq!(
            (outcome.crossref, outcome.openalex),
            (Answer::Answered, Answer::Answered)
        );
        // Both services report the retraction; it is one notice. Crossref also lists a correction.
        assert_eq!((outcome.notices_found, outcome.new_alerts), (2, 2));
        let sources: Vec<String> = db
            .with_reader(|c| {
                let mut s =
                    c.prepare("SELECT DISTINCT source FROM retraction_alert ORDER BY source")?;
                let rows = s.query_map([], |r| r.get(0))?;
                Ok(rows.collect::<Result<Vec<_>, _>>()?)
            })
            .unwrap();
        assert_eq!(sources, ["crossref"]);
        // Asking again adds nothing.
        let again = check_paper(&db, &mock, &ResolverSettings::default(), &id, "2026-12-05")
            .await
            .unwrap();
        assert_eq!(again.new_alerts, 0);
        // Exactly one DOI was sent to each service, and nothing else about the paper.
        let sent: Vec<String> = mock.requests().into_iter().map(|r| r.url).collect();
        assert_eq!(sent.len(), 4);
        assert!(sent.iter().all(|u| u.contains("10.1000")));
        assert!(sent
            .iter()
            .all(|u| !u.to_lowercase().contains("live%20paper")));
    }

    #[tokio::test]
    async fn a_reference_without_a_doi_and_two_services_switched_off_are_explained() {
        let (_tmp, db, id) = setup(None);
        let mock = MockTransport::new();
        let none = check_paper(&db, &mock, &ResolverSettings::default(), &id, "d").await;
        assert!(matches!(none, Err(AppError::Validation(m)) if m.contains("no DOI")));
        assert!(mock.requests().is_empty());

        let (_tmp2, db2, id2) = setup(Some("10.1000/a"));
        let mut off = ResolverSettings::default();
        off.provider_enabled.insert("crossref".into(), false);
        off.provider_enabled.insert("openalex".into(), false);
        let none = check_paper(&db2, &mock, &off, &id2, "d").await;
        assert!(matches!(none, Err(AppError::Validation(m)) if m.contains("switched off")));
        assert!(mock.requests().is_empty());
    }

    #[tokio::test]
    async fn an_unreachable_service_is_reported_not_treated_as_clear() {
        let (_tmp, db, id) = setup(Some("10.1000/a"));
        let mock = MockTransport::new();
        mock.go_offline();
        let outcome = check_paper(&db, &mock, &ResolverSettings::default(), &id, "d")
            .await
            .unwrap();
        assert_eq!(
            (outcome.crossref, outcome.openalex),
            (Answer::Unavailable, Answer::Unavailable)
        );
        assert_eq!(outcome.new_alerts, 0);
    }

    fn from_the_list() -> Incoming {
        Incoming {
            nature: Nature::Retraction,
            notice_doi: "10.1000/a.retraction".into(),
            notice_date: Some("2024-04-11".into()),
            original_doi: Some("10.1000/a".into()),
            reasons: "Error in Data;".into(),
            source: Source::RetractionWatch,
        }
    }

    fn match_the_list(db: &Db, id: &str) -> usize {
        db.with_writer(|c| {
            let ws: String = c.query_row("SELECT workspace_id FROM reference", [], |r| r.get(0))?;
            let applied = alerts::apply(c, &ws, id, &[from_the_list()], "2026-12-09")?;
            alerts::notify(c, &applied.created)?;
            Ok(applied.created.len())
        })
        .unwrap()
    }

    async fn only_openalex_says_retracted(db: &Db, id: &str) -> Outcome {
        let mock = MockTransport::new();
        mock.register_fixture(
            "api.openalex.org",
            200,
            r#"{"id":"W1","is_retracted":true}"#.into(),
        )
        .await;
        let mut settings = ResolverSettings::default();
        settings.provider_enabled.insert("crossref".into(), false);
        check_paper(db, &mock, &settings, id, "2026-12-09")
            .await
            .unwrap()
    }

    fn boxes(db: &Db, id: &str) -> Vec<alerts::AlertView> {
        db.with_reader(|c| alerts::alerts_for_reference(c, id))
            .unwrap()
    }

    fn notifications(db: &Db) -> i64 {
        db.with_reader(|c| {
            Ok(c.query_row("SELECT COUNT(*) FROM app_notification", [], |r| r.get(0))?)
        })
        .unwrap()
    }

    #[tokio::test]
    async fn openalex_after_the_list_adds_no_second_box() {
        let (_tmp, db, id) = setup(Some("10.1000/a"));
        assert_eq!(match_the_list(&db, &id), 1);
        let outcome = only_openalex_says_retracted(&db, &id).await;
        assert_eq!((outcome.notices_found, outcome.new_alerts), (1, 0));
        assert_eq!(boxes(&db, &id).len(), 1);
        assert_eq!(boxes(&db, &id)[0].source, Source::RetractionWatch);
        assert_eq!(notifications(&db), 1);
    }

    #[tokio::test]
    async fn a_dismissed_openalex_box_stays_dismissed_when_the_list_names_the_notice() {
        let (_tmp, db, id) = setup(Some("10.1000/a"));
        assert_eq!(only_openalex_says_retracted(&db, &id).await.new_alerts, 1);
        let first = boxes(&db, &id)[0].id.clone();
        db.with_writer(|c| alerts::dismiss(c, &first, "i_checked_it", Some("read it")))
            .unwrap();

        assert_eq!(match_the_list(&db, &id), 0, "nothing new to announce");
        let shown = boxes(&db, &id);
        assert_eq!(shown.len(), 1);
        assert_eq!(shown[0].source, Source::RetractionWatch);
        assert_eq!(shown[0].state, "dismissed");
        assert!(shown[0].dismissal_id.is_some(), "the reason moved with it");
        assert_eq!(notifications(&db), 1);

        db.with_writer(|c| alerts::undo_dismissal(c, &shown[0].id))
            .unwrap();
        assert_eq!(boxes(&db, &id)[0].state, "seen");
        // Asking OpenAlex again still adds nothing.
        assert_eq!(only_openalex_says_retracted(&db, &id).await.new_alerts, 0);
        assert_eq!(boxes(&db, &id).len(), 1);
    }

    #[test]
    fn two_boxes_from_before_become_one_and_stay_dismissed() {
        for dismissed_source in ["retraction_watch", "openalex"] {
            let (_tmp, db, id) = setup(Some("10.1000/a"));
            match_the_list(&db, &id);
            db.with_writer(|c| {
                // As an earlier version wrote it: a second row for the same retraction.
                c.execute(
                    "INSERT INTO retraction_alert (id, workspace_id, reference_id, nature, \
                     notice_doi, source, state, first_seen_at, created_at, updated_at, hlc) \
                     SELECT 'second', workspace_id, reference_id, nature, '', 'openalex', 'new', \
                     first_seen_at, created_at, updated_at, hlc FROM retraction_alert",
                    [],
                )?;
                let dismissed: String = c.query_row(
                    "SELECT id FROM retraction_alert WHERE source = ?1",
                    [dismissed_source],
                    |r| r.get(0),
                )?;
                alerts::dismiss(c, &dismissed, "other", None)?;
                Ok(())
            })
            .unwrap();
            assert_eq!(boxes(&db, &id).len(), 2);

            assert_eq!(alerts::fold_all_openalex_repeats(&db).unwrap(), 1);
            let shown = boxes(&db, &id);
            assert_eq!(shown.len(), 1, "{dismissed_source}");
            assert_eq!(shown[0].state, "dismissed", "{dismissed_source}");
            assert!(shown[0].dismissal_id.is_some(), "{dismissed_source}");
            assert_eq!(alerts::fold_all_openalex_repeats(&db).unwrap(), 0);
        }
    }
}
