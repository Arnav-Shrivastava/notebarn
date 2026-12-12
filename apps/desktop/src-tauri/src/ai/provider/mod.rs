// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Providers: the only code that talks to an AI service. They are private to `ai`, and each takes
//! a `ConsentedPayload`, which only the gateway can build.

pub(in crate::ai) mod mock;
pub(in crate::ai) mod openai;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

use super::features::Feature;
use super::gateway::ConsentedPayload;
use super::AiError;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in crate::ai) enum Role {
    System,
    User,
}

impl Role {
    pub(in crate::ai) fn as_str(self) -> &'static str {
        match self {
            Self::System => "system",
            Self::User => "user",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(in crate::ai) struct Message {
    pub(in crate::ai) role: Role,
    pub(in crate::ai) content: String,
}

/// Why the model stopped.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum FinishReason {
    Stop,
    /// It ran out of room (the feature's output limit).
    Length,
    ContentFilter,
}

/// What a provider returns. No document text lives here beyond the model's own answer.
#[derive(Debug, Clone, PartialEq)]
pub(in crate::ai) struct Completion {
    pub(in crate::ai) text: String,
    /// The parsed answer, for `structured` calls.
    pub(in crate::ai) json: Option<Value>,
    pub(in crate::ai) model: String,
    pub(in crate::ai) input_tokens: u64,
    pub(in crate::ai) output_tokens: u64,
    pub(in crate::ai) finish_reason: FinishReason,
}

/// What the gateway asks a body builder to describe.
pub(in crate::ai) struct RequestSpec<'a> {
    pub(in crate::ai) feature: &'a Feature,
    pub(in crate::ai) model: &'a str,
    pub(in crate::ai) messages: &'a [Message],
    pub(in crate::ai) schema: Option<&'a Value>,
}

/// The exact bytes OpenAI receives.
pub(in crate::ai) fn build_body(spec: &RequestSpec<'_>) -> Vec<u8> {
    openai::build_body(spec)
}

#[async_trait]
pub(in crate::ai) trait LlmProvider: Send + Sync {
    /// Messages in, text out.
    async fn chat(&self, payload: &ConsentedPayload) -> Result<Completion, AiError>;

    /// Messages and a JSON schema in, validated JSON out. The schema is already part of the body.
    async fn structured(
        &self,
        payload: &ConsentedPayload,
        schema: &Value,
    ) -> Result<Completion, AiError> {
        let mut completion = self.chat(payload).await?;
        let parsed: Value =
            serde_json::from_str(&completion.text).map_err(|_| AiError::BadOutput)?;
        validate(&parsed, schema)?;
        completion.json = Some(parsed);
        Ok(completion)
    }
}

/// Checks the parts of a schema Notebarn relies on: the answer is an object that has every
/// required key.
fn validate(value: &Value, schema: &Value) -> Result<(), AiError> {
    let Some(object) = value.as_object() else {
        return Err(AiError::BadOutput);
    };
    if let Some(required) = schema.get("required").and_then(Value::as_array) {
        for key in required.iter().filter_map(Value::as_str) {
            if !object.contains_key(key) {
                return Err(AiError::BadOutput);
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn validation_needs_an_object_with_every_required_key() {
        let schema = json!({"type":"object","required":["answer"]});
        assert!(validate(&json!({"answer": "x"}), &schema).is_ok());
        assert_eq!(
            validate(&json!({"other": 1}), &schema),
            Err(AiError::BadOutput)
        );
        assert_eq!(validate(&json!([1]), &schema), Err(AiError::BadOutput));
    }
}
