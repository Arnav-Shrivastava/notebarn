// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Asks the public services about one reference, in the order the plan says, and stops as soon as
//! one of them settles it.
//!
//! Order: by identifier first (Crossref, then OpenAlex by DOI, arXiv by id, PubMed by PMID), then
//! `doi.org` to learn whether a DOI is registered, then by title (Crossref, arXiv for preprints,
//! PubMed, and last OpenAlex, which is paid and capped). Each answer is typed (`Answer`), so a
//! service that was off, offline or over its limit can never be read as "no such work".
//!
//! What leaves the computer for one reference: a DOI, an arXiv id or a PMID; or a title and the
//! first author's surname. Never the abstract, notes, highlights, tags or the PDF.

use std::sync::atomic::{AtomicUsize, Ordering};

use super::matching::{fold, Record};
use super::subject::{record_from_resolved, Subject};
use super::verify::{decide, Answer, Asked, Evidence, How, Service, Status};
use crate::resolvers::openalex_budget::{self, OpenAlexCall};
use crate::resolvers::providers::{arxiv, crossref, openalex, pubmed};
use crate::resolvers::search;
use crate::resolvers::transport::{HttpResponse, Transport, TransportError};
use crate::resolvers::types::ResolverSettings;

/// Answers kept from earlier lookups, so checking a reference again within a week asks nobody.
pub trait AnswerCache: Send + Sync {
    fn get(&self, provider: &str, kind: &str, key: &str) -> Option<String>;
    fn put(&self, provider: &str, kind: &str, key: &str, body: &str);
}

/// Keeps nothing.
pub struct NoCache;

impl AnswerCache for NoCache {
    fn get(&self, _: &str, _: &str, _: &str) -> Option<String> {
        None
    }
    fn put(&self, _: &str, _: &str, _: &str, _: &str) {}
}

/// How many days an answer is kept.
pub const CACHE_DAYS: u64 = 7;

/// The paid OpenAlex searches a run may still make. Shared by every reference of the run.
pub struct SearchAllowance {
    left: AtomicUsize,
}

impl SearchAllowance {
    pub fn new(max: usize) -> Self {
        Self {
            left: AtomicUsize::new(max),
        }
    }

    fn take(&self) -> bool {
        loop {
            let left = self.left.load(Ordering::SeqCst);
            if left == 0 {
                return false;
            }
            if self
                .left
                .compare_exchange(left, left - 1, Ordering::SeqCst, Ordering::SeqCst)
                .is_ok()
            {
                return true;
            }
        }
    }
}

/// A run of reads: the transport, the settings and the cache, and what is left to spend.
pub struct Run<'a> {
    pub transport: &'a dyn Transport,
    pub settings: &'a ResolverSettings,
    pub cache: &'a dyn AnswerCache,
    pub allowance: &'a SearchAllowance,
}

enum Reply {
    Body { body: String, from_cache: bool },
    Gone,
    Failed(Answer),
}

fn answer_for(error: &TransportError) -> Reply {
    Reply::Failed(match error {
        TransportError::NotFound => return Reply::Gone,
        TransportError::LimitReached { daily: true, .. } => Answer::DailyLimit,
        TransportError::LimitReached { .. } => Answer::LimitReached,
        e if e.is_unreachable() => Answer::Offline,
        _ => Answer::Failed,
    })
}

impl Run<'_> {
    async fn ask(
        &self,
        service: Service,
        kind: &str,
        key: &str,
        fetch: impl std::future::Future<Output = Result<HttpResponse, TransportError>>,
    ) -> Reply {
        if let Some(body) = self.cache.get(service.provider(), kind, key) {
            return Reply::Body {
                body,
                from_cache: true,
            };
        }
        match fetch.await {
            Ok(response) => {
                self.cache
                    .put(service.provider(), kind, key, &response.body);
                Reply::Body {
                    body: response.body,
                    from_cache: false,
                }
            }
            Err(error) => answer_for(&error),
        }
    }
}

fn asked(
    service: Service,
    how: How,
    answer: Answer,
    found: Vec<Record>,
    from_cache: bool,
) -> Asked {
    Asked {
        service,
        how,
        answer,
        found,
        from_cache,
    }
}

/// Turns a reply into an entry, reading the body with `parse`.
fn entry(
    service: Service,
    how: How,
    reply: Reply,
    parse: impl FnOnce(&str) -> Result<Vec<Record>, String>,
) -> Asked {
    match reply {
        Reply::Gone => asked(service, how, Answer::Answered, Vec::new(), false),
        Reply::Failed(answer) => asked(service, how, answer, Vec::new(), false),
        Reply::Body { body, from_cache } => match parse(&body) {
            Ok(found) => asked(service, how, Answer::Answered, found, from_cache),
            Err(_) => asked(service, how, Answer::Failed, Vec::new(), false),
        },
    }
}

fn one(
    meta: Result<crate::resolvers::types::ResolvedMetadata, String>,
    source: &str,
) -> Result<Vec<Record>, String> {
    meta.map(|m| vec![record_from_resolved(&m, source)])
}

fn many(
    metas: Result<Vec<crate::resolvers::types::ResolvedMetadata>, String>,
    source: &str,
) -> Result<Vec<Record>, String> {
    metas.map(|list| {
        list.iter()
            .map(|m| record_from_resolved(m, source))
            .collect()
    })
}

/// What the person's reference says about the DOI's host: registered, not registered, or unknown.
fn handle_registered(reply: &Reply) -> Option<bool> {
    match reply {
        Reply::Gone => Some(false),
        Reply::Body { body, .. } => {
            let value: serde_json::Value = serde_json::from_str(body).ok()?;
            match value.get("responseCode").and_then(|c| c.as_i64()) {
                Some(1) => Some(true),
                Some(100) => Some(false),
                _ => None,
            }
        }
        Reply::Failed(_) => None,
    }
}

fn off(service: Service, how: How) -> Asked {
    asked(service, how, Answer::SwitchedOff, Vec::new(), false)
}

/// A record has been found, so asking more services would not change the answer: the details
/// agree, or they differ and the differences are already known.
fn is_settled(subject: &Subject, evidence: &Evidence) -> bool {
    matches!(
        decide(&subject.record, subject.language.as_deref(), evidence).status,
        Status::Verified | Status::DetailsDiffer
    )
}

/// The evidence so far, and whether the computer has turned out to be offline. Once it has, the
/// rest are not tried: each would wait through its retries to say the same thing.
struct Gathered {
    evidence: Evidence,
    offline: bool,
}

impl Gathered {
    fn push(&mut self, entry: Asked) {
        if entry.answer == Answer::Offline {
            self.offline = true;
        }
        self.evidence.asked.push(entry);
    }

    fn off(&mut self, service: Service, how: How) {
        self.evidence.asked.push(off(service, how));
    }

    fn offline_entry(&mut self, service: Service, how: How) {
        self.evidence
            .asked
            .push(asked(service, how, Answer::Offline, Vec::new(), false));
    }
}

/// Asks the services about one reference and returns what each said.
pub async fn gather(run: &Run<'_>, subject: &Subject) -> Evidence {
    let mut g = Gathered {
        evidence: Evidence::default(),
        offline: false,
    };
    let settings = run.settings;
    let contact = settings.contact();
    let settled = |g: &Gathered| is_settled(subject, &g.evidence);

    // 1. By identifier.
    if let Some(doi) = subject.doi() {
        if !settings.is_enabled("crossref") {
            g.off(Service::Crossref, How::Identifier);
        } else {
            let reply = run
                .ask(
                    Service::Crossref,
                    "doi",
                    &doi,
                    crossref::resolve_crossref(run.transport, &doi, contact),
                )
                .await;
            g.push(entry(Service::Crossref, How::Identifier, reply, |b| {
                one(crossref::parse_crossref_json(b), "Crossref")
            }));
        }
        if !settled(&g) {
            if !settings.is_enabled("openalex") {
                g.off(Service::OpenAlex, How::Identifier);
            } else if g.offline {
                g.offline_entry(Service::OpenAlex, How::Identifier);
            } else {
                let reply = run
                    .ask(
                        Service::OpenAlex,
                        "doi",
                        &doi,
                        openalex::resolve_openalex(run.transport, &doi),
                    )
                    .await;
                g.push(entry(Service::OpenAlex, How::Identifier, reply, |b| {
                    one(openalex::parse_openalex_json(b), "OpenAlex")
                }));
            }
        }
    }
    if !settled(&g) {
        if let Some(id) = subject.arxiv_id() {
            if !settings.is_enabled("arxiv") {
                g.off(Service::Arxiv, How::Identifier);
            } else if g.offline {
                g.offline_entry(Service::Arxiv, How::Identifier);
            } else {
                let reply = run
                    .ask(
                        Service::Arxiv,
                        "arxiv",
                        &id,
                        arxiv::resolve_arxiv(run.transport, &id),
                    )
                    .await;
                g.push(entry(Service::Arxiv, How::Identifier, reply, |b| {
                    one(arxiv::parse_arxiv_atom(b), "arXiv")
                }));
            }
        }
    }
    if !settled(&g) {
        if let Some(pmid) = subject.pmid() {
            if !settings.is_enabled("pubmed") {
                g.off(Service::PubMed, How::Identifier);
            } else if g.offline {
                g.offline_entry(Service::PubMed, How::Identifier);
            } else {
                let reply = run
                    .ask(
                        Service::PubMed,
                        "pmid",
                        &pmid,
                        pubmed::resolve_pubmed(run.transport, &pmid, contact),
                    )
                    .await;
                g.push(entry(Service::PubMed, How::Identifier, reply, |b| {
                    one(pubmed::parse_pubmed_json(b, &pmid), "PubMed")
                }));
            }
        }
    }
    if settled(&g) {
        return g.evidence;
    }

    // 2. Is the DOI registered at all?
    if let Some(doi) = subject.doi() {
        if settings.is_enabled("doi") && !g.offline {
            let url = format!("https://doi.org/api/handles/{doi}");
            let reply = run
                .ask(
                    Service::DoiOrg,
                    "handle",
                    &doi,
                    run.transport
                        .fetch("doi", &url, &[("Accept", "application/json")]),
                )
                .await;
            if matches!(reply, Reply::Failed(Answer::Offline)) {
                g.offline = true;
            }
            g.evidence.doi_registered = handle_registered(&reply);
        }
    }

    // 3. By title and the first author's surname.
    if subject.record.title.trim().is_empty() {
        return g.evidence;
    }
    let title = subject.record.title.as_str();
    let family = subject.first_author_family();
    let title_key = format!(
        "{}|{}",
        fold(title),
        family.as_deref().map(fold).unwrap_or_default()
    );

    if !settings.is_enabled("crossref") {
        g.off(Service::Crossref, How::Title);
    } else if g.offline {
        g.offline_entry(Service::Crossref, How::Title);
    } else {
        let reply = run
            .ask(
                Service::Crossref,
                "title",
                &title_key,
                crossref::search_crossref(
                    run.transport,
                    title,
                    family.as_deref(),
                    super::thresholds::CROSSREF_ROWS,
                    contact,
                ),
            )
            .await;
        g.push(entry(Service::Crossref, How::Title, reply, |b| {
            many(crossref::parse_crossref_items(b), "Crossref")
        }));
    }

    let preprint = subject.record.is_preprint() || subject.arxiv_id().is_some();
    if preprint && !settled(&g) {
        if !settings.is_enabled("arxiv") {
            g.off(Service::Arxiv, How::Title);
        } else if g.offline {
            g.offline_entry(Service::Arxiv, How::Title);
        } else {
            let reply = run
                .ask(
                    Service::Arxiv,
                    "title",
                    &title_key,
                    arxiv::search_arxiv(run.transport, title),
                )
                .await;
            g.push(entry(Service::Arxiv, How::Title, reply, |b| {
                Ok(arxiv::parse_arxiv_entries(b)
                    .iter()
                    .map(|m| record_from_resolved(m, "arXiv"))
                    .collect())
            }));
        }
    }

    if !settled(&g) {
        if !settings.is_enabled("pubmed") {
            g.off(Service::PubMed, How::Title);
        } else if g.offline {
            g.offline_entry(Service::PubMed, How::Title);
        } else {
            let entry = pubmed_by_title(run, title, family.as_deref(), &title_key, contact).await;
            g.push(entry);
        }
    }

    // OpenAlex's search costs money against a daily allowance, so it comes last, only if nothing
    // has settled the reference, and only while the run's cap and the day's allowance last.
    if !settled(&g) {
        if !settings.is_enabled("openalex") {
            g.off(Service::OpenAlex, How::Title);
        } else if g.offline {
            g.offline_entry(Service::OpenAlex, How::Title);
        } else {
            let has_key = crate::resolvers::credentials::read().is_some();
            let now = chrono::Utc::now();
            if openalex_budget::is_exhausted(now) {
                g.push(asked(
                    Service::OpenAlex,
                    How::Title,
                    Answer::DailyLimit,
                    Vec::new(),
                    false,
                ));
            } else if !openalex_budget::can_afford(now, has_key, OpenAlexCall::Search.cost())
                || !run.allowance.take()
            {
                g.push(asked(
                    Service::OpenAlex,
                    How::Title,
                    Answer::Skipped,
                    Vec::new(),
                    false,
                ));
            } else {
                let query = match family.as_deref() {
                    Some(f) => format!("{title} {f}"),
                    None => title.to_string(),
                };
                let url = search::search_url(&query, 5);
                let reply = run
                    .ask(
                        Service::OpenAlex,
                        "title",
                        &title_key,
                        run.transport
                            .fetch("openalex", &url, &[("Accept", "application/json")]),
                    )
                    .await;
                g.push(entry(Service::OpenAlex, How::Title, reply, |b| {
                    search::parse_results(b)
                        .map(|list| list.iter().map(candidate_record).collect())
                        .map_err(|e| e.to_string())
                }));
            }
        }
    }
    g.evidence
}

fn candidate_record(candidate: &search::Candidate) -> Record {
    use super::matching::Person;
    Record {
        title: candidate.title.clone(),
        authors: candidate
            .authors
            .iter()
            .map(|name| {
                let name = name.trim();
                match name.rsplit_once(' ') {
                    Some((given, family)) => Person {
                        family: Some(family.to_string()),
                        given: Some(given.to_string()),
                        literal: None,
                    },
                    None => Person {
                        family: Some(name.to_string()),
                        given: None,
                        literal: None,
                    },
                }
            })
            .collect(),
        authors_truncated: false,
        year: candidate.year,
        venue: candidate.venue.clone(),
        doi: candidate.doi.clone(),
        source: "OpenAlex".to_string(),
        ..Record::default()
    }
}

/// PubMed by title: a search for ids, then one request for their summaries.
async fn pubmed_by_title(
    run: &Run<'_>,
    title: &str,
    family: Option<&str>,
    key: &str,
    contact: Option<&str>,
) -> Asked {
    let ids_reply = run
        .ask(
            Service::PubMed,
            "title-ids",
            key,
            pubmed::search_pubmed(run.transport, title, family, contact),
        )
        .await;
    let (ids, from_cache) = match ids_reply {
        Reply::Gone => {
            return asked(
                Service::PubMed,
                How::Title,
                Answer::Answered,
                Vec::new(),
                false,
            )
        }
        Reply::Failed(answer) => {
            return asked(Service::PubMed, How::Title, answer, Vec::new(), false)
        }
        Reply::Body { body, from_cache } => match pubmed::parse_pubmed_ids(&body) {
            Ok(ids) => (ids, from_cache),
            Err(_) => {
                return asked(
                    Service::PubMed,
                    How::Title,
                    Answer::Failed,
                    Vec::new(),
                    false,
                )
            }
        },
    };
    if ids.is_empty() {
        return asked(
            Service::PubMed,
            How::Title,
            Answer::Answered,
            Vec::new(),
            from_cache,
        );
    }
    let summary_key = ids.join(",");
    let reply = run
        .ask(
            Service::PubMed,
            "title-summaries",
            &summary_key,
            pubmed::summaries_pubmed(run.transport, &ids, contact),
        )
        .await;
    entry(Service::PubMed, How::Title, reply, |b| {
        many(pubmed::parse_pubmed_summaries(b), "PubMed")
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::integrity::matching::Person;
    use crate::resolvers::transport::MockTransport;
    use serde_json::json;

    const TITLE: &str = "Effects of school start time on adolescent sleep duration";

    fn subject(doi: Option<&str>) -> Subject {
        Subject {
            reference_id: "r1".into(),
            workspace_id: "w1".into(),
            language: None,
            record: Record {
                title: TITLE.into(),
                authors: vec![Person {
                    family: Some("Wahlstrom".into()),
                    given: Some("Kyla".into()),
                    literal: None,
                }],
                year: Some(2019),
                venue: Some("Journal of Sleep Research".into()),
                doi: doi.map(str::to_string),
                item_type: Some("journalArticle".into()),
                ..Record::default()
            },
        }
    }

    fn crossref_work(title: &str, family: &str, year: i32) -> serde_json::Value {
        json!({
            "DOI": "10.1000/abc",
            "title": [title],
            "type": "journal-article",
            "container-title": ["Journal of Sleep Research"],
            "author": [{"given": "Kyla", "family": family}],
            "issued": {"date-parts": [[year]]}
        })
    }

    async fn crossref_doi(mock: &MockTransport, work: serde_json::Value) {
        mock.register_fixture(
            "api.crossref.org/works/10.1000%2Fabc",
            200,
            json!({"message": work}).to_string(),
        )
        .await;
    }

    async fn crossref_title(mock: &MockTransport, works: Vec<serde_json::Value>) {
        mock.register_fixture(
            "api.crossref.org/works?query.bibliographic",
            200,
            json!({"message": {"items": works}}).to_string(),
        )
        .await;
    }

    async fn pubmed_empty(mock: &MockTransport) {
        mock.register_fixture(
            "esearch.fcgi",
            200,
            json!({"esearchresult": {"idlist": []}}).to_string(),
        )
        .await;
    }

    async fn openalex_empty(mock: &MockTransport) {
        mock.register_fixture(
            "api.openalex.org/works?search",
            200,
            json!({"results": []}).to_string(),
        )
        .await;
    }

    async fn run_with(
        mock: &MockTransport,
        settings: &ResolverSettings,
        cap: usize,
        subject: &Subject,
    ) -> Evidence {
        let allowance = SearchAllowance::new(cap);
        let run = Run {
            transport: mock,
            settings,
            cache: &NoCache,
            allowance: &allowance,
        };
        gather(&run, subject).await
    }

    fn settings() -> ResolverSettings {
        let mut s = ResolverSettings::default();
        for key in ["crossref", "openalex", "pubmed", "arxiv", "doi"] {
            s.provider_enabled.insert(key.to_string(), true);
        }
        s
    }

    fn verdict(subject: &Subject, evidence: &Evidence) -> crate::integrity::verify::Verdict {
        decide(&subject.record, None, evidence)
    }

    #[tokio::test]
    async fn a_matching_doi_is_settled_by_one_request() {
        let mock = MockTransport::new();
        crossref_doi(&mock, crossref_work(TITLE, "Wahlstrom", 2019)).await;
        let s = subject(Some("10.1000/abc"));
        let evidence = run_with(&mock, &settings(), 50, &s).await;
        assert_eq!(verdict(&s, &evidence).status, Status::Verified);
        assert_eq!(mock.requests().len(), 1);
    }

    #[tokio::test]
    async fn a_reference_nobody_has_is_possibly_hallucinated_after_every_service_answered() {
        let mock = MockTransport::new();
        crossref_title(&mock, vec![]).await;
        pubmed_empty(&mock).await;
        openalex_empty(&mock).await;
        let s = subject(None);
        let evidence = run_with(&mock, &settings(), 50, &s).await;
        let v = verdict(&s, &evidence);
        assert_eq!(v.status, Status::PossiblyHallucinated, "{}", v.summary);
        let providers: Vec<&str> = mock.requests().iter().map(|r| r.provider).collect();
        assert_eq!(providers, ["crossref", "pubmed", "openalex"]);
    }

    #[tokio::test]
    async fn an_offline_computer_gives_could_not_check_and_stops_asking() {
        let mock = MockTransport::new();
        mock.go_offline();
        let s = subject(Some("10.1000/abc"));
        let evidence = run_with(&mock, &settings(), 50, &s).await;
        let v = verdict(&s, &evidence);
        assert_eq!(v.status, Status::CouldNotCheck);
        assert_eq!(mock.requests().len(), 1, "only the first request is tried");
    }

    #[tokio::test]
    async fn a_service_that_is_switched_off_is_never_asked_and_never_gives_not_found() {
        let mock = MockTransport::new();
        crossref_title(&mock, vec![]).await;
        pubmed_empty(&mock).await;
        let mut off = settings();
        off.provider_enabled.insert("openalex".into(), false);
        let s = subject(None);
        let evidence = run_with(&mock, &off, 50, &s).await;
        assert_eq!(verdict(&s, &evidence).status, Status::CouldNotCheck);
        assert!(mock.requests().iter().all(|r| r.provider != "openalex"));
    }

    #[tokio::test]
    async fn a_daily_limit_answer_is_could_not_check() {
        let mock = MockTransport::new();
        crossref_title(&mock, vec![]).await;
        pubmed_empty(&mock).await;
        mock.register_fixture(
            "api.openalex.org/works?search",
            429,
            r#"{"error":"daily_budget exceeded"}"#.into(),
        )
        .await;
        let s = subject(None);
        let evidence = run_with(&mock, &settings(), 50, &s).await;
        let v = verdict(&s, &evidence);
        assert_eq!(v.status, Status::CouldNotCheck);
        assert!(v.summary.contains("OpenAlex"));
    }

    #[tokio::test]
    async fn the_search_cap_stops_paid_searches_but_two_free_answers_still_decide() {
        let mock = MockTransport::new();
        crossref_title(&mock, vec![]).await;
        pubmed_empty(&mock).await;
        let s = subject(None);
        let evidence = run_with(&mock, &settings(), 0, &s).await;
        assert!(mock.requests().iter().all(|r| r.provider != "openalex"));
        let skipped = evidence
            .asked
            .iter()
            .find(|a| a.service == Service::OpenAlex)
            .unwrap();
        assert_eq!(skipped.answer, Answer::Skipped);
        assert_eq!(verdict(&s, &evidence).status, Status::PossiblyHallucinated);
    }

    #[tokio::test]
    async fn the_cap_is_shared_by_every_reference_of_a_run() {
        let mock = MockTransport::new();
        crossref_title(&mock, vec![]).await;
        pubmed_empty(&mock).await;
        openalex_empty(&mock).await;
        let allowance = SearchAllowance::new(2);
        let cfg = settings();
        let run = Run {
            transport: &mock,
            settings: &cfg,
            cache: &NoCache,
            allowance: &allowance,
        };
        for _ in 0..4 {
            gather(&run, &subject(None)).await;
        }
        let searches = mock
            .requests()
            .iter()
            .filter(|r| r.provider == "openalex")
            .count();
        assert_eq!(searches, 2);
    }

    #[tokio::test]
    async fn a_record_found_by_title_is_found_without_a_paid_search() {
        let mock = MockTransport::new();
        crossref_title(&mock, vec![crossref_work(TITLE, "Wahlstrom", 2019)]).await;
        let s = subject(None);
        let evidence = run_with(&mock, &settings(), 50, &s).await;
        assert_eq!(verdict(&s, &evidence).status, Status::Verified);
        assert_eq!(mock.requests().len(), 1);
    }

    #[tokio::test]
    async fn a_doi_that_doi_org_does_not_know_is_flagged_even_when_the_services_have_nothing() {
        let mock = MockTransport::new();
        mock.register_fixture("api.crossref.org/works/10.1000%2Fabc", 404, String::new())
            .await;
        mock.register_fixture("works/https://doi.org/10.1000/abc", 404, String::new())
            .await;
        mock.register_fixture(
            "doi.org/api/handles/10.1000/abc",
            404,
            json!({"responseCode": 100}).to_string(),
        )
        .await;
        crossref_title(&mock, vec![]).await;
        pubmed_empty(&mock).await;
        openalex_empty(&mock).await;
        let s = subject(Some("10.1000/abc"));
        let evidence = run_with(&mock, &settings(), 50, &s).await;
        assert_eq!(evidence.doi_registered, Some(false));
        assert_eq!(verdict(&s, &evidence).status, Status::PossiblyHallucinated);
    }

    #[tokio::test]
    async fn only_the_identifier_or_the_title_and_surname_leave_the_computer() {
        let mock = MockTransport::new();
        crossref_title(&mock, vec![]).await;
        pubmed_empty(&mock).await;
        openalex_empty(&mock).await;
        let mut s = subject(None);
        s.record.authors.push(Person {
            family: Some("SecondAuthorSurname".into()),
            given: Some("Zed".into()),
            literal: None,
        });
        s.record.venue = Some("Private Venue Name".into());
        run_with(&mock, &settings(), 50, &s).await;
        for request in mock.requests() {
            let url = request.url.to_lowercase();
            assert!(!url.contains("secondauthor"), "{url}");
            assert!(!url.contains("private"), "{url}");
            assert!(!url.contains("mailto"), "{url}");
            assert!(!url.contains('@'), "{url}");
            assert!(url.contains("wahlstrom"), "{url}");
            assert!(request
                .headers
                .iter()
                .all(|(k, v)| !v.contains('@') && !k.eq_ignore_ascii_case("authorization")));
        }
    }

    #[tokio::test]
    async fn a_kept_answer_means_no_second_request() {
        use std::collections::HashMap;
        use std::sync::Mutex;
        struct Memory(Mutex<HashMap<String, String>>);
        impl AnswerCache for Memory {
            fn get(&self, p: &str, k: &str, key: &str) -> Option<String> {
                self.0
                    .lock()
                    .unwrap()
                    .get(&format!("{p}/{k}/{key}"))
                    .cloned()
            }
            fn put(&self, p: &str, k: &str, key: &str, body: &str) {
                self.0
                    .lock()
                    .unwrap()
                    .insert(format!("{p}/{k}/{key}"), body.to_string());
            }
        }
        let mock = MockTransport::new();
        crossref_doi(&mock, crossref_work(TITLE, "Wahlstrom", 2019)).await;
        let cache = Memory(Mutex::new(HashMap::new()));
        let allowance = SearchAllowance::new(50);
        let cfg = settings();
        let run = Run {
            transport: &mock,
            settings: &cfg,
            cache: &cache,
            allowance: &allowance,
        };
        let s = subject(Some("10.1000/abc"));
        gather(&run, &s).await;
        let again = gather(&run, &s).await;
        assert_eq!(mock.requests().len(), 1);
        assert!(again.asked[0].from_cache);
    }
}
