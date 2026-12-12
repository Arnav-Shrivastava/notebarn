// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! How fast each public service may be asked, in one table.
//!
//! Every figure below was read from the service's own page on the date in [`READ_ON`] (audit
//! `docs/phase-7-audit.md` section 9, and `docs/integrity.md`). Terms change: the date is here so a
//! later reader knows how old the figure is. A figure that is a guess, not a published limit, says
//! so in its `source` text.
//!
//! The rules are applied by [`crate::resolvers::rate_limiter::Limiter`]. [`Pacer`] holds the
//! arithmetic with no clock of its own, so a test can drive it with a fake one.

use std::time::Duration;

/// The day the figures in this file were read from the services' pages.
pub const READ_ON: &str = "2026-12-04";

/// Whether a request asks for one record or searches for several. Crossref and OpenAlex limit the
/// two differently.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum RequestKind {
    /// One record by its identifier (a DOI, a PMID, an arXiv id).
    Single,
    /// A query or a filter that returns a list.
    Query,
}

/// One row of the table: how a service is paced for one kind of request.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LimitRule {
    pub service: &'static str,
    pub kind: RequestKind,
    /// The shortest time between the starts of two requests.
    pub min_spacing: Duration,
    /// How many requests may be in flight at once.
    pub concurrency: u32,
    /// Where the figure comes from.
    pub source: &'static str,
}

const fn ms(n: u64) -> Duration {
    Duration::from_millis(n)
}

/// What the person has told the app, as far as pacing is concerned.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash)]
pub struct Identity {
    /// A contact email is set, so Crossref's "polite" limits apply.
    pub polite: bool,
    /// An OpenAlex key is saved, so the higher per-second limit applies.
    pub openalex_key: bool,
}

/// The rule for `service` and `kind`. A service not listed gets a cautious default.
pub fn rule(service: &'static str, kind: RequestKind, who: Identity) -> LimitRule {
    use RequestKind::{Query, Single};
    let (min_spacing, concurrency, source) = match (service, kind) {
        // Crossref access page, last updated 2025-10-16, read 2026-12-04. Per second: public 5
        // (lookup) and 1 (query), concurrency 1; polite 10 and 3, concurrency 3. The limit is per
        // email address, which is why the app sends no shared address.
        ("crossref", Single) if who.polite => {
            (ms(100), 3, "Crossref polite: 10 a second, 3 at once")
        }
        ("crossref", Query) if who.polite => (ms(334), 3, "Crossref polite: 3 a second, 3 at once"),
        ("crossref", Single) => (ms(200), 1, "Crossref public: 5 a second, 1 at once"),
        ("crossref", Query) => (ms(1000), 1, "Crossref public: 1 a second, 1 at once"),
        // OpenAlex help pages, read 2026-12-04: 10 a second with no key, 30 with a free key; the
        // app treats every search as a heavy one (1 a second) because a search also costs money.
        ("openalex", Single) if who.openalex_key => (ms(34), 1, "OpenAlex with a key: 30 a second"),
        ("openalex", Single) => (ms(100), 1, "OpenAlex without a key: 10 a second"),
        ("openalex", Query) => (
            ms(1000),
            1,
            "OpenAlex searches and filters: 1 a second (our choice)",
        ),
        // NCBI policies page, read 2026-12-04: no more than 3 requests every second.
        ("pubmed", _) => (ms(334), 1, "NCBI: 3 a second"),
        // arXiv Terms of Use, read 2026-12-04: one request every three seconds, one connection,
        // for all the computers a person controls together.
        ("arxiv", _) => (ms(3000), 1, "arXiv: one every 3 seconds, one connection"),
        // A guess, labelled as one: the Handle API publishes no limit that was found.
        ("doi", _) => (
            ms(1000),
            1,
            "doi.org: 1 a second (a guess; no published limit found)",
        ),
        // Not published or not read; kept at the pacing the app already used.
        ("openlibrary", _) => (ms(250), 1, "Open Library: 4 a second (unchanged)"),
        ("googlebooks", _) => (ms(200), 1, "Google Books: 5 a second (unchanged)"),
        ("unpaywall", _) => (ms(100), 1, "Unpaywall: 10 a second (unchanged)"),
        _ => (ms(1000), 1, "Not listed: 1 a second"),
    };
    LimitRule {
        service,
        kind,
        min_spacing,
        concurrency,
        source,
    }
}

/// Every service the table names, for tests and for the Settings page.
pub const SERVICES: &[&str] = &[
    "crossref",
    "openalex",
    "pubmed",
    "arxiv",
    "doi",
    "openlibrary",
    "googlebooks",
    "unpaywall",
];

/// How long to wait before looking again when every slot is in use.
pub const RECHECK: Duration = Duration::from_millis(25);

/// The arithmetic of one rule. It never reads a clock: the caller says what time it is.
#[derive(Debug, Clone)]
pub struct Pacer {
    spacing: Duration,
    concurrency: u32,
    next_start: Duration,
    in_flight: u32,
}

impl Pacer {
    pub fn new(rule: &LimitRule) -> Self {
        Self {
            spacing: rule.min_spacing,
            concurrency: rule.concurrency.max(1),
            next_start: Duration::ZERO,
            in_flight: 0,
        }
    }

    /// Starts a request now, or says how long to wait before asking again.
    pub fn try_start(&mut self, now: Duration) -> Result<(), Duration> {
        if self.in_flight >= self.concurrency {
            return Err(RECHECK);
        }
        if now < self.next_start {
            return Err(self.next_start - now);
        }
        self.in_flight += 1;
        self.next_start = now + self.spacing;
        Ok(())
    }

    /// A request ended, whatever its outcome.
    pub fn finish(&mut self) {
        self.in_flight = self.in_flight.saturating_sub(1);
    }

    /// The service asked for a pause (`Retry-After`, or a 429): nothing starts before `until`.
    pub fn hold_until(&mut self, until: Duration) {
        self.next_start = self.next_start.max(until);
    }

    pub fn in_flight(&self) -> u32 {
        self.in_flight
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn spacing_of(service: &'static str, kind: RequestKind, who: Identity) -> Duration {
        rule(service, kind, who).min_spacing
    }

    #[test]
    fn crossref_queries_are_one_a_second_without_an_email_and_three_with_one() {
        let anonymous = Identity::default();
        let polite = Identity {
            polite: true,
            ..Identity::default()
        };
        assert_eq!(
            spacing_of("crossref", RequestKind::Query, anonymous),
            ms(1000)
        );
        assert_eq!(spacing_of("crossref", RequestKind::Query, polite), ms(334));
        assert_eq!(
            spacing_of("crossref", RequestKind::Single, anonymous),
            ms(200)
        );
        assert_eq!(spacing_of("crossref", RequestKind::Single, polite), ms(100));
        assert_eq!(
            rule("crossref", RequestKind::Query, anonymous).concurrency,
            1
        );
        assert_eq!(rule("crossref", RequestKind::Query, polite).concurrency, 3);
    }

    #[test]
    fn arxiv_is_one_request_every_three_seconds_on_one_connection() {
        for kind in [RequestKind::Single, RequestKind::Query] {
            let r = rule("arxiv", kind, Identity::default());
            assert_eq!(r.min_spacing, ms(3000));
            assert_eq!(r.concurrency, 1);
        }
    }

    #[test]
    fn pubmed_is_three_a_second_and_openalex_follows_the_key() {
        assert_eq!(
            spacing_of("pubmed", RequestKind::Single, Identity::default()),
            ms(334)
        );
        let keyed = Identity {
            openalex_key: true,
            ..Identity::default()
        };
        assert_eq!(spacing_of("openalex", RequestKind::Single, keyed), ms(34));
        assert_eq!(
            spacing_of("openalex", RequestKind::Single, Identity::default()),
            ms(100)
        );
        assert_eq!(spacing_of("openalex", RequestKind::Query, keyed), ms(1000));
    }

    #[test]
    fn every_listed_service_has_a_source_for_its_figure() {
        for service in SERVICES {
            for kind in [RequestKind::Single, RequestKind::Query] {
                assert!(!rule(service, kind, Identity::default()).source.is_empty());
            }
        }
    }

    /// Runs `requests` requests of `duration` each through a pacer, starting each as soon as the
    /// pacer allows, on a simulated clock. Returns when each one started and the most that were
    /// ever in flight together.
    fn simulate(rule: &LimitRule, requests: usize, duration: Duration) -> (Vec<Duration>, u32) {
        let mut pacer = Pacer::new(rule);
        let mut now = Duration::ZERO;
        let mut running: Vec<Duration> = Vec::new();
        let mut starts = Vec::new();
        let mut peak = 0;
        while starts.len() < requests {
            running.retain(|end| {
                if *end <= now {
                    pacer.finish();
                    false
                } else {
                    true
                }
            });
            match pacer.try_start(now) {
                Ok(()) => {
                    starts.push(now);
                    running.push(now + duration);
                    peak = peak.max(pacer.in_flight());
                }
                Err(wait) => now += wait,
            }
        }
        (starts, peak)
    }

    #[test]
    fn every_row_keeps_its_spacing_and_its_concurrency_on_a_fake_clock() {
        let polite = Identity {
            polite: true,
            openalex_key: true,
        };
        for who in [Identity::default(), polite] {
            for service in SERVICES {
                for kind in [RequestKind::Single, RequestKind::Query] {
                    let r = rule(service, kind, who);
                    // Slow requests, so the concurrency limit is what holds the next one back.
                    let (starts, peak) = simulate(&r, 12, Duration::from_secs(10));
                    assert!(peak <= r.concurrency, "{service}: {peak} in flight");
                    for pair in starts.windows(2) {
                        assert!(
                            pair[1] - pair[0] >= r.min_spacing,
                            "{service} {kind:?}: two requests {:?} apart",
                            pair[1] - pair[0]
                        );
                    }
                    // Fast requests, so the spacing is what holds the next one back.
                    let (starts, _) = simulate(&r, 12, Duration::from_millis(1));
                    for pair in starts.windows(2) {
                        assert!(pair[1] - pair[0] >= r.min_spacing);
                    }
                }
            }
        }
    }

    #[test]
    fn a_service_that_asked_for_a_pause_gets_one() {
        let r = rule("crossref", RequestKind::Query, Identity::default());
        let mut pacer = Pacer::new(&r);
        pacer.try_start(Duration::from_secs(5)).unwrap();
        pacer.finish();
        pacer.hold_until(Duration::from_secs(65));
        assert_eq!(
            pacer.try_start(Duration::from_secs(10)),
            Err(Duration::from_secs(55))
        );
        assert!(pacer.try_start(Duration::from_secs(65)).is_ok());
    }
}
