// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Checking a file against a pinned SHA-256. Included by `build.rs` (before bundling) and by the
// app (before using the bundled model), so both apply the same rule.

/// The SHA-256 of a file, as lowercase hex. Reads in chunks, so a large model does not have to fit
/// in memory.
pub fn sha256_hex(path: &std::path::Path) -> std::io::Result<String> {
    use sha2::{Digest, Sha256};
    use std::io::Read;

    let mut file = std::fs::File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 1 << 20];
    loop {
        let n = file.read(&mut buffer)?;
        if n == 0 {
            break;
        }
        hasher.update(&buffer[..n]);
    }
    Ok(hasher.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

/// Why a file is not the pinned file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FileCheck {
    Missing,
    WrongSize { expected: u64, found: u64 },
    WrongChecksum { expected: String, found: String },
}

/// Ok when the file exists, has the pinned size and hashes to the pinned SHA-256.
pub fn check_file(path: &std::path::Path, expected_sha256: &str, expected_size: u64) -> Result<(), FileCheck> {
    let Ok(metadata) = std::fs::metadata(path) else {
        return Err(FileCheck::Missing);
    };
    if metadata.len() != expected_size {
        return Err(FileCheck::WrongSize {
            expected: expected_size,
            found: metadata.len(),
        });
    }
    match sha256_hex(path) {
        Ok(found) if found == expected_sha256 => Ok(()),
        Ok(found) => Err(FileCheck::WrongChecksum {
            expected: expected_sha256.to_string(),
            found,
        }),
        Err(_) => Err(FileCheck::Missing),
    }
}
