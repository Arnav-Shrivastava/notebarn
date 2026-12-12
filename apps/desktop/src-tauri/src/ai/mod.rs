// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! AI in Notebarn (Phase 6). AI is optional and bring-your-own-key: everything here is off unless
//! the person saved their own OpenAI key and turned AI on, and a request goes from this computer
//! straight to OpenAI with that key.
//!
//! There is one way out of the computer: [`gateway`]. It checks, in a fixed order, the app-wide
//! switch, that the person's own key is saved, the workspace switch, the "No AI" flag on every
//! source and the person's consent, and only then lets a provider send anything. Providers are private to
//! this module and accept only a `ConsentedPayload` that only the gateway can build. The structure
//! test in `tests/ai_structure_tests.rs` fails if an AI endpoint or a provider call appears
//! outside this module.

#[cfg(test)]
pub mod adversarial;
pub mod chat;
pub mod collect;
pub mod commands;
pub mod exclusion;
pub mod features;
pub mod gateway;
pub mod host;
pub mod keys;
pub mod limits;
pub mod matrix;
pub mod models;
pub mod reading;
pub mod retrieval;
pub mod safety;
pub mod settings;
pub mod sources;
pub mod study_cards;
pub mod transport;
pub mod writing;

/// The AI provider's host, for the list of every host the app can reach. Only this module names it.
pub const fn provider_host() -> &'static str {
    provider::openai::HOST
}

#[cfg(test)]
pub(crate) mod testing;

mod prompts;
mod provider;

pub use exclusion::{Cover, EntityKind};
pub use gateway::{
    AiGateway, AiRequest, AiResult, BatchGrant, BatchStarted, Finished, Preview, Receipt, RunGrant,
    RunStarted, StartOutcome, Started,
};
pub use provider::FinishReason;
pub use sources::SourceRef;

use crate::error::UserSafeError;

/// Every way an AI action can stop. Each message says what happened and what to do next; none of
/// them carries document text, an answer or a key.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum AiError {
    #[error(
        "AI is switched off in Notebarn. Turn on \"Use AI in Notebarn\" in Settings, AI to use it."
    )]
    AppSwitchOff,

    #[error("AI is off in this workspace. Turn on \"Use AI in this workspace\" in Settings, AI.")]
    WorkspaceOff,

    #[error("{0}")]
    TargetFlagged(String),

    #[error("Add your OpenAI key in Settings, AI first. Notebarn keeps it in your system's password manager.")]
    KeyMissing,

    #[error("Notebarn couldn't reach your system's password manager to read your OpenAI key. Check that it is available and try again.")]
    KeychainUnavailable,

    #[error(
        "This preview is no longer available. Start the action again to see what will be sent."
    )]
    PreviewExpired,

    #[error("What would be sent has changed since the preview, so nothing was sent. Start the action again to review it.")]
    PreviewChanged,

    #[error("Notebarn could not find something this action needs. Check that it still exists and try again.")]
    SourceMissing,

    #[error("{0}")]
    Invalid(String),

    #[error("OpenAI did not accept the key. Check it in Settings, AI and save it again.")]
    AuthFailed,

    #[error("OpenAI is asking for a pause (too many requests). Wait a minute and try again.")]
    RateLimited,

    #[error("The AI took too long to answer, so nothing was kept. Try again.")]
    Timeout,

    #[error("The AI service could not be reached or is having trouble. Check your connection and try again in a moment.")]
    ProviderUnavailable,

    #[error("The AI service has not answered the last few requests, so Notebarn is waiting before it tries again. Try again in {seconds} seconds.")]
    PausedAfterFailures { seconds: u64 },

    #[error(
        "The AI's answer was not in the form Notebarn expected, so it was not used. Try again."
    )]
    BadOutput,

    #[error("The AI declined to answer this. Try rewording your request.")]
    Refused,

    #[error("OpenAI says your account has no credit left or has reached its spending limit. Check the billing page of your OpenAI account, then try again.")]
    BillingLimit,

    #[error("OpenAI did not accept this request (error {0}). If it keeps happening, choose another model in Settings, AI.")]
    Rejected(u16),

    #[error("Something went wrong on this computer. Try again.")]
    Internal,
}

impl AiError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::AppSwitchOff => "AI_APP_OFF",
            Self::WorkspaceOff => "AI_WORKSPACE_OFF",
            Self::TargetFlagged(_) => "AI_NO_AI_FLAG",
            Self::KeyMissing => "AI_KEY_MISSING",
            Self::KeychainUnavailable => "AI_KEYCHAIN_UNAVAILABLE",
            Self::PreviewExpired => "AI_PREVIEW_EXPIRED",
            Self::PreviewChanged => "AI_PREVIEW_CHANGED",
            Self::SourceMissing => "AI_SOURCE_MISSING",
            Self::Invalid(_) => "AI_INVALID",
            Self::AuthFailed => "AI_AUTH_FAILED",
            Self::RateLimited => "AI_RATE_LIMITED",
            Self::Timeout => "AI_TIMEOUT",
            Self::ProviderUnavailable => "AI_PROVIDER_UNAVAILABLE",
            Self::PausedAfterFailures { .. } => "AI_PAUSED",
            Self::BadOutput => "AI_BAD_OUTPUT",
            Self::Refused => "AI_REFUSED",
            Self::BillingLimit => "AI_BILLING_LIMIT",
            Self::Rejected(_) => "AI_REJECTED",
            Self::Internal => "AI_INTERNAL",
        }
    }

    /// True when trying again, or changing a setting, is expected to help.
    fn recoverable(&self) -> bool {
        !matches!(self, Self::Internal)
    }
}

impl From<AiError> for UserSafeError {
    fn from(error: AiError) -> Self {
        Self {
            code: error.code().to_string(),
            message: error.to_string(),
            recoverable: error.recoverable(),
            suggestion: None,
        }
    }
}

impl From<crate::error::AppError> for AiError {
    fn from(error: crate::error::AppError) -> Self {
        match error {
            crate::error::AppError::Validation(message) => Self::Invalid(message),
            crate::error::AppError::NotFound { .. } => Self::SourceMissing,
            other => {
                log::error!("AI database error: {}", crate::ai::safety::kind_of(&other));
                Self::Internal
            }
        }
    }
}

impl From<rusqlite::Error> for AiError {
    fn from(error: rusqlite::Error) -> Self {
        crate::error::AppError::from(error).into()
    }
}
