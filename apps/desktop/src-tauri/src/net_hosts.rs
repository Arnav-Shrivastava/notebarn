// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Every internet host Notebarn can send a request to, in one list.
//!
//! This is the list Settings, Online lookups shows, so what the page says cannot drift from what
//! the code can do. The wording for each host (what it is for, what is sent) is in
//! `apps/desktop/src/locales/en.ts` under `net.host.<id>.*`; a test here fails if a host has none.
//! `tests/net_hosts_tests.rs` also reads the source and fails if a request names a host that is not
//! in this list.
//!
//! A request goes out only on the person's action, or because they turned on an automatic check
//! (listed under `when`). Nothing about the person's library, notes, highlights or PDFs is ever
//! sent to any of these hosts except what the wording says (an identifier, or a title and a first
//! author's surname, for a lookup).

use serde::Serialize;
use ts_rs::TS;

/// What decides whether a host may be called.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase", tag = "kind", content = "provider")]
#[ts(rename = "HostSwitch")]
pub enum Switch {
    /// The on/off switch for this service in Online lookups (`provider_enabled`).
    Provider(&'static str),
    /// The person's own OpenAI key and the AI switches (Settings, AI). Never used by a lookup.
    AiSettings,
    /// The person's own action each time; there is no switch because nothing runs on its own.
    OnActionOnly,
    /// The person's own action, or the schedule they turned on in Settings, Online lookups.
    Schedule,
    /// Update checks, off until the person turns them on in Settings, About.
    UpdateCheck,
}

/// When the host is called.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase", tag = "kind", content = "automaticCheck")]
#[ts(rename = "HostWhen")]
pub enum When {
    /// Only when the person presses a button.
    OnAction,
    /// On the person's action, and also by an automatic check they can turn on (named here).
    OnActionOrAutomatic(&'static str),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct NetHost {
    /// Stable id. The wording is `net.host.<id>.name`, `.used` and `.sent` in `locales/en.ts`.
    pub id: &'static str,
    /// The host name, or a description in brackets for an address that is not fixed.
    pub host: &'static str,
    /// The pacing key in `resolvers/limits.rs` when the host is a lookup service.
    pub limits_key: Option<&'static str>,
    pub switch: Switch,
    pub when: When,
    /// The date the terms and limits for this host were last read (empty when there are none).
    pub terms_read_on: &'static str,
}

/// The one list. Later prompts of Phase 7 add their hosts here (the retraction list, the journal
/// list) with the feature that calls them.
pub const HOSTS: &[NetHost] = &[
    NetHost {
        id: "crossref",
        host: "api.crossref.org",
        limits_key: Some("crossref"),
        switch: Switch::Provider("crossref"),
        when: When::OnAction,
        terms_read_on: "2026-12-04",
    },
    NetHost {
        id: "openalex",
        host: "api.openalex.org",
        limits_key: Some("openalex"),
        switch: Switch::Provider("openalex"),
        when: When::OnActionOrAutomatic("Check my follows while Notebarn is open"),
        terms_read_on: "2026-12-04",
    },
    NetHost {
        id: "pubmed",
        host: "eutils.ncbi.nlm.nih.gov",
        limits_key: Some("pubmed"),
        switch: Switch::Provider("pubmed"),
        when: When::OnAction,
        terms_read_on: "2026-12-04",
    },
    NetHost {
        id: "arxiv",
        host: "export.arxiv.org",
        limits_key: Some("arxiv"),
        switch: Switch::Provider("arxiv"),
        when: When::OnAction,
        terms_read_on: "2026-12-04",
    },
    NetHost {
        id: "doi",
        host: "doi.org",
        limits_key: Some("doi"),
        switch: Switch::Provider("doi"),
        when: When::OnAction,
        terms_read_on: "",
    },
    NetHost {
        id: "web_links",
        host: "(the web addresses in your references and pages)",
        limits_key: None,
        switch: Switch::Provider("web_links"),
        when: When::OnAction,
        terms_read_on: "",
    },
    NetHost {
        id: "unpaywall",
        host: "api.unpaywall.org",
        limits_key: Some("unpaywall"),
        switch: Switch::Provider("unpaywall"),
        when: When::OnAction,
        terms_read_on: "",
    },
    NetHost {
        id: "openlibrary",
        host: "openlibrary.org",
        limits_key: Some("openlibrary"),
        switch: Switch::Provider("openlibrary"),
        when: When::OnAction,
        terms_read_on: "",
    },
    NetHost {
        id: "googlebooks",
        host: "www.googleapis.com",
        limits_key: Some("googlebooks"),
        switch: Switch::Provider("googlebooks"),
        when: When::OnAction,
        terms_read_on: "",
    },
    NetHost {
        id: "retraction_list",
        host: "gitlab.com",
        limits_key: None,
        switch: Switch::Schedule,
        when: When::OnActionOrAutomatic("Check for retractions while Notebarn is open"),
        terms_read_on: "2026-12-04",
    },
    NetHost {
        id: "doaj",
        host: "doaj.org",
        limits_key: None,
        switch: Switch::OnActionOnly,
        when: When::OnAction,
        terms_read_on: "2026-12-08",
    },
    NetHost {
        id: "doaj_files",
        host: crate::integrity::source_hints::doaj::FILE_HOST,
        limits_key: None,
        switch: Switch::OnActionOnly,
        when: When::OnAction,
        terms_read_on: "2026-12-08",
    },
    NetHost {
        id: "open_access_pdf",
        host: "(the address of the open access PDF)",
        limits_key: None,
        switch: Switch::OnActionOnly,
        when: When::OnAction,
        terms_read_on: "",
    },
    NetHost {
        id: "connector_pdf",
        host: "(the address of the PDF on a page you save from your browser)",
        limits_key: None,
        switch: Switch::OnActionOnly,
        when: When::OnAction,
        terms_read_on: "",
    },
    NetHost {
        id: "updates",
        host: "github.com",
        limits_key: None,
        switch: Switch::UpdateCheck,
        when: When::OnActionOrAutomatic("Check for new versions"),
        terms_read_on: "",
    },
    NetHost {
        id: "update_files",
        host: "release-assets.githubusercontent.com",
        limits_key: None,
        switch: Switch::UpdateCheck,
        when: When::OnActionOrAutomatic("Check for new versions"),
        terms_read_on: "",
    },
    NetHost {
        id: "openai",
        host: crate::ai::provider_host(),
        limits_key: None,
        switch: Switch::AiSettings,
        when: When::OnAction,
        terms_read_on: "",
    },
];

/// The hosts that appear in the source only as a link or an address that is stored, never as a
/// request. A request to one of them must also be in [`HOSTS`]. Each says why it is not.
pub const NOT_REQUESTED: &[(&str, &str)] = &[
    ("arxiv.org", "the page address stored for an arXiv paper"),
    (
        "dx.doi.org",
        "recognised as a DOI link when the person pastes one",
    ),
    (
        "handle.net",
        "recognised as a DOI link when the person pastes one",
    ),
    (
        "openalex.org",
        "the page address stored for an OpenAlex work",
    ),
    (
        "orcid.org",
        "trimmed from an ORCID the service returned; never requested",
    ),
    (
        "pubmed.ncbi.nlm.nih.gov",
        "the page address stored for a PubMed paper",
    ),
    (
        "purl.org",
        "an XML namespace name written inside an exported Word file; never requested",
    ),
    (
        "schemas.openxmlformats.org",
        "an XML namespace name written inside an exported Word file; never requested",
    ),
    (
        "www.ncbi.nlm.nih.gov",
        "the page address stored for a PubMed Central paper",
    ),
];

pub fn find(id: &str) -> Option<&'static NetHost> {
    HOSTS.iter().find(|h| h.id == id)
}

/// The host for a lookup service name used by the transport (`"crossref"`, `"pubmed"`, ...).
pub fn for_provider(provider: &str) -> Option<&'static NetHost> {
    HOSTS.iter().find(|h| h.limits_key == Some(provider))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::resolvers::limits::SERVICES;

    #[test]
    fn ids_and_hosts_are_unique() {
        for (i, a) in HOSTS.iter().enumerate() {
            for b in &HOSTS[i + 1..] {
                assert_ne!(a.id, b.id);
                assert_ne!(a.host, b.host);
            }
        }
    }

    #[test]
    fn every_paced_service_is_a_listed_host() {
        for service in SERVICES {
            assert!(
                for_provider(service).is_some(),
                "{service} is paced but not in the host list"
            );
        }
    }

    #[test]
    fn a_lookup_host_has_a_switch_and_the_ai_host_has_none_in_online_lookups() {
        for host in HOSTS {
            if host.limits_key.is_some() {
                assert!(matches!(host.switch, Switch::Provider(_)), "{}", host.id);
            }
        }
        assert_eq!(find("openai").unwrap().switch, Switch::AiSettings);
        assert!(find("notebarn_api").is_none());
    }
}
