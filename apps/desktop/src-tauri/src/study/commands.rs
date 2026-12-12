// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! IPC for study. Everything here works offline, with no account and no AI key.

use chrono::{DateTime, Utc};
use tauri::State;

use super::store;
use super::types::{CardState, DeckSource, DueCards, ReviewResult, StudyCard, StudyDeck};
use crate::db::Db;
use crate::error::{AppError, UserSafeError};

/// The cards due by a time the screen chooses (the end of the person's day), so "today" is the
/// person's today and not the server's.
fn when(text: &str) -> Result<DateTime<Utc>, AppError> {
    DateTime::parse_from_rfc3339(text)
        .map(|t| t.with_timezone(&Utc))
        .map_err(|_| AppError::Validation("That date could not be read.".to_string()))
}

#[tauri::command]
pub fn create_study_deck(
    db: State<'_, Db>,
    workspace_id: String,
    name: String,
) -> Result<StudyDeck, UserSafeError> {
    Ok(store::create_deck(
        &db,
        &workspace_id,
        &name,
        DeckSource::Manual,
        None,
        Utc::now(),
    )?)
}

#[tauri::command]
pub fn list_study_decks(
    db: State<'_, Db>,
    workspace_id: String,
    due_before: String,
) -> Result<Vec<StudyDeck>, UserSafeError> {
    Ok(store::list_decks(&db, &workspace_id, when(&due_before)?)?)
}

#[tauri::command]
pub fn rename_study_deck(
    db: State<'_, Db>,
    deck_id: String,
    name: String,
) -> Result<(), UserSafeError> {
    Ok(store::rename_deck(&db, &deck_id, &name)?)
}

#[tauri::command]
pub fn delete_study_deck(db: State<'_, Db>, deck_id: String) -> Result<(), UserSafeError> {
    Ok(store::delete_deck(&db, &deck_id)?)
}

#[tauri::command]
pub fn create_study_card(
    db: State<'_, Db>,
    workspace_id: String,
    deck_id: String,
    front: String,
    back: String,
) -> Result<StudyCard, UserSafeError> {
    Ok(store::create_card(
        &db,
        &workspace_id,
        &deck_id,
        &front,
        &back,
    )?)
}

#[tauri::command]
pub fn make_card_from_highlight(
    db: State<'_, Db>,
    workspace_id: String,
    annotation_id: String,
    front: String,
    deck_id: Option<String>,
) -> Result<StudyCard, UserSafeError> {
    Ok(store::card_from_highlight(
        &db,
        &workspace_id,
        &annotation_id,
        &front,
        deck_id.as_deref(),
    )?)
}

#[tauri::command]
pub fn list_study_cards(
    db: State<'_, Db>,
    deck_id: String,
) -> Result<Vec<StudyCard>, UserSafeError> {
    Ok(store::list_cards(&db, &deck_id)?)
}

#[tauri::command]
pub fn update_study_card(
    db: State<'_, Db>,
    card_id: String,
    front: String,
    back: String,
) -> Result<StudyCard, UserSafeError> {
    Ok(store::update_card(&db, &card_id, &front, &back)?)
}

#[tauri::command]
pub fn set_study_card_state(
    db: State<'_, Db>,
    card_id: String,
    state: CardState,
) -> Result<StudyCard, UserSafeError> {
    Ok(store::set_state(&db, &card_id, state)?)
}

#[tauri::command]
pub fn delete_study_card(db: State<'_, Db>, card_id: String) -> Result<(), UserSafeError> {
    Ok(store::delete_card(&db, &card_id)?)
}

#[tauri::command]
pub fn list_due_study_cards(
    db: State<'_, Db>,
    workspace_id: String,
    due_before: String,
    deck_id: Option<String>,
) -> Result<DueCards, UserSafeError> {
    Ok(store::due_cards(
        &db,
        &workspace_id,
        deck_id.as_deref(),
        when(&due_before)?,
        200,
    )?)
}

#[tauri::command]
pub fn review_study_card(
    db: State<'_, Db>,
    card_id: String,
    grade: i64,
    answer_given: Option<String>,
) -> Result<ReviewResult, UserSafeError> {
    Ok(store::review(
        &db,
        &card_id,
        grade,
        Utc::now(),
        answer_given.as_deref(),
    )?)
}
