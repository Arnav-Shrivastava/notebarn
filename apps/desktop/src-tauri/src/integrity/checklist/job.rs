// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The background job that asks about DOIs and web addresses. It is queued only when the person
//! confirms the plan, asks exactly what the plan listed, and can be cancelled between requests.

use std::sync::Arc;

use chrono::Utc;
use serde::{Deserialize, Serialize};
use url::Url;

use super::links::{self, LinkKind, LinkStatus, Target, WEB_SWITCH};
use super::probe::{check_address, Checked, HostPacer, HttpProbe, LinkProbe, TIMEOUT};
use crate::db::Db;
use crate::error::AppError;
use crate::models::BackgroundJob;
use crate::queue::background::{enqueue_pdf_job, JobFailure};
use crate::queue::control::JobContext;
use crate::resolvers::rate_limiter::SystemClock;
use crate::resolvers::transport::{ReqwestTransport, Transport, TransportError};
use crate::resolvers::types::ResolverSettings;

pub const JOB_TYPE: &str = "check_links";

/// After this many DOIs in a row that could not reach doi.org, the rest are not tried.
const DOI_GIVE_UP_AFTER: u32 = 3;

#[derive(Debug, Serialize, Deserialize)]
struct Payload {
    targets: Vec<Target>,
}

pub fn enqueue(
    db: &Db,
    workspace_id: &str,
    targets: Vec<Target>,
) -> Result<BackgroundJob, AppError> {
    if targets.is_empty() {
        return Err(AppError::Validation(
            "There is nothing new to check: every result is less than seven days old.".into(),
        ));
    }
    let json = serde_json::to_string(&Payload { targets })
        .map_err(|e| AppError::Internal(format!("A check could not be queued: {e}")))?;
    db.with_writer(|conn| enqueue_pdf_job(conn, workspace_id, JOB_TYPE, workspace_id, 5, &json))
}

pub fn run(db: &Db, job: &BackgroundJob, ctx: &JobContext<'_>) -> Result<(), JobFailure> {
    let settings = crate::db::settings::get_resolver_settings(db).unwrap_or_default();
    let transport = ReqwestTransport::new(&settings.contact_email, settings.timeout_seconds);
    let probe = HttpProbe::new(TIMEOUT);
    let mut pacer = HostPacer::new(Arc::new(SystemClock::default()));
    let web = Web {
        probe: &probe,
        pacer: &mut pacer,
        allow_local: false,
    };
    tauri::async_runtime::block_on(run_with(db, job, ctx, &transport, web, &settings))
}

/// How web addresses are asked. Only a test allows an address on this computer.
pub struct Web<'a> {
    pub probe: &'a dyn LinkProbe,
    pub pacer: &'a mut HostPacer,
    pub allow_local: bool,
}

/// What the doi.org Handle API said. Response code 1 is a registered handle and 200 a handle with
/// no values (still registered); 100 is no such handle.
async fn ask_doi(transport: &dyn Transport, url: &Url) -> (Checked, bool) {
    let checked = |status, http_status| Checked {
        status,
        http_status,
        final_url: None,
    };
    match transport.fetch("doi", url.as_str(), &[]).await {
        Ok(reply) => {
            let code = serde_json::from_str::<serde_json::Value>(&reply.body)
                .ok()
                .and_then(|v| v.get("responseCode").and_then(|c| c.as_i64()));
            let status = match code {
                Some(1 | 200) => LinkStatus::Ok,
                Some(100) => LinkStatus::NotFound,
                _ => LinkStatus::Error,
            };
            (checked(status, Some(reply.status)), false)
        }
        Err(TransportError::NotFound) => (checked(LinkStatus::NotFound, Some(404)), false),
        // doi.org not answering says nothing about the DOI, so none of these is "refused": the
        // result is "could not check" and is asked again next time. A limit also counts toward
        // giving up, so the rest of the run does not keep asking.
        Err(TransportError::LimitReached { .. }) => (checked(LinkStatus::Error, None), true),
        Err(TransportError::ServerError { status, .. }) => {
            (checked(LinkStatus::Error, Some(status)), false)
        }
        Err(e) => (checked(LinkStatus::Error, None), e.is_unreachable()),
    }
}

/// Runs the job with any transport and probe (the tests use recorded and local ones).
pub async fn run_with(
    db: &Db,
    job: &BackgroundJob,
    ctx: &JobContext<'_>,
    transport: &dyn Transport,
    web: Web<'_>,
    settings: &ResolverSettings,
) -> Result<(), JobFailure> {
    let payload: Payload = serde_json::from_str(&job.payload_json)
        .map_err(|_| JobFailure::GiveUp("This check could not be read. Start it again.".into()))?;
    let total = payload.targets.len().max(1) as f64;
    let mut unreachable_in_a_row = 0;

    for (index, target) in payload.targets.iter().enumerate() {
        ctx.checkpoint()?;
        ctx.report(index as f64 / total);
        // A switch turned off after the run was queued still counts.
        let switch = match target.kind {
            LinkKind::Doi => "doi",
            LinkKind::Web => WEB_SWITCH,
        };
        if !settings.is_enabled(switch) {
            continue;
        }
        let checked = match target.kind {
            LinkKind::Doi if unreachable_in_a_row >= DOI_GIVE_UP_AFTER => Checked {
                status: LinkStatus::Error,
                http_status: None,
                final_url: None,
            },
            LinkKind::Doi => {
                let Some(url) = links::handle_url(target) else {
                    continue;
                };
                let (checked, unreachable) = ask_doi(transport, &url).await;
                unreachable_in_a_row = if unreachable {
                    unreachable_in_a_row + 1
                } else {
                    0
                };
                checked
            }
            LinkKind::Web => {
                let Ok(url) = Url::parse(&target.url) else {
                    continue;
                };
                check_address(web.probe, web.pacer, &url, web.allow_local).await
            }
        };
        db.with_writer(|conn| links::save(conn, &job.workspace_id, target, &checked, Utc::now()))?;
    }
    ctx.report(1.0);
    Ok(())
}
