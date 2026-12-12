// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! What a running background job may ask of the worker: whether to carry on, how fast to go and
//! when it is time to stop. Shared by the worker loop and by every job it runs.

use crate::db::Db;
use crate::search::embedding::indexer::Pace;
use crate::search::embedding::EmbeddingRuntime;
use rusqlite::{params, OptionalExtension};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

/// How the worker is told to leave a job early.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum JobStop {
    /// The person cancelled this job. It stays cancelled.
    Cancelled,
    /// The app is closing. The job goes back in the queue and starts again next time.
    Shutdown,
}

/// Jobs that need the AI gateway, which is built after the worker starts. The worker asks the slot
/// for its host each time round; until the host is set, AI jobs wait in the queue.
pub trait AiJobs: Send + Sync {
    /// Runs one AI job (a matrix fill) to the end, or until it is cancelled or the app closes.
    fn run(
        &self,
        db: &Db,
        job: &crate::models::BackgroundJob,
        ctx: &JobContext<'_>,
    ) -> Result<(), crate::queue::background::JobFailure>;
}

#[derive(Default)]
pub struct AiJobSlot(std::sync::OnceLock<Arc<dyn AiJobs>>);

impl AiJobSlot {
    pub fn new() -> Arc<Self> {
        Arc::new(Self::default())
    }

    /// Called once, when the gateway exists.
    pub fn set(&self, host: Arc<dyn AiJobs>) {
        let _ = self.0.set(host);
    }

    pub fn get(&self) -> Option<&Arc<dyn AiJobs>> {
        self.0.get()
    }
}

/// The share of the time, in percent, that background work may keep the computer busy. The worker
/// rests for the remaining time after each step, so a long job never takes a whole core for long.
pub const DEFAULT_DUTY_PERCENT: u32 = 50;

const REST_SLICE: Duration = Duration::from_millis(50);
const LONGEST_REST: Duration = Duration::from_secs(2);
const PAUSE_POLL: Duration = Duration::from_millis(200);
const PROGRESS_EVERY: Duration = Duration::from_millis(500);

/// Shared state between the worker thread and the commands that pause it.
#[derive(Debug)]
pub struct WorkerControl {
    paused: AtomicBool,
    stopping: AtomicBool,
    duty_percent: AtomicU32,
}

impl WorkerControl {
    pub fn new(paused: bool) -> Arc<Self> {
        Arc::new(Self {
            paused: AtomicBool::new(paused),
            stopping: AtomicBool::new(false),
            duty_percent: AtomicU32::new(DEFAULT_DUTY_PERCENT),
        })
    }

    pub fn is_paused(&self) -> bool {
        self.paused.load(Ordering::Relaxed)
    }

    pub fn set_paused(&self, paused: bool) {
        self.paused.store(paused, Ordering::Relaxed);
    }

    pub fn stop(&self) {
        self.stopping.store(true, Ordering::Relaxed);
    }

    pub fn is_stopping(&self) -> bool {
        self.stopping.load(Ordering::Relaxed)
    }

    pub fn set_duty_percent(&self, percent: u32) {
        self.duty_percent
            .store(percent.clamp(5, 100), Ordering::Relaxed);
    }

    /// Rests for as long as the speed limit asks after `worked` of work, and for no more than a
    /// couple of seconds at a time. Returns early when the app is closing.
    pub fn rest_after(&self, worked: Duration) {
        let duty = u64::from(self.duty_percent.load(Ordering::Relaxed));
        if duty >= 100 {
            return;
        }
        let rest = worked
            .mul_f64((100 - duty) as f64 / duty as f64)
            .min(LONGEST_REST);
        let until = Instant::now() + rest;
        while Instant::now() < until && !self.is_stopping() {
            std::thread::sleep(REST_SLICE.min(until.saturating_duration_since(Instant::now())));
        }
    }
}

/// What a job sees of the worker while it runs.
pub struct JobContext<'a> {
    db: &'a Db,
    job_id: &'a str,
    control: Option<&'a WorkerControl>,
    embedding: Option<&'a EmbeddingRuntime>,
    ai: Option<&'a dyn AiJobs>,
    last_progress: std::cell::Cell<Option<Instant>>,
}

impl<'a> JobContext<'a> {
    pub fn new(db: &'a Db, job_id: &'a str, control: Option<&'a WorkerControl>) -> Self {
        Self {
            db,
            job_id,
            control,
            embedding: None,
            ai: None,
            last_progress: std::cell::Cell::new(None),
        }
    }

    /// Gives the job the search-by-meaning runtime, for the jobs that index.
    pub fn with_embedding(mut self, embedding: Option<&'a EmbeddingRuntime>) -> Self {
        self.embedding = embedding;
        self
    }

    pub fn embedding(&self) -> Option<&'a EmbeddingRuntime> {
        self.embedding
    }

    /// Gives the job the AI host, for the jobs that call the gateway.
    pub fn with_ai(mut self, ai: Option<&'a dyn AiJobs>) -> Self {
        self.ai = ai;
        self
    }

    pub fn ai(&self) -> Option<&'a dyn AiJobs> {
        self.ai
    }

    /// Call between steps (once per page or chunk). Waits while background work is paused, and
    /// says when the job should stop.
    pub fn checkpoint(&self) -> Result<(), JobStop> {
        loop {
            if self.control.is_some_and(WorkerControl::is_stopping) {
                return Err(JobStop::Shutdown);
            }
            if self.is_cancelled() {
                return Err(JobStop::Cancelled);
            }
            if self.control.is_some_and(WorkerControl::is_paused) {
                std::thread::sleep(PAUSE_POLL);
                continue;
            }
            return Ok(());
        }
    }

    /// Rests after a step according to the speed limit.
    pub fn rest_after(&self, worked: Duration) {
        if let Some(control) = self.control {
            control.rest_after(worked);
        }
    }

    /// Stores how far the job has got, at most twice a second so a long job does not write a row
    /// for every page.
    pub fn report(&self, fraction: f64) {
        let due = self
            .last_progress
            .get()
            .is_none_or(|at| at.elapsed() >= PROGRESS_EVERY);
        if !due {
            return;
        }
        self.last_progress.set(Some(Instant::now()));
        let value = fraction.clamp(0.0, 0.99);
        let _ = self.db.with_writer(|conn| {
            conn.execute(
                "UPDATE background_job SET progress = ?1 WHERE id = ?2 AND status = 'running'",
                params![value, self.job_id],
            )?;
            Ok(())
        });
    }

    fn is_cancelled(&self) -> bool {
        self.db
            .with_reader(|conn| {
                Ok(conn
                    .query_row(
                        "SELECT status FROM background_job WHERE id = ?1",
                        params![self.job_id],
                        |r| r.get::<_, String>(0),
                    )
                    .optional()?
                    .is_some_and(|status| status == "cancelled"))
            })
            .unwrap_or(false)
    }
}

/// Pausing, stopping and the speed limit for work that is not a job (looking for changes).
pub struct ControlPace<'a>(pub &'a WorkerControl);

impl Pace for ControlPace<'_> {
    fn checkpoint(&self) -> Result<(), JobStop> {
        loop {
            if self.0.is_stopping() {
                return Err(JobStop::Shutdown);
            }
            if self.0.is_paused() {
                std::thread::sleep(PAUSE_POLL);
                continue;
            }
            return Ok(());
        }
    }

    fn rest_after(&self, worked: Duration) {
        self.0.rest_after(worked);
    }
}

impl Pace for JobContext<'_> {
    fn checkpoint(&self) -> Result<(), JobStop> {
        JobContext::checkpoint(self)
    }

    fn rest_after(&self, worked: Duration) {
        JobContext::rest_after(self, worked);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_speed_limit_rests_in_proportion_to_the_work() {
        let control = WorkerControl::new(false);
        control.set_duty_percent(50);
        let started = Instant::now();
        control.rest_after(Duration::from_millis(100));
        let rested = started.elapsed();
        assert!(rested >= Duration::from_millis(90), "rested {rested:?}");
        assert!(rested < Duration::from_millis(400), "rested {rested:?}");
    }

    #[test]
    fn no_rest_at_full_speed_and_never_more_than_the_longest_rest() {
        let control = WorkerControl::new(false);
        control.set_duty_percent(100);
        let started = Instant::now();
        control.rest_after(Duration::from_secs(10));
        assert!(started.elapsed() < Duration::from_millis(50));
        control.set_duty_percent(5);
        control.stop();
        let started = Instant::now();
        control.rest_after(Duration::from_secs(10));
        assert!(
            started.elapsed() < Duration::from_millis(200),
            "stop ends a rest"
        );
    }
}
