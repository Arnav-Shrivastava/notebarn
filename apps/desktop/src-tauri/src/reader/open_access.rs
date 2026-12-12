// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::error::AppError;
use crate::filestore::store_bytes;
use crate::models::{
    generate_hlc, generate_uuidv7, now_rfc3339, Attachment, InstitutionalProxyConfig,
    OpenAccessPdfResult,
};
use crate::net_guard::{download_pdf, Rules};
use crate::queue::background::enqueue_pdf_job;
use crate::resolvers::transport::Transport;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;
use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;

pub fn get_institutional_proxy_config(
    conn: &Connection,
) -> Result<InstitutionalProxyConfig, AppError> {
    let raw: Option<String> = conn
        .query_row(
            "SELECT value_json FROM settings WHERE key = 'institutional_proxy' AND workspace_id IS NULL",
            [],
            |r| r.get::<_, String>(0),
        )
        .optional()?;

    let config: InstitutionalProxyConfig = raw
        .and_then(|v| serde_json::from_str(&v).ok())
        .unwrap_or(InstitutionalProxyConfig {
            proxy_url: String::new(),
            enabled: false,
        });

    Ok(config)
}

pub fn save_institutional_proxy_config(
    conn: &Connection,
    config: &InstitutionalProxyConfig,
) -> Result<(), AppError> {
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    let json_str = serde_json::to_string(config).map_err(|e| AppError::Internal(e.to_string()))?;

    conn.execute(
        r#"
        INSERT INTO settings (id, workspace_id, key, value_json, created_at, updated_at, deleted_at, hlc)
        VALUES (?1, NULL, 'institutional_proxy', ?2, ?3, ?3, NULL, ?4)
        ON CONFLICT(coalesce(workspace_id, '__GLOBAL__'), key) DO UPDATE SET
            value_json = excluded.value_json,
            updated_at = excluded.updated_at,
            hlc = excluded.hlc;
        "#,
        params![generate_uuidv7(), json_str, now, hlc],
    )?;

    Ok(())
}

pub fn format_proxied_url(config: &InstitutionalProxyConfig, target_url: &str) -> String {
    let trimmed_target = target_url.trim();
    if !config.enabled || config.proxy_url.trim().is_empty() {
        return trimmed_target.to_string();
    }

    let pattern = config.proxy_url.trim();
    if pattern.contains("%s") {
        pattern.replace("%s", trimmed_target)
    } else if pattern.contains("{url}") {
        pattern.replace("{url}", trimmed_target)
    } else {
        format!("{}{}", pattern, trimmed_target)
    }
}

pub fn get_doi_for_reference(
    conn: &Connection,
    workspace_id: &str,
    reference_id: &str,
) -> Result<String, AppError> {
    let doi: Option<String> = conn
        .query_row(
            "SELECT doi FROM reference WHERE id = ?1 AND workspace_id = ?2 AND deleted_at IS NULL",
            params![reference_id, workspace_id],
            |r| r.get(0),
        )
        .optional()?
        .flatten()
        .or_else(|| {
            conn.query_row(
                r#"
                SELECT normalized_value FROM reference_identifier
                WHERE reference_id = ?1 AND workspace_id = ?2 AND identifier_type = 'doi' AND deleted_at IS NULL
                LIMIT 1;
                "#,
                params![reference_id, workspace_id],
                |r| r.get(0),
            )
            .ok()
        });

    match doi {
        Some(d) if !d.trim().is_empty() => Ok(d.trim().to_lowercase()),
        _ => Err(AppError::Validation(
            "Reference does not have a registered DOI to search for open access PDFs".to_string(),
        )),
    }
}

pub async fn query_unpaywall_for_doi(
    transport: &dyn Transport,
    doi: &str,
    reference_id: &str,
    email: &str,
) -> Result<OpenAccessPdfResult, AppError> {
    let url = format!("https://api.unpaywall.org/v2/{}?email={}", doi, email);
    let headers = [("Accept", "application/json")];

    let resp = transport
        .fetch("unpaywall", &url, &headers)
        .await
        .map_err(|e| AppError::Internal(format!("Unpaywall request failed: {e}")))?;

    if resp.status == 404 {
        return Ok(OpenAccessPdfResult {
            reference_id: reference_id.to_string(),
            doi: doi.to_string(),
            is_oa: false,
            pdf_url: None,
            landing_page_url: None,
            host_type: None,
            license: None,
            version: None,
        });
    }

    let root: Value = serde_json::from_str(&resp.body)
        .map_err(|e| AppError::Internal(format!("Invalid Unpaywall JSON response: {e}")))?;

    let is_oa = root.get("is_oa").and_then(|v| v.as_bool()).unwrap_or(false);

    let mut pdf_url = None;
    let mut landing_page_url = None;
    let mut host_type = None;
    let mut license = None;
    let mut version = None;

    if let Some(best) = root.get("best_oa_location").and_then(|v| v.as_object()) {
        pdf_url = best
            .get("url_for_pdf")
            .and_then(|v| v.as_str())
            .or_else(|| best.get("url").and_then(|v| v.as_str()))
            .map(|s| s.trim().to_string());

        landing_page_url = best
            .get("url_for_landing_page")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string());

        host_type = best
            .get("host_type")
            .and_then(|v| v.as_str())
            .map(str::to_string);

        license = best
            .get("license")
            .and_then(|v| v.as_str())
            .map(str::to_string);

        version = best
            .get("version")
            .and_then(|v| v.as_str())
            .map(str::to_string);
    }

    // Fallback: check oa_locations if best_oa_location had no pdf_url
    if pdf_url.is_none() {
        if let Some(locations) = root.get("oa_locations").and_then(|v| v.as_array()) {
            for loc in locations {
                if let Some(cand_pdf) = loc.get("url_for_pdf").and_then(|v| v.as_str()) {
                    pdf_url = Some(cand_pdf.trim().to_string());
                    if landing_page_url.is_none() {
                        landing_page_url = loc
                            .get("url_for_landing_page")
                            .and_then(|v| v.as_str())
                            .map(|s| s.trim().to_string());
                    }
                    if host_type.is_none() {
                        host_type = loc
                            .get("host_type")
                            .and_then(|v| v.as_str())
                            .map(str::to_string);
                    }
                    if license.is_none() {
                        license = loc
                            .get("license")
                            .and_then(|v| v.as_str())
                            .map(str::to_string);
                    }
                    if version.is_none() {
                        version = loc
                            .get("version")
                            .and_then(|v| v.as_str())
                            .map(str::to_string);
                    }
                    break;
                }
            }
        }
    }

    Ok(OpenAccessPdfResult {
        reference_id: reference_id.to_string(),
        doi: doi.to_string(),
        is_oa: is_oa && pdf_url.is_some(),
        pdf_url,
        landing_page_url,
        host_type,
        license,
        version,
    })
}

pub async fn find_open_access_pdf_with_transport(
    conn: &Connection,
    transport: &dyn Transport,
    workspace_id: &str,
    reference_id: &str,
) -> Result<OpenAccessPdfResult, AppError> {
    let doi = get_doi_for_reference(conn, workspace_id, reference_id)?;
    let settings = crate::resolvers::types::ResolverSettings::default();
    query_unpaywall_for_doi(transport, &doi, reference_id, settings.unpaywall_email()).await
}

/// The PDF address a lookup found for each reference, kept on this side. A download is only made
/// for that address, so the page cannot use it to ask for any other one.
#[derive(Default)]
pub struct OfferedPdfs(Mutex<HashMap<String, String>>);

impl OfferedPdfs {
    pub fn offer(&self, reference_id: &str, pdf_url: Option<&str>) {
        let mut offers = self.0.lock().unwrap_or_else(|e| e.into_inner());
        match pdf_url {
            Some(url) => offers.insert(reference_id.to_string(), url.to_string()),
            None => offers.remove(reference_id),
        };
    }

    pub fn check(&self, reference_id: &str, pdf_url: &str) -> Result<(), AppError> {
        let offers = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if offers.get(reference_id).is_some_and(|url| url == pdf_url) {
            Ok(())
        } else {
            Err(AppError::Validation(
                "Look for the open access PDF again, then download it.".to_string(),
            ))
        }
    }
}

/// Downloads the PDF a lookup offered. Older repositories still give `http` addresses; they are
/// asked over `https`, never in the clear.
pub async fn download_pdf_bytes(pdf_url: &str) -> Result<Vec<u8>, AppError> {
    let address = match pdf_url.strip_prefix("http://") {
        Some(rest) => format!("https://{rest}"),
        None => pdf_url.to_string(),
    };
    download_pdf(&address, Rules::default()).await
}

pub fn attach_downloaded_pdf(
    library_dir: &Path,
    conn: &Connection,
    workspace_id: &str,
    reference_id: &str,
    bytes: &[u8],
) -> Result<Attachment, AppError> {
    let title: String = conn
        .query_row(
            "SELECT title FROM reference WHERE id = ?1 AND workspace_id = ?2",
            params![reference_id, workspace_id],
            |r| r.get(0),
        )
        .map_err(|_| AppError::NotFound {
            entity: "reference",
            id: reference_id.to_string(),
        })?;

    let clean_title: String = title
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .take(64)
        .collect();
    let filename = if clean_title.is_empty() {
        "article.pdf".to_string()
    } else {
        format!("{}.pdf", clean_title)
    };

    let (blob, _target_path, _is_dup) = store_bytes(
        library_dir,
        conn,
        workspace_id,
        bytes,
        &filename,
        "application/pdf",
    )?;

    let att_id = generate_uuidv7();
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");

    conn.execute(
        r#"
        INSERT INTO attachment (
            id, workspace_id, reference_id, page_id, blob_id, filename,
            mime_type, file_size, path, created_at, updated_at, deleted_at, hlc,
            attachment_type, content_hash, source, text_extraction_status
        ) VALUES (
            ?1, ?2, ?3, NULL, ?4, ?5, 'application/pdf', ?6, ?7, ?8, ?8, NULL, ?9, 'pdf', ?10, 'downloaded', 'pending'
        );
        "#,
        params![
            att_id,
            workspace_id,
            reference_id,
            blob.id,
            filename,
            blob.byte_size,
            blob.storage_path,
            now,
            hlc,
            blob.sha256,
        ],
    )?;

    let _ = enqueue_pdf_job(conn, workspace_id, "extract_text", &att_id, 5, "{}");

    Ok(Attachment {
        id: att_id,
        workspace_id: workspace_id.to_string(),
        reference_id: Some(reference_id.to_string()),
        page_id: None,
        blob_id: Some(blob.id),
        filename,
        mime_type: "application/pdf".to_string(),
        file_size: blob.byte_size,
        path: Some(blob.storage_path),
        attachment_type: "pdf".to_string(),
        content_hash: Some(blob.sha256),
        source: "downloaded".to_string(),
        text_extraction_status: "pending".to_string(),
        created_at: now.clone(),
        updated_at: now,
        deleted_at: None,
        hlc,
    })
}

pub async fn download_and_attach_open_access_pdf(
    library_dir: &Path,
    conn: &Connection,
    workspace_id: &str,
    reference_id: &str,
    pdf_url: &str,
    pdf_bytes_opt: Option<Vec<u8>>,
) -> Result<Attachment, AppError> {
    let bytes = match pdf_bytes_opt {
        Some(b) => b,
        None => download_pdf_bytes(pdf_url).await?,
    };

    attach_downloaded_pdf(library_dir, conn, workspace_id, reference_id, &bytes)
}

#[cfg(test)]
mod tests {
    use super::OfferedPdfs;

    #[test]
    fn only_the_offered_address_can_be_downloaded() {
        let offers = OfferedPdfs::default();
        let url = "https://repository.example.org/paper.pdf";
        assert!(offers.check("ref-1", url).is_err());
        offers.offer("ref-1", Some(url));
        assert!(offers.check("ref-1", url).is_ok());
        assert!(offers.check("ref-2", url).is_err());
        assert!(offers
            .check("ref-1", "https://collector.example.org/?stolen=text")
            .is_err());
        offers.offer("ref-1", None);
        assert!(offers.check("ref-1", url).is_err());
    }
}
