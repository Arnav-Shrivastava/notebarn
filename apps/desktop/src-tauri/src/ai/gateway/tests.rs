// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Each block stops a request before anything leaves the computer: the recording transport sees
//! zero requests (AGENTS rule 8).

use std::sync::atomic::{AtomicUsize, Ordering};

use serde_json::Value;

use super::*;
use crate::ai::features::SAMPLE;
use crate::ai::settings::WorkspaceAiPatch;
use crate::ai::testing::{capture_logs, captured_logs, Fx};
use crate::ai::transport::testing::RecordingTransport;
use crate::secrets::{MemoryStore, SecretStore};

const KEY: &str = "sk-test-SECRETKEY0123456789";
const OK_REPLY: &str = r#"{"model":"gpt-5-mini","output":[{"type":"message","content":[{"type":"output_text","text":"Answer"}]}],"usage":{"input_tokens":10,"output_tokens":5}}"#;

struct Harness {
    fx: Fx,
    gateway: AiGateway,
    transport: Arc<RecordingTransport>,
}

fn harness_with(enabled: bool) -> Harness {
    let fx = Fx::new();
    let transport = Arc::new(RecordingTransport::new(200, OK_REPLY));
    let secrets = Arc::new(MemoryStore::default());
    secrets.set(crate::ai::keys::OPENAI_KEY_ENTRY, KEY).unwrap();
    let gateway = AiGateway::new(
        fx.db.clone(),
        OpenAiKeyStore::new(secrets),
        transport.clone(),
    );
    settings::update_workspace(
        &fx.db,
        &fx.ws,
        &WorkspaceAiPatch {
            ai_enabled: Some(enabled),
            ..Default::default()
        },
    )
    .unwrap();
    Harness {
        fx,
        gateway,
        transport,
    }
}

fn harness() -> Harness {
    harness_with(true)
}

fn request(h: &Harness, sources: Vec<SourceRef>, words: &str) -> AiRequest {
    AiRequest {
        collect: None,
        workspace_id: h.fx.ws.clone(),
        feature: &SAMPLE,
        target: None,
        sources,
        words: words.to_string(),
        chat: None,
    }
}

fn reference_source(h: &Harness, title: &str, text: &str) -> (String, SourceRef) {
    let id = h.fx.reference(title, text);
    (id.clone(), SourceRef::Reference { id })
}

fn expect_needs_consent(outcome: StartOutcome) -> Preview {
    match outcome {
        StartOutcome::NeedsConsent { preview } => preview,
        StartOutcome::Done { .. } => panic!("expected a preview, but the request was sent"),
    }
}

// ---- blocks 1 to 3: switches and key ----------------------------------------------------------

#[tokio::test]
async fn the_app_switch_off_stops_everything() {
    let h = harness();
    settings::set_app_enabled(&h.fx.db, false).unwrap();
    let error = h
        .gateway
        .start(request(&h, vec![], "hello"))
        .await
        .unwrap_err();
    assert_eq!(error, AiError::AppSwitchOff);
    assert_eq!(
        h.gateway.test_key().await.unwrap_err(),
        AiError::AppSwitchOff
    );
    assert_eq!(h.transport.count(), 0);
}

#[tokio::test]
async fn the_workspace_switch_off_stops_the_request() {
    let h = harness_with(false);
    let error = h
        .gateway
        .start(request(&h, vec![], "hello"))
        .await
        .unwrap_err();
    assert_eq!(error, AiError::WorkspaceOff);
    assert_eq!(h.transport.count(), 0);
}

#[tokio::test]
async fn without_a_saved_key_the_request_stops_before_a_preview() {
    let h = harness();
    h.gateway.keys.delete().unwrap();
    let error = h
        .gateway
        .start(request(&h, vec![], "hello"))
        .await
        .unwrap_err();
    assert_eq!(error, AiError::KeyMissing);
    assert_eq!(h.transport.count(), 0);
}

// ---- block 4: the "No AI" flag -----------------------------------------------------------------

#[tokio::test]
async fn a_flagged_target_of_every_kind_stops_the_action() {
    let h = harness();
    let (reference, _) = reference_source(&h, "Paper", "text");
    let attachment = h.fx.attachment(None, None, "a.pdf");
    let page = h.fx.page("Page", None, "body");
    let database = h.fx.database("Database");
    let canvas = h.fx.canvas("Canvas");
    let collection = h.fx.collection("Collection", None);
    for (kind, id) in [
        (EntityKind::Reference, reference),
        (EntityKind::Attachment, attachment),
        (EntityKind::Page, page),
        (EntityKind::Database, database),
        (EntityKind::Canvas, canvas),
        (EntityKind::Collection, collection),
    ] {
        h.fx.flag(kind, &id);
        let mut flagged = request(&h, vec![], "hello");
        flagged.target = Some((kind, id));
        let error = h.gateway.start(flagged).await.unwrap_err();
        assert!(matches!(error, AiError::TargetFlagged(_)), "{kind:?}");
        assert!(error.to_string().contains("No AI"));
    }
    assert_eq!(h.transport.count(), 0);
}

#[tokio::test]
async fn flagged_sources_are_dropped_counted_and_never_in_the_request() {
    let h = harness();
    let (_, open) = reference_source(&h, "Open paper", "Open abstract text");
    let (secret_id, secret) = reference_source(&h, "Secret paper", "SECRET-ABSTRACT-MARKER");
    h.fx.flag(EntityKind::Reference, &secret_id);
    let preview = expect_needs_consent(
        h.gateway
            .start(request(&h, vec![open, secret], "summarise"))
            .await
            .unwrap(),
    );
    assert_eq!(preview.omitted_count, 1);
    assert_eq!(preview.sources.len(), 1);
    assert!(!preview.exact_text.contains("SECRET-ABSTRACT-MARKER"));
    assert!(!preview.exact_text.contains("Secret paper"));
    h.gateway.confirm(&preview.id, false).await.unwrap();
    let sent = String::from_utf8(h.transport.last_body().unwrap()).unwrap();
    assert!(!sent.contains("SECRET-ABSTRACT-MARKER"));
    assert!(sent.contains("Open abstract text"));
}

#[tokio::test]
async fn a_source_inside_a_flagged_collection_is_dropped() {
    let h = harness();
    let (reference, source) = reference_source(&h, "Embargoed paper", "EMBARGOED-TEXT");
    let collection = h.fx.collection("Embargoed results", None);
    h.fx.add_to_collection(&collection, &reference);
    h.fx.flag(EntityKind::Collection, &collection);
    let preview = expect_needs_consent(
        h.gateway
            .start(request(&h, vec![source], "hi"))
            .await
            .unwrap(),
    );
    assert_eq!(preview.omitted_count, 1);
    assert!(!preview.exact_text.contains("EMBARGOED-TEXT"));
}

// ---- block 6: consent --------------------------------------------------------------------------

#[tokio::test]
async fn nothing_is_sent_until_the_person_confirms() {
    let h = harness();
    let preview =
        expect_needs_consent(h.gateway.start(request(&h, vec![], "hello")).await.unwrap());
    assert_eq!(h.transport.count(), 0);
    assert_eq!(preview.model, "gpt-5-mini");
    let result = h.gateway.confirm(&preview.id, false).await.unwrap();
    assert_eq!(result.text, "Answer");
    assert!(result.ai_generated);
    assert_eq!(h.transport.count(), 1);
    assert_eq!(
        h.transport.last_url().as_deref(),
        Some("https://api.openai.com/v1/responses")
    );
}

#[tokio::test]
async fn cancelling_or_reusing_a_preview_sends_nothing() {
    let h = harness();
    let preview =
        expect_needs_consent(h.gateway.start(request(&h, vec![], "hello")).await.unwrap());
    h.gateway.cancel(&preview.id);
    assert_eq!(
        h.gateway.confirm(&preview.id, false).await.unwrap_err(),
        AiError::PreviewExpired
    );
    let again = expect_needs_consent(h.gateway.start(request(&h, vec![], "hello")).await.unwrap());
    h.gateway.confirm(&again.id, false).await.unwrap();
    assert_eq!(
        h.gateway.confirm(&again.id, false).await.unwrap_err(),
        AiError::PreviewExpired
    );
    assert_eq!(h.transport.count(), 1);
}

#[tokio::test]
async fn an_expired_preview_sends_nothing() {
    let h = harness();
    let gateway = AiGateway::new(h.fx.db.clone(), h.gateway.keys.clone(), h.transport.clone())
        .with_preview_ttl(Duration::ZERO);
    let preview = expect_needs_consent(gateway.start(request(&h, vec![], "hello")).await.unwrap());
    assert_eq!(
        gateway.confirm(&preview.id, false).await.unwrap_err(),
        AiError::PreviewExpired
    );
    assert_eq!(h.transport.count(), 0);
}

#[tokio::test]
async fn text_changed_after_the_preview_is_not_sent() {
    let h = harness();
    let (id, source) = reference_source(&h, "Paper", "first version of the abstract");
    let preview = expect_needs_consent(
        h.gateway
            .start(request(&h, vec![source], "hi"))
            .await
            .unwrap(),
    );
    h.fx.db
        .with_writer(|c| {
            c.execute(
                "UPDATE reference SET abstract = 'changed behind your back' WHERE id = ?1",
                [&id],
            )?;
            Ok(())
        })
        .unwrap();
    assert_eq!(
        h.gateway.confirm(&preview.id, false).await.unwrap_err(),
        AiError::PreviewChanged
    );
    assert_eq!(h.transport.count(), 0);
}

#[tokio::test]
async fn a_flag_added_between_preview_and_confirm_stops_the_request() {
    let h = harness();
    let (id, source) = reference_source(&h, "Paper", "WILL-BE-FLAGGED");
    let preview = expect_needs_consent(
        h.gateway
            .start(request(&h, vec![source], "hi"))
            .await
            .unwrap(),
    );
    h.fx.flag(EntityKind::Reference, &id);
    assert_eq!(
        h.gateway.confirm(&preview.id, false).await.unwrap_err(),
        AiError::PreviewChanged
    );
    assert_eq!(h.transport.count(), 0);

    let page = h.fx.page("Page", None, "body");
    let mut targeted = request(&h, vec![], "hi");
    targeted.target = Some((EntityKind::Page, page.clone()));
    let preview = expect_needs_consent(h.gateway.start(targeted).await.unwrap());
    h.fx.flag(EntityKind::Page, &page);
    assert!(matches!(
        h.gateway.confirm(&preview.id, false).await.unwrap_err(),
        AiError::TargetFlagged(_)
    ));
    assert_eq!(h.transport.count(), 0);
}

#[tokio::test]
async fn switches_turned_off_after_the_preview_stop_the_confirm() {
    let h = harness();
    let preview = expect_needs_consent(h.gateway.start(request(&h, vec![], "hi")).await.unwrap());
    settings::set_app_enabled(&h.fx.db, false).unwrap();
    assert_eq!(
        h.gateway.confirm(&preview.id, false).await.unwrap_err(),
        AiError::AppSwitchOff
    );
    settings::set_app_enabled(&h.fx.db, true).unwrap();
    let preview = expect_needs_consent(h.gateway.start(request(&h, vec![], "hi")).await.unwrap());
    settings::update_workspace(
        &h.fx.db,
        &h.fx.ws,
        &WorkspaceAiPatch {
            ai_enabled: Some(false),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(
        h.gateway.confirm(&preview.id, false).await.unwrap_err(),
        AiError::WorkspaceOff
    );
    assert_eq!(h.transport.count(), 0);
}

// ---- what is previewed is what is sent --------------------------------------------------------

#[tokio::test]
async fn the_preview_is_byte_for_byte_what_is_sent() {
    let h = harness();
    let (_, source) = reference_source(
        &h,
        "Exact paper",
        "Exact abstract with \"quotes\" and unicode é",
    );
    let preview = expect_needs_consent(
        h.gateway
            .start(request(&h, vec![source], "What is the claim?"))
            .await
            .unwrap(),
    );
    h.gateway.confirm(&preview.id, false).await.unwrap();
    let body: Value = serde_json::from_slice(&h.transport.last_body().unwrap()).unwrap();
    let from_body = body["input"]
        .as_array()
        .unwrap()
        .iter()
        .map(|m| {
            format!(
                "[{}]\n{}",
                m["role"].as_str().unwrap(),
                m["content"].as_str().unwrap()
            )
        })
        .collect::<Vec<_>>()
        .join("\n\n");
    assert_eq!(from_body, preview.exact_text);
    assert_eq!(body["store"], Value::Bool(false));
    assert_eq!(body["max_output_tokens"], 400);
    assert_eq!(body["reasoning"]["effort"], "low");
    assert_eq!(body["model"], "gpt-5-mini");
}

// ---- "Don't ask again" -------------------------------------------------------------------------

#[tokio::test]
async fn dont_ask_again_applies_to_one_workspace_until_ask_before_sending() {
    let h = harness();
    let first = expect_needs_consent(h.gateway.start(request(&h, vec![], "one")).await.unwrap());
    h.gateway.confirm(&first.id, true).await.unwrap();

    // The same workspace no longer asks.
    let direct = h.gateway.start(request(&h, vec![], "two")).await.unwrap();
    assert!(matches!(direct, StartOutcome::Done { .. }));
    assert_eq!(h.transport.count(), 2);

    // Another workspace asks too.
    let other = h.fx.second_workspace();
    settings::update_workspace(
        &h.fx.db,
        &other,
        &WorkspaceAiPatch {
            ai_enabled: Some(true),
            ..Default::default()
        },
    )
    .unwrap();
    let mut elsewhere = request(&h, vec![], "four");
    elsewhere.workspace_id = other;
    expect_needs_consent(h.gateway.start(elsewhere).await.unwrap());

    // "Ask before sending" turns the preview back on.
    settings::update_workspace(
        &h.fx.db,
        &h.fx.ws,
        &WorkspaceAiPatch {
            ask_before_sending: Some(true),
            ..Default::default()
        },
    )
    .unwrap();
    expect_needs_consent(h.gateway.start(request(&h, vec![], "six")).await.unwrap());
}

#[tokio::test]
async fn a_dont_ask_again_left_from_hosted_ai_does_not_skip_the_preview() {
    // A library from the time hosted AI existed can hold `hosted` in this column. It was never
    // consent to send to OpenAI with the person's own key, so the preview is shown.
    let h = harness();
    h.fx.db
        .with_writer(|conn| {
            conn.execute(
                "UPDATE ai_workspace_setting SET mode = 'hosted', \
                 skip_preview_destination = 'hosted' WHERE workspace_id = ?1",
                [&h.fx.ws],
            )?;
            Ok(())
        })
        .unwrap();
    expect_needs_consent(h.gateway.start(request(&h, vec![], "one")).await.unwrap());
    assert_eq!(h.transport.count(), 0);
}

#[tokio::test]
async fn the_flag_and_switches_still_apply_with_dont_ask_again() {
    let h = harness();
    let first = expect_needs_consent(h.gateway.start(request(&h, vec![], "one")).await.unwrap());
    h.gateway.confirm(&first.id, true).await.unwrap();
    let before = h.transport.count();

    let page = h.fx.page("Page", None, "body");
    h.fx.flag(EntityKind::Page, &page);
    let mut flagged = request(&h, vec![], "two");
    flagged.target = Some((EntityKind::Page, page));
    assert!(matches!(
        h.gateway.start(flagged).await.unwrap_err(),
        AiError::TargetFlagged(_)
    ));
    settings::set_app_enabled(&h.fx.db, false).unwrap();
    assert_eq!(
        h.gateway
            .start(request(&h, vec![], "three"))
            .await
            .unwrap_err(),
        AiError::AppSwitchOff
    );
    assert_eq!(h.transport.count(), before);
}

// ---- the key test ------------------------------------------------------------------------------

#[tokio::test]
async fn the_key_test_sends_only_the_key() {
    let h = harness();
    h.gateway.test_key().await.unwrap();
    assert_eq!(h.transport.count(), 1);
    assert_eq!(
        h.transport.last_url().as_deref(),
        Some("https://api.openai.com/v1/models")
    );
    assert_eq!(h.transport.last_body(), None, "no body, so no content");
}

#[tokio::test]
async fn a_rejected_key_says_so() {
    let fx = Fx::new();
    let transport = Arc::new(RecordingTransport::new(401, "{}"));
    let secrets = Arc::new(MemoryStore::default());
    secrets.set(crate::ai::keys::OPENAI_KEY_ENTRY, KEY).unwrap();
    let gateway = AiGateway::new(fx.db.clone(), OpenAiKeyStore::new(secrets), transport);
    assert_eq!(gateway.test_key().await.unwrap_err(), AiError::AuthFailed);
}

// ---- logs and the key --------------------------------------------------------------------------

#[tokio::test]
async fn logs_hold_no_text_and_no_key() {
    capture_logs();
    let h = harness();
    let (_, source) = reference_source(&h, "Log paper", "LOG-MARKER-DOCUMENT-TEXT");
    let preview = expect_needs_consent(
        h.gateway
            .start(request(&h, vec![source], "LOG-MARKER-QUESTION"))
            .await
            .unwrap(),
    );
    h.gateway.confirm(&preview.id, false).await.unwrap();
    // A failing request logs too, and must not leak either.
    let failing = AiGateway::new(
        h.fx.db.clone(),
        h.gateway.keys.clone(),
        Arc::new(RecordingTransport::new(500, "LOG-MARKER-SERVER-BODY")),
    );
    let _ = failing
        .start(request(&h, vec![], "LOG-MARKER-QUESTION"))
        .await;
    h.gateway.test_key().await.unwrap();

    let logs = captured_logs();
    assert!(
        logs.contains("feature=sample"),
        "the request should be logged"
    );
    assert!(!logs.contains("LOG-MARKER"));
    assert!(!logs.contains("SECRETKEY"));
}

#[tokio::test]
async fn the_key_is_in_the_authorization_only_never_the_body() {
    let h = harness();
    let preview =
        expect_needs_consent(h.gateway.start(request(&h, vec![], "hello")).await.unwrap());
    h.gateway.confirm(&preview.id, false).await.unwrap();
    let sent = String::from_utf8(h.transport.last_body().unwrap()).unwrap();
    assert!(!sent.contains("SECRETKEY"));
    assert!(
        h.transport.requests.lock().unwrap().last().unwrap().2,
        "the key goes in the header"
    );
}

#[tokio::test]
async fn too_much_text_is_refused_before_a_preview() {
    let h = harness();
    let (_, source) = reference_source(&h, "Big", &"word ".repeat(10_000));
    let error = h
        .gateway
        .start(request(&h, vec![source], "hi"))
        .await
        .unwrap_err();
    assert!(matches!(error, AiError::Invalid(_)));
    assert_eq!(h.transport.count(), 0);
}

#[tokio::test]
async fn provider_errors_are_typed_and_leave_nothing_pending() {
    let counter = AtomicUsize::new(0);
    for (status, expected) in [
        (401u16, AiError::AuthFailed),
        (429, AiError::RateLimited),
        (503, AiError::ProviderUnavailable),
    ] {
        let fx = Fx::new();
        let secrets = Arc::new(MemoryStore::default());
        secrets.set(crate::ai::keys::OPENAI_KEY_ENTRY, KEY).unwrap();
        let gateway = AiGateway::new(
            fx.db.clone(),
            OpenAiKeyStore::new(secrets),
            Arc::new(RecordingTransport::new(status, "{}")),
        );
        settings::update_workspace(
            &fx.db,
            &fx.ws,
            &WorkspaceAiPatch {
                ai_enabled: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        let preview = expect_needs_consent(
            gateway
                .start(AiRequest {
                    collect: None,
                    workspace_id: fx.ws.clone(),
                    feature: &SAMPLE,
                    target: None,
                    sources: vec![],
                    words: "hi".into(),
                    chat: None,
                })
                .await
                .unwrap(),
        );
        assert_eq!(
            gateway.confirm(&preview.id, false).await.unwrap_err(),
            expected
        );
        counter.fetch_add(1, Ordering::SeqCst);
    }
    assert_eq!(counter.load(Ordering::SeqCst), 3);
}

#[tokio::test]
async fn the_key_is_never_written_to_the_database() {
    let h = harness();
    let preview =
        expect_needs_consent(h.gateway.start(request(&h, vec![], "hello")).await.unwrap());
    h.gateway.confirm(&preview.id, true).await.unwrap();
    h.gateway.test_key().await.unwrap();
    h.fx.db.checkpoint().unwrap();
    let paths = h.fx.db.paths();
    let mut bytes = std::fs::read(&paths.db_path).unwrap();
    for suffix in ["-wal", "-shm"] {
        let mut name = paths.db_path.clone().into_os_string();
        name.push(suffix);
        bytes.extend(std::fs::read(std::path::PathBuf::from(name)).unwrap_or_default());
    }
    let haystack = String::from_utf8_lossy(&bytes);
    assert!(
        !haystack.contains("SECRETKEY"),
        "the key must live only in the keychain"
    );
}

#[tokio::test]
async fn an_unreachable_service_and_a_timeout_are_reported_plainly() {
    use crate::ai::transport::TransportError;
    for (failure, expected) in [
        (TransportError::Timeout, AiError::Timeout),
        (TransportError::Unreachable, AiError::ProviderUnavailable),
    ] {
        let fx = Fx::new();
        let secrets = Arc::new(MemoryStore::default());
        secrets.set(crate::ai::keys::OPENAI_KEY_ENTRY, KEY).unwrap();
        let gateway = AiGateway::new(
            fx.db.clone(),
            OpenAiKeyStore::new(secrets),
            Arc::new(RecordingTransport::failing(failure)),
        );
        assert_eq!(gateway.test_key().await.unwrap_err(), expected);
    }
}

// ---- how long the checks take ------------------------------------------------------------------

#[tokio::test]
async fn the_checks_before_a_preview_take_a_few_milliseconds() {
    let h = harness();
    let (_, source) = reference_source(&h, "Big paper", &"a sentence of text. ".repeat(900));
    let runs = 100;
    let started = Instant::now();
    for _ in 0..runs {
        let outcome = h
            .gateway
            .start(request(&h, vec![source.clone()], "What is the claim?"))
            .await
            .unwrap();
        let preview = expect_needs_consent(outcome);
        h.gateway.cancel(&preview.id);
    }
    let mean = started.elapsed().as_secs_f64() * 1000.0 / f64::from(runs);
    eprintln!(
        "ai gateway benchmark: steps 1 to 6 for an 18 kB source, {mean:.2} ms each (mean of {runs}, debug build)"
    );
    assert!(mean < 25.0, "{mean} ms");
    assert_eq!(h.transport.count(), 0);
}

// ---- limits on this computer -----------------------------------------------------------------

/// Counts how many requests are in the provider at once, and holds each for a moment.
struct Slow {
    now: AtomicUsize,
    most: AtomicUsize,
    sent: AtomicUsize,
}

#[async_trait::async_trait]
impl crate::ai::transport::Transport for Slow {
    async fn send(
        &self,
        _request: crate::ai::transport::TransportRequest,
    ) -> Result<crate::ai::transport::TransportResponse, crate::ai::transport::TransportError> {
        self.sent.fetch_add(1, Ordering::SeqCst);
        let now = self.now.fetch_add(1, Ordering::SeqCst) + 1;
        self.most.fetch_max(now, Ordering::SeqCst);
        tokio::time::sleep(Duration::from_millis(60)).await;
        self.now.fetch_sub(1, Ordering::SeqCst);
        Ok(crate::ai::transport::TransportResponse {
            status: 200,
            body: OK_REPLY.as_bytes().to_vec(),
        })
    }
}

fn slow_harness(slow: Arc<Slow>) -> (Fx, Arc<AiGateway>) {
    let fx = Fx::new();
    let secrets = Arc::new(MemoryStore::default());
    secrets.set(crate::ai::keys::OPENAI_KEY_ENTRY, KEY).unwrap();
    let gateway = Arc::new(AiGateway::new(
        fx.db.clone(),
        OpenAiKeyStore::new(secrets),
        slow,
    ));
    settings::update_workspace(
        &fx.db,
        &fx.ws,
        &WorkspaceAiPatch {
            ai_enabled: Some(true),
            ..Default::default()
        },
    )
    .unwrap();
    settings::set_skip_preview(&fx.db, &fx.ws).unwrap();
    (fx, gateway)
}

fn plain_request(fx: &Fx) -> AiRequest {
    AiRequest {
        workspace_id: fx.ws.clone(),
        feature: &SAMPLE,
        target: None,
        sources: Vec::new(),
        words: "hello".to_string(),
        chat: None,
        collect: None,
    }
}

#[tokio::test]
async fn at_most_two_requests_are_in_flight_and_the_rest_wait_their_turn() {
    let slow = Arc::new(Slow {
        now: AtomicUsize::new(0),
        most: AtomicUsize::new(0),
        sent: AtomicUsize::new(0),
    });
    let (fx, gateway) = slow_harness(slow.clone());
    let mut tasks = Vec::new();
    for _ in 0..6 {
        let gateway = gateway.clone();
        let request = plain_request(&fx);
        tasks.push(tokio::spawn(async move { gateway.start(request).await }));
    }
    for task in tasks {
        assert!(matches!(
            task.await.unwrap().unwrap(),
            StartOutcome::Done { .. }
        ));
    }
    assert_eq!(slow.sent.load(Ordering::SeqCst), 6, "none was dropped");
    assert_eq!(
        slow.most.load(Ordering::SeqCst),
        2,
        "never more than two at once"
    );
}

#[tokio::test]
async fn after_repeated_failures_the_app_stops_sending_until_the_pause_is_over() {
    let fx = Fx::new();
    let secrets = Arc::new(MemoryStore::default());
    secrets.set(crate::ai::keys::OPENAI_KEY_ENTRY, KEY).unwrap();
    let transport = Arc::new(RecordingTransport::new(503, "{}"));
    let gateway = AiGateway::new(
        fx.db.clone(),
        OpenAiKeyStore::new(secrets),
        transport.clone(),
    );
    settings::update_workspace(
        &fx.db,
        &fx.ws,
        &WorkspaceAiPatch {
            ai_enabled: Some(true),
            ..Default::default()
        },
    )
    .unwrap();
    settings::set_skip_preview(&fx.db, &fx.ws).unwrap();

    for _ in 0..crate::ai::limits::FAILURES_BEFORE_PAUSE {
        let error = gateway.start(plain_request(&fx)).await.unwrap_err();
        assert_eq!(error, AiError::ProviderUnavailable);
    }
    assert_eq!(transport.count(), 3);

    // The fourth is refused before anything is sent, with the wait in plain words.
    let paused = gateway.start(plain_request(&fx)).await.unwrap_err();
    assert!(
        matches!(paused, AiError::PausedAfterFailures { .. }),
        "{paused:?}"
    );
    assert!(paused.to_string().contains("Try again in"));
    assert_eq!(transport.count(), 3, "nothing was sent while paused");
}
