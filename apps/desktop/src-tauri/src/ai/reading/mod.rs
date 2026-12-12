// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Reading help (prompt 6.5): a summary, the main claims, the methods and limitations or a
//! glossary of one paper, an explanation of a selected passage, and the paper's own reference
//! list read into entries.
//!
//! It is the chat machinery pointed at one paper. The paper's pages go to the gateway as page
//! references (it reads their words itself, after checking the "No AI" flag), each with a random id
//! the model must cite, and the answer is checked exactly as a chat answer is: an item that cites
//! nothing that was sent is dropped and counted, and nothing is shown as sourced without a page.
//! Nothing is saved; the panel shows the result and "Save as page" is the person's action.
//!
//! A paper longer than one request can hold is cut into parts of whole pages. Each part is its own
//! request with its own preview, which says which request of how many it is, so nothing is sent
//! that was not shown first.

pub mod pages;
pub mod references;
pub mod types;

use serde_json::Value;

use self::pages::{PageLen, PER_PAGE_OVERHEAD};
pub use self::types::*;
use super::chat::answer::{check, schema};
use super::chat::{new_ids, source_ref, ChatClaim, ChatContext, ChatPassage, ChatScope, ScopeType};
use super::exclusion::EntityKind;
use super::features::{
    Feature, EXPLAIN, EXPLAIN_CONTEXT_CHARS, EXPLAIN_PAGE_CHARS, EXPLAIN_SELECTION_CHARS, READING,
    READING_MAX_PARTS,
};
use super::gateway::{AiGateway, AiRequest, Finished, Started};
use super::prompts::{self, Task};
use super::retrieval::Passage;
use super::sources;
use super::AiError;
use crate::db::Db;
use crate::search::embedding::sources::{self as indexed, SourceKind};

/// The roughly fixed part of a request: its instructions, the schema, the task line and the
/// markers. What is left of the feature's limit is for the pages.
const FIXED_BYTES: usize = 800;

/// A page's text in the panel's list of what was found.
const QUOTE_CHARS: usize = 240;

pub struct ReadingInput {
    pub workspace_id: String,
    pub attachment_id: String,
    pub task: ReadingTask,
    /// Which part of a long paper, counting from 0.
    pub part: u32,
    /// Limit the pages read to this run. None reads the whole file.
    pub first_page: Option<u32>,
    pub last_page: Option<u32>,
}

pub struct ExplainInput {
    pub workspace_id: String,
    pub source: ExplainSource,
    pub selection: String,
}

fn task_of(task: ReadingTask) -> Result<Task, AiError> {
    Ok(match task {
        ReadingTask::Summary => Task::Summary,
        ReadingTask::KeyClaims => Task::KeyClaims,
        ReadingTask::Methods => Task::Methods,
        ReadingTask::Glossary => Task::Glossary,
        ReadingTask::Explain => {
            return Err(AiError::Invalid(
                "Choose a summary, key claims, methods and limitations or a glossary.".to_string(),
            ))
        }
    })
}

fn task_line(task: ReadingTask) -> &'static str {
    match task {
        ReadingTask::Summary => "Summarise the paper",
        ReadingTask::KeyClaims => "List the main claims",
        ReadingTask::Methods => "Describe the methods and limitations",
        ReadingTask::Glossary => "Write a glossary of the technical terms",
        ReadingTask::Explain => "Explain the selected passage",
    }
}

fn task_name(task: ReadingTask) -> &'static str {
    match task {
        ReadingTask::Summary => "Summary",
        ReadingTask::KeyClaims => "Key claims",
        ReadingTask::Methods => "Methods and limitations",
        ReadingTask::Glossary => "Glossary",
        ReadingTask::Explain => "Explanation",
    }
}

/// What a request may spend on pages: the feature's limit, less the instructions, the schema and
/// the markers.
fn page_budget(feature: &Feature, task: Task) -> usize {
    let fixed = prompts::grounded_system(task, &"0".repeat(32)).len()
        + schema().to_string().len()
        + FIXED_BYTES;
    feature.max_input_bytes.saturating_sub(fixed)
}

fn scope_of(reference_id: Option<&str>) -> ChatScope {
    match reference_id {
        Some(id) => ChatScope {
            scope_type: ScopeType::Paper,
            scope_id: Some(id.to_string()),
        },
        None => ChatScope {
            scope_type: ScopeType::Library,
            scope_id: None,
        },
    }
}

/// A page offered whole (up to what the budget allows), as the gateway will read it.
fn page_passage(
    attachment_id: &str,
    reference_id: Option<&str>,
    page: PageLen,
    text: String,
    budget: usize,
) -> Passage {
    let take = text
        .chars()
        .count()
        .min(budget.saturating_sub(PER_PAGE_OVERHEAD));
    Passage {
        source_type: "pdf_pages".to_string(),
        source_id: attachment_id.to_string(),
        reference_id: reference_id.map(str::to_string),
        attachment_id: Some(attachment_id.to_string()),
        page_number: Some(page.number),
        char_start: 0,
        char_end: take,
        text,
        score: 1.0,
    }
}

/// Reads the pages of one part of a paper from the local text.
fn load_pages(
    db: &Db,
    attachment_id: &str,
    reference_id: Option<&str>,
    run: &[PageLen],
    budget: usize,
) -> Result<Vec<Passage>, AiError> {
    let mut passages = Vec::with_capacity(run.len());
    db.with_reader(|conn| {
        for &page in run {
            if let Some(text) = pages::page_text(conn, attachment_id, page.number)? {
                passages.push(page_passage(
                    attachment_id,
                    reference_id,
                    page,
                    text,
                    budget,
                ));
            }
        }
        Ok(())
    })?;
    Ok(passages)
}

/// Builds the request for passages that are already chosen and starts it.
#[allow(clippy::too_many_arguments)]
async fn start(
    gateway: &AiGateway,
    feature: &'static Feature,
    workspace_id: &str,
    target: Option<(EntityKind, String)>,
    task: Task,
    part: Option<(u32, u32)>,
    scope: ChatScope,
    words: String,
    line: String,
    found: Vec<Passage>,
) -> Result<Started, AiError> {
    let offered: Vec<usize> = (0..found.len()).collect();
    let request = AiRequest {
        collect: None,
        workspace_id: workspace_id.to_string(),
        feature,
        target,
        sources: found.iter().map(source_ref).collect(),
        words,
        chat: Some(ChatContext {
            task,
            part,
            thread_id: None,
            scope,
            question: line,
            ids: new_ids(found.len()),
            offered,
            found,
        }),
    };
    gateway.start_request(request).await
}

/// Runs one part of a reading-help job. The first call is part 0; for a paper of several parts the
/// panel asks for each next one in turn, and each has its own preview.
pub async fn run(
    gateway: &AiGateway,
    db: &Db,
    input: ReadingInput,
) -> Result<ReadingOutcome, AiError> {
    let task = task_of(input.task)?;
    gateway.check_available(&input.workspace_id)?;

    let file = db
        .with_reader(|conn| pages::file(conn, &input.attachment_id))?
        .filter(|f| f.workspace_id == input.workspace_id)
        .ok_or(AiError::SourceMissing)?;
    let wanted: Vec<PageLen> = file
        .pages
        .iter()
        .copied()
        .filter(|p| {
            input
                .first_page
                .is_none_or(|from| p.number >= i64::from(from))
                && input.last_page.is_none_or(|to| p.number <= i64::from(to))
        })
        .collect();
    if wanted.is_empty() {
        return Err(AiError::Invalid(
            "There is no text to read yet. If this is a scan, wait for Notebarn to finish reading its pages (Settings, Search)."
                .to_string(),
        ));
    }

    let budget = page_budget(&READING, task);
    let cut = pages::parts(&wanted, budget);
    if cut.len() > READING_MAX_PARTS {
        return Err(AiError::Invalid(format!(
            "This is a very long document: it would need {} requests. Choose a shorter run of pages (up to about {} pages at a time).",
            cut.len(),
            READING_MAX_PARTS * wanted.len() / cut.len().max(1),
        )));
    }
    let parts = u32::try_from(cut.len()).unwrap_or(u32::MAX);
    let part = input.part.min(parts.saturating_sub(1));
    let run_pages = &cut[part as usize];
    let first = run_pages.first().map_or(0, |p| p.number);
    let last = run_pages.last().map_or(0, |p| p.number);

    let found = load_pages(
        db,
        &input.attachment_id,
        file.reference_id.as_deref(),
        run_pages,
        budget,
    )?;
    let mut words = format!("{} of pages {first} to {last}.", task_name(input.task));
    if parts > 1 {
        words.push_str(&format!(
            " This paper is long, so it is sent in {parts} requests of whole pages; this is request {} of {parts}. You will see each one before it is sent.",
            part + 1
        ));
    }
    let line = format!("{} (pages {first} to {last})", task_line(input.task));

    let started = start(
        gateway,
        &READING,
        &input.workspace_id,
        // The file: a flag on it, on its paper or on a collection that holds the paper stops it.
        Some((EntityKind::Attachment, input.attachment_id.clone())),
        task,
        Some((part, parts)),
        scope_of(file.reference_id.as_deref()),
        words,
        line,
        found,
    )
    .await?;
    outcome(db, started, part, parts)
}

/// Explains a selection with some of the text around it. The window is chosen here, from the text
/// stored for the page, so what is sent is the selection and a stated amount of its surroundings.
pub async fn explain(
    gateway: &AiGateway,
    db: &Db,
    input: ExplainInput,
) -> Result<ReadingOutcome, AiError> {
    let selection = input
        .selection
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    if selection.is_empty() {
        return Err(AiError::Invalid("Select some text first.".to_string()));
    }
    if selection.chars().count() > EXPLAIN_SELECTION_CHARS {
        return Err(AiError::Invalid(format!(
            "That selection is too long to explain. Select up to {EXPLAIN_SELECTION_CHARS} characters."
        )));
    }
    gateway.check_available(&input.workspace_id)?;

    let (passage, target) = match &input.source {
        ExplainSource::Reader {
            attachment_id,
            page_number,
        } => {
            let (file, text) = db.with_reader(|conn| {
                Ok((
                    pages::file(conn, attachment_id)?,
                    pages::page_text(conn, attachment_id, *page_number)?,
                ))
            })?;
            let file = file
                .filter(|f| f.workspace_id == input.workspace_id)
                .ok_or(AiError::SourceMissing)?;
            let text = text.ok_or(AiError::SourceMissing)?;
            let (start, end) = explain_window(&text, &selection);
            let passage = Passage {
                source_type: "pdf_pages".to_string(),
                source_id: attachment_id.clone(),
                reference_id: file.reference_id.clone(),
                attachment_id: Some(attachment_id.clone()),
                page_number: Some(*page_number),
                char_start: start,
                char_end: end,
                text: text.chars().skip(start).take(end - start).collect(),
                score: 1.0,
            };
            let target = Some((EntityKind::Attachment, attachment_id.clone()));
            (passage, target)
        }
        ExplainSource::Editor { page_id } => {
            let loaded = db.with_reader(|conn| indexed::load(conn, SourceKind::Page, page_id))?;
            let loaded = loaded
                .filter(|l| l.workspace_id == input.workspace_id)
                .ok_or(AiError::SourceMissing)?;
            let text = loaded
                .pieces
                .iter()
                .map(|p| p.text.as_str())
                .collect::<Vec<_>>()
                .join("\n\n");
            let (start, end) = explain_window(&text, &selection);
            let passage = Passage {
                source_type: "page".to_string(),
                source_id: page_id.clone(),
                reference_id: None,
                attachment_id: None,
                page_number: None,
                char_start: start,
                char_end: end,
                text: text.chars().skip(start).take(end - start).collect(),
                score: 1.0,
            };
            (passage, Some((EntityKind::Page, page_id.clone())))
        }
    };

    let reference = passage.reference_id.clone();
    let line = format!("Explain this selection: \"{selection}\"");
    let started = start(
        gateway,
        &EXPLAIN,
        &input.workspace_id,
        target,
        Task::Explain,
        Some((0, 1)),
        scope_of(reference.as_deref()),
        selection,
        line,
        vec![passage],
    )
    .await?;
    outcome(db, started, 0, 1)
}

/// The characters sent with a selection: where it is and the stated amount around it, or, when it
/// cannot be found in the stored text, the start of the page.
fn explain_window(text: &str, selection: &str) -> (usize, usize) {
    let len = text.chars().count();
    match pages::locate(text, selection) {
        Some(range) => pages::window(range, EXPLAIN_CONTEXT_CHARS, len),
        None => (0, len.min(EXPLAIN_PAGE_CHARS)),
    }
}

fn outcome(db: &Db, started: Started, part: u32, parts: u32) -> Result<ReadingOutcome, AiError> {
    match started {
        Started::Done(finished) => finish(db, finished),
        Started::NeedsConsent(preview) => Ok(ReadingOutcome::NeedsConsent {
            preview,
            part,
            parts,
        }),
    }
}

/// The person approved a preview of reading help, explain or the reference list.
pub async fn confirm(
    gateway: &AiGateway,
    db: &Db,
    preview_id: &str,
    dont_ask_again: bool,
) -> Result<ReadingOutcome, AiError> {
    let finished = gateway.confirm_request(preview_id, dont_ask_again).await?;
    finish(db, finished)
}

fn reading_task(task: Task) -> Option<ReadingTask> {
    Some(match task {
        Task::Summary => ReadingTask::Summary,
        Task::KeyClaims => ReadingTask::KeyClaims,
        Task::Methods => ReadingTask::Methods,
        Task::Glossary => ReadingTask::Glossary,
        Task::Explain => ReadingTask::Explain,
        Task::Chat | Task::References | Task::Matrix | Task::Study => return None,
    })
}

/// Checks the model's answer against the pages that were sent and turns it into what the panel
/// shows. The answer is not saved.
fn finish(db: &Db, finished: Finished) -> Result<ReadingOutcome, AiError> {
    let Finished { result, receipt } = finished;
    let request = receipt.request;
    let Some(context) = request.chat else {
        return Err(AiError::Internal);
    };
    let parsed: Value = serde_json::from_str(&result.text).map_err(|_| AiError::BadOutput)?;
    if context.task == Task::References {
        return references::entries(&context, &receipt.sent, &parsed, result);
    }
    let task = reading_task(context.task).ok_or(AiError::Internal)?;

    let ids: Vec<Option<String>> = context
        .ids
        .iter()
        .enumerate()
        .map(|(i, id)| receipt.sent.contains(&i).then(|| id.clone()))
        .collect();
    let checked = check(&parsed, &ids);

    let titles = db.with_reader(|conn| {
        context
            .found
            .iter()
            .map(|p| {
                let kind = SourceKind::parse(&p.source_type).unwrap_or(SourceKind::PdfPages);
                sources::item_title(
                    conn,
                    kind,
                    &p.source_id,
                    p.reference_id.as_deref(),
                    p.attachment_id.as_deref(),
                )
            })
            .collect::<Result<Vec<_>, _>>()
    })?;
    let passages: Vec<ChatPassage> = context
        .found
        .iter()
        .enumerate()
        .map(|(i, p)| ChatPassage {
            id: context.ids[i].clone(),
            source_type: p.source_type.clone(),
            source_id: p.source_id.clone(),
            reference_id: p.reference_id.clone(),
            attachment_id: p.attachment_id.clone(),
            page_number: p.page_number,
            char_start: i64::try_from(p.char_start).ok(),
            char_end: i64::try_from(p.char_end).ok(),
            quote: p.text.chars().take(QUOTE_CHARS).collect(),
            score: p.score,
            sent: receipt.sent.contains(&i),
            item: titles[i].clone(),
            highlight: None,
        })
        .collect();
    let items: Vec<ChatClaim> = checked
        .claims
        .iter()
        .map(|claim| ChatClaim {
            text: claim.text.clone(),
            passage_ids: claim
                .passages
                .iter()
                .filter_map(|&i| context.ids.get(i).cloned())
                .collect(),
        })
        .collect();
    let numbers = |first: bool| {
        let sent = context
            .found
            .iter()
            .enumerate()
            .filter(|(i, _)| receipt.sent.contains(i))
            .filter_map(|(_, p)| p.page_number);
        let n = if first { sent.min() } else { sent.max() };
        u32::try_from(n.unwrap_or(0)).unwrap_or(0)
    };
    let (part, parts) = context.part.unwrap_or((0, 1));
    Ok(ReadingOutcome::Done {
        part: ReadingPart {
            task,
            part,
            parts,
            first_page: numbers(true),
            last_page: numbers(false),
            items,
            passages,
            dropped: checked.dropped,
            declined: checked.declined,
            model: Some(result.model),
        },
    })
}

#[cfg(test)]
mod tests;
