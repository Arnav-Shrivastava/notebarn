// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The one seam through which bytes leave for an AI provider. Production uses
//! [`ReqwestTransport`]; tests use a recording transport that proves what was (not) sent.

use std::time::Duration;

use async_trait::async_trait;

/// A request ready to send. Only code inside `ai` can build one, so nothing outside the module
/// can use a transport to reach a provider.
pub struct TransportRequest {
    pub(in crate::ai) url: String,
    pub(in crate::ai) bearer: Option<String>,
    pub(in crate::ai) body: Option<Vec<u8>>,
    pub(in crate::ai) timeout: Duration,
}

impl TransportRequest {
    pub fn url(&self) -> &str {
        &self.url
    }

    pub fn body(&self) -> Option<&[u8]> {
        self.body.as_deref()
    }

    pub fn has_bearer(&self) -> bool {
        self.bearer.is_some()
    }
}

pub struct TransportResponse {
    pub status: u16,
    pub body: Vec<u8>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TransportError {
    Timeout,
    Unreachable,
}

#[async_trait]
pub trait Transport: Send + Sync {
    async fn send(&self, request: TransportRequest) -> Result<TransportResponse, TransportError>;
}

pub struct ReqwestTransport {
    client: reqwest::Client,
}

impl ReqwestTransport {
    pub fn new() -> Self {
        Self {
            client: reqwest::Client::builder()
                .connect_timeout(Duration::from_secs(15))
                .build()
                .unwrap_or_default(),
        }
    }
}

impl Default for ReqwestTransport {
    fn default() -> Self {
        Self::new()
    }
}

#[async_trait]
impl Transport for ReqwestTransport {
    async fn send(&self, request: TransportRequest) -> Result<TransportResponse, TransportError> {
        let builder = match &request.body {
            Some(body) => self
                .client
                .post(&request.url)
                .header("content-type", "application/json")
                .body(body.clone()),
            None => self.client.get(&request.url),
        };
        let builder = match &request.bearer {
            Some(token) => builder.bearer_auth(token),
            None => builder,
        };
        let response = builder.timeout(request.timeout).send().await.map_err(|e| {
            if e.is_timeout() {
                TransportError::Timeout
            } else {
                TransportError::Unreachable
            }
        })?;
        let status = response.status().as_u16();
        let body = response
            .bytes()
            .await
            .map_err(|e| {
                if e.is_timeout() {
                    TransportError::Timeout
                } else {
                    TransportError::Unreachable
                }
            })?
            .to_vec();
        Ok(TransportResponse { status, body })
    }
}

#[cfg(test)]
pub(crate) mod testing {
    use std::sync::Mutex;

    use super::*;

    /// URL, body and whether a key was attached, for each request.
    type Seen = (String, Option<Vec<u8>>, bool);

    /// Records every request and answers with a canned reply.
    pub(crate) struct RecordingTransport {
        pub(crate) requests: Mutex<Vec<Seen>>,
        reply: Mutex<Result<(u16, String), TransportError>>,
    }

    impl RecordingTransport {
        pub(crate) fn new(status: u16, body: &str) -> Self {
            Self {
                requests: Mutex::new(Vec::new()),
                reply: Mutex::new(Ok((status, body.to_string()))),
            }
        }

        pub(crate) fn failing(error: TransportError) -> Self {
            Self {
                requests: Mutex::new(Vec::new()),
                reply: Mutex::new(Err(error)),
            }
        }

        pub(crate) fn count(&self) -> usize {
            self.requests.lock().unwrap().len()
        }

        pub(crate) fn last_body(&self) -> Option<Vec<u8>> {
            self.requests
                .lock()
                .unwrap()
                .last()
                .and_then(|r| r.1.clone())
        }

        pub(crate) fn last_url(&self) -> Option<String> {
            self.requests.lock().unwrap().last().map(|r| r.0.clone())
        }
    }

    #[async_trait]
    impl Transport for RecordingTransport {
        async fn send(
            &self,
            request: TransportRequest,
        ) -> Result<TransportResponse, TransportError> {
            self.requests.lock().unwrap().push((
                request.url.clone(),
                request.body.clone(),
                request.bearer.is_some(),
            ));
            match &*self.reply.lock().unwrap() {
                Ok((status, body)) => Ok(TransportResponse {
                    status: *status,
                    body: body.clone().into_bytes(),
                }),
                Err(error) => Err(*error),
            }
        }
    }
}
