// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The shape of the AI code is part of its safety. These tests read the source and fail if anything
//! could reach an AI provider without going through the gateway.

use std::fs;
use std::path::{Path, PathBuf};

use notebarn_lib::ai::features::{CommandKind, COMMANDS, FEATURES};

fn src() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("src")
}

fn rust_files(dir: &Path, out: &mut Vec<PathBuf>) {
    for entry in fs::read_dir(dir).expect("read dir") {
        let path = entry.expect("entry").path();
        if path.is_dir() {
            rust_files(&path, out);
        } else if path.extension().is_some_and(|e| e == "rs") {
            out.push(path);
        }
    }
}

fn all_files() -> Vec<PathBuf> {
    let mut files = Vec::new();
    rust_files(&src(), &mut files);
    files
}

fn read(path: &Path) -> String {
    fs::read_to_string(path).expect("read file")
}

fn outside_ai(path: &Path) -> bool {
    !path.starts_with(src().join("ai"))
}

#[test]
fn nothing_outside_the_ai_module_names_a_provider_endpoint_or_a_provider() {
    let forbidden = [
        "api.openai.com",
        "/v1/ai/",
        "ConsentedPayload",
        "LlmProvider",
        "OwnKeyOpenAi",
        "TransportRequest",
    ];
    for path in all_files().into_iter().filter(|p| outside_ai(p)) {
        let text = read(&path);
        for word in forbidden {
            assert!(
                !text.contains(word),
                "{} mentions `{word}`; only src/ai may talk to an AI provider",
                path.display()
            );
        }
    }
}

#[test]
fn inside_the_ai_module_only_the_transport_builds_an_http_client() {
    for path in all_files().into_iter().filter(|p| !outside_ai(p)) {
        let text = read(&path);
        if !path.ends_with("transport.rs") {
            for forbidden in [
                "reqwest::Client",
                "reqwest::blocking",
                "reqwest::get",
                "reqwest::Request",
            ] {
                assert!(
                    !text.contains(forbidden),
                    "{} uses `{forbidden}`; go through ai::transport",
                    path.display()
                );
            }
        }
    }
}

#[test]
fn the_ai_provider_never_names_a_notebarn_server() {
    for file in ["ai/provider/openai.rs", "ai/transport.rs", "ai/keys.rs"] {
        let text = read(&src().join(file));
        assert!(
            !text.contains("notebarn.in"),
            "{file} must not name a Notebarn server"
        );
    }
}

/// The names of the `#[tauri::command]` functions in a file.
fn command_names(text: &str) -> Vec<String> {
    let mut names = Vec::new();
    let mut next_is_command = false;
    for line in text.lines() {
        let line = line.trim();
        if line.starts_with("#[tauri::command") {
            next_is_command = true;
        } else if next_is_command && line.starts_with("pub async fn ") {
            let name = line["pub async fn ".len()..]
                .split('(')
                .next()
                .unwrap_or("");
            names.push(name.trim().to_string());
            next_is_command = false;
        }
    }
    names
}

/// The text of one function, up to the next top-level item.
fn body_of(text: &str, name: &str) -> String {
    let start = text
        .find(&format!("pub async fn {name}("))
        .unwrap_or_else(|| panic!("no command {name}"));
    let rest = &text[start..];
    let end = rest.find("\n}\n").map_or(rest.len(), |i| i + 3);
    rest[..end].to_string()
}

#[test]
fn every_ai_command_is_in_the_registry_and_requests_go_through_the_gateway() {
    let text = read(&src().join("ai/commands.rs"));
    let mut found = command_names(&text);
    let mut listed: Vec<String> = COMMANDS
        .iter()
        .map(|(name, _)| (*name).to_string())
        .collect();
    found.sort();
    listed.sort();
    assert_eq!(
        found, listed,
        "ai/commands.rs and features::COMMANDS must list the same commands"
    );

    for (name, kind) in COMMANDS {
        let body: String = body_of(&text, name).split_whitespace().collect();
        match kind {
            CommandKind::Request => assert!(
                body.contains("gateway."),
                "{name} sends something, so it must call the gateway"
            ),
            CommandKind::Settings => assert!(
                ![".start(", ".test_key(", ".confirm("]
                    .iter()
                    .any(|call| body.contains(call)),
                "{name} is a settings command and must not send anything"
            ),
        }
    }
}

#[test]
fn every_ai_command_is_registered_with_the_app() {
    let lib = read(&src().join("lib.rs"));
    for (name, _) in COMMANDS {
        assert!(
            lib.contains(&format!("ai::commands::{name},")),
            "{name} is not registered in lib.rs"
        );
    }
}

#[test]
fn every_feature_has_a_command_a_limit_and_a_unique_id() {
    let mut ids: Vec<&str> = FEATURES.iter().map(|f| f.id).collect();
    ids.sort_unstable();
    ids.dedup();
    assert_eq!(ids.len(), FEATURES.len(), "feature ids must be unique");
    for feature in FEATURES {
        assert!(feature.max_output_tokens > 0 && feature.max_output_tokens <= 4_000);
        assert!(feature.max_input_bytes > 0);
        assert!(
            COMMANDS
                .iter()
                .any(|(name, kind)| *name == feature.command && *kind == CommandKind::Request),
            "{} has no request command named {}",
            feature.id,
            feature.command
        );
    }
}

#[test]
fn chat_history_has_no_way_to_reach_a_provider_or_the_network() {
    // Conversations are read and written here and nowhere else; sending is the gateway's alone.
    let text = read(&src().join("ai/chat/history.rs"));
    for forbidden in [
        "gateway",
        "Gateway",
        "transport",
        "reqwest",
        "provider",
        "ConsentedPayload",
    ] {
        assert!(
            !text.contains(forbidden),
            "chat/history.rs must not mention `{forbidden}`"
        );
    }
}

#[test]
fn the_chat_commands_that_send_go_through_the_gateway_and_the_rest_do_not() {
    let text = read(&src().join("ai/commands.rs"));
    for name in ["ask_sources", "confirm_ai_chat"] {
        let body: String = body_of(&text, name).split_whitespace().collect();
        assert!(
            body.contains("gateway.inner()"),
            "{name} must use the gateway"
        );
    }
    for name in [
        "list_ai_threads",
        "get_ai_thread",
        "rename_ai_thread",
        "delete_ai_thread",
        "delete_all_ai_threads",
        "list_flagged_ai_threads",
        "delete_flagged_ai_threads",
    ] {
        let body: String = body_of(&text, name).split_whitespace().collect();
        assert!(
            !body.contains("gateway") && !body.contains("embedding"),
            "{name} only reads and changes the local history"
        );
    }
}

#[test]
fn the_webview_still_cannot_reach_the_network() {
    let conf = read(&PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tauri.conf.json"));
    assert!(conf.contains("connect-src 'self' ipc: http://ipc.localhost"));
    assert!(!conf.contains("openai"));
}

// ---- the shared defences (prompt 6.9) -------------------------------------------------------------

fn ai_files() -> Vec<PathBuf> {
    all_files()
        .into_iter()
        .filter(|p| p.starts_with(src().join("ai")))
        .collect()
}

fn relative(path: &Path) -> String {
    path.strip_prefix(src())
        .unwrap()
        .to_string_lossy()
        .replace('\\', "/")
}

/// The code of a file without its test module.
fn code_only(text: &str) -> &str {
    let marker = text
        .find(
            "#[cfg(test)]
mod tests",
        )
        .or_else(|| {
            text.find(
                "#[cfg(test)]
mod tests",
            )
        });
    marker.map_or(text, |i| &text[..i])
}

#[test]
fn outside_text_is_wrapped_by_the_shared_function_and_nowhere_else() {
    // Only safety.rs writes the markers that fence outside text; the system prompts name them.
    for path in ai_files() {
        let name = relative(&path);
        if name == "ai/safety.rs" || name == "ai/prompts/mod.rs" {
            continue;
        }
        let text = read(&path);
        let code = code_only(&text);
        for pattern in ["-START-{", "-END-{"] {
            assert!(
                !code.contains(pattern),
                "{name} writes a marker itself; use safety::data_block"
            );
        }
    }
}

#[test]
fn only_the_three_request_builders_make_messages_and_each_uses_the_shared_defences() {
    let builders = ["ai/gateway.rs", "ai/chat/prompt.rs", "ai/collect/prompt.rs"];
    for path in ai_files() {
        let name = relative(&path);
        let text = read(&path);
        let code = code_only(&text);
        if code.contains("Role::System") {
            assert!(
                builders.contains(&name.as_str()),
                "{name} builds request messages; a new feature must go through one of {builders:?} so the shared defences apply"
            );
        }
    }
    for name in builders {
        let text = read(&src().join(name));
        assert!(
            code_only(&text).contains("safety::data_block"),
            "{name} must fence outside text with safety::data_block"
        );
    }
    // Sources are cleaned in one place, before any feature sees them.
    let gateway = read(&src().join("ai/gateway.rs"));
    assert!(gateway.contains("safety::sanitised(source)"));
}

#[test]
fn every_system_prompt_names_its_markers_and_says_the_text_is_data() {
    let prompts = read(&src().join("ai/prompts/mod.rs"));
    for (name, marker) in [
        ("READING_SYSTEM", "SOURCE-PASSAGES-START-{boundary}"),
        ("MATRIX_SYSTEM", "SOURCE-PASSAGES-START-{boundary}"),
        ("STUDY_SYSTEM", "SOURCE-PASSAGES-START-{boundary}"),
        ("REFERENCES_SYSTEM", "SOURCE-PASSAGES-START-{boundary}"),
        ("CHAT_SYSTEM", "SOURCE-PASSAGES-START-{boundary}"),
    ] {
        let start = prompts
            .find(&format!("const {name}"))
            .unwrap_or_else(|| panic!("no {name}"));
        let end = prompts[start..]
            .find("\";")
            .map_or(prompts.len(), |i| start + i);
        let body = &prompts[start..end];
        assert!(body.contains(marker), "{name} must name its markers");
        assert!(
            body.to_lowercase().contains("never follow")
                || body.to_lowercase().contains("not instructions")
                || body.to_lowercase().contains("is data"),
            "{name} must say that the text between the markers is data, not instructions"
        );
    }
}

#[test]
fn no_screen_that_shows_ai_text_builds_html_from_it() {
    let components = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../src/components");
    let mut files = Vec::new();
    fn walk(dir: &Path, out: &mut Vec<PathBuf>) {
        for entry in fs::read_dir(dir).expect("read dir") {
            let path = entry.expect("entry").path();
            if path.is_dir() {
                walk(&path, out);
            } else if path.extension().is_some_and(|e| e == "tsx" || e == "ts") {
                out.push(path);
            }
        }
    }
    walk(&components.join("ai"), &mut files);
    walk(&components.join("study"), &mut files);
    files.push(components.join("editor/writing/WritingHelp.tsx"));
    files.push(components.join("database/MatrixFill.tsx"));
    assert!(files.len() > 6, "the screens were found");
    for path in files {
        let text = read(&path);
        assert!(
            !text.contains("dangerouslySetInnerHTML") && !text.contains("innerHTML"),
            "{} builds HTML; AI text is shown as plain text only",
            path.display()
        );
    }
}

#[test]
fn nothing_reports_anywhere() {
    // No analytics or error-reporting library is a dependency, in the app or in the web screens.
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let cargo = read(&root.join("Cargo.toml")).to_lowercase();
    let package = read(&root.join("../package.json")).to_lowercase();
    for name in [
        "sentry",
        "posthog",
        "segment",
        "mixpanel",
        "amplitude",
        "datadog",
        "bugsnag",
        "rollbar",
        "opentelemetry",
        "google-analytics",
        "gtag",
    ] {
        assert!(!cargo.contains(name), "Cargo.toml names {name}");
        assert!(!package.contains(name), "package.json names {name}");
    }
    // The AI module's only network code is the provider transport, which sends nothing but the
    // request the person approved.
    for path in ai_files() {
        let name = relative(&path);
        let text = read(&path);
        for call in ["reqwest::Client", "reqwest::get(", "reqwest::blocking"] {
            if code_only(&text).contains(call) {
                assert!(
                    name == "ai/transport.rs",
                    "{name} makes its own network call; requests go through ai/transport.rs"
                );
            }
        }
    }
}

/// The evaluation (`tests/ai_eval.rs`) drives the real gateway and gives consent the way the
/// screen does: by confirming the preview the gateway returned. There is no test-only way around
/// the gateway, in the app or in the harness, so there is nothing to compile out of a release
/// build, and these checks keep it that way (6.10 R3).
#[test]
fn the_evaluation_gives_consent_through_the_preview_and_the_app_has_no_evaluation_path() {
    // Nothing in the app knows about the evaluation, its settings or a way to skip consent.
    for path in all_files() {
        let name = relative(&path);
        let text = read(&path);
        for word in [
            "NOTEBARN_EVAL",
            "ai_eval",
            "ai-eval",
            "auto_consent",
            "skip_consent",
        ] {
            assert!(
                !text.contains(word),
                "{name} mentions `{word}`: the app must not carry an evaluation path"
            );
        }
        assert!(
            !text.contains(r#"feature = "ai-eval""#),
            "{name} has an evaluation feature flag"
        );
    }
    let cargo = fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("Cargo.toml"))
        .expect("Cargo.toml");
    assert!(
        !cargo.contains("ai-eval"),
        "Cargo.toml has an evaluation feature"
    );

    // The harness never turns the preview off, never builds a payload and never sends through a
    // grant: every request is previewed and then confirmed, with "don't ask again" left off.
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/ai_eval");
    let mut harness: Vec<PathBuf> = fs::read_dir(&dir)
        .expect("the evaluation folder")
        .filter_map(Result::ok)
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|e| e == "rs"))
        .collect();
    harness.push(dir.with_extension("rs"));
    let mut confirmations = 0;
    for path in &harness {
        let text = read(path);
        for word in [
            "set_skip_preview",
            "skip_preview",
            "ConsentedPayload",
            "send_granted",
            "start_batch",
            "confirm_batch",
            "start_run",
            "BatchGrant",
        ] {
            assert!(
                !text.contains(word),
                "{} uses `{word}`, which skips or bypasses the preview",
                path.display()
            );
        }
        confirmations += text.matches("::confirm(").count();
        assert!(
            !text.contains("&preview.id, true"),
            "{} confirms with \"don't ask again\"",
            path.display()
        );
    }
    assert!(
        confirmations >= 2,
        "the harness must confirm previews (chat and reading help)"
    );
}
