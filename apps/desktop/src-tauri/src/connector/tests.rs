// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

#[cfg(test)]
#[allow(clippy::module_inception)]
mod tests {
    use crate::connector::token::{parse_name, TokenStore};
    use crate::connector::{BridgeServer, RateLimiter, MAX_PAYLOAD_BYTES, RATE_LIMIT_MAX_PER_SEC};
    use crate::secrets::{MemoryStore, SecretStore};
    use std::sync::Arc;
    use tempfile::tempdir;

    fn memory_tokens() -> TokenStore {
        TokenStore::new(Arc::new(MemoryStore::default()))
    }

    #[test]
    fn test_token_generation_and_validation() {
        let store = memory_tokens();

        // Initial state
        assert!(!store.has_token());
        assert!(!store.validate("any-token"));

        // Generate token
        let token = store.generate_token().expect("Failed to generate token");
        assert_eq!(token.len(), 64);
        assert!(token.chars().all(|c| c.is_ascii_hexdigit()));
        assert_ne!(token, store.generate_token().expect("a second token"));
        let token = store.get_token().expect("the newest token");
        assert!(store.has_token());

        // Valid token passes
        assert!(store.validate(&token));
        assert!(store.validate(&format!("  {}  ", token))); // trims whitespace

        // Wrong token fails
        assert!(!store.validate("wrong-token"));
        assert!(!store.validate(&token[..63])); // wrong length

        // Revoke token
        store.revoke_token().expect("Failed to revoke token");
        assert!(!store.has_token());
        assert!(!store.validate(&token));
    }

    #[test]
    fn a_code_made_by_an_earlier_version_is_removed_and_not_accepted() {
        let secrets = Arc::new(MemoryStore::default());
        secrets.set("pairing_token", "old-and-guessable").unwrap();
        let store = TokenStore::new(secrets.clone());
        assert!(!store.has_token());
        assert!(!store.validate("old-and-guessable"));
        assert_eq!(secrets.get("pairing_token").unwrap(), None);
    }

    #[test]
    fn test_author_name_parsing() {
        let (first, last) = parse_name("Turing, Alan M.");
        assert_eq!(first.as_deref(), Some("Alan M."));
        assert_eq!(last.as_deref(), Some("Turing"));

        let (first, last) = parse_name("Claude Shannon");
        assert_eq!(first.as_deref(), Some("Claude"));
        assert_eq!(last.as_deref(), Some("Shannon"));

        let (first, last) = parse_name("Aristotle");
        assert_eq!(first, None);
        assert_eq!(last.as_deref(), Some("Aristotle"));
    }

    #[test]
    fn test_rate_limiter() {
        let mut limiter = RateLimiter::new();
        for _ in 0..RATE_LIMIT_MAX_PER_SEC {
            assert!(limiter.check_allowed());
        }
        // Exceeding rate limit
        assert!(!limiter.check_allowed());
    }

    #[test]
    fn test_bridge_server_endpoints_and_auth() {
        let dir = tempdir().unwrap();
        let paths = crate::db::DbPaths {
            base_dir: dir.path().to_path_buf(),
            db_path: dir.path().join("test.db"),
            library_dir: dir.path().join("library"),
            backups_dir: dir.path().join("backups"),
        };
        let (db, _) = crate::db::Db::init(paths).unwrap();
        let ws = crate::db::workspaces::create_workspace(
            &db,
            crate::models::workspace::CreateWorkspaceInput {
                name: "Test Workspace".to_string(),
                slug: None,
                icon: None,
                description: None,
            },
        )
        .unwrap();

        let bridge = BridgeServer::with_token_store(dir.path(), memory_tokens());
        let port = bridge.start(db.clone()).expect("Failed to start bridge");
        assert!(port > 0);

        let token = bridge.token_store().generate_token().unwrap();
        let client = reqwest::blocking::Client::new();

        // 1. /api/v1/ping without token
        let ping_resp = client
            .get(format!("http://127.0.0.1:{}/api/v1/ping", port))
            .send()
            .unwrap();
        assert_eq!(ping_resp.status(), 200);
        let ping_body: serde_json::Value = ping_resp.json().unwrap();
        assert_eq!(ping_body["status"], "ok");
        assert_eq!(ping_body["paired"], false);
        assert_eq!(ping_body["version"], env!("CARGO_PKG_VERSION"));

        // 2. /api/v1/ping with token
        let ping_auth = client
            .get(format!("http://127.0.0.1:{}/api/v1/ping", port))
            .header("Authorization", format!("Bearer {}", token))
            .send()
            .unwrap();
        let ping_auth_body: serde_json::Value = ping_auth.json().unwrap();
        assert_eq!(ping_auth_body["paired"], true);

        // 3. /api/v1/context with wrong token -> 401
        let ctx_bad = client
            .get(format!("http://127.0.0.1:{}/api/v1/context", port))
            .header("Authorization", "Bearer invalid-token")
            .send()
            .unwrap();
        assert_eq!(ctx_bad.status(), 401);

        // 4. /api/v1/context with valid token -> 200
        let ctx_good = client
            .get(format!("http://127.0.0.1:{}/api/v1/context", port))
            .header("Authorization", format!("Bearer {}", token))
            .send()
            .unwrap();
        assert_eq!(ctx_good.status(), 200);

        // 5. Origin validation: untrusted origin -> 403
        let bad_origin = client
            .get(format!("http://127.0.0.1:{}/api/v1/ping", port))
            .header("Origin", "https://malicious-website.com")
            .send()
            .unwrap();
        assert_eq!(bad_origin.status(), 403);

        // 6. /api/v1/capture creates item in NoteBarn
        let capture_payload = serde_json::json!({
            "workspaceId": ws.id,
            "metadata": {
                "itemType": "journalArticle",
                "title": "Quantum Supremacy Using a Programmable Superconducting Processor",
                "abstractText": "The promise of quantum computers is that certain computational tasks might be executed exponentially faster...",
                "publicationTitle": "Nature",
                "date": "2019-10-23",
                "year": 2019,
                "creators": [
                    { "name": "Arute, Frank", "role": "author" },
                    { "name": "Martinis, John M.", "role": "author" }
                ],
                "doi": "10.1038/s41586-019-1666-5",
                "url": "https://www.nature.com/articles/s41586-019-1666-5"
            },
            "options": {
                "saveItem": true,
                "savePdf": false,
                "saveSnapshot": false,
                "tags": ["quantum", "google"]
            }
        });

        let cap_resp = client
            .post(format!("http://127.0.0.1:{}/api/v1/capture", port))
            .header("Authorization", format!("Bearer {}", token))
            .json(&capture_payload)
            .send()
            .unwrap();
        assert_eq!(cap_resp.status(), 200);
        let cap_body: serde_json::Value = cap_resp.json().unwrap();
        assert_eq!(cap_body["success"], true);
        assert_eq!(
            cap_body["title"],
            "Quantum Supremacy Using a Programmable Superconducting Processor"
        );
        let ref_id = cap_body["referenceId"].as_str().unwrap();

        // Verify reference was created in DB
        let item = crate::db::references::get_item(&db, ref_id).unwrap();
        assert_eq!(
            item.reference.doi.as_deref(),
            Some("10.1038/s41586-019-1666-5")
        );
        assert_eq!(item.reference.item_type, "journalArticle");
        assert_eq!(item.creators.len(), 2);

        bridge.stop();
    }

    struct Bridge {
        _dir: tempfile::TempDir,
        db: crate::db::Db,
        server: BridgeServer,
        base: String,
        token: String,
    }

    impl Drop for Bridge {
        fn drop(&mut self) {
            self.server.stop();
        }
    }

    fn running_bridge() -> Bridge {
        let dir = tempdir().unwrap();
        let paths = crate::db::DbPaths::from_base_dir(dir.path().to_path_buf()).unwrap();
        let (db, _) = crate::db::Db::init(paths).unwrap();
        crate::db::workspaces::create_workspace(
            &db,
            crate::models::workspace::CreateWorkspaceInput {
                name: "Test Workspace".to_string(),
                slug: None,
                icon: None,
                description: None,
            },
        )
        .unwrap();
        let server = BridgeServer::with_token_store(dir.path(), memory_tokens());
        let port = server.start(db.clone()).expect("start bridge");
        let token = server.token_store().generate_token().unwrap();
        Bridge {
            _dir: dir,
            db,
            server,
            base: format!("http://127.0.0.1:{port}"),
            token,
        }
    }

    fn references(db: &crate::db::Db) -> i64 {
        db.with_reader(|conn| {
            Ok(conn.query_row("SELECT count(*) FROM reference", [], |r| r.get(0))?)
        })
        .unwrap()
    }

    fn capture(title: &str, pdf_url: &str) -> serde_json::Value {
        serde_json::json!({
            "metadata": { "itemType": "webpage", "title": title, "pdfUrl": pdf_url },
            "options": { "saveItem": true, "savePdf": true }
        })
    }

    #[test]
    fn web_pages_and_look_alike_origins_are_refused() {
        let bridge = running_bridge();
        let client = reqwest::blocking::Client::new();
        let ping = |origin: &str| {
            client
                .get(format!("{}/api/v1/ping", bridge.base))
                .header("Origin", origin)
                .send()
                .unwrap()
        };
        for origin in [
            "null",
            "http://localhost",
            "http://localhost.attacker.example",
            "http://127.0.0.1.attacker.example",
            "http://127.0.0.1:5000",
            "https://attacker.example",
            "chrome-extension://",
            "https://chrome-extension://abc",
        ] {
            let refused = ping(origin);
            assert_eq!(refused.status(), 403, "{origin}");
            assert!(refused
                .headers()
                .get("access-control-allow-origin")
                .is_none());
        }
        let allowed = ping("chrome-extension://abcdefgh");
        assert_eq!(allowed.status(), 200);
        assert_eq!(
            allowed.headers()["access-control-allow-origin"],
            "chrome-extension://abcdefgh"
        );
    }

    #[test]
    fn a_request_for_another_host_name_is_refused() {
        let bridge = running_bridge();
        let rebound = reqwest::blocking::Client::new()
            .get(format!("{}/api/v1/context", bridge.base))
            .header("Host", "attacker.example")
            .header("Authorization", format!("Bearer {}", bridge.token))
            .send()
            .unwrap();
        assert_eq!(rebound.status(), 403);
    }

    #[test]
    fn a_body_with_no_length_cannot_go_over_the_cap() {
        let bridge = running_bridge();
        let endless = std::io::Read::take(std::io::repeat(b' '), MAX_PAYLOAD_BYTES + 1);
        let sent = reqwest::blocking::Client::new()
            .post(format!("{}/api/v1/capture", bridge.base))
            .header("Authorization", format!("Bearer {}", bridge.token))
            .body(reqwest::blocking::Body::new(endless))
            .send();
        assert_eq!(sent.expect("an answer").status(), 413);
        assert_eq!(references(&bridge.db), 0);
    }

    #[test]
    fn a_page_cannot_make_the_app_fetch_a_local_or_unsafe_address() {
        let bridge = running_bridge();
        let client = reqwest::blocking::Client::new();
        for pdf_url in [
            "http://example.com/paper.pdf",
            "https://127.0.0.1/paper.pdf",
            "https://192.168.1.1/paper.pdf",
            "file:///C:/Users/someone/secret.pdf",
        ] {
            let answer: serde_json::Value = client
                .post(format!("{}/api/v1/capture", bridge.base))
                .header("Authorization", format!("Bearer {}", bridge.token))
                .json(&capture("A page", pdf_url))
                .send()
                .unwrap()
                .json()
                .unwrap();
            assert_eq!(answer["success"], true);
            assert!(answer["attachmentId"].is_null(), "{pdf_url}");
            let message = answer["message"].as_str().unwrap();
            assert!(message.contains("public https"), "{pdf_url}: {message}");
        }
    }
}
