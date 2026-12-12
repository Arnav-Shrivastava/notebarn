// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! What a discovery run will send and what it will cost, shown before it starts.
//!
//! The counts are the most a run can need (a paper that cites 400 works needs four lists), so the
//! person is never told less than the truth. The price is OpenAlex's, in dollars of the day's free
//! allowance: a lookup of one work is free, a filtered list costs one hundredth of a cent.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::BATCH;
use crate::resolvers::openalex_budget;

/// Lists a paper's own explorer can need at most: four of references (400 in batches of 100), one
/// of related works and one page of citing works.
const PAPER_LISTS: u32 = 6;
/// The same for one seed: the references and one page of citing works.
const SEED_LISTS: u32 = 5;
/// The lists that look up details of the works found by "Missing from my library" (at most 200).
const MISSING_DETAIL_LISTS: u32 = 2;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(rename = "DiscoveryPlanKind")]
pub enum PlanKind {
    /// The explorer of one paper: its DOI is sent.
    Paper,
    /// "Find related to these": the DOIs of the seeds are sent.
    Seeds,
    /// "Missing from my library": the DOIs of the library's papers are sent, in batches.
    Missing,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "DiscoveryPlan")]
pub struct Plan {
    pub kind: PlanKind,
    /// How many DOIs (or OpenAlex ids) are sent in all.
    pub items: u32,
    /// The most requests the run makes.
    pub requests: u32,
    /// The most it costs, in dollars of the free allowance.
    pub cost_usd: f64,
    /// `cost_usd` as a share of the whole day's allowance, 0 to 1.
    pub share_of_allowance: f64,
    pub allowance_usd: f64,
    pub left_today_usd: f64,
    /// The rest of today's allowance covers the run.
    pub affordable: bool,
    /// OpenAlex has already said today's allowance is used up.
    pub exhausted: bool,
    /// When the allowance resets, an RFC 3339 time.
    pub resets_at: String,
    pub has_key: bool,
    /// A run over the whole library asks every time; a single paper may be remembered.
    pub library_wide: bool,
}

pub fn plan(kind: PlanKind, items: u32, has_key: bool, now: DateTime<Utc>) -> Plan {
    let batches = items.div_ceil(BATCH as u32);
    let (lists, requests) = match kind {
        PlanKind::Paper => (PAPER_LISTS, PAPER_LISTS + 1),
        PlanKind::Seeds => (items * SEED_LISTS, items * (SEED_LISTS + 1)),
        PlanKind::Missing => (
            batches + MISSING_DETAIL_LISTS,
            batches + MISSING_DETAIL_LISTS,
        ),
    };
    let cost = openalex_budget::estimate(lists, 0);
    let state = openalex_budget::snapshot(now, has_key);
    let left = (state.allowance_usd - state.spent_usd).max(0.0);
    Plan {
        kind,
        items,
        requests,
        cost_usd: cost,
        share_of_allowance: if state.allowance_usd > 0.0 {
            (cost / state.allowance_usd).min(1.0)
        } else {
            1.0
        },
        allowance_usd: state.allowance_usd,
        left_today_usd: left,
        affordable: !state.exhausted && cost <= left + f64::EPSILON,
        exhausted: state.exhausted,
        resets_at: state.resets_at,
        has_key,
        library_wide: !matches!(kind, PlanKind::Paper),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn now() -> DateTime<Utc> {
        // A day far from every other test's, so the shared day's ledger starts empty.
        DateTime::parse_from_rfc3339("2031-03-04T10:00:00Z")
            .unwrap()
            .with_timezone(&Utc)
    }

    #[test]
    fn a_paper_costs_a_fraction_of_a_cent_and_says_the_most_it_can_be() {
        let plan = plan(PlanKind::Paper, 1, false, now());
        assert_eq!(plan.requests, 7);
        assert!(plan.cost_usd > 0.0 && plan.cost_usd < 0.001);
        assert!(
            plan.share_of_allowance < 0.01,
            "{}",
            plan.share_of_allowance
        );
        assert!(plan.affordable && !plan.library_wide);
    }

    #[test]
    fn a_300_paper_library_is_a_handful_of_requests() {
        let plan = plan(PlanKind::Missing, 300, false, now());
        assert_eq!(
            plan.requests, 5,
            "three batches of reference lists and two of details"
        );
        assert!(plan.requests <= 10);
        assert!(plan.library_wide);
        assert!(
            (plan.share_of_allowance - 0.005).abs() < 1e-9,
            "{}",
            plan.share_of_allowance
        );
    }

    #[test]
    fn seeds_cost_by_how_many_there_are_and_a_key_makes_the_share_smaller() {
        let without = plan(PlanKind::Seeds, 30, false, now());
        let with = plan(PlanKind::Seeds, 30, true, now());
        assert_eq!(without.requests, 180);
        assert!((without.share_of_allowance - with.share_of_allowance * 10.0).abs() < 1e-9);
    }
}
