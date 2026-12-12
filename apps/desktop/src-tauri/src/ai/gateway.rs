// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The AI gateway: the only way anything reaches an AI provider.
//!
//! Every action takes the same steps, in this order, and each step returns before the next one
//! runs, so a "no" never leaves anything half-sent:
//!
//! 1. the app-wide switch ("Use AI in Notebarn");
//! 2. the person's own OpenAI key, which must be saved in the keychain;
//! 3. the workspace switch;
//! 4. the "No AI" flag: a flagged target stops the action; flagged sources are dropped and counted;
//! 5. the exact request is built;
//! 6. consent: unless this workspace chose "Don't ask again", the person sees
//!    a preview first, and on confirmation exactly the previewed bytes are sent (steps 1 to 4 run
//!    again, and the bytes must be identical);
//! 7. the provider call;
//! 8. the result, with usage.
//!
//! Providers accept only a [`ConsentedPayload`], whose fields are private to this module, so no
//! other code can send a request.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use ts_rs::TS;

use super::chat::history::Turn;
use super::chat::prompt::Offered;
use super::chat::{self, ChatContext};
use super::collect::{self, CollectContext, Step};
use super::exclusion::{self, Cover, EntityKind};
use super::features::{Feature, CHAT_HISTORY_BYTES, MATRIX_GRANT_HOURS};
use super::keys::OpenAiKeyStore;
use super::limits::ClientLimits;
use super::matrix;
use super::models;
use super::prompts;
use super::prompts::Task;
use super::provider::mock::MockProvider;
use super::provider::openai::OwnKeyOpenAi;
use super::provider::{
    build_body, Completion, FinishReason, LlmProvider, Message, RequestSpec, Role,
};
use super::reading;
use super::safety;
use super::settings::{self, AiWorkspaceSettings};
use super::sources::{self, Loaded, LoadedSource, SourceRef};
use super::study_cards;
use super::transport::Transport;
use super::AiError;
use crate::db::Db;
use crate::models::generate_uuidv7;

const PREVIEW_TTL: Duration = Duration::from_secs(10 * 60);

/// Something to do with AI: the feature, where it was started from, what it may read, and the
/// person's own words.
#[derive(Debug, Clone)]
pub struct AiRequest {
    pub workspace_id: String,
    pub feature: &'static Feature,
    /// The item the action was started from or is scoped to. A "No AI" flag on it stops the
    /// action.
    pub target: Option<(EntityKind, String)>,
    pub sources: Vec<SourceRef>,
    pub words: String,
    /// Set for chat: the conversation and the passages offered. The gateway builds the request's
    /// words from it, so a feature cannot send its own.
    pub chat: Option<ChatContext>,
    /// Set for a find-and-collect request: the step and the person's words. The gateway builds the
    /// request's words from it, like chat.
    pub collect: Option<CollectContext>,
}

/// One source in the preview.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct PreviewSource {
    pub kind: String,
    pub title: String,
    pub detail: Option<String>,
    pub characters: u32,
}

/// "What will be sent": shown before anything leaves the computer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Preview {
    pub id: String,
    pub feature: String,
    pub model: String,
    pub sources: Vec<PreviewSource>,
    pub words: String,
    /// How many sources marked "No AI" were left out.
    pub omitted_count: u32,
    pub estimated_tokens: u32,
    /// The full request text, for "Show exact text".
    pub exact_text: String,
}

/// What came back from a finished request.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AiResult {
    pub feature: String,
    pub text: String,
    pub model: String,
    #[ts(type = "number")]
    pub input_tokens: u64,
    #[ts(type = "number")]
    pub output_tokens: u64,
    pub finish_reason: FinishReason,
    /// Always true: the interface labels AI output as AI-generated.
    pub ai_generated: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(
    tag = "status",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
pub enum StartOutcome {
    /// The workspace chose "Don't ask again", so it was sent.
    Done { result: AiResult },
    /// Show this preview and wait for the person.
    NeedsConsent { preview: Preview },
}

/// What really went out, for the feature that asked: the request, which of its sources were sent
/// (a source marked "No AI" since is dropped) and which earlier turns went with it.
#[derive(Debug, Clone)]
pub struct Receipt {
    pub request: AiRequest,
    /// Positions in `request.sources` that were sent.
    pub sent: Vec<usize>,
    /// The answers of the earlier turns that were sent.
    pub earlier: Vec<String>,
}

/// A finished request with its receipt.
#[derive(Debug, Clone)]
pub struct Finished {
    pub result: AiResult,
    pub receipt: Receipt,
}

/// The start of a request: it was sent, or it waits for the person to approve the preview.
// One of these exists for the length of one question, so the size difference costs nothing.
#[allow(clippy::large_enum_variant)]
#[derive(Debug, Clone)]
pub enum Started {
    Done(Finished),
    NeedsConsent(Preview),
}

/// A request that has passed every check and may be sent. Only this module can build one.
pub(super) struct ConsentedPayload {
    model: String,
    feature: &'static Feature,
    body: Vec<u8>,
    /// For a feature that must answer in a shape: the schema the body already carries.
    schema: Option<Value>,
}

impl ConsentedPayload {
    pub(super) fn body(&self) -> &[u8] {
        &self.body
    }

    pub(super) fn model(&self) -> &str {
        &self.model
    }
}

/// Everything fixed when the preview was made, kept so the same bytes can be sent on confirmation.
struct Pending {
    request: AiRequest,
    model: String,
    boundary: String,
    hash: [u8; 32],
    created: Instant,
}

/// A batch of requests the person approved together, in one preview. It is the only thing that
/// lets a request go without its own preview, and only the exact request that was previewed: each
/// item holds the random markers and the SHA-256 of the bytes the person saw, and a request is
/// sent only if checks 1 to 5 run again and rebuild those very bytes. It is kept with a background
/// job so a batch carries on after a restart; it stops being valid after a day.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchGrant {
    workspace_id: String,
    model: String,
    /// When the person approved it, in seconds since 1970.
    granted_at: u64,
    items: Vec<GrantItem>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GrantItem {
    boundary: String,
    hash: String,
}

impl BatchGrant {
    /// How many requests the person approved.
    pub fn len(&self) -> usize {
        self.items.len()
    }

    pub fn is_empty(&self) -> bool {
        self.items.is_empty()
    }
}

/// A find-and-collect run the person approved in one preview. The preview shows the exact first
/// request (the only one that can carry library text, and only the seed papers the person chose)
/// and says what the others carry. Later requests are built from public search results that do
/// not exist yet, so they cannot be shown in full; the gateway lets them go only if they are
/// ranking requests with no library source at all, within `max_requests`, checks 1 to 5 pass again
/// for each, and the grant has not expired. It is kept with the run's background job so a restart
/// carries on.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunGrant {
    workspace_id: String,
    model: String,
    /// When the person approved it, in seconds since 1970.
    granted_at: u64,
    max_requests: u32,
    first: GrantItem,
}

/// A run preview that waits for the person.
struct PendingRun {
    request: AiRequest,
    grant: RunGrant,
    created: Instant,
}

/// The start of a run: it was approved already ("Don't ask again"), or the person must approve
/// this one preview first.
#[derive(Debug, Clone)]
pub enum RunStarted {
    Granted(RunGrant),
    NeedsConsent(Preview),
}

/// A batch preview that waits for the person.
struct PendingBatch {
    requests: Vec<AiRequest>,
    grant: BatchGrant,
    created: Instant,
}

/// The start of a batch: it was approved already ("Don't ask again"), or the person must approve
/// this one preview first.
#[derive(Debug, Clone)]
pub enum BatchStarted {
    Granted(BatchGrant),
    NeedsConsent(Preview),
}

/// The result of steps 1 to 5: what would be sent.
struct Built {
    model: String,
    messages: Vec<Message>,
    body: Vec<u8>,
    hash: [u8; 32],
    sources: Vec<PreviewSource>,
    omitted: u32,
    schema: Option<Value>,
    sent: Vec<usize>,
    earlier: Vec<String>,
}

/// The sources that may be sent, and where each came from in the request.
struct Resolved {
    loaded: Vec<LoadedSource>,
    /// For each loaded source, its position in `request.sources`.
    origins: Vec<usize>,
    omitted: u32,
}

pub struct AiGateway {
    db: Db,
    keys: OpenAiKeyStore,
    own_key: OwnKeyOpenAi,
    mock: Option<MockProvider>,
    pending: Mutex<HashMap<String, Pending>>,
    batches: Mutex<HashMap<String, PendingBatch>>,
    runs: Mutex<HashMap<String, PendingRun>>,
    limits: ClientLimits,
    preview_ttl: Duration,
}

impl AiGateway {
    pub fn new(db: Db, keys: OpenAiKeyStore, transport: Arc<dyn Transport>) -> Self {
        Self {
            db,
            own_key: OwnKeyOpenAi::new(keys.clone(), transport),
            keys,
            mock: None,
            pending: Mutex::new(HashMap::new()),
            batches: Mutex::new(HashMap::new()),
            runs: Mutex::new(HashMap::new()),
            limits: ClientLimits::new(),
            preview_ttl: PREVIEW_TTL,
        }
    }

    /// Answers with the mock provider instead of OpenAI, for development runs that must not
    /// spend money. Every check still runs first. Not available in release builds.
    #[cfg(debug_assertions)]
    pub fn use_mock_provider(mut self) -> Self {
        self.mock = Some(MockProvider);
        self
    }

    #[cfg(test)]
    fn with_preview_ttl(mut self, ttl: Duration) -> Self {
        self.preview_ttl = ttl;
        self
    }

    // ---- the steps -------------------------------------------------------------------------

    /// Step 1.
    fn check_app_switch(&self) -> Result<(), AiError> {
        if settings::app_enabled(&self.db)? {
            Ok(())
        } else {
            Err(AiError::AppSwitchOff)
        }
    }

    /// Step 2: the person's own OpenAI key is saved. Nothing about it leaves the keychain here.
    fn check_key(&self) -> Result<(), AiError> {
        if self.mock.is_none() && self.keys.read()?.is_none() {
            return Err(AiError::KeyMissing);
        }
        Ok(())
    }

    /// Step 3.
    fn check_workspace(workspace: &AiWorkspaceSettings) -> Result<(), AiError> {
        if workspace.ai_enabled {
            Ok(())
        } else {
            Err(AiError::WorkspaceOff)
        }
    }

    /// Step 4: a flagged target stops the action; flagged sources are dropped and counted.
    fn resolve_sources(&self, request: &AiRequest) -> Result<Resolved, AiError> {
        self.db.with_reader(|conn| {
            if let Some((kind, id)) = &request.target {
                if let Some(cover) = exclusion::effective(conn, *kind, id)? {
                    return Ok(Err(blocked_target(&cover, *kind)));
                }
            }
            let mut resolved = Resolved {
                loaded: Vec::new(),
                origins: Vec::new(),
                omitted: 0,
            };
            for (index, source) in request.sources.iter().enumerate() {
                match sources::load(conn, &request.workspace_id, source)? {
                    Loaded::Allowed(source) => {
                        resolved.loaded.push(safety::sanitised(source));
                        resolved.origins.push(index);
                    }
                    Loaded::Blocked(_) => resolved.omitted += 1,
                    Loaded::Missing => return Ok(Err(AiError::SourceMissing)),
                }
            }
            Ok(Ok(resolved))
        })?
    }

    /// Step 5: the exact request.
    fn build(&self, request: &AiRequest, model: &str, boundary: &str) -> Result<Built, AiError> {
        let resolved = self.resolve_sources(request)?;
        let (messages, earlier, schema) = match (&request.chat, &request.collect) {
            (None, Some(context)) => (
                collect::prompt::compose(boundary, context, &resolved.loaded),
                Vec::new(),
                Some(collect::prompt::schema(context.step)),
            ),
            (None, None) => (
                compose_messages(request, &resolved.loaded, boundary),
                Vec::new(),
                None,
            ),
            (Some(chat), _) => {
                let (messages, earlier) = self.compose_chat(chat, &resolved, boundary)?;
                let schema = match chat.task {
                    Task::References => reading::references::schema(),
                    Task::Matrix => matrix::answer::schema(),
                    Task::Study => study_cards::answer::schema(),
                    _ => chat::answer::schema(),
                };
                (messages, earlier, Some(schema))
            }
        };
        // The schema counts toward the limit.
        let size: usize = messages.iter().map(|m| m.content.len()).sum::<usize>()
            + schema.as_ref().map_or(0, |s| s.to_string().len());
        if size > request.feature.max_input_bytes {
            return Err(AiError::Invalid(
                "That is more text than one request can hold. Choose fewer or shorter sources."
                    .to_string(),
            ));
        }
        let body = build_body(&RequestSpec {
            feature: request.feature,
            model,
            messages: &messages,
            schema: schema.as_ref(),
        });
        let hash: [u8; 32] = Sha256::digest(&body).into();
        let sources = resolved
            .loaded
            .iter()
            .map(|s| PreviewSource {
                kind: s.kind.to_string(),
                title: s.title.clone(),
                detail: s.detail.clone(),
                characters: u32::try_from(s.text.chars().count()).unwrap_or(u32::MAX),
            })
            .chain(earlier.iter().map(preview_turn))
            .collect();
        Ok(Built {
            model: model.to_string(),
            messages,
            body,
            hash,
            sources,
            omitted: resolved.omitted,
            schema,
            sent: resolved.origins,
            earlier: earlier.into_iter().map(|t| t.answer_id).collect(),
        })
    }

    /// Chat's words: the passages that may be sent, with their random ids, and the earlier turns
    /// that may be sent again. Both are looked at now, so a flag set since the question was asked
    /// (or since the preview) takes effect.
    fn compose_chat(
        &self,
        chat: &ChatContext,
        resolved: &Resolved,
        boundary: &str,
    ) -> Result<(Vec<Message>, Vec<Turn>), AiError> {
        if resolved.loaded.is_empty() {
            return Err(AiError::TargetFlagged(
                "None of the passages found can be sent, because they come from items marked No AI. Nothing was sent."
                    .to_string(),
            ));
        }
        let earlier = match &chat.thread_id {
            Some(id) => self
                .db
                .with_reader(|conn| chat::history::earlier_turns(conn, id, CHAT_HISTORY_BYTES))?,
            None => Vec::new(),
        };
        let mut offered = Vec::with_capacity(resolved.loaded.len());
        for (source, &origin) in resolved.loaded.iter().zip(&resolved.origins) {
            let id = chat.ids.get(origin).ok_or(AiError::Internal)?;
            offered.push(Offered { id, source });
        }
        Ok((
            chat::prompt::compose(boundary, &offered, &earlier, chat.task, &chat.question),
            earlier,
        ))
    }

    fn run_checks_and_build(
        &self,
        request: &AiRequest,
        boundary: &str,
    ) -> Result<(Built, AiWorkspaceSettings), AiError> {
        self.check_app_switch()?;
        let workspace = settings::get_workspace(&self.db, &request.workspace_id)?;
        self.check_key()?;
        Self::check_workspace(&workspace)?;
        let model = models::resolve(workspace.model.as_deref());
        let built = self.build(request, model, boundary)?;
        Ok((built, workspace))
    }

    // ---- the public flow ---------------------------------------------------------------------

    /// Steps 1 to 3 only: whether AI may be used at all in this workspace right now. A feature
    /// that does work before it builds a request (a search, say) asks this first, so with AI off
    /// nothing at all happens.
    pub fn check_available(&self, workspace_id: &str) -> Result<(), AiError> {
        self.check_app_switch()?;
        let workspace = settings::get_workspace(&self.db, workspace_id)?;
        self.check_key()?;
        Self::check_workspace(&workspace)
    }

    /// Runs steps 1 to 5 and then either asks for consent (step 6) or sends.
    pub async fn start(&self, request: AiRequest) -> Result<StartOutcome, AiError> {
        Ok(match self.start_request(request).await? {
            Started::Done(finished) => StartOutcome::Done {
                result: finished.result,
            },
            Started::NeedsConsent(preview) => StartOutcome::NeedsConsent { preview },
        })
    }

    /// Like [`start`](Self::start), for a feature that needs to know what was really sent.
    pub async fn start_request(&self, request: AiRequest) -> Result<Started, AiError> {
        let boundary = random_boundary();
        let (built, workspace) = self.run_checks_and_build(&request, &boundary)?;

        if workspace.skip_preview {
            let payload = ConsentedPayload {
                model: built.model,
                feature: request.feature,
                body: built.body,
                schema: built.schema,
            };
            let result = self.dispatch(payload).await?;
            return Ok(Started::Done(Finished {
                result,
                receipt: Receipt {
                    request,
                    sent: built.sent,
                    earlier: built.earlier,
                },
            }));
        }

        let preview = Preview {
            id: generate_uuidv7(),
            feature: request.feature.id.to_string(),
            model: built.model.clone(),
            sources: built.sources,
            words: request.words.clone(),
            omitted_count: built.omitted,
            estimated_tokens: estimate_tokens(&built.body),
            exact_text: exact_text(&built.messages),
        };
        let mut pending = self.pending.lock().map_err(|_| AiError::Internal)?;
        let now = Instant::now();
        pending.retain(|_, p| now.duration_since(p.created) < self.preview_ttl);
        pending.insert(
            preview.id.clone(),
            Pending {
                request,
                model: built.model,
                boundary,
                hash: built.hash,
                created: now,
            },
        );
        Ok(Started::NeedsConsent(preview))
    }

    /// The person approved the preview: check everything again and send exactly what they saw.
    pub async fn confirm(
        &self,
        preview_id: &str,
        dont_ask_again: bool,
    ) -> Result<AiResult, AiError> {
        Ok(self
            .confirm_request(preview_id, dont_ask_again)
            .await?
            .result)
    }

    /// Like [`confirm`](Self::confirm), for a feature that needs to know what was really sent.
    pub async fn confirm_request(
        &self,
        preview_id: &str,
        dont_ask_again: bool,
    ) -> Result<Finished, AiError> {
        let pending = {
            let mut map = self.pending.lock().map_err(|_| AiError::Internal)?;
            map.remove(preview_id).ok_or(AiError::PreviewExpired)?
        };
        if Instant::now().duration_since(pending.created) >= self.preview_ttl {
            return Err(AiError::PreviewExpired);
        }
        let (built, _) = self.run_checks_and_build(&pending.request, &pending.boundary)?;
        if built.hash != pending.hash || built.model != pending.model {
            return Err(AiError::PreviewChanged);
        }
        if dont_ask_again {
            settings::set_skip_preview(&self.db, &pending.request.workspace_id)?;
        }
        let payload = ConsentedPayload {
            model: built.model,
            feature: pending.request.feature,
            body: built.body,
            schema: built.schema,
        };
        let result = self.dispatch(payload).await?;
        Ok(Finished {
            result,
            receipt: Receipt {
                request: pending.request,
                sent: built.sent,
                earlier: built.earlier,
            },
        })
    }

    // ---- batches -----------------------------------------------------------------------------

    /// Runs steps 1 to 5 for every request of a batch and either approves it at once (the
    /// workspace chose "Don't ask again") or returns one preview that covers all of it. `words` is what the person is asking for, in their terms.
    pub async fn start_batch(
        &self,
        requests: Vec<AiRequest>,
        words: String,
    ) -> Result<BatchStarted, AiError> {
        let Some(first) = requests.first() else {
            return Err(AiError::Invalid("There is nothing to send.".to_string()));
        };
        let workspace_id = first.workspace_id.clone();
        if requests.iter().any(|r| r.workspace_id != workspace_id) {
            return Err(AiError::Internal);
        }
        let mut items = Vec::with_capacity(requests.len());
        let mut builts = Vec::with_capacity(requests.len());
        let mut chosen: Option<(String, AiWorkspaceSettings)> = None;
        for request in &requests {
            let boundary = random_boundary();
            let (built, workspace) = self.run_checks_and_build(request, &boundary)?;
            chosen.get_or_insert((built.model.clone(), workspace));
            items.push(GrantItem {
                boundary,
                hash: hex(&built.hash),
            });
            builts.push(built);
        }
        let (model, workspace) = chosen.ok_or(AiError::Internal)?;
        let grant = BatchGrant {
            workspace_id,
            model: model.clone(),
            granted_at: unix_now(),
            items,
        };
        if workspace.skip_preview {
            return Ok(BatchStarted::Granted(grant));
        }

        let preview = Preview {
            id: generate_uuidv7(),
            feature: first.feature.id.to_string(),
            model,
            sources: builts
                .iter()
                .map(|built| PreviewSource {
                    kind: "Paper".to_string(),
                    title: built
                        .sources
                        .first()
                        .map_or_else(|| "Untitled".to_string(), |s| s.title.clone()),
                    detail: Some(format!("{} pages", built.sources.len())),
                    characters: built.sources.iter().map(|s| s.characters).sum(),
                })
                .collect(),
            words,
            omitted_count: builts.iter().map(|b| b.omitted).sum(),
            estimated_tokens: builts.iter().map(|b| estimate_tokens(&b.body)).sum(),
            exact_text: builts
                .iter()
                .enumerate()
                .map(|(i, b)| {
                    format!(
                        "===== Request {} of {} =====\n{}",
                        i + 1,
                        builts.len(),
                        exact_text(&b.messages)
                    )
                })
                .collect::<Vec<_>>()
                .join("\n\n"),
        };
        let mut batches = self.batches.lock().map_err(|_| AiError::Internal)?;
        let now = Instant::now();
        batches.retain(|_, b| now.duration_since(b.created) < self.preview_ttl);
        batches.insert(
            preview.id.clone(),
            PendingBatch {
                requests,
                grant,
                created: now,
            },
        );
        Ok(BatchStarted::NeedsConsent(preview))
    }

    /// The person approved a batch preview: check everything again for every request and hand
    /// back the grant only if each one still builds exactly the bytes they saw.
    pub fn confirm_batch(
        &self,
        preview_id: &str,
        dont_ask_again: bool,
    ) -> Result<(BatchGrant, Vec<AiRequest>), AiError> {
        let pending = {
            let mut map = self.batches.lock().map_err(|_| AiError::Internal)?;
            map.remove(preview_id).ok_or(AiError::PreviewExpired)?
        };
        if Instant::now().duration_since(pending.created) >= self.preview_ttl {
            return Err(AiError::PreviewExpired);
        }
        for (request, item) in pending.requests.iter().zip(&pending.grant.items) {
            self.check_grant_item(&pending.grant, item, request)?;
        }
        if dont_ask_again {
            settings::set_skip_preview(&self.db, &pending.grant.workspace_id)?;
        }
        let mut grant = pending.grant;
        grant.granted_at = unix_now();
        Ok((grant, pending.requests))
    }

    /// Checks steps 1 to 5 again for one request of a grant and that they build the bytes that
    /// were previewed.
    fn check_grant_item(
        &self,
        grant: &BatchGrant,
        item: &GrantItem,
        request: &AiRequest,
    ) -> Result<Built, AiError> {
        self.check_item(&grant.workspace_id, &grant.model, item, request)
    }

    /// The same for the first request of a run.
    fn check_run_first(&self, grant: &RunGrant, request: &AiRequest) -> Result<Built, AiError> {
        self.check_item(&grant.workspace_id, &grant.model, &grant.first, request)
    }

    fn check_item(
        &self,
        workspace_id: &str,
        model: &str,
        item: &GrantItem,
        request: &AiRequest,
    ) -> Result<Built, AiError> {
        if request.workspace_id != workspace_id {
            return Err(AiError::Internal);
        }
        let (built, _) = self.run_checks_and_build(request, &item.boundary)?;
        if hex(&built.hash) != item.hash || built.model != model {
            return Err(AiError::PreviewChanged);
        }
        Ok(built)
    }

    /// Sends one request of an approved batch. Every check runs again first, so a switch turned
    /// off, a key removed, a "No AI" flag set since, or text that changed stops it with
    /// nothing sent.
    pub async fn send_granted(
        &self,
        grant: &BatchGrant,
        index: usize,
        request: AiRequest,
    ) -> Result<Finished, AiError> {
        let item = grant.items.get(index).ok_or(AiError::Internal)?;
        if unix_now().saturating_sub(grant.granted_at) > MATRIX_GRANT_HOURS * 3600 {
            return Err(AiError::PreviewExpired);
        }
        let built = self.check_grant_item(grant, item, &request)?;
        let payload = ConsentedPayload {
            model: built.model,
            feature: request.feature,
            body: built.body,
            schema: built.schema,
        };
        let result = self.dispatch(payload).await?;
        Ok(Finished {
            result,
            receipt: Receipt {
                request,
                sent: built.sent,
                earlier: built.earlier,
            },
        })
    }

    // ---- find-and-collect runs -------------------------------------------------------------

    /// Runs steps 1 to 5 for the first request of a run and either approves the run at once (the
    /// workspace chose "Don't ask again") or returns one preview: the exact
    /// first request, and `later_note` and `extra_sources` saying what the others carry.
    pub async fn start_run(
        &self,
        first: AiRequest,
        max_requests: u32,
        words: String,
        later_note: String,
        extra_sources: Vec<PreviewSource>,
    ) -> Result<RunStarted, AiError> {
        if first.feature.id != "collect"
            || !first.collect.as_ref().is_some_and(|c| c.step == Step::Plan)
            || max_requests == 0
        {
            return Err(AiError::Internal);
        }
        let boundary = random_boundary();
        let (built, workspace) = self.run_checks_and_build(&first, &boundary)?;
        let grant = RunGrant {
            workspace_id: first.workspace_id.clone(),
            model: built.model.clone(),
            granted_at: unix_now(),
            max_requests,
            first: GrantItem {
                boundary,
                hash: hex(&built.hash),
            },
        };
        if workspace.skip_preview {
            return Ok(RunStarted::Granted(grant));
        }
        let later = u64::from(max_requests.saturating_sub(1));
        let later_tokens = later
            .saturating_mul(first.feature.max_input_bytes as u64)
            .div_ceil(4);
        let preview = Preview {
            id: generate_uuidv7(),
            feature: first.feature.id.to_string(),
            model: built.model.clone(),
            sources: built.sources.into_iter().chain(extra_sources).collect(),
            words,
            omitted_count: built.omitted,
            estimated_tokens: estimate_tokens(&built.body)
                .saturating_add(u32::try_from(later_tokens).unwrap_or(u32::MAX)),
            exact_text: format!(
                "===== Request 1 =====\n{}\n\n===== Later requests =====\n{later_note}",
                exact_text(&built.messages)
            ),
        };
        let mut runs = self.runs.lock().map_err(|_| AiError::Internal)?;
        let now = Instant::now();
        runs.retain(|_, r| now.duration_since(r.created) < self.preview_ttl);
        runs.insert(
            preview.id.clone(),
            PendingRun {
                request: first,
                grant,
                created: now,
            },
        );
        Ok(RunStarted::NeedsConsent(preview))
    }

    /// The person approved a run preview: check everything again and hand back the grant only if
    /// the first request still builds exactly the bytes they saw.
    pub fn confirm_run(&self, preview_id: &str, dont_ask_again: bool) -> Result<RunGrant, AiError> {
        let pending = {
            let mut map = self.runs.lock().map_err(|_| AiError::Internal)?;
            map.remove(preview_id).ok_or(AiError::PreviewExpired)?
        };
        if Instant::now().duration_since(pending.created) >= self.preview_ttl {
            return Err(AiError::PreviewExpired);
        }
        self.check_run_first(&pending.grant, &pending.request)?;
        if dont_ask_again {
            settings::set_skip_preview(&self.db, &pending.grant.workspace_id)?;
        }
        let mut grant = pending.grant;
        grant.granted_at = unix_now();
        Ok(grant)
    }

    /// Sends request number `index` (from 0) of an approved run. Every check runs again first, so
    /// a switch turned off, a key removed or a "No AI" flag set since stops it with nothing
    /// sent. The first request must be the one that was previewed, byte for byte; any later one
    /// must be a ranking request that carries no library source.
    pub async fn send_run(
        &self,
        grant: &RunGrant,
        index: u32,
        request: AiRequest,
    ) -> Result<Finished, AiError> {
        if index >= grant.max_requests {
            return Err(AiError::Invalid(
                "This run has used every AI request it was approved for.".to_string(),
            ));
        }
        if unix_now().saturating_sub(grant.granted_at) > MATRIX_GRANT_HOURS * 3600 {
            return Err(AiError::PreviewExpired);
        }
        let step = request
            .collect
            .as_ref()
            .map(|c| c.step)
            .ok_or(AiError::Internal)?;
        if request.feature.id != "collect" || request.workspace_id != grant.workspace_id {
            return Err(AiError::Internal);
        }
        let built = if index == 0 {
            if step != Step::Plan {
                return Err(AiError::Internal);
            }
            self.check_run_first(grant, &request)?
        } else {
            if step != Step::Rank || !request.sources.is_empty() {
                return Err(AiError::Internal);
            }
            let (built, _) = self.run_checks_and_build(&request, &random_boundary())?;
            if built.model != grant.model {
                return Err(AiError::PreviewChanged);
            }
            built
        };
        let payload = ConsentedPayload {
            model: built.model,
            feature: request.feature,
            body: built.body,
            schema: built.schema,
        };
        let result = self.dispatch(payload).await?;
        Ok(Finished {
            result,
            receipt: Receipt {
                request,
                sent: built.sent,
                earlier: built.earlier,
            },
        })
    }

    pub fn cancel(&self, preview_id: &str) {
        if let Ok(mut map) = self.pending.lock() {
            map.remove(preview_id);
        }
    }

    /// "Test key": a request that sends only the key. It needs the app switch, but no workspace
    /// and no content, so there is nothing to preview.
    pub async fn test_key(&self) -> Result<(), AiError> {
        self.check_app_switch()?;
        let started = Instant::now();
        let outcome = self.own_key.check_key().await;
        log_outcome("key_test", "-", 0, 0, started, outcome.as_ref().err());
        outcome
    }

    // ---- step 7 and 8 ------------------------------------------------------------------------

    async fn dispatch(&self, payload: ConsentedPayload) -> Result<AiResult, AiError> {
        // At most two requests in flight, and none while the app is pausing after failures. Both
        // are checked before anything is sent.
        let _slot = self.limits.enter().await?;
        let started = Instant::now();
        let provider: &dyn LlmProvider = match &self.mock {
            Some(mock) => mock,
            None => &self.own_key,
        };
        let outcome = match &payload.schema {
            Some(schema) => provider.structured(&payload, schema).await,
            None => provider.chat(&payload).await,
        };
        self.limits.record(&outcome.as_ref().map(|_| ()));
        // An answer that prints the instructions means the model was taken over by what it read.
        let outcome = outcome.and_then(|completion| {
            if safety::repeats_instructions(&completion.text) {
                log::warn!(
                    "An AI answer for {} repeated the instructions and was not used",
                    payload.feature.id
                );
                Err(AiError::BadOutput)
            } else {
                Ok(completion)
            }
        });
        match outcome {
            Ok(completion) => {
                log_outcome(
                    payload.feature.id,
                    &completion.model,
                    completion.input_tokens,
                    completion.output_tokens,
                    started,
                    None,
                );
                Ok(result_of(&payload, completion))
            }
            Err(error) => {
                log_outcome(
                    payload.feature.id,
                    &payload.model,
                    0,
                    0,
                    started,
                    Some(&error),
                );
                Err(error)
            }
        }
    }
}

fn result_of(payload: &ConsentedPayload, completion: Completion) -> AiResult {
    AiResult {
        feature: payload.feature.id.to_string(),
        text: completion.text,
        model: completion.model,
        input_tokens: completion.input_tokens,
        output_tokens: completion.output_tokens,
        finish_reason: completion.finish_reason,
        ai_generated: true,
    }
}

/// One log line per request: what ran, never what was said.
fn log_outcome(
    feature: &str,
    model: &str,
    input_tokens: u64,
    output_tokens: u64,
    started: Instant,
    error: Option<&AiError>,
) {
    log::info!(
        "AI request: feature={} prompt=v{} model={model} \
         input_tokens={input_tokens} output_tokens={output_tokens} ms={} outcome={}",
        feature,
        prompts::version_of(feature),
        started.elapsed().as_millis(),
        error.map_or("ok", AiError::code),
    );
}

/// An earlier turn as the preview lists it: its question, and how much of it goes again.
fn preview_turn(turn: &Turn) -> PreviewSource {
    let title: String = turn.question.chars().take(60).collect();
    PreviewSource {
        kind: "Earlier turn".to_string(),
        title,
        detail: Some("question and answer sent again".to_string()),
        characters: u32::try_from(turn.question.chars().count() + turn.answer.chars().count())
            .unwrap_or(u32::MAX),
    }
}

fn blocked_target(cover: &Cover, kind: EntityKind) -> AiError {
    let subject = if kind == EntityKind::Canvas {
        "This canvas is marked No AI, so AI actions can't start from it."
    } else {
        "This item is marked No AI, so nothing from it can be sent to AI."
    };
    AiError::TargetFlagged(format!("{subject} {}.", cover.reason()))
}

fn unix_now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn random_boundary() -> String {
    generate_uuidv7().replace('-', "")
}

/// The person's library text sits between markers as material to read; their own words follow.
fn compose_messages(request: &AiRequest, loaded: &[LoadedSource], boundary: &str) -> Vec<Message> {
    let mut user = String::new();
    if !loaded.is_empty() {
        let mut material = String::new();
        for source in loaded {
            let detail = source
                .detail
                .as_deref()
                .map(|d| format!(", {d}"))
                .unwrap_or_default();
            material.push_str(&format!(
                "[{}: {}{detail}]\n{}\n\n",
                source.kind, source.title, source.text
            ));
        }
        user.push_str(&safety::data_block("MATERIAL", boundary, &material));
    }
    user.push_str("Request: ");
    user.push_str(request.words.trim());
    let system = if request.feature.id == "writing" {
        prompts::WRITING_SYSTEM
    } else {
        prompts::SAMPLE_SYSTEM
    };
    vec![
        Message {
            role: Role::System,
            content: system.to_string(),
        },
        Message {
            role: Role::User,
            content: user,
        },
    ]
}

fn exact_text(messages: &[Message]) -> String {
    messages
        .iter()
        .map(|m| format!("[{}]\n{}", m.role.as_str(), m.content))
        .collect::<Vec<_>>()
        .join("\n\n")
}

/// A rough size for the preview: about four bytes to a token.
fn estimate_tokens(body: &[u8]) -> u32 {
    u32::try_from(body.len().div_ceil(4)).unwrap_or(u32::MAX)
}

#[cfg(test)]
mod tests;
