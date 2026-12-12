// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The one optional credential the lookups can use: the person's own OpenAlex key.
//!
//! It lives in the operating system's keychain (entry `openalex_api_key`) and nowhere else: never
//! in SQLite, settings, logs or the webview, and never sent to Notebarn's servers. The transport
//! reads it for each request and drops it straight after. Notebarn ships no key of its own.

use crate::secrets::SecretStore;
use serde::Serialize;
use std::sync::{Arc, OnceLock};
use ts_rs::TS;

/// The keychain entry name.
pub const OPENALEX_KEY_ENTRY: &str = "openalex_api_key";

static STORE: OnceLock<Arc<dyn SecretStore>> = OnceLock::new();

/// Called once at start-up with the keychain.
pub fn init(store: Arc<dyn SecretStore>) {
    let _ = STORE.set(store);
}

/// Whether a key is saved. The key itself is never returned to the webview.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct OpenAlexKeyStatus {
    pub saved: bool,
}

/// Why a key could not be saved, in words for the person.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum KeyError {
    #[error("That doesn't look like an OpenAlex key. Copy it again from your OpenAlex account and paste it here.")]
    Invalid,
    #[error("Notebarn could not use your computer's keychain, so the key was not saved. Check that the keychain is unlocked and try again.")]
    KeychainUnavailable,
}

/// Read for one request. The caller must not keep it.
pub fn read() -> Option<String> {
    STORE
        .get()?
        .get(OPENALEX_KEY_ENTRY)
        .ok()
        .flatten()
        .filter(|k| !k.trim().is_empty())
}

pub fn status() -> OpenAlexKeyStatus {
    OpenAlexKeyStatus {
        saved: read().is_some(),
    }
}

pub fn save(key: &str) -> Result<(), KeyError> {
    save_in(
        STORE.get().ok_or(KeyError::KeychainUnavailable)?.as_ref(),
        key,
    )
}

pub fn delete() -> Result<(), KeyError> {
    STORE
        .get()
        .ok_or(KeyError::KeychainUnavailable)?
        .delete(OPENALEX_KEY_ENTRY)
        .map_err(|_| KeyError::KeychainUnavailable)
}

fn save_in(store: &dyn SecretStore, key: &str) -> Result<(), KeyError> {
    let key = key.trim();
    if key.len() < 8 || key.len() > 200 || key.chars().any(char::is_whitespace) || !key.is_ascii() {
        return Err(KeyError::Invalid);
    }
    store
        .set(OPENALEX_KEY_ENTRY, key)
        .map_err(|_| KeyError::KeychainUnavailable)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::secrets::MemoryStore;

    #[test]
    fn a_key_is_saved_in_the_store_only_and_refuses_junk() {
        let store = MemoryStore::default();
        assert!(save_in(&store, "short").is_err());
        assert!(save_in(&store, "has a space in it").is_err());
        assert!(save_in(&store, "nonascii-ключ-12345").is_err());
        save_in(&store, "  abcDEF1234567890  ").unwrap();
        assert_eq!(
            store.get(OPENALEX_KEY_ENTRY).unwrap().as_deref(),
            Some("abcDEF1234567890")
        );
    }
}
