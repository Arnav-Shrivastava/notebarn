// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Writing help (prompt 6.7): rewrite, shorten, change the tone of, outline and translate the
//! words the person selected, as a suggestion they accept or discard.
//!
//! It goes through the gateway like every other action: the app switch, the plan, the workspace
//! switch, the "No AI" flag of the page (its own or inherited) and the preview. The selection is
//! the person's own words, so it travels as the request's words and the preview shows it; the
//! gateway checks the page the selection is on. Citations (and other inline objects) are replaced
//! by markers before the request is made and the answer goes through the citation guard
//! (`guard.rs`) before anything is shown, so no suggestion can carry a citation the person did not
//! already have. Nothing is saved or applied here.

pub mod guard;
pub mod types;

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use rusqlite::{params, OptionalExtension};

pub use self::types::*;
use super::exclusion::EntityKind;
use super::features::{WRITING, WRITING_MAX_CHARS};
use super::gateway::{AiGateway, AiRequest, Finished, Started};
use super::AiError;
use crate::db::Db;

/// The tones offered: the id the screen sends, and the words the model is given.
pub const TONES: [(&str, &str); 5] = [
    ("formal", "formal"),
    ("friendly", "friendly"),
    ("confident", "confident"),
    ("plain", "plain and direct"),
    ("academic", "academic"),
];

/// The languages offered: the id the screen sends, and the name the model is given.
pub const LANGUAGES: [(&str, &str); 10] = [
    ("es", "Spanish"),
    ("fr", "French"),
    ("de", "German"),
    ("pt", "Portuguese"),
    ("it", "Italian"),
    ("zh", "Simplified Chinese"),
    ("ja", "Japanese"),
    ("ko", "Korean"),
    ("hi", "Hindi"),
    ("ar", "Arabic"),
];

/// How long a preview waits for the person to approve it.
const PENDING_TTL: Duration = Duration::from_secs(10 * 60);

pub struct WritingInput {
    pub workspace_id: String,
    /// The page the words are on. Its "No AI" flag, own or inherited, stops the action.
    pub page_id: String,
    pub action: WritingAction,
    /// The tone or language id, for the two actions that need one.
    pub option: Option<String>,
    pub scope: WritingScope,
    /// The words, with a marker such as `⟦c1⟧` in place of each citation or other object.
    pub text: String,
    /// The ids of the markers in `text`.
    pub placeholders: Vec<String>,
}

/// What the answer is checked against.
struct Check {
    action: WritingAction,
    expected: Vec<String>,
}

static PENDING: Mutex<Option<HashMap<String, (Instant, Check)>>> = Mutex::new(None);

fn with_pending<R>(f: impl FnOnce(&mut HashMap<String, (Instant, Check)>) -> R) -> R {
    let mut guard = PENDING
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let map = guard.get_or_insert_with(HashMap::new);
    let now = Instant::now();
    map.retain(|_, (made, _)| now.duration_since(*made) < PENDING_TTL);
    f(map)
}

/// Rewrite, shorten, tone and translate keep the person's own words, so every marker must come
/// back. An outline is new text made from them and may leave markers out.
fn must_keep_markers(action: WritingAction) -> bool {
    action != WritingAction::Outline
}

fn instruction(
    action: WritingAction,
    option: Option<&str>,
    scope: WritingScope,
) -> Result<String, AiError> {
    let pick = |list: &[(&str, &str)], what: &str| -> Result<String, AiError> {
        option
            .and_then(|id| list.iter().find(|(known, _)| *known == id))
            .map(|(_, name)| (*name).to_string())
            .ok_or_else(|| AiError::Invalid(format!("Choose {what} from the list.")))
    };
    Ok(match action {
        WritingAction::Rewrite => "Rewrite the text below so it reads more clearly. Keep its meaning, its facts and about the same length.".to_string(),
        WritingAction::Shorten => "Shorten the text below to about half its length. Keep its meaning and its facts.".to_string(),
        WritingAction::Tone => format!(
            "Rewrite the text below in a {} tone. Keep its meaning and its facts.",
            pick(&TONES, "a tone")?
        ),
        WritingAction::Outline => match scope {
            WritingScope::Selection => "Write a short outline of the text below as a bulleted list, one line for each main point.".to_string(),
            WritingScope::Page => "Write a short outline of the page below as a bulleted list, one line for each main point, in the order of the page.".to_string(),
        },
        WritingAction::Translate => format!(
            "Translate the text below into {}. Keep its meaning and its facts.",
            pick(&LANGUAGES, "a language")?
        ),
    })
}

fn validate(input: &WritingInput) -> Result<(), AiError> {
    if input.text.trim().is_empty() {
        return Err(AiError::Invalid(
            "Select some text first, then choose a writing action.".to_string(),
        ));
    }
    if input.text.chars().count() > WRITING_MAX_CHARS {
        return Err(AiError::Invalid(format!(
            "That is too much text for one suggestion. Select up to {WRITING_MAX_CHARS} characters."
        )));
    }
    if input.placeholders.iter().any(|id| !guard::is_valid_id(id)) {
        return Err(AiError::Invalid(
            "A marker for a citation was not valid, so nothing was sent.".to_string(),
        ));
    }
    // The markers in the text are exactly the ones declared: the text cannot carry a marker the
    // screen will not put back, and the answer is checked against a list the screen made.
    let found = guard::markers_in(&input.text);
    let mut declared = input.placeholders.clone();
    declared.sort();
    let mut present = found;
    present.sort();
    present.dedup();
    if declared != present {
        return Err(AiError::Invalid(
            "The selection and its citation markers do not match, so nothing was sent.".to_string(),
        ));
    }
    Ok(())
}

/// Asks for a suggestion. Either it is ready, or the person has to approve the preview first.
pub async fn run(
    gateway: &AiGateway,
    db: &Db,
    input: WritingInput,
) -> Result<WritingOutcome, AiError> {
    gateway.check_available(&input.workspace_id)?;
    validate(&input)?;
    let line = instruction(input.action, input.option.as_deref(), input.scope)?;

    let page_exists = db.with_reader(|conn| {
        Ok(conn
            .query_row(
                "SELECT 1 FROM page WHERE id = ?1 AND workspace_id = ?2 AND deleted_at IS NULL",
                params![input.page_id, input.workspace_id],
                |_| Ok(()),
            )
            .optional()?
            .is_some())
    })?;
    if !page_exists {
        return Err(AiError::SourceMissing);
    }

    let check = Check {
        action: input.action,
        expected: input.placeholders.clone(),
    };
    let request = AiRequest {
        collect: None,
        workspace_id: input.workspace_id,
        feature: &WRITING,
        target: Some((EntityKind::Page, input.page_id)),
        sources: Vec::new(),
        words: format!("{line}\n\nText:\n{}", input.text.trim()),
        chat: None,
    };
    match gateway.start_request(request).await? {
        Started::Done(finished) => finish(finished, &check),
        Started::NeedsConsent(preview) => {
            with_pending(|map| map.insert(preview.id.clone(), (Instant::now(), check)));
            Ok(WritingOutcome::NeedsConsent { preview })
        }
    }
}

/// The person approved the preview: sends exactly what it showed.
pub async fn confirm(
    gateway: &AiGateway,
    preview_id: &str,
    dont_ask_again: bool,
) -> Result<WritingOutcome, AiError> {
    let (_, check) = with_pending(|map| map.remove(preview_id)).ok_or(AiError::PreviewExpired)?;
    let finished = gateway.confirm_request(preview_id, dont_ask_again).await?;
    finish(finished, &check)
}

fn finish(finished: Finished, check: &Check) -> Result<WritingOutcome, AiError> {
    let answer = strip_fence(&finished.result.text);
    let guarded = guard::guard(&answer, &check.expected, must_keep_markers(check.action));
    if !guarded.missing.is_empty() {
        return Err(AiError::Invalid(
            "The suggestion left out a citation from your text, so it was not used. Try again."
                .to_string(),
        ));
    }
    if guarded.text.trim().is_empty() {
        return Err(AiError::BadOutput);
    }
    Ok(WritingOutcome::Suggestion {
        suggestion: WritingSuggestion {
            action: check.action,
            text: guarded.text,
            removed_citation: guarded.removed_citation,
            model: finished.result.model,
        },
    })
}

/// A model sometimes wraps its answer in a code fence. The words inside are the answer.
fn strip_fence(text: &str) -> String {
    let trimmed = text.trim();
    if let Some(rest) = trimmed.strip_prefix("```") {
        let body = rest.split_once('\n').map_or(rest, |(_, body)| body);
        return body.trim_end().trim_end_matches("```").trim().to_string();
    }
    trimmed.to_string()
}

#[cfg(test)]
mod tests;
