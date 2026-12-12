// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Where the person's own keys live: the operating system's keychain, and nowhere else.
//!
//! Two keys are kept here, both optional and both the person's own: their OpenAI key (`ai::keys`)
//! and their OpenAlex key (`resolvers::credentials`). A key is a credential, so there is no file
//! fallback: if the keychain cannot be used, saving fails with a clear message instead of writing
//! the key to disk.
//!
//! The keychain service is still called `in.notebarn.account`. Earlier versions of Notebarn used
//! the same service for a sign-in, and renaming it would make every saved key unreadable, so the
//! name stays.

use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;

/// The one way a keychain call fails. The callers turn it into words for the person.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[error("the system's password manager could not be used")]
pub struct KeychainUnavailable;

pub trait SecretStore: Send + Sync {
    fn get(&self, key: &str) -> Result<Option<String>, KeychainUnavailable>;
    fn set(&self, key: &str, value: &str) -> Result<(), KeychainUnavailable>;
    fn delete(&self, key: &str) -> Result<(), KeychainUnavailable>;
}

/// The keychain service name; see the module note for why it is not renamed.
pub const KEYCHAIN_SERVICE: &str = "in.notebarn.account";

/// The OS keychain: Windows Credential Manager, macOS Keychain, Secret Service on Linux.
pub struct KeyringStore {
    service: String,
}

impl KeyringStore {
    pub fn new(service: &str) -> Self {
        Self {
            service: service.to_string(),
        }
    }

    // Keychain errors are logged with `{e}`, never `{e:?}`: the debug form of some of them holds
    // the stored bytes.
    fn entry(&self, key: &str) -> Result<keyring::Entry, KeychainUnavailable> {
        keyring::Entry::new(&self.service, key).map_err(|e| {
            log::warn!("Keychain entry could not be opened: {e}");
            KeychainUnavailable
        })
    }
}

impl SecretStore for KeyringStore {
    fn get(&self, key: &str) -> Result<Option<String>, KeychainUnavailable> {
        match self.entry(key)?.get_password() {
            Ok(value) => Ok(Some(value)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => {
                log::warn!("Keychain read failed: {e}");
                Err(KeychainUnavailable)
            }
        }
    }

    fn set(&self, key: &str, value: &str) -> Result<(), KeychainUnavailable> {
        self.entry(key)?.set_password(value).map_err(|e| {
            log::warn!("Keychain write failed: {e}");
            KeychainUnavailable
        })
    }

    fn delete(&self, key: &str) -> Result<(), KeychainUnavailable> {
        match self.entry(key)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => {
                log::warn!("Keychain delete failed: {e}");
                Err(KeychainUnavailable)
            }
        }
    }
}

/// An in-memory store for tests.
#[derive(Default)]
pub struct MemoryStore {
    values: Mutex<HashMap<String, String>>,
}

impl SecretStore for MemoryStore {
    fn get(&self, key: &str) -> Result<Option<String>, KeychainUnavailable> {
        Ok(self.values.lock().unwrap().get(key).cloned())
    }

    fn set(&self, key: &str, value: &str) -> Result<(), KeychainUnavailable> {
        self.values
            .lock()
            .unwrap()
            .insert(key.to_string(), value.to_string());
        Ok(())
    }

    fn delete(&self, key: &str) -> Result<(), KeychainUnavailable> {
        self.values.lock().unwrap().remove(key);
        Ok(())
    }
}

/// The keychain entries that earlier versions wrote for signing in. Nothing reads them any more.
/// The names are listed here so the clean-up cannot touch anything else.
const SIGN_IN_LEFTOVERS: [&str; 7] = [
    "session_token",
    "device_id",
    "deletion_scheduled_for",
    "pending_revocation",
    "entitlement_token",
    "newest_time_seen",
    "entitlement_last_attempt",
];

/// The folder earlier versions kept the sign-in's device id in, inside the library's base folder.
const SIGN_IN_FOLDER: &str = "security";

/// Removes what earlier versions left behind for a service that no longer exists: the seven
/// sign-in entries in the keychain and the `security` folder. It never touches the person's
/// OpenAI or OpenAlex key, their library or any other folder. Safe to run on every start: with
/// nothing left it does nothing. A failure is logged and ignored, because leftovers are harmless.
pub fn remove_sign_in_leftovers(store: &dyn SecretStore, base_dir: &Path) {
    for entry in SIGN_IN_LEFTOVERS {
        if store.delete(entry).is_err() {
            log::warn!("Could not remove an old sign-in entry from the keychain");
            break;
        }
    }
    let folder = base_dir.join(SIGN_IN_FOLDER);
    if folder.is_dir() {
        if let Err(e) = std::fs::remove_dir_all(&folder) {
            log::warn!("Could not remove the old sign-in folder: {}", e.kind());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn leftovers_go_and_the_persons_keys_stay() {
        let store = MemoryStore::default();
        for entry in SIGN_IN_LEFTOVERS {
            store.set(entry, "old").unwrap();
        }
        store.set("openai_api_key", "fake value one").unwrap();
        store.set("openalex_api_key", "fake value two").unwrap();
        let dir = tempfile::tempdir().unwrap();
        let security = dir.path().join("security");
        std::fs::create_dir_all(&security).unwrap();
        std::fs::write(security.join("device_id"), "x").unwrap();
        std::fs::write(dir.path().join("library.sqlite"), "the library").unwrap();

        remove_sign_in_leftovers(&store, dir.path());

        for entry in SIGN_IN_LEFTOVERS {
            assert_eq!(store.get(entry).unwrap(), None, "{entry}");
        }
        assert!(store.get("openai_api_key").unwrap().is_some());
        assert!(store.get("openalex_api_key").unwrap().is_some());
        assert!(!security.exists());
        assert!(dir.path().join("library.sqlite").exists());
    }

    #[test]
    fn a_keychain_error_does_not_print_what_was_stored() {
        let error = keyring::Error::BadEncoding(b"fake-secret-value".to_vec());
        let printed = format!("{error}");
        assert!(!printed.contains("fake-secret"), "{printed}");
        assert!(!printed.contains("102, 97"), "{printed}");
    }

    #[test]
    fn running_it_again_with_nothing_left_does_nothing() {
        let store = MemoryStore::default();
        let dir = tempfile::tempdir().unwrap();
        remove_sign_in_leftovers(&store, dir.path());
        remove_sign_in_leftovers(&store, dir.path());
    }
}
