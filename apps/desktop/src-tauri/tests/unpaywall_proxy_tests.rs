// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use notebarn_lib::db::references::create_item;
use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::filestore::compute_sha256;
use notebarn_lib::models::{CreateItemInput, CreateWorkspaceInput, InstitutionalProxyConfig};
use notebarn_lib::reader::extractor::create_test_pdf_bytes;
use notebarn_lib::reader::open_access::{
    attach_downloaded_pdf, format_proxied_url, get_doi_for_reference,
    get_institutional_proxy_config, query_unpaywall_for_doi, save_institutional_proxy_config,
};
use notebarn_lib::resolvers::transport::MockTransport;
use tempfile::tempdir;

#[test]
fn test_institutional_proxy_config_and_formatting() {
    let tmp = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths.clone()).expect("init db");

    db.with_writer(|conn| {
        // 1. Default config is disabled
        let default_cfg = get_institutional_proxy_config(conn).expect("get default");
        assert!(!default_cfg.enabled);
        assert!(default_cfg.proxy_url.is_empty());

        // When disabled, URLs remain unaltered
        let raw_url = "https://www.nature.com/articles/nature12373";
        assert_eq!(format_proxied_url(&default_cfg, raw_url), raw_url);

        // 2. Save proxy config with %s placeholder
        let cfg_percent_s = InstitutionalProxyConfig {
            proxy_url: "https://login.proxy.library.university.edu/login?url=%s".to_string(),
            enabled: true,
        };
        save_institutional_proxy_config(conn, &cfg_percent_s).expect("save cfg");

        let loaded = get_institutional_proxy_config(conn).expect("load cfg");
        assert!(loaded.enabled);
        assert_eq!(
            loaded.proxy_url,
            "https://login.proxy.library.university.edu/login?url=%s"
        );

        let proxied = format_proxied_url(&loaded, raw_url);
        assert_eq!(
            proxied,
            "https://login.proxy.library.university.edu/login?url=https://www.nature.com/articles/nature12373"
        );

        // 3. Test {url} placeholder
        let cfg_bracket = InstitutionalProxyConfig {
            proxy_url: "https://proxy.institution.org/open?dest={url}".to_string(),
            enabled: true,
        };
        let proxied_bracket = format_proxied_url(&cfg_bracket, raw_url);
        assert_eq!(
            proxied_bracket,
            "https://proxy.institution.org/open?dest=https://www.nature.com/articles/nature12373"
        );

        // 4. Test prefix format (appended)
        let cfg_prefix = InstitutionalProxyConfig {
            proxy_url: "https://ezproxy.lib.edu/login?url=".to_string(),
            enabled: true,
        };
        let proxied_prefix = format_proxied_url(&cfg_prefix, raw_url);
        assert_eq!(
            proxied_prefix,
            "https://ezproxy.lib.edu/login?url=https://www.nature.com/articles/nature12373"
        );

        Ok(())
    })
    .expect("writer");
}

#[tokio::test]
async fn test_unpaywall_open_access_pdf_resolution() {
    let tmp = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths.clone()).expect("init db");

    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "OA Workspace".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("create workspace");

    // 1. Reference with DOI
    let item_with_doi = create_item(
        &db,
        CreateItemInput {
            workspace_id: ws.id.clone(),
            item_type: "journalArticle".to_string(),
            title: "Crystal structure of human programmed cell death 1".to_string(),
            doi: Some("10.1038/nature12373".to_string()),
            abstract_text: None,
            publication_title: Some("Nature".to_string()),
            date: Some("2013".to_string()),
            volume: None,
            issue: None,
            pages: None,
            publisher: None,
            language: None,
            isbn: None,
            arxiv_id: None,
            pmid: None,
            url: None,
            citation_key: None,
            extra_fields: None,
            creators: None,
            collection_ids: None,
            tags: None,
            status: None,
        },
    )
    .expect("create item");

    // 2. Reference without DOI
    let item_without_doi = create_item(
        &db,
        CreateItemInput {
            workspace_id: ws.id.clone(),
            item_type: "book".to_string(),
            title: "Historical Musings".to_string(),
            doi: None,
            abstract_text: None,
            publication_title: None,
            date: None,
            volume: None,
            issue: None,
            pages: None,
            publisher: None,
            language: None,
            isbn: None,
            arxiv_id: None,
            pmid: None,
            url: None,
            citation_key: None,
            extra_fields: None,
            creators: None,
            collection_ids: None,
            tags: None,
            status: None,
        },
    )
    .expect("create item no doi");

    // Setup MockTransport with fixture for Unpaywall response
    let unpaywall_payload = r#"{
        "doi": "10.1038/nature12373",
        "title": "Crystal structure of human programmed cell death 1",
        "is_oa": true,
        "best_oa_location": {
            "url_for_pdf": "https://europepmc.org/articles/pmc4021234?pdf=render",
            "url_for_landing_page": "https://europepmc.org/articles/pmc4021234",
            "host_type": "repository",
            "license": "cc-by",
            "version": "publishedVersion"
        }
    }"#;

    let mock = MockTransport::new();
    mock.register_fixture("api.unpaywall.org", 200, unpaywall_payload.to_string())
        .await;

    // 3. Find OA PDF for item with DOI
    let (doi, reference_id) = db
        .with_reader(|conn| {
            get_doi_for_reference(conn, &ws.id, &item_with_doi.reference.id)
                .map(|d| (d, item_with_doi.reference.id.clone()))
        })
        .expect("get doi");

    let result = query_unpaywall_for_doi(&mock, &doi, &reference_id, "test@example.org")
        .await
        .expect("find oa pdf");

    assert!(result.is_oa);
    assert_eq!(
        result.pdf_url.as_deref(),
        Some("https://europepmc.org/articles/pmc4021234?pdf=render")
    );
    assert_eq!(result.host_type.as_deref(), Some("repository"));
    assert_eq!(result.license.as_deref(), Some("cc-by"));
    assert_eq!(result.version.as_deref(), Some("publishedVersion"));

    // 4. Searching for item without DOI must return a validation error
    let err_result =
        db.with_reader(|conn| get_doi_for_reference(conn, &ws.id, &item_without_doi.reference.id));
    assert!(err_result.is_err(), "Must fail when reference lacks a DOI");
}

#[tokio::test]
async fn test_download_and_attach_open_access_pdf() {
    let tmp = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(tmp.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths.clone()).expect("init db");

    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Download OA Workspace".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("create workspace");

    let item = create_item(
        &db,
        CreateItemInput {
            workspace_id: ws.id.clone(),
            item_type: "journalArticle".to_string(),
            title: "Photosynthetic Efficiency in Marine Diatoms".to_string(),
            doi: Some("10.1073/pnas.2021001118".to_string()),
            abstract_text: None,
            publication_title: Some("PNAS".to_string()),
            date: Some("2021".to_string()),
            volume: None,
            issue: None,
            pages: None,
            publisher: None,
            language: None,
            isbn: None,
            arxiv_id: None,
            pmid: None,
            url: None,
            citation_key: None,
            extra_fields: None,
            creators: None,
            collection_ids: None,
            tags: None,
            status: None,
        },
    )
    .expect("create item");

    // Generate valid sample PDF bytes
    let sample_pdf_bytes = create_test_pdf_bytes(
        "Photosynthetic Efficiency in Marine Diatoms",
        &["Chloroplast fluorescence under variable irradiance shows resilient photochemical quenching."],
    )
    .expect("create test pdf");
    let expected_hash = compute_sha256(&sample_pdf_bytes);

    // Explicit user action: attach downloaded bytes
    let att = db
        .with_writer(|conn| {
            attach_downloaded_pdf(
                &paths.library_dir,
                conn,
                &ws.id,
                &item.reference.id,
                &sample_pdf_bytes,
            )
        })
        .expect("attach downloaded pdf");

    assert_eq!(att.source, "downloaded");
    assert_eq!(att.attachment_type, "pdf");
    assert_eq!(att.text_extraction_status, "pending");
    assert_eq!(att.content_hash.as_deref(), Some(expected_hash.as_str()));
    assert_eq!(
        att.reference_id.as_deref(),
        Some(item.reference.id.as_str())
    );

    // Verify stored file on disk
    let disk_path = paths.library_dir.join(format!(
        "files/{}/{}.pdf",
        &expected_hash[0..2],
        expected_hash
    ));
    assert!(
        disk_path.exists(),
        "PDF must exist in content-addressed store"
    );

    // Verify background extraction job was enqueued
    db.with_reader(|conn| {
        let job_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM background_job WHERE entity_id = ?1 AND job_type = 'extract_text'",
                [att.id],
                |r| r.get(0),
            )
            .expect("query job");
        assert_eq!(job_count, 1, "Background extraction job must be queued");
        Ok(())
    })
    .expect("reader");
}
