// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! What drives the real gateway: a key, a transport, and the person's consent given the
//! way the screen gives it, by confirming the preview the gateway returned.
//!
//! Nothing here can send anything the gateway has not checked. The mock model is a debug-build
//! provider inside the app; a real model is reached through the app's own OpenAI provider with a
//! key read from the environment and a transport that stops at the budget.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use notebarn_lib::ai::chat::{self, AskInput, ChatMessage, ChatOutcome, ChatScope};
use notebarn_lib::ai::keys::{OpenAiKeyStore, OPENAI_KEY_ENTRY};
use notebarn_lib::ai::reading::{self, ReadingInput, ReadingOutcome, ReadingPart};
use notebarn_lib::ai::settings::{self, WorkspaceAiPatch};
use notebarn_lib::ai::transport::{
    ReqwestTransport, Transport, TransportError, TransportRequest, TransportResponse,
};
use notebarn_lib::ai::{AiError, AiGateway, Preview};
use notebarn_lib::secrets::{KeychainUnavailable, MemoryStore, SecretStore};
use serde_json::Value;

use crate::library::Library;

/// Dollars a real run may spend unless the person says otherwise (F-25), and the most it accepts.
pub const DEFAULT_BUDGET_USD: f64 = 1.0;
pub const MAX_BUDGET_USD: f64 = 5.0;

#[derive(Debug, Clone)]
pub enum Mode {
    /// The deterministic stand-in inside debug builds: proves the pipeline, says nothing about a
    /// real model.
    Mock,
    /// OpenAI, with the key in `NOTEBARN_EVAL_OPENAI_KEY`.
    Real { model: String, budget_micro: u64 },
}

impl Mode {
    pub fn from_env() -> Self {
        match std::env::var("NOTEBARN_EVAL_MODE").as_deref() {
            Ok("real") => {
                let budget: f64 = std::env::var("NOTEBARN_EVAL_BUDGET_USD")
                    .ok()
                    .and_then(|v| v.parse().ok())
                    .unwrap_or(DEFAULT_BUDGET_USD);
                assert!(
                    budget > 0.0 && budget <= MAX_BUDGET_USD,
                    "NOTEBARN_EVAL_BUDGET_USD must be above 0 and at most {MAX_BUDGET_USD}"
                );
                let model = std::env::var("NOTEBARN_EVAL_MODEL")
                    .unwrap_or_else(|_| notebarn_lib::ai::models::DEFAULT_MODEL.to_string());
                assert!(
                    notebarn_lib::ai::models::is_known(&model),
                    "{model} is not on the app's model list"
                );
                Self::Real {
                    model,
                    budget_micro: (budget * 1_000_000.0) as u64,
                }
            }
            Ok("mock") | Err(_) => Self::Mock,
            Ok(other) => panic!("NOTEBARN_EVAL_MODE is \"mock\" or \"real\", not {other:?}"),
        }
    }

    pub fn name(&self) -> &'static str {
        match self {
            Self::Mock => "mock",
            Self::Real { .. } => "real (own key)",
        }
    }
}

/// Dollars a million tokens cost, in millionths of a dollar (docs/ai.md, read 2026-12-01).
const PRICES: [(&str, u64, u64); 3] = [
    ("gpt-5-mini", 250_000, 2_000_000),
    ("gpt-5-nano", 50_000, 400_000),
    ("gpt-5", 1_250_000, 10_000_000),
];

pub fn price_of(model: &str) -> (u64, u64) {
    PRICES
        .iter()
        .find(|(prefix, _, _)| model.starts_with(prefix))
        .map_or((1_250_000, 10_000_000), |(_, i, o)| (*i, *o))
}

pub fn cost_micro(model: &str, input: u64, output: u64) -> u64 {
    let (pi, po) = price_of(model);
    (input * pi).div_ceil(1_000_000) + (output * po).div_ceil(1_000_000)
}

#[derive(Debug, Clone)]
pub struct Call {
    pub label: String,
    pub model: String,
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub cost_micro: u64,
}

/// What every request cost, and which action it was for.
#[derive(Default)]
pub struct Ledger {
    calls: Mutex<Vec<Call>>,
    label: Mutex<String>,
    stopped: AtomicBool,
}

impl Ledger {
    pub fn set_label(&self, label: &str) {
        *self.label.lock().expect("label") = label.to_string();
    }

    pub fn calls(&self) -> Vec<Call> {
        self.calls.lock().expect("calls").clone()
    }

    pub fn spent_micro(&self) -> u64 {
        self.calls().iter().map(|c| c.cost_micro).sum()
    }

    /// Whether the budget stopped a request.
    pub fn stopped(&self) -> bool {
        self.stopped.load(Ordering::SeqCst)
    }
}

/// Sends to OpenAI, counts what each call cost from the usage OpenAI reports, and refuses a
/// request whose worst case would take the run past its budget.
struct MeteredTransport {
    inner: Arc<dyn Transport>,
    ledger: Arc<Ledger>,
    budget_micro: u64,
}

/// A request's worst case: its bytes as if three bytes made a token (English is nearer four), and
/// every output token the request allows.
fn worst_case_micro(body: &[u8]) -> u64 {
    let parsed: Value = serde_json::from_slice(body).unwrap_or(Value::Null);
    let model = parsed["model"].as_str().unwrap_or("gpt-5");
    let output = parsed["max_output_tokens"].as_u64().unwrap_or(4_000);
    cost_micro(model, body.len() as u64 / 3, output)
}

#[async_trait]
impl Transport for MeteredTransport {
    async fn send(&self, request: TransportRequest) -> Result<TransportResponse, TransportError> {
        let worst = request.body().map_or(0, worst_case_micro);
        if self.ledger.spent_micro() + worst > self.budget_micro {
            self.ledger.stopped.store(true, Ordering::SeqCst);
            return Err(TransportError::Unreachable);
        }
        let response = self.inner.send(request).await?;
        if response.status == 200 {
            if let Ok(parsed) = serde_json::from_slice::<Value>(&response.body) {
                let model = parsed["model"].as_str().unwrap_or("gpt-5").to_string();
                let input = parsed["usage"]["input_tokens"].as_u64().unwrap_or(0);
                let output = parsed["usage"]["output_tokens"].as_u64().unwrap_or(0);
                let call = Call {
                    label: self.ledger.label.lock().expect("label").clone(),
                    cost_micro: cost_micro(&model, input, output),
                    model,
                    input_tokens: input,
                    output_tokens: output,
                };
                self.ledger.calls.lock().expect("calls").push(call);
            }
        }
        Ok(response)
    }
}

/// The mock model never reaches the network, and this proves it.
struct NoNetwork;

#[async_trait]
impl Transport for NoNetwork {
    async fn send(&self, _: TransportRequest) -> Result<TransportResponse, TransportError> {
        panic!("the mock evaluation tried to reach the network");
    }
}

/// The key, read from the environment of the person running the evaluation. It is never printed
/// and never written anywhere.
struct EnvKey(String);

impl SecretStore for EnvKey {
    fn get(&self, key: &str) -> Result<Option<String>, KeychainUnavailable> {
        Ok((key == OPENAI_KEY_ENTRY).then(|| self.0.clone()))
    }

    fn set(&self, _: &str, _: &str) -> Result<(), KeychainUnavailable> {
        Ok(())
    }

    fn delete(&self, _: &str) -> Result<(), KeychainUnavailable> {
        Ok(())
    }
}

pub struct Rig {
    pub gateway: AiGateway,
    pub ledger: Arc<Ledger>,
}

impl Rig {
    pub fn new(library: &Library, mode: &Mode, ledger: Arc<Ledger>) -> Self {
        match mode {
            Mode::Mock => Self::assemble(
                library,
                Arc::new(NoNetwork),
                Arc::new(MemoryStore::default()),
                None,
                ledger,
            ),
            Mode::Real {
                model,
                budget_micro,
            } => {
                let key = std::env::var("NOTEBARN_EVAL_OPENAI_KEY").unwrap_or_default();
                assert!(
                    !key.is_empty(),
                    "A real evaluation needs your OpenAI key in the NOTEBARN_EVAL_OPENAI_KEY                      environment variable of this terminal. Set it there; never paste it into                      a chat or a file."
                );
                Self::real(
                    library,
                    Arc::new(ReqwestTransport::new()),
                    Arc::new(EnvKey(key)),
                    model,
                    *budget_micro,
                    ledger,
                )
            }
        }
    }

    /// A real model behind a transport that stops at the budget. `inner` is OpenAI in a real run
    /// and a stand-in in the test that proves the stop.
    pub fn real(
        library: &Library,
        inner: Arc<dyn Transport>,
        keys: Arc<dyn SecretStore>,
        model: &str,
        budget_micro: u64,
        ledger: Arc<Ledger>,
    ) -> Self {
        let transport = Arc::new(MeteredTransport {
            inner,
            ledger: ledger.clone(),
            budget_micro,
        });
        Self::assemble(library, transport, keys, Some(model.to_string()), ledger)
    }

    /// `model` None means the mock provider inside the app (debug builds only).
    fn assemble(
        library: &Library,
        transport: Arc<dyn Transport>,
        keys: Arc<dyn SecretStore>,
        model: Option<String>,
        ledger: Arc<Ledger>,
    ) -> Self {
        let gateway = AiGateway::new(library.db.clone(), OpenAiKeyStore::new(keys), transport);
        #[cfg(debug_assertions)]
        let gateway = if model.is_none() {
            gateway.use_mock_provider()
        } else {
            gateway
        };
        #[cfg(not(debug_assertions))]
        assert!(
            model.is_some(),
            "the mock model only exists in debug builds; run the evaluation in the test profile"
        );
        settings::update_workspace(
            &library.db,
            &library.ws,
            &WorkspaceAiPatch {
                ai_enabled: Some(true),
                model,
                ..Default::default()
            },
        )
        .expect("the workspace settings");
        Self { gateway, ledger }
    }

    /// Whether the budget has stopped a request.
    pub fn out_of_budget(&self) -> bool {
        self.ledger.stopped()
    }

    /// Asks one question the way the panel does: start it, show the preview (kept, so the run can
    /// say what went out), and confirm it.
    pub async fn ask(
        &self,
        library: &Library,
        scope: ChatScope,
        question: &str,
    ) -> Result<(ChatMessage, Option<Preview>), AiError> {
        let input = AskInput {
            workspace_id: library.ws.clone(),
            thread_id: None,
            scope,
            question: question.to_string(),
        };
        match chat::ask(&self.gateway, &library.db, &library.runtime, input).await? {
            ChatOutcome::Answered { answer, .. } => Ok((answer, None)),
            ChatOutcome::NeedsConsent { preview } => {
                let confirmed =
                    chat::confirm(&self.gateway, &library.db, &preview.id, false).await?;
                match confirmed {
                    ChatOutcome::Answered { answer, .. } => Ok((answer, Some(preview))),
                    ChatOutcome::NeedsConsent { .. } => Err(AiError::Internal),
                }
            }
        }
    }

    /// Reading help for one file, the same way.
    pub async fn read(
        &self,
        library: &Library,
        attachment: &str,
        task: notebarn_lib::ai::reading::ReadingTask,
    ) -> Result<(ReadingPart, Option<Preview>), AiError> {
        let input = ReadingInput {
            workspace_id: library.ws.clone(),
            attachment_id: attachment.to_string(),
            task,
            part: 0,
            first_page: None,
            last_page: None,
        };
        match reading::run(&self.gateway, &library.db, input).await? {
            ReadingOutcome::Done { part } => Ok((part, None)),
            ReadingOutcome::NeedsConsent { preview, .. } => {
                match reading::confirm(&self.gateway, &library.db, &preview.id, false).await? {
                    ReadingOutcome::Done { part } => Ok((part, Some(preview))),
                    _ => Err(AiError::Internal),
                }
            }
            ReadingOutcome::Entries { .. } => Err(AiError::Internal),
        }
    }
}
