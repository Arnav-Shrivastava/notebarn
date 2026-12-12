// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use std::collections::HashMap;
use std::io::{Cursor, Read};
use std::time::Instant;

use serde_json::{json, Value};

use super::export::{file_stem, produce, save, Rendered};
use super::model::{ExportKind, ExportRequest, ExportSection, ManuscriptSettings, PageSize};
use super::settings;
use crate::cite::{resources_root, StyleStore};
use crate::db::references::{create_item, delete_item};
use crate::db::workspaces::create_workspace;
use crate::db::{Db, DbPaths};
use crate::models::{AddCreatorInput, CreateItemInput, CreateWorkspaceInput};

struct Library {
    _tmp: tempfile::TempDir,
    db: Db,
    styles: StyleStore,
    workspace: String,
}

fn library() -> Library {
    let tmp = tempfile::tempdir().expect("temp folder");
    let paths = DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("paths");
    let styles = StyleStore::new(&resources_root(None), &paths.library_dir);
    let (db, _) = Db::init(paths).expect("database");
    let workspace = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Paper".into(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("workspace")
    .id;
    Library {
        _tmp: tmp,
        db,
        styles,
        workspace,
    }
}

fn author(first: &str, last: &str, position: i32) -> AddCreatorInput {
    AddCreatorInput {
        creator_type: "author".into(),
        first_name: Some(first.into()),
        last_name: Some(last.into()),
        literal_name: None,
        orcid: None,
        position: Some(position),
    }
}

fn add(library: &Library, family: &str, year: i32, title: &str) -> String {
    create_item(
        &library.db,
        CreateItemInput {
            workspace_id: library.workspace.clone(),
            item_type: "journalArticle".into(),
            title: title.into(),
            abstract_text: None,
            publication_title: Some("Journal of Worked Examples".into()),
            date: Some(year.to_string()),
            volume: Some("12".into()),
            issue: Some("3".into()),
            pages: Some("101-119".into()),
            publisher: None,
            language: None,
            doi: Some(format!("10.5555/{family}.{year}")),
            isbn: None,
            arxiv_id: None,
            pmid: None,
            url: None,
            citation_key: None,
            extra_fields: None,
            status: None,
            creators: Some(vec![author("Ada", family, 0), author("Ben", "Mbeki", 1)]),
            collection_ids: None,
            tags: None,
        },
    )
    .expect("reference")
    .reference
    .id
}

fn text(words: &str) -> Value {
    json!({"type": "text", "text": words})
}

fn paragraph(content: Vec<Value>) -> Value {
    json!({"type": "paragraph", "content": content})
}

fn heading(level: u8, words: &str) -> Value {
    json!({"type": "heading", "attrs": {"level": level}, "content": [text(words)]})
}

fn cite(id: &str, locator: Option<&str>) -> Value {
    json!({"type": "citation", "attrs": {"referenceId": id, "locator": locator,
           "fallbackLabel": "Kept label, 1999"}})
}

/// A 2 by 2 red PNG.
const PNG: &str = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAE0lEQVR4nGP4z8DwnwGM/zMwAAAf7gP9NRsAMwAAAABJRU5ErkJggg==";
/// The same picture with its pixel data damaged.
const DAMAGED: &str = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAE0lEQVR4nJz4z8DwnwGM/zMwAAAf7gP9NRsAMwAAAABJRU5ErkJggg==";

/// Every block an export knows how to write, with citations in the places people put them.
fn paper(a: &str, b: &str, gone: &str) -> Value {
    json!({"type": "doc", "content": [
        heading(1, "Background"),
        paragraph(vec![text("Earlier work "), cite(a, Some("p. 14")), text(" "), cite(b, None),
            text(" agrees, as "), json!({"type": "crossRef", "attrs": {"label": "fig:setup"}}),
            text(" shows. A note"),
            json!({"type": "footnoteRef", "attrs": {"text": "An explicit footnote & a <tag>."}}),
            text(" follows.")]),
        paragraph(vec![
            json!({"type": "text", "text": "Bold", "marks": [{"type": "bold"}]}), text(" and "),
            json!({"type": "text", "text": "linked", "marks":
                [{"type": "link", "attrs": {"href": "https://example.org/a?b=1&c=2"}}]}),
            text(" words, and math "),
            json!({"type": "mathInline", "attrs": {"latex": "e^{i\\pi}+1=0"}})]),
        {"type": "bulletList", "content": [
            {"type": "listItem", "content": [paragraph(vec![text("First point")]),
                {"type": "orderedList", "content": [
                    {"type": "listItem", "content": [paragraph(vec![text("Inner step")])]}]}]},
            {"type": "listItem", "content": [paragraph(vec![text("Second point")])]}]},
        {"type": "taskList", "content": [
            {"type": "taskItem", "attrs": {"checked": true},
             "content": [paragraph(vec![text("Done thing")])]}]},
        {"type": "table", "content": [
            {"type": "tableRow", "content": [
                {"type": "tableHeader", "content": [paragraph(vec![text("Method")])]},
                {"type": "tableHeader", "content": [paragraph(vec![text("Result")])]}]},
            {"type": "tableRow", "content": [
                {"type": "tableCell", "content": [paragraph(vec![text("Counting "), cite(a, None)])]},
                {"type": "tableCell", "content": [paragraph(vec![text("42 | units")])]}]}]},
        {"type": "figureBlock", "attrs": {"src": PNG, "alt": "A red square", "label": "setup"},
         "content": [text("The setup")]},
        {"type": "mathBlock", "attrs": {"latex": "\\label{eq:one} a^2+b^2=c^2", "numbered": true}},
        {"type": "theoremBlock", "attrs": {"kind": "theorem", "title": "Main", "label": "main"},
         "content": [paragraph(vec![text("Every example has a counterexample.")])]},
        {"type": "quoteBlock", "attrs": {"referenceId": b, "quote": "Quoted words", "pageNumber": 7}},
        {"type": "codeBlock", "content": [text("let x = 1;\n    indented();")]},
        {"type": "blockquote", "content": [paragraph(vec![text("A block quotation.")])]},
        {"type": "drawingBlock"},
        {"type": "imageBlock", "attrs": {"src": "https://example.org/remote.png", "alt": "Remote"}},
        paragraph(vec![text("Lost source "), cite(gone, None), text(".")]),
        {"type": "bibliographyBlock"}
    ]})
}

fn request(library: &Library, kind: ExportKind, style: &str, doc: Value) -> ExportRequest {
    ExportRequest {
        workspace_id: library.workspace.clone(),
        kind,
        style_id: style.into(),
        locale: None,
        page_size: PageSize::A4,
        number_headings: true,
        title: "A study of examples".into(),
        authors: "Ada Okafor, Ben Mbeki".into(),
        affiliation: "Example University".into(),
        sections: vec![ExportSection {
            heading: Some("Introduction".into()),
            numbered: true,
            doc,
        }],
    }
}

fn export(library: &Library, request: &ExportRequest) -> Rendered {
    produce(&library.db, &library.styles, &resources_root(None), request).expect("export")
}

fn example() -> (Library, Value) {
    let library = library();
    let a = add(&library, "Okafor", 2019, "Counting examples");
    let b = add(&library, "Rivera", 2021, "Examples in practice");
    let gone = add(&library, "Lost", 1999, "A lost work");
    delete_item(&library.db, &gone).expect("delete");
    let doc = paper(&a, &b, &gone);
    (library, doc)
}

fn parts(docx: &[u8]) -> HashMap<String, Vec<u8>> {
    let mut zip = zip::ZipArchive::new(Cursor::new(docx)).expect("zip");
    (0..zip.len())
        .map(|i| {
            let mut file = zip.by_index(i).expect("entry");
            let mut bytes = Vec::new();
            file.read_to_end(&mut bytes).expect("read");
            (file.name().expect("name").into_owned(), bytes)
        })
        .collect()
}

/// Reads every XML part to the end, so that a file Word would refuse fails here.
fn well_formed(parts: &HashMap<String, Vec<u8>>) {
    for (name, bytes) in parts {
        if !(name.ends_with(".xml") || name.ends_with(".rels")) {
            continue;
        }
        let xml = std::str::from_utf8(bytes).expect("utf-8");
        let mut reader = quick_xml::Reader::from_str(xml);
        reader.config_mut().check_end_names = true;
        let mut open = 0_i32;
        loop {
            match reader.read_event() {
                Ok(quick_xml::events::Event::Start(_)) => open += 1,
                Ok(quick_xml::events::Event::End(_)) => open -= 1,
                Ok(quick_xml::events::Event::Eof) => break,
                Ok(_) => {}
                Err(e) => panic!("{name}: {e}"),
            }
        }
        assert_eq!(open, 0, "{name} has unclosed elements");
    }
}

/// The words of a Word part, in order.
fn words_of(xml: &[u8]) -> String {
    let xml = String::from_utf8_lossy(xml);
    let mut out = String::new();
    for paragraph in xml.split("</w:p>") {
        for piece in paragraph.split("<w:t ").skip(1) {
            if let (Some(start), Some(end)) = (piece.find('>'), piece.find("</w:t>")) {
                out.push_str(&piece[start + 1..end]);
            }
        }
        out.push('\n');
    }
    out.replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&amp;", "&")
}

fn pdf_text(bytes: &[u8]) -> (usize, String) {
    let document = lopdf::Document::load_mem(bytes).expect("a readable PDF");
    let pages: Vec<u32> = document.get_pages().keys().copied().collect();
    let text = document.extract_text(&pages).expect("text");
    (pages.len(), text)
}

/// Writes the file where a person can open it, when `NOTEBARN_EXPORT_DIR` names a folder.
fn keep(name: &str, rendered: &Rendered) {
    if let Some(folder) = std::env::var_os("NOTEBARN_EXPORT_DIR") {
        let folder = std::path::PathBuf::from(folder);
        std::fs::create_dir_all(&folder).expect("folder");
        std::fs::write(
            folder.join(format!("{name}.{}", rendered.extension)),
            &rendered.bytes,
        )
        .expect("write");
    }
}

#[test]
fn a_word_export_has_real_footnotes_lists_tables_pictures_and_a_bibliography() {
    let (library, doc) = example();
    let rendered = export(&library, &request(&library, ExportKind::Docx, "apa", doc));
    keep("example-apa", &rendered);
    let parts = parts(&rendered.bytes);
    well_formed(&parts);
    let body = words_of(&parts["word/document.xml"]);

    for wanted in [
        "A study of examples",
        "Ada Okafor, Ben Mbeki",
        "1 Introduction",
        "1.1 Background",
        // Two citations side by side are one, with the page of the first.
        "Earlier work (Okafor & Mbeki, 2019, p. 14; Rivera & Mbeki, 2021) agrees, as Figure 1 shows.",
        "Figure 1: The setup",
        "Theorem 1 (Main).",
        "“Quoted words” (Rivera & Mbeki, 2021, p. 7)",
        "Lost source [missing reference: Kept label, 1999].",
        "References",
        "Okafor, A., & Mbeki, B. (2019). Counting examples.",
    ] {
        assert!(body.contains(wanted), "missing {wanted:?} in:\n{body}");
    }
    let notes = words_of(&parts["word/footnotes.xml"]);
    assert!(notes.contains("An explicit footnote & a <tag>."), "{notes}");
    let document = String::from_utf8_lossy(&parts["word/document.xml"]);
    assert!(document.contains(r#"w:footnoteReference w:id="1""#));
    assert!(document.contains("<w:tbl>"));
    assert!(document.contains(r#"<a:blip r:embed=""#));
    assert!(parts.contains_key("word/media/image1.png"));
    assert!(
        String::from_utf8_lossy(&parts["word/_rels/document.xml.rels"])
            .contains("https://example.org/a?b=1&amp;c=2")
    );

    assert_eq!(rendered.outcome.citations, 4);
    assert_eq!(rendered.outcome.references, 2);
    let warnings = rendered.outcome.warnings.join("\n");
    for wanted in [
        "no longer in your library",
        "Drawings are not included",
        "linked from the internet",
        "LaTeX source",
    ] {
        assert!(warnings.contains(wanted), "{warnings}");
    }
}

#[test]
fn a_footnote_style_puts_citations_in_footnotes_numbered_with_the_others() {
    let (library, doc) = example();
    let rendered = export(
        &library,
        &request(
            &library,
            ExportKind::Docx,
            "chicago-notes-bibliography",
            doc,
        ),
    );
    let parts = parts(&rendered.bytes);
    well_formed(&parts);
    let body = words_of(&parts["word/document.xml"]);
    assert!(body.contains("Earlier work agrees"), "{body}");
    let notes = words_of(&parts["word/footnotes.xml"]);
    let lines: Vec<&str> = notes.lines().filter(|l| !l.trim().is_empty()).collect();
    assert!(lines[0].contains("Counting Examples"), "{notes}");
    assert!(lines[1].contains("An explicit footnote"), "{notes}");
}

#[test]
fn a_pdf_export_can_be_read_back_and_a_numeric_style_labels_the_bibliography() {
    let (library, doc) = example();
    let rendered = export(&library, &request(&library, ExportKind::Pdf, "ieee", doc));
    keep("example-ieee", &rendered);
    assert!(rendered.bytes.starts_with(b"%PDF-"));
    let (pages, text) = pdf_text(&rendered.bytes);
    assert_eq!(pages as u32, rendered.outcome.pages);
    let joined = text.split_whitespace().collect::<Vec<_>>().join(" ");
    for wanted in [
        "A study of examples",
        "[1, p. 14], [2]",
        "References",
        "[1]",
        "A. Okafor and B. Mbeki",
        "An explicit footnote",
        "Figure 1: The setup",
    ] {
        assert!(joined.contains(wanted), "missing {wanted:?} in:\n{joined}");
    }
    let warnings = rendered.outcome.warnings.join("\n");
    assert!(!warnings.contains("no shape"), "{warnings}");
}

#[test]
fn a_markdown_export_carries_footnotes_and_zips_pictures_beside_the_text() {
    let (library, doc) = example();
    let rendered = export(
        &library,
        &request(&library, ExportKind::Markdown, "apa", doc),
    );
    keep("example-markdown", &rendered);
    assert_eq!(rendered.extension, "zip");
    let parts = parts(&rendered.bytes);
    assert!(parts.contains_key("assets/image1.png"));
    let markdown = String::from_utf8(parts["A study of examples.md"].clone()).expect("utf-8");
    for wanted in [
        "# A study of examples",
        "## 1 Introduction",
        "(Okafor & Mbeki, 2019, p. 14; Rivera & Mbeki, 2021)",
        "[^1]: An explicit footnote",
        "- First point\n    1. Inner step\n- Second point",
        "- [x] Done thing",
        "| Method | Result |",
        "42 \\| units",
        "![A red square](assets/image1.png)",
        "## References",
    ] {
        assert!(
            markdown.contains(wanted),
            "missing {wanted:?} in:\n{markdown}"
        );
    }
}

#[test]
fn headings_are_not_numbered_when_the_section_says_so_and_a_page_without_citations_has_no_list() {
    let library = library();
    let mut request = request(
        &library,
        ExportKind::Markdown,
        "apa",
        json!({"type": "doc", "content": [paragraph(vec![text("Just words.")])]}),
    );
    request.sections[0].numbered = false;
    let rendered = export(&library, &request);
    let markdown = String::from_utf8(rendered.bytes).expect("utf-8");
    assert!(markdown.contains("## Introduction"), "{markdown}");
    assert!(!markdown.contains("References"), "{markdown}");
}

#[test]
fn a_damaged_picture_is_left_out_of_the_pdf_instead_of_stopping_the_export() {
    let library = library();
    let doc = json!({"type": "doc", "content": [
        paragraph(vec![text("Before.")]),
        {"type": "imageBlock", "attrs": {"src": DAMAGED, "alt": "Damaged"}},
        {"type": "imageBlock", "attrs": {"src": PNG, "alt": "Fine"}},
        paragraph(vec![text("After.")])
    ]});
    let rendered = export(&library, &request(&library, ExportKind::Pdf, "apa", doc));
    let warnings = rendered.outcome.warnings.join("\n");
    assert!(warnings.contains("damaged picture"), "{warnings}");
    let (_, text) = pdf_text(&rendered.bytes);
    assert!(text.contains("After."), "{text}");
}

#[test]
fn each_footnote_is_on_the_same_page_as_its_number() {
    let library = library();
    let content: Vec<Value> = (0..60)
        .map(|i| {
            // The words and the note carry the same tag, so a page can be checked for both.
            paragraph(vec![
                text(&SENTENCE.repeat(1 + i % 4)),
                text(&format!("claim-{i:02}-here")),
                json!({"type": "footnoteRef", "attrs": {"text":
                    format!("note-{i:02}-here. {}", SENTENCE.repeat(i % 3))}}),
            ])
        })
        .collect();
    let doc = json!({"type": "doc", "content": content});
    let rendered = export(&library, &request(&library, ExportKind::Pdf, "apa", doc));
    keep("footnotes", &rendered);
    let document = lopdf::Document::load_mem(&rendered.bytes).expect("a readable PDF");
    let pages: Vec<String> = document
        .get_pages()
        .keys()
        .map(|&page| {
            document
                .extract_text(&[page])
                .expect("text")
                .split_whitespace()
                .collect()
        })
        .collect();
    assert!(pages.len() > 3, "{} pages", pages.len());
    for i in 0..60 {
        let on = |tag: String| pages.iter().position(|p| p.contains(&tag));
        let claim = on(format!("claim-{i:02}-here"));
        let note = on(format!("note-{i:02}-here"));
        assert!(claim.is_some(), "claim {i} is missing");
        assert_eq!(claim, note, "claim and note {i} are on different pages");
    }
}

#[test]
fn a_saved_export_never_replaces_a_file_that_is_there() {
    let folder = tempfile::tempdir().expect("folder");
    let first = save(folder.path(), "Paper", "docx", b"one").expect("first");
    let second = save(folder.path(), "Paper", "docx", b"two").expect("second");
    assert_eq!(second.file_name().unwrap(), "Paper (2).docx");
    assert_eq!(std::fs::read(first).expect("read"), b"one");
    assert_eq!(file_stem("A/B: \"C\"? "), "A B C");
    assert_eq!(file_stem("..."), "Manuscript");
    assert_eq!(file_stem(".hidden"), "hidden");
}

#[test]
fn manuscript_settings_are_kept_per_page() {
    let library = library();
    let chosen = ManuscriptSettings {
        title: "Title".into(),
        word_goal: Some(8000),
        page_size: PageSize::Letter,
        number_headings: true,
        ..ManuscriptSettings::default()
    };
    library
        .db
        .with_writer(|conn| settings::save(conn, &library.workspace, "page-1", &chosen))
        .expect("save");
    library
        .db
        .with_writer(|conn| settings::save(conn, &library.workspace, "page-1", &chosen))
        .expect("save again");
    let read = |page: &str| {
        library
            .db
            .with_reader(|conn| settings::load(conn, &library.workspace, page))
            .expect("load")
    };
    assert_eq!(read("page-1"), Some(chosen.clone()));
    assert_eq!(read("page-2"), None);
}

const SENTENCE: &str = "The measurements in this part of the study follow the procedure that was \
    described before, and the values reported here are the means of the repeated trials. ";

/// About 60 A4 pages: 8 sections, headings, paragraphs and 150 citations of 150 works.
fn long_manuscript(library: &Library) -> Vec<ExportSection> {
    let ids: Vec<String> = (0..150)
        .map(|i| {
            add(
                library,
                &format!("Author{i:03}"),
                1990 + i % 30,
                &format!("The {i}th study of a measurable effect in a longer title"),
            )
        })
        .collect();
    let mut next = ids.iter();
    (0..8)
        .map(|s| {
            let mut content = vec![heading(1, &format!("Part {}", s + 1))];
            for p in 0..28 {
                if p % 6 == 0 {
                    content.push(heading(2, "A closer look"));
                }
                let mut line = vec![text(&SENTENCE.repeat(3))];
                if let Some(id) = next.next() {
                    line.push(cite(id, None));
                    line.push(text(" "));
                }
                line.push(text(&SENTENCE.repeat(2)));
                content.push(paragraph(line));
            }
            ExportSection {
                heading: Some(format!("Section {}", s + 1)),
                numbered: true,
                doc: json!({"type": "doc", "content": content}),
            }
        })
        .collect()
}

/// The exit check: 150 citations, three styles, every format. The times are printed; the limit is
/// only there to catch something that has gone badly wrong in an unoptimized test build.
#[test]
fn a_60_page_manuscript_with_150_citations_exports_in_three_styles() {
    let library = library();
    let sections = long_manuscript(&library);
    let words: usize = sections
        .iter()
        .map(|s| {
            let doc = s.doc.to_string();
            doc.split_whitespace().count()
        })
        .sum();
    println!("about {words} words");

    for style in [
        "apa",
        "ieee",
        "chicago-notes-bibliography",
        "elsevier-vancouver",
    ] {
        for kind in [ExportKind::Docx, ExportKind::Pdf, ExportKind::Markdown] {
            let mut request = request(&library, kind, style, Value::Null);
            request.sections = sections.clone();
            let started = Instant::now();
            let rendered = export(&library, &request);
            let took = started.elapsed();
            println!(
                "{style} {}: {:.2} s, {} KB, {} citations, {} references, {} pages",
                kind.extension(),
                took.as_secs_f32(),
                rendered.bytes.len() / 1024,
                rendered.outcome.citations,
                rendered.outcome.references,
                rendered.outcome.pages,
            );
            keep(&format!("long-{style}"), &rendered);
            assert!(took.as_secs() < 20, "{style} {kind:?} took {took:?}");
            assert_eq!(rendered.outcome.citations, 150);
            assert_eq!(rendered.outcome.references, 150);
            assert!(
                rendered.outcome.warnings.is_empty(),
                "{:?}",
                rendered.outcome.warnings
            );
            match kind {
                ExportKind::Docx => {
                    let parts = parts(&rendered.bytes);
                    well_formed(&parts);
                    // Some styles set titles in title case.
                    let body = words_of(&parts["word/document.xml"]).to_lowercase();
                    for i in 0..150 {
                        assert!(body.contains(&format!("the {i}th study")), "{style}: {i}");
                    }
                }
                ExportKind::Pdf => {
                    assert!(rendered.outcome.pages >= 55, "{}", rendered.outcome.pages);
                    let (_, text) = pdf_text(&rendered.bytes);
                    let joined: String = text.split_whitespace().collect();
                    for i in 0..150 {
                        assert!(joined.contains(&format!("Author{i:03}")), "{style}: {i}");
                    }
                }
                ExportKind::Markdown => {}
            }
        }
    }
}
