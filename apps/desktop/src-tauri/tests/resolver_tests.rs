// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::identifiers::{parse_identifier, IdentifierKind};
use notebarn_lib::queue::{add_item_by_identifier, list_pending_jobs, process_queue};
use notebarn_lib::resolvers::resolve_identifier_with_transport;
use notebarn_lib::resolvers::transport::{MockTransport, ReqwestTransport, TransportError};
use notebarn_lib::resolvers::types::{ContactStatus, ResolverSettings};
use tempfile::tempdir;

fn setup_test_db() -> (Db, tempfile::TempDir) {
    let dir = tempdir().expect("Failed to create tempdir");
    let paths = DbPaths::from_base_dir(dir.path().to_path_buf()).expect("Failed to create DbPaths");
    let (db, _) = Db::init(paths).expect("Failed to init DB");
    (db, dir)
}

#[tokio::test]
async fn test_resolve_doi_with_provenance_and_oa_pdf() {
    let mock = MockTransport::new();
    mock.register_fixture(
        "api.crossref.org",
        200,
        include_str!("fixtures/crossref_10_1038_nature12373.json").to_string(),
    )
    .await;
    mock.register_fixture(
        "api.openalex.org",
        200,
        include_str!("fixtures/openalex_nature12373.json").to_string(),
    )
    .await;
    mock.register_fixture(
        "api.unpaywall.org",
        200,
        include_str!("fixtures/unpaywall_nature12373.json").to_string(),
    )
    .await;

    let parsed = parse_identifier("https://doi.org/10.1038/nature12373").expect("Parse DOI");
    assert_eq!(parsed.kind, IdentifierKind::Doi);

    let settings = ResolverSettings::default();
    let resolved = resolve_identifier_with_transport(None, &mock, &parsed, &settings)
        .await
        .expect("Resolve DOI");

    assert_eq!(
        resolved.title,
        "Nanometre-scale thermometry in a living cell"
    );
    assert_eq!(resolved.doi, Some("10.1038/nature12373".to_string()));
    assert_eq!(resolved.publication_title, Some("Nature".to_string()));
    assert_eq!(resolved.volume, Some("500".to_string()));
    assert_eq!(resolved.issue, Some("7463".to_string()));
    assert_eq!(resolved.pages, Some("456-460".to_string()));
    assert_eq!(resolved.date, Some("2013-08-15".to_string()));
    assert!(resolved.abstract_text.is_some());
    assert_eq!(
        resolved.open_access_pdf_url,
        Some("https://dash.harvard.edu/bitstream/handle/1/12373/thermometry.pdf".to_string())
    );

    // Provenance verification
    assert_eq!(
        resolved.provenance.get("title").map(String::as_str),
        Some("crossref")
    );
    assert_eq!(
        resolved.provenance.get("date").map(String::as_str),
        Some("crossref")
    );
    assert_eq!(
        resolved
            .provenance
            .get("open_access_pdf_url")
            .map(String::as_str),
        Some("openalex")
    );

    // Creators with ORCID
    assert_eq!(resolved.creators.len(), 3);
    assert_eq!(resolved.creators[0].last_name, Some("Kucsko".to_string()));
    assert_eq!(resolved.creators[2].last_name, Some("Lukin".to_string()));
    assert_eq!(
        resolved.creators[2].orcid,
        Some("0000-0002-8501-4433".to_string())
    );

    // Transparency: providers contacted
    assert!(!resolved.providers_contacted.is_empty());
    let crossref_contact = resolved
        .providers_contacted
        .iter()
        .find(|p| p.provider == "crossref")
        .expect("Crossref in contacted list");
    assert_eq!(crossref_contact.status, ContactStatus::Success);
}

#[tokio::test]
async fn test_resolve_arxiv_metadata_and_provenance() {
    let mock = MockTransport::new();
    mock.register_fixture(
        "export.arxiv.org",
        200,
        include_str!("fixtures/arxiv_1706_03762.xml").to_string(),
    )
    .await;

    let parsed = parse_identifier("arXiv:1706.03762v7").expect("Parse arXiv");
    assert_eq!(parsed.kind, IdentifierKind::Arxiv);

    let settings = ResolverSettings::default();
    let resolved = resolve_identifier_with_transport(None, &mock, &parsed, &settings)
        .await
        .expect("Resolve arXiv");

    assert_eq!(resolved.title, "Attention Is All You Need");
    assert_eq!(resolved.item_type, "preprint");
    assert!(resolved
        .abstract_text
        .unwrap()
        .contains("The dominant sequence transduction models"));
    assert_eq!(resolved.date, Some("2017-06-12".to_string()));
    assert_eq!(
        resolved.open_access_pdf_url,
        Some("http://arxiv.org/pdf/1706.03762v7".to_string())
    );
    assert_eq!(resolved.creators.len(), 3);
    assert_eq!(resolved.creators[0].last_name, Some("Vaswani".to_string()));
    assert_eq!(resolved.creators[1].last_name, Some("Shazeer".to_string()));
    assert_eq!(resolved.creators[2].last_name, Some("Parmar".to_string()));
    assert_eq!(
        resolved.provenance.get("title").map(String::as_str),
        Some("arxiv")
    );
}

#[tokio::test]
async fn test_resolve_pubmed_and_provenance() {
    let mock = MockTransport::new();
    mock.register_fixture(
        "eutils.ncbi.nlm.nih.gov",
        200,
        include_str!("fixtures/pubmed_33242416.json").to_string(),
    )
    .await;

    let parsed = parse_identifier("PMID: 33242416").expect("Parse PMID");
    assert_eq!(parsed.kind, IdentifierKind::Pmid);

    let settings = ResolverSettings::default();
    let resolved = resolve_identifier_with_transport(None, &mock, &parsed, &settings)
        .await
        .expect("Resolve PubMed");

    assert_eq!(
        resolved.title,
        "Improved protein structure prediction using potentials from deep learning"
    );
    assert_eq!(resolved.publication_title, Some("Nature".to_string()));
    assert_eq!(resolved.pmid, Some("33242416".to_string()));
    assert_eq!(resolved.doi, Some("10.1038/s41586-019-1923-7".to_string()));
    assert_eq!(
        resolved.open_access_pdf_url,
        Some("https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7686884/pdf/".to_string())
    );
    assert_eq!(resolved.creators.len(), 4);
    assert_eq!(resolved.creators[0].last_name, Some("Senior".to_string()));
    assert_eq!(resolved.creators[3].last_name, Some("Hassabis".to_string()));
    assert_eq!(
        resolved.provenance.get("title").map(String::as_str),
        Some("pubmed")
    );
}

#[tokio::test]
async fn test_resolve_isbn_and_provenance() {
    let mock = MockTransport::new();
    mock.register_fixture(
        "openlibrary.org",
        200,
        include_str!("fixtures/openlibrary_9780306406157.json").to_string(),
    )
    .await;
    mock.register_fixture(
        "googleapis.com",
        200,
        include_str!("fixtures/googlebooks_9780306406157.json").to_string(),
    )
    .await;

    let parsed = parse_identifier("ISBN 978-0-306-40615-7").expect("Parse ISBN");
    assert_eq!(parsed.kind, IdentifierKind::Isbn);

    let settings = ResolverSettings::default();
    let resolved = resolve_identifier_with_transport(None, &mock, &parsed, &settings)
        .await
        .expect("Resolve ISBN");

    assert_eq!(resolved.title, "Quantum mechanics: a modern development");
    assert_eq!(resolved.publisher, Some("World Scientific".to_string()));
    assert_eq!(resolved.date, Some("1998".to_string()));
    assert_eq!(resolved.pages, Some("658".to_string()));
    assert_eq!(resolved.creators.len(), 1);
    assert_eq!(
        resolved.creators[0].last_name,
        Some("Ballentine".to_string())
    );
    assert_eq!(
        resolved.provenance.get("title").map(String::as_str),
        Some("openlibrary")
    );
}

#[tokio::test]
async fn test_caching_and_ttl_behavior() {
    let (db, _dir) = setup_test_db();
    let mock = MockTransport::new();
    mock.register_fixture(
        "api.crossref.org",
        200,
        include_str!("fixtures/crossref_10_1038_nature12373.json").to_string(),
    )
    .await;

    let parsed = parse_identifier("10.1038/nature12373").expect("Parse DOI");
    let settings = ResolverSettings::default();

    // First call: hits transport (Success)
    let first = resolve_identifier_with_transport(Some(&db), &mock, &parsed, &settings)
        .await
        .expect("First resolve");
    let first_contact = first
        .providers_contacted
        .iter()
        .find(|p| p.provider == "crossref")
        .expect("Crossref contact");
    assert_eq!(first_contact.status, ContactStatus::Success);

    // Second call with empty transport: should hit SQLite cache!
    let empty_mock = MockTransport::new();
    let second = resolve_identifier_with_transport(Some(&db), &empty_mock, &parsed, &settings)
        .await
        .expect("Second resolve from cache");

    assert_eq!(second.title, "Nanometre-scale thermometry in a living cell");
    let second_contact = second
        .providers_contacted
        .iter()
        .find(|p| p.provider == "crossref")
        .expect("Crossref contact");
    assert_eq!(second_contact.status, ContactStatus::Cached);
}

#[tokio::test]
async fn test_provider_toggles_and_transparency() {
    let mock = MockTransport::new();
    mock.register_fixture(
        "api.crossref.org",
        200,
        include_str!("fixtures/crossref_10_1038_nature12373.json").to_string(),
    )
    .await;
    mock.register_fixture(
        "api.openalex.org",
        200,
        include_str!("fixtures/openalex_nature12373.json").to_string(),
    )
    .await;

    let parsed = parse_identifier("10.1038/nature12373").expect("Parse DOI");

    // Toggle crossref OFF
    let mut settings = ResolverSettings::default();
    settings
        .provider_enabled
        .insert("crossref".to_string(), false);

    let resolved = resolve_identifier_with_transport(None, &mock, &parsed, &settings)
        .await
        .expect("Resolve with crossref disabled");

    // Title and metadata now come from OpenAlex
    assert_eq!(
        resolved.title,
        "Nanometre-scale thermometry in a living cell"
    );
    assert_eq!(
        resolved.provenance.get("title").map(String::as_str),
        Some("openalex")
    );

    let crossref_contact = resolved
        .providers_contacted
        .iter()
        .find(|p| p.provider == "crossref")
        .expect("Crossref in contacted");
    assert_eq!(crossref_contact.status, ContactStatus::Disabled);

    let openalex_contact = resolved
        .providers_contacted
        .iter()
        .find(|p| p.provider == "openalex")
        .expect("OpenAlex in contacted");
    assert_eq!(openalex_contact.status, ContactStatus::Success);
}

/// Semantic Scholar's API licence does not allow use in a commercial product, so no lookup may
/// contact it, even when settings saved by an older version still list it first and enabled.
#[tokio::test]
async fn test_lookups_never_contact_semantic_scholar() {
    struct RecordingTransport {
        urls: std::sync::Mutex<Vec<String>>,
    }
    #[async_trait::async_trait]
    impl notebarn_lib::resolvers::transport::Transport for RecordingTransport {
        async fn fetch(
            &self,
            _provider: &'static str,
            url: &str,
            _headers: &[(&str, &str)],
        ) -> Result<notebarn_lib::resolvers::transport::HttpResponse, TransportError> {
            self.urls.lock().expect("urls lock").push(url.to_string());
            Err(TransportError::NotFound)
        }
    }

    let transport = RecordingTransport {
        urls: std::sync::Mutex::new(Vec::new()),
    };
    let mut settings = ResolverSettings::default();
    settings
        .provider_enabled
        .insert("semanticscholar".to_string(), true);
    settings
        .provider_order
        .insert(0, "semanticscholar".to_string());

    for input in [
        "10.1038/nature12373",
        "arXiv:1706.03762",
        "PMID: 33242416",
        "PMC7686884",
    ] {
        let parsed = parse_identifier(input).expect("Parse identifier");
        let resolved = resolve_identifier_with_transport(None, &transport, &parsed, &settings)
            .await
            .expect("Resolve identifier");
        assert!(
            resolved
                .providers_contacted
                .iter()
                .all(|p| p.provider != "semanticscholar"),
            "{input} listed Semantic Scholar as contacted"
        );
    }

    let urls = transport.urls.lock().expect("urls lock").clone();
    for host in [
        "api.crossref.org",
        "export.arxiv.org",
        "eutils.ncbi.nlm.nih.gov",
    ] {
        assert!(
            urls.iter().any(|u| u.contains(host)),
            "expected a request to {host}, got {urls:?}"
        );
    }
    assert!(
        urls.iter().all(|u| !u.contains("semanticscholar")),
        "a lookup contacted Semantic Scholar: {urls:?}"
    );
}

#[tokio::test]
async fn test_offline_queue_and_retry_flow() {
    let (db, _dir) = setup_test_db();
    let ws = notebarn_lib::db::workspaces::create_workspace(
        &db,
        notebarn_lib::models::CreateWorkspaceInput {
            name: "Research".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("Create workspace");

    // 1. Offline environment: mock returns Network error
    struct OfflineTransport;
    #[async_trait::async_trait]
    impl notebarn_lib::resolvers::transport::Transport for OfflineTransport {
        async fn fetch(
            &self,
            _provider: &'static str,
            _url: &str,
            _headers: &[(&str, &str)],
        ) -> Result<notebarn_lib::resolvers::transport::HttpResponse, TransportError> {
            Err(TransportError::Network(
                "No internet connection".to_string(),
            ))
        }
    }

    let offline_transport = OfflineTransport;

    // User adds DOI while offline
    let add_res =
        add_item_by_identifier(&db, &ws.id, "10.1038/nature12373", None, &offline_transport)
            .await
            .expect("Add item while offline");

    assert_eq!(add_res.status, "queued");
    assert_eq!(
        add_res.message,
        "Saved. Details will fill in when you're online."
    );
    assert!(add_res.job_id.is_some());

    // Verify item was created as draft in DB
    let item_in_db = notebarn_lib::db::references::get_item(&db, &add_res.item.reference.id)
        .expect("Item created in DB");
    assert!(item_in_db.reference.title.contains("Lookup Queued"));

    // Verify job in metadata_queue
    let pending_jobs = db
        .with_reader(|conn| list_pending_jobs(conn, 10))
        .expect("List pending jobs");
    assert_eq!(pending_jobs.len(), 1);
    assert_eq!(pending_jobs[0].status, "pending");
    assert_eq!(pending_jobs[0].identifier_value, "10.1038/nature12373");

    // 2. Network restored: configure MockTransport with recorded fixtures
    let online_mock = MockTransport::new();
    online_mock
        .register_fixture(
            "api.crossref.org",
            200,
            include_str!("fixtures/crossref_10_1038_nature12373.json").to_string(),
        )
        .await;

    let settings = ResolverSettings::default();
    let process_summary = process_queue(&db, &online_mock, &settings, 10)
        .await
        .expect("Process retry queue");

    assert_eq!(process_summary.processed, 1);
    assert_eq!(process_summary.succeeded, 1);
    assert_eq!(process_summary.failed, 0);

    // Verify item was updated with complete metadata in DB
    let updated_item = notebarn_lib::db::references::get_item(&db, &add_res.item.reference.id)
        .expect("Get updated item");
    assert_eq!(
        updated_item.reference.title,
        "Nanometre-scale thermometry in a living cell"
    );
    assert_eq!(
        updated_item.reference.publication_title,
        Some("Nature".to_string())
    );
    assert_eq!(updated_item.creators.len(), 3);

    // Queue is now empty
    let remaining_jobs = db
        .with_reader(|conn| list_pending_jobs(conn, 10))
        .expect("List remaining jobs");
    assert_eq!(remaining_jobs.len(), 0);
}

#[tokio::test]
#[ignore]
async fn test_live_network_opt_in() {
    // Opt-in live test against real APIs (run with `cargo test --test resolver_tests -- --ignored`)
    let settings = ResolverSettings::default();
    let transport = ReqwestTransport::new(&settings.contact_email, 10);

    let parsed = parse_identifier("10.1038/nature12373").unwrap();
    let resolved = resolve_identifier_with_transport(None, &transport, &parsed, &settings)
        .await
        .expect("Live Crossref lookup");

    assert_eq!(
        resolved.title,
        "Nanometre-scale thermometry in a living cell"
    );
    assert!(resolved.creators.len() >= 3);
}
