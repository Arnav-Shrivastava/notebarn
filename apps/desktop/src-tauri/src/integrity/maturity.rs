// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! How far each integrity check can be trusted, in one table.
//!
//! Every check starts as Beta: it is a flag with a reason, and its precision and recall have not
//! been measured on a labelled set. Prompt 7.9 is the only one that changes an entry, and only to
//! `Measured` with the numbers it measured. The interface reads this table to show or hide the
//! "Beta" marker, so a check cannot claim more than has been measured.

use serde::Serialize;
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Maturity {
    Beta,
    Measured {
        precision: f64,
        recall: f64,
        /// How many labelled examples the numbers come from.
        n: u32,
        /// The date of the measurement, `YYYY-MM-DD`.
        date: &'static str,
    },
}

/// The checks of Phase 7. Add a row with the prompt that adds the check.
pub const CHECKS: &[(&str, Maturity)] = &[
    ("reference_verification", Maturity::Beta),
    ("retraction", Maturity::Beta),
    ("source_hints", Maturity::Beta),
    ("checklist", Maturity::Beta),
    ("discovery", Maturity::Beta),
    ("follow_feed", Maturity::Beta),
    ("passage_support", Maturity::Beta),
    ("review_screening", Maturity::Beta),
];

/// The maturity of a check. An id that is not in the table is Beta.
pub fn maturity(check_id: &str) -> Maturity {
    CHECKS
        .iter()
        .find(|(id, _)| *id == check_id)
        .map_or(Maturity::Beta, |(_, m)| *m)
}

/// What the interface receives for one check.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct MaturityView {
    pub check_id: String,
    pub beta: bool,
    pub precision: Option<f64>,
    pub recall: Option<f64>,
    pub n: Option<u32>,
    pub date: Option<String>,
}

pub fn all() -> Vec<MaturityView> {
    CHECKS
        .iter()
        .map(|(id, m)| match *m {
            Maturity::Beta => MaturityView {
                check_id: (*id).to_string(),
                beta: true,
                precision: None,
                recall: None,
                n: None,
                date: None,
            },
            Maturity::Measured {
                precision,
                recall,
                n,
                date,
            } => MaturityView {
                check_id: (*id).to_string(),
                beta: false,
                precision: Some(precision),
                recall: Some(recall),
                n: Some(n),
                date: Some(date.to_string()),
            },
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_check_is_beta_until_it_is_measured() {
        for (id, m) in CHECKS {
            assert_eq!(
                *m,
                Maturity::Beta,
                "{id} must be Beta until 7.9 measures it"
            );
        }
        assert_eq!(maturity("not a check"), Maturity::Beta);
    }

    #[test]
    fn the_ids_are_unique_and_every_one_is_in_the_view() {
        let views = all();
        assert_eq!(views.len(), CHECKS.len());
        for (i, a) in CHECKS.iter().enumerate() {
            for b in &CHECKS[i + 1..] {
                assert_ne!(a.0, b.0);
            }
        }
        assert!(views.iter().all(|v| v.beta));
    }
}
