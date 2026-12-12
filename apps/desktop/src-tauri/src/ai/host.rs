// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The AI side of the background worker: it runs the jobs that call the gateway.
//!
//! The worker asks its host for each AI job in turn. The host hands a job to the feature it
//! belongs to, which sends every request through `AiGateway`, so a job can never do more than the
//! gateway allows at that moment.

use std::sync::Arc;

use super::gateway::AiGateway;
use super::{collect, matrix};
use crate::db::Db;
use crate::error::AppError;
use crate::models::BackgroundJob;
use crate::queue::background::JobFailure;
use crate::queue::control::{AiJobs, JobContext};

pub struct AiJobHost {
    gateway: Arc<AiGateway>,
}

impl AiJobHost {
    pub fn new(gateway: Arc<AiGateway>) -> Self {
        Self { gateway }
    }
}

impl AiJobs for AiJobHost {
    fn run(&self, db: &Db, job: &BackgroundJob, ctx: &JobContext<'_>) -> Result<(), JobFailure> {
        match job.job_type.as_str() {
            matrix::JOB_TYPE => matrix::job::run(&self.gateway, db, job, ctx),
            collect::JOB_TYPE => collect::job::run(&self.gateway, db, job, ctx),
            other => Err(AppError::Validation(format!("Unknown AI job type: {other}")).into()),
        }
    }
}
