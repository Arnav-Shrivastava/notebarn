// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Grounded chat: ask a question of your own sources and get claims that each cite the passages
//! they rest on, or "Not supported by your sources".
//!
//! The steps, in order:
//!
//! 1. the gateway's first three checks (app switch, key, workspace), so with AI off nothing at all
//!    happens, not even a search;
//! 2. retrieval from the local index inside the chosen scope, which leaves out anything marked
//!    "No AI";
//! 3. weak retrieval ends it here: the model is not called and the answer is "Not supported by your
//!    sources", with what was found;
//! 4. otherwise the passages go to the gateway as references (it reads their words itself, after
//!    checking the flag), through the consent preview, with earlier turns of the conversation;
//! 5. the model's answer is checked against the passage ids that were sent, and kept with the
//!    passages in the local history.

pub mod answer;
pub mod history;
pub mod prompt;
pub mod types;

use serde_json::Value;

use self::answer::{check, Declined};
use self::history::{Exchange, SentWith, StoredPassage};
pub use self::types::*;
use super::features::{
    CHAT, CHAT_HISTORY_BYTES, CHAT_MIN_PASSAGE_SCORE, CHAT_MIN_TOP_SCORE, CHAT_PASSAGES_FOUND,
    CHAT_PASSAGES_SENT, CHAT_QUESTION_CHARS,
};
use super::gateway::{AiGateway, AiRequest, Finished, Started};
use super::prompts::{self, Task};
use super::retrieval::{self, Passage, RetrievalError};
use super::sources::SourceRef;
use super::AiError;
use crate::db::Db;
use crate::models::generate_uuidv7;
use crate::search::embedding::EmbeddingRuntime;

/// What the gateway needs to know about a chat request beyond the usual: which conversation it
/// belongs to, and the passages that were found and offered.
#[derive(Debug, Clone)]
pub struct ChatContext {
    /// What the request is for: a question, or one of the reading-help jobs.
    pub task: Task,
    /// For a long paper read in parts: which part this is, counting from 0, and how many there are.
    pub part: Option<(u32, u32)>,
    pub thread_id: Option<String>,
    pub scope: ChatScope,
    pub question: String,
    /// Every passage found, best first.
    pub found: Vec<Passage>,
    /// For each source the request offers (`AiRequest::sources[i]`), its position in `found`.
    pub offered: Vec<usize>,
    /// The random id the model cites each offered passage by.
    pub ids: Vec<String>,
}

pub struct AskInput {
    pub workspace_id: String,
    /// Continues this conversation, in its scope. None starts a new one.
    pub thread_id: Option<String>,
    pub scope: ChatScope,
    pub question: String,
}

/// Asks a question. Either the answer is ready, or the person has to approve the preview first.
pub async fn ask(
    gateway: &AiGateway,
    db: &Db,
    runtime: &EmbeddingRuntime,
    input: AskInput,
) -> Result<ChatOutcome, AiError> {
    let question = input.question.trim().to_string();
    if question.is_empty() {
        return Err(AiError::Invalid("Type your question first.".to_string()));
    }
    if question.chars().count() > CHAT_QUESTION_CHARS {
        return Err(AiError::Invalid(format!(
            "That question is too long. Keep it under {CHAT_QUESTION_CHARS} characters."
        )));
    }
    gateway.check_available(&input.workspace_id)?;

    let scope = match &input.thread_id {
        Some(id) => history::thread_scope(db, id)?.scope,
        None => input.scope,
    };
    let Some(retrieval_scope) = scope.to_retrieval() else {
        return Err(AiError::Invalid(
            "Choose what to ask: a paper, a collection, a canvas, a page or your whole library."
                .to_string(),
        ));
    };

    let found = match retrieval::retrieve(
        db,
        runtime,
        &input.workspace_id,
        &retrieval_scope,
        &question,
        CHAT_PASSAGES_FOUND,
    ) {
        Ok(found) => found,
        Err(RetrievalError::NotReady) => {
            return Err(AiError::Invalid(
                "Search by meaning is not ready yet, so Notebarn cannot find passages. It is still reading your library; try again in a few minutes."
                    .to_string(),
            ))
        }
        Err(RetrievalError::ScopeExcluded(reason)) => {
            return Err(AiError::TargetFlagged(format!(
                "This is marked No AI, so questions can't use it. {reason}."
            )))
        }
        Err(RetrievalError::Failed) => {
            return Err(AiError::Internal);
        }
    };

    let weak = found
        .first()
        .is_none_or(|best| best.score < CHAT_MIN_TOP_SCORE);
    if weak {
        let (thread, question, answer) = history::store(
            db,
            Exchange {
                workspace_id: &input.workspace_id,
                thread_id: input.thread_id.as_deref(),
                scope: &scope,
                question: &question,
                passages: stored(&found, &[]),
                claims: Vec::new(),
                declined: Some(Declined::WeakRetrieval),
                dropped: 0,
                sent_with: None,
            },
        )?;
        return Ok(ChatOutcome::Answered {
            thread,
            question,
            answer,
        });
    }

    let offered = choose(&found, &question);
    let ids = new_ids(offered.len());
    let request = AiRequest {
        collect: None,
        workspace_id: input.workspace_id,
        feature: &CHAT,
        target: scope.target(),
        sources: offered.iter().map(|&i| source_ref(&found[i])).collect(),
        words: question.clone(),
        chat: Some(ChatContext {
            task: Task::Chat,
            part: None,
            thread_id: input.thread_id,
            scope,
            question,
            found,
            offered,
            ids,
        }),
    };
    match gateway.start_request(request).await? {
        Started::Done(finished) => finish(db, finished),
        Started::NeedsConsent(preview) => Ok(ChatOutcome::NeedsConsent { preview }),
    }
}

/// The person approved the preview of a chat request.
pub async fn confirm(
    gateway: &AiGateway,
    db: &Db,
    preview_id: &str,
    dont_ask_again: bool,
) -> Result<ChatOutcome, AiError> {
    let finished = gateway.confirm_request(preview_id, dont_ask_again).await?;
    finish(db, finished)
}

/// Checks the model's answer and keeps it, with the passages, in the history.
fn finish(db: &Db, finished: Finished) -> Result<ChatOutcome, AiError> {
    let Finished { result, receipt } = finished;
    let request = receipt.request;
    let Some(chat) = request.chat else {
        return Err(AiError::Internal);
    };
    let parsed: Value = serde_json::from_str(&result.text).map_err(|_| AiError::BadOutput)?;

    // The ids of the passages that were really sent. One that was offered but dropped at the
    // gateway (marked No AI since) has no id the model could have seen.
    let ids: Vec<Option<String>> = chat
        .ids
        .iter()
        .enumerate()
        .map(|(i, id)| receipt.sent.contains(&i).then(|| id.clone()))
        .collect();
    let checked = check(&parsed, &ids);

    let sent_found: Vec<usize> = receipt
        .sent
        .iter()
        .filter_map(|&i| chat.offered.get(i).copied())
        .collect();
    let claims = checked
        .claims
        .iter()
        .map(|claim| {
            (
                claim.text.clone(),
                claim
                    .passages
                    .iter()
                    .filter_map(|&p| chat.offered.get(p).copied())
                    .collect(),
            )
        })
        .collect();
    let (thread, question, answer) = history::store(
        db,
        Exchange {
            workspace_id: &request.workspace_id,
            thread_id: chat.thread_id.as_deref(),
            scope: &chat.scope,
            question: &chat.question,
            passages: stored(&chat.found, &sent_found),
            claims,
            declined: checked.declined,
            dropped: checked.dropped,
            sent_with: Some(SentWith {
                model: result.model,
                input_tokens: result.input_tokens,
                output_tokens: result.output_tokens,
            }),
        },
    )?;
    Ok(ChatOutcome::Answered {
        thread,
        question,
        answer,
    })
}

fn stored<'a>(found: &'a [Passage], sent: &[usize]) -> Vec<StoredPassage<'a>> {
    found
        .iter()
        .enumerate()
        .map(|(i, p)| StoredPassage {
            source_type: &p.source_type,
            source_id: &p.source_id,
            reference_id: p.reference_id.as_deref(),
            attachment_id: p.attachment_id.as_deref(),
            page_number: p.page_number,
            char_start: p.char_start,
            char_end: p.char_end,
            quote: &p.text,
            score: p.score,
            sent: sent.contains(&i),
        })
        .collect()
}

pub(in crate::ai) fn source_ref(passage: &Passage) -> SourceRef {
    SourceRef::Passage {
        source_type: passage.source_type.clone(),
        source_id: passage.source_id.clone(),
        reference_id: passage.reference_id.clone(),
        attachment_id: passage.attachment_id.clone(),
        page_number: passage.page_number,
        char_start: u32::try_from(passage.char_start).unwrap_or(u32::MAX),
        char_end: u32::try_from(passage.char_end).unwrap_or(u32::MAX),
    }
}

/// What the request may spend on passages: the feature's limit, less the instructions, the answer
/// schema, the room kept for earlier turns, the question and the markers.
fn passage_budget(question: &str) -> usize {
    let fixed = prompts::chat_system(&"0".repeat(32)).len()
        + answer::schema().to_string().len()
        + CHAT_HISTORY_BYTES
        + question.len()
        + 400;
    CHAT.max_input_bytes.saturating_sub(fixed)
}

/// The passages to offer, best first: near enough to be worth sending, and as many as fit.
fn choose(found: &[Passage], question: &str) -> Vec<usize> {
    let mut budget = passage_budget(question);
    let mut chosen = Vec::new();
    for (i, passage) in found.iter().enumerate() {
        if chosen.len() >= CHAT_PASSAGES_SENT || passage.score < CHAT_MIN_PASSAGE_SCORE {
            break;
        }
        // The words, and the line that names the passage.
        let cost = passage.text.len() + 200;
        if cost > budget {
            continue;
        }
        budget -= cost;
        chosen.push(i);
    }
    chosen
}

/// Random ids for one request. Nothing about them can be guessed from an earlier request.
pub(in crate::ai) fn new_ids(count: usize) -> Vec<String> {
    let random = generate_uuidv7().replace('-', "");
    let salt = &random[random.len() - 6..];
    (0..count).map(|i| format!("p{salt}-{i}")).collect()
}

#[cfg(test)]
mod tests;
