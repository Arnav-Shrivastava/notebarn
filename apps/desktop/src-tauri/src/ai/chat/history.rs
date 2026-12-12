// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The conversations, kept in the local database and nowhere else.
//!
//! Nothing here sends anything. A follow-up question resends earlier turns, but only as part of a
//! request the person approved and only the turns [`earlier_turns`] returns: a turn whose passages came from something
//! marked "No AI" afterwards stays in the history and is never sent again.

use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

use super::answer::Declined;
use super::types::{
    ChatClaim, ChatMessage, ChatPassage, ChatScope, ChatThread, MessageRole, ScopeType,
    ThreadSummary,
};
use crate::ai::retrieval::passage_cover;
use crate::ai::sources::item_title;
use crate::db::databases::NODE_ID;
use crate::db::Db;
use crate::error::AppError;
use crate::models::{generate_hlc, generate_uuidv7, now_rfc3339};
use crate::search::embedding::sources::SourceKind;

/// The longest a conversation's title is, in characters.
const TITLE_CHARS: usize = 60;
/// The most earlier turns a follow-up question resends.
const MOST_EARLIER_TURNS: usize = 4;

/// One earlier question and its answer, as a follow-up resends them.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Turn {
    /// The answer's id, so the preview and the log can name the turn without its words.
    pub answer_id: String,
    pub question: String,
    pub answer: String,
}

/// A passage to keep with an answer.
pub struct StoredPassage<'a> {
    pub source_type: &'a str,
    pub source_id: &'a str,
    pub reference_id: Option<&'a str>,
    pub attachment_id: Option<&'a str>,
    pub page_number: Option<i64>,
    pub char_start: usize,
    pub char_end: usize,
    pub quote: &'a str,
    pub score: f64,
    pub sent: bool,
}

/// What to keep of one question and its answer.
pub struct Exchange<'a> {
    pub workspace_id: &'a str,
    pub thread_id: Option<&'a str>,
    pub scope: &'a ChatScope,
    pub question: &'a str,
    pub passages: Vec<StoredPassage<'a>>,
    /// Each claim's words and the passages it cites, as positions in `passages`.
    pub claims: Vec<(String, Vec<usize>)>,
    pub declined: Option<Declined>,
    pub dropped: u32,
    /// Filled only when a request was sent.
    pub sent_with: Option<SentWith>,
}

pub struct SentWith {
    pub model: String,
    pub input_tokens: u64,
    pub output_tokens: u64,
}

/// Saves a question and its answer, starting a conversation when there is none.
pub fn store(
    db: &Db,
    exchange: Exchange<'_>,
) -> Result<(ThreadSummary, ChatMessage, ChatMessage), AppError> {
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let now = now_rfc3339();
        let thread_id = match exchange.thread_id {
            Some(id) => {
                let found: Option<String> = tx
                    .query_row(
                        "SELECT id FROM ai_thread WHERE id = ?1 AND workspace_id = ?2",
                        params![id, exchange.workspace_id],
                        |r| r.get(0),
                    )
                    .optional()?;
                found.ok_or_else(|| AppError::NotFound {
                    entity: "conversation",
                    id: id.to_string(),
                })?
            }
            None => {
                let id = generate_uuidv7();
                tx.execute(
                    "INSERT INTO ai_thread (id, workspace_id, scope_type, scope_id, title, created_at, updated_at, hlc) \
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6, ?7)",
                    params![
                        id,
                        exchange.workspace_id,
                        exchange.scope.scope_type.as_str(),
                        exchange.scope.scope_id,
                        title_from(exchange.question),
                        now,
                        generate_hlc(NODE_ID)
                    ],
                )?;
                id
            }
        };

        let question_id = generate_uuidv7();
        insert_message(
            &tx,
            exchange.workspace_id,
            &thread_id,
            &question_id,
            "user",
            &json!({ "text": exchange.question }),
            None,
            &now,
        )?;

        let answer_id = generate_uuidv7();
        let sent_with = exchange.sent_with.as_ref();
        insert_message(
            &tx,
            exchange.workspace_id,
            &thread_id,
            &answer_id,
            "assistant",
            &Value::Null,
            sent_with,
            &now,
        )?;
        let mut row_ids = Vec::new();
        for passage in &exchange.passages {
            let id = generate_uuidv7();
            tx.execute(
                "INSERT INTO ai_message_source (id, workspace_id, message_id, source_type, source_id, reference_id, \
                 attachment_id, page_number, char_start, char_end, quote, score, sent, created_at, updated_at, hlc) \
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?14, ?15)",
                params![
                    id,
                    exchange.workspace_id,
                    answer_id,
                    passage.source_type,
                    passage.source_id,
                    passage.reference_id,
                    passage.attachment_id,
                    passage.page_number,
                    i64::try_from(passage.char_start).unwrap_or(i64::MAX),
                    i64::try_from(passage.char_end).unwrap_or(i64::MAX),
                    passage.quote,
                    passage.score,
                    i64::from(passage.sent),
                    now,
                    generate_hlc(NODE_ID)
                ],
            )?;
            row_ids.push(id);
        }
        let claims: Vec<Value> = exchange
            .claims
            .iter()
            .map(|(text, cited)| {
                json!({
                    "text": text,
                    "passageIds": cited.iter().filter_map(|i| row_ids.get(*i)).collect::<Vec<_>>(),
                })
            })
            .collect();
        let content = json!({
            "claims": claims,
            "declined": exchange.declined,
            "dropped": exchange.dropped,
        });
        tx.execute(
            "UPDATE ai_message SET content_json = ?1 WHERE id = ?2",
            params![content.to_string(), answer_id],
        )?;
        tx.execute(
            "UPDATE ai_thread SET updated_at = ?1, hlc = ?2 WHERE id = ?3",
            params![now, generate_hlc(NODE_ID), thread_id],
        )?;
        tx.commit()?;

        let summary = read_thread_summary(conn, &thread_id)?;
        let question = read_message(conn, &question_id)?;
        let answer = read_message(conn, &answer_id)?;
        Ok((summary, question, answer))
    })
}

#[allow(clippy::too_many_arguments)]
fn insert_message(
    conn: &Connection,
    workspace_id: &str,
    thread_id: &str,
    id: &str,
    role: &str,
    content: &Value,
    sent_with: Option<&SentWith>,
    now: &str,
) -> Result<(), AppError> {
    conn.execute(
        "INSERT INTO ai_message (id, workspace_id, thread_id, role, content_json, model, input_tokens, \
         output_tokens, created_at, updated_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9, ?10)",
        params![
            id,
            workspace_id,
            thread_id,
            role,
            content.to_string(),
            sent_with.map(|s| s.model.as_str()),
            sent_with.map(|s| i64::try_from(s.input_tokens).unwrap_or(i64::MAX)),
            sent_with.map(|s| i64::try_from(s.output_tokens).unwrap_or(i64::MAX)),
            now,
            generate_hlc(NODE_ID)
        ],
    )?;
    Ok(())
}

fn title_from(question: &str) -> String {
    let one_line: String = question.split_whitespace().collect::<Vec<_>>().join(" ");
    one_line.chars().take(TITLE_CHARS).collect()
}

// ---- reading ---------------------------------------------------------------------------------

pub fn list_threads(db: &Db, workspace_id: &str) -> Result<Vec<ThreadSummary>, AppError> {
    db.with_reader(|conn| {
        let mut statement = conn.prepare(
            "SELECT id FROM ai_thread WHERE workspace_id = ?1 ORDER BY updated_at DESC, rowid DESC",
        )?;
        let ids: Vec<String> = statement
            .query_map(params![workspace_id], |r| r.get(0))?
            .collect::<Result<_, _>>()?;
        ids.iter().map(|id| read_thread_summary(conn, id)).collect()
    })
}

pub fn get_thread(db: &Db, thread_id: &str) -> Result<ChatThread, AppError> {
    db.with_reader(|conn| {
        let summary = read_thread_summary(conn, thread_id)?;
        let mut statement =
            conn.prepare("SELECT id FROM ai_message WHERE thread_id = ?1 ORDER BY rowid")?;
        let ids: Vec<String> = statement
            .query_map(params![thread_id], |r| r.get(0))?
            .collect::<Result<_, _>>()?;
        let messages = ids
            .iter()
            .map(|id| read_message(conn, id))
            .collect::<Result<_, _>>()?;
        Ok(ChatThread { summary, messages })
    })
}

/// The scope and workspace of a conversation, for a follow-up question.
pub fn thread_scope(db: &Db, thread_id: &str) -> Result<ThreadSummary, AppError> {
    db.with_reader(|conn| read_thread_summary(conn, thread_id))
}

fn read_thread_summary(conn: &Connection, id: &str) -> Result<ThreadSummary, AppError> {
    conn.query_row(
        "SELECT scope_type, scope_id, title, created_at, updated_at FROM ai_thread WHERE id = ?1",
        params![id],
        |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, Option<String>>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
            ))
        },
    )
    .optional()?
    .map(
        |(scope_type, scope_id, title, created_at, updated_at)| ThreadSummary {
            id: id.to_string(),
            scope: ChatScope {
                scope_type: ScopeType::parse(&scope_type).unwrap_or(ScopeType::Library),
                scope_id,
            },
            title,
            created_at,
            updated_at,
        },
    )
    .ok_or_else(|| AppError::NotFound {
        entity: "conversation",
        id: id.to_string(),
    })
}

fn read_message(conn: &Connection, id: &str) -> Result<ChatMessage, AppError> {
    type Row = (String, String, Option<String>, String);
    let (role, content, model, created_at): Row = conn.query_row(
        "SELECT role, content_json, model, created_at FROM ai_message WHERE id = ?1",
        params![id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
    )?;
    let content: Value = serde_json::from_str(&content).unwrap_or(Value::Null);
    let role = if role == "user" {
        MessageRole::User
    } else {
        MessageRole::Assistant
    };
    let claims = content
        .get("claims")
        .and_then(Value::as_array)
        .map(|claims| {
            claims
                .iter()
                .filter_map(|claim| {
                    Some(ChatClaim {
                        text: claim.get("text")?.as_str()?.to_string(),
                        passage_ids: claim
                            .get("passageIds")?
                            .as_array()?
                            .iter()
                            .filter_map(|v| v.as_str().map(str::to_string))
                            .collect(),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    Ok(ChatMessage {
        id: id.to_string(),
        role,
        text: content
            .get("text")
            .and_then(Value::as_str)
            .map(str::to_string),
        claims,
        declined: content
            .get("declined")
            .and_then(|v| serde_json::from_value(v.clone()).ok()),
        dropped: content
            .get("dropped")
            .and_then(Value::as_u64)
            .and_then(|n| u32::try_from(n).ok())
            .unwrap_or(0),
        passages: if role == MessageRole::Assistant {
            read_passages(conn, id)?
        } else {
            Vec::new()
        },
        model,
        created_at,
    })
}

fn read_passages(conn: &Connection, message_id: &str) -> Result<Vec<ChatPassage>, AppError> {
    type Row = (
        String,
        String,
        String,
        Option<String>,
        Option<String>,
        Option<i64>,
        Option<i64>,
        Option<i64>,
        String,
        f64,
        i64,
    );
    let mut statement = conn.prepare(
        "SELECT id, source_type, source_id, reference_id, attachment_id, page_number, char_start, char_end, \
         quote, score, sent FROM ai_message_source WHERE message_id = ?1 ORDER BY sent DESC, score DESC, rowid",
    )?;
    let rows: Vec<Row> = statement
        .query_map(params![message_id], |r| {
            Ok((
                r.get(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get(3)?,
                r.get(4)?,
                r.get(5)?,
                r.get(6)?,
                r.get(7)?,
                r.get(8)?,
                r.get(9)?,
                r.get(10)?,
            ))
        })?
        .collect::<Result<_, _>>()?;
    rows.into_iter()
        .map(
            |(
                id,
                source_type,
                source_id,
                reference_id,
                attachment_id,
                page,
                start,
                end,
                quote,
                score,
                sent,
            )| {
                let item = match SourceKind::parse(&source_type) {
                    Some(kind) => item_title(
                        conn,
                        kind,
                        &source_id,
                        reference_id.as_deref(),
                        attachment_id.as_deref(),
                    )?,
                    None => "Untitled".to_string(),
                };
                let highlight = (source_type == "highlight").then(|| source_id.clone());
                Ok(ChatPassage {
                    id,
                    source_type,
                    source_id,
                    reference_id,
                    attachment_id,
                    page_number: page,
                    char_start: start,
                    char_end: end,
                    quote,
                    score,
                    sent: sent == 1,
                    item,
                    highlight,
                })
            },
        )
        .collect()
}

// ---- earlier turns ---------------------------------------------------------------------------

/// The earlier turns a follow-up question may resend, oldest first, within `budget` bytes. Only
/// answered turns count, and a turn is left out when any passage that was sent for it is now marked
/// "No AI": the history keeps it, but its words never leave the computer again.
pub fn earlier_turns(
    conn: &Connection,
    thread_id: &str,
    budget: usize,
) -> Result<Vec<Turn>, AppError> {
    let mut statement = conn.prepare(
        "SELECT id, role, content_json FROM ai_message WHERE thread_id = ?1 ORDER BY rowid",
    )?;
    let rows: Vec<(String, String, String)> = statement
        .query_map(params![thread_id], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?))
        })?
        .collect::<Result<_, _>>()?;

    let mut question = String::new();
    let mut turns: Vec<Turn> = Vec::new();
    for (id, role, content) in rows {
        let content: Value = serde_json::from_str(&content).unwrap_or(Value::Null);
        if role == "user" {
            question = content
                .get("text")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string();
            continue;
        }
        let answer: Vec<&str> = content
            .get("claims")
            .and_then(Value::as_array)
            .map(|claims| {
                claims
                    .iter()
                    .filter_map(|c| c.get("text").and_then(Value::as_str))
                    .collect()
            })
            .unwrap_or_default();
        if answer.is_empty() || question.is_empty() {
            continue;
        }
        turns.push(Turn {
            answer_id: id,
            question: std::mem::take(&mut question),
            answer: answer.join(" "),
        });
    }

    let mut chosen: Vec<Turn> = Vec::new();
    let mut used = 0usize;
    for turn in turns.into_iter().rev() {
        if chosen.len() >= MOST_EARLIER_TURNS {
            break;
        }
        let size = turn.question.len() + turn.answer.len();
        if used + size > budget {
            break;
        }
        if message_used_flagged_source(conn, &turn.answer_id)? {
            continue;
        }
        used += size;
        chosen.push(turn);
    }
    chosen.reverse();
    Ok(chosen)
}

fn message_used_flagged_source(conn: &Connection, message_id: &str) -> Result<bool, AppError> {
    let mut statement = conn.prepare(
        "SELECT source_type, source_id, reference_id, attachment_id FROM ai_message_source WHERE message_id = ?1 AND sent = 1",
    )?;
    let sources: Vec<(String, String, Option<String>, Option<String>)> = statement
        .query_map(params![message_id], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
        })?
        .collect::<Result<_, _>>()?;
    for (source_type, source_id, reference_id, attachment_id) in sources {
        if is_flagged(
            conn,
            &source_type,
            &source_id,
            reference_id.as_deref(),
            attachment_id.as_deref(),
        )? {
            return Ok(true);
        }
    }
    Ok(false)
}

fn is_flagged(
    conn: &Connection,
    source_type: &str,
    source_id: &str,
    reference_id: Option<&str>,
    attachment_id: Option<&str>,
) -> Result<bool, AppError> {
    let Some(kind) = SourceKind::parse(source_type) else {
        return Ok(false);
    };
    Ok(passage_cover(conn, kind, source_id, reference_id, attachment_id)?.is_some())
}

// ---- changing and deleting -------------------------------------------------------------------

pub fn rename_thread(db: &Db, thread_id: &str, title: &str) -> Result<ThreadSummary, AppError> {
    let title = title_from(title);
    if title.is_empty() {
        return Err(AppError::Validation(
            "Type a name for the conversation.".to_string(),
        ));
    }
    db.with_writer(|conn| {
        let changed = conn.execute(
            "UPDATE ai_thread SET title = ?1, updated_at = ?2, hlc = ?3 WHERE id = ?4",
            params![title, now_rfc3339(), generate_hlc(NODE_ID), thread_id],
        )?;
        if changed == 0 {
            return Err(AppError::NotFound {
                entity: "conversation",
                id: thread_id.to_string(),
            });
        }
        read_thread_summary(conn, thread_id)
    })
}

/// Deletes a conversation, its messages and its passages. Nothing of it stays on disk.
pub fn delete_thread(db: &Db, thread_id: &str) -> Result<(), AppError> {
    db.with_writer(|conn| {
        conn.execute("DELETE FROM ai_thread WHERE id = ?1", params![thread_id])?;
        Ok(())
    })
}

/// Deletes every conversation in a workspace. Returns how many there were.
pub fn delete_all_threads(db: &Db, workspace_id: &str) -> Result<usize, AppError> {
    db.with_writer(|conn| {
        Ok(conn.execute(
            "DELETE FROM ai_thread WHERE workspace_id = ?1",
            params![workspace_id],
        )?)
    })
}

/// The conversations that sent something now marked "No AI" to the model. Passages that were
/// only found, and never sent, do not count.
pub fn flagged_threads(db: &Db, workspace_id: &str) -> Result<Vec<ThreadSummary>, AppError> {
    db.with_reader(|conn| {
        let ids = flagged_thread_ids(conn, workspace_id)?;
        let mut summaries = Vec::new();
        for id in ids {
            summaries.push(read_thread_summary(conn, &id)?);
        }
        summaries.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
        Ok(summaries)
    })
}

fn flagged_thread_ids(conn: &Connection, workspace_id: &str) -> Result<Vec<String>, AppError> {
    let mut statement = conn.prepare(
        "SELECT DISTINCT m.thread_id, s.source_type, s.source_id, s.reference_id, s.attachment_id \
         FROM ai_message_source s JOIN ai_message m ON m.id = s.message_id WHERE s.workspace_id = ?1 AND s.sent = 1",
    )?;
    type Row = (String, String, String, Option<String>, Option<String>);
    let rows: Vec<Row> = statement
        .query_map(params![workspace_id], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
        })?
        .collect::<Result<_, _>>()?;
    let mut verdicts: HashMap<(String, String), bool> = HashMap::new();
    let mut flagged = HashSet::new();
    for (thread, source_type, source_id, reference_id, attachment_id) in rows {
        if flagged.contains(&thread) {
            continue;
        }
        let key = (source_type.clone(), source_id.clone());
        let covered = match verdicts.get(&key) {
            Some(known) => *known,
            None => {
                let covered = is_flagged(
                    conn,
                    &source_type,
                    &source_id,
                    reference_id.as_deref(),
                    attachment_id.as_deref(),
                )?;
                verdicts.insert(key, covered);
                covered
            }
        };
        if covered {
            flagged.insert(thread);
        }
    }
    Ok(flagged.into_iter().collect())
}

/// Deletes the conversations that used something now marked "No AI". Returns how many.
pub fn delete_flagged_threads(db: &Db, workspace_id: &str) -> Result<usize, AppError> {
    let ids = db.with_reader(|conn| flagged_thread_ids(conn, workspace_id))?;
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        for id in &ids {
            tx.execute("DELETE FROM ai_thread WHERE id = ?1", params![id])?;
        }
        tx.commit()?;
        Ok(ids.len())
    })
}
