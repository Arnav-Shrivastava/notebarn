// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Finding the bundled model and checking it is the file we pinned. Nothing here uses the network:
//! the model ships inside the installer.

use super::pin::{check_file, FileCheck, MODEL_FILES, MODEL_FOLDER};
use std::path::{Path, PathBuf};

/// Why search by meaning is off.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ModelProblem {
    /// The files are not where the installer puts them.
    Missing,
    /// A file is there but is not the one that was pinned.
    Damaged,
}

impl ModelProblem {
    /// What Settings, Search says. It tells the person what to do next.
    pub fn message(&self) -> &'static str {
        "Search by meaning is not available. Reinstall Notebarn to repair it."
    }
}

/// A folder holding a model whose files all matched their pinned checksums.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CheckedModel {
    dir: PathBuf,
}

impl CheckedModel {
    pub fn onnx_path(&self) -> PathBuf {
        self.dir.join("model.onnx")
    }

    pub fn tokenizer_path(&self) -> PathBuf {
        self.dir.join("tokenizer.json")
    }
}

/// The places the model may be, best first: next to the app (where the installer puts it), and in
/// a development build the folder the build script fetched it into. A development build or a test
/// may also point at a folder with `NOTEBARN_MODEL_DIR`.
pub fn candidate_dirs(resource_dir: Option<&Path>) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    #[cfg(any(test, debug_assertions))]
    if let Some(dir) = std::env::var_os("NOTEBARN_MODEL_DIR").filter(|d| !d.is_empty()) {
        dirs.push(PathBuf::from(dir));
    }
    if let Some(resources) = resource_dir {
        dirs.push(
            resources
                .join("resources")
                .join("models")
                .join(MODEL_FOLDER),
        );
    }
    #[cfg(any(test, debug_assertions))]
    dirs.push(
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("resources")
            .join("models")
            .join(MODEL_FOLDER),
    );
    dirs
}

/// Checks every pinned file in `dir` (size and SHA-256). This reads the whole model, about 133 MB,
/// so it belongs on the background thread, never the main one.
pub fn verify(dir: &Path) -> Result<CheckedModel, ModelProblem> {
    for file in &MODEL_FILES {
        match check_file(&dir.join(file.local_name), file.sha256, file.size_bytes) {
            Ok(()) => {}
            Err(FileCheck::Missing) => return Err(ModelProblem::Missing),
            Err(FileCheck::WrongSize { .. } | FileCheck::WrongChecksum { .. }) => {
                return Err(ModelProblem::Damaged)
            }
        }
    }
    Ok(CheckedModel {
        dir: dir.to_path_buf(),
    })
}

/// Finds the first candidate folder that has the files, and checks it.
pub fn find_and_verify(resource_dir: Option<&Path>) -> Result<CheckedModel, ModelProblem> {
    let mut problem = ModelProblem::Missing;
    for dir in candidate_dirs(resource_dir) {
        match verify(&dir) {
            Ok(model) => return Ok(model),
            Err(ModelProblem::Damaged) => problem = ModelProblem::Damaged,
            Err(ModelProblem::Missing) => {}
        }
    }
    Err(problem)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn real_model_dir() -> Option<PathBuf> {
        candidate_dirs(None)
            .into_iter()
            .find(|dir| verify(dir).is_ok())
    }

    #[test]
    fn an_empty_folder_is_missing() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(verify(dir.path()), Err(ModelProblem::Missing));
    }

    #[test]
    fn a_file_with_the_wrong_size_is_damaged() {
        let dir = tempfile::tempdir().unwrap();
        for file in &MODEL_FILES {
            std::fs::write(dir.path().join(file.local_name), b"not the model").unwrap();
        }
        assert_eq!(verify(dir.path()), Err(ModelProblem::Damaged));
        assert!(ModelProblem::Damaged
            .message()
            .contains("Reinstall Notebarn to repair it"));
    }

    #[test]
    fn a_file_of_the_right_size_with_the_wrong_bytes_is_refused_by_its_checksum() {
        let dir = tempfile::tempdir().unwrap();
        for file in &MODEL_FILES {
            let path = dir.path().join(file.local_name);
            let f = std::fs::File::create(&path).unwrap();
            f.set_len(file.size_bytes).unwrap();
        }
        assert_eq!(verify(dir.path()), Err(ModelProblem::Damaged));
        let tokenizer = &MODEL_FILES[1];
        let found = check_file(
            &dir.path().join(tokenizer.local_name),
            tokenizer.sha256,
            tokenizer.size_bytes,
        );
        assert!(matches!(found, Err(FileCheck::WrongChecksum { .. })));
    }

    #[test]
    fn the_bundled_model_is_the_pinned_one() {
        let Some(dir) = real_model_dir() else {
            panic!("the model was not fetched by the build; run a build without NOTEBARN_MODEL_FETCH=skip");
        };
        let model = verify(&dir).unwrap();
        assert!(model.onnx_path().exists() && model.tokenizer_path().exists());
    }

    #[test]
    fn a_missing_folder_is_reported_before_a_damaged_one_is_hidden() {
        let empty = tempfile::tempdir().unwrap();
        assert_eq!(
            find_and_verify(Some(empty.path())).is_ok(),
            real_model_dir().is_some(),
            "the development folder is the fallback"
        );
    }
}
