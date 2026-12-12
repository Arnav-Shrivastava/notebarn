// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Asking one web address whether it still answers.
//!
//! A `HEAD` request (once a `GET` instead, if `HEAD` is refused), with no cookies, no referrer and no
//! contact address, a ten-second timeout, redirects followed by hand up to five, and never more than
//! one request a second to one host. A site that refuses an automatic request is "refused", never
//! "dead".

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use url::Url;

use super::links::LinkStatus;
use crate::net_guard::PublicNames;
use crate::resolvers::rate_limiter::Clock;
use crate::resolvers::transport::user_agent;

/// Whether an address points at this computer or the local network. Such an address is not asked:
/// a reference imported from somewhere else must not be able to reach the person's own devices.
pub use crate::net_guard::is_local;

pub const TIMEOUT: Duration = Duration::from_secs(10);
pub const HOST_SPACING: Duration = Duration::from_secs(1);
pub const MAX_REDIRECTS: usize = 5;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Method {
    Head,
    Get,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProbeReply {
    pub status: u16,
    /// The `Location` header, when there is one.
    pub location: Option<String>,
}

/// The connection failed or timed out.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Unreachable;

#[async_trait::async_trait]
pub trait LinkProbe: Send + Sync {
    /// Sends one request and reads only the status and the headers. Never follows a redirect.
    async fn send(&self, method: Method, url: &Url) -> Result<ProbeReply, Unreachable>;
}

pub struct HttpProbe {
    client: reqwest::Client,
}

impl HttpProbe {
    pub fn new(timeout: Duration) -> Self {
        let client = reqwest::Client::builder()
            .user_agent(user_agent(""))
            .timeout(timeout)
            .redirect(reqwest::redirect::Policy::none())
            .referer(false)
            .dns_resolver(Arc::new(PublicNames))
            .build()
            .unwrap_or_default();
        Self { client }
    }
}

#[async_trait::async_trait]
impl LinkProbe for HttpProbe {
    async fn send(&self, method: Method, url: &Url) -> Result<ProbeReply, Unreachable> {
        let method = match method {
            Method::Head => reqwest::Method::HEAD,
            Method::Get => reqwest::Method::GET,
        };
        // The body is never read: dropping the response closes it.
        let response = self
            .client
            .request(method, url.as_str())
            .send()
            .await
            .map_err(|_| Unreachable)?;
        Ok(ProbeReply {
            status: response.status().as_u16(),
            location: response
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|v| v.to_str().ok())
                .map(str::to_string),
        })
    }
}

/// Keeps the requests to one host at least [`HOST_SPACING`] apart.
pub struct HostPacer {
    clock: Arc<dyn Clock>,
    next: HashMap<String, Duration>,
}

impl HostPacer {
    pub fn new(clock: Arc<dyn Clock>) -> Self {
        Self {
            clock,
            next: HashMap::new(),
        }
    }

    pub async fn wait(&mut self, host: &str) {
        let now = self.clock.now();
        if let Some(next) = self.next.get(host).copied() {
            if next > now {
                self.clock.sleep(next - now).await;
            }
        }
        self.next
            .insert(host.to_string(), self.clock.now() + HOST_SPACING);
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Checked {
    pub status: LinkStatus,
    pub http_status: Option<u16>,
    /// Where the redirects led, when they led somewhere that matters.
    pub final_url: Option<String>,
}

/// A move from `http` to `https`, or a slash added at the end, is not worth reporting.
fn is_same_place(from: &Url, to: &Url) -> bool {
    let scheme_kept = from.scheme() == to.scheme() || to.scheme() == "https";
    scheme_kept
        && from.host_str() == to.host_str()
        && from.path().trim_end_matches('/') == to.path().trim_end_matches('/')
        && from.query() == to.query()
}

pub async fn check_address(
    probe: &dyn LinkProbe,
    pacer: &mut HostPacer,
    address: &Url,
    allow_local: bool,
) -> Checked {
    let failed = |http_status| Checked {
        status: LinkStatus::Error,
        http_status,
        final_url: None,
    };
    let mut current = address.clone();
    let mut method = Method::Head;
    let mut redirects = 0;
    loop {
        if !allow_local && is_local(&current) {
            return failed(None);
        }
        let host = current.host_str().unwrap_or_default().to_string();
        pacer.wait(&host).await;
        let Ok(mut reply) = probe.send(method, &current).await else {
            return failed(None);
        };
        if method == Method::Head && matches!(reply.status, 403 | 405 | 501) {
            method = Method::Get;
            pacer.wait(&host).await;
            reply = match probe.send(method, &current).await {
                Ok(reply) => reply,
                Err(Unreachable) => return failed(None),
            };
        }
        if matches!(reply.status, 301 | 302 | 303 | 307 | 308) {
            let next = reply
                .location
                .as_deref()
                .and_then(|to| current.join(to).ok())
                .filter(|to| matches!(to.scheme(), "http" | "https"));
            let Some(next) = next else {
                return failed(Some(reply.status));
            };
            redirects += 1;
            if redirects > MAX_REDIRECTS {
                return failed(Some(reply.status));
            }
            current = next;
            continue;
        }
        let moved = !is_same_place(address, &current);
        let status = match reply.status {
            200..=299 if moved => LinkStatus::Redirect,
            200..=299 => LinkStatus::Ok,
            404 | 410 => LinkStatus::NotFound,
            401 | 403 | 429 | 451 | 999 => LinkStatus::Blocked,
            _ => LinkStatus::Error,
        };
        return Checked {
            status,
            http_status: Some(reply.status),
            final_url: moved.then(|| current.to_string()),
        };
    }
}
