// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Keeps every request to a public service inside that service's limits (`limits.rs`).
//!
//! One [`Limiter`] is shared by the whole app, so the limits hold for all the places that ask a
//! service (adding a paper, a verification run, a discovery search) together, not for each of them
//! on its own. A request waits here for its turn; a service that asked for a pause (`Retry-After`)
//! is not asked again before the pause ends.

use crate::resolvers::limits::{rule, Identity, Pacer, RequestKind};
use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

/// What the limiter needs to know about time. Tests use a clock they move by hand.
#[async_trait::async_trait]
pub trait Clock: Send + Sync {
    /// Time since an arbitrary fixed start.
    fn now(&self) -> Duration;
    async fn sleep(&self, duration: Duration);
}

pub struct SystemClock {
    started: Instant,
}

impl Default for SystemClock {
    fn default() -> Self {
        Self {
            started: Instant::now(),
        }
    }
}

#[async_trait::async_trait]
impl Clock for SystemClock {
    fn now(&self) -> Duration {
        self.started.elapsed()
    }

    async fn sleep(&self, duration: Duration) {
        tokio::time::sleep(duration).await;
    }
}

/// A clock that moves only when something sleeps on it, for tests.
#[derive(Default)]
pub struct ManualClock {
    micros: std::sync::atomic::AtomicU64,
}

impl ManualClock {
    pub fn advance(&self, by: Duration) {
        self.micros
            .fetch_add(by.as_micros() as u64, std::sync::atomic::Ordering::SeqCst);
    }
}

#[async_trait::async_trait]
impl Clock for ManualClock {
    fn now(&self) -> Duration {
        Duration::from_micros(self.micros.load(std::sync::atomic::Ordering::SeqCst))
    }

    async fn sleep(&self, duration: Duration) {
        self.advance(duration);
    }
}

/// A turn that has been granted. Dropping it frees the slot.
pub struct Turn {
    limiter: Arc<Inner>,
    group: (&'static str, RequestKind, Identity),
}

impl Turn {
    /// The service asked for a pause of this long.
    pub fn hold_for(&self, pause: Duration) {
        let now = self.limiter.clock.now();
        if let Some(pacer) = self.limiter.pacers.lock().unwrap().get_mut(&self.group) {
            pacer.hold_until(now + pause);
        }
    }
}

impl Drop for Turn {
    fn drop(&mut self) {
        if let Some(pacer) = self.limiter.pacers.lock().unwrap().get_mut(&self.group) {
            pacer.finish();
        }
    }
}

struct Inner {
    clock: Arc<dyn Clock>,
    pacers: Mutex<HashMap<(&'static str, RequestKind, Identity), Pacer>>,
}

/// The shared limiter. Cloning it shares the same state.
#[derive(Clone)]
pub struct Limiter {
    inner: Arc<Inner>,
}

impl Limiter {
    pub fn with_clock(clock: Arc<dyn Clock>) -> Self {
        Self {
            inner: Arc::new(Inner {
                clock,
                pacers: Mutex::new(HashMap::new()),
            }),
        }
    }

    /// The limiter the whole app shares.
    pub fn global() -> Self {
        static GLOBAL: OnceLock<Limiter> = OnceLock::new();
        GLOBAL
            .get_or_init(|| Limiter::with_clock(Arc::new(SystemClock::default())))
            .clone()
    }

    /// Waits for this service's turn. arXiv is one group for every kind of request.
    pub async fn acquire(&self, service: &'static str, kind: RequestKind, who: Identity) -> Turn {
        let kind = if matches!(service, "arxiv" | "pubmed" | "doi") {
            RequestKind::Single
        } else {
            kind
        };
        let who = Identity {
            polite: who.polite && service == "crossref",
            openalex_key: who.openalex_key && service == "openalex",
        };
        let group = (service, kind, who);
        loop {
            let wait = {
                let now = self.inner.clock.now();
                let mut pacers = self.inner.pacers.lock().unwrap();
                let pacer = pacers
                    .entry(group)
                    .or_insert_with(|| Pacer::new(&rule(service, kind, who)));
                pacer.try_start(now).err()
            };
            match wait {
                None => {
                    return Turn {
                        limiter: self.inner.clone(),
                        group,
                    }
                }
                Some(wait) => self.inner.clock.sleep(wait).await,
            }
        }
    }
}

/// Computes exponential backoff delay with random jitter for 5xx and network retries.
pub fn compute_backoff(attempt: u32, retry_after: Option<u64>) -> Duration {
    if let Some(secs) = retry_after {
        return Duration::from_secs(secs);
    }
    // Base delay 1.0s, doubles each attempt, capped at 30s
    let base_ms = 1000u64.saturating_mul(1 << attempt.min(5));
    // Jitter between 0ms and 500ms
    let jitter_ms = (fastrand::f64() * 500.0) as u64;
    Duration::from_millis(base_ms + jitter_ms)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn requests_to_one_service_start_at_least_the_spacing_apart() {
        let clock = Arc::new(ManualClock::default());
        let limiter = Limiter::with_clock(clock.clone());
        let mut starts = Vec::new();
        for _ in 0..4 {
            let turn = limiter
                .acquire("crossref", RequestKind::Query, Identity::default())
                .await;
            starts.push(clock.now());
            drop(turn);
        }
        for pair in starts.windows(2) {
            assert!(pair[1] - pair[0] >= Duration::from_millis(1000));
        }
    }

    #[tokio::test]
    async fn an_email_makes_crossref_queries_three_times_as_fast() {
        let clock = Arc::new(ManualClock::default());
        let limiter = Limiter::with_clock(clock.clone());
        let polite = Identity {
            polite: true,
            ..Identity::default()
        };
        let mut starts = Vec::new();
        for _ in 0..4 {
            let turn = limiter
                .acquire("crossref", RequestKind::Query, polite)
                .await;
            starts.push(clock.now());
            drop(turn);
        }
        let total = starts[3] - starts[0];
        assert!(total >= Duration::from_millis(3 * 334));
        assert!(total < Duration::from_millis(3 * 1000));
    }

    #[tokio::test]
    async fn all_arxiv_requests_share_one_slot_whatever_their_kind() {
        let clock = Arc::new(ManualClock::default());
        let limiter = Limiter::with_clock(clock.clone());
        let first = limiter
            .acquire("arxiv", RequestKind::Single, Identity::default())
            .await;
        let t0 = clock.now();
        drop(first);
        let second = limiter
            .acquire("arxiv", RequestKind::Query, Identity::default())
            .await;
        assert!(clock.now() - t0 >= Duration::from_secs(3));
        drop(second);
    }

    #[tokio::test]
    async fn a_pause_the_service_asked_for_is_kept() {
        let clock = Arc::new(ManualClock::default());
        let limiter = Limiter::with_clock(clock.clone());
        let turn = limiter
            .acquire("pubmed", RequestKind::Single, Identity::default())
            .await;
        turn.hold_for(Duration::from_secs(30));
        drop(turn);
        let t0 = clock.now();
        let _next = limiter
            .acquire("pubmed", RequestKind::Single, Identity::default())
            .await;
        assert!(clock.now() - t0 >= Duration::from_secs(29));
    }

    #[test]
    fn backoff_honours_retry_after_and_is_capped() {
        assert_eq!(compute_backoff(1, Some(7)), Duration::from_secs(7));
        assert!(compute_backoff(9, None) < Duration::from_secs(34));
    }
}
