// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

pub mod handlers;
#[cfg(test)]
mod tests;
pub mod token;

use crate::db::Db;
use handlers::CaptureRequestPayload;
use serde::{Deserialize, Serialize};
use std::fs;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU16, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;
use tiny_http::{Header, Method, Response, Server, StatusCode};
use token::TokenStore;

use ts_rs::TS;

pub const DEFAULT_PORT_START: u16 = 23120;
pub const DEFAULT_PORT_END: u16 = 23129;
pub const MAX_PAYLOAD_BYTES: u64 = 52_428_800; // 50 MB
pub const RATE_LIMIT_MAX_PER_SEC: usize = 30;

pub struct RateLimiter {
    last_reset: Instant,
    request_count: usize,
}

impl RateLimiter {
    pub fn new() -> Self {
        Self {
            last_reset: Instant::now(),
            request_count: 0,
        }
    }

    pub fn check_allowed(&mut self) -> bool {
        let now = Instant::now();
        if now.duration_since(self.last_reset).as_secs() >= 1 {
            self.last_reset = now;
            self.request_count = 0;
        }

        if self.request_count >= RATE_LIMIT_MAX_PER_SEC {
            false
        } else {
            self.request_count += 1;
            true
        }
    }
}

impl Default for RateLimiter {
    fn default() -> Self {
        Self::new()
    }
}

pub struct BridgeServer {
    port: Arc<AtomicU16>,
    is_running: Arc<AtomicBool>,
    token_store: Arc<TokenStore>,
    rate_limiter: Arc<Mutex<RateLimiter>>,
    bridge_file_path: PathBuf,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ConnectorStatus {
    pub is_running: bool,
    pub port: u16,
    pub is_paired: bool,
}

impl BridgeServer {
    pub fn new(app_data_dir: &Path) -> Self {
        Self::with_token_store(app_data_dir, TokenStore::system())
    }

    pub fn with_token_store(app_data_dir: &Path, token_store: TokenStore) -> Self {
        let connector_dir = app_data_dir.join("connector");
        let _ = fs::create_dir_all(&connector_dir);
        let bridge_file_path = connector_dir.join("bridge.json");

        Self {
            port: Arc::new(AtomicU16::new(0)),
            is_running: Arc::new(AtomicBool::new(false)),
            token_store: Arc::new(token_store),
            rate_limiter: Arc::new(Mutex::new(RateLimiter::new())),
            bridge_file_path,
        }
    }

    pub fn token_store(&self) -> &TokenStore {
        &self.token_store
    }

    pub fn get_status(&self) -> ConnectorStatus {
        ConnectorStatus {
            is_running: self.is_running.load(Ordering::SeqCst),
            port: self.port.load(Ordering::SeqCst),
            is_paired: self.token_store.has_token(),
        }
    }

    pub fn start(&self, db: Db) -> Result<u16, String> {
        let mut server: Option<Server> = None;
        let mut bound_port: u16 = 0;

        // Try preferred port range 23120..23129
        for p in DEFAULT_PORT_START..=DEFAULT_PORT_END {
            let addr = format!("127.0.0.1:{}", p);
            if let Ok(srv) = Server::http(&addr) {
                bound_port = p;
                server = Some(srv);
                break;
            }
        }

        // If preferred range occupied, bind to random ephemeral port
        if server.is_none() {
            let srv = Server::http("127.0.0.1:0")
                .map_err(|e| format!("Failed to bind loopback bridge on 127.0.0.1: {e}"))?;
            if let Some(SocketAddr::V4(v4)) = srv.server_addr().to_ip() {
                bound_port = v4.port();
            }
            server = Some(srv);
        }

        let srv = server.unwrap();
        self.port.store(bound_port, Ordering::SeqCst);
        self.is_running.store(true, Ordering::SeqCst);

        // Write bridge metadata to known file
        let runtime_info = serde_json::json!({
            "port": bound_port,
            "pid": std::process::id(),
            "version": env!("CARGO_PKG_VERSION"),
            "startedAt": chrono::Utc::now().to_rfc3339()
        });
        if let Err(e) = fs::write(&self.bridge_file_path, runtime_info.to_string()) {
            log::warn!("Could not write bridge.json: {e:?}");
        }

        log::info!(
            "NoteBarn browser bridge listening on 127.0.0.1:{}",
            bound_port
        );

        let is_running = self.is_running.clone();
        let token_store = self.token_store.clone();
        let rate_limiter = self.rate_limiter.clone();

        std::thread::spawn(move || {
            for mut request in srv.incoming_requests() {
                if !is_running.load(Ordering::SeqCst) {
                    break;
                }

                // 1. Rate Limiting Check
                let allowed = {
                    let mut rl = rate_limiter.lock().unwrap();
                    rl.check_allowed()
                };
                if !allowed {
                    let resp = json_response(429, r#"{"error":"Rate limit exceeded"}"#, None);
                    let _ = request.respond(resp);
                    continue;
                }

                // 2. Only a request addressed to this computer by its own name. A web page that
                // points its own domain here (DNS rebinding) sends that domain as the host.
                if !header(&request, "Host").is_some_and(|host| is_loopback_host(&host, bound_port))
                {
                    log::warn!("Refused a request with another host name");
                    let resp = json_response(403, r#"{"error":"Forbidden: Unknown Host"}"#, None);
                    let _ = request.respond(resp);
                    continue;
                }

                // 3. Only the browser extension. A page sends its own origin, and is refused.
                let origin = header(&request, "Origin");
                if origin.as_deref().is_some_and(|o| !is_extension_origin(o)) {
                    // The origin is not logged: it can say which site the person was on.
                    log::warn!("Refused a request from a web page");
                    let resp =
                        json_response(403, r#"{"error":"Forbidden: Untrusted Origin"}"#, None);
                    let _ = request.respond(resp);
                    continue;
                }
                let cors = origin.as_deref();

                // CORS preflight
                if request.method() == &Method::Options {
                    let resp = options_response(cors);
                    let _ = request.respond(resp);
                    continue;
                }

                // 4. Payload Size Cap Check
                let content_length = request
                    .headers()
                    .iter()
                    .find(|h| h.field.equiv("Content-Length"))
                    .and_then(|h| h.value.as_str().parse::<u64>().ok())
                    .unwrap_or(0);

                if content_length > MAX_PAYLOAD_BYTES {
                    let resp = json_response(413, TOO_LARGE_BODY, cors);
                    let _ = request.respond(resp);
                    continue;
                }

                // Extract Authorization Token
                let auth_token = extract_token(&request);
                let is_authenticated = match &auth_token {
                    Some(tok) => token_store.validate(tok),
                    None => false,
                };

                let url_str = request.url().to_string();
                let path = url_str.split('?').next().unwrap_or("");

                // Route matching
                match (request.method(), path) {
                    (&Method::Get, "/api/v1/ping") => {
                        let body = serde_json::json!({
                            "status": "ok",
                            "version": env!("CARGO_PKG_VERSION"),
                            "port": bound_port,
                            "paired": is_authenticated
                        });
                        let resp = json_response(200, &body.to_string(), cors);
                        let _ = request.respond(resp);
                    }
                    (&Method::Get, "/api/v1/context") => {
                        if !is_authenticated {
                            let resp = json_response(
                                401,
                                r#"{"error":"Unauthorized: Invalid or missing pairing token"}"#,
                                cors,
                            );
                            let _ = request.respond(resp);
                            continue;
                        }

                        match handlers::handle_context(&db) {
                            Ok(ctx) => {
                                let body = serde_json::to_string(&ctx).unwrap_or_default();
                                let resp = json_response(200, &body, cors);
                                let _ = request.respond(resp);
                            }
                            Err(e) => {
                                let body = serde_json::json!({ "error": e }).to_string();
                                let resp = json_response(500, &body, cors);
                                let _ = request.respond(resp);
                            }
                        }
                    }
                    (&Method::Post, "/api/v1/capture") => {
                        if !is_authenticated {
                            let resp = json_response(
                                401,
                                r#"{"error":"Unauthorized: Invalid or missing pairing token"}"#,
                                cors,
                            );
                            let _ = request.respond(resp);
                            continue;
                        }

                        // The length header can be missing, so the read itself is capped.
                        let mut body_bytes = Vec::new();
                        let mut capped =
                            std::io::Read::take(request.as_reader(), MAX_PAYLOAD_BYTES + 1);
                        let read = std::io::Read::read_to_end(&mut capped, &mut body_bytes);
                        if read.is_err() {
                            let resp = json_response(
                                400,
                                r#"{"error":"The request could not be read"}"#,
                                cors,
                            );
                            let _ = request.respond(resp);
                            continue;
                        }
                        if body_bytes.len() as u64 > MAX_PAYLOAD_BYTES {
                            let resp = json_response(413, TOO_LARGE_BODY, cors);
                            let _ = request.respond(resp);
                            continue;
                        }

                        match serde_json::from_slice::<CaptureRequestPayload>(&body_bytes) {
                            Ok(payload) => match handlers::handle_capture(&db, payload) {
                                Ok(capture_res) => {
                                    let body =
                                        serde_json::to_string(&capture_res).unwrap_or_default();
                                    let resp = json_response(200, &body, cors);
                                    let _ = request.respond(resp);
                                }
                                Err(e) => {
                                    let body = serde_json::json!({ "error": e }).to_string();
                                    let resp = json_response(500, &body, cors);
                                    let _ = request.respond(resp);
                                }
                            },
                            Err(e) => {
                                let body = serde_json::json!({ "error": format!("Invalid JSON payload: {e}") }).to_string();
                                let resp = json_response(400, &body, cors);
                                let _ = request.respond(resp);
                            }
                        }
                    }
                    _ => {
                        let resp = json_response(404, r#"{"error":"Not Found"}"#, cors);
                        let _ = request.respond(resp);
                    }
                }
            }
        });

        Ok(bound_port)
    }

    pub fn stop(&self) {
        self.is_running.store(false, Ordering::SeqCst);
        if self.bridge_file_path.exists() {
            let _ = fs::remove_file(&self.bridge_file_path);
        }
    }
}

fn extract_token(request: &tiny_http::Request) -> Option<String> {
    for h in request.headers() {
        if h.field.equiv("Authorization") {
            let val = h.value.as_str().trim();
            if val.to_lowercase().starts_with("bearer ") {
                return Some(val[7..].trim().to_string());
            }
        } else if h.field.equiv("X-Notebarn-Token") {
            return Some(h.value.as_str().trim().to_string());
        }
    }
    None
}

const TOO_LARGE_BODY: &str = r#"{"error":"Payload Too Large (max 50 MB)"}"#;

fn header(request: &tiny_http::Request, name: &'static str) -> Option<String> {
    request
        .headers()
        .iter()
        .find(|h| h.field.equiv(name))
        .map(|h| h.value.as_str().to_string())
}

/// Whether the origin is a browser extension. Web pages are refused, local ones too, and so is
/// `null`, which any page can send from a sandboxed frame.
fn is_extension_origin(origin: &str) -> bool {
    [
        "chrome-extension://",
        "moz-extension://",
        "safari-web-extension://",
    ]
    .iter()
    .any(|scheme| {
        origin
            .strip_prefix(scheme)
            .is_some_and(|id| !id.is_empty() && !id.contains('/'))
    })
}

fn is_loopback_host(host: &str, port: u16) -> bool {
    host.eq_ignore_ascii_case(&format!("127.0.0.1:{port}"))
        || host.eq_ignore_ascii_case(&format!("localhost:{port}"))
}

/// A JSON answer. `cors` is the extension's origin, which alone may read it from a page context.
fn json_response(
    status_code: u16,
    body: &str,
    cors: Option<&str>,
) -> Response<std::io::Cursor<Vec<u8>>> {
    let mut response = Response::new(
        StatusCode(status_code),
        vec![Header::from_bytes(&b"Content-Type"[..], &b"application/json"[..]).unwrap()],
        std::io::Cursor::new(body.as_bytes().to_vec()),
        Some(body.len()),
        None,
    );
    allow_origin(&mut response, cors);
    response
}

fn allow_origin(response: &mut Response<std::io::Cursor<Vec<u8>>>, cors: Option<&str>) {
    if let Some(header) = cors
        .and_then(|o| Header::from_bytes(&b"Access-Control-Allow-Origin"[..], o.as_bytes()).ok())
    {
        response.add_header(header);
    }
}

fn options_response(cors: Option<&str>) -> Response<std::io::Cursor<Vec<u8>>> {
    let mut response = Response::new(
        StatusCode(204),
        vec![
            Header::from_bytes(
                &b"Access-Control-Allow-Methods"[..],
                &b"GET, POST, OPTIONS"[..],
            )
            .unwrap(),
            Header::from_bytes(
                &b"Access-Control-Allow-Headers"[..],
                &b"Authorization, X-Notebarn-Token, Content-Type, Origin"[..],
            )
            .unwrap(),
            Header::from_bytes(&b"Access-Control-Max-Age"[..], &b"86400"[..]).unwrap(),
        ],
        std::io::Cursor::new(Vec::new()),
        Some(0),
        None,
    );
    allow_origin(&mut response, cors);
    response
}
