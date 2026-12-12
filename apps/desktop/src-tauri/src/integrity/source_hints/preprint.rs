// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Preprints: how Notebarn knows one, and what a service says about its published version.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

use crate::integrity::matching::{fold, normalize_doi};
use crate::resolvers::providers::arxiv::parse_arxiv_atom;

/// The day the prefix table was checked.
pub const PREFIXES_READ_ON: &str = "2026-12-08";

/// What the part of a DOI after the slash must look like.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Suffix {
    Any,
    /// Cold Spring Harbor uses `10.1101` for journals too (`10.1101/gr.229102` is Genome
    /// Research); only its preprints start with a number.
    StartsWithDigit,
    StartsWith(&'static str),
}

#[derive(Debug, Clone, Copy)]
pub struct Prefix {
    pub prefix: &'static str,
    pub server: &'static str,
    pub suffix: Suffix,
    /// Where the prefix was checked.
    pub source: &'static str,
}

const CROSSREF: &str = "Crossref REST API, records of type posted-content under this prefix";
const DATACITE: &str = "DataCite REST API, an arXiv record of resource type Preprint";

/// DOI prefixes of preprint servers. The table is in `docs/integrity.md` too.
pub const PREFIXES: &[Prefix] = &[
    Prefix {
        prefix: "10.48550",
        server: "arXiv",
        suffix: Suffix::Any,
        source: DATACITE,
    },
    Prefix {
        prefix: "10.1101",
        server: "bioRxiv or medRxiv",
        suffix: Suffix::StartsWithDigit,
        source: CROSSREF,
    },
    Prefix {
        prefix: "10.64898",
        server: "bioRxiv or medRxiv",
        suffix: Suffix::StartsWithDigit,
        source: CROSSREF,
    },
    Prefix {
        prefix: "10.21203",
        server: "Research Square",
        suffix: Suffix::StartsWith("rs."),
        source: CROSSREF,
    },
    Prefix {
        prefix: "10.2139",
        server: "SSRN",
        suffix: Suffix::StartsWith("ssrn."),
        source: CROSSREF,
    },
    Prefix {
        prefix: "10.20944",
        server: "Preprints.org",
        suffix: Suffix::StartsWith("preprints"),
        source: CROSSREF,
    },
    Prefix {
        prefix: "10.26434",
        server: "ChemRxiv",
        suffix: Suffix::StartsWith("chemrxiv"),
        source: CROSSREF,
    },
    Prefix {
        prefix: "10.31234",
        server: "PsyArXiv",
        suffix: Suffix::Any,
        source: CROSSREF,
    },
    Prefix {
        prefix: "10.31219",
        server: "OSF Preprints",
        suffix: Suffix::Any,
        source: CROSSREF,
    },
    Prefix {
        prefix: "10.31235",
        server: "SocArXiv",
        suffix: Suffix::Any,
        source: CROSSREF,
    },
    Prefix {
        prefix: "10.36227",
        server: "TechRxiv",
        suffix: Suffix::StartsWith("techrxiv"),
        source: CROSSREF,
    },
    Prefix {
        prefix: "10.22541",
        server: "Authorea",
        suffix: Suffix::Any,
        source: CROSSREF,
    },
];

/// The preprint server a DOI belongs to, if it is one in the table.
pub fn server_of_doi(doi: &str) -> Option<&'static Prefix> {
    let doi = normalize_doi(doi);
    let (prefix, suffix) = doi.split_once('/')?;
    PREFIXES.iter().find(|p| {
        p.prefix == prefix
            && match p.suffix {
                Suffix::Any => !suffix.is_empty(),
                Suffix::StartsWithDigit => suffix.starts_with(|c: char| c.is_ascii_digit()),
                Suffix::StartsWith(start) => suffix.starts_with(start),
            }
    })
}

/// The arXiv id inside an arXiv DOI (`10.48550/arxiv.1706.03762`).
pub fn arxiv_id_of_doi(doi: &str) -> Option<String> {
    normalize_doi(doi)
        .strip_prefix("10.48550/arxiv.")
        .map(str::to_string)
}

/// Why a reference is called a preprint.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "PreprintBecause")]
pub enum Because {
    DoiPrefix,
    /// Crossref lists the work as "posted content".
    Crossref,
    /// The reference's own type says preprint.
    ItemType,
    /// It has an arXiv id and no journal.
    ArxivId,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Preprint {
    /// The server, when it is known.
    pub server: Option<String>,
    pub because: Because,
}

/// Whether a reference is a preprint, and what says so.
pub fn detect(
    item_type: &str,
    doi: Option<&str>,
    arxiv_id: Option<&str>,
    journal: Option<&str>,
    crossref_posted: bool,
) -> Option<Preprint> {
    let doi = doi.filter(|d| !d.trim().is_empty());
    let has_arxiv = arxiv_id.is_some_and(|a| !a.trim().is_empty());
    if let Some(prefix) = doi.and_then(server_of_doi) {
        return Some(Preprint {
            server: Some(prefix.server.to_string()),
            because: Because::DoiPrefix,
        });
    }
    let server = has_arxiv.then(|| "arXiv".to_string());
    if crossref_posted {
        return Some(Preprint {
            server,
            because: Because::Crossref,
        });
    }
    if item_type == "preprint" {
        return Some(Preprint {
            server,
            because: Because::ItemType,
        });
    }
    // A journal article with an arXiv id and no DOI is not a preprint when it names its journal.
    let venue = journal.map(fold).unwrap_or_default();
    let no_journal = venue.is_empty() || venue.contains("arxiv") || venue == "corr";
    (has_arxiv && doi.is_none() && no_journal).then_some(Preprint {
        server,
        because: Because::ArxivId,
    })
}

/// A published version a service named.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Published {
    pub doi: Option<String>,
    /// arXiv's free-text journal reference, when that is all it gives.
    pub journal_ref: Option<String>,
    pub service: String,
}

fn journal_doi(candidate: &str, own_doi: Option<&str>) -> Option<String> {
    let doi = normalize_doi(candidate);
    let own = own_doi.map(normalize_doi);
    (doi.starts_with("10.") && server_of_doi(&doi).is_none() && own.as_deref() != Some(&doi))
        .then_some(doi)
}

/// Crossref's `relation.is-preprint-of`.
pub fn published_from_crossref(body: &str, own_doi: Option<&str>) -> Option<Published> {
    let root: Value = serde_json::from_str(body).ok()?;
    let related = root
        .pointer("/message/relation/is-preprint-of")?
        .as_array()?;
    related
        .iter()
        .filter(|r| r.get("id-type").and_then(Value::as_str) == Some("doi"))
        .filter_map(|r| r.get("id").and_then(Value::as_str))
        .find_map(|id| journal_doi(id, own_doi))
        .map(|doi| Published {
            doi: Some(doi),
            journal_ref: None,
            service: "Crossref".into(),
        })
}

/// arXiv's `arxiv:doi` and `arxiv:journal_ref`, which its authors fill in.
pub fn published_from_arxiv(body: &str, own_doi: Option<&str>) -> Option<Published> {
    let meta = parse_arxiv_atom(body).ok()?;
    let doi = meta.doi.as_deref().and_then(|d| journal_doi(d, own_doi));
    let journal_ref = meta
        .publication_title
        .map(|r| r.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|r| !r.is_empty());
    (doi.is_some() || journal_ref.is_some()).then(|| Published {
        doi,
        journal_ref,
        service: "arXiv".into(),
    })
}

fn is_journal_version(location: &Value) -> bool {
    location.get("version").and_then(Value::as_str) == Some("publishedVersion")
        && matches!(
            location.pointer("/source/type").and_then(Value::as_str),
            Some("journal" | "conference")
        )
}

/// OpenAlex joins a preprint and its published version into one work with several locations.
pub fn published_from_openalex(body: &str, own_doi: Option<&str>) -> Option<Published> {
    let work: Value = serde_json::from_str(body).ok()?;
    let from_location = work
        .get("locations")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|l| is_journal_version(l))
        .filter_map(|l| l.get("landing_page_url").and_then(Value::as_str))
        .filter(|url| url.contains("doi.org/"))
        .find_map(|url| journal_doi(url, own_doi));
    let doi = from_location.or_else(|| {
        let primary = work.get("primary_location")?;
        is_journal_version(primary)
            .then(|| work.get("doi").and_then(Value::as_str))
            .flatten()
            .and_then(|d| journal_doi(d, own_doi))
    })?;
    Some(Published {
        doi: Some(doi),
        journal_ref: None,
        service: "OpenAlex".into(),
    })
}
