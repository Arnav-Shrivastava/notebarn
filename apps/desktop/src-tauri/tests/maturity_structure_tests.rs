// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! A check cannot claim more than has been measured: the "Beta" marker comes from the registry in
//! `integrity/maturity.rs`, through one component, and every screen of a check includes it.

use std::fs;
use std::path::{Path, PathBuf};

fn components() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../src/components")
}

fn read(relative: &str) -> String {
    fs::read_to_string(components().join(relative)).unwrap_or_else(|_| panic!("read {relative}"))
}

fn tsx_files(dir: &Path, out: &mut Vec<PathBuf>) {
    for entry in fs::read_dir(dir).expect("read dir") {
        let path = entry.expect("entry").path();
        if path.is_dir() {
            tsx_files(&path, out);
        } else if path.extension().is_some_and(|e| e == "tsx") {
            out.push(path);
        }
    }
}

#[test]
fn only_one_component_says_beta_and_it_reads_the_registry() {
    let mut files = Vec::new();
    tsx_files(&components(), &mut files);
    let mut sayers: Vec<String> = files
        .iter()
        .filter(|p| fs::read_to_string(p).unwrap().contains("t('verify.beta')"))
        .map(|p| p.file_name().unwrap().to_string_lossy().into_owned())
        .collect();
    sayers.sort();
    assert_eq!(sayers, ["useMaturity.tsx"]);
    let source = read("integrity/useMaturity.tsx");
    assert!(source.contains("ipc.getIntegrityMaturity()"));
    assert!(source.contains("if (!maturity.beta) return null;"));
}

#[test]
fn every_screen_of_the_verification_check_shows_the_marker() {
    for screen in [
        "integrity/VerificationSection.tsx",
        "integrity/CheckReferencesDialog.tsx",
        "integrity/VerificationResultsDialog.tsx",
        "views/LibraryView.tsx",
    ] {
        assert!(
            read(screen).contains("<BetaMarker checkId=\"reference_verification\" />"),
            "{screen} shows the check without its Beta marker"
        );
    }
}

#[test]
fn every_screen_of_the_source_notes_shows_the_marker() {
    for screen in ["integrity/SourceNotesSection.tsx", "views/LibraryView.tsx"] {
        assert!(
            read(screen).contains("<BetaMarker checkId=\"source_hints\" />"),
            "{screen} shows source notes without their Beta marker"
        );
    }
}

#[test]
fn the_checklist_panel_shows_the_marker() {
    assert!(
        read("integrity/ChecklistPanel.tsx").contains("<BetaMarker checkId=\"checklist\" />"),
        "the checklist is shown without its Beta marker"
    );
}
