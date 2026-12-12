// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! A small run against the live public services for source notes, on demand only.
//!
//! It never runs in `cargo test` (it is `#[ignore]`d) and refuses to start unless
//! `INTEGRITY_LIVE=1` is set. It downloads the DOAJ journal list once and looks up the published
//! version of three known preprints, on a throwaway library with no contact email and no key, and
//! prints what happened so the numbers can be copied into `docs/phase-7-tracker.md`.
//!
//! Run it with:
//! `INTEGRITY_LIVE=1 cargo test --test source_hints_live -- --ignored --nocapture`

use std::sync::Mutex;
use std::time::Instant;

use notebarn_lib::integrity::source_hints::doaj::{self, HttpDoajSource};
use notebarn_lib::integrity::source_hints::lists::{self, MatchedBy};
use notebarn_lib::integrity::source_hints::lookup;
use notebarn_lib::resolvers::transport::{
    HttpResponse, ReqwestTransport, Transport, TransportError,
};
use notebarn_lib::resolvers::types::ResolverSettings;
use notebarn_lib::retraction::download::ListSource;
use tempfile::tempdir;

struct Counting {
    inner: ReqwestTransport,
    log: Mutex<Vec<(&'static str, String)>>,
}

#[async_trait::async_trait]
impl Transport for Counting {
    async fn fetch(
        &self,
        provider: &'static str,
        url: &str,
        headers: &[(&str, &str)],
    ) -> Result<HttpResponse, TransportError> {
        let answer = self.inner.fetch(provider, url, headers).await;
        let outcome = match &answer {
            Ok(r) => r.status.to_string(),
            Err(e) => format!("{e:?}"),
        };
        self.log.lock().unwrap().push((provider, outcome));
        answer
    }
}

#[tokio::test]
#[ignore = "talks to the live public services; run on demand with INTEGRITY_LIVE=1"]
async fn doaj_download_and_published_version_lookups() {
    assert_eq!(
        std::env::var("INTEGRITY_LIVE").as_deref(),
        Ok("1"),
        "set INTEGRITY_LIVE=1 to run against the live services"
    );
    let library = tempdir().unwrap();
    let path = lists::lists_path(library.path());
    let today = chrono::Utc::now().date_naive();

    let source = HttpDoajSource::new();
    let probe = source.probe().await.expect("DOAJ size");
    println!("DOAJ size reported: {:?} bytes", probe.content_length);
    let started = Instant::now();
    let list = doaj::download(&source, &path, today, lists::DOAJ_MIN_ROWS)
        .await
        .expect("DOAJ download");
    println!(
        "DOAJ list: {} journals ({} with an ISSN), dated {}, downloaded and saved in {:.1} s, \
         {} bytes on disk",
        list.row_count,
        list.rows_with_issn,
        list.list_date,
        started.elapsed().as_secs_f64(),
        std::fs::metadata(&path).unwrap().len()
    );

    // PLOS ONE is an open access journal in DOAJ; Nature is a subscription journal.
    let reader = lists::Reader::open(&path).expect("open lists");
    let plos = reader.matches(&["1932-6203".into()], None).unwrap();
    assert_eq!(plos.len(), 1, "PLOS ONE is on the list by its ISSN");
    assert_eq!(plos[0].1, MatchedBy::Issn);
    let nature = reader
        .matches(&["0028-0836".into(), "1476-4687".into()], Some("Nature"))
        .unwrap();
    println!("PLOS ONE matched by ISSN; Nature matches: {}", nature.len());
    assert!(nature.is_empty());

    let transport = Counting {
        inner: ReqwestTransport::new("", 20),
        log: Mutex::default(),
    };
    let settings = ResolverSettings::default();
    for (doi, arxiv) in [
        (Some("10.1364/opticaopen.29459153.v1"), None),
        (Some("10.1101/2020.03.22.002386"), None),
        (None, Some("1207.7214")),
    ] {
        let looked = lookup::look(&transport, &settings, doi, arxiv).await;
        println!(
            "preprint {}: asked {:?}; published {:?}",
            doi.or(arxiv).unwrap(),
            looked
                .asked
                .iter()
                .map(|a| format!("{} {:?}", a.service, a.answer))
                .collect::<Vec<_>>(),
            looked.published.as_ref().map(|p| (&p.doi, &p.service))
        );
        assert!(looked.published.is_some(), "a known published preprint");
    }
    println!("requests: {:?}", transport.log.lock().unwrap());
}
