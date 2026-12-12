// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The network audit (stage O1, requirement 6).
//!
//! Notebarn may contact only: (a) the scholarly services the person switched on, (b) the AI
//! provider the person chose, with their own key, and (c) the update check, only if the person
//! opted in (built in stage O7). Nothing else: no Notebarn server, no analytics, no crash reports.
//!
//! This test reads everything that can put a request on the wire and fails on anything outside
//! that list:
//!
//! 1. Only the allow-listed Rust modules may build a network client or open a socket, and each
//!    says what for. A request from any other file fails the test.
//! 2. Every internet host those modules name is in `net_hosts::HOSTS`, the list Settings, Online
//!    lookups shows. A host that is only stored or recognised must say so in `NOT_REQUESTED`.
//! 3. No dependency in `Cargo.toml` is a client, a socket crate, an updater, a telemetry or a
//!    crash-reporting crate that the audit has not allowed.
//! 4. The webview cannot reach anywhere: the content security policy allows only the app and its
//!    own IPC, and no capability grants the HTTP, WebSocket, shell or updater plugins.
//! 5. The front-end code makes no request of its own and names no web address except the ones
//!    listed here.
//! 6. No Notebarn server is named anywhere, because Notebarn runs none for the app.
//!
//! The audit itself is tested: [`a_forbidden_request_added_to_the_code_fails_the_audit`] feeds it
//! code that adds a request and a host, and checks it is caught.

use std::fs;
use std::path::{Path, PathBuf};

use notebarn_lib::net_hosts::{HOSTS, NOT_REQUESTED};

/// The Rust modules that may build a network client, and what each is for. A new module that makes
/// a request must be added here with its reason, and its hosts to `net_hosts::HOSTS`.
const NETWORK_MODULES: &[(&str, &str)] = &[
    (
        "update/mod.rs",
        "(c) the update check and download, only after the person turns update checks on",
    ),
    (
        "ai/transport.rs",
        "(b) the AI provider the person chose, with their own key",
    ),
    (
        "resolvers/transport.rs",
        "(a) the scholarly lookups the person switched on",
    ),
    (
        "retraction/download.rs",
        "(a) the public retraction list, only when the person asks or turns on the schedule",
    ),
    (
        "integrity/source_hints/doaj.rs",
        "(a) the DOAJ journal list, only when the person asks",
    ),
    (
        "integrity/checklist/probe.rs",
        "(a) the DOI and link check, only when the person presses Check",
    ),
    (
        "net_guard.rs",
        "(a) a PDF the person asks for: the open access address a lookup returned, or the one a \
         page saved from their browser passes along (host list entry connector_pdf)",
    ),
];

/// Words that mean a file opens a connection or builds a client.
const NETWORK_PRIMITIVES: &[&str] = &[
    "reqwest",
    "TcpStream",
    "UdpSocket",
    "hyper::",
    "ureq::",
    "surf::",
    "isahc",
    "attohttpc",
    "tungstenite",
    "WebSocket",
    "tauri_plugin_http",
    "tauri_plugin_updater",
    "tauri_plugin_websocket",
];

/// Dependencies that would add a way to reach the network, a telemetry or a crash-reporting
/// channel. `reqwest` is the one client, and the modules above are its only users.
const FORBIDDEN_CRATES: &[&str] = &[
    "ureq",
    "surf",
    "isahc",
    "attohttpc",
    "hyper-util",
    "tungstenite",
    "tokio-tungstenite",
    "tauri-plugin-http",
    "tauri-plugin-websocket",
    "tauri-plugin-shell",
    "sentry",
    "sentry-tauri",
    "posthog-rs",
    "segment",
    "mixpanel",
    "opentelemetry",
    "tracing-opentelemetry",
    "aws-sdk-s3",
    "rusoto_core",
    "firebase",
];

/// Hosts the front-end source may name. None is a request the app makes: the front end makes no
/// request of its own (see `FRONT_END_REQUESTS`) and the content security policy stops the page
/// loading anything but the app. Each is a name, a link the person opens in their own browser, an
/// example shown as placeholder text, or sample data in the browser-only mock.
const FRONT_END_HOSTS: &[(&str, &str)] = &[
    (
        "www.w3.org",
        "an XML or SVG namespace: a name, not a request",
    ),
    (
        "localhost",
        "the local development server of the browser tests",
    ),
    (
        "127.0.0.1",
        "the local development server of the browser tests",
    ),
    ("doi.org", "a DOI link opened in the person's browser"),
    ("api.openai.com", "named in the wording of the preview only"),
    (
        "github.com",
        "a link to the source, opened in the person's browser",
    ),
    (
        "notebarn.local",
        "a placeholder base for reading an in-app link, never requested",
    ),
    (
        "login.proxy.library.edu",
        "an example library proxy address shown as placeholder text",
    ),
    ("example.com", "sample data in the browser-only mock"),
    ("journals.aps.org", "sample data in the browser-only mock"),
];

/// Files that are test doubles for the Rust core in the browser. They hold sample data and make no
/// request; the packaged app never calls them.
fn is_browser_mock(relative: &str) -> bool {
    relative.ends_with("Mock.ts") || relative.ends_with("mockDatabase.ts")
}

/// Words in front-end code that make a request. A `fetch(` of one of the app's own files (a path
/// that starts with a single `/`) stays on the app's origin and is allowed.
const FRONT_END_REQUESTS: &[&str] = &[
    "XMLHttpRequest",
    "new WebSocket",
    "new EventSource",
    "sendBeacon",
    "navigator.serviceWorker",
    "importScripts(",
];

/// A Notebarn server of any kind. Notebarn runs none for the app.
const NOTEBARN_SERVERS: &[&str] = &["notebarn.in", "notebarn.app", "notebarn.com", "notebarn.io"];

fn manifest() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).to_path_buf()
}

fn files_under(dir: &Path, extensions: &[&str], out: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries {
        let path = entry.expect("entry").path();
        let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
        if path.is_dir() {
            if matches!(name, "node_modules" | "target" | "gen" | "dist") {
                continue;
            }
            files_under(&path, extensions, out);
        } else if path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| extensions.contains(&e))
        {
            out.push(path);
        }
    }
}

/// The part of a Rust file that ships: everything before the first `#[cfg(test)]`, and none of a
/// file that is only tests.
fn shipped_rust(path: &Path, text: &str) -> String {
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
    if name == "tests.rs" || path.components().any(|c| c.as_os_str() == "tests") {
        return String::new();
    }
    match text.find("#[cfg(test)]") {
        Some(at) => text[..at].to_string(),
        None => text.to_string(),
    }
}

fn is_comment(line: &str) -> bool {
    let line = line.trim_start();
    line.starts_with("//") || line.starts_with('*') || line.starts_with("/*")
}

/// Every host named by a web address on a line that is not a comment.
fn hosts_named(code: &str) -> Vec<String> {
    let mut found = Vec::new();
    for line in code.lines().filter(|l| !is_comment(l)) {
        for scheme in ["https://", "http://"] {
            let mut rest = line;
            while let Some(at) = rest.find(scheme) {
                rest = &rest[at + scheme.len()..];
                let end = rest
                    .find(|c: char| "/\"'` \\?#)>}{:".contains(c))
                    .unwrap_or(rest.len());
                let host = &rest[..end];
                if host.chars().any(|c| c.is_ascii_alphabetic()) {
                    found.push(host.to_ascii_lowercase());
                }
            }
        }
    }
    found
}

fn host_is_listed(host: &str) -> bool {
    let known = |candidate: &str| host == candidate || host.ends_with(&format!(".{candidate}"));
    HOSTS.iter().any(|h| known(h.host)) || NOT_REQUESTED.iter().any(|(h, _)| known(h))
}

fn is_network_module(relative: &str) -> bool {
    NETWORK_MODULES
        .iter()
        .any(|(module, _)| *module == relative)
}

/// What is wrong with one shipped Rust file: a network primitive outside the allowed modules, or a
/// host the list does not know. `relative` is the path under `src/`, with forward slashes.
fn audit_rust(relative: &str, shipped: &str) -> Vec<String> {
    let mut problems = Vec::new();
    for line in shipped.lines().filter(|l| !is_comment(l)) {
        if !is_network_module(relative) {
            for primitive in NETWORK_PRIMITIVES {
                if line.contains(primitive) {
                    problems.push(format!(
                        "src/{relative} uses `{primitive}`, which only the modules in \
                         NETWORK_MODULES may use"
                    ));
                }
            }
        }
    }
    for host in hosts_named(shipped) {
        if !host_is_listed(&host) {
            problems.push(format!(
                "src/{relative} names {host}, which is not in net_hosts::HOSTS or NOT_REQUESTED"
            ));
        }
        if NOTEBARN_SERVERS
            .iter()
            .any(|s| host == *s || host.ends_with(&format!(".{s}")))
        {
            problems.push(format!("src/{relative} names a Notebarn server: {host}"));
        }
    }
    problems
}

fn relative_to_src(path: &Path) -> String {
    path.strip_prefix(manifest().join("src"))
        .expect("under src")
        .to_string_lossy()
        .replace('\\', "/")
}

#[test]
fn only_the_listed_modules_make_requests_and_every_host_they_name_is_listed() {
    let mut files = Vec::new();
    files_under(&manifest().join("src"), &["rs"], &mut files);
    let mut problems = Vec::new();
    for path in files {
        let text = fs::read_to_string(&path).expect("read");
        problems.extend(audit_rust(
            &relative_to_src(&path),
            &shipped_rust(&path, &text),
        ));
    }
    assert!(
        problems.is_empty(),
        "The network audit failed. Notebarn may contact only the scholarly services the person \
         switched on, the AI provider they chose with their own key, and the opt-in update \
         check:\n{}",
        problems.join("\n")
    );
}

#[test]
fn every_listed_network_module_exists_and_really_makes_requests() {
    for (module, reason) in NETWORK_MODULES {
        let path = manifest().join("src").join(module);
        let text = fs::read_to_string(&path)
            .unwrap_or_else(|_| panic!("NETWORK_MODULES lists src/{module}, which does not exist"));
        assert!(
            NETWORK_PRIMITIVES.iter().any(|p| text.contains(p)),
            "src/{module} is allowed to make requests ({reason}) but does not; remove it from \
             NETWORK_MODULES so the allowance does not linger"
        );
    }
}

/// The forbidden crates a `Cargo.toml` depends on.
fn forbidden_dependencies(cargo: &str) -> Vec<String> {
    let mut in_dependencies = false;
    let mut problems = Vec::new();
    for line in cargo.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') {
            in_dependencies = trimmed.contains("dependencies");
            continue;
        }
        if !in_dependencies || trimmed.starts_with('#') {
            continue;
        }
        let name = trimmed
            .split(['=', ' '])
            .next()
            .unwrap_or("")
            .trim_matches('"');
        if FORBIDDEN_CRATES.contains(&name) {
            problems.push(format!("Cargo.toml depends on `{name}`"));
        }
    }
    problems
}

#[test]
fn no_dependency_adds_a_way_to_reach_the_network_that_the_audit_has_not_allowed() {
    let cargo = fs::read_to_string(manifest().join("Cargo.toml")).expect("read Cargo.toml");
    let problems = forbidden_dependencies(&cargo);
    assert!(
        problems.is_empty(),
        "A dependency that can reach the network, or report on the person, needs the founder's \
         approval and an entry in this audit:\n{}",
        problems.join("\n")
    );
    assert!(
        cargo.contains("reqwest ="),
        "reqwest is the one network client; if it moved, update this audit"
    );
}

#[test]
fn the_webview_can_reach_only_the_app_and_no_plugin_grants_it_the_network() {
    let config = fs::read_to_string(manifest().join("tauri.conf.json")).expect("read config");
    let csp_start = config.find("\"csp\"").expect("a content security policy");
    let csp_line = config[csp_start..].lines().next().expect("csp line");
    let connect = csp_line
        .split("connect-src")
        .nth(1)
        .expect("a connect-src rule")
        .split(';')
        .next()
        .unwrap_or("")
        .trim_end_matches(['"', ',']);
    for source in connect.split_whitespace() {
        assert!(
            matches!(source, "'self'" | "ipc:" | "http://ipc.localhost"),
            "connect-src allows {source}: the webview may reach only the app and its own IPC"
        );
    }
    assert!(
        csp_line.contains("default-src 'self'"),
        "the content security policy must start from default-src 'self'"
    );
    let without_ipc = csp_line.replace("http://ipc.localhost", "");
    assert!(
        !without_ipc.contains("https:")
            && !without_ipc.contains("http://")
            && !without_ipc.contains('*'),
        "the content security policy must not allow web addresses"
    );
    // Frames, plugins, form targets and the page's base address are switched off outright:
    // `base-uri` and `form-action` would otherwise be unlimited.
    for rule in [
        "object-src 'none'",
        "frame-src 'none'",
        "base-uri 'none'",
        "form-action 'none'",
        "frame-ancestors 'none'",
    ] {
        assert!(csp_line.contains(rule), "the policy must say {rule}");
    }
    // Without these a worker or a media element falls back to 'self' and cannot load anything
    // from the internet. Adding one is a decision for the founder.
    for rule in ["child-src", "script-src-elem", "worker-src", "media-src"] {
        assert!(
            !csp_line.contains(rule),
            "the content security policy adds {rule}: that can let a page load from the internet"
        );
    }

    let mut capabilities = Vec::new();
    files_under(
        &manifest().join("capabilities"),
        &["json"],
        &mut capabilities,
    );
    assert!(!capabilities.is_empty());
    for path in &capabilities {
        let text = fs::read_to_string(path).expect("read capability");
        let granted: serde_json::Value = serde_json::from_str(&text).expect("capability JSON");
        for permission in granted["permissions"].as_array().expect("permissions") {
            let name = permission.as_str().unwrap_or("an object with a scope");
            assert!(
                [
                    "core:event:default",
                    "core:window:allow-internal-toggle-maximize",
                    // macOS hides the title bar: the app's own top bar is how the window moves.
                    "core:window:allow-start-dragging",
                    "deep-link:default",
                    "notification:default",
                ]
                .contains(&name),
                "{} grants `{name}`: the page gets no new permission without a reason here",
                path.display()
            );
        }
    }
    let main = fs::read_to_string(manifest().join("capabilities/default.json"))
        .expect("read the main window's capability");
    assert!(
        main.contains("core:window:allow-start-dragging"),
        "the top bar asks to drag the window, so the main window needs the permission"
    );
    for path in capabilities {
        let text = fs::read_to_string(&path).expect("read capability");
        for plugin in ["http:", "websocket:", "shell:", "updater:"] {
            assert!(
                !text.contains(&format!("\"{plugin}")),
                "{} grants a `{plugin}` permission: the webview must not reach the network",
                path.display()
            );
        }
    }
}

/// True when `fetch(` at `at` is not a call of the page's own file (`fetch('/path')`).
fn fetch_leaves_the_app(line: &str, at: usize) -> bool {
    let before = line[..at].chars().next_back();
    if before.is_some_and(|c| c.is_alphanumeric() || c == '_') {
        return false;
    }
    let after = &line[at + "fetch(".len()..];
    let own_file = ["'/", "\"/", "`/"]
        .iter()
        .any(|start| after.starts_with(start) && !after[1..].starts_with("//"));
    !own_file
}

/// What is wrong with one front-end file: a request of its own, a host that is not on the list or
/// a Notebarn server. `relative` is the path under `apps/desktop/`.
fn audit_front_end(relative: &str, text: &str) -> Vec<String> {
    let mut problems = Vec::new();
    for line in text.lines().filter(|l| !is_comment(l)) {
        for request in FRONT_END_REQUESTS {
            if line.contains(request) {
                problems.push(format!("{relative} makes a request with `{request}`"));
            }
        }
        let mut from = 0;
        while let Some(found) = line[from..].find("fetch(") {
            let at = from + found;
            if fetch_leaves_the_app(line, at) {
                problems.push(format!(
                    "{relative} calls fetch on something other than the app's own file"
                ));
            }
            from = at + "fetch(".len();
        }
    }
    for host in hosts_named(text) {
        let known = |candidate: &str| host == candidate || host.ends_with(&format!(".{candidate}"));
        if !FRONT_END_HOSTS.iter().any(|(h, _)| known(h)) {
            problems.push(format!("{relative} names the host {host}"));
        }
        if NOTEBARN_SERVERS.iter().any(|server| known(server)) {
            problems.push(format!("{relative} names a Notebarn server: {host}"));
        }
    }
    problems
}

#[test]
fn the_front_end_makes_no_request_of_its_own_and_names_no_unlisted_address() {
    let root = manifest().join("..");
    let mut files = Vec::new();
    files_under(&root.join("src"), &["ts", "tsx", "css"], &mut files);
    files.push(root.join("index.html"));
    files.sort();
    let mut problems = Vec::new();
    for path in files {
        let relative = path
            .strip_prefix(&root)
            .unwrap_or(&path)
            .to_string_lossy()
            .replace('\\', "/");
        // Tests are not shipped code, and the browser mocks are test doubles with sample data.
        if relative.ends_with(".test.ts")
            || relative.ends_with(".test.tsx")
            || is_browser_mock(&relative)
        {
            continue;
        }
        let text = fs::read_to_string(&path).expect("read");
        problems.extend(audit_front_end(&relative, &text));
    }
    assert!(
        problems.is_empty(),
        "The front end must not reach the network:\n{}",
        problems.join("\n")
    );
}

#[test]
fn the_update_configuration_names_only_this_projects_releases_over_https() {
    let config = fs::read_to_string(manifest().join("tauri.conf.json")).expect("read config");
    let json: serde_json::Value = serde_json::from_str(&config).expect("valid JSON");
    let updater = &json["plugins"]["updater"];
    assert_eq!(
        updater["endpoints"],
        serde_json::json!([
            "https://github.com/Arnav-Shrivastava/notebarn/releases/latest/download/latest.json"
        ])
    );
    // Only the update key's public half is here, and a signature must name its version.
    assert!(updater["pubkey"].as_str().is_some_and(|key| key.len() > 40));
    assert_eq!(
        updater["requireSignedVersion"],
        serde_json::Value::Bool(true)
    );
    for insecure in [
        "dangerousInsecureTransportProtocol",
        "dangerousAcceptInvalidCerts",
        "dangerousAcceptInvalidHostnames",
        "allowDowngrades",
    ] {
        assert!(
            updater.get(insecure).is_none(),
            "{insecure} is for test builds only"
        );
    }
    for host in hosts_named(&config) {
        assert!(
            !NOTEBARN_SERVERS
                .iter()
                .any(|server| host == *server || host.ends_with(&format!(".{server}"))),
            "tauri.conf.json names {host}"
        );
    }
}

#[test]
fn a_forbidden_request_added_to_the_code_fails_the_audit() {
    // A file outside the allowed modules that builds a client: caught.
    let sneaky = r#"
        pub fn report() {
            let _ = reqwest::blocking::get("https://stats.example-tracker.test/collect");
        }
    "#;
    let problems = audit_rust("notes/report.rs", sneaky);
    assert!(
        problems.iter().any(|p| p.contains("uses `reqwest`")),
        "a request from another file must fail: {problems:?}"
    );
    assert!(
        problems
            .iter()
            .any(|p| p.contains("stats.example-tracker.test")),
        "an unlisted host must fail: {problems:?}"
    );

    // An allowed module that names a host the list does not know: caught.
    let wrong_host = r#"const URL: &str = "https://analytics.example-tracker.test/v1";"#;
    assert!(!audit_rust("ai/transport.rs", wrong_host).is_empty());

    // A Notebarn server: caught.
    let ours = r#"const URL: &str = "https://notebarn.in/v1/session";"#;
    assert!(
        audit_rust("ai/transport.rs", ours)
            .iter()
            .any(|p| p.contains("Notebarn server")),
        "a Notebarn server must fail"
    );

    // A telemetry or updater crate added to Cargo.toml: caught.
    let manifest_text =
        "[dependencies]\nserde = \"1\"\nsentry = \"0.34\"\n[dev-dependencies]\nureq = \"2\"\n";
    assert_eq!(forbidden_dependencies(manifest_text).len(), 2);

    // A socket opened in a file that is not allowed: caught.
    let socket = "let _s = std::net::TcpStream::connect(\"example.test:80\");";
    assert!(!audit_rust("db/export.rs", socket).is_empty());

    // The front end: a fetch, an XHR, a WebSocket and an unlisted address are each caught.
    for forbidden in [
        "await fetch('https://stats.example-tracker.test/collect', { method: 'POST' });",
        "const r = await fetch(address);",
        "const x = new XMLHttpRequest();",
        "const s = new WebSocket('wss://sync.example-tracker.test');",
        "navigator.sendBeacon('/ping');",
        "const u = 'https://cdn.example-tracker.test/lib.js';",
        "const a = 'https://www.notebarn.in/account';",
    ] {
        assert!(
            !audit_front_end("src/lib/x.ts", forbidden).is_empty(),
            "the front-end audit missed: {forbidden}"
        );
    }

    // And the code the audit is meant to allow passes.
    let fine = r#"
        // https://api.openai.com is named in a comment
        pub fn go(client: &reqwest::Client) {}
    "#;
    assert!(audit_rust("ai/transport.rs", fine).is_empty());
    assert!(audit_front_end("src/lib/x.ts", "const link = 'https://doi.org/10.1/x';").is_empty());
    // A fetch of one of the app's own files stays on its origin.
    assert!(audit_front_end("src/lib/x.ts", "await fetch('/fixtures/a.pdf');").is_empty());
    // A name that only ends in "fetch(" is not a call to fetch.
    assert!(audit_front_end("src/lib/x.ts", "await prefetch(address);").is_empty());
}
