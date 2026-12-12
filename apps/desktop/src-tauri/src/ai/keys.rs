// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The person's own OpenAI key. It lives in the OS keychain and nowhere else: never in SQLite,
//! settings, logs or the webview. It is read for each request and dropped straight after.

use std::sync::Arc;

use serde::Serialize;
use ts_rs::TS;

use super::AiError;
use crate::secrets::SecretStore;

/// The keychain entry name.
pub const OPENAI_KEY_ENTRY: &str = "openai_api_key";

/// Whether a key is saved. The key itself is never returned to the webview.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct KeyStatus {
    pub saved: bool,
}

#[derive(Clone)]
pub struct OpenAiKeyStore {
    store: Arc<dyn SecretStore>,
}

impl OpenAiKeyStore {
    pub fn new(store: Arc<dyn SecretStore>) -> Self {
        Self { store }
    }

    pub fn status(&self) -> Result<KeyStatus, AiError> {
        Ok(KeyStatus {
            saved: self.read()?.is_some(),
        })
    }

    pub fn save(&self, key: &str) -> Result<(), AiError> {
        let key = key.trim();
        if key.len() < 20 || key.chars().any(char::is_whitespace) || !key.is_ascii() {
            return Err(AiError::Invalid(
                "That doesn't look like an OpenAI key. Copy it again from your OpenAI account and paste it here.".to_string(),
            ));
        }
        self.store
            .set(OPENAI_KEY_ENTRY, key)
            .map_err(|_| AiError::KeychainUnavailable)
    }

    pub fn delete(&self) -> Result<(), AiError> {
        self.store
            .delete(OPENAI_KEY_ENTRY)
            .map_err(|_| AiError::KeychainUnavailable)
    }

    /// Read for one request. The caller must not keep it.
    pub(super) fn read(&self) -> Result<Option<String>, AiError> {
        self.store
            .get(OPENAI_KEY_ENTRY)
            .map_err(|_| AiError::KeychainUnavailable)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::secrets::MemoryStore;

    #[test]
    fn saves_reads_and_deletes_through_the_store_only() {
        let memory = Arc::new(MemoryStore::default());
        let keys = OpenAiKeyStore::new(memory.clone());
        assert!(!keys.status().unwrap().saved);
        keys.save("sk-test-0123456789abcdefghij").unwrap();
        assert!(keys.status().unwrap().saved);
        assert_eq!(
            memory.get(OPENAI_KEY_ENTRY).unwrap().as_deref(),
            Some("sk-test-0123456789abcdefghij")
        );
        keys.delete().unwrap();
        assert!(!keys.status().unwrap().saved);
    }

    #[test]
    fn refuses_something_that_is_not_a_key() {
        let keys = OpenAiKeyStore::new(Arc::new(MemoryStore::default()));
        assert!(keys.save("short").is_err());
        assert!(keys.save("has a space in the middle of it").is_err());
    }
}
