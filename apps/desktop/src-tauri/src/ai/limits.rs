// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Limits on this computer that protect the person's own bill and the AI service from a run of
//! requests that cannot succeed: at most two AI requests in flight at a time, and a pause after
//! repeated failures that grows each time and ends at the first success.
//!
//! The Notebarn window is the app, so "per window" and "per app" are the same today. A request
//! that has to wait for a free slot waits; it is never dropped. A paused app refuses at once with
//! the number of seconds left, before anything is sent.

use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use tokio::sync::{OwnedSemaphorePermit, Semaphore};

use super::AiError;

/// How many AI requests may be in flight at once.
pub const MAX_IN_FLIGHT: usize = 2;
/// Failures in a row (the service unreachable, too slow or asking for a pause) before the app
/// stops sending for a while.
pub const FAILURES_BEFORE_PAUSE: u32 = 3;
const FIRST_PAUSE: Duration = Duration::from_secs(30);
const LONGEST_PAUSE: Duration = Duration::from_secs(300);

#[derive(Default)]
struct Streak {
    failures: u32,
    pause_until: Option<Instant>,
}

pub struct ClientLimits {
    slots: Arc<Semaphore>,
    streak: Mutex<Streak>,
    first_pause: Duration,
}

impl ClientLimits {
    pub fn new() -> Self {
        Self::with_first_pause(FIRST_PAUSE)
    }

    pub(crate) fn with_first_pause(first_pause: Duration) -> Self {
        Self {
            slots: Arc::new(Semaphore::new(MAX_IN_FLIGHT)),
            streak: Mutex::new(Streak::default()),
            first_pause,
        }
    }

    /// Waits for a free slot, unless the app is paused after repeated failures. The slot is given
    /// back when the permit is dropped.
    pub async fn enter(&self) -> Result<OwnedSemaphorePermit, AiError> {
        self.check_pause()?;
        let permit = Arc::clone(&self.slots)
            .acquire_owned()
            .await
            .map_err(|_| AiError::Internal)?;
        // A pause may have started while this request waited for its turn.
        self.check_pause()?;
        Ok(permit)
    }

    fn check_pause(&self) -> Result<(), AiError> {
        let streak = self.streak.lock().map_err(|_| AiError::Internal)?;
        match streak.pause_until {
            Some(until) if until > Instant::now() => Err(AiError::PausedAfterFailures {
                seconds: until
                    .saturating_duration_since(Instant::now())
                    .as_secs()
                    .max(1),
            }),
            _ => Ok(()),
        }
    }

    /// Notes how a request ended. Only trouble that trying again soon will not fix counts: the
    /// service unreachable, too slow or asking for a pause. A refusal of the person's own key, a
    /// full month or a bad answer says nothing about the service.
    pub fn record(&self, outcome: &Result<(), &AiError>) {
        let Ok(mut streak) = self.streak.lock() else {
            return;
        };
        match outcome {
            Ok(()) => *streak = Streak::default(),
            Err(AiError::RateLimited | AiError::Timeout | AiError::ProviderUnavailable) => {
                streak.failures = streak.failures.saturating_add(1);
                if streak.failures >= FAILURES_BEFORE_PAUSE {
                    let doublings = (streak.failures - FAILURES_BEFORE_PAUSE).min(10);
                    let pause = self
                        .first_pause
                        .saturating_mul(2u32.saturating_pow(doublings))
                        .min(LONGEST_PAUSE.max(self.first_pause));
                    streak.pause_until = Some(Instant::now() + pause);
                }
            }
            Err(_) => {}
        }
    }
}

impl Default for ClientLimits {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn a_third_request_waits_for_a_free_slot_and_is_not_dropped() {
        let limits = Arc::new(ClientLimits::new());
        let first = limits.enter().await.unwrap();
        let second = limits.enter().await.unwrap();
        let waiting = {
            let limits = limits.clone();
            tokio::spawn(async move { limits.enter().await.map(|_| ()) })
        };
        tokio::time::sleep(Duration::from_millis(50)).await;
        assert!(!waiting.is_finished(), "the third request is waiting");
        drop(first);
        assert!(waiting.await.unwrap().is_ok());
        drop(second);
    }

    #[tokio::test]
    async fn three_failures_in_a_row_pause_sending_and_a_success_ends_the_pause_counting() {
        let limits = ClientLimits::with_first_pause(Duration::from_secs(30));
        for _ in 0..FAILURES_BEFORE_PAUSE - 1 {
            limits.record(&Err(&AiError::ProviderUnavailable));
            assert!(limits.enter().await.is_ok(), "not yet");
        }
        limits.record(&Err(&AiError::Timeout));
        let paused = limits.enter().await.unwrap_err();
        assert!(
            matches!(paused, AiError::PausedAfterFailures { seconds } if (1..=30).contains(&seconds))
        );

        // A success starts the count again.
        limits.record(&Ok(()));
        assert!(limits.enter().await.is_ok());
    }

    #[tokio::test]
    async fn the_pause_grows_with_each_failure_and_stops_at_five_minutes() {
        let limits = ClientLimits::with_first_pause(Duration::from_secs(30));
        for _ in 0..FAILURES_BEFORE_PAUSE {
            limits.record(&Err(&AiError::RateLimited));
        }
        let first = match limits.enter().await.unwrap_err() {
            AiError::PausedAfterFailures { seconds } => seconds,
            other => panic!("{other:?}"),
        };
        limits.record(&Err(&AiError::RateLimited));
        let second = match limits.enter().await.unwrap_err() {
            AiError::PausedAfterFailures { seconds } => seconds,
            other => panic!("{other:?}"),
        };
        assert!(second > first, "{first} then {second}");
        for _ in 0..20 {
            limits.record(&Err(&AiError::RateLimited));
        }
        match limits.enter().await.unwrap_err() {
            AiError::PausedAfterFailures { seconds } => assert!(seconds <= 300, "{seconds}"),
            other => panic!("{other:?}"),
        }
    }

    #[tokio::test]
    async fn the_pause_ends_by_itself() {
        let limits = ClientLimits::with_first_pause(Duration::from_millis(40));
        for _ in 0..FAILURES_BEFORE_PAUSE {
            limits.record(&Err(&AiError::ProviderUnavailable));
        }
        assert!(limits.enter().await.is_err());
        tokio::time::sleep(Duration::from_millis(80)).await;
        assert!(limits.enter().await.is_ok());
    }

    #[tokio::test]
    async fn trouble_that_is_not_the_services_does_not_count() {
        let limits = ClientLimits::new();
        for _ in 0..10 {
            limits.record(&Err(&AiError::AuthFailed));
            limits.record(&Err(&AiError::BadOutput));
            limits.record(&Err(&AiError::BillingLimit));
        }
        assert!(limits.enter().await.is_ok());
    }
}
