// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The import wizard's "File Path" mode: the path is read into the text the importers take.

use notebarn_lib::error::UserSafeError;
use notebarn_lib::importers::{preview_import, source_text};
use tempfile::tempdir;

const BIB: &str = "@article{a2013,\n  author = {Kucsko, G.},\n  title = {Nanometre-scale thermometry in a living cell},\n  year = {2013}\n}\n";
const RIS: &str = "TY  - JOUR\nAU  - Kucsko, G.\nTI  - Nanometre-scale thermometry in a living cell\nPY  - 2013\nER  - \n";
const CSL: &str = r#"[{"id":"a","type":"article-journal","title":"Nanometre-scale thermometry in a living cell"}]"#;

fn shown(format: &str, input: &str) -> String {
    let error = source_text(format, input, true).expect_err("must be refused");
    UserSafeError::from(error).message
}

#[test]
fn a_file_path_imports_what_the_file_holds() {
    let dir = tempdir().unwrap();
    for (format, name, content) in [
        ("bibtex", "refs.bib", BIB),
        ("ris", "refs.ris", RIS),
        ("csl-json", "refs.json", CSL),
    ] {
        let path = dir.path().join(name);
        std::fs::write(&path, content).unwrap();
        let text = source_text(format, path.to_str().unwrap(), true).unwrap();
        let preview = preview_import(format, &text).unwrap();
        assert_eq!(preview.total_items, 1, "{format}");
    }
}

#[test]
fn a_quoted_path_and_a_byte_order_mark_are_accepted() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("my references.bib");
    std::fs::write(&path, format!("\u{feff}{BIB}")).unwrap();
    let quoted = format!("\"{}\"", path.display());
    let text = source_text("bibtex", &quoted, true).unwrap();
    assert_eq!(text, BIB);
}

#[test]
fn pasted_text_and_a_zotero_folder_are_passed_through() {
    assert_eq!(source_text("bibtex", BIB, false).unwrap(), BIB);
    assert_eq!(
        source_text("zotero", "C:\\Users\\Name\\Zotero", true).unwrap(),
        "C:\\Users\\Name\\Zotero"
    );
}

#[test]
fn a_path_that_cannot_be_read_says_why_without_naming_it() {
    let dir = tempdir().unwrap();
    let missing = dir.path().join("secret-thesis.bib");
    let message = shown("bibtex", missing.to_str().unwrap());
    assert!(
        message.starts_with("No file was found at that path."),
        "{message}"
    );
    assert!(!message.contains("secret-thesis"));

    let folder = shown("bibtex", dir.path().to_str().unwrap());
    assert!(folder.starts_with("That path is a folder."), "{folder}");

    let latin1 = dir.path().join("old.bib");
    std::fs::write(&latin1, [b'@', 0xE9, 0xFF]).unwrap();
    let encoding = shown("bibtex", latin1.to_str().unwrap());
    assert!(
        encoding.starts_with("That file is not UTF-8 text."),
        "{encoding}"
    );
}
