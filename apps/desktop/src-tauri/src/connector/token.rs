// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The code that pairs the browser extension with this app. It is kept in the system's password
//! manager and nowhere else.

use std::sync::Arc;

use crate::secrets::{KeyringStore, SecretStore};

const KEYCHAIN_SERVICE: &str = "in.notebarn.connector";
const TOKEN_KEY: &str = "pairing_token_v2";
/// Earlier versions made the code with a predictable generator. Those are removed, not read, so
/// the extension is paired once more.
const OLD_TOKEN_KEY: &str = "pairing_token";

pub struct TokenStore {
    store: Arc<dyn SecretStore>,
}

impl TokenStore {
    /// The store in the system's password manager.
    pub fn system() -> Self {
        Self::new(Arc::new(KeyringStore::new(KEYCHAIN_SERVICE)))
    }

    pub fn new(store: Arc<dyn SecretStore>) -> Self {
        if store.delete(OLD_TOKEN_KEY).is_err() {
            log::warn!("Could not remove an old pairing code from the password manager");
        }
        Self { store }
    }

    /// Makes a new 64-character code from the operating system's random numbers and saves it.
    pub fn generate_token(&self) -> Result<String, String> {
        let token = format!(
            "{}{}",
            uuid::Uuid::new_v4().simple(),
            uuid::Uuid::new_v4().simple()
        );
        self.store.set(TOKEN_KEY, &token).map_err(|_| {
            "The pairing code could not be saved in your system's password manager.".to_string()
        })?;
        Ok(token)
    }

    pub fn get_token(&self) -> Option<String> {
        let token = self.store.get(TOKEN_KEY).ok().flatten()?;
        let trimmed = token.trim();
        (!trimmed.is_empty()).then(|| trimmed.to_string())
    }

    pub fn has_token(&self) -> bool {
        self.get_token().is_some()
    }

    pub fn revoke_token(&self) -> Result<(), String> {
        self.store.delete(TOKEN_KEY).map_err(|_| {
            "The pairing code could not be removed from your system's password manager.".to_string()
        })
    }

    /// Compares in the same time whatever the difference, so timing says nothing about the code.
    pub fn validate(&self, provided_token: &str) -> bool {
        let Some(expected) = self.get_token() else {
            return false;
        };

        let provided = provided_token.trim().as_bytes();
        let expected = expected.as_bytes();

        if provided.len() != expected.len() {
            return false;
        }

        let mut diff = 0u8;
        for (a, b) in provided.iter().zip(expected.iter()) {
            diff |= a ^ b;
        }

        diff == 0
    }
}

pub fn parse_name(raw: &str) -> (Option<String>, Option<String>) {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return (None, None);
    }
    if trimmed.contains(',') {
        let parts: Vec<&str> = trimmed.splitn(2, ',').collect();
        let last = parts[0].trim();
        let first = parts.get(1).map(|s| s.trim()).unwrap_or("");
        return (
            if first.is_empty() {
                None
            } else {
                Some(first.to_string())
            },
            if last.is_empty() {
                None
            } else {
                Some(last.to_string())
            },
        );
    }
    let parts: Vec<&str> = trimmed.split_whitespace().collect();
    if parts.len() == 1 {
        return (None, Some(parts[0].to_string()));
    }
    let last = parts.last().unwrap_or(&"");
    let first = parts[..parts.len() - 1].join(" ");
    (
        if first.is_empty() { None } else { Some(first) },
        if last.is_empty() {
            None
        } else {
            Some(last.to_string())
        },
    )
}
