// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! What the app window may do with an address.
//!
//! Links come from notes, imports and captured pages. The window itself only ever shows the app:
//! it cannot be navigated anywhere else. A web or mail link is opened outside, by the operating
//! system, and nothing else is opened at all.

use tauri::plugin::{Builder, TauriPlugin};
use tauri::{Runtime, Url};
use tauri_plugin_opener::OpenerExt;

use crate::error::{AppError, UserSafeError};

/// The longest address passed on to the operating system.
const MAX_ADDRESS_BYTES: usize = 8 * 1024;

/// Whether the window may load `url`: only the app's own pages. A release build serves them from
/// `tauri://localhost` (macOS) or `http://tauri.localhost` (Windows); a development build also
/// from the local development server.
fn is_app_page(url: &Url) -> bool {
    match (url.scheme(), url.host_str()) {
        ("tauri", Some("localhost")) => true,
        ("http" | "https", Some("tauri.localhost")) => true,
        ("http", Some("localhost" | "127.0.0.1")) => {
            cfg!(debug_assertions) && url.port() == Some(1420)
        }
        // A file the app made itself and is saving, such as an export.
        ("blob", _) => Url::parse(url.path()).is_ok_and(|inner| is_app_page(&inner)),
        ("about", _) => url.path() == "blank",
        _ => false,
    }
}

pub fn navigation_guard<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("navigation-guard")
        .on_navigation(|_webview, url| {
            let allowed = is_app_page(url);
            if !allowed {
                // The address is not logged: it can carry what the person was reading.
                log::warn!("Stopped the window from leaving the app");
            }
            allowed
        })
        .build()
}

/// The address to hand to the operating system, or a refusal. Only web and mail addresses: a
/// `file:` link or another program's scheme could open or run something on this computer.
fn openable(address: &str) -> Result<Url, AppError> {
    let refuse = || AppError::Validation("Only web and email links can be opened.".to_string());
    if address.len() > MAX_ADDRESS_BYTES {
        return Err(refuse());
    }
    let url = Url::parse(address).map_err(|_| refuse())?;
    match url.scheme() {
        "http" | "https" if url.host_str().is_some() => Ok(url),
        "mailto" => Ok(url),
        _ => Err(refuse()),
    }
}

#[tauri::command]
pub async fn open_external_link<R: Runtime>(
    app: tauri::AppHandle<R>,
    url: String,
) -> Result<(), UserSafeError> {
    let url = openable(&url)?;
    app.opener()
        .open_url(url.as_str(), None::<&str>)
        .map_err(|_| AppError::Internal("The link could not be opened".to_string()))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(text: &str) -> Url {
        Url::parse(text).unwrap()
    }

    #[test]
    fn the_window_stays_on_the_app() {
        assert!(is_app_page(&url("tauri://localhost/index.html")));
        assert!(is_app_page(&url("http://tauri.localhost/")));
        assert!(is_app_page(&url("blob:http://tauri.localhost/1234")));
        for elsewhere in [
            "https://example.com/",
            "http://tauri.localhost.example.com/",
            "http://localhost:8080/",
            "file:///C:/Windows/win.ini",
            "javascript:alert(1)",
            "data:text/html,<p>x</p>",
            "blob:https://example.com/1234",
        ] {
            assert!(!is_app_page(&url(elsewhere)), "{elsewhere}");
        }
    }

    #[test]
    fn only_web_and_mail_links_are_opened() {
        assert!(openable("https://doi.org/10.1000/xyz").is_ok());
        assert!(openable("mailto:someone@example.com").is_ok());
        for refused in [
            "file:///etc/passwd",
            "javascript:alert(1)",
            "smb://server/share",
            "ms-msdt:/id",
            "notebarn://item/1",
            "C:\\Windows\\System32\\calc.exe",
            "\\\\server\\share\\a.exe",
            "",
        ] {
            assert!(openable(refused).is_err(), "{refused}");
        }
        assert!(openable(&format!("https://a.example/{}", "x".repeat(9000))).is_err());
    }
}
