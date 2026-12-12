// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Citations and bibliographies from CSL style files. Everything here runs on this computer: the
//! styles and locales are files shipped with the app (or ones the person added), and the
//! references come from the local library. Nothing in this module uses the network.

pub mod commands;
pub mod entry;
pub mod render;
pub mod sources;
pub mod styles;
pub mod tidy;

#[cfg(test)]
mod tests;

pub use render::{CitationCluster, CitationRef, RenderedCitations, Run};
pub use styles::{StyleInfo, StyleKind, StyleStore};

use std::path::{Path, PathBuf};

/// The folder that holds `csl/` and `fonts/`: next to the app where the installer puts it, or the
/// source folder in a development build and in tests.
pub fn resources_root(resource_dir: Option<&Path>) -> PathBuf {
    if let Some(dir) = resource_dir {
        let installed = dir.join("resources");
        if installed.join("csl").is_dir() {
            return installed;
        }
    }
    Path::new(env!("CARGO_MANIFEST_DIR")).join("resources")
}
