// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The embedding model Notebarn bundles, pinned to one revision and one checksum per file.
//
// This file is read by two programs: `build.rs`, which fetches the files and refuses to build
// on a mismatch, and the app itself (`search::embedding::pin`), which checks the files again
// before it uses them. Changing the model means changing this file and nothing else.

/// The model on Hugging Face. MIT licence (read on its model card, 2026-11-30).
pub const MODEL_REPO: &str = "BAAI/bge-small-en-v1.5";

/// The commit the files below were taken from.
pub const MODEL_REVISION: &str = "5c38ec7c405ec4b44b94cc5a9bb96e735b38267a";

/// The length of one embedding.
pub const MODEL_DIMENSION: usize = 384;

/// The folder, under the app's resources, that holds the files.
pub const MODEL_FOLDER: &str = "bge-small-en-v1.5";

/// One file of the model: where it comes from, what it is called here and what it must hash to.
pub struct PinnedFile {
    pub remote_path: &'static str,
    pub local_name: &'static str,
    pub sha256: &'static str,
    pub size_bytes: u64,
}

pub const MODEL_FILES: [PinnedFile; 2] = [
    PinnedFile {
        remote_path: "onnx/model.onnx",
        local_name: "model.onnx",
        sha256: "828e1496d7fabb79cfa4dcd84fa38625c0d3d21da474a00f08db0f559940cf35",
        size_bytes: 133_093_490,
    },
    PinnedFile {
        remote_path: "tokenizer.json",
        local_name: "tokenizer.json",
        sha256: "d241a60d5e8f04cc1b2b3e9ef7a4921b27bf526d9f6050ab90f9267a1f9e5c66",
        size_bytes: 711_396,
    },
];
