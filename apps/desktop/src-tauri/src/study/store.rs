// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Decks, cards and reviews on this computer. Nothing here needs a key, an account or the network.

use chrono::{DateTime, SecondsFormat, Utc};
use rusqlite::{params, Connection, OptionalExtension};

use super::scheduler::{self, Grade, Schedule};
use super::types::{CardKind, CardState, DeckSource, DueCards, ReviewResult, StudyCard, StudyDeck};
use crate::db::databases::NODE_ID;
use crate::db::Db;
use crate::error::AppError;
use crate::models::{generate_hlc, generate_uuidv7, now_rfc3339};

pub const NAME_MAX: usize = 100;
pub const FRONT_MAX: usize = 1_000;
pub const BACK_MAX: usize = 4_000;

fn invalid(message: &str) -> AppError {
    AppError::Validation(message.to_string())
}

fn clean(text: &str, max: usize, what: &str) -> Result<String, AppError> {
    let text = text.trim();
    if text.is_empty() {
        return Err(AppError::Validation(format!("The {what} cannot be empty.")));
    }
    if text.chars().count() > max {
        return Err(AppError::Validation(format!(
            "The {what} is too long. Keep it under {max} characters."
        )));
    }
    Ok(text.to_string())
}

fn stamp(at: DateTime<Utc>) -> String {
    at.to_rfc3339_opts(SecondsFormat::Millis, true)
}

// ---- decks --------------------------------------------------------------------------------------

fn deck_counts(
    conn: &Connection,
    deck_id: &str,
    due_before: &str,
) -> Result<(i64, i64, i64), AppError> {
    Ok(conn.query_row(
        "SELECT \
           COALESCE(SUM(CASE WHEN c.state = 'active' THEN 1 ELSE 0 END), 0), \
           COALESCE(SUM(CASE WHEN c.state = 'active' AND (r.id IS NULL OR r.due_at <= ?2) THEN 1 ELSE 0 END), 0), \
           COALESCE(SUM(CASE WHEN c.state = 'draft' THEN 1 ELSE 0 END), 0) \
         FROM study_card c \
         LEFT JOIN study_review r ON r.id = (SELECT id FROM study_review \
              WHERE card_id = c.id AND deleted_at IS NULL ORDER BY reviewed_at DESC, id DESC LIMIT 1) \
         WHERE c.deck_id = ?1 AND c.deleted_at IS NULL",
        params![deck_id, due_before],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
    )?)
}

fn deck_row(conn: &Connection, id: &str, due_before: &str) -> Result<Option<StudyDeck>, AppError> {
    let base = conn
        .query_row(
            "SELECT id, workspace_id, name, source_type, source_id, created_at FROM study_deck \
             WHERE id = ?1 AND deleted_at IS NULL",
            params![id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, Option<String>>(4)?,
                    r.get::<_, String>(5)?,
                ))
            },
        )
        .optional()?;
    let Some((id, workspace_id, name, source_type, source_id, created_at)) = base else {
        return Ok(None);
    };
    let (card_count, due_count, draft_count) = deck_counts(conn, &id, due_before)?;
    Ok(Some(StudyDeck {
        id,
        workspace_id,
        name,
        source_type: DeckSource::parse(&source_type),
        source_id,
        created_at,
        card_count,
        due_count,
        draft_count,
    }))
}

pub fn create_deck(
    db: &Db,
    workspace_id: &str,
    name: &str,
    source: DeckSource,
    source_id: Option<&str>,
    now: DateTime<Utc>,
) -> Result<StudyDeck, AppError> {
    let name = clean(name, NAME_MAX, "deck name")?;
    let id = generate_uuidv7();
    db.with_writer(|conn| {
        insert_deck(conn, &id, workspace_id, &name, source, source_id)?;
        deck_row(conn, &id, &stamp(now))?.ok_or(AppError::Internal("deck missing".to_string()))
    })
}

fn insert_deck(
    conn: &Connection,
    id: &str,
    workspace_id: &str,
    name: &str,
    source: DeckSource,
    source_id: Option<&str>,
) -> Result<(), AppError> {
    let at = now_rfc3339();
    conn.execute(
        "INSERT INTO study_deck (id, workspace_id, name, source_type, source_id, created_at, updated_at, hlc) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6, ?7)",
        params![
            id,
            workspace_id,
            name,
            source.as_str(),
            source_id,
            at,
            generate_hlc(NODE_ID)
        ],
    )?;
    Ok(())
}

pub fn list_decks(
    db: &Db,
    workspace_id: &str,
    due_before: DateTime<Utc>,
) -> Result<Vec<StudyDeck>, AppError> {
    let cutoff = stamp(due_before);
    db.with_reader(|conn| {
        let mut statement = conn.prepare(
            "SELECT id FROM study_deck WHERE workspace_id = ?1 AND deleted_at IS NULL \
             ORDER BY created_at, id",
        )?;
        let ids = statement
            .query_map(params![workspace_id], |r| r.get::<_, String>(0))?
            .collect::<Result<Vec<_>, _>>()?;
        let mut decks = Vec::with_capacity(ids.len());
        for id in ids {
            if let Some(deck) = deck_row(conn, &id, &cutoff)? {
                decks.push(deck);
            }
        }
        Ok(decks)
    })
}

pub fn rename_deck(db: &Db, id: &str, name: &str) -> Result<(), AppError> {
    let name = clean(name, NAME_MAX, "deck name")?;
    db.with_writer(|conn| {
        let changed = conn.execute(
            "UPDATE study_deck SET name = ?1, updated_at = ?2, hlc = ?3 WHERE id = ?4 AND deleted_at IS NULL",
            params![name, now_rfc3339(), generate_hlc(NODE_ID), id],
        )?;
        if changed == 0 {
            return Err(AppError::NotFound {
                entity: "study deck",
                id: id.to_string(),
            });
        }
        Ok(())
    })
}

/// Deleting a deck deletes its cards; the screen asks first. They are marked deleted, not erased.
pub fn delete_deck(db: &Db, id: &str) -> Result<(), AppError> {
    db.with_writer(|conn| {
        let at = now_rfc3339();
        let changed = conn.execute(
            "UPDATE study_deck SET deleted_at = ?1, updated_at = ?1, hlc = ?2 WHERE id = ?3 AND deleted_at IS NULL",
            params![at, generate_hlc(NODE_ID), id],
        )?;
        if changed == 0 {
            return Err(AppError::NotFound {
                entity: "study deck",
                id: id.to_string(),
            });
        }
        conn.execute(
            "UPDATE study_card SET deleted_at = ?1, updated_at = ?1, hlc = ?2 WHERE deck_id = ?3 AND deleted_at IS NULL",
            params![at, generate_hlc(NODE_ID), id],
        )?;
        Ok(())
    })
}

// ---- cards --------------------------------------------------------------------------------------

const CARD_SELECT: &str = "SELECT c.id, c.workspace_id, c.deck_id, c.front, c.back, c.kind, \
     c.choices_json, c.annotation_id, c.reference_id, c.page_number, c.ai_generated, c.state, \
     c.model, c.created_at, r.due_at, r.interval_days, \
     (SELECT count(*) FROM study_review x WHERE x.card_id = c.id AND x.deleted_at IS NULL) \
     FROM study_card c \
     LEFT JOIN study_review r ON r.id = (SELECT id FROM study_review \
          WHERE card_id = c.id AND deleted_at IS NULL ORDER BY reviewed_at DESC, id DESC LIMIT 1)";

fn card_from_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<StudyCard> {
    let choices: Option<String> = r.get(6)?;
    Ok(StudyCard {
        id: r.get(0)?,
        workspace_id: r.get(1)?,
        deck_id: r.get(2)?,
        front: r.get(3)?,
        back: r.get(4)?,
        kind: CardKind::parse(&r.get::<_, String>(5)?),
        choices: choices
            .and_then(|json| serde_json::from_str(&json).ok())
            .unwrap_or_default(),
        annotation_id: r.get(7)?,
        reference_id: r.get(8)?,
        page_number: r.get(9)?,
        ai_generated: r.get::<_, i64>(10)? != 0,
        state: CardState::parse(&r.get::<_, String>(11)?),
        model: r.get(12)?,
        created_at: r.get(13)?,
        due_at: r.get(14)?,
        interval_days: r.get(15)?,
        review_count: r.get(16)?,
    })
}

pub fn card(conn: &Connection, id: &str) -> Result<Option<StudyCard>, AppError> {
    Ok(conn
        .query_row(
            &format!("{CARD_SELECT} WHERE c.id = ?1 AND c.deleted_at IS NULL"),
            params![id],
            card_from_row,
        )
        .optional()?)
}

/// A card to add. AI cards are drafts and say which model wrote them.
pub struct NewCard<'a> {
    pub workspace_id: &'a str,
    pub deck_id: &'a str,
    pub front: &'a str,
    pub back: &'a str,
    pub kind: CardKind,
    pub choices: &'a [String],
    pub annotation_id: Option<&'a str>,
    pub reference_id: Option<&'a str>,
    pub page_number: Option<i64>,
    pub ai_generated: bool,
    pub state: CardState,
    pub model: Option<&'a str>,
}

pub fn insert_card(conn: &Connection, new: &NewCard<'_>) -> Result<String, AppError> {
    let id = generate_uuidv7();
    let at = now_rfc3339();
    let choices = if new.choices.is_empty() {
        None
    } else {
        Some(serde_json::to_string(new.choices).map_err(|e| AppError::Internal(e.to_string()))?)
    };
    conn.execute(
        "INSERT INTO study_card (id, workspace_id, deck_id, front, back, annotation_id, reference_id, \
         page_number, ai_generated, state, kind, choices_json, model, created_at, updated_at, hlc) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?14, ?15)",
        params![
            id,
            new.workspace_id,
            new.deck_id,
            new.front,
            new.back,
            new.annotation_id,
            new.reference_id,
            new.page_number,
            i64::from(new.ai_generated),
            new.state.as_str(),
            new.kind.as_str(),
            choices,
            new.model,
            at,
            generate_hlc(NODE_ID)
        ],
    )?;
    Ok(id)
}

fn deck_workspace(conn: &Connection, deck_id: &str) -> Result<String, AppError> {
    conn.query_row(
        "SELECT workspace_id FROM study_deck WHERE id = ?1 AND deleted_at IS NULL",
        params![deck_id],
        |r| r.get(0),
    )
    .optional()?
    .ok_or(AppError::NotFound {
        entity: "study deck",
        id: deck_id.to_string(),
    })
}

/// A card the person writes. It is theirs and active at once.
pub fn create_card(
    db: &Db,
    workspace_id: &str,
    deck_id: &str,
    front: &str,
    back: &str,
) -> Result<StudyCard, AppError> {
    let front = clean(front, FRONT_MAX, "question")?;
    let back = clean(back, BACK_MAX, "answer")?;
    db.with_writer(|conn| {
        if deck_workspace(conn, deck_id)? != workspace_id {
            return Err(invalid("That deck is not in this workspace."));
        }
        let id = insert_card(
            conn,
            &NewCard {
                workspace_id,
                deck_id,
                front: &front,
                back: &back,
                kind: CardKind::Flashcard,
                choices: &[],
                annotation_id: None,
                reference_id: None,
                page_number: None,
                ai_generated: false,
                state: CardState::Active,
                model: None,
            },
        )?;
        card(conn, &id)?.ok_or(AppError::Internal("card missing".to_string()))
    })
}

/// "Make a card" from a highlight: the person writes the question and the highlight's own words are
/// the answer. Without a deck chosen, the card goes in a deck for the paper, made when needed.
pub fn card_from_highlight(
    db: &Db,
    workspace_id: &str,
    annotation_id: &str,
    front: &str,
    deck_id: Option<&str>,
) -> Result<StudyCard, AppError> {
    let front = clean(front, FRONT_MAX, "question")?;
    db.with_writer(|conn| {
        let found = conn
            .query_row(
                "SELECT a.text, a.page_number, t.reference_id, r.title \
                 FROM annotation a \
                 JOIN attachment t ON t.id = a.attachment_id \
                 LEFT JOIN reference r ON r.id = t.reference_id AND r.deleted_at IS NULL \
                 WHERE a.id = ?1 AND a.workspace_id = ?2 AND a.deleted_at IS NULL",
                params![annotation_id, workspace_id],
                |r| {
                    Ok((
                        r.get::<_, Option<String>>(0)?,
                        r.get::<_, i64>(1)?,
                        r.get::<_, Option<String>>(2)?,
                        r.get::<_, Option<String>>(3)?,
                    ))
                },
            )
            .optional()?;
        let Some((text, page, reference_id, title)) = found else {
            return Err(AppError::NotFound {
                entity: "highlight",
                id: annotation_id.to_string(),
            });
        };
        let words: String = text
            .as_deref()
            .unwrap_or("")
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");
        if words.is_empty() {
            return Err(invalid(
                "This highlight has no text to use as the answer. Choose a highlight with text.",
            ));
        }
        let back = clean(&words, BACK_MAX, "answer")?;

        let deck = match deck_id {
            Some(id) => {
                if deck_workspace(conn, id)? != workspace_id {
                    return Err(invalid("That deck is not in this workspace."));
                }
                id.to_string()
            }
            None => deck_for_paper(
                conn,
                workspace_id,
                reference_id.as_deref(),
                title.as_deref(),
            )?,
        };
        let id = insert_card(
            conn,
            &NewCard {
                workspace_id,
                deck_id: &deck,
                front: &front,
                back: &back,
                kind: CardKind::Flashcard,
                choices: &[],
                annotation_id: Some(annotation_id),
                reference_id: reference_id.as_deref(),
                page_number: Some(page),
                ai_generated: false,
                state: CardState::Active,
                model: None,
            },
        )?;
        card(conn, &id)?.ok_or(AppError::Internal("card missing".to_string()))
    })
}

/// The deck of a paper: the one that exists, or a new one named after it.
pub fn deck_for_paper(
    conn: &Connection,
    workspace_id: &str,
    reference_id: Option<&str>,
    title: Option<&str>,
) -> Result<String, AppError> {
    if let Some(reference) = reference_id {
        let existing: Option<String> = conn
            .query_row(
                "SELECT id FROM study_deck WHERE workspace_id = ?1 AND source_type = 'reference' \
                 AND source_id = ?2 AND deleted_at IS NULL ORDER BY created_at LIMIT 1",
                params![workspace_id, reference],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(id) = existing {
            return Ok(id);
        }
    } else {
        let existing: Option<String> = conn
            .query_row(
                "SELECT id FROM study_deck WHERE workspace_id = ?1 AND source_type = 'manual' \
                 AND name = 'My cards' AND deleted_at IS NULL ORDER BY created_at LIMIT 1",
                params![workspace_id],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(id) = existing {
            return Ok(id);
        }
    }
    let name: String = match (reference_id, title) {
        (Some(_), Some(title)) if !title.trim().is_empty() => {
            title.trim().chars().take(NAME_MAX).collect()
        }
        (Some(_), _) => "Untitled paper".to_string(),
        _ => "My cards".to_string(),
    };
    let id = generate_uuidv7();
    let (source, source_id) = match reference_id {
        Some(reference) => (DeckSource::Reference, Some(reference)),
        None => (DeckSource::Manual, None),
    };
    insert_deck(conn, &id, workspace_id, &name, source, source_id)?;
    Ok(id)
}

pub fn list_cards(db: &Db, deck_id: &str) -> Result<Vec<StudyCard>, AppError> {
    db.with_reader(|conn| {
        let mut statement = conn.prepare(&format!(
            "{CARD_SELECT} WHERE c.deck_id = ?1 AND c.deleted_at IS NULL ORDER BY c.created_at, c.id"
        ))?;
        let cards = statement
            .query_map(params![deck_id], card_from_row)?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(cards)
    })
}

pub fn update_card(db: &Db, id: &str, front: &str, back: &str) -> Result<StudyCard, AppError> {
    let front = clean(front, FRONT_MAX, "question")?;
    let back = clean(back, BACK_MAX, "answer")?;
    db.with_writer(|conn| {
        let changed = conn.execute(
            "UPDATE study_card SET front = ?1, back = ?2, updated_at = ?3, hlc = ?4 \
             WHERE id = ?5 AND deleted_at IS NULL",
            params![front, back, now_rfc3339(), generate_hlc(NODE_ID), id],
        )?;
        if changed == 0 {
            return Err(AppError::NotFound {
                entity: "study card",
                id: id.to_string(),
            });
        }
        card(conn, id)?.ok_or(AppError::Internal("card missing".to_string()))
    })
}

/// Accepting a draft makes it active, and only then can it be scheduled. Suspending keeps it.
pub fn set_state(db: &Db, id: &str, state: CardState) -> Result<StudyCard, AppError> {
    db.with_writer(|conn| {
        let current = card(conn, id)?.ok_or(AppError::NotFound {
            entity: "study card",
            id: id.to_string(),
        })?;
        if state == CardState::Draft && current.state != CardState::Draft {
            return Err(invalid(
                "A card that was accepted cannot go back to a draft.",
            ));
        }
        conn.execute(
            "UPDATE study_card SET state = ?1, updated_at = ?2, hlc = ?3 WHERE id = ?4",
            params![state.as_str(), now_rfc3339(), generate_hlc(NODE_ID), id],
        )?;
        card(conn, id)?.ok_or(AppError::Internal("card missing".to_string()))
    })
}

pub fn delete_card(db: &Db, id: &str) -> Result<(), AppError> {
    db.with_writer(|conn| {
        let changed = conn.execute(
            "UPDATE study_card SET deleted_at = ?1, updated_at = ?1, hlc = ?2 \
             WHERE id = ?3 AND deleted_at IS NULL",
            params![now_rfc3339(), generate_hlc(NODE_ID), id],
        )?;
        if changed == 0 {
            return Err(AppError::NotFound {
                entity: "study card",
                id: id.to_string(),
            });
        }
        Ok(())
    })
}

// ---- reviewing ----------------------------------------------------------------------------------

/// The cards to study: active cards never reviewed, and active cards whose date has come. A draft
/// or a suspended card is never in the list. Cards already due come first, oldest date first.
pub fn due_cards(
    db: &Db,
    workspace_id: &str,
    deck_id: Option<&str>,
    due_before: DateTime<Utc>,
    limit: usize,
) -> Result<DueCards, AppError> {
    let cutoff = stamp(due_before);
    db.with_reader(|conn| {
        let mut statement = conn.prepare(&format!(
            "{CARD_SELECT} WHERE c.workspace_id = ?1 AND c.deleted_at IS NULL AND c.state = 'active' \
               AND (?2 IS NULL OR c.deck_id = ?2) AND (r.id IS NULL OR r.due_at <= ?3) \
             ORDER BY (r.id IS NULL), r.due_at, c.created_at, c.id"
        ))?;
        let all = statement
            .query_map(params![workspace_id, deck_id, cutoff], card_from_row)?
            .collect::<Result<Vec<_>, _>>()?;
        let total = i64::try_from(all.len()).unwrap_or(i64::MAX);
        Ok(DueCards {
            total,
            cards: all.into_iter().take(limit).collect(),
        })
    })
}

/// Where a card stands: its latest answer, and the run of answers that were not "again".
fn schedule_of(conn: &Connection, card_id: &str) -> Result<Schedule, AppError> {
    let latest: Option<(i64, f64)> = conn
        .query_row(
            "SELECT interval_days, ease FROM study_review WHERE card_id = ?1 AND deleted_at IS NULL \
             ORDER BY reviewed_at DESC, id DESC LIMIT 1",
            params![card_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let Some((interval_days, ease)) = latest else {
        return Ok(Schedule::NEW);
    };
    let mut statement = conn.prepare(
        "SELECT grade FROM study_review WHERE card_id = ?1 AND deleted_at IS NULL \
         ORDER BY reviewed_at DESC, id DESC",
    )?;
    let grades = statement.query_map(params![card_id], |r| r.get::<_, i64>(0))?;
    let mut repetitions = 0u32;
    for grade in grades {
        if grade? == 1 {
            break;
        }
        repetitions += 1;
    }
    Ok(Schedule {
        repetitions,
        interval_days,
        ease,
    })
}

/// Records an answer and schedules the card. `answer_given` is what the person typed or chose on a
/// quiz card; it is kept on this computer with the review.
pub fn review(
    db: &Db,
    card_id: &str,
    grade: i64,
    now: DateTime<Utc>,
    answer_given: Option<&str>,
) -> Result<ReviewResult, AppError> {
    let grade = Grade::from_number(grade).ok_or_else(|| invalid("Choose a grade from 1 to 4."))?;
    let given = answer_given
        .map(str::trim)
        .filter(|a| !a.is_empty())
        .map(|a| a.chars().take(BACK_MAX).collect::<String>());
    db.with_writer(|conn| {
        let current = card(conn, card_id)?.ok_or(AppError::NotFound {
            entity: "study card",
            id: card_id.to_string(),
        })?;
        match current.state {
            CardState::Draft => {
                return Err(invalid(
                    "This card is a draft. Check it and accept it before you study it.",
                ))
            }
            CardState::Suspended => {
                return Err(invalid("This card is suspended. Turn it back on to study it."))
            }
            CardState::Active => {}
        }
        let schedule = scheduler::next(schedule_of(conn, card_id)?, grade);
        let due = scheduler::due_at(now, schedule);
        let at = now_rfc3339();
        conn.execute(
            "INSERT INTO study_review (id, workspace_id, card_id, grade, reviewed_at, interval_days, \
             ease, due_at, answer_given, created_at, updated_at, hlc) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10, ?11)",
            params![
                generate_uuidv7(),
                current.workspace_id,
                card_id,
                grade.number(),
                stamp(now),
                schedule.interval_days,
                schedule.ease,
                stamp(due),
                given,
                at,
                generate_hlc(NODE_ID)
            ],
        )?;
        Ok(ReviewResult {
            card_id: card_id.to_string(),
            interval_days: schedule.interval_days,
            ease: schedule.ease,
            due_at: stamp(due),
        })
    })
}

/// What the person answered on a quiz card, newest first. Kept on this computer.
pub fn answers_given(db: &Db, card_id: &str) -> Result<Vec<(String, i64, String)>, AppError> {
    db.with_reader(|conn| {
        let mut statement = conn.prepare(
            "SELECT reviewed_at, grade, answer_given FROM study_review \
             WHERE card_id = ?1 AND deleted_at IS NULL AND answer_given IS NOT NULL \
             ORDER BY reviewed_at DESC, id DESC",
        )?;
        let rows = statement
            .query_map(params![card_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    })
}
