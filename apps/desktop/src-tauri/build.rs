// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Builds the app and makes sure the bundled embedding model is in place.
//!
//! The model is fetched here, at build time, from Hugging Face at the revision pinned in
//! `model_pin.rs`, and each file must hash to the pinned SHA-256 or the build fails. The installed
//! app never contacts Hugging Face. The files are bundled as Tauri resources and are not committed
//! to git.
//!
//! `NOTEBARN_MODEL_FETCH=skip` skips the download (lint-only builds). The app then has no model:
//! search is by words only and Settings, Search says so.

use std::path::{Path, PathBuf};
use std::process::Command;

include!("model_pin.rs");
include!("model_check.rs");

fn main() {
    println!("cargo:rerun-if-changed=model_pin.rs");
    println!("cargo:rerun-if-changed=model_check.rs");
    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rerun-if-env-changed=NOTEBARN_MODEL_FETCH");

    windows_manifest_for_tests();

    let dir =
        PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").expect("cargo sets the manifest dir"))
            .join("resources")
            .join("models")
            .join(MODEL_FOLDER);
    std::fs::create_dir_all(&dir).expect("create the model folder");

    if std::env::var("NOTEBARN_MODEL_FETCH").as_deref() == Ok("skip") {
        // The resources setting needs at least one file to match.
        std::fs::write(
            dir.join("NOT-DOWNLOADED.txt"),
            "This build skipped the model download (NOTEBARN_MODEL_FETCH=skip). Search by meaning is off.\n",
        )
        .expect("write the placeholder");
        println!("cargo:warning=Embedding model not fetched (NOTEBARN_MODEL_FETCH=skip): search by meaning is off in this build");
    } else {
        for file in &MODEL_FILES {
            ensure_file(&dir, file);
        }
        let _ = std::fs::remove_file(dir.join("NOT-DOWNLOADED.txt"));
    }
    for file in &MODEL_FILES {
        println!(
            "cargo:rerun-if-changed=resources/models/{MODEL_FOLDER}/{}",
            file.local_name
        );
    }

    tauri_build::build()
}

/// Leaves `dir/<local_name>` holding the pinned file, fetching it if needed. Panics (failing the
/// build) if the download fails or the bytes do not hash to the pinned value.
fn ensure_file(dir: &Path, file: &PinnedFile) {
    let target = dir.join(file.local_name);
    if check_file(&target, file.sha256, file.size_bytes).is_ok() {
        return;
    }

    let url = format!(
        "https://huggingface.co/{MODEL_REPO}/resolve/{MODEL_REVISION}/{}",
        file.remote_path
    );
    let partial = dir.join(format!("{}.part", file.local_name));
    println!(
        "cargo:warning=Fetching {} from Hugging Face at revision {MODEL_REVISION}",
        file.remote_path
    );
    let status = Command::new("curl")
        .args(["--fail", "--silent", "--show-error", "--location"])
        .args(["--proto", "=https", "--tlsv1.2", "--retry", "3"])
        .arg("--output")
        .arg(&partial)
        .arg(&url)
        .status()
        .unwrap_or_else(|e| {
            panic!("could not run curl to fetch {url}: {e}. Install curl, or place the file at {target:?} yourself")
        });
    if !status.success() {
        let _ = std::fs::remove_file(&partial);
        panic!("curl could not fetch {url} ({status})");
    }

    if let Err(why) = check_file(&partial, file.sha256, file.size_bytes) {
        let _ = std::fs::remove_file(&partial);
        panic!(
            "{} does not match the pinned file ({why:?}). The build stops here on purpose.",
            file.remote_path
        );
    }
    std::fs::rename(&partial, &target).expect("move the checked file into place");
}

/// A test program that builds a stand-in app imports `TaskDialogIndirect`, which is only in the
/// version 6 common controls. Tauri gives that manifest to the app and not to test programs.
fn windows_manifest_for_tests() {
    let target = |name: &str| std::env::var(name).unwrap_or_default();
    if target("CARGO_CFG_TARGET_OS") == "windows" && target("CARGO_CFG_TARGET_ENV") == "msvc" {
        println!("cargo:rustc-link-arg-tests=/MANIFEST:EMBED");
        println!(
            "cargo:rustc-link-arg-tests=/MANIFESTDEPENDENCY:type='win32' \
             name='Microsoft.Windows.Common-Controls' version='6.0.0.0' processorArchitecture='*' \
             publicKeyToken='6595b64144ccf1df' language='*'"
        );
    }
}
