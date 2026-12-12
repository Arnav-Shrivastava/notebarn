// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! IPC for AI. Every command that sends anything goes through [`AiGateway`]; the rest read or
//! change a setting. `features::COMMANDS` lists them all and a test keeps the two in step.

use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tauri::State;
use ts_rs::TS;

use super::chat::{self, AskInput, ChatOutcome, ChatScope, ChatThread, ThreadSummary};
use super::collect;
use super::exclusion::{self, EntityKind, ExclusionEntry, ExclusionState};
use super::features::SAMPLE;
use super::gateway::{AiGateway, AiRequest, AiResult, StartOutcome};
use super::keys::{KeyStatus, OpenAiKeyStore};
use super::matrix;
use super::models::{self, ModelInfo};
use super::reading::{
    self, ExplainInput, ExplainSource, ReadingInput, ReadingOutcome, ReadingTask,
};
use super::settings::{self, AiWorkspaceSettings, WorkspaceAiPatch};
use super::sources::SourceRef;
use super::study_cards::{self, GenerateInput, GenerateOutcome, StudyFormat, StudySource};
use super::writing::{self, WritingAction, WritingInput, WritingOutcome, WritingScope};
use super::AiError;
use crate::db::Db;
use crate::error::UserSafeError;
use crate::search::embedding::EmbeddingRuntime;

/// Everything the AI tab needs in one read.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AiSettingsView {
    pub app_enabled: bool,
    pub workspace: AiWorkspaceSettings,
    pub key: KeyStatus,
    /// The models the person can choose from.
    pub models: Vec<ModelInfo>,
}

/// The item an action was started from.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct TargetRef {
    pub entity_type: EntityKind,
    pub entity_id: String,
}

type Gateway<'a> = State<'a, Arc<AiGateway>>;

#[tauri::command]
pub async fn get_ai_settings(
    db: State<'_, Db>,
    keys: State<'_, OpenAiKeyStore>,
    workspace_id: String,
) -> Result<AiSettingsView, UserSafeError> {
    Ok(AiSettingsView {
        app_enabled: settings::app_enabled(&db)?,
        workspace: settings::get_workspace(&db, &workspace_id)?,
        key: keys.status()?,
        models: models::MODELS.to_vec(),
    })
}

#[tauri::command]
pub async fn set_ai_app_enabled(db: State<'_, Db>, enabled: bool) -> Result<(), UserSafeError> {
    Ok(settings::set_app_enabled(&db, enabled)?)
}

#[tauri::command]
pub async fn set_workspace_ai_settings(
    db: State<'_, Db>,
    workspace_id: String,
    patch: WorkspaceAiPatch,
) -> Result<AiWorkspaceSettings, UserSafeError> {
    Ok(settings::update_workspace(&db, &workspace_id, &patch)?)
}

#[tauri::command]
pub async fn save_openai_key(
    keys: State<'_, OpenAiKeyStore>,
    key: String,
) -> Result<KeyStatus, UserSafeError> {
    keys.save(&key)?;
    Ok(keys.status()?)
}

#[tauri::command]
pub async fn delete_openai_key(
    keys: State<'_, OpenAiKeyStore>,
) -> Result<KeyStatus, UserSafeError> {
    keys.delete()?;
    Ok(keys.status()?)
}

/// Sends only the key (to list OpenAI's models), never any content.
#[tauri::command]
pub async fn test_openai_key(gateway: Gateway<'_>) -> Result<(), UserSafeError> {
    Ok(gateway.test_key().await?)
}

#[tauri::command]
pub async fn set_ai_exclusion(
    db: State<'_, Db>,
    workspace_id: String,
    entity_type: EntityKind,
    entity_id: String,
    flagged: bool,
) -> Result<ExclusionState, UserSafeError> {
    Ok(exclusion::set_flag(
        &db,
        &workspace_id,
        entity_type,
        &entity_id,
        flagged,
    )?)
}

#[tauri::command]
pub async fn list_ai_exclusions(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<Vec<ExclusionEntry>, UserSafeError> {
    Ok(exclusion::list(&db, &workspace_id)?)
}

#[tauri::command]
pub async fn get_ai_exclusion_state(
    db: State<'_, Db>,
    entity_type: EntityKind,
    entity_id: String,
) -> Result<ExclusionState, UserSafeError> {
    Ok(exclusion::state(&db, entity_type, &entity_id)?)
}

/// A small request that shows how AI works end to end. Real features arrive in Stage C.
#[tauri::command]
pub async fn run_ai_sample(
    gateway: Gateway<'_>,
    workspace_id: String,
    words: String,
    sources: Vec<SourceRef>,
    target: Option<TargetRef>,
) -> Result<StartOutcome, UserSafeError> {
    if words.trim().is_empty() {
        return Err(AiError::Invalid("Type what you want to ask first.".to_string()).into());
    }
    Ok(gateway
        .start(AiRequest {
            collect: None,
            workspace_id,
            feature: &SAMPLE,
            target: target.map(|t| (t.entity_type, t.entity_id)),
            sources,
            words,
            chat: None,
        })
        .await?)
}

#[tauri::command]
pub async fn confirm_ai_preview(
    gateway: Gateway<'_>,
    preview_id: String,
    dont_ask_again: bool,
) -> Result<AiResult, UserSafeError> {
    Ok(gateway.confirm(&preview_id, dont_ask_again).await?)
}

#[tauri::command]
pub async fn cancel_ai_preview(
    gateway: Gateway<'_>,
    preview_id: String,
) -> Result<(), UserSafeError> {
    gateway.cancel(&preview_id);
    Ok(())
}

/// Ask a question of your own sources. Searches the local index first, then (with the person's
/// agreement, in the preview) sends the best passages and answers from them alone.
#[tauri::command]
pub async fn ask_sources(
    gateway: Gateway<'_>,
    db: State<'_, Db>,
    embedding: State<'_, Arc<EmbeddingRuntime>>,
    workspace_id: String,
    thread_id: Option<String>,
    scope: ChatScope,
    question: String,
) -> Result<ChatOutcome, UserSafeError> {
    Ok(chat::ask(
        gateway.inner(),
        &db,
        &embedding,
        AskInput {
            workspace_id,
            thread_id,
            scope,
            question,
        },
    )
    .await?)
}

/// A summary, the main claims, the methods and limitations or a glossary of one paper. A long
/// paper is read in parts: ask for part 0, then each next part, each with its own preview.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn run_reading_help(
    gateway: Gateway<'_>,
    db: State<'_, Db>,
    workspace_id: String,
    attachment_id: String,
    task: ReadingTask,
    part: u32,
    first_page: Option<u32>,
    last_page: Option<u32>,
) -> Result<ReadingOutcome, UserSafeError> {
    Ok(reading::run(
        gateway.inner(),
        &db,
        ReadingInput {
            workspace_id,
            attachment_id,
            task,
            part,
            first_page,
            last_page,
        },
    )
    .await?)
}

/// Explains a selection from the reader or the editor, with a stated amount of text around it.
#[tauri::command]
pub async fn explain_selection(
    gateway: Gateway<'_>,
    db: State<'_, Db>,
    workspace_id: String,
    source: ExplainSource,
    selection: String,
) -> Result<ReadingOutcome, UserSafeError> {
    Ok(reading::explain(
        gateway.inner(),
        &db,
        ExplainInput {
            workspace_id,
            source,
            selection,
        },
    )
    .await?)
}

/// Reads the reference list at the end of a paper into entries. Only for a paper OpenAlex has no
/// list for; the free route is `find_cited_references`.
#[tauri::command]
pub async fn extract_cited_references(
    gateway: Gateway<'_>,
    db: State<'_, Db>,
    workspace_id: String,
    attachment_id: String,
) -> Result<ReadingOutcome, UserSafeError> {
    Ok(reading::references::extract(gateway.inner(), &db, &workspace_id, &attachment_id).await?)
}

/// The person approved the preview of reading help, an explanation or a reference list.
#[tauri::command]
pub async fn confirm_reading_help(
    gateway: Gateway<'_>,
    db: State<'_, Db>,
    preview_id: String,
    dont_ask_again: bool,
) -> Result<ReadingOutcome, UserSafeError> {
    Ok(reading::confirm(gateway.inner(), &db, &preview_id, dont_ask_again).await?)
}

/// The person approved the preview of a question.
#[tauri::command]
pub async fn confirm_ai_chat(
    gateway: Gateway<'_>,
    db: State<'_, Db>,
    preview_id: String,
    dont_ask_again: bool,
) -> Result<ChatOutcome, UserSafeError> {
    Ok(chat::confirm(gateway.inner(), &db, &preview_id, dont_ask_again).await?)
}

#[tauri::command]
pub async fn list_ai_threads(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<Vec<ThreadSummary>, UserSafeError> {
    Ok(chat::history::list_threads(&db, &workspace_id)?)
}

#[tauri::command]
pub async fn get_ai_thread(
    db: State<'_, Db>,
    thread_id: String,
) -> Result<ChatThread, UserSafeError> {
    Ok(chat::history::get_thread(&db, &thread_id)?)
}

#[tauri::command]
pub async fn rename_ai_thread(
    db: State<'_, Db>,
    thread_id: String,
    title: String,
) -> Result<ThreadSummary, UserSafeError> {
    Ok(chat::history::rename_thread(&db, &thread_id, &title)?)
}

#[tauri::command]
pub async fn delete_ai_thread(db: State<'_, Db>, thread_id: String) -> Result<(), UserSafeError> {
    Ok(chat::history::delete_thread(&db, &thread_id)?)
}

/// Deletes every conversation in the workspace and says how many there were.
#[tauri::command]
pub async fn delete_all_ai_threads(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<u32, UserSafeError> {
    let count = chat::history::delete_all_threads(&db, &workspace_id)?;
    Ok(u32::try_from(count).unwrap_or(u32::MAX))
}

/// The conversations that used something now marked No AI.
#[tauri::command]
pub async fn list_flagged_ai_threads(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<Vec<ThreadSummary>, UserSafeError> {
    Ok(chat::history::flagged_threads(&db, &workspace_id)?)
}

/// Deletes the conversations that used something now marked No AI.
#[tauri::command]
pub async fn delete_flagged_ai_threads(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<u32, UserSafeError> {
    let count = chat::history::delete_flagged_threads(&db, &workspace_id)?;
    Ok(u32::try_from(count).unwrap_or(u32::MAX))
}

// ---- writing help (prompt 6.7) -----------------------------------------------------------------

/// Rewrites, shortens, changes the tone of, outlines or translates words from a page, as a
/// suggestion. Nothing is applied: the person accepts it or discards it.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn run_writing_action(
    gateway: Gateway<'_>,
    db: State<'_, Db>,
    workspace_id: String,
    page_id: String,
    action: WritingAction,
    option: Option<String>,
    scope: WritingScope,
    text: String,
    placeholders: Vec<String>,
) -> Result<WritingOutcome, UserSafeError> {
    Ok(writing::run(
        gateway.inner(),
        &db,
        WritingInput {
            workspace_id,
            page_id,
            action,
            option,
            scope,
            text,
            placeholders,
        },
    )
    .await?)
}

/// The person approved the preview of a writing action: sends exactly what it showed.
#[tauri::command]
pub async fn confirm_writing_action(
    gateway: Gateway<'_>,
    preview_id: String,
    dont_ask_again: bool,
) -> Result<WritingOutcome, UserSafeError> {
    Ok(writing::confirm(gateway.inner(), &preview_id, dont_ask_again).await?)
}

// ---- study cards (prompt 6.7) -------------------------------------------------------------------

/// Asks the AI for flashcards or quiz questions from chosen highlights or a paper's pages. They are
/// saved as drafts the person checks before studying.
#[tauri::command]
pub async fn generate_study_cards(
    gateway: Gateway<'_>,
    db: State<'_, Db>,
    workspace_id: String,
    deck_id: String,
    source: StudySource,
    format: StudyFormat,
    count: u32,
) -> Result<GenerateOutcome, UserSafeError> {
    Ok(study_cards::generate(
        gateway.inner(),
        &db,
        GenerateInput {
            workspace_id,
            deck_id,
            source,
            format,
            count,
        },
    )
    .await?)
}

/// The person approved the preview of a card generation: sends exactly what it showed.
#[tauri::command]
pub async fn confirm_study_generation(
    gateway: Gateway<'_>,
    db: State<'_, Db>,
    preview_id: String,
    dont_ask_again: bool,
) -> Result<GenerateOutcome, UserSafeError> {
    Ok(study_cards::confirm(gateway.inner(), &db, &preview_id, dont_ask_again).await?)
}

// ---- literature-review matrix (prompt 6.6) -----------------------------------------------------

/// Plans a fill of matrix columns and either asks the person to approve one preview for the whole
/// batch or, when the workspace chose "Don't ask again", starts the background job.
#[tauri::command]
pub async fn plan_matrix_fill(
    gateway: Gateway<'_>,
    db: State<'_, Db>,
    workspace_id: String,
    database_id: String,
    property_ids: Vec<String>,
    row_ids: Option<Vec<String>>,
    replace: Vec<matrix::CellRef>,
) -> Result<matrix::FillOutcome, UserSafeError> {
    Ok(matrix::start(
        gateway.inner(),
        &db,
        matrix::FillInput {
            workspace_id,
            database_id,
            property_ids,
            row_ids,
            replace,
        },
    )
    .await?)
}

/// What a fill would do, worked out on this computer with nothing sent. The person looks at it,
/// chooses any "Replace", and only then asks for the fill.
#[tauri::command]
pub async fn preview_matrix_plan(
    db: State<'_, Db>,
    workspace_id: String,
    database_id: String,
    property_ids: Vec<String>,
    row_ids: Option<Vec<String>>,
    replace: Vec<matrix::CellRef>,
) -> Result<matrix::FillPlan, UserSafeError> {
    let planned = matrix::plan(
        &db,
        &matrix::FillInput {
            workspace_id,
            database_id,
            property_ids,
            row_ids,
            replace,
        },
    )?;
    Ok(planned.plan)
}

/// The person approved the batch preview. Starts the job and returns its id.
#[tauri::command]
pub async fn confirm_matrix_fill(
    gateway: Gateway<'_>,
    db: State<'_, Db>,
    preview_id: String,
    dont_ask_again: bool,
) -> Result<String, UserSafeError> {
    Ok(matrix::confirm(
        gateway.inner(),
        &db,
        &preview_id,
        dont_ask_again,
    )?)
}

/// How a fill is going, row by row. Cancelling uses the background-job commands.
#[tauri::command]
pub async fn get_matrix_fill_status(
    db: State<'_, Db>,
    job_id: String,
) -> Result<matrix::FillStatus, UserSafeError> {
    Ok(matrix::status(&db, &job_id)?)
}

/// Where each AI-filled cell of a database came from.
#[tauri::command]
pub async fn list_cell_provenance(
    db: State<'_, Db>,
    database_id: String,
) -> Result<Vec<matrix::provenance::CellProvenance>, UserSafeError> {
    Ok(matrix::provenance::list(&db, &database_id)?)
}

/// Confirms a cell, or takes the confirmation back (the same call undoes it).
#[tauri::command]
pub async fn set_cell_provenance_state(
    db: State<'_, Db>,
    id: String,
    state: matrix::provenance::ProvenanceState,
) -> Result<matrix::provenance::CellProvenance, UserSafeError> {
    Ok(matrix::provenance::set_state(&db, &id, state)?)
}

/// Confirms every AI-filled cell of a row that still holds the AI's value.
#[tauri::command]
pub async fn confirm_row_provenance(
    db: State<'_, Db>,
    row_id: String,
) -> Result<Vec<matrix::provenance::CellProvenance>, UserSafeError> {
    Ok(matrix::provenance::confirm_row(&db, &row_id)?)
}

/// Takes an AI fill back: the cell returns to what it held before.
#[tauri::command]
pub async fn undo_ai_fill(
    db: State<'_, Db>,
    id: String,
) -> Result<Option<serde_json::Value>, UserSafeError> {
    Ok(matrix::provenance::undo_fill(&db, &id)?)
}

// ---- find and collect (prompt 6.8) -------------------------------------------------------------

/// Starts a find-and-collect run: the AI plans searches of OpenAlex and proposes papers in a table.
/// Either the person must approve one preview for the whole run or, when the workspace chose
/// "Don't ask again", the run starts as a background job. Nothing is added to the library.
#[tauri::command]
pub async fn start_collect_run(
    gateway: Gateway<'_>,
    db: State<'_, Db>,
    workspace_id: String,
    prompt: String,
    seed_reference_ids: Vec<String>,
) -> Result<collect::CollectOutcome, UserSafeError> {
    Ok(collect::start(
        gateway.inner(),
        &db,
        collect::StartInput {
            workspace_id,
            prompt,
            seed_reference_ids,
        },
    )
    .await?)
}

/// The person approved the run's preview. Starts the background job.
#[tauri::command]
pub async fn confirm_collect_run(
    gateway: Gateway<'_>,
    db: State<'_, Db>,
    preview_id: String,
    dont_ask_again: bool,
) -> Result<collect::CollectStarted, UserSafeError> {
    Ok(collect::confirm(
        gateway.inner(),
        &db,
        &preview_id,
        dont_ask_again,
    )?)
}

/// How a run is going. Cancelling uses the background-job commands.
#[tauri::command]
pub async fn get_collect_status(
    db: State<'_, Db>,
    run_id: String,
) -> Result<collect::CollectStatus, UserSafeError> {
    Ok(collect::status(&db, &run_id)?)
}

/// The runs of a workspace, newest first.
#[tauri::command]
pub async fn list_collect_runs(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<Vec<collect::CollectStatus>, UserSafeError> {
    Ok(collect::list(&db, &workspace_id)?)
}
