// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The person's own OpenAI key, from this computer straight to OpenAI. Never through Notebarn's
//! own API client and never through a Notebarn server.
//!
//! Endpoint and settings (read from OpenAI's documentation on 2026-12-01, recorded in
//! docs/ai.md): the Responses API, `POST https://api.openai.com/v1/responses`, with `store:
//! false` (so OpenAI does not keep the response for later retrieval), `max_output_tokens`
//! (reasoning tokens count toward it) and `reasoning.effort`. The key test is `GET /v1/models`
//! with only the key.

use std::sync::Arc;
use std::time::Duration;

use async_trait::async_trait;
use serde_json::{json, Value};

use super::{Completion, FinishReason, LlmProvider, RequestSpec};
use crate::ai::gateway::ConsentedPayload;
use crate::ai::keys::OpenAiKeyStore;
use crate::ai::transport::{Transport, TransportError, TransportRequest, TransportResponse};
use crate::ai::AiError;

/// The host the own-key requests go to, listed in Settings, Online lookups.
pub(in crate::ai) const HOST: &str = "api.openai.com";
pub(in crate::ai) const RESPONSES_URL: &str = "https://api.openai.com/v1/responses";
pub(in crate::ai) const MODELS_URL: &str = "https://api.openai.com/v1/models";
const REQUEST_TIMEOUT: Duration = Duration::from_secs(90);

pub(in crate::ai) fn build_body(spec: &RequestSpec<'_>) -> Vec<u8> {
    let input: Vec<Value> = spec
        .messages
        .iter()
        .map(|m| json!({ "role": m.role.as_str(), "content": m.content }))
        .collect();
    let mut body = json!({
        "model": spec.model,
        "input": input,
        "max_output_tokens": spec.feature.max_output_tokens,
        "reasoning": { "effort": spec.feature.effort.as_str() },
        "store": false,
    });
    if let Some(schema) = spec.schema {
        body["text"] = json!({
            "format": {
                "type": "json_schema",
                "name": spec.feature.id,
                "schema": schema,
                "strict": true,
            }
        });
    }
    serde_json::to_vec(&body).unwrap_or_default()
}

pub(in crate::ai) struct OwnKeyOpenAi {
    keys: OpenAiKeyStore,
    transport: Arc<dyn Transport>,
}

impl OwnKeyOpenAi {
    pub(in crate::ai) fn new(keys: OpenAiKeyStore, transport: Arc<dyn Transport>) -> Self {
        Self { keys, transport }
    }

    fn key(&self) -> Result<String, AiError> {
        self.keys.read()?.ok_or(AiError::KeyMissing)
    }

    /// Asks OpenAI to list models: a request that sends only the key and no content.
    pub(in crate::ai) async fn check_key(&self) -> Result<(), AiError> {
        let key = self.key()?;
        let response = self
            .transport
            .send(TransportRequest {
                url: MODELS_URL.to_string(),
                bearer: Some(key),
                body: None,
                timeout: Duration::from_secs(20),
            })
            .await
            .map_err(map_transport)?;
        match response.status {
            200..=299 => Ok(()),
            _ => Err(map_status(&response)),
        }
    }
}

#[async_trait]
impl LlmProvider for OwnKeyOpenAi {
    async fn chat(&self, payload: &ConsentedPayload) -> Result<Completion, AiError> {
        let key = self.key()?;
        let response = self
            .transport
            .send(TransportRequest {
                url: RESPONSES_URL.to_string(),
                bearer: Some(key),
                body: Some(payload.body().to_vec()),
                timeout: REQUEST_TIMEOUT,
            })
            .await
            .map_err(map_transport)?;
        if !(200..300).contains(&response.status) {
            return Err(map_status(&response));
        }
        parse_response(&response.body, payload.model())
    }
}

fn map_transport(error: TransportError) -> AiError {
    match error {
        TransportError::Timeout => AiError::Timeout,
        TransportError::Unreachable => AiError::ProviderUnavailable,
    }
}

/// The `error.code` or `error.type` OpenAI reported, if the body has one.
fn error_code(body: &[u8]) -> Option<String> {
    let value: Value = serde_json::from_slice(body).ok()?;
    let error = value.get("error")?;
    error
        .get("code")
        .and_then(Value::as_str)
        .or_else(|| error.get("type").and_then(Value::as_str))
        .map(str::to_string)
}

fn map_status(response: &TransportResponse) -> AiError {
    match response.status {
        401 | 403 => AiError::AuthFailed,
        429 => {
            let code = error_code(&response.body).unwrap_or_default();
            if code.contains("quota") || code.contains("spend_limit") || code.contains("credit") {
                AiError::BillingLimit
            } else {
                AiError::RateLimited
            }
        }
        500..=599 => AiError::ProviderUnavailable,
        other => AiError::Rejected(other),
    }
}

fn parse_response(body: &[u8], requested_model: &str) -> Result<Completion, AiError> {
    let value: Value = serde_json::from_slice(body).map_err(|_| AiError::BadOutput)?;
    let mut text = String::new();
    for item in value
        .get("output")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        if item.get("type").and_then(Value::as_str) != Some("message") {
            continue;
        }
        for part in item
            .get("content")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            match part.get("type").and_then(Value::as_str) {
                Some("refusal") => return Err(AiError::Refused),
                Some("output_text") => {
                    if let Some(piece) = part.get("text").and_then(Value::as_str) {
                        text.push_str(piece);
                    }
                }
                _ => {}
            }
        }
    }
    let incomplete_reason = value
        .pointer("/incomplete_details/reason")
        .and_then(Value::as_str);
    let finish_reason = match incomplete_reason {
        Some("max_output_tokens") => FinishReason::Length,
        Some("content_filter") => FinishReason::ContentFilter,
        _ => FinishReason::Stop,
    };
    if text.trim().is_empty() {
        return Err(AiError::BadOutput);
    }
    Ok(Completion {
        text,
        json: None,
        model: value
            .get("model")
            .and_then(Value::as_str)
            .unwrap_or(requested_model)
            .to_string(),
        input_tokens: value
            .pointer("/usage/input_tokens")
            .and_then(Value::as_u64)
            .unwrap_or(0),
        output_tokens: value
            .pointer("/usage/output_tokens")
            .and_then(Value::as_u64)
            .unwrap_or(0),
        finish_reason,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn response(status: u16, body: &str) -> TransportResponse {
        TransportResponse {
            status,
            body: body.as_bytes().to_vec(),
        }
    }

    #[test]
    fn reads_text_and_token_counts() {
        let body = r#"{"model":"gpt-5-mini-2025","status":"completed","output":[{"type":"reasoning"},
            {"type":"message","content":[{"type":"output_text","text":"Hello"}]}],
            "usage":{"input_tokens":12,"output_tokens":7}}"#;
        let done = parse_response(body.as_bytes(), "gpt-5-mini").unwrap();
        assert_eq!(done.text, "Hello");
        assert_eq!((done.input_tokens, done.output_tokens), (12, 7));
        assert_eq!(done.model, "gpt-5-mini-2025");
        assert_eq!(done.finish_reason, FinishReason::Stop);
    }

    #[test]
    fn a_refusal_and_an_empty_answer_are_not_answers() {
        let refusal =
            r#"{"output":[{"type":"message","content":[{"type":"refusal","refusal":"no"}]}]}"#;
        assert_eq!(
            parse_response(refusal.as_bytes(), "m"),
            Err(AiError::Refused)
        );
        let empty = r#"{"status":"incomplete","incomplete_details":{"reason":"max_output_tokens"},"output":[]}"#;
        assert_eq!(
            parse_response(empty.as_bytes(), "m"),
            Err(AiError::BadOutput)
        );
    }

    #[test]
    fn running_out_of_room_is_reported_as_length() {
        let body = r#"{"incomplete_details":{"reason":"max_output_tokens"},
            "output":[{"type":"message","content":[{"type":"output_text","text":"Partial"}]}]}"#;
        assert_eq!(
            parse_response(body.as_bytes(), "m").unwrap().finish_reason,
            FinishReason::Length
        );
    }

    #[test]
    fn statuses_become_typed_errors() {
        assert_eq!(map_status(&response(401, "{}")), AiError::AuthFailed);
        assert_eq!(
            map_status(&response(429, r#"{"error":{"code":"slow_down"}}"#)),
            AiError::RateLimited
        );
        assert_eq!(
            map_status(&response(429, r#"{"error":{"code":"insufficient_quota"}}"#)),
            AiError::BillingLimit
        );
        assert_eq!(map_status(&response(503, "")), AiError::ProviderUnavailable);
        assert_eq!(map_status(&response(400, "")), AiError::Rejected(400));
    }
}
