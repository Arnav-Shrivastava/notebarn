// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::resolvers::limits::{Identity, RequestKind};
use crate::resolvers::openalex_budget::{self, OpenAlexCall};
use crate::resolvers::rate_limiter::{compute_backoff, Limiter};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

#[derive(Debug, Clone, Default)]
pub struct HttpResponse {
    pub status: u16,
    pub body: String,
    pub retry_after: Option<u64>,
    /// What OpenAlex said this request cost in dollars, from `X-RateLimit-Cost-USD`.
    pub cost_usd: Option<f64>,
    /// What OpenAlex said was left of the day's budget in dollars, from `X-RateLimit-Remaining-USD`.
    pub remaining_usd: Option<f64>,
}

impl HttpResponse {
    pub fn ok(body: impl Into<String>) -> Self {
        Self {
            status: 200,
            body: body.into(),
            ..Self::default()
        }
    }
}

#[derive(Debug, thiserror::Error)]
pub enum TransportError {
    #[error("Network connection error: {0}")]
    Network(String),
    #[error("Request timed out after {0:?}")]
    Timeout(Duration),
    /// The service said it was asked too often, refused for the day's budget, or blocked the
    /// app. The request is not repeated: the caller says when to try again.
    #[error("{service} has reached its limit")]
    LimitReached {
        service: &'static str,
        /// Seconds the service asked us to wait, when it said.
        retry_after: Option<u64>,
        /// The day's allowance is used up (it resets at midnight UTC).
        daily: bool,
    },
    #[error("Server error ({status}): {body}")]
    ServerError { status: u16, body: String },
    #[error("Not found (404)")]
    NotFound,
}

impl TransportError {
    /// The error is about the connection, not the service's answer: the computer is offline, or
    /// the service could not be reached.
    pub fn is_unreachable(&self) -> bool {
        matches!(self, Self::Network(_) | Self::Timeout(_))
    }
}

#[async_trait::async_trait]
pub trait Transport: Send + Sync {
    async fn fetch(
        &self,
        provider: &'static str,
        url: &str,
        headers: &[(&str, &str)],
    ) -> Result<HttpResponse, TransportError>;
}

/// Reads the kind of request from the service and the address: whether it asks for one record or
/// runs a search.
pub fn classify(provider: &str, url: &str) -> RequestKind {
    let query_part = url.split_once('?').map(|(_, q)| q).unwrap_or("");
    match provider {
        "crossref" => {
            let path = url.split("api.crossref.org").nth(1).unwrap_or("");
            let path = path.split('?').next().unwrap_or("");
            if path.trim_end_matches('/') == "/works" || query_part.contains("query") {
                RequestKind::Query
            } else {
                RequestKind::Single
            }
        }
        "openalex" => match OpenAlexCall::classify(url) {
            OpenAlexCall::Single => RequestKind::Single,
            _ => RequestKind::Query,
        },
        _ => RequestKind::Single,
    }
}

/// Production HTTP transport using reqwest. Every request waits for its turn at the shared
/// limiter, stays inside the service's rules, and is never repeated after a limit answer.
pub struct ReqwestTransport {
    client: reqwest::Client,
    limiter: Limiter,
    timeout: Duration,
    max_retries: u32,
    /// A contact email is set: Crossref's polite limits apply.
    polite: bool,
    /// The person's contact email, or empty. Only the services that ask for one receive it.
    contact_email: String,
}

/// The user agent: the app and its version, and a contact address only if the person set one.
pub fn user_agent(contact_email: &str) -> String {
    let email = contact_email.trim();
    if email.is_empty() {
        format!("Notebarn/{}", env!("CARGO_PKG_VERSION"))
    } else {
        format!("Notebarn/{} (mailto:{})", env!("CARGO_PKG_VERSION"), email)
    }
}

impl ReqwestTransport {
    pub fn new(contact_email: &str, timeout_secs: u64) -> Self {
        let client = reqwest::Client::builder()
            .user_agent(user_agent(""))
            .timeout(Duration::from_secs(timeout_secs))
            .build()
            .unwrap_or_default();

        Self {
            client,
            limiter: Limiter::global(),
            timeout: Duration::from_secs(timeout_secs),
            max_retries: 3,
            polite: !contact_email.trim().is_empty(),
            contact_email: contact_email.trim().to_string(),
        }
    }
}

fn header_number(resp: &reqwest::Response, name: &str) -> Option<f64> {
    resp.headers()
        .get(name)
        .and_then(|h| h.to_str().ok())
        .and_then(|s| s.trim().parse::<f64>().ok())
}

/// Whether an OpenAlex refusal says today's budget is used up.
fn names_the_budget(body: &str) -> bool {
    let lower = body.to_ascii_lowercase();
    lower.contains("daily_budget") || lower.contains("budget")
}

#[async_trait::async_trait]
impl Transport for ReqwestTransport {
    async fn fetch(
        &self,
        provider: &'static str,
        url: &str,
        headers: &[(&str, &str)],
    ) -> Result<HttpResponse, TransportError> {
        let call = (provider == "openalex").then(|| OpenAlexCall::classify(url));
        // The key is read for this request only and dropped at the end of it.
        let key = if provider == "openalex" {
            crate::resolvers::credentials::read()
        } else {
            None
        };
        let kind = classify(provider, url);
        let who = Identity {
            polite: self.polite,
            openalex_key: key.is_some(),
        };

        let mut attempt = 0;
        loop {
            if call.is_some() && openalex_budget::is_exhausted(chrono::Utc::now()) {
                return Err(TransportError::LimitReached {
                    service: provider,
                    retry_after: Some(openalex_budget::seconds_until_reset(chrono::Utc::now())),
                    daily: true,
                });
            }
            let turn = self.limiter.acquire(provider, kind, who).await;

            let mut req = self.client.get(url).timeout(self.timeout);
            for &(k, v) in headers {
                req = req.header(k, v);
            }
            if let Some(key) = &key {
                req = req.header("Authorization", format!("Bearer {key}"));
            }
            // Crossref and NCBI ask for a contact address so they can write if a request causes a
            // problem. No other service receives it.
            if matches!(provider, "crossref" | "pubmed") && !self.contact_email.is_empty() {
                req = req.header("User-Agent", user_agent(&self.contact_email));
            }

            let started = std::time::Instant::now();
            let sent = req.send().await;
            let outcome = match sent {
                Ok(resp) => {
                    let status = resp.status().as_u16();
                    let retry_after = resp
                        .headers()
                        .get("retry-after")
                        .and_then(|h| h.to_str().ok())
                        .and_then(|s| s.parse::<u64>().ok());
                    let cost_usd = header_number(&resp, "x-ratelimit-cost-usd");
                    let remaining_usd = header_number(&resp, "x-ratelimit-remaining-usd");
                    // Only the service, the kind of request, the status and the time: a title or a
                    // DOI is the person's content and never goes in the log.
                    log::debug!(
                        "Lookup {provider} {kind:?} answered {status} in {} ms",
                        started.elapsed().as_millis()
                    );

                    if status == 404 {
                        if let Some(call) = call {
                            openalex_budget::record(chrono::Utc::now(), call, cost_usd);
                        }
                        Outcome::Done(Err(TransportError::NotFound))
                    } else if status == 429
                        || (call.is_some() && (status == 402 || status == 403))
                        || (provider == "crossref" && status == 403)
                    {
                        let body = resp.text().await.unwrap_or_default();
                        let daily = call.is_some() && names_the_budget(&body);
                        if daily {
                            openalex_budget::mark_exhausted(chrono::Utc::now());
                        }
                        if let Some(secs) = retry_after {
                            turn.hold_for(Duration::from_secs(secs));
                        }
                        Outcome::Done(Err(TransportError::LimitReached {
                            service: provider,
                            retry_after: retry_after.or_else(|| {
                                daily.then(|| {
                                    openalex_budget::seconds_until_reset(chrono::Utc::now())
                                })
                            }),
                            daily,
                        }))
                    } else if (500..600).contains(&status) {
                        let text = resp.text().await.unwrap_or_default();
                        Outcome::Retry(
                            TransportError::ServerError { status, body: text },
                            retry_after,
                        )
                    } else {
                        match resp.text().await {
                            Ok(body) => {
                                if let Some(call) = call {
                                    openalex_budget::record(chrono::Utc::now(), call, cost_usd);
                                }
                                Outcome::Done(Ok(HttpResponse {
                                    status,
                                    body,
                                    retry_after,
                                    cost_usd,
                                    remaining_usd,
                                }))
                            }
                            Err(e) => Outcome::Retry(TransportError::Network(e.to_string()), None),
                        }
                    }
                }
                Err(e) => {
                    log::debug!(
                        "Lookup {provider} {kind:?} failed after {} ms",
                        started.elapsed().as_millis()
                    );
                    if e.is_timeout() {
                        Outcome::Done(Err(TransportError::Timeout(self.timeout)))
                    } else {
                        Outcome::Retry(TransportError::Network(e.to_string()), None)
                    }
                }
            };
            drop(turn);

            match outcome {
                Outcome::Done(result) => return result,
                Outcome::Retry(error, retry_after) => {
                    if attempt < self.max_retries {
                        attempt += 1;
                        tokio::time::sleep(compute_backoff(attempt, retry_after)).await;
                        continue;
                    }
                    return Err(error);
                }
            }
        }
    }
}

enum Outcome {
    Done(Result<HttpResponse, TransportError>),
    Retry(TransportError, Option<u64>),
}

/// One request a [`MockTransport`] was asked to make.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecordedRequest {
    pub provider: &'static str,
    pub url: String,
    pub headers: Vec<(String, String)>,
}

/// In-memory mock transport for testing with recorded fixtures without live network access. It
/// remembers every request it was asked for, so a test can prove what was and was not sent.
pub struct MockTransport {
    fixtures: Arc<tokio::sync::RwLock<HashMap<String, HttpResponse>>>,
    offline: Arc<std::sync::atomic::AtomicBool>,
    pub(crate) requests: Arc<Mutex<Vec<RecordedRequest>>>,
}

impl Default for MockTransport {
    fn default() -> Self {
        Self::new()
    }
}

impl MockTransport {
    pub fn new() -> Self {
        Self {
            fixtures: Arc::new(tokio::sync::RwLock::new(HashMap::new())),
            offline: Arc::new(std::sync::atomic::AtomicBool::new(false)),
            requests: Arc::new(Mutex::new(Vec::new())),
        }
    }

    pub async fn register_fixture(&self, url_or_key: &str, status: u16, body: String) {
        let mut guard = self.fixtures.write().await;
        guard.insert(
            url_or_key.to_string(),
            HttpResponse {
                status,
                body,
                ..HttpResponse::default()
            },
        );
    }

    /// Every request made so far, oldest first.
    pub fn requests(&self) -> Vec<RecordedRequest> {
        self.requests.lock().unwrap().clone()
    }

    /// Makes every request fail as if the computer had no network.
    pub fn go_offline(&self) {
        self.offline
            .store(true, std::sync::atomic::Ordering::SeqCst);
    }
}

fn answer(resp: &HttpResponse, provider: &'static str) -> Result<HttpResponse, TransportError> {
    match resp.status {
        404 => Err(TransportError::NotFound),
        429 => Err(TransportError::LimitReached {
            service: provider,
            retry_after: resp.retry_after,
            daily: resp.body.contains("daily_budget"),
        }),
        500..=599 => Err(TransportError::ServerError {
            status: resp.status,
            body: resp.body.clone(),
        }),
        _ => Ok(resp.clone()),
    }
}

#[async_trait::async_trait]
impl Transport for MockTransport {
    async fn fetch(
        &self,
        provider: &'static str,
        url: &str,
        headers: &[(&str, &str)],
    ) -> Result<HttpResponse, TransportError> {
        self.requests.lock().unwrap().push(RecordedRequest {
            provider,
            url: url.to_string(),
            headers: headers
                .iter()
                .map(|(k, v)| (k.to_string(), v.to_string()))
                .collect(),
        });
        if self.offline.load(std::sync::atomic::Ordering::SeqCst) {
            return Err(TransportError::Network("no network".to_string()));
        }
        let guard = self.fixtures.read().await;

        // Exact match, then the longest pattern the address contains, so a more specific fixture
        // wins over a general one.
        if let Some(resp) = guard.get(url) {
            return answer(resp, provider);
        }

        let mut best: Option<(&String, &HttpResponse)> = None;
        for (pattern, resp) in guard.iter() {
            if url.contains(pattern.as_str()) && best.is_none_or(|(p, _)| pattern.len() > p.len()) {
                best = Some((pattern, resp));
            }
        }
        match best {
            Some((_, resp)) => answer(resp, provider),
            None => Err(TransportError::NotFound),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_user_agent_names_no_email_unless_the_person_gave_one() {
        let anonymous = user_agent("");
        assert!(anonymous.starts_with("Notebarn/"));
        assert!(!anonymous.contains("mailto"));
        assert!(!user_agent("   ").contains("mailto"));
        assert!(user_agent("me@example.org").ends_with("(mailto:me@example.org)"));
    }

    #[test]
    fn crossref_searches_and_single_records_are_told_apart() {
        assert_eq!(
            classify(
                "crossref",
                "https://api.crossref.org/works?query.bibliographic=x&rows=5"
            ),
            RequestKind::Query
        );
        assert_eq!(
            classify("crossref", "https://api.crossref.org/works/10.1%2Fabc"),
            RequestKind::Single
        );
        assert_eq!(
            classify("openalex", "https://api.openalex.org/works?search=x"),
            RequestKind::Query
        );
        assert_eq!(
            classify(
                "openalex",
                "https://api.openalex.org/works/https://doi.org/10.1/x"
            ),
            RequestKind::Single
        );
    }

    #[tokio::test]
    async fn the_mock_answers_a_limit_and_remembers_what_was_asked() {
        let mock = MockTransport::new();
        mock.register_fixture("api.crossref.org", 429, "slow down".into())
            .await;
        let result = mock
            .fetch(
                "crossref",
                "https://api.crossref.org/works/10.1%2Fx",
                &[("Accept", "a")],
            )
            .await;
        assert!(matches!(
            result,
            Err(TransportError::LimitReached {
                service: "crossref",
                daily: false,
                ..
            })
        ));
        assert_eq!(mock.requests().len(), 1);
        assert_eq!(mock.requests()[0].headers[0].0, "Accept");
    }

    #[tokio::test]
    async fn the_mock_prefers_the_most_specific_fixture_and_can_go_offline() {
        let mock = MockTransport::new();
        mock.register_fixture("api.crossref.org", 200, "general".into())
            .await;
        mock.register_fixture("api.crossref.org/works/10.1%2Fx", 200, "specific".into())
            .await;
        let got = mock
            .fetch(
                "crossref",
                "https://api.crossref.org/works/10.1%2Fx?mailto=a",
                &[],
            )
            .await
            .unwrap();
        assert_eq!(got.body, "specific");
        mock.go_offline();
        let offline = mock
            .fetch("crossref", "https://api.crossref.org/works/z", &[])
            .await;
        assert!(offline.unwrap_err().is_unreachable());
    }
}
