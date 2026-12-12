// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! What a run of checks will ask, worked out before anything is sent, so the person can see it
//! and agree. The numbers are estimates from the references' own fields; the real counts depend
//! on the answers, and a run never exceeds the OpenAlex cap in the plan.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::subject::Subject;
use super::thresholds::{
    EXPECTED_LATENCY_MS, EXPECTED_UNSETTLED_WITHOUT_DOI, EXPECTED_UNSETTLED_WITH_DOI,
};
use crate::resolvers::limits::{rule, Identity, RequestKind};
use crate::resolvers::openalex_budget::{self, OpenAlexCall};
use crate::resolvers::types::ResolverSettings;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ServiceLoad {
    /// The name shown to the person, such as "Crossref".
    pub service: String,
    /// The key of the host in the registry and of the switch in Online lookups.
    pub host_id: String,
    pub requests: u32,
    pub switched_off: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "VerificationPlan")]
pub struct Plan {
    pub references: u32,
    pub with_doi: u32,
    pub loads: Vec<ServiceLoad>,
    /// Paid searches the run may make at most (the cap), and how many it is expected to make.
    pub openalex_search_cap: u32,
    pub openalex_searches_expected: u32,
    pub openalex_cost_usd: f64,
    /// The share of today's free allowance the expected cost is, 0 to 1 and over.
    pub openalex_share_of_allowance: f64,
    pub openalex_has_key: bool,
    pub openalex_exhausted: bool,
    #[ts(type = "number")]
    pub seconds: u64,
}

fn ceil_share(count: u32, share: f64) -> u32 {
    (f64::from(count) * share).ceil() as u32
}

fn seconds_for(service: &'static str, kind: RequestKind, who: Identity, requests: u32) -> f64 {
    let spacing = rule(service, kind, who).min_spacing.as_secs_f64();
    f64::from(requests) * (spacing + EXPECTED_LATENCY_MS as f64 / 1000.0)
}

/// Works out the plan for these references.
pub fn plan(
    subjects: &[Subject],
    settings: &ResolverSettings,
    search_cap: u32,
    has_key: bool,
    now: DateTime<Utc>,
) -> Plan {
    let references = subjects.len() as u32;
    let with_doi = subjects.iter().filter(|s| s.doi().is_some()).count() as u32;
    let without_doi = references - with_doi;
    let arxiv_ids = subjects.iter().filter(|s| s.arxiv_id().is_some()).count() as u32;
    let pmids = subjects.iter().filter(|s| s.pmid().is_some()).count() as u32;
    let preprints = subjects
        .iter()
        .filter(|s| s.record.is_preprint() && s.arxiv_id().is_none())
        .count() as u32;

    let unsettled = ceil_share(with_doi, EXPECTED_UNSETTLED_WITH_DOI)
        + ceil_share(without_doi, EXPECTED_UNSETTLED_WITHOUT_DOI);

    let crossref = references;
    let openalex_single = ceil_share(with_doi, EXPECTED_UNSETTLED_WITH_DOI);
    let pubmed = pmids + unsettled;
    let arxiv = arxiv_ids + preprints;
    let doi_org = ceil_share(with_doi, EXPECTED_UNSETTLED_WITH_DOI);
    let searches = unsettled.min(search_cap);

    let who = Identity {
        polite: settings.contact().is_some(),
        openalex_key: has_key,
    };
    let loads = vec![
        ("Crossref", "crossref", crossref),
        ("OpenAlex", "openalex", openalex_single + searches),
        ("PubMed", "pubmed", pubmed),
        ("arXiv", "arxiv", arxiv),
        ("doi.org", "doi", doi_org),
    ]
    .into_iter()
    .map(|(service, host, requests)| ServiceLoad {
        service: service.to_string(),
        host_id: host.to_string(),
        requests,
        switched_off: !settings.is_enabled(host),
    })
    .filter(|l| l.requests > 0 || l.switched_off)
    .collect();

    let kind_of_crossref = if with_doi == references {
        RequestKind::Single
    } else {
        RequestKind::Query
    };
    let seconds = seconds_for("crossref", kind_of_crossref, who, crossref)
        + seconds_for("openalex", RequestKind::Single, who, openalex_single)
        + seconds_for("openalex", RequestKind::Query, who, searches)
        + seconds_for("pubmed", RequestKind::Single, who, pubmed)
        + seconds_for("arxiv", RequestKind::Single, who, arxiv)
        + seconds_for("doi", RequestKind::Single, who, doi_org);

    let cost = f64::from(searches) * OpenAlexCall::Search.cost();
    let allowance = openalex_budget::allowance(has_key);
    Plan {
        references,
        with_doi,
        loads,
        openalex_search_cap: search_cap,
        openalex_searches_expected: searches,
        openalex_cost_usd: cost,
        openalex_share_of_allowance: if allowance > 0.0 {
            cost / allowance
        } else {
            0.0
        },
        openalex_has_key: has_key,
        openalex_exhausted: openalex_budget::is_exhausted(now),
        seconds: seconds.ceil() as u64,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::integrity::matching::{Person, Record};

    fn subject(doi: Option<&str>) -> Subject {
        Subject {
            reference_id: "r".into(),
            workspace_id: "w".into(),
            language: None,
            record: Record {
                title: "A title".into(),
                authors: vec![Person {
                    family: Some("Walker".into()),
                    ..Person::default()
                }],
                doi: doi.map(str::to_string),
                item_type: Some("journalArticle".into()),
                ..Record::default()
            },
        }
    }

    fn many(n: usize, doi: bool) -> Vec<Subject> {
        (0..n)
            .map(|i| subject(doi.then(|| format!("10.1000/{i}")).as_deref()))
            .collect()
    }

    fn now() -> DateTime<Utc> {
        Utc::now()
    }

    #[test]
    fn every_reference_asks_crossref_once_and_the_paid_searches_follow_the_unsettled_ones() {
        let plan = plan(
            &many(120, false),
            &ResolverSettings::default(),
            50,
            false,
            now(),
        );
        assert_eq!(plan.references, 120);
        let crossref = plan.loads.iter().find(|l| l.host_id == "crossref").unwrap();
        assert_eq!(crossref.requests, 120);
        // 30 % of 120 are expected to stay unsettled.
        assert_eq!(plan.openalex_searches_expected, 36);
        assert!((plan.openalex_cost_usd - 0.036).abs() < 1e-9);
        assert!((plan.openalex_share_of_allowance - 0.36).abs() < 1e-9);
    }

    #[test]
    fn the_cap_limits_the_paid_searches_in_the_plan() {
        let plan = plan(
            &many(500, false),
            &ResolverSettings::default(),
            50,
            false,
            now(),
        );
        assert_eq!(plan.openalex_searches_expected, 50);
        assert_eq!(plan.openalex_search_cap, 50);
    }

    #[test]
    fn a_key_raises_the_allowance_ten_times_so_the_share_falls() {
        let plain = plan(
            &many(120, false),
            &ResolverSettings::default(),
            50,
            false,
            now(),
        );
        let keyed = plan(
            &many(120, false),
            &ResolverSettings::default(),
            50,
            true,
            now(),
        );
        assert!(
            (plain.openalex_share_of_allowance / keyed.openalex_share_of_allowance - 10.0).abs()
                < 1e-6
        );
    }

    #[test]
    fn a_switched_off_service_is_listed_as_off() {
        let mut settings = ResolverSettings::default();
        settings.provider_enabled.insert("pubmed".into(), false);
        let plan = plan(&many(10, false), &settings, 50, false, now());
        assert!(plan
            .loads
            .iter()
            .any(|l| l.host_id == "pubmed" && l.switched_off));
    }

    #[test]
    fn an_email_makes_the_estimate_shorter() {
        let polite = ResolverSettings {
            contact_email: "me@example.org".into(),
            ..ResolverSettings::default()
        };
        let anonymous = plan(
            &many(100, false),
            &ResolverSettings::default(),
            50,
            false,
            now(),
        );
        let with_email = plan(&many(100, false), &polite, 50, false, now());
        assert!(with_email.seconds < anonymous.seconds);
    }

    #[test]
    fn references_with_a_doi_need_far_fewer_paid_searches() {
        let plan = plan(
            &many(100, true),
            &ResolverSettings::default(),
            50,
            false,
            now(),
        );
        assert_eq!(plan.openalex_searches_expected, 15);
        assert_eq!(plan.with_doi, 100);
    }
}
