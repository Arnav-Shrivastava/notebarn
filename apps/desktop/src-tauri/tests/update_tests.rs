// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The update check against a server on this computer: what it sends, and that a changed
//! installer or a changed manifest is refused before anything could be installed.
//!
//! The key pair below was made for these tests and its private half was thrown away. It signs
//! nothing anyone installs.

use std::path::Path;
use std::sync::{Arc, Mutex};

use serde_json::json;
use tauri::test::{mock_builder, mock_context, noop_assets, MockRuntime};
use tauri::App;

use notebarn_lib::error::UserSafeError;

use notebarn_lib::update::settings::{Channel, UpdateSettings};
use notebarn_lib::update::{
    check, current_mode, download, mode_of, plugin, vet, Mode, UpdateError, IN_APP_INSTALL,
};
use url::Url;

const INSTALLER: &[u8] = b"MZ fake installer for the update tests";
const NOT_A_PROGRAM: &[u8] = b"not a program at all";
const TEST_KEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDNBQ0QyMzFCN0I0NTIxQUQKUldTdElVVjdHeVBOT3BuSjZkQWhXSEpYY3VuQlNjWVozQUZYVFZSc2YvVnptbUtFU1F1WXphVnYK";
/// `INSTALLER`, signed for version 9.9.9.
const SIGNED_9_9_9: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVTdElVVjdHeVBOT3BjSCt5eUV1cDNxems4M1dSMEJMM0dSelZORDVsZy9sczVlZzVJL2FqNzlIdFFnamVVeGVHMEZOc0JPdWl5UkM0SEpVN0R0M3NIRlAxN1hKdVROcUFVPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk3MDAwMDg1CWZpbGU6aW5zdGFsbGVyLmJpbgl2ZXJzaW9uOjkuOS45CmNvZDNjRnlaNHBoY1JydkpkNkxMRWZhd1hNdHFveWhaQjdkd2gxcU4vNVdnNFJMZENKUm5YVXlJZjFiOEEvOExzZnRoaGRha1FESEZmTWdLY3Y0R0N3PT0K";
/// `INSTALLER`, signed for version 0.0.9.
const SIGNED_0_0_9: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVTdElVVjdHeVBOT3U1c0VlZnRuTW9BSERKTUJiNlk1MFRtZFdlSTN4MUVFVzY2b1M0VWNudzRWYXVHRzlMR1VjOU1mUlEvcksyQkRlTlM4UGVhZVJkcFJxMlVITThocUFnPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk3MDAwMDg3CWZpbGU6aW5zdGFsbGVyLmJpbgl2ZXJzaW9uOjAuMC45Ckw3U0tzbURiOFJObHVYN1lBbHBBVnZyRTNGSzA5eU5VbkQxZ3FSZTNCNWIxTnFzL2VhU2lMRnFNZDkwSGxUbVRURTk4K0VvaElDVmdEQTFNV3MrOUNBPT0K";
/// `NOT_A_PROGRAM`, signed for version 9.9.9.
const SIGNED_PAGE: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVTdElVVjdHeVBOT2p0M1NHTXNHcFZ1MHBVU1UzUzkwQjUwVXNLOGlHUDRIdGpxUzNQVEg5MEwzWVhtM3NwMDFYVDV6NFVFdW9ld2xRNFV3UnFBajZBa2pPUDhzNW13WlFnPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk3MDAwMDg4CWZpbGU6cGFnZS5iaW4JdmVyc2lvbjo5LjkuOQpKRlFobU9TMUlyRExTMVRIVi9qajZUUVk5eG1uV0Jra1liVkI0bTVKNWNBQWE0LzY5VHQ2TEpLNjhoOTJhQkd4QzZ2Y2thMUU4RmRuQ1dTdjA2c3ZBUT09Cg==";

/// One request as the server received it.
#[derive(Debug, Clone)]
struct Seen {
    path: String,
    headers: Vec<(String, String)>,
}

struct Server {
    base: String,
    seen: Arc<Mutex<Vec<Seen>>>,
}

/// What the server hands out: a manifest announcing `version` with `signature`, and `bytes`.
struct Release {
    version: &'static str,
    signature: &'static str,
    bytes: &'static [u8],
}

const GENUINE: Release = Release {
    version: "9.9.9",
    signature: SIGNED_9_9_9,
    bytes: INSTALLER,
};

impl Server {
    fn start(release: Release) -> Self {
        let server = tiny_http::Server::http("127.0.0.1:0").expect("a local server");
        let port = server.server_addr().to_ip().expect("an address").port();
        let base = format!("http://127.0.0.1:{port}");
        let seen = Arc::new(Mutex::new(Vec::new()));
        let log = seen.clone();
        let entry = json!({ "signature": release.signature, "url": format!("{base}/installer") });
        let manifest = json!({
            "version": release.version,
            "platforms": {
                "windows-x86_64": entry, "windows-aarch64": entry, "linux-x86_64": entry,
                "darwin-aarch64": entry, "darwin-x86_64": entry,
            },
        })
        .to_string();
        std::thread::spawn(move || {
            for request in server.incoming_requests() {
                let path = request.url().to_string();
                log.lock().unwrap().push(Seen {
                    path: path.clone(),
                    headers: request
                        .headers()
                        .iter()
                        .map(|h| {
                            let name = h.field.as_str().as_str().to_ascii_lowercase();
                            (name, h.value.as_str().to_string())
                        })
                        .collect(),
                });
                let body = if path.ends_with(".json") {
                    manifest.clone().into_bytes()
                } else {
                    release.bytes.to_vec()
                };
                let _ = request.respond(tiny_http::Response::from_data(body));
            }
        });
        Self { base, seen }
    }

    fn requests(&self) -> Vec<Seen> {
        self.seen.lock().unwrap().clone()
    }
}

/// An app configured as a test build that reads its updates from `server`.
fn app_for(server: &Server, pubkey: &str, test_build: bool) -> App<MockRuntime> {
    let mut context = mock_context(noop_assets());
    let mut updater = json!({
        "endpoints": [format!("{}/releases/latest/download/latest.json", server.base)],
        "pubkey": pubkey,
        "requireSignedVersion": true,
    });
    if test_build {
        updater["dangerousInsecureTransportProtocol"] = json!(true);
    }
    context
        .config_mut()
        .plugins
        .0
        .insert("updater".to_string(), updater);
    mock_builder()
        .plugin(plugin())
        .build(context)
        .expect("a test app")
}

fn on(channel: Channel) -> UpdateSettings {
    UpdateSettings {
        check_automatically: true,
        channel,
    }
}

/// Checks and, when something is offered, downloads it.
fn check_and_download(release: Release, pubkey: &str) -> Result<Vec<u8>, UpdateError> {
    let server = Server::start(release);
    let app = app_for(&server, pubkey, true);
    tauri::async_runtime::block_on(async {
        let update = check(app.handle(), on(Channel::Stable))
            .await?
            .expect("a newer version is offered");
        download(&update).await
    })
}

fn refused(release: Release, pubkey: &str) -> String {
    match check_and_download(release, pubkey) {
        Err(UpdateError::Refused(why)) => why,
        other => panic!("expected a refusal, got {:?}", other.map(|b| b.len())),
    }
}

#[test]
fn a_genuine_update_is_found_and_downloaded() {
    assert_eq!(check_and_download(GENUINE, TEST_KEY).unwrap(), INSTALLER);
}

#[test]
fn a_changed_installer_is_refused() {
    let why = refused(
        Release {
            bytes: b"MZ fake installer for the update testz",
            ..GENUINE
        },
        TEST_KEY,
    );
    println!("changed installer: {why}");
}

#[test]
fn an_installer_signed_with_another_key_is_refused() {
    let config: serde_json::Value =
        serde_json::from_str(include_str!("../tauri.conf.json")).expect("config");
    let release_key = config["plugins"]["updater"]["pubkey"].as_str().unwrap();
    println!("other key: {}", refused(GENUINE, release_key));
}

#[test]
fn a_manifest_that_pairs_a_new_version_with_an_older_installer_is_refused() {
    let why = refused(
        Release {
            signature: SIGNED_0_0_9,
            ..GENUINE
        },
        TEST_KEY,
    );
    println!("older installer: {why}");
}

#[test]
fn a_manifest_whose_version_was_changed_is_refused() {
    let why = refused(
        Release {
            version: "9.9.10",
            ..GENUINE
        },
        TEST_KEY,
    );
    println!("changed version: {why}");
}

#[test]
fn a_signed_file_that_is_not_an_installer_is_refused() {
    let why = refused(
        Release {
            signature: SIGNED_PAGE,
            bytes: NOT_A_PROGRAM,
            ..GENUINE
        },
        TEST_KEY,
    );
    println!("not a program: {why}");
}

#[test]
fn with_checks_off_nothing_is_sent() {
    let server = Server::start(GENUINE);
    let app = app_for(&server, TEST_KEY, true);
    let result = tauri::async_runtime::block_on(check(app.handle(), UpdateSettings::default()));
    assert!(matches!(result, Err(UpdateError::ChecksOff)));
    assert!(server.requests().is_empty());
}

#[test]
fn a_shipped_build_does_not_send_a_check_over_http() {
    let server = Server::start(GENUINE);
    let app = app_for(&server, TEST_KEY, false);
    let result = tauri::async_runtime::block_on(check(app.handle(), on(Channel::Stable)));
    assert!(matches!(result, Err(UpdateError::Unreachable(_))));
    assert!(server.requests().is_empty());
}

#[test]
fn a_check_sends_the_apps_name_and_nothing_about_the_person() {
    let server = Server::start(GENUINE);
    let app = app_for(&server, TEST_KEY, true);
    tauri::async_runtime::block_on(check(app.handle(), on(Channel::Stable))).expect("check");
    let requests = server.requests();
    assert_eq!(requests.len(), 1);
    println!(
        "a check sends: GET {} {:?}",
        requests[0].path, requests[0].headers
    );
    assert_eq!(requests[0].path, "/releases/latest/download/latest.json");
    let mut names: Vec<&str> = requests[0]
        .headers
        .iter()
        .map(|(n, _)| n.as_str())
        .collect();
    names.sort_unstable();
    assert_eq!(names, ["accept", "host", "user-agent"]);
    assert!(requests[0]
        .headers
        .contains(&("user-agent".to_string(), "Notebarn".to_string())));
}

#[test]
fn the_beta_channel_reads_its_own_file_and_the_stable_channel_takes_no_pre_release() {
    let beta = Release {
        version: "10.0.0-beta.1",
        ..GENUINE
    };
    let server = Server::start(beta);
    let app = app_for(&server, TEST_KEY, true);
    let stable = tauri::async_runtime::block_on(check(app.handle(), on(Channel::Stable)));
    assert!(matches!(stable, Err(UpdateError::Refused(_))));
    let offered = tauri::async_runtime::block_on(check(app.handle(), on(Channel::Beta)));
    assert_eq!(offered.unwrap().unwrap().version, "10.0.0-beta.1");
    assert_eq!(
        server.requests().last().unwrap().path,
        "/releases/download/update-beta/beta.json"
    );
}

#[test]
fn a_shipped_build_downloads_from_this_projects_releases_only() {
    let url = |text: &str| Url::parse(text).unwrap();
    let ours = url("https://github.com/Arnav-Shrivastava/notebarn/releases/download/v1/a.exe");
    assert!(vet(Channel::Stable, "1.0.0", &ours, false).is_ok());
    for other in [
        "https://example.com/a.exe",
        "https://github.com/someone/notebarn/releases/download/v1/a.exe",
        "https://github.com/Arnav-Shrivastava/notebarn/releases/download/../../../x/a.exe",
        "http://github.com/Arnav-Shrivastava/notebarn/releases/download/v1/a.exe",
    ] {
        assert!(
            vet(Channel::Stable, "1.0.0", &url(other), false).is_err(),
            "{other}"
        );
    }
}

#[test]
fn only_a_copy_the_windows_installer_made_installs_updates() {
    let folder = tempfile::tempdir().expect("tempdir");
    let exe = folder.path().join("notebarn.exe");
    assert_eq!(mode_of(true, &exe), Mode::NotifyOnly, "a portable copy");
    std::fs::write(folder.path().join("uninstall.exe"), b"").unwrap();
    assert_eq!(mode_of(true, &exe), Mode::Install);
    assert_eq!(mode_of(false, &exe), Mode::NotifyOnly, "macOS");
    assert_eq!(mode_of(true, Path::new("")), Mode::NotifyOnly);
}

// Seen on 2026-12-11: an antivirus stopped an installer that had already passed its checks.
#[test]
fn an_installer_that_cannot_be_started_is_not_reported_as_failing_its_checks() {
    let error = UserSafeError::from(UpdateError::NotStarted("access is denied".to_string()));
    assert_eq!(error.code, "UPDATE_NOT_STARTED");
    assert!(error.message.contains("nothing changed"));
    assert!(!error.message.contains("checks"));
    assert!(!error.message.contains("access is denied"));
    assert!(error
        .suggestion
        .is_some_and(|text| text.contains("release page")));
}

#[test]
fn version_one_only_says_that_a_new_version_exists() {
    // docs/adr/0012-handoff.md: no copy installs an update itself, whatever installed it.
    assert!(!IN_APP_INSTALL);
    assert_eq!(current_mode(), Mode::NotifyOnly);
}
