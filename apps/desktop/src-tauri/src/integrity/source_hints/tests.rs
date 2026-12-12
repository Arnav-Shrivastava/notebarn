// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Source notes: ISSNs, journal lists, preprints and published versions, notes and dismissals,
//! duplicate pairs, what leaves the computer, and what Notebarn does not bundle.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use tempfile::{tempdir, TempDir};

use super::lists::{self, ListKind, MatchedBy, NewList, Row};
use super::notes::{self, Kind};
use super::preprint::{self, Because, Published};
use super::{doaj, issn, lookup};
use crate::db::duplicates::{detect_duplicates, merge_references, undo_merge};
use crate::db::references::{create_item, get_item};
use crate::db::workspaces::create_workspace;
use crate::db::{Db, DbPaths};
use crate::integrity::job;
use crate::models::{
    AddCreatorInput, CreateItemInput, CreateWorkspaceInput, MergeFieldChoices, MergeReferencesInput,
};
use crate::queue::control::JobContext;
use crate::resolvers::transport::{HttpResponse, Transport, TransportError};
use crate::resolvers::types::ResolverSettings;
use crate::retraction::download::{DownloadError, Fetched, ListSource, Probe, Validators};

const CROSSREF_PREPRINT: &str =
    include_str!("../../../tests/fixtures/integrity/crossref_preprint_relation.json");
const OPENALEX_MERGED: &str =
    include_str!("../../../tests/fixtures/integrity/openalex_preprint_merged.json");
const ARXIV_PUBLISHED: &str =
    include_str!("../../../tests/fixtures/integrity/arxiv_journal_ref.xml");

const PREPRINT_DOI: &str = "10.1364/opticaopen.29459153.v1";
const PUBLISHED_DOI: &str = "10.1364/oe.572415";

struct Library {
    _tmp: TempDir,
    db: Db,
    workspace: String,
}

fn library() -> Library {
    let tmp = tempdir().unwrap();
    let (db, _) = Db::init(DbPaths::from_base_dir(tmp.path().to_path_buf()).unwrap()).unwrap();
    let workspace = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Notes".into(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .unwrap()
    .id;
    Library {
        _tmp: tmp,
        db,
        workspace,
    }
}

#[derive(Default, Clone, Copy)]
struct New<'a> {
    item_type: &'a str,
    title: &'a str,
    journal: Option<&'a str>,
    doi: Option<&'a str>,
    arxiv: Option<&'a str>,
    year: Option<&'a str>,
    author: Option<&'a str>,
    extra: Option<&'a str>,
}

fn add(l: &Library, new: New<'_>) -> String {
    create_item(
        &l.db,
        CreateItemInput {
            workspace_id: l.workspace.clone(),
            item_type: if new.item_type.is_empty() {
                "journalArticle".into()
            } else {
                new.item_type.into()
            },
            title: new.title.into(),
            abstract_text: None,
            publication_title: new.journal.map(str::to_string),
            date: new.year.map(str::to_string),
            volume: None,
            issue: None,
            pages: None,
            publisher: None,
            language: None,
            doi: new.doi.map(str::to_string),
            isbn: None,
            arxiv_id: new.arxiv.map(str::to_string),
            pmid: None,
            url: None,
            citation_key: None,
            extra_fields: new.extra.map(str::to_string),
            status: None,
            creators: new.author.map(|family| {
                vec![AddCreatorInput {
                    creator_type: "author".into(),
                    first_name: Some("A".into()),
                    last_name: Some(family.into()),
                    literal_name: None,
                    orcid: None,
                    position: Some(0),
                }]
            }),
            collection_ids: None,
            tags: None,
        },
    )
    .unwrap()
    .reference
    .id
}

fn path(l: &Library) -> PathBuf {
    lists::lists_path(&l.db.paths().library_dir)
}

fn import(l: &Library, name: &str, date: &str, content: &str) -> lists::JournalList {
    let parsed = lists::parse_import(content);
    lists::add(
        &path(l),
        &NewList {
            kind: ListKind::Imported,
            name,
            source_url: "https://example.org/list",
            list_date: date,
        },
        &parsed.rows,
    )
    .unwrap()
}

fn kinds(view: &notes::NotesView) -> Vec<Kind> {
    view.notes.iter().map(|n| n.kind).collect()
}

fn of_kind(view: &notes::NotesView, kind: Kind) -> Option<&notes::Note> {
    view.notes.iter().find(|n| n.kind == kind)
}

// ---- ISSN ----------------------------------------------------------------------------------

#[test]
fn an_issn_is_normalised_only_when_its_check_digit_is_right() {
    for (raw, expected) in [
        ("0028-0836", Some("0028-0836")),
        ("00280836", Some("0028-0836")),
        (" 0028 0836 ", Some("0028-0836")),
        ("2676-704x", Some("2676-704X")),
        ("1727-2394", Some("1727-2394")),
        ("0028-0837", None),
        ("2676-7040", None),
        ("0028-083", None),
        ("0028-08366", None),
        ("abcd-efgh", None),
        ("", None),
    ] {
        assert_eq!(issn::normalize(raw).as_deref(), expected, "{raw}");
    }
    assert_eq!(
        issn::find_all("0028-0836, 1476-4687; again 00280836 and 1234-5678"),
        ["0028-0836", "1476-4687"]
    );
    assert_eq!(
        issn::from_extra_fields(Some(
            r#"{"ISSN":"0028-0836, 1476-4687","other":"1727-2394"}"#
        )),
        ["0028-0836", "1476-4687"]
    );
    assert!(issn::from_extra_fields(Some("not json 0028-0836")).is_empty());
}

#[test]
fn the_crossref_and_openalex_parsers_read_the_issn() {
    let crossref = crate::resolvers::providers::crossref::parse_crossref_json(
        r#"{"message":{"title":["T"],"ISSN":["0028-0836","1476-4687","9999-9999"]}}"#,
    )
    .unwrap();
    assert_eq!(crossref.issns, ["0028-0836", "1476-4687"]);
    let openalex =
        crate::resolvers::providers::openalex::parse_openalex_json(OPENALEX_MERGED).unwrap();
    assert_eq!(openalex.issns, ["0028-0836", "1476-4687"]);
}

#[test]
fn an_issn_is_added_once_and_never_makes_two_papers_of_one_journal_duplicates() {
    let l = library();
    let a = add(
        &l,
        New {
            title: "Quantum widgets at scale",
            doi: Some("10.1/a"),
            ..New::default()
        },
    );
    let b = add(
        &l,
        New {
            title: "Soil fungi of the high desert",
            doi: Some("10.1/b"),
            ..New::default()
        },
    );
    let issns = vec!["0028-0836".to_string(), "00280836".to_string()];
    for id in [&a, &b] {
        l.db.with_writer(|conn| issn::add_if_none(conn, &l.workspace, id, &issns))
            .unwrap();
    }
    let again =
        l.db.with_writer(|conn| issn::add_if_none(conn, &l.workspace, &a, &["1727-2394".into()]))
            .unwrap();
    assert_eq!(again, 0, "an ISSN the reference has is never replaced");
    let kept: Vec<String> = get_item(&l.db, &a)
        .unwrap()
        .identifiers
        .into_iter()
        .filter(|i| i.identifier_type == "issn")
        .map(|i| i.normalized_value)
        .collect();
    assert_eq!(kept, ["0028-0836"]);
    assert!(detect_duplicates(&l.db, &l.workspace, None)
        .unwrap()
        .is_empty());
}

// ---- lists ---------------------------------------------------------------------------------

#[test]
fn a_file_with_bad_rows_imports_the_good_ones_and_counts_the_rest() {
    let csv = "Journal title,ISSN,note\n\
               Journal of Odd Results,0028-0836,x\n\
               ,1727-2394,\n\
               Weekly Things,not-an-issn,\n\
               ,1234-5678,bad check digit and no name\n\
               ,,\n";
    let parsed = lists::parse_import(csv);
    assert_eq!(parsed.rows.len(), 3);
    assert_eq!(parsed.skipped, 1);
    assert_eq!(
        parsed.rows[2],
        Row {
            title: Some("Weekly Things".into()),
            issns: vec![]
        }
    );

    let text = "# my list\n0028-0836\nThe Journal of Odd Results\nOdd Letters (ISSN 1727-2394)\n\n1234-5678\n";
    let parsed = lists::parse_import(text);
    assert_eq!(parsed.skipped, 1);
    assert_eq!(
        parsed.rows,
        [
            Row {
                title: None,
                issns: vec!["0028-0836".into()]
            },
            Row {
                title: Some("The Journal of Odd Results".into()),
                issns: vec![]
            },
            Row {
                title: Some("Odd Letters".into()),
                issns: vec!["1727-2394".into()]
            },
        ]
    );
}

#[test]
fn an_import_needs_a_name_a_date_and_rows_and_never_replaces_another_list() {
    let l = library();
    let rows = lists::parse_import("0028-0836").rows;
    let new = |name: &'static str, date: &'static str| NewList {
        kind: ListKind::Imported,
        name,
        source_url: "",
        list_date: date,
    };
    assert!(lists::add(&path(&l), &new("  ", "2026-01-01"), &rows).is_err());
    assert!(lists::add(&path(&l), &new("A", "last spring"), &rows).is_err());
    assert!(lists::add(&path(&l), &new("A", "2026-01-01"), &[]).is_err());
    lists::add(&path(&l), &new("A", "2026-01-01"), &rows).unwrap();
    assert!(lists::add(&path(&l), &new("a", "2026-02-01"), &rows).is_err());
    assert_eq!(lists::all(&path(&l)).len(), 1);
}

#[tokio::test]
async fn a_persons_list_cannot_take_the_name_of_the_doaj_list_so_a_download_always_works() {
    let l = library();
    let rows = lists::parse_import("0028-0836").rows;
    let taken = NewList {
        kind: ListKind::Imported,
        name: "doaj  Journal List",
        source_url: "",
        list_date: "2026-01-01",
    };
    let refused = lists::add(&path(&l), &taken, &rows)
        .unwrap_err()
        .to_string();
    assert!(refused.contains("DOAJ"), "{refused}");
    assert!(lists::all(&path(&l)).is_empty());

    let good = FileSource {
        body: Ok(format!(
            "{DOAJ_HEADER}\nOpen Results,https://x,1727-2394,\nTwo,https://y,,2676-704X\n"
        )),
    };
    doaj::download(&good, &path(&l), today(), 2).await.unwrap();
    assert_eq!(lists::all(&path(&l)).len(), 1);
}

#[test]
fn a_journal_matches_by_issn_or_by_name_only_without_one_and_never_by_a_similar_name() {
    let l = library();
    import(
        &l,
        "My list",
        "2026-03-01",
        "title,issn\nThe Journal of Odd Results,0028-0836\nNames Only Weekly,\n",
    );
    let reader = lists::Reader::open(&path(&l)).unwrap();
    let by = |issns: &[&str], name: Option<&str>| {
        let issns: Vec<String> = issns.iter().map(|s| s.to_string()).collect();
        reader
            .matches(&issns, name)
            .unwrap()
            .into_iter()
            .map(|(_, by)| by)
            .collect::<Vec<_>>()
    };
    assert_eq!(
        by(&["0028-0836"], Some("Something else")),
        [MatchedBy::Issn]
    );
    assert_eq!(by(&[], Some("journal of odd results")), [MatchedBy::Name]);
    assert_eq!(by(&[], Some("Names only weekly")), [MatchedBy::Name]);
    // With an ISSN the name is not used, even when the name is on the list.
    assert!(by(&["1727-2394"], Some("The Journal of Odd Results")).is_empty());
    assert!(by(&[], Some("Journal of Odd Result")).is_empty());
    assert!(by(&[], None).is_empty());
}

// ---- the DOAJ list -------------------------------------------------------------------------

const DOAJ_HEADER: &str =
    "Journal title,Journal URL,Journal ISSN (print version),Journal EISSN (online version)";

struct FileSource {
    body: Result<String, DownloadError>,
}

#[async_trait::async_trait]
impl ListSource for FileSource {
    async fn probe(&self) -> Result<Probe, DownloadError> {
        Ok(Probe::default())
    }
    async fn fetch(&self, to: &Path, _: &Validators) -> Result<Fetched, DownloadError> {
        let body = self.body.clone()?;
        fs::write(to, &body).unwrap();
        Ok(Fetched::Saved {
            etag: None,
            last_modified: Some("Sat, 07 Nov 2026 23:35:42 GMT".into()),
            bytes: body.len() as u64,
        })
    }
}

fn today() -> chrono::NaiveDate {
    chrono::NaiveDate::from_ymd_opt(2026, 12, 8).unwrap()
}

#[tokio::test]
async fn the_doaj_list_replaces_the_old_one_only_when_the_new_file_is_whole() {
    let l = library();
    let good = FileSource {
        body: Ok(format!(
            "{DOAJ_HEADER}\nOpen Results,https://x,1727-2394,1727-7841\n\"Veterinary, Iran\",https://y,,2676-704X\n"
        )),
    };
    let list = doaj::download(&good, &path(&l), today(), 2).await.unwrap();
    assert_eq!(
        (list.kind, list.row_count, list.list_date.as_str()),
        (ListKind::Doaj, 2, "2026-11-07")
    );

    for bad in [
        FileSource {
            body: Err(DownloadError::Unreachable),
        },
        FileSource {
            body: Ok("<html>sorry</html>".into()),
        },
        FileSource {
            body: Ok(format!("{DOAJ_HEADER}\nOnly one,https://x,1727-2394,\n")),
        },
    ] {
        assert!(doaj::download(&bad, &path(&l), today(), 2).await.is_err());
        let kept = lists::all(&path(&l));
        assert_eq!(kept, std::slice::from_ref(&list), "the old list stays");
    }
    assert!(!path(&l).with_extension("doaj.part").exists());
    // A second good download replaces it: there is only ever one DOAJ list.
    doaj::download(&good, &path(&l), today(), 2).await.unwrap();
    assert_eq!(lists::all(&path(&l)).len(), 1);
}

/// A one-file web server that keeps every request it gets.
fn serve(body: &'static str) -> (String, Arc<Mutex<Vec<String>>>) {
    use std::io::{Read, Write};
    let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/csv", server.local_addr().unwrap());
    let seen = Arc::new(Mutex::new(Vec::new()));
    let kept = seen.clone();
    std::thread::spawn(move || {
        for stream in server.incoming() {
            let mut stream = stream.unwrap();
            let mut buffer = [0u8; 4096];
            let read = stream.read(&mut buffer).unwrap_or(0);
            let request = String::from_utf8_lossy(&buffer[..read]).into_owned();
            let redirect_away = request.starts_with("GET /away");
            let part = request.to_ascii_lowercase().contains("range: bytes=0-0");
            kept.lock().unwrap().push(request);
            let response = if redirect_away {
                "HTTP/1.1 307 Temporary Redirect\r\nLocation: http://localhost.invalid/x\r\n\
                 Content-Length: 0\r\nConnection: close\r\n\r\n"
                    .to_string()
            } else if part {
                format!(
                    "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 0-0/{}\r\n\
                     Content-Length: 1\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    &body[..1]
                )
            } else {
                format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                )
            };
            let _ = stream.write_all(response.as_bytes());
        }
    });
    (url, seen)
}

#[tokio::test]
async fn the_download_sends_nothing_about_the_library_and_follows_no_other_host() {
    let l = library();
    add(
        &l,
        New {
            title: "SECRET-TITLE",
            doi: Some("10.9999/secret-doi"),
            journal: Some("SECRET-JOURNAL"),
            ..New::default()
        },
    );
    let body = "Journal title,Journal ISSN (print version),Journal EISSN (online version)\nOpen Results,1727-2394,\n";
    let (url, seen) = serve(body);
    let source = doaj::HttpDoajSource::with_url(&url);
    assert_eq!(
        source.probe().await.unwrap().content_length,
        Some(body.len() as u64)
    );
    doaj::download(&source, &path(&l), today(), 1)
        .await
        .unwrap();
    {
        let requests = seen.lock().unwrap();
        assert_eq!(requests.len(), 2);
        for request in requests.iter() {
            assert!(request.starts_with("GET /csv HTTP/1.1"));
            let lower = request.to_ascii_lowercase();
            assert!(
                !lower.contains("secret") && !lower.contains("mailto") && !lower.contains("cookie")
            );
        }
    }
    let away = doaj::HttpDoajSource::with_url(&url.replace("/csv", "/away"));
    assert_eq!(away.probe().await, Err(DownloadError::Server(307)));
}

// ---- preprints -----------------------------------------------------------------------------

#[test]
fn a_preprint_is_known_by_its_prefix_its_type_or_an_arxiv_id_with_no_journal() {
    for (doi, server) in [
        ("10.48550/arXiv.1706.03762", Some("arXiv")),
        (
            "https://doi.org/10.1101/2020.03.22.002386",
            Some("bioRxiv or medRxiv"),
        ),
        ("10.64898/2026.12.04.771499", Some("bioRxiv or medRxiv")),
        ("10.21203/rs.3.rs-33987/v1", Some("Research Square")),
        ("10.2139/ssrn.7763459", Some("SSRN")),
        ("10.20944/preprints202612.0787.v1", Some("Preprints.org")),
        ("10.26434/chemrxiv.15013551/v1", Some("ChemRxiv")),
        // Cold Spring Harbor's journals share the prefix of its preprints.
        ("10.1101/gr.229102", None),
        ("10.1101/gad.1234", None),
        ("10.2139/other.1", None),
        ("10.1038/s41586-020-2286-9", None),
        ("not a doi", None),
    ] {
        assert_eq!(
            preprint::server_of_doi(doi).map(|p| p.server),
            server,
            "{doi}"
        );
    }
    let because = |item_type: &str, doi, arxiv, journal, posted| {
        preprint::detect(item_type, doi, arxiv, journal, posted).map(|p| p.because)
    };
    let article = "journalArticle";
    assert_eq!(
        because(article, Some("10.48550/arxiv.1"), None, None, false),
        Some(Because::DoiPrefix)
    );
    assert_eq!(
        because(article, Some("10.5/x"), None, None, true),
        Some(Because::Crossref)
    );
    assert_eq!(
        because("preprint", None, None, None, false),
        Some(Because::ItemType)
    );
    assert_eq!(
        because(article, None, Some("1706.03762"), None, false),
        Some(Because::ArxivId)
    );
    assert_eq!(
        because(
            article,
            None,
            Some("1706.03762"),
            Some("arXiv preprint"),
            false
        ),
        Some(Because::ArxivId)
    );
    // A published article that also has an arXiv copy is not a preprint.
    assert_eq!(
        because(
            article,
            Some("10.1016/j.physletb.2012.08.020"),
            Some("1207.7214"),
            None,
            false
        ),
        None
    );
    assert_eq!(
        because(
            article,
            None,
            Some("1207.7214"),
            Some("Physics Letters B"),
            false
        ),
        None
    );
    assert_eq!(
        because(article, Some("10.5/x"), None, Some("Nature"), false),
        None
    );
    assert!(!preprint::PREFIXES.iter().any(|p| p.source.is_empty()));
}

#[test]
fn the_published_version_is_read_from_each_service_recorded_answer() {
    let crossref =
        preprint::published_from_crossref(CROSSREF_PREPRINT, Some(PREPRINT_DOI)).unwrap();
    assert_eq!(
        (crossref.doi.as_deref(), crossref.service.as_str()),
        (Some(PUBLISHED_DOI), "Crossref")
    );

    let arxiv = preprint::published_from_arxiv(ARXIV_PUBLISHED, None).unwrap();
    assert_eq!(arxiv.doi.as_deref(), Some("10.1016/j.physletb.2012.08.020"));
    assert_eq!(
        arxiv.journal_ref.as_deref(),
        Some("Phys.Lett. B716 (2012) 1-29")
    );

    let openalex =
        preprint::published_from_openalex(OPENALEX_MERGED, Some("10.1101/2020.03.22.002386"))
            .unwrap();
    assert_eq!(openalex.doi.as_deref(), Some("10.1038/s41586-020-2286-9"));

    // The work's own DOI, and a DOI that is itself a preprint, are not a published version.
    assert!(
        preprint::published_from_openalex(OPENALEX_MERGED, Some("10.1038/s41586-020-2286-9"))
            .is_none()
    );
    assert!(preprint::published_from_crossref(r#"{"message":{"relation":{}}}"#, None).is_none());
    assert!(preprint::published_from_crossref(
        r#"{"message":{"relation":{"is-preprint-of":[{"id-type":"doi","id":"10.48550/arxiv.1"}]}}}"#,
        None
    )
    .is_none());
}

// ---- the lookup ----------------------------------------------------------------------------

#[derive(Default)]
struct Spy {
    asked: Mutex<Vec<(String, String)>>,
    answers: Vec<(&'static str, Result<&'static str, u16>)>,
}

#[async_trait::async_trait]
impl Transport for Spy {
    async fn fetch(
        &self,
        provider: &'static str,
        url: &str,
        _: &[(&str, &str)],
    ) -> Result<HttpResponse, TransportError> {
        self.asked
            .lock()
            .unwrap()
            .push((provider.into(), url.into()));
        match self.answers.iter().find(|(p, _)| *p == provider) {
            Some((_, Ok(body))) => Ok(HttpResponse::ok(*body)),
            Some((_, Err(0))) => Err(TransportError::Network("offline".into())),
            _ => Err(TransportError::NotFound),
        }
    }
}

#[tokio::test]
async fn looking_for_a_published_version_sends_only_the_identifier_and_stops_when_found() {
    let spy = Spy {
        answers: vec![("crossref", Ok(CROSSREF_PREPRINT))],
        ..Spy::default()
    };
    let found = lookup::look(&spy, &ResolverSettings::default(), Some(PREPRINT_DOI), None).await;
    assert_eq!(found.published.unwrap().doi.as_deref(), Some(PUBLISHED_DOI));
    let asked = spy.asked.lock().unwrap().clone();
    assert_eq!(
        asked,
        [(
            "crossref".to_string(),
            "https://api.crossref.org/works/10.1364%2Fopticaopen.29459153.v1".to_string()
        )]
    );
}

#[tokio::test]
async fn a_lookup_with_the_services_off_asks_nobody_and_offline_stops_at_once() {
    let mut off = ResolverSettings::default();
    for name in ["arxiv", "crossref", "openalex"] {
        off.provider_enabled.insert(name.into(), false);
    }
    let spy = Spy::default();
    let looked = lookup::look(&spy, &off, Some(PREPRINT_DOI), Some("1706.03762")).await;
    assert!(spy.asked.lock().unwrap().is_empty());
    assert!(looked
        .asked
        .iter()
        .all(|a| a.answer == lookup::Answer::SwitchedOff));

    let offline = Spy {
        answers: vec![("arxiv", Err(0))],
        ..Spy::default()
    };
    let looked = lookup::look(
        &offline,
        &ResolverSettings::default(),
        Some(PREPRINT_DOI),
        Some("1706.03762"),
    )
    .await;
    assert_eq!(offline.asked.lock().unwrap().len(), 1);
    assert_eq!(looked.asked[0].answer, lookup::Answer::Offline);
    assert!(looked.published.is_none());
}

// ---- notes ---------------------------------------------------------------------------------

#[test]
fn a_listed_journal_has_a_note_with_the_list_and_its_date_and_an_unlisted_one_has_nothing() {
    let l = library();
    let listed = add(
        &l,
        New {
            title: "One",
            journal: Some("Journal of Odd Results"),
            ..New::default()
        },
    );
    let unlisted = add(
        &l,
        New {
            title: "Two",
            journal: Some("Nature"),
            ..New::default()
        },
    );
    assert!(
        notes::view(&l.db, &listed).unwrap().notes.is_empty(),
        "no list, no note"
    );

    import(
        &l,
        "Library school list",
        "2026-03-01",
        "Journal of Odd Results\n",
    );
    let view = notes::view(&l.db, &listed).unwrap();
    assert_eq!(kinds(&view), [Kind::ImportedList]);
    let details = &view.notes[0].details;
    assert_eq!(details.list_name.as_deref(), Some("Library school list"));
    assert_eq!(details.list_date.as_deref(), Some("2026-03-01"));
    assert_eq!(details.matched_by, Some(MatchedBy::Name));
    assert!(notes::view(&l.db, &unlisted).unwrap().notes.is_empty());
}

#[test]
fn a_dismissed_note_stays_dismissed_until_the_data_changes_and_undo_brings_it_back() {
    let l = library();
    let id = add(
        &l,
        New {
            title: "One",
            journal: Some("Odd Letters"),
            extra: Some(r#"{"ISSN":"1727-2394"}"#),
            ..New::default()
        },
    );
    let first = import(&l, "A list", "2026-03-01", "1727-2394\n");
    let view = notes::view(&l.db, &id).unwrap();
    let key = view.notes[0].key.clone();
    assert_eq!(view.notes[0].details.matched_by, Some(MatchedBy::Issn));

    let dismissal =
        l.db.with_writer(|c| notes::dismiss(c, &id, Kind::ImportedList, &key))
            .unwrap();
    assert!(notes::view(&l.db, &id).unwrap().notes[0].dismissed);

    // Removing the list removes its note, not the person's dismissal.
    lists::remove(&path(&l), &first.id).unwrap();
    assert!(notes::view(&l.db, &id).unwrap().notes.is_empty());
    import(&l, "A list", "2026-03-01", "1727-2394\n");
    assert!(notes::view(&l.db, &id).unwrap().notes[0].dismissed);

    // A newer copy of the list is new information, so the note returns.
    let again = lists::all(&path(&l))[0].id.clone();
    lists::remove(&path(&l), &again).unwrap();
    import(&l, "A list", "2026-09-01", "1727-2394\n");
    assert!(!notes::view(&l.db, &id).unwrap().notes[0].dismissed);

    lists::remove(&path(&l), &lists::all(&path(&l))[0].id.clone()).unwrap();
    import(&l, "A list", "2026-03-01", "1727-2394\n");
    l.db.with_writer(|c| crate::integrity::store::undo_dismissal(c, &dismissal))
        .unwrap();
    assert!(!notes::view(&l.db, &id).unwrap().notes[0].dismissed);
}

#[test]
fn a_published_version_is_shown_linked_on_request_and_changes_neither_reference() {
    let l = library();
    let early = add(
        &l,
        New {
            item_type: "preprint",
            title: "Comb bandwidth",
            doi: Some(PREPRINT_DOI),
            ..New::default()
        },
    );
    let late = add(
        &l,
        New {
            title: "Comb bandwidth, revised and renamed at length",
            doi: Some(PUBLISHED_DOI),
            journal: Some("Optics Express"),
            ..New::default()
        },
    );
    let before = (
        get_item(&l.db, &early).unwrap(),
        get_item(&l.db, &late).unwrap(),
    );

    let item = l.db.with_reader(|c| notes::load_item(c, &early)).unwrap();
    let published = Published {
        doi: Some(PUBLISHED_DOI.into()),
        journal_ref: None,
        service: "Crossref".into(),
    };
    l.db.with_writer(|c| notes::record_published(c, &item, &published))
        .unwrap();
    let view = notes::view(&l.db, &early).unwrap();
    assert!(view.is_preprint);
    let note = of_kind(&view, Kind::PublishedVersion).unwrap();
    assert_eq!(note.published_reference_id.as_deref(), Some(late.as_str()));
    assert!(!note.linked);
    assert_eq!(note.details.service.as_deref(), Some("Crossref"));

    notes::link(&l.db, &early, &late).unwrap();
    assert!(
        of_kind(&notes::view(&l.db, &early).unwrap(), Kind::PublishedVersion)
            .unwrap()
            .linked
    );
    let groups = detect_duplicates(&l.db, &l.workspace, None).unwrap();
    assert_eq!(groups.len(), 1);
    assert_eq!(groups[0].match_type, "preprint_published");

    notes::unlink(&l.db, &early, &late).unwrap();
    assert!(detect_duplicates(&l.db, &l.workspace, None)
        .unwrap()
        .is_empty());
    notes::link(&l.db, &early, &late).unwrap();
    notes::unlink(&l.db, &early, &late).unwrap();

    let after = (
        get_item(&l.db, &early).unwrap(),
        get_item(&l.db, &late).unwrap(),
    );
    assert_eq!(before.0.reference, after.0.reference);
    assert_eq!(before.1.reference, after.1.reference);
    assert!(notes::link(&l.db, &early, &early).is_err());
}

#[test]
fn a_published_note_goes_when_the_preprint_identifiers_change() {
    let l = library();
    let id = add(
        &l,
        New {
            item_type: "preprint",
            title: "T",
            doi: Some(PREPRINT_DOI),
            ..New::default()
        },
    );
    let item = l.db.with_reader(|c| notes::load_item(c, &id)).unwrap();
    let published = Published {
        doi: Some(PUBLISHED_DOI.into()),
        journal_ref: None,
        service: "Crossref".into(),
    };
    l.db.with_writer(|c| notes::record_published(c, &item, &published))
        .unwrap();
    assert!(of_kind(&notes::view(&l.db, &id).unwrap(), Kind::PublishedVersion).is_some());
    l.db.with_writer(|c| {
        c.execute(
            "UPDATE reference SET doi = '10.48550/arxiv.9' WHERE id = ?1",
            [&id],
        )?;
        Ok(())
    })
    .unwrap();
    assert!(of_kind(&notes::view(&l.db, &id).unwrap(), Kind::PublishedVersion).is_none());
}

#[test]
fn a_preprint_and_its_journal_version_are_proposed_as_duplicates_with_merge_and_undo() {
    let l = library();
    // The same work, different DOIs, a year apart, one word changed in the title.
    let early = add(
        &l,
        New {
            item_type: "preprint",
            title: "A map of protein interactions reveals drug targets",
            doi: Some("10.1101/2020.03.22.002386"),
            year: Some("2020"),
            author: Some("Gordon"),
            ..New::default()
        },
    );
    let late = add(
        &l,
        New {
            title: "A map of protein interaction reveals drug targets",
            doi: Some("10.1038/s41586-020-2286-9"),
            journal: Some("Nature"),
            year: Some("2021"),
            author: Some("Gordon"),
            ..New::default()
        },
    );
    // Not the same work: another first author, and two years apart.
    add(
        &l,
        New {
            title: "A map of protein interactions reveals drug target",
            year: Some("2023"),
            author: Some("Gordon"),
            ..New::default()
        },
    );
    add(
        &l,
        New {
            title: "A map of protein interactions reveals drug targetz",
            doi: Some("10.2/z"),
            year: Some("2017"),
            author: Some("Ng"),
            ..New::default()
        },
    );

    let groups = detect_duplicates(&l.db, &l.workspace, None).unwrap();
    let pair = groups
        .iter()
        .find(|g| g.items.iter().any(|i| i.id == early))
        .expect("the preprint is paired");
    assert_eq!(pair.match_type, "preprint_published");
    let mut ids: Vec<&str> = pair.items.iter().map(|i| i.id.as_str()).collect();
    ids.sort();
    let mut expected = [early.as_str(), late.as_str()];
    expected.sort();
    assert_eq!(ids, expected);
    notes::refresh(&l.db, &l.workspace, None, true).unwrap();
    let note_view = notes::view(&l.db, &early).unwrap();
    let note = of_kind(&note_view, Kind::Duplicate).unwrap();
    assert_eq!(
        note.details.other_reference_id.as_deref(),
        Some(late.as_str())
    );

    notes::link(&l.db, &early, &late).unwrap();
    let linked = |l: &Library| -> i64 {
        l.db.with_reader(|c| {
            Ok(c.query_row(
                "SELECT count(*) FROM reference_relation WHERE relation_type = 'preprint-of' \
             AND source_reference_id = ?1 AND target_reference_id = ?2 AND deleted_at IS NULL",
                [&early, &late],
                |r| r.get(0),
            )?)
        })
        .unwrap()
    };
    let merged = merge_references(
        &l.db,
        MergeReferencesInput {
            workspace_id: l.workspace.clone(),
            primary_reference_id: late.clone(),
            secondary_reference_id: early.clone(),
            field_choices: MergeFieldChoices::default(),
        },
    )
    .unwrap();
    assert!(get_item(&l.db, &early).is_err());
    assert_eq!(linked(&l), 0);
    // The other item is gone, so its note is not shown, even before the next comparison.
    assert!(of_kind(&notes::view(&l.db, &late).unwrap(), Kind::Duplicate).is_none());
    undo_merge(&l.db, &l.workspace, &merged.merge_log_id).unwrap();
    assert!(get_item(&l.db, &early).is_ok() && get_item(&l.db, &late).is_ok());
    assert_eq!(linked(&l), 1, "undo brings the link back");
}

#[test]
fn the_library_column_shows_a_note_until_it_is_dismissed() {
    let l = library();
    let id = add(
        &l,
        New {
            item_type: "preprint",
            title: "T",
            ..New::default()
        },
    );
    notes::refresh(&l.db, &l.workspace, None, true).unwrap();
    assert_eq!(
        notes::refresh(&l.db, &l.workspace, None, true).unwrap(),
        0,
        "nothing changes twice"
    );
    let cell = |l: &Library| -> Option<String> {
        use crate::db::projections::references::Field;
        l.db.with_reader(|c| {
            Ok(c.query_row(
                &format!(
                    "SELECT {} FROM reference r WHERE r.id = ?1",
                    Field::SourceNotes.sql()
                ),
                [&id],
                |r| r.get(0),
            )?)
        })
        .unwrap()
    };
    assert_eq!(cell(&l).as_deref(), Some("has_notes"));
    l.db.with_writer(|c| notes::dismiss(c, &id, Kind::Preprint, ""))
        .unwrap();
    assert_eq!(cell(&l), None);
}

#[test]
fn notes_are_worked_out_with_no_list_file_and_a_broken_one() {
    let l = library();
    let id = add(
        &l,
        New {
            title: "T",
            journal: Some("Nature"),
            ..New::default()
        },
    );
    assert!(notes::view(&l.db, &id).unwrap().notes.is_empty());
    fs::create_dir_all(path(&l).parent().unwrap()).unwrap();
    fs::write(path(&l), b"not a database").unwrap();
    assert!(notes::view(&l.db, &id).unwrap().notes.is_empty());
}

// ---- wording --------------------------------------------------------------------------------

/// The interface strings of source notes and journal lists, as `(key, text)`.
fn wording() -> Vec<(String, String)> {
    let catalogue = include_str!("../../../../src/locales/en.ts");
    let pattern = regex::Regex::new(
        r#"'((?:source|journal_lists|net\.host\.doaj[a-z_]*)\.[a-z_]+)':\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")"#,
    )
    .unwrap();
    pattern
        .captures_iter(catalogue)
        .map(|c| {
            let text = c.get(2).or_else(|| c.get(3)).unwrap().as_str();
            (c[1].to_string(), text.to_string())
        })
        .collect()
}

#[test]
fn no_wording_judges_a_journal_and_every_list_note_names_the_list_its_date_and_the_caveat() {
    let wording = wording();
    assert!(wording.len() >= 60, "found only {} strings", wording.len());
    for (key, text) in &wording {
        let lower = text.to_lowercase();
        for word in ["predatory", "fake", "fraud", "bogus", "illegitimate"] {
            assert!(!lower.contains(word), "{key} says \"{word}\"");
        }
    }
    let text = |key: &str| {
        wording
            .iter()
            .find(|(k, _)| k == key)
            .unwrap_or_else(|| panic!("{key} is missing"))
            .1
            .clone()
    };
    let headline = text("source.on_imported_list");
    assert!(headline.contains("{name}") && headline.contains("{date}"));
    assert_eq!(
        text("source.lists_can_be_wrong"),
        "Lists are someone's opinion and can be wrong. Check the journal yourself."
    );
    let section = include_str!("../../../../src/components/integrity/SourceNotesSection.tsx");
    assert!(section.contains("note.kind === 'imported_list'"));
    assert!(section.contains("t('source.lists_can_be_wrong')"));
    // What the Rust side writes into a note or a message follows the same rule.
    for source in [
        include_str!("notes.rs"),
        include_str!("lists.rs"),
        include_str!("commands.rs"),
        include_str!("doaj.rs"),
    ] {
        let lower = source.to_lowercase();
        for word in ["predatory", "bogus", "illegitimate", "fraudulent"] {
            assert!(!lower.contains(word));
        }
    }
}

#[test]
fn notes_and_lists_cannot_make_a_request_and_nothing_here_asks_for_an_account_or_a_plan() {
    // What works out and shows notes holds no way to reach the network at all.
    for (name, source) in [
        ("notes.rs", include_str!("notes.rs")),
        ("lists.rs", include_str!("lists.rs")),
        ("preprint.rs", include_str!("preprint.rs")),
        ("issn.rs", include_str!("issn.rs")),
    ] {
        for needle in [
            "reqwest",
            "Transport",
            "http_client",
            "TcpStream",
            ".fetch(",
        ] {
            assert!(!source.contains(needle), "{name} uses {needle}");
        }
    }
    // The two that do are the download and the lookup, which only a command calls.
    for (name, source) in [
        ("commands.rs", include_str!("commands.rs")),
        ("doaj.rs", include_str!("doaj.rs")),
        ("lookup.rs", include_str!("lookup.rs")),
        ("notes.rs", include_str!("notes.rs")),
        ("lists.rs", include_str!("lists.rs")),
    ] {
        for needle in ["crate::secrets", "crate::ai", "notebarn.in"] {
            assert!(!source.contains(needle), "{name} uses {needle}");
        }
    }
}

#[tokio::test]
async fn checking_a_preprint_keeps_the_published_version_and_the_issn_without_another_request() {
    let l = library();
    let preprint = add(&l, New {
        item_type: "preprint",
        title: "Optical Frequency Comb Bandwidth Enhancement of a Monolithically Integrated Gain Switched Device",
        doi: Some(PREPRINT_DOI),
        year: Some("2025"),
        ..New::default()
    });
    let article = add(
        &l,
        New {
            title: "Nanometre-scale thermometry in a living cell",
            journal: Some("Nature"),
            doi: Some("10.1038/nature12373"),
            year: Some("2013"),
            author: Some("Kucsko"),
            ..New::default()
        },
    );
    let spy = Spy {
        answers: vec![("crossref", Ok(CROSSREF_PREPRINT))],
        ..Spy::default()
    };
    let mut settings = ResolverSettings::default();
    for (name, on) in settings.provider_enabled.iter_mut() {
        *on = name == "crossref";
    }
    check(&l, &preprint, &spy, &settings).await;
    let asked = spy.asked.lock().unwrap().len();
    let view = notes::view(&l.db, &preprint).unwrap();
    let note = of_kind(&view, Kind::PublishedVersion).expect("the check kept it");
    assert_eq!(note.details.published_doi.as_deref(), Some(PUBLISHED_DOI));
    assert_eq!(note.details.service.as_deref(), Some("Crossref"));
    assert_eq!(
        spy.asked.lock().unwrap().len(),
        asked,
        "showing a note asks nobody"
    );

    // A record whose journal is the reference's journal also gives the journal's ISSN.
    let found = Spy {
        answers: vec![(
            "crossref",
            Ok(
                r#"{"message":{"DOI":"10.1038/nature12373","type":"journal-article","title":["Nanometre-scale thermometry in a living cell"],"container-title":["Nature"],"issued":{"date-parts":[[2013]]},"author":[{"family":"Kucsko","given":"G."}],"ISSN":["0028-0836","1476-4687"]}}"#,
            ),
        )],
        ..Spy::default()
    };
    check(&l, &article, &found, &settings).await;
    let issns: Vec<String> = get_item(&l.db, &article)
        .unwrap()
        .identifiers
        .into_iter()
        .filter(|i| i.identifier_type == "issn")
        .map(|i| i.normalized_value)
        .collect();
    assert_eq!(issns, ["0028-0836", "1476-4687"]);
}

async fn check(l: &Library, id: &str, transport: &Spy, settings: &ResolverSettings) {
    let job = job::enqueue(&l.db, &l.workspace, vec![id.to_string()], 10).unwrap();
    job::run_with(
        &l.db,
        &job,
        &JobContext::new(&l.db, &job.id, None),
        transport,
        settings,
    )
    .await
    .unwrap();
}

// ---- what is not bundled -------------------------------------------------------------------

fn files_under(dir: &Path, out: &mut Vec<PathBuf>) {
    for entry in fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        let name = path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned();
        if path.is_dir() {
            // Build output, generated schemas, icons and test material are not the app's data.
            if !matches!(name.as_str(), "target" | "tests" | "gen" | "icons") {
                files_under(&path, out);
            }
        } else if name != "tests.rs" {
            out.push(path);
        }
    }
}

#[test]
fn no_list_of_journals_is_bundled_with_the_app() {
    let mut files = Vec::new();
    files_under(Path::new(env!("CARGO_MANIFEST_DIR")), &mut files);
    for file in files {
        let Ok(text) = fs::read_to_string(&file) else {
            continue; // A binary file: models and pictures hold no readable list.
        };
        // Model vocabularies and lock files are long lists of words and numbers, none of them ISSNs
        // written as `NNNN-NNNN`.
        let written = issn::written_like(&text)
            .filter(|w| w.contains('-') && issn::normalize(w).is_some())
            .count();
        assert!(
            written <= 5,
            "{} holds {written} ISSNs: Notebarn bundles no list of journals",
            file.display()
        );
    }
}
