// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::models::AddCreatorInput;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum ProviderKind {
    Crossref,
    OpenAlex,
    Arxiv,
    Pubmed,
    OpenLibrary,
    GoogleBooks,
    Unpaywall,
}

impl ProviderKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Crossref => "crossref",
            Self::OpenAlex => "openalex",
            Self::Arxiv => "arxiv",
            Self::Pubmed => "pubmed",
            Self::OpenLibrary => "openlibrary",
            Self::GoogleBooks => "googlebooks",
            Self::Unpaywall => "unpaywall",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum ContactStatus {
    Success,
    NotFound,
    Cached,
    RateLimited,
    Error,
    Disabled,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ProviderContactInfo {
    pub provider: String,
    pub status: ContactStatus,
    pub latency_ms: u64,
    pub error: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedMetadata {
    pub item_type: String,
    pub title: String,
    pub publication_title: Option<String>,
    pub date: Option<String>,
    pub volume: Option<String>,
    pub issue: Option<String>,
    pub pages: Option<String>,
    pub publisher: Option<String>,
    pub language: Option<String>,
    pub doi: Option<String>,
    pub isbn: Option<String>,
    pub arxiv_id: Option<String>,
    pub pmid: Option<String>,
    pub url: Option<String>,
    pub abstract_text: Option<String>,
    pub open_access_pdf_url: Option<String>,
    pub creators: Vec<AddCreatorInput>,
    /// The journal's ISSNs, when the service gives them.
    #[serde(default)]
    pub issns: Vec<String>,
    /// Field name -> Provider name (e.g. "title" -> "crossref", "abstract_text" -> "openalex")
    pub provenance: HashMap<String, String>,
    /// Transparency: list of all providers contacted, their statuses, latencies, and errors
    pub providers_contacted: Vec<ProviderContactInfo>,
}

impl Default for ResolvedMetadata {
    fn default() -> Self {
        Self {
            item_type: "journalArticle".to_string(),
            title: String::new(),
            publication_title: None,
            date: None,
            volume: None,
            issue: None,
            pages: None,
            publisher: None,
            language: None,
            doi: None,
            isbn: None,
            arxiv_id: None,
            pmid: None,
            url: None,
            abstract_text: None,
            open_access_pdf_url: None,
            creators: Vec::new(),
            issns: Vec::new(),
            provenance: HashMap::new(),
            providers_contacted: Vec::new(),
        }
    }
}

/// The address Unpaywall needs in every request. It is the only service that cannot be asked
/// without one, so it keeps this one when the person has not entered their own. Settings, Online
/// lookups says so.
pub const UNPAYWALL_FALLBACK_EMAIL: &str = "unpaywall@notebarn.in";

/// The address Notebarn used for every user before Phase 7. A saved setting that still holds it
/// was never chosen by the person (no screen could change it), so it is read as "no email".
pub const RETIRED_SHARED_EMAIL: &str = "hello@notebarn.in";

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
pub struct ResolverSettings {
    /// Optional. Empty by default: nothing is sent unless the person types an address.
    pub contact_email: String,
    pub provider_enabled: HashMap<String, bool>,
    pub provider_order: Vec<String>,
    pub cache_ttl_seconds: u64,
    pub timeout_seconds: u64,
}

impl Default for ResolverSettings {
    fn default() -> Self {
        let mut enabled = HashMap::new();
        enabled.insert("crossref".to_string(), true);
        enabled.insert("openalex".to_string(), true);
        enabled.insert("arxiv".to_string(), true);
        enabled.insert("pubmed".to_string(), true);
        enabled.insert("openlibrary".to_string(), true);
        enabled.insert("googlebooks".to_string(), true);
        enabled.insert("unpaywall".to_string(), true);
        enabled.insert("doi".to_string(), true);
        // Web addresses are also asked about only when the checklist's own box is ticked.
        enabled.insert("web_links".to_string(), true);

        let order = vec![
            "crossref".to_string(),
            "openalex".to_string(),
            "arxiv".to_string(),
            "pubmed".to_string(),
            "openlibrary".to_string(),
            "googlebooks".to_string(),
            "unpaywall".to_string(),
        ];

        Self {
            contact_email: String::new(),
            provider_enabled: enabled,
            provider_order: order,
            cache_ttl_seconds: 7 * 86400, // 7 days
            timeout_seconds: 10,
        }
    }
}

impl ResolverSettings {
    pub fn is_enabled(&self, provider: &str) -> bool {
        self.provider_enabled.get(provider).copied().unwrap_or(true)
    }

    /// The email to send to Crossref and NCBI: the person's, or none.
    pub fn contact(&self) -> Option<&str> {
        let email = self.contact_email.trim();
        (!email.is_empty()).then_some(email)
    }

    /// The email Unpaywall must be sent: the person's, or the shared fallback it requires.
    pub fn unpaywall_email(&self) -> &str {
        self.contact().unwrap_or(UNPAYWALL_FALLBACK_EMAIL)
    }
}

#[cfg(test)]
mod unpaywall_email_tests {
    use super::*;

    #[test]
    fn unpaywall_gets_the_shared_address_only_when_the_person_entered_none() {
        let mut settings = ResolverSettings::default();
        assert_eq!(settings.contact(), None);
        assert_eq!(settings.unpaywall_email(), "unpaywall@notebarn.in");

        settings.contact_email = " reader@example.org ".to_string();
        assert_eq!(settings.unpaywall_email(), "reader@example.org");
    }

    #[test]
    fn the_shared_unpaywall_address_is_not_the_retired_one() {
        assert_ne!(UNPAYWALL_FALLBACK_EMAIL, RETIRED_SHARED_EMAIL);
    }
}
