// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The rules that turn what the public services answered into a status and a reason.
//!
//! Pure: no network, no database. `pipeline.rs` asks the services and hands their answers here.
//! The rules are written in plain words in `docs/integrity.md`; this file is that text as code.
//!
//! A status is a flag with a reason, never a verdict. "Verified" means a record was found and the
//! compared details agree, nothing more. "Possibly hallucinated" is a flag that a reference may be
//! invented, and it is never given to a kind of source these services do not cover well.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::matching::{compare, normalize_doi, Comparison, Field, FieldDiff, Outcome, Record};
use super::thresholds::{TITLE_CANDIDATE_LOW, TITLE_CLEARLY_DIFFERENT, TITLE_MATCH_HIGH};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(rename = "VerificationStatus")]
pub enum Status {
    Verified,
    DetailsDiffer,
    NotFound,
    PossiblyHallucinated,
    CouldNotCheck,
}

impl Status {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Verified => "verified",
            Self::DetailsDiffer => "details_differ",
            Self::NotFound => "not_found",
            Self::PossiblyHallucinated => "possibly_hallucinated",
            Self::CouldNotCheck => "could_not_check",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        Some(match text {
            "verified" => Self::Verified,
            "details_differ" => Self::DetailsDiffer,
            "not_found" => Self::NotFound,
            "possibly_hallucinated" => Self::PossiblyHallucinated,
            "could_not_check" => Self::CouldNotCheck,
            _ => return None,
        })
    }

    /// A result the person may want to look at (everything but Verified).
    pub fn is_flag(self) -> bool {
        !matches!(self, Self::Verified)
    }
}

/// The services a check can ask.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(rename = "LookupService")]
pub enum Service {
    Crossref,
    OpenAlex,
    PubMed,
    Arxiv,
    /// The DOI handle service, asked only to learn whether a DOI is registered at all.
    DoiOrg,
}

impl Service {
    pub fn name(self) -> &'static str {
        match self {
            Self::Crossref => "Crossref",
            Self::OpenAlex => "OpenAlex",
            Self::PubMed => "PubMed",
            Self::Arxiv => "arXiv",
            Self::DoiOrg => "doi.org",
        }
    }

    /// The name used by the transport, the limits table and the Online lookups switches.
    pub fn provider(self) -> &'static str {
        match self {
            Self::Crossref => "crossref",
            Self::OpenAlex => "openalex",
            Self::PubMed => "pubmed",
            Self::Arxiv => "arxiv",
            Self::DoiOrg => "doi",
        }
    }
}

/// How a service was asked.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(rename = "AskedHow")]
pub enum How {
    /// By an identifier the reference has: a DOI, an arXiv id, a PMID.
    Identifier,
    /// By its title and first author's surname.
    Title,
}

/// What came back from one service.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(rename = "ServiceAnswer")]
pub enum Answer {
    /// The service replied (with or without a record).
    Answered,
    /// The person switched this service off in Settings, Online lookups.
    SwitchedOff,
    /// The computer could not reach the service.
    Offline,
    /// The service said it was asked too often or refused for the day.
    LimitReached,
    /// The service's day allowance is used up (OpenAlex).
    DailyLimit,
    /// The service replied with an error or with something unreadable.
    Failed,
    /// The service was not asked because a paid search was not allowed (the cap or the allowance).
    Skipped,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Asked {
    pub service: Service,
    pub how: How,
    pub answer: Answer,
    /// The records the service returned: at most one for an identifier, a few for a title.
    pub found: Vec<Record>,
    /// The answer was kept from an earlier lookup (at most seven days old), not asked afresh.
    #[serde(default)]
    pub from_cache: bool,
}

/// Everything the services said about one reference.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Evidence {
    pub asked: Vec<Asked>,
    /// Whether `doi.org` knows the DOI: `Some(false)` is "not registered", `None` is "not asked".
    pub doi_registered: Option<bool>,
}

/// How well the public services cover this kind of source.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Coverage {
    /// A journal article, a conference paper or a preprint in English.
    Covered,
    /// Books, theses, reports, standards, web pages, works with no venue, titles that are not in
    /// English, and anything with no title.
    Outside(&'static str),
}

impl Coverage {
    pub fn of(subject: &Record, language: Option<&str>) -> Self {
        if super::matching::fold(&subject.title).is_empty() {
            return Self::Outside("it has no title");
        }
        match subject.item_type.as_deref() {
            Some("journalArticle" | "conferencePaper" | "preprint") | None => {}
            Some("book" | "bookChapter") => return Self::Outside("books are often not listed"),
            Some("thesis") => return Self::Outside("theses are often not listed"),
            Some("report" | "standard") => return Self::Outside("reports are often not listed"),
            Some("webpage") => return Self::Outside("web pages are not listed"),
            Some(_) => return Self::Outside("this kind of source is often not listed"),
        }
        if language.is_some_and(|l| {
            let l = l.trim().to_lowercase();
            !l.is_empty() && !l.starts_with("en")
        }) || mostly_not_latin(&subject.title)
        {
            return Self::Outside("these services list works in English best");
        }
        let has_venue = subject
            .venue
            .as_deref()
            .is_some_and(|v| !v.trim().is_empty());
        if !has_venue && subject.item_type.as_deref() != Some("preprint") {
            return Self::Outside("it has no journal or conference named");
        }
        Self::Covered
    }
}

fn mostly_not_latin(title: &str) -> bool {
    let letters: Vec<char> = title.chars().filter(|c| c.is_alphabetic()).collect();
    if letters.is_empty() {
        return false;
    }
    let other = letters
        .iter()
        .filter(|c| !matches!(**c as u32, 0x41..=0x24F))
        .count();
    other * 100 / letters.len() >= 30
}

/// The result of checking one reference.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Verdict {
    pub status: Status,
    /// One plain sentence: why.
    pub summary: String,
    pub similarity: Option<f64>,
    /// The field-by-field comparison with the record found, when one was found.
    pub fields: Vec<FieldDiff>,
    /// The record found, when one was.
    pub found: Option<Record>,
    /// What every service answered.
    pub asked: Vec<Asked>,
    /// What could not be seen, in words. Shown under "Why".
    pub unseen: Vec<String>,
}

fn all_records(evidence: &Evidence, how: How) -> impl Iterator<Item = (&Asked, &Record)> {
    evidence
        .asked
        .iter()
        .filter(move |a| a.how == how && a.answer == Answer::Answered)
        .flat_map(|a| a.found.iter().map(move |r| (a, r)))
}

/// A candidate found by title counts as "the record" when its title is close and its authors agree
/// (or the reference has none to disagree with).
fn qualifies(c: &Comparison) -> bool {
    if c.title_similarity >= TITLE_MATCH_HIGH {
        return c.first_author_agrees != Some(false);
    }
    c.title_similarity >= TITLE_CANDIDATE_LOW
        && c.first_author_agrees == Some(true)
        && c.field(Field::Year)
            .is_none_or(|y| y.outcome != Outcome::Different)
}

/// "the title differs", but "the authors differ" and "the title and year differ".
fn differing_verb(fields: &[&FieldDiff]) -> &'static str {
    match fields {
        [one] if !matches!(one.field, Field::Authors | Field::Pages) => "differs",
        _ => "differ",
    }
}

fn differing_names(fields: &[&FieldDiff]) -> String {
    let names: Vec<&str> = fields
        .iter()
        .map(|f| match f.field {
            Field::Title => "title",
            Field::Authors => "authors",
            Field::Year => "year",
            Field::Venue => "journal or conference",
            Field::Volume => "volume",
            Field::Issue => "issue",
            Field::Pages => "pages",
            Field::Doi => "DOI",
            Field::ItemType => "type",
        })
        .collect();
    match names.as_slice() {
        [] => String::new(),
        [one] => (*one).to_string(),
        [first @ .., last] => format!("{} and {}", first.join(", "), last),
    }
}

fn service_list(names: &[&str]) -> String {
    match names {
        [] => "no service".to_string(),
        [one] => (*one).to_string(),
        [first @ .., last] => format!("{} and {}", first.join(", "), last),
    }
}

/// Decides the status from the evidence.
pub fn decide(subject: &Record, language: Option<&str>, evidence: &Evidence) -> Verdict {
    let coverage = Coverage::of(subject, language);
    let mut unseen: Vec<String> = Vec::new();
    if let Coverage::Outside(why) = coverage {
        unseen.push(format!(
            "These services often do not list this kind of source ({why}). Check it by hand."
        ));
    }

    // A record found by an identifier, if any service gave one.
    let by_id: Option<(&Asked, &Record)> = all_records(evidence, How::Identifier).next();
    // The best record found by title that qualifies.
    let mut best_title: Option<(&Asked, &Record, Comparison)> = None;
    for (asked, record) in all_records(evidence, How::Title) {
        let c = compare(subject, record);
        if qualifies(&c)
            && best_title
                .as_ref()
                .is_none_or(|(_, _, b)| c.overall > b.overall)
        {
            best_title = Some((asked, record, c));
        }
    }
    // The nearest candidate of any kind, for the "closest was" note.
    let nearest = all_records(evidence, How::Title)
        .map(|(a, r)| (a, r, compare(subject, r).title_similarity))
        .max_by(|x, y| x.2.total_cmp(&y.2));

    let mut doi_belongs_elsewhere = false;
    let found: Option<(&Asked, &Record, Comparison)> = match by_id {
        Some((asked, record)) => {
            let c = compare(subject, record);
            if c.title_similarity < TITLE_CLEARLY_DIFFERENT {
                // The identifier belongs to some other work.
                doi_belongs_elsewhere = true;
                best_title
            } else {
                Some((asked, record, c))
            }
        }
        None => best_title,
    };

    if let Some((asked, record, comparison)) = found {
        let differing = comparison.differing();
        let who = asked.service.name();
        let (status, summary) = if differing.is_empty() {
            (
                Status::Verified,
                format!(
                    "Found at {who}. The title, authors and the other details that both sides have agree."
                ),
            )
        } else {
            let names = differing_names(&differing);
            let verb = differing_verb(&differing);
            let how = if asked.how == How::Identifier {
                "the record for its identifier"
            } else {
                "a record that matches its title and first author"
            };
            let extra = if doi_belongs_elsewhere {
                " The DOI you gave belongs to a different work."
            } else {
                ""
            };
            (
                Status::DetailsDiffer,
                format!("{who} has {how}, but the {names} {verb} from yours.{extra}"),
            )
        };
        unseen.extend(unseen_notes(&comparison));
        return Verdict {
            status,
            summary,
            similarity: Some(comparison.title_similarity),
            fields: comparison.fields,
            found: Some(record.clone()),
            asked: evidence.asked.clone(),
            unseen,
        };
    }

    // Nothing was found. First: did every service that applies answer?
    let problems: Vec<(&Asked, &'static str)> = evidence
        .asked
        .iter()
        .filter_map(|a| match a.answer {
            Answer::Answered => None,
            Answer::SwitchedOff => Some((a, "is switched off in Settings, Online lookups")),
            Answer::Offline => Some((a, "could not be reached (are you offline?)")),
            Answer::LimitReached => Some((a, "said it was asked too often")),
            Answer::DailyLimit => Some((
                a,
                "has used up today's free allowance (it resets at midnight UTC)",
            )),
            Answer::Failed => Some((a, "gave an answer Notebarn could not read")),
            Answer::Skipped => None,
        })
        .collect();
    let answered: Vec<&'static str> = {
        let mut names: Vec<&'static str> = evidence
            .asked
            .iter()
            .filter(|a| a.answer == Answer::Answered)
            .map(|a| a.service.name())
            .collect();
        names.sort_unstable();
        names.dedup();
        names
    };
    let applicable_count = {
        let mut services: Vec<Service> = evidence
            .asked
            .iter()
            .filter(|a| a.answer != Answer::Skipped && a.service != Service::DoiOrg)
            .map(|a| a.service)
            .collect();
        services.sort_by_key(|s| s.provider());
        services.dedup();
        services.len()
    };
    let required = if applicable_count <= 1 { 1 } else { 2 };

    let skipped: Vec<&'static str> = evidence
        .asked
        .iter()
        .filter(|a| a.answer == Answer::Skipped)
        .map(|a| a.service.name())
        .collect();
    for name in &skipped {
        unseen.push(format!(
            "{name} was not asked: a paid search was not allowed for this run."
        ));
    }

    if !problems.is_empty() || answered.len() < required {
        let mut parts: Vec<String> = problems
            .iter()
            .map(|(a, why)| format!("{} {why}", a.service.name()))
            .collect();
        if problems.is_empty() {
            parts.push(format!(
                "Only {} answered, and at least {required} must",
                service_list(&answered)
            ));
        }
        let summary = format!(
            "Could not check this reference: {}. Nothing is concluded about the reference.",
            parts.join("; ")
        );
        unseen.push(
            "Not finding a record is only meaningful when every service that applies answered."
                .into(),
        );
        return Verdict {
            status: Status::CouldNotCheck,
            summary,
            similarity: None,
            fields: Vec::new(),
            found: None,
            asked: evidence.asked.clone(),
            unseen,
        };
    }

    // Every service that applies answered, and none had a matching record.
    let near = nearest
        .as_ref()
        .filter(|(_, _, s)| *s >= TITLE_CANDIDATE_LOW);
    let has_doi = subject
        .doi
        .as_deref()
        .is_some_and(|d| !normalize_doi(d).is_empty());
    let in_coverage = coverage == Coverage::Covered;
    let article_like = matches!(
        subject.item_type.as_deref(),
        Some("journalArticle" | "conferencePaper") | None
    ) && subject
        .venue
        .as_deref()
        .is_some_and(|v| !v.trim().is_empty())
        && subject.year.is_some();

    let doi_not_registered = has_doi && evidence.doi_registered == Some(false);
    let doi_registered = has_doi && evidence.doi_registered == Some(true);
    let doi_elsewhere = has_doi && doi_belongs_elsewhere;
    let nothing_near = near.is_none();

    // A DOI that exists makes an invented reference unlikely, even if the services have no
    // record of the work: that is a gap in their coverage.
    let hallucinated = in_coverage
        && (doi_not_registered
            || doi_elsewhere
            || (nothing_near && article_like && !doi_registered));

    let services = service_list(&answered);
    if hallucinated {
        let reason = if doi_not_registered {
            "the DOI you gave is not registered at doi.org, and no record matches the title"
        } else if doi_elsewhere {
            "the DOI you gave belongs to a work with a clearly different title, and no record matches your title"
        } else {
            "nothing near this title was found, though it names a journal or conference and a year"
        };
        return Verdict {
            status: Status::PossiblyHallucinated,
            summary: format!(
                "Possibly hallucinated: {services} answered and {reason}. This is a flag, not a verdict: check the source by hand."
            ),
            similarity: nearest.map(|(_, _, s)| s),
            fields: Vec::new(),
            found: None,
            asked: evidence.asked.clone(),
            unseen,
        };
    }

    let mut summary = format!("No matching record at {services}.");
    if let Some((asked, record, s)) = near {
        summary.push_str(&format!(
            " The closest was a different work at {} (title {:.0} % alike): {}.",
            asked.service.name(),
            s * 100.0,
            crate::ai::safety::plain_text(&record.title, 120)
        ));
    }
    if let Coverage::Outside(_) = coverage {
        summary
            .push_str(" These services often do not list this kind of source. Check it by hand.");
    } else if doi_elsewhere {
        summary.push_str(" The DOI belongs to another work.");
    } else if doi_registered {
        summary.push_str(
            " The DOI is registered at doi.org, but these services have no record of it, so its details could not be compared.",
        );
    }
    Verdict {
        status: Status::NotFound,
        summary,
        similarity: nearest.map(|(_, _, s)| s),
        fields: Vec::new(),
        found: None,
        asked: evidence.asked.clone(),
        unseen,
    }
}

/// What the comparison could not see: fields one side lacks.
fn unseen_notes(c: &Comparison) -> Vec<String> {
    let mut notes = Vec::new();
    let missing: Vec<&str> = c
        .fields
        .iter()
        .filter(|f| f.outcome == Outcome::NotCompared && f.field.counts())
        .filter_map(|f| match f.field {
            Field::Authors => Some("authors"),
            Field::Year => Some("year"),
            Field::Venue => Some("journal or conference"),
            Field::Volume => Some("volume"),
            Field::Issue => Some("issue"),
            Field::Pages => Some("pages"),
            Field::Doi => Some("DOI"),
            _ => None,
        })
        .collect();
    if !missing.is_empty() {
        notes.push(format!(
            "Not compared, because one side has no value: {}.",
            missing.join(", ")
        ));
    }
    notes
}

#[cfg(test)]
mod tests {
    use super::super::matching::Person;
    use super::*;

    fn person(family: &str) -> Person {
        Person {
            family: Some(family.into()),
            given: Some("A".into()),
            literal: None,
        }
    }

    fn article() -> Record {
        Record {
            title: "Effects of school start time on adolescent sleep duration".into(),
            authors: vec![person("Wahlstrom")],
            year: Some(2019),
            venue: Some("Journal of Sleep Research".into()),
            doi: Some("10.1000/abc".into()),
            item_type: Some("journalArticle".into()),
            ..Record::default()
        }
    }

    fn answered(service: Service, how: How, found: Vec<Record>) -> Asked {
        Asked {
            service,
            how,
            answer: Answer::Answered,
            found,
            from_cache: false,
        }
    }

    fn failed(service: Service, how: How, answer: Answer) -> Asked {
        Asked {
            service,
            how,
            answer,
            found: Vec::new(),
            from_cache: false,
        }
    }

    fn evidence(asked: Vec<Asked>) -> Evidence {
        Evidence {
            asked,
            doi_registered: None,
        }
    }

    #[test]
    fn a_record_that_agrees_is_verified() {
        let r = article();
        let v = decide(
            &r,
            None,
            &evidence(vec![answered(
                Service::Crossref,
                How::Identifier,
                vec![r.clone()],
            )]),
        );
        assert_eq!(v.status, Status::Verified);
        assert!(v.summary.contains("Crossref"));
        assert!(v.found.is_some());
    }

    #[test]
    fn a_record_with_a_changed_year_makes_the_details_differ_and_names_the_field() {
        let truth = article();
        let mut mine = truth.clone();
        mine.year = Some(2014);
        let v = decide(
            &mine,
            None,
            &evidence(vec![answered(
                Service::Crossref,
                How::Identifier,
                vec![truth],
            )]),
        );
        assert_eq!(v.status, Status::DetailsDiffer);
        assert!(v.summary.contains("year"), "{}", v.summary);
        assert!(v
            .fields
            .iter()
            .any(|f| f.field == Field::Year && f.outcome == Outcome::Different));
    }

    #[test]
    fn the_reason_agrees_with_what_differs() {
        let summary = |change: fn(&mut Record)| {
            let truth = article();
            let mut mine = truth.clone();
            change(&mut mine);
            let asked = answered(Service::Crossref, How::Identifier, vec![truth]);
            decide(&mine, None, &evidence(vec![asked])).summary
        };
        let year = summary(|r| r.year = Some(2014));
        assert!(year.contains("but the year differs from yours."), "{year}");
        let authors = summary(|r| r.authors = vec![person("Nobody")]);
        assert!(
            authors.contains("but the authors differ from yours."),
            "{authors}"
        );
        let both = summary(|r| {
            r.year = Some(2014);
            r.authors = vec![person("Nobody")];
        });
        assert!(both.contains("year differ from yours."), "{both}");
    }

    #[test]
    fn a_record_found_by_title_with_the_same_first_author_is_found() {
        let truth = article();
        let mut mine = truth.clone();
        mine.doi = None;
        let v = decide(
            &mine,
            None,
            &evidence(vec![
                answered(Service::Crossref, How::Title, vec![truth]),
                answered(Service::PubMed, How::Title, vec![]),
            ]),
        );
        assert_eq!(v.status, Status::Verified);
    }

    #[test]
    fn a_title_candidate_by_a_different_first_author_is_not_the_record() {
        let truth = article();
        let mut other = truth.clone();
        other.authors = vec![person("Nobody")];
        let mut mine = truth;
        mine.doi = None;
        let v = decide(
            &mine,
            None,
            &evidence(vec![
                answered(Service::Crossref, How::Title, vec![other]),
                answered(Service::PubMed, How::Title, vec![]),
            ]),
        );
        assert_ne!(v.status, Status::Verified);
    }

    #[test]
    fn nothing_found_by_two_services_for_an_article_is_possibly_hallucinated() {
        let mut mine = article();
        mine.doi = None;
        let v = decide(
            &mine,
            None,
            &evidence(vec![
                answered(Service::Crossref, How::Title, vec![]),
                answered(Service::PubMed, How::Title, vec![]),
            ]),
        );
        assert_eq!(v.status, Status::PossiblyHallucinated);
        assert!(v.summary.contains("flag, not a verdict"));
    }

    #[test]
    fn a_doi_that_is_not_registered_is_possibly_hallucinated() {
        let mine = article();
        let mut e = evidence(vec![
            answered(Service::Crossref, How::Identifier, vec![]),
            answered(Service::OpenAlex, How::Identifier, vec![]),
            answered(Service::Crossref, How::Title, vec![]),
        ]);
        e.doi_registered = Some(false);
        let v = decide(&mine, None, &e);
        assert_eq!(v.status, Status::PossiblyHallucinated);
        assert!(v.summary.contains("not registered"));
    }

    #[test]
    fn a_doi_that_belongs_to_a_different_work_is_flagged() {
        let mine = article();
        let mut elsewhere = article();
        elsewhere.title = "Quantum error correction with surface codes".into();
        elsewhere.authors = vec![person("Fowler")];
        let v = decide(
            &mine,
            None,
            &evidence(vec![
                answered(Service::Crossref, How::Identifier, vec![elsewhere]),
                answered(Service::Crossref, How::Title, vec![]),
                answered(Service::PubMed, How::Title, vec![]),
            ]),
        );
        assert_eq!(v.status, Status::PossiblyHallucinated);
        assert!(v.summary.contains("different title"));
    }

    #[test]
    fn a_wrong_doi_with_a_title_match_is_details_differ_not_hallucinated() {
        let truth = {
            let mut t = article();
            t.doi = Some("10.1000/real".into());
            t
        };
        let mut mine = article();
        mine.doi = Some("10.9999/wrong".into());
        let mut elsewhere = article();
        elsewhere.title = "Quantum error correction with surface codes".into();
        elsewhere.authors = vec![person("Fowler")];
        let v = decide(
            &mine,
            None,
            &evidence(vec![
                answered(Service::Crossref, How::Identifier, vec![elsewhere]),
                answered(Service::Crossref, How::Title, vec![truth]),
            ]),
        );
        assert_eq!(v.status, Status::DetailsDiffer);
        assert!(v.summary.contains("DOI"));
    }

    #[test]
    fn a_book_a_thesis_a_report_and_a_web_page_are_never_possibly_hallucinated() {
        for kind in [
            "book",
            "bookChapter",
            "thesis",
            "report",
            "standard",
            "webpage",
            "dataset",
        ] {
            let mut mine = article();
            mine.item_type = Some(kind.into());
            mine.doi = None;
            let v = decide(
                &mine,
                None,
                &evidence(vec![
                    answered(Service::Crossref, How::Title, vec![]),
                    answered(Service::PubMed, How::Title, vec![]),
                ]),
            );
            assert_eq!(v.status, Status::NotFound, "{kind}");
            assert!(v.summary.contains("Check it by hand"), "{kind}");
        }
    }

    #[test]
    fn a_non_english_title_or_a_work_with_no_venue_is_never_possibly_hallucinated() {
        let none = vec![
            answered(Service::Crossref, How::Title, vec![]),
            answered(Service::PubMed, How::Title, vec![]),
        ];
        let mut cjk = article();
        cjk.title = "睡眠与记忆的研究进展".into();
        cjk.doi = None;
        assert_eq!(
            decide(&cjk, None, &evidence(none.clone())).status,
            Status::NotFound
        );

        let mut french = article();
        french.doi = None;
        assert_eq!(
            decide(&french, Some("fr"), &evidence(none.clone())).status,
            Status::NotFound
        );

        let mut no_venue = article();
        no_venue.venue = None;
        no_venue.doi = None;
        assert_eq!(
            decide(&no_venue, None, &evidence(none.clone())).status,
            Status::NotFound
        );

        let mut untitled = article();
        untitled.title = "  ".into();
        assert_eq!(
            decide(&untitled, None, &evidence(none)).status,
            Status::NotFound
        );
    }

    #[test]
    fn a_service_that_is_off_offline_or_limited_never_gives_not_found() {
        let mut mine = article();
        mine.doi = None;
        for bad in [
            Answer::SwitchedOff,
            Answer::Offline,
            Answer::LimitReached,
            Answer::DailyLimit,
            Answer::Failed,
        ] {
            let v = decide(
                &mine,
                None,
                &evidence(vec![
                    answered(Service::Crossref, How::Title, vec![]),
                    failed(Service::PubMed, How::Title, bad),
                ]),
            );
            assert_eq!(v.status, Status::CouldNotCheck, "{bad:?}");
            assert!(v.summary.contains("Could not check"), "{bad:?}");
            assert!(v.summary.contains("PubMed"), "{bad:?}");
        }
    }

    #[test]
    fn one_service_answering_alone_is_not_enough_for_not_found() {
        let mut mine = article();
        mine.doi = None;
        let v = decide(
            &mine,
            None,
            &evidence(vec![answered(Service::Crossref, How::Title, vec![])]),
        );
        // Only one service applies, so one answer is enough.
        assert_ne!(v.status, Status::CouldNotCheck);
        let v = decide(
            &mine,
            None,
            &evidence(vec![
                answered(Service::Crossref, How::Title, vec![]),
                failed(Service::OpenAlex, How::Title, Answer::Skipped),
                failed(Service::PubMed, How::Title, Answer::Offline),
            ]),
        );
        assert_eq!(v.status, Status::CouldNotCheck);
    }

    #[test]
    fn a_record_that_is_found_beats_a_service_that_failed() {
        let r = article();
        let v = decide(
            &r,
            None,
            &evidence(vec![
                answered(Service::Crossref, How::Identifier, vec![r.clone()]),
                failed(Service::OpenAlex, How::Identifier, Answer::Offline),
            ]),
        );
        assert_eq!(v.status, Status::Verified);
    }

    #[test]
    fn a_doi_that_exists_but_has_no_record_is_not_found_and_not_hallucinated() {
        let mine = article();
        let mut e = evidence(vec![
            answered(Service::Crossref, How::Identifier, vec![]),
            answered(Service::OpenAlex, How::Identifier, vec![]),
            answered(Service::Crossref, How::Title, vec![]),
        ]);
        e.doi_registered = Some(true);
        let v = decide(&mine, None, &e);
        // The title is not near anything, but the DOI is registered: the reference may be real.
        assert_eq!(v.status, Status::NotFound);
        assert!(v.summary.contains("registered at doi.org"));
    }

    #[test]
    fn the_closest_different_work_is_named_so_the_person_can_judge() {
        let mut mine = article();
        mine.doi = None;
        let mut near = article();
        near.title =
            "Effects of school start times on adolescent sleep duration and mood in girls".into();
        near.authors = vec![person("Someoneelse")];
        let v = decide(
            &mine,
            None,
            &evidence(vec![
                answered(Service::Crossref, How::Title, vec![near]),
                answered(Service::PubMed, How::Title, vec![]),
            ]),
        );
        assert_eq!(v.status, Status::NotFound);
        assert!(
            v.summary.contains("The closest was a different work"),
            "{}",
            v.summary
        );
    }

    #[test]
    fn every_status_round_trips_through_its_text() {
        for s in [
            Status::Verified,
            Status::DetailsDiffer,
            Status::NotFound,
            Status::PossiblyHallucinated,
            Status::CouldNotCheck,
        ] {
            assert_eq!(Status::parse(s.as_str()), Some(s));
        }
        assert!(Status::parse("fake").is_none());
        assert!(!Status::Verified.is_flag());
        assert!(Status::NotFound.is_flag());
    }

    #[test]
    fn every_verdict_has_a_reason() {
        let mut mine = article();
        mine.doi = None;
        let cases = [
            evidence(vec![answered(
                Service::Crossref,
                How::Identifier,
                vec![article()],
            )]),
            evidence(vec![
                answered(Service::Crossref, How::Title, vec![]),
                answered(Service::PubMed, How::Title, vec![]),
            ]),
            evidence(vec![failed(Service::Crossref, How::Title, Answer::Offline)]),
        ];
        for e in cases {
            let v = decide(&mine, None, &e);
            assert!(v.summary.len() > 20, "{v:?}");
        }
    }
}
