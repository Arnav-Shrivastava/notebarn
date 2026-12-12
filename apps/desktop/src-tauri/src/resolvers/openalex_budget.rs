// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! OpenAlex is paid for by a daily dollar budget, not by a count of requests.
//!
//! Read from OpenAlex's help pages on 2026-12-04: a free key has $1 a day, and a key is optional.
//! The page does not state the budget with no key; it says a free key "raises your daily budget
//! 10x", so with no key it is one tenth of that, $0.10 (our reading, not a quoted figure). The
//! budget resets at midnight UTC. A lookup of one work by its DOI or id is free, a filtered list
//! costs about $0.0001 and a search about $0.001 (the page shows these as example output).
//!
//! The app counts what it spends from the `X-RateLimit-Cost-USD` header (dollars) when OpenAlex
//! sends one, and otherwise from those prices, and it stops asking for the rest of the day when
//! OpenAlex says the budget is used up. A refusal for the budget is a `429` whose body names
//! `"reason": "daily_budget"`.
//!
//! Confirmed against a live response on 2026-12-04, with no key: `X-RateLimit-Limit-USD: 0.1`
//! (so the keyless budget is $0.10), a search answered `X-RateLimit-Cost-USD: 0.001` and
//! `X-RateLimit-Credits-Used: 10` (one credit is $0.0001), and a lookup by DOI answered cost 0.
//! `X-RateLimit-Credits-Used` is in credits, not dollars, and is not read.

use chrono::{DateTime, Duration, NaiveDate, TimeZone, Utc};
use serde::Serialize;
use std::sync::{Mutex, OnceLock};
use ts_rs::TS;

/// The free budget with no key, in dollars a day.
pub const KEYLESS_DAILY_USD: f64 = 0.10;
/// The free budget with a free key, in dollars a day.
pub const KEYED_DAILY_USD: f64 = 1.00;

/// The cost of one request of each kind, in dollars.
pub const COST_SINGLE: f64 = 0.0;
pub const COST_LIST: f64 = 0.0001;
pub const COST_SEARCH: f64 = 0.001;

/// What a request to OpenAlex asks for, so its cost can be counted against the daily allowance.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OpenAlexCall {
    /// One work by id or DOI.
    Single,
    /// A filtered list (`doi:a|b|c`, `cites:`).
    List,
    /// A search by words.
    Search,
}

impl OpenAlexCall {
    pub fn cost(self) -> f64 {
        match self {
            Self::Single => COST_SINGLE,
            Self::List => COST_LIST,
            Self::Search => COST_SEARCH,
        }
    }

    /// Reads the kind from the request's address.
    pub fn classify(url: &str) -> Self {
        let path_and_query = url.split("api.openalex.org").nth(1).unwrap_or(url);
        let (path, query) = path_and_query
            .split_once('?')
            .unwrap_or((path_and_query, ""));
        if query.split('&').any(|p| p.starts_with("search=")) {
            Self::Search
        } else if path.trim_end_matches('/') == "/works" || query.contains("filter=") {
            Self::List
        } else {
            Self::Single
        }
    }
}

/// Where the day's budget stands, for Settings and for the plan before a run.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct BudgetState {
    pub day: String,
    pub allowance_usd: f64,
    pub spent_usd: f64,
    /// `spent / allowance`, 0 to 1 (more if OpenAlex let more through than we counted).
    pub used_fraction: f64,
    pub has_key: bool,
    /// OpenAlex refused a request today because the budget was used up.
    pub exhausted: bool,
    /// When the budget resets, an RFC 3339 time (the next midnight UTC).
    pub resets_at: String,
}

#[derive(Debug, Clone)]
struct Ledger {
    day: NaiveDate,
    spent: f64,
    exhausted: bool,
}

impl Ledger {
    fn fresh(day: NaiveDate) -> Self {
        Self {
            day,
            spent: 0.0,
            exhausted: false,
        }
    }
}

fn state() -> &'static Mutex<Ledger> {
    static STATE: OnceLock<Mutex<Ledger>> = OnceLock::new();
    STATE.get_or_init(|| Mutex::new(Ledger::fresh(Utc::now().date_naive())))
}

fn roll(ledger: &mut Ledger, now: DateTime<Utc>) {
    if now.date_naive() != ledger.day {
        *ledger = Ledger::fresh(now.date_naive());
    }
}

fn next_midnight(day: NaiveDate) -> DateTime<Utc> {
    let next = day + Duration::days(1);
    Utc.from_utc_datetime(&next.and_hms_opt(0, 0, 0).expect("midnight exists"))
}

/// The day's allowance in dollars.
pub fn allowance(has_key: bool) -> f64 {
    if has_key {
        KEYED_DAILY_USD
    } else {
        KEYLESS_DAILY_USD
    }
}

/// Adds the cost of one request to today's total. `reported` is what OpenAlex's header said, when
/// it said anything.
pub fn record(now: DateTime<Utc>, call: OpenAlexCall, reported: Option<f64>) {
    let mut ledger = state().lock().unwrap();
    roll(&mut ledger, now);
    ledger.spent += reported
        .filter(|c| c.is_finite() && *c >= 0.0)
        .unwrap_or(call.cost());
}

/// OpenAlex refused a request because today's budget is used up.
pub fn mark_exhausted(now: DateTime<Utc>) {
    let mut ledger = state().lock().unwrap();
    roll(&mut ledger, now);
    ledger.exhausted = true;
}

/// Whether OpenAlex has said today's budget is used up.
pub fn is_exhausted(now: DateTime<Utc>) -> bool {
    let mut ledger = state().lock().unwrap();
    roll(&mut ledger, now);
    ledger.exhausted
}

/// Whether the rest of today's budget covers `cost`, by our own count.
pub fn can_afford(now: DateTime<Utc>, has_key: bool, cost: f64) -> bool {
    let mut ledger = state().lock().unwrap();
    roll(&mut ledger, now);
    !ledger.exhausted && ledger.spent + cost <= allowance(has_key) + f64::EPSILON
}

/// How the day stands.
pub fn snapshot(now: DateTime<Utc>, has_key: bool) -> BudgetState {
    let mut ledger = state().lock().unwrap();
    roll(&mut ledger, now);
    let allowance = allowance(has_key);
    BudgetState {
        day: ledger.day.to_string(),
        allowance_usd: allowance,
        spent_usd: ledger.spent,
        used_fraction: if allowance > 0.0 {
            ledger.spent / allowance
        } else {
            0.0
        },
        has_key,
        exhausted: ledger.exhausted,
        resets_at: next_midnight(ledger.day).to_rfc3339(),
    }
}

/// What a plan will cost: `lists` filtered lists and `searches` searches, in dollars.
pub fn estimate(lists: u32, searches: u32) -> f64 {
    f64::from(lists) * COST_LIST + f64::from(searches) * COST_SEARCH
}

/// Seconds until the budget resets, from `now`.
pub fn seconds_until_reset(now: DateTime<Utc>) -> u64 {
    let ledger = state().lock().unwrap();
    let reset = next_midnight(ledger.day.max(now.date_naive()));
    (reset - now).num_seconds().max(0) as u64
}

#[cfg(test)]
pub(crate) static TEST_LOCK: Mutex<()> = Mutex::new(());

#[cfg(test)]
mod tests {
    use super::*;

    fn at(day: u32, hour: u32) -> DateTime<Utc> {
        Utc.with_ymd_and_hms(2026, 12, day, hour, 0, 0).unwrap()
    }

    #[test]
    fn the_kind_of_a_request_comes_from_its_address() {
        let single = "https://api.openalex.org/works/https://doi.org/10.1/x?select=id";
        let list = "https://api.openalex.org/works?filter=doi:10.1/a|10.1/b&per-page=100";
        let search = "https://api.openalex.org/works?search=sleep+memory&per-page=5";
        assert_eq!(OpenAlexCall::classify(single), OpenAlexCall::Single);
        assert_eq!(OpenAlexCall::classify(list), OpenAlexCall::List);
        assert_eq!(OpenAlexCall::classify(search), OpenAlexCall::Search);
    }

    #[test]
    fn spending_is_counted_and_rolls_over_at_midnight_utc() {
        let _guard = TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        *state().lock().unwrap() = Ledger::fresh(at(4, 0).date_naive());
        for _ in 0..30 {
            record(at(4, 9), OpenAlexCall::Search, None);
        }
        let now = snapshot(at(4, 10), false);
        assert!((now.spent_usd - 0.03).abs() < 1e-9);
        assert!((now.used_fraction - 0.3).abs() < 1e-6);
        assert!(now.resets_at.starts_with("2026-12-05T00:00:00"));
        let next_day = snapshot(at(5, 0), false);
        assert_eq!(next_day.spent_usd, 0.0);
        assert!(!next_day.exhausted);
    }

    #[test]
    fn a_reported_cost_beats_the_price_list() {
        let _guard = TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        *state().lock().unwrap() = Ledger::fresh(at(4, 0).date_naive());
        record(at(4, 1), OpenAlexCall::Single, Some(0.0005));
        assert!((snapshot(at(4, 1), true).spent_usd - 0.0005).abs() < 1e-12);
    }

    #[test]
    fn a_key_raises_the_allowance_tenfold_and_a_refusal_stops_the_day() {
        let _guard = TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        *state().lock().unwrap() = Ledger::fresh(at(4, 0).date_naive());
        assert_eq!(allowance(false) * 10.0, allowance(true));
        assert!(can_afford(at(4, 1), false, 0.05));
        assert!(!can_afford(at(4, 1), false, 0.2));
        mark_exhausted(at(4, 2));
        assert!(is_exhausted(at(4, 3)));
        assert!(!can_afford(at(4, 3), true, 0.0001));
        assert!(!is_exhausted(at(5, 0)), "it resets at midnight UTC");
    }

    #[test]
    fn an_estimate_adds_lists_and_searches() {
        assert!((estimate(4, 15) - 0.0154).abs() < 1e-9);
    }
}
