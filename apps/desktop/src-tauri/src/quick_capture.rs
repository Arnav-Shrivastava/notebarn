// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The Quick Capture window and its global shortcut.
//!
//! The window is created once, hidden, when the app starts, so showing it is instant. The
//! shortcut works from any application. If another program already owns the shortcut, the
//! app still starts; the failure is kept in [`QuickCaptureState`] so Settings can explain it.

use crate::models::QuickCaptureStatus;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, Runtime, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

pub const WINDOW_LABEL: &str = "quick-capture";
pub const OPEN_EVENT: &str = "quick-capture-open";

const WIDTH: f64 = 560.0;
const HEIGHT: f64 = 196.0;

pub struct QuickCaptureState(pub Mutex<QuickCaptureStatus>);

pub fn shortcut() -> Shortcut {
    let primary = if cfg!(target_os = "macos") {
        Modifiers::SUPER
    } else {
        Modifiers::CONTROL
    };
    Shortcut::new(Some(primary | Modifiers::SHIFT), Code::Space)
}

pub fn shortcut_label() -> &'static str {
    if cfg!(target_os = "macos") {
        "Cmd+Shift+Space"
    } else {
        "Ctrl+Shift+Space"
    }
}

/// Builds the global-shortcut plugin with the handler that opens the window.
pub fn plugin<R: Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, pressed, event| {
            if event.state() == ShortcutState::Pressed && pressed == &shortcut() {
                show(app);
            }
        })
        .build()
}

/// Creates the hidden window. Called once at startup.
pub fn create_window<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    if app.get_webview_window(WINDOW_LABEL).is_some() {
        return Ok(());
    }
    WebviewWindowBuilder::new(
        app,
        WINDOW_LABEL,
        WebviewUrl::App("index.html?window=quick-capture".into()),
    )
    .title("Quick capture")
    .inner_size(WIDTH, HEIGHT)
    .resizable(false)
    .decorations(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .visible(false)
    .center()
    .build()?;
    Ok(())
}

/// Registers the shortcut and records whether that worked.
pub fn register<R: Runtime>(app: &AppHandle<R>) -> QuickCaptureStatus {
    let result = app.global_shortcut().register(shortcut());
    let status = match result {
        Ok(()) => QuickCaptureStatus {
            shortcut: shortcut_label().to_string(),
            registered: true,
            problem: None,
        },
        Err(e) => {
            log::warn!("could not register the quick capture shortcut: {e}");
            QuickCaptureStatus {
                shortcut: shortcut_label().to_string(),
                registered: false,
                problem: Some(format!(
                    "Another app is already using {}. Close it or change its shortcut, then restart Notebarn.",
                    shortcut_label()
                )),
            }
        }
    };
    if let Some(state) = app.try_state::<QuickCaptureState>() {
        if let Ok(mut guard) = state.0.lock() {
            *guard = status.clone();
        }
    }
    status
}

/// Shows the window in front of whatever the person was doing and tells it to reset.
pub fn show<R: Runtime>(app: &AppHandle<R>) {
    if app.get_webview_window(WINDOW_LABEL).is_none() {
        if let Err(e) = create_window(app) {
            log::error!("could not create the quick capture window: {e}");
            return;
        }
    }
    let Some(window) = app.get_webview_window(WINDOW_LABEL) else {
        return;
    };
    let _ = window.center();
    let _ = window.show();
    let _ = window.set_focus();
    let _ = window.emit(OPEN_EVENT, ());
}

pub fn hide<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window(WINDOW_LABEL) {
        let _ = window.hide();
    }
}
