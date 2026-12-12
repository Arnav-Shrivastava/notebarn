// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Study cards written by AI (prompt 6.7): flashcards or quiz questions from chosen highlights or
//! from the pages of one paper.
//!
//! It goes through the gateway like every other action: the app switch, the plan, the workspace
//! switch, the "No AI" flag (of each highlight, or of the paper and its file) and the preview. The
//! sources travel as references, never text: the gateway reads the words after checking the flag.
//! Each card the model writes must cite a passage that was sent, and what comes back is saved as a
//! draft ("Check before studying"). A draft is never scheduled or studied until the person accepts
//! it, so nothing the model wrote reaches the review screen unchecked.

pub mod answer;

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

use self::answer::Format;
use super::chat::{new_ids, source_ref, ChatContext, ChatScope, ScopeType};
use super::exclusion::EntityKind;
use super::features::{STUDY, STUDY_MAX_CARDS, STUDY_MAX_HIGHLIGHTS, STUDY_PAGE_CHARS};
use super::gateway::{AiGateway, AiRequest, Finished, Started};
use super::matrix::best_pdf;
use super::prompts::{self, Task};
use super::retrieval::Passage;
use super::sources::SourceRef;
use super::{AiError, Preview};
use crate::db::Db;
use crate::study::store::{self, NewCard};
use crate::study::types::CardState;

/// How long a preview waits for the person to approve it.
const PENDING_TTL: Duration = Duration::from_secs(10 * 60);

/// What the cards are made from.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(
    tag = "type",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
pub enum StudySource {
    /// Highlights the person chose.
    Highlights { annotation_ids: Vec<String> },
    /// The pages of one paper, optionally limited to a run (the first page is 1).
    Paper {
        reference_id: String,
        first_page: Option<u32>,
        last_page: Option<u32>,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum StudyFormat {
    Flashcards,
    Quiz,
}

impl From<StudyFormat> for Format {
    fn from(format: StudyFormat) -> Self {
        match format {
            StudyFormat::Flashcards => Self::Flashcards,
            StudyFormat::Quiz => Self::Quiz,
        }
    }
}

pub struct GenerateInput {
    pub workspace_id: String,
    /// The deck the drafts are added to.
    pub deck_id: String,
    pub source: StudySource,
    pub format: StudyFormat,
    /// How many cards to ask for.
    pub count: u32,
}

/// What was added.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct GeneratedCards {
    pub deck_id: String,
    /// Drafts now waiting under "Check before studying".
    pub added: u32,
    /// Cards the model wrote that were not used: no source, a broken choice card, a repeat.
    pub dropped: u32,
    pub model: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum GenerateOutcome {
    NeedsConsent { preview: Preview },
    Done { generated: GeneratedCards },
}

/// What a finished request is saved with.
struct Pending {
    workspace_id: String,
    deck_id: String,
    format: Format,
    limit: usize,
    created: Instant,
}

static PENDING: Mutex<Option<HashMap<String, Pending>>> = Mutex::new(None);

fn with_pending<R>(f: impl FnOnce(&mut HashMap<String, Pending>) -> R) -> R {
    let mut guard = PENDING
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let map = guard.get_or_insert_with(HashMap::new);
    let now = Instant::now();
    map.retain(|_, p| now.duration_since(p.created) < PENDING_TTL);
    f(map)
}

fn task_line(format: Format, count: usize) -> String {
    match format {
        Format::Flashcards => format!(
            "Write up to {count} flashcards (kind \"flashcard\"), each a question with its answer."
        ),
        Format::Quiz => format!(
            "Write up to {count} quiz questions: about half multiple choice (kind \"choice\") and about half short answer (kind \"short\")."
        ),
    }
}

/// What the chosen source is, found now: the passages and what to say about them.
struct Plan {
    found: Vec<Passage>,
    sources: Vec<SourceRef>,
    target: Option<(EntityKind, String)>,
    scope: ChatScope,
    words: String,
}

/// A highlight's page, text, paper and file.
type HighlightRow = (Option<i64>, Option<String>, Option<String>, String);

fn highlights(conn: &Connection, workspace_id: &str, ids: &[String]) -> Result<Plan, AiError> {
    if ids.is_empty() {
        return Err(AiError::Invalid(
            "Choose at least one highlight.".to_string(),
        ));
    }
    if ids.len() > STUDY_MAX_HIGHLIGHTS {
        return Err(AiError::Invalid(format!(
            "Choose up to {STUDY_MAX_HIGHLIGHTS} highlights at a time."
        )));
    }
    let mut found = Vec::with_capacity(ids.len());
    let mut sources = Vec::with_capacity(ids.len());
    for id in ids {
        if sources.contains(&SourceRef::Annotation { id: id.clone() }) {
            continue;
        }
        let row: Option<HighlightRow> = conn
            .query_row(
                "SELECT a.page_number, a.text, t.reference_id, a.attachment_id FROM annotation a                  JOIN attachment t ON t.id = a.attachment_id                  WHERE a.id = ?1 AND a.workspace_id = ?2 AND a.deleted_at IS NULL",
                params![id, workspace_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()?;
        let Some((page, text, reference_id, attachment_id)) = row else {
            return Err(AiError::SourceMissing);
        };
        let text = text.unwrap_or_default();
        found.push(Passage {
            source_type: "highlight".to_string(),
            source_id: id.clone(),
            reference_id,
            attachment_id: Some(attachment_id),
            page_number: page,
            char_start: 0,
            char_end: text.chars().count(),
            text,
            score: 1.0,
        });
        sources.push(SourceRef::Annotation { id: id.clone() });
    }
    let words = format!(
        "Write study cards from {} highlight{}.",
        sources.len(),
        if sources.len() == 1 { "" } else { "s" }
    );
    Ok(Plan {
        found,
        sources,
        target: None,
        scope: ChatScope {
            scope_type: ScopeType::Library,
            scope_id: None,
        },
        words,
    })
}

/// What the request may spend on pages: the feature's limit, less the instructions, the answer
/// schema and the task line.
fn page_budget(task: &str) -> usize {
    let fixed = prompts::study_system(&"0".repeat(32)).len()
        + answer::schema().to_string().len()
        + task.len()
        + 400;
    STUDY.max_input_bytes.saturating_sub(fixed)
}

fn paper(
    conn: &Connection,
    workspace_id: &str,
    reference_id: &str,
    first: Option<u32>,
    last: Option<u32>,
    task: &str,
) -> Result<Plan, AiError> {
    let exists = conn
        .query_row(
            "SELECT 1 FROM reference WHERE id = ?1 AND workspace_id = ?2 AND deleted_at IS NULL",
            params![reference_id, workspace_id],
            |_| Ok(()),
        )
        .optional()?
        .is_some();
    if !exists {
        return Err(AiError::SourceMissing);
    }
    let Some(text) = best_pdf(conn, reference_id)? else {
        return Err(AiError::Invalid(
            "This paper has no readable text yet, so no cards can be made from it. Open the PDF so Notebarn can read it, then try again."
                .to_string(),
        ));
    };
    let low = i64::from(first.unwrap_or(1));
    let high = i64::from(last.unwrap_or(u32::MAX));
    let mut budget = page_budget(task);
    let mut found = Vec::new();
    let mut first_taken = None;
    let mut last_taken = 0;
    let mut cut = false;
    for (number, page) in text.pages.iter().filter(|(n, _)| (low..=high).contains(n)) {
        let take = page.chars().count().min(STUDY_PAGE_CHARS);
        let bytes: usize = page.chars().take(take).map(char::len_utf8).sum();
        let cost = bytes + 200;
        if cost > budget {
            cut = true;
            break;
        }
        budget -= cost;
        first_taken.get_or_insert(*number);
        last_taken = *number;
        found.push(Passage {
            source_type: "pdf_pages".to_string(),
            source_id: text.attachment_id.clone(),
            reference_id: Some(reference_id.to_string()),
            attachment_id: Some(text.attachment_id.clone()),
            page_number: Some(*number),
            char_start: 0,
            char_end: take,
            text: page.chars().take(take).collect(),
            score: 1.0,
        });
    }
    let Some(first_taken) = first_taken else {
        return Err(AiError::Invalid(
            "Those pages have no readable text. Choose other pages, or the whole paper."
                .to_string(),
        ));
    };
    let mut words = if first_taken == last_taken {
        format!("Write study cards from page {first_taken} of this paper.")
    } else {
        format!("Write study cards from pages {first_taken} to {last_taken} of this paper.")
    };
    if cut {
        words.push_str(" The paper is longer than one request can hold: choose a run of pages to cover the rest.");
    }
    Ok(Plan {
        sources: found.iter().map(source_ref).collect(),
        found,
        target: Some((EntityKind::Reference, reference_id.to_string())),
        scope: ChatScope {
            scope_type: ScopeType::Paper,
            scope_id: Some(reference_id.to_string()),
        },
        words,
    })
}

fn deck_exists(
    conn: &Connection,
    workspace_id: &str,
    deck_id: &str,
) -> Result<bool, crate::error::AppError> {
    Ok(conn
        .query_row(
            "SELECT 1 FROM study_deck WHERE id = ?1 AND workspace_id = ?2 AND deleted_at IS NULL",
            params![deck_id, workspace_id],
            |_| Ok(()),
        )
        .optional()?
        .is_some())
}

/// Asks for cards. Either they are saved as drafts, or the person has to approve the preview first.
pub async fn generate(
    gateway: &AiGateway,
    db: &Db,
    input: GenerateInput,
) -> Result<GenerateOutcome, AiError> {
    gateway.check_available(&input.workspace_id)?;
    let count = usize::try_from(input.count).unwrap_or(usize::MAX);
    if count == 0 || count > STUDY_MAX_CARDS {
        return Err(AiError::Invalid(format!(
            "Ask for between 1 and {STUDY_MAX_CARDS} cards."
        )));
    }
    let format = Format::from(input.format);
    let task = task_line(format, count);
    let plan = db.with_reader(|conn| {
        if !deck_exists(conn, &input.workspace_id, &input.deck_id)? {
            return Ok(Err(AiError::SourceMissing));
        }
        Ok(match &input.source {
            StudySource::Highlights { annotation_ids } => {
                highlights(conn, &input.workspace_id, annotation_ids)
            }
            StudySource::Paper {
                reference_id,
                first_page,
                last_page,
            } => paper(
                conn,
                &input.workspace_id,
                reference_id,
                *first_page,
                *last_page,
                &task,
            ),
        })
    })??;

    let request = AiRequest {
        collect: None,
        workspace_id: input.workspace_id.clone(),
        feature: &STUDY,
        target: plan.target,
        sources: plan.sources,
        words: plan.words,
        chat: Some(ChatContext {
            task: Task::Study,
            part: None,
            thread_id: None,
            scope: plan.scope,
            question: task,
            ids: new_ids(plan.found.len()),
            offered: (0..plan.found.len()).collect(),
            found: plan.found,
        }),
    };
    let pending = Pending {
        workspace_id: input.workspace_id,
        deck_id: input.deck_id,
        format,
        limit: count,
        created: Instant::now(),
    };
    match gateway.start_request(request).await? {
        Started::Done(finished) => {
            finish(db, &pending, finished).map(|generated| GenerateOutcome::Done { generated })
        }
        Started::NeedsConsent(preview) => {
            with_pending(|map| map.insert(preview.id.clone(), pending));
            Ok(GenerateOutcome::NeedsConsent { preview })
        }
    }
}

/// The person approved the preview: sends exactly what it showed.
pub async fn confirm(
    gateway: &AiGateway,
    db: &Db,
    preview_id: &str,
    dont_ask_again: bool,
) -> Result<GenerateOutcome, AiError> {
    let pending = with_pending(|map| map.remove(preview_id)).ok_or(AiError::PreviewExpired)?;
    let finished = gateway.confirm_request(preview_id, dont_ask_again).await?;
    finish(db, &pending, finished).map(|generated| GenerateOutcome::Done { generated })
}

/// Checks the model's cards against what was sent and saves the ones that pass, as drafts.
fn finish(db: &Db, pending: &Pending, finished: Finished) -> Result<GeneratedCards, AiError> {
    let Finished { result, receipt } = finished;
    let Some(context) = receipt.request.chat else {
        return Err(AiError::Internal);
    };
    let parsed: Value = serde_json::from_str(&result.text).map_err(|_| AiError::BadOutput)?;
    let ids: Vec<Option<String>> = context
        .ids
        .iter()
        .enumerate()
        .map(|(i, id)| receipt.sent.contains(&i).then(|| id.clone()))
        .collect();
    let seed = context
        .ids
        .first()
        .map_or(0, |id| id.bytes().map(usize::from).sum());
    let checked = answer::check(&parsed, &ids, pending.format, pending.limit, seed);
    if checked.accepted.is_empty() {
        return Err(AiError::Invalid(
            "The AI did not write any cards that cite what you chose, so nothing was added. Try again, or choose more text."
                .to_string(),
        ));
    }
    let added = db.with_writer(|conn| {
        if !deck_exists(conn, &pending.workspace_id, &pending.deck_id)? {
            return Err(crate::error::AppError::NotFound {
                entity: "study deck",
                id: pending.deck_id.clone(),
            });
        }
        for card in &checked.accepted {
            let source = context.found.get(card.position);
            let annotation_id = source
                .filter(|p| p.source_type == "highlight")
                .map(|p| p.source_id.as_str());
            store::insert_card(
                conn,
                &NewCard {
                    workspace_id: &pending.workspace_id,
                    deck_id: &pending.deck_id,
                    front: &card.front,
                    back: &card.back,
                    kind: card.kind,
                    choices: &card.choices,
                    annotation_id,
                    reference_id: source.and_then(|p| p.reference_id.as_deref()),
                    page_number: source.and_then(|p| p.page_number),
                    ai_generated: true,
                    state: CardState::Draft,
                    model: Some(&result.model),
                },
            )?;
        }
        Ok(u32::try_from(checked.accepted.len()).unwrap_or(u32::MAX))
    })?;
    Ok(GeneratedCards {
        deck_id: pending.deck_id.clone(),
        added,
        dropped: checked.dropped,
        model: result.model,
    })
}

#[cfg(test)]
mod tests;
