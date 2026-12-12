// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Files built to break the app: PDFs and imports from somebody who has read the source. Each must
//! end in an ordinary answer (read, or refused), within a time limit, and write nothing outside the
//! library folder.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::time::Duration;

use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::importers::{execute_import, preview_import};
use notebarn_lib::models::workspace::CreateWorkspaceInput;
use notebarn_lib::reader::extractor::{create_test_pdf_bytes, extract_text_from_bytes};
use notebarn_lib::reader::page_image::PageRenderer;
use rusqlite::Connection;

const TIME_LIMIT: Duration = Duration::from_secs(120);
const CANARY: &str = "a secret outside the library";

/// A folder holding the library and, beside it, a file nothing may read or change.
struct Sandbox {
    root: tempfile::TempDir,
    db: Db,
    workspace: String,
}

impl Sandbox {
    fn new() -> Self {
        let root = tempfile::tempdir().unwrap();
        std::fs::write(root.path().join("canary.pdf"), CANARY).unwrap();
        let paths = DbPaths::from_base_dir(root.path().join("app")).unwrap();
        let (db, _) = Db::init(paths).unwrap();
        let workspace = create_workspace(
            &db,
            CreateWorkspaceInput {
                name: "Hostile input".to_string(),
                slug: None,
                icon: None,
                description: None,
            },
        )
        .unwrap()
        .id;
        Self {
            root,
            db,
            workspace,
        }
    }

    fn import(&self, format: &str, content: &str) {
        let _ = preview_import(format, content);
        let _ = self.db.with_writer(|conn| {
            execute_import(
                conn,
                &self.db.paths().library_dir,
                &self.workspace,
                format,
                content,
            )
        });
    }

    /// Everything beside the app's own folder, with what it holds.
    fn outside(&self) -> BTreeSet<(PathBuf, Vec<u8>)> {
        let mut found = BTreeSet::new();
        for entry in std::fs::read_dir(self.root.path()).unwrap() {
            let path = entry.unwrap().path();
            if path
                .file_name()
                .is_some_and(|n| n == "app" || n == "zotero")
            {
                continue;
            }
            let bytes = std::fs::read(&path).unwrap_or_default();
            found.insert((path, bytes));
        }
        found
    }

    /// Every file the library holds.
    fn library_files(&self) -> Vec<PathBuf> {
        fn walk(folder: &Path, out: &mut Vec<PathBuf>) {
            for entry in std::fs::read_dir(folder).into_iter().flatten().flatten() {
                let path = entry.path();
                if path.is_dir() {
                    walk(&path, out);
                } else {
                    out.push(path);
                }
            }
        }
        let mut out = Vec::new();
        walk(&self.db.paths().library_dir.join("files"), &mut out);
        out
    }

    fn count(&self, sql: &str) -> i64 {
        self.db
            .with_reader(|conn| Ok(conn.query_row(sql, [], |r| r.get(0))?))
            .unwrap()
    }
}

/// Runs `work` on its own thread and fails if it panics or does not finish.
fn finishes(name: &str, work: impl FnOnce() + Send + 'static) {
    let (done, waiting) = mpsc::channel();
    let thread = std::thread::spawn(move || {
        work();
        let _ = done.send(());
    });
    match waiting.recv_timeout(TIME_LIMIT) {
        Ok(()) => thread.join().unwrap(),
        Err(mpsc::RecvTimeoutError::Timeout) => panic!("{name} did not finish"),
        Err(mpsc::RecvTimeoutError::Disconnected) => panic!("{name} panicked"),
    }
}

/// A PDF made of the given objects, with a correct cross-reference table.
fn pdf(objects: &[Vec<u8>], trailer: &str) -> Vec<u8> {
    let mut out = b"%PDF-1.7\n".to_vec();
    let mut offsets = Vec::new();
    for (index, body) in objects.iter().enumerate() {
        offsets.push(out.len());
        out.extend(format!("{} 0 obj\n", index + 1).into_bytes());
        out.extend(body);
        out.extend(b"\nendobj\n");
    }
    let table = out.len();
    out.extend(format!("xref\n0 {}\n0000000000 65535 f \n", objects.len() + 1).into_bytes());
    for offset in offsets {
        out.extend(format!("{offset:010} 00000 n \n").into_bytes());
    }
    out.extend(
        format!(
            "trailer\n<< /Size {} /Root 1 0 R {trailer} >>\nstartxref\n{table}\n%%EOF",
            objects.len() + 1
        )
        .into_bytes(),
    );
    out
}

fn one_page(extra: &str, contents: Vec<u8>) -> Vec<u8> {
    pdf(
        &[
            b"<< /Type /Catalog /Pages 2 0 R >>".to_vec(),
            b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>".to_vec(),
            format!(
                "<< /Type /Page /Parent 2 0 R /Contents 4 0 R /MediaBox [0 0 612 792] {extra} >>"
            )
            .into_bytes(),
            contents,
        ],
        "",
    )
}

fn stream(dictionary: &str, data: &[u8]) -> Vec<u8> {
    let mut out = format!("<< {dictionary} /Length {} >>\nstream\n", data.len()).into_bytes();
    out.extend(data);
    out.extend(b"\nendstream");
    out
}

/// A page whose few hundred kilobytes unpack to far more than the reader will hold.
fn decompression_bomb() -> Vec<u8> {
    let mut bomb = lopdf::Stream::new(lopdf::Dictionary::new(), vec![b' '; 300 * 1024 * 1024]);
    bomb.compress().unwrap();
    assert!(bomb.content.len() < 1024 * 1024, "it is small on disk");
    one_page("", stream("/Filter /FlateDecode", &bomb.content))
}

fn hostile_pdfs() -> Vec<(String, Vec<u8>)> {
    let good = create_test_pdf_bytes("A title", &["Some words on a page"]).unwrap();
    let mut list: Vec<(String, Vec<u8>)> = vec![
        ("empty".into(), Vec::new()),
        ("header only".into(), b"%PDF-1.7".to_vec()),
        ("not a pdf".into(), b"<html>not a paper</html>".to_vec()),
        (
            "arrays nested a hundred thousand deep".into(),
            one_page(&format!("/X {}", "[".repeat(100_000)), stream("", b"")),
        ),
        (
            "dictionaries nested a hundred thousand deep".into(),
            one_page(&format!("/X {}", "<< /A ".repeat(100_000)), stream("", b"")),
        ),
        (
            "a page tree that contains itself".into(),
            pdf(
                &[
                    b"<< /Type /Catalog /Pages 2 0 R >>".to_vec(),
                    b"<< /Type /Pages /Kids [2 0 R] /Count 1 >>".to_vec(),
                ],
                "",
            ),
        ),
        (
            "a cross reference that points at itself".into(),
            {
                let mut bytes = one_page("", stream("", b""));
                let table = bytes.windows(4).position(|w| w == b"xref").unwrap();
                let text = String::from_utf8(bytes.clone()).unwrap();
                bytes = text
                    .replace("/Root 1 0 R", &format!("/Root 1 0 R /Prev {table}"))
                    .into_bytes();
                bytes
            },
        ),
        (
            "a length of four thousand million".into(),
            one_page("", b"<< /Length 4000000000 >>\nstream\nBT ET\nendstream".to_vec()),
        ),
        (
            "an object count of four thousand million".into(),
            b"%PDF-1.7\nxref\n0 4000000000\n0000000000 65535 f \ntrailer\n<< /Size 4000000000 >>\nstartxref\n9\n%%EOF"
                .to_vec(),
        ),
        (
            "a page the size of a country".into(),
            one_page("/MediaBox [0 0 100000000 100000000]", stream("", b"0 0 10 10 re f")),
        ),
        ("a decompression bomb".into(), decompression_bomb()),
    ];
    for percent in [10, 35, 50, 75, 90, 99] {
        list.push((
            format!("cut off at {percent} percent"),
            good[..good.len() * percent / 100].to_vec(),
        ));
    }
    // The same damage on every run: one byte changed every few bytes, all through the file.
    for (index, at) in (0..good.len()).step_by(7).enumerate() {
        let mut damaged = good.clone();
        damaged[at] ^= [0x01, 0x20, 0x80, 0xff][index % 4];
        list.push((format!("a changed byte at {at}"), damaged));
    }
    list
}

#[test]
fn hostile_pdfs_are_read_or_refused_and_touch_nothing_else() {
    let sandbox = Sandbox::new();
    let before = sandbox.outside();
    let library = sandbox.db.paths().library_dir.clone();
    let list = hostile_pdfs();
    println!("{} hostile PDFs", list.len());
    for (name, bytes) in list {
        let library = library.clone();
        finishes(&name, move || {
            let _ = extract_text_from_bytes(&bytes);
            if let Ok(renderer) = PageRenderer::open(std::sync::Arc::new(bytes.clone())) {
                if renderer.page_count() > 0 {
                    let _ = renderer.draw(1);
                }
            }
            // Stored like any attachment: by what it holds, never by what it says.
            let conn = Connection::open_in_memory().unwrap();
            let _ = notebarn_lib::filestore::store_bytes(
                &library,
                &conn,
                "workspace",
                &bytes,
                "../../../escape.pdf",
                "application/pdf",
            );
        });
    }
    assert_eq!(sandbox.outside(), before);
}

#[test]
fn hostile_bibliography_files_are_read_or_refused() {
    let canary = Sandbox::new();
    let canary_path = canary
        .root
        .path()
        .join("canary.pdf")
        .to_string_lossy()
        .replace('\\', "/");
    let entities: String = (1..12)
        .map(|n| format!("<!ENTITY e{n} \"{}\">", format!("&e{};", n - 1).repeat(10)))
        .collect();
    let cases: Vec<(&'static str, String)> = vec![
        ("bibtex", format!("@article{{a, title = {}x{}}}", "{".repeat(200_000), "}".repeat(200_000))),
        ("bibtex", format!("@article{{a, title = {{{}", "{".repeat(200_000))),
        ("bibtex", format!("@article{{a, title = {{{}}}}}", "\\emph{".repeat(50_000))),
        ("bibtex", "@".repeat(300_000)),
        ("bibtex", format!("@article{{a, title={{T}}, file = {{{canary_path}}}}}")),
        ("ris", "TY  - JOUR\n".repeat(50_000)),
        ("ris", format!("TY  - JOUR\nTI  - {}\nL1  - {canary_path}\nER  - \n", "A".repeat(5_000_000))),
        ("csl-json", "[".repeat(500_000)),
        ("csl-json", format!("{}1{}", "{\"a\":".repeat(100_000), "}".repeat(100_000))),
        ("csl-json", "{\"not\": \"a list\"}".to_string()),
        (
            "endnote-xml",
            format!("<?xml version=\"1.0\"?><!DOCTYPE x [<!ENTITY e0 \"boom\">{entities}]><xml><records><record><titles><title>&e11;</title></titles></record></records></xml>"),
        ),
        (
            "endnote-xml",
            format!("<?xml version=\"1.0\"?><!DOCTYPE x [<!ENTITY f SYSTEM \"file:///{canary_path}\">]><xml><records><record><titles><title>&f;</title></titles></record></records></xml>"),
        ),
        ("endnote-xml", "<xml><records><record>".repeat(100_000)),
        ("doi-list", "10.1000/x\n".repeat(20_000)),
        ("doi-list", "\u{0}\u{1}\u{2}\u{ffff}".repeat(10_000)),
    ];
    for (number, (format, content)) in cases.into_iter().enumerate() {
        let sandbox = Sandbox::new();
        let before = sandbox.outside();
        let name = format!("case {number} ({format})");
        finishes(&name.clone(), move || {
            sandbox.import(format, &content);
            assert_eq!(sandbox.outside(), before, "{name}");
            assert!(sandbox.library_files().is_empty(), "{name} copied a file");
            // No title holds what the canary holds.
            assert_eq!(
                sandbox.count(&format!(
                    "SELECT count(*) FROM reference WHERE title LIKE '%{CANARY}%'"
                )),
                0,
                "{name} read a file"
            );
        });
    }
}

/// A Zotero data folder with the tables the importer reads. `attachments` are
/// (key, link mode, recorded path).
fn zotero_folder(folder: &Path, attachments: &[(&str, i64, &str)]) -> Connection {
    std::fs::create_dir_all(folder.join("storage")).unwrap();
    let conn = Connection::open(folder.join("zotero.sqlite")).unwrap();
    conn.execute_batch(
        "CREATE TABLE itemTypes (itemTypeID INTEGER PRIMARY KEY, typeName TEXT);
         CREATE TABLE items (itemID INTEGER PRIMARY KEY, itemTypeID INT, key TEXT, dateAdded TEXT, dateModified TEXT);
         CREATE TABLE itemAttachments (itemID INTEGER PRIMARY KEY, parentItemID INT, linkMode INT, contentType TEXT, path TEXT);
         INSERT INTO itemTypes VALUES (1, 'journalArticle'), (2, 'attachment');
         INSERT INTO items VALUES (1, 1, 'PARENT01', NULL, NULL);",
    )
    .unwrap();
    for (index, (key, mode, path)) in attachments.iter().enumerate() {
        let id = index as i64 + 2;
        conn.execute(
            "INSERT INTO items VALUES (?1, 2, ?2, NULL, NULL)",
            rusqlite::params![id, key],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO itemAttachments VALUES (?1, 1, ?2, 'application/pdf', ?3)",
            rusqlite::params![id, mode, path],
        )
        .unwrap();
    }
    conn
}

#[test]
fn a_hostile_zotero_library_copies_only_files_from_its_own_storage() {
    let sandbox = Sandbox::new();
    let before = sandbox.outside();
    let zotero = sandbox.root.path().join("zotero");
    let canary = sandbox.root.path().join("canary.pdf");
    let canary_text = canary.to_string_lossy().replace('\\', "/");
    drop(zotero_folder(
        &zotero,
        &[
            ("../..", 0, "storage:canary.pdf"),
            ("..", 0, "storage:canary.pdf"),
            ("EVIL0001", 0, "storage:../../../canary.pdf"),
            ("EVIL0002", 0, &format!("storage:{canary_text}")),
            (&canary_text, 0, "storage:x.pdf"),
            ("EVIL0003", 2, "\\\\attacker.example\\share\\a.pdf"),
            ("EVIL0004", 2, &canary_text),
        ],
    ));

    sandbox.import("zotero", &zotero.to_string_lossy());

    assert!(sandbox.library_files().is_empty(), "nothing was copied in");
    assert_eq!(sandbox.outside(), before);
    // The network address is kept as a record but is never opened.
    let ids: Vec<String> = sandbox
        .db
        .with_reader(|conn| {
            let mut statement =
                conn.prepare("SELECT id FROM attachment WHERE path LIKE '%attacker%'")?;
            let ids = statement
                .query_map([], |r| r.get(0))?
                .collect::<Result<_, _>>()?;
            Ok(ids)
        })
        .unwrap();
    assert_eq!(ids.len(), 1);
    let opened = sandbox.db.with_reader(|conn| {
        notebarn_lib::filestore::resolve_attachment_disk_path(
            &sandbox.db.paths().library_dir,
            conn,
            &ids[0],
        )
    });
    assert!(opened.is_err());
}

#[test]
fn a_database_that_is_not_a_zotero_library_is_refused() {
    let sandbox = Sandbox::new();
    let folders: [(&str, &str); 3] = [
        // Rows without end, computed when read.
        (
            "view",
            "CREATE VIEW items AS WITH RECURSIVE n(itemID) AS (SELECT 1 UNION ALL SELECT itemID + 1 FROM n) SELECT itemID, 1 AS itemTypeID, 'K' AS key, NULL AS dateAdded, NULL AS dateModified FROM n;",
        ),
        ("virtual", "CREATE VIRTUAL TABLE items USING fts5(key);"),
        ("other", "CREATE TABLE unrelated (x);"),
    ];
    for (name, schema) in folders {
        let folder = sandbox.root.path().join("zotero").join(name);
        std::fs::create_dir_all(&folder).unwrap();
        Connection::open(folder.join("zotero.sqlite"))
            .unwrap()
            .execute_batch(schema)
            .unwrap();
        let path = folder.to_string_lossy().to_string();
        let db = sandbox.db.clone();
        let workspace = sandbox.workspace.clone();
        finishes(name, move || {
            let _ = preview_import("zotero", &path);
            let _ = db.with_writer(|conn| {
                execute_import(conn, &db.paths().library_dir, &workspace, "zotero", &path)
            });
        });
    }
    for junk in [&b""[..], &b"not a database"[..], &[0u8; 4096][..]] {
        let folder = sandbox.root.path().join("zotero").join("junk");
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(folder.join("zotero.sqlite"), junk).unwrap();
        sandbox.import("zotero", &folder.to_string_lossy());
    }
    assert_eq!(sandbox.count("SELECT count(*) FROM reference"), 0);
}

#[test]
fn stored_zotero_files_are_copied_and_a_second_import_repairs_missing_ones() {
    let sandbox = Sandbox::new();
    let zotero = sandbox.root.path().join("zotero");
    drop(zotero_folder(
        &zotero,
        &[
            ("STORED01", 0, "storage:imported.pdf"),
            // Saved from a web page: Zotero keeps this one in its storage folder too.
            ("STORED02", 1, "storage:from-the-web.pdf"),
        ],
    ));
    for (key, name, body) in [
        ("STORED01", "imported.pdf", "%PDF-1.7 one"),
        ("STORED02", "from-the-web.pdf", "%PDF-1.7 two"),
    ] {
        std::fs::create_dir_all(zotero.join("storage").join(key)).unwrap();
        std::fs::write(zotero.join("storage").join(key).join(name), body).unwrap();
    }
    let path = zotero.to_string_lossy().to_string();
    sandbox.import("zotero", &path);

    let open_all = || -> Vec<String> {
        sandbox
            .db
            .with_reader(|conn| {
                let mut statement = conn.prepare("SELECT id FROM attachment ORDER BY filename")?;
                let ids: Vec<String> = statement
                    .query_map([], |r| r.get(0))?
                    .collect::<Result<_, _>>()?;
                ids.iter()
                    .map(|id| {
                        let file = notebarn_lib::filestore::resolve_attachment_disk_path(
                            &sandbox.db.paths().library_dir,
                            conn,
                            id,
                        )?;
                        Ok(std::fs::read_to_string(file).unwrap_or_default())
                    })
                    .collect()
            })
            .unwrap()
    };
    assert_eq!(open_all(), ["%PDF-1.7 two", "%PDF-1.7 one"]);
    assert_eq!(sandbox.library_files().len(), 2);

    // As an earlier version left it: the records, but no copies.
    for file in sandbox.library_files() {
        std::fs::remove_file(file).unwrap();
    }
    sandbox
        .db
        .with_writer(|conn| {
            conn.execute_batch(
                "UPDATE blob SET storage_path = 'storage/gone/file.pdf';
                 UPDATE attachment SET path = 'storage/gone/file.pdf';",
            )?;
            Ok(())
        })
        .unwrap();

    sandbox.import("zotero", &path);

    assert_eq!(open_all(), ["%PDF-1.7 two", "%PDF-1.7 one"]);
    assert_eq!(sandbox.count("SELECT count(*) FROM attachment"), 2);
}
