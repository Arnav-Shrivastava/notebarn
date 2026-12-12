// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The small labelled evaluation of the checks that ship: reference verification, retraction
//! flags and source notes. The set, the recorded responses and the floors live in `tests/eval/`
//! at the top of the repository; `tests/eval/README.md` says how to run it and how to add cases.
//!
//! Run it with `pnpm eval`. It uses recorded responses and never touches the network. To record
//! the responses for new rows, run it with `EVAL_RECORD=1` (refused when `CI` is set).
//!
//! The figures are printed with a Wilson 95 % interval and the count behind each. A floor in
//! `tests/eval/thresholds.json` that is missed fails the test and names the figure.

use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

use notebarn_lib::integrity::matching::{normalize_doi, Person, Record};
use notebarn_lib::integrity::pipeline::{gather, NoCache, Run, SearchAllowance};
use notebarn_lib::integrity::source_hints::{issn, lists, preprint};
use notebarn_lib::integrity::subject::Subject;
use notebarn_lib::integrity::verify::{decide, Status};
use notebarn_lib::resolvers::transport::{
    HttpResponse, ReqwestTransport, Transport, TransportError,
};
use notebarn_lib::resolvers::types::ResolverSettings;
use notebarn_lib::retraction::list_file::{build, ListReader, Source};
use serde::{Deserialize, Serialize};

fn eval_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../tests/eval")
}

fn read<T: for<'de> Deserialize<'de>>(name: &str) -> T {
    let path = eval_dir().join(name);
    let text = fs::read_to_string(&path).unwrap_or_else(|e| panic!("cannot read {path:?}: {e}"));
    serde_json::from_str(&text).unwrap_or_else(|e| panic!("cannot parse {path:?}: {e}"))
}

// ---------------------------------------------------------------------------------------------
// Numbers: a count out of a total, with its Wilson 95 % interval.
// ---------------------------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Ratio {
    k: usize,
    n: usize,
}

impl Ratio {
    fn new(k: usize, n: usize) -> Self {
        Self { k, n }
    }

    fn point(self) -> f64 {
        if self.n == 0 {
            0.0
        } else {
            self.k as f64 / self.n as f64
        }
    }

    /// The Wilson score interval for a proportion at 95 % (z = 1.96).
    fn wilson(self) -> (f64, f64) {
        if self.n == 0 {
            return (0.0, 1.0);
        }
        let z = 1.96_f64;
        let n = self.n as f64;
        let p = self.point();
        let denom = 1.0 + z * z / n;
        let centre = (p + z * z / (2.0 * n)) / denom;
        let half = z * (p * (1.0 - p) / n + z * z / (4.0 * n * n)).sqrt() / denom;
        ((centre - half).max(0.0), (centre + half).min(1.0))
    }

    fn show(self) -> String {
        let (low, high) = self.wilson();
        format!(
            "{:.2} ({:.2} to {:.2}), {} of {}",
            self.point(),
            low,
            high,
            self.k,
            self.n
        )
    }
}

/// One line of the report: what was measured, the floor, and whether it was met.
struct Line {
    name: &'static str,
    ratio: Ratio,
    floor: String,
    met: bool,
}

#[derive(Default)]
struct Report {
    lines: Vec<Line>,
}

impl Report {
    fn at_least(&mut self, name: &'static str, ratio: Ratio, floor: f64) {
        self.lines.push(Line {
            name,
            ratio,
            floor: format!(">= {floor:.2}"),
            met: ratio.n > 0 && ratio.point() + 1e-9 >= floor,
        });
    }

    fn at_most(&mut self, name: &'static str, ratio: Ratio, ceiling: f64) {
        self.lines.push(Line {
            name,
            ratio,
            floor: format!("<= {ceiling:.2}"),
            met: ratio.point() <= ceiling + 1e-9,
        });
    }

    fn print(&self, title: &str) {
        eprintln!("\n=== {title} ===");
        for line in &self.lines {
            eprintln!(
                "{} {:<52} {:<34} floor {}",
                if line.met { "ok  " } else { "MISS" },
                line.name,
                line.ratio.show(),
                line.floor
            );
        }
    }

    fn missed(&self) -> Vec<String> {
        self.lines
            .iter()
            .filter(|l| !l.met)
            .map(|l| format!("{}: {} (floor {})", l.name, l.ratio.show(), l.floor))
            .collect()
    }

    fn assert_met(&self, title: &str) {
        let missed = self.missed();
        assert!(
            missed.is_empty(),
            "{title}: {} figure(s) below the documented floor:\n  {}",
            missed.len(),
            missed.join("\n  ")
        );
    }
}

// ---------------------------------------------------------------------------------------------
// The floors.
// ---------------------------------------------------------------------------------------------

#[derive(Deserialize)]
struct Floors {
    minimum_rows: BTreeMap<String, usize>,
    reference_check: BTreeMap<String, f64>,
    retraction_flags: BTreeMap<String, f64>,
    source_hints: BTreeMap<String, f64>,
}

fn floor(map: &BTreeMap<String, f64>, key: &str) -> f64 {
    *map.get(key)
        .unwrap_or_else(|| panic!("thresholds.json has no {key}"))
}

// ---------------------------------------------------------------------------------------------
// Recorded responses.
// ---------------------------------------------------------------------------------------------

#[derive(Serialize, Deserialize, Clone)]
struct Entry {
    status: u16,
    body: String,
}

/// Keys that are left out of a recorded body: they are large, are not read by the checks, and
/// (for abstracts and reference lists) are text this repository does not need to hold.
const DROPPED_KEYS: &[&str] = &[
    "reference",
    "abstract",
    "abstract_inverted_index",
    "link",
    "license",
    "funder",
    "assertion",
    "affiliation",
    "raw_affiliation_string",
    "raw_affiliation_strings",
    "institutions",
    "referenced_works",
    "related_works",
    "counts_by_year",
    "concepts",
    "topics",
    "primary_topic",
    "keywords",
    "mesh",
    "grants",
    "sustainable_development_goals",
    "cited_by_api_url",
    "resource",
    "indexed",
    "deposited",
];

fn strip(value: &mut serde_json::Value) {
    match value {
        serde_json::Value::Object(map) => {
            for key in DROPPED_KEYS {
                map.remove(*key);
            }
            map.values_mut().for_each(strip);
        }
        serde_json::Value::Array(items) => items.iter_mut().for_each(strip),
        _ => {}
    }
}

/// Replaces anything written like an email address. Affiliation lines in some answers end with
/// the author's address; this repository keeps none.
fn scrub_emails(text: &str) -> String {
    let is_local = |c: char| c.is_ascii_alphanumeric() || "._%+-".contains(c);
    let is_domain = |c: char| c.is_ascii_alphanumeric() || ".-".contains(c);
    let chars: Vec<char> = text.chars().collect();
    let mut out = String::with_capacity(text.len());
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '@' {
            let mut start = out.len();
            while start > 0 && out[..start].chars().next_back().is_some_and(is_local) {
                start -= out[..start].chars().next_back().unwrap().len_utf8();
            }
            let mut end = i + 1;
            while end < chars.len() && is_domain(chars[end]) {
                end += 1;
            }
            let domain: String = chars[i + 1..end].iter().collect();
            if start < out.len() && domain.contains('.') {
                out.truncate(start);
                out.push_str("removed@example.invalid");
                i = end;
                continue;
            }
        }
        out.push(chars[i]);
        i += 1;
    }
    out
}

/// Cuts a response down to what the checks read. A JSON body loses the keys above; an arXiv
/// (Atom) body loses its summary text. Email addresses are removed from every body.
fn trim_body(body: &str) -> String {
    scrub_emails(&trim_markup(body))
}

fn trim_markup(body: &str) -> String {
    if let Ok(mut json) = serde_json::from_str::<serde_json::Value>(body) {
        strip(&mut json);
        return serde_json::to_string(&json).unwrap_or_else(|_| body.to_string());
    }
    let mut out = String::new();
    let mut rest = body;
    while let Some(start) = rest.find("<summary") {
        let Some(open_end) = rest[start..].find('>') else {
            break;
        };
        let content_start = start + open_end + 1;
        let Some(end) = rest[content_start..].find("</summary>") else {
            break;
        };
        out.push_str(&rest[..content_start]);
        rest = &rest[content_start + end..];
    }
    out.push_str(rest);
    out
}

/// Answers from a file, or (when recording) from the live services, and writes down each answer.
struct Cassette {
    entries: Mutex<BTreeMap<String, Entry>>,
    live: Option<ReqwestTransport>,
    missing: Mutex<Vec<String>>,
    failed: Mutex<Vec<String>>,
    requests: Mutex<BTreeMap<&'static str, usize>>,
}

fn cassette_path() -> PathBuf {
    eval_dir().join("cassettes/responses.json")
}

impl Cassette {
    fn open(record: bool) -> Self {
        let entries: BTreeMap<String, Entry> = fs::read_to_string(cassette_path())
            .ok()
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or_default();
        Self {
            entries: Mutex::new(entries),
            live: record.then(|| ReqwestTransport::new("", 30)),
            missing: Mutex::new(Vec::new()),
            failed: Mutex::new(Vec::new()),
            requests: Mutex::new(BTreeMap::new()),
        }
    }

    fn save(&self) {
        let entries = self.entries.lock().unwrap();
        fs::create_dir_all(cassette_path().parent().unwrap()).unwrap();
        fs::write(
            cassette_path(),
            serde_json::to_string_pretty(&*entries).unwrap() + "\n",
        )
        .unwrap();
    }
}

fn replay(entry: &Entry) -> Result<HttpResponse, TransportError> {
    match entry.status {
        404 => Err(TransportError::NotFound),
        status if status >= 400 => Err(TransportError::ServerError {
            status,
            body: entry.body.clone(),
        }),
        status => Ok(HttpResponse {
            status,
            body: entry.body.clone(),
            ..HttpResponse::default()
        }),
    }
}

#[async_trait::async_trait]
impl Transport for Cassette {
    async fn fetch(
        &self,
        provider: &'static str,
        url: &str,
        headers: &[(&str, &str)],
    ) -> Result<HttpResponse, TransportError> {
        *self.requests.lock().unwrap().entry(provider).or_default() += 1;
        let known = self.entries.lock().unwrap().get(url).cloned();
        if let Some(entry) = known {
            return replay(&entry);
        }
        let Some(live) = &self.live else {
            self.missing.lock().unwrap().push(url.to_string());
            return Err(TransportError::Network("no recording".into()));
        };
        let entry = match live.fetch(provider, url, headers).await {
            Ok(r) => Entry {
                status: r.status,
                body: trim_body(&r.body),
            },
            Err(TransportError::NotFound) => Entry {
                status: 404,
                body: String::new(),
            },
            Err(TransportError::ServerError { status, body }) => Entry {
                status,
                body: trim_body(&body),
            },
            Err(other) => {
                self.failed.lock().unwrap().push(format!("{url}: {other}"));
                return Err(other);
            }
        };
        self.entries
            .lock()
            .unwrap()
            .insert(url.to_string(), entry.clone());
        replay(&entry)
    }
}

// ---------------------------------------------------------------------------------------------
// Reference verification.
// ---------------------------------------------------------------------------------------------

#[derive(Deserialize)]
struct Citations {
    rows: Vec<CitationRow>,
}

#[derive(Deserialize)]
struct CitationRow {
    id: String,
    label: String,
    alteration: String,
    coverage: String,
    labelled_by: String,
    fields: Fields,
}

#[derive(Deserialize)]
struct Fields {
    item_type: String,
    title: String,
    authors: Vec<AuthorFields>,
    year: Option<i32>,
    venue: Option<String>,
    volume: Option<String>,
    issue: Option<String>,
    pages: Option<String>,
    doi: Option<String>,
    arxiv_id: Option<String>,
    pmid: Option<String>,
    language: Option<String>,
}

#[derive(Deserialize)]
struct AuthorFields {
    family: Option<String>,
    given: Option<String>,
    literal: Option<String>,
}

fn subject_of(row: &CitationRow) -> Subject {
    let f = &row.fields;
    Subject {
        reference_id: row.id.clone(),
        workspace_id: "evaluation".into(),
        record: Record {
            title: f.title.clone(),
            authors: f
                .authors
                .iter()
                .map(|a| Person {
                    family: a.family.clone(),
                    given: a.given.clone(),
                    literal: a.literal.clone(),
                })
                .collect(),
            year: f.year,
            venue: f.venue.clone(),
            volume: f.volume.clone(),
            issue: f.issue.clone(),
            pages: f.pages.clone(),
            doi: f.doi.clone(),
            arxiv_id: f.arxiv_id.clone(),
            pmid: f.pmid.clone(),
            item_type: Some(f.item_type.clone()),
            ..Record::default()
        },
        language: f.language.clone(),
    }
}

struct Checked {
    id: String,
    label: String,
    alteration: String,
    in_coverage: bool,
    status: Status,
    summary: String,
}

/// A flag means the reference differs from what the services hold, or they hold nothing like it.
fn is_flagged(status: Status) -> bool {
    matches!(
        status,
        Status::DetailsDiffer | Status::NotFound | Status::PossiblyHallucinated
    )
}

/// The most paid OpenAlex searches the whole evaluation makes. Recording stays inside the free
/// daily allowance this way; the same number is used when replaying, so the rows see the same
/// answers every time.
const SEARCH_ALLOWANCE: usize = 60;

async fn check_all(transport: &Cassette, rows: &[CitationRow]) -> Vec<Checked> {
    let settings = ResolverSettings::default();
    let allowance = SearchAllowance::new(SEARCH_ALLOWANCE);
    let run = Run {
        transport,
        settings: &settings,
        cache: &NoCache,
        allowance: &allowance,
    };
    let mut out = Vec::new();
    for row in rows {
        let subject = subject_of(row);
        let evidence = gather(&run, &subject).await;
        let verdict = decide(&subject.record, subject.language.as_deref(), &evidence);
        out.push(Checked {
            id: row.id.clone(),
            label: row.label.clone(),
            alteration: row.alteration.clone(),
            in_coverage: row.coverage == "in",
            status: verdict.status,
            summary: verdict.summary,
        });
    }
    out
}

fn recording() -> bool {
    let wanted = std::env::var("EVAL_RECORD").as_deref() == Ok("1");
    assert!(
        !(wanted && std::env::var("CI").is_ok()),
        "EVAL_RECORD=1 is refused in CI: recording contacts the public services"
    );
    wanted
}

#[tokio::test(flavor = "multi_thread")]
async fn reference_check_meets_the_floors() {
    let floors: Floors = read("thresholds.json");
    let set: Citations = read("citations.json");
    let record = recording();
    let transport = Cassette::open(record);
    if record {
        eprintln!(
            "recording: {} rows; the public services are asked one at a time within their limits",
            set.rows.len()
        );
    }
    let checked = check_all(&transport, &set.rows).await;
    if record {
        transport.save();
        let failed = transport.failed.lock().unwrap();
        assert!(
            failed.is_empty(),
            "some requests could not be recorded (try again later):\n  {}",
            failed.join("\n  ")
        );
    }
    let missing = transport.missing.lock().unwrap();
    assert!(
        missing.is_empty(),
        "{} request(s) have no recording. Add the rows and run `EVAL_RECORD=1 pnpm eval`:\n  {}",
        missing.len(),
        missing.join("\n  ")
    );

    let by = |label: &str, in_coverage: bool| -> Vec<&Checked> {
        checked
            .iter()
            .filter(|c| c.label == label && c.in_coverage == in_coverage)
            .collect()
    };
    let real = by("real", true);
    let altered = by("altered", true);
    let invented = by("invented", true);
    let real_out = by("real", false);

    let verified = |v: &[&Checked]| v.iter().filter(|c| c.status == Status::Verified).count();
    let flagged = |v: &[&Checked]| v.iter().filter(|c| is_flagged(c.status)).count();

    let bad_total = altered.len() + invented.len();
    let all_flagged = flagged(&real) + flagged(&altered) + flagged(&invented);
    let could_not = checked
        .iter()
        .filter(|c| c.status == Status::CouldNotCheck)
        .count();
    let out_hallucinated = real_out
        .iter()
        .filter(|c| c.status == Status::PossiblyHallucinated)
        .count();

    let mut report = Report::default();
    let f = &floors.reference_check;
    report.at_least(
        "real: share Verified",
        Ratio::new(verified(&real), real.len()),
        floor(f, "real_verified_at_least"),
    );
    report.at_most(
        "real: false flags (the false-flag rate)",
        Ratio::new(flagged(&real), real.len()),
        floor(f, "real_false_flag_at_most"),
    );
    report.at_least(
        "altered: share flagged (recall)",
        Ratio::new(flagged(&altered), altered.len()),
        floor(f, "altered_flagged_at_least"),
    );
    report.at_least(
        "invented: share flagged (recall)",
        Ratio::new(flagged(&invented), invented.len()),
        floor(f, "invented_flagged_at_least"),
    );
    report.at_most(
        "invented: share Verified (the worst error)",
        Ratio::new(verified(&invented), invented.len()),
        floor(f, "invented_verified_at_most"),
    );
    report.at_least(
        "flag precision (flagged that were altered or invented)",
        Ratio::new(flagged(&altered) + flagged(&invented), all_flagged.max(1)),
        floor(f, "flag_precision_at_least"),
    );
    report.at_most(
        "out of coverage: 'Possibly hallucinated' (count)",
        Ratio::new(out_hallucinated, real_out.len()),
        floor(f, "out_of_coverage_possibly_hallucinated_at_most"),
    );
    report.at_most(
        "all rows: 'Could not check' (recording quality)",
        Ratio::new(could_not, checked.len()),
        floor(f, "could_not_check_at_most"),
    );
    report.print("Reference check");

    let mut counts: BTreeMap<(String, &'static str), usize> = BTreeMap::new();
    for c in &checked {
        *counts
            .entry((c.label.clone(), c.status.as_str()))
            .or_default() += 1;
    }
    eprintln!("\nWhat each kind of row was given:");
    for ((label, status), n) in &counts {
        eprintln!("  {label:<9} {status:<22} {n}");
    }
    let mut by_alteration: BTreeMap<&str, (usize, usize)> = BTreeMap::new();
    for c in checked.iter().filter(|c| c.label == "altered") {
        let entry = by_alteration.entry(c.alteration.as_str()).or_default();
        entry.1 += 1;
        if is_flagged(c.status) {
            entry.0 += 1;
        }
    }
    eprintln!("\nAltered rows flagged, by what was changed:");
    for (what, (k, n)) in &by_alteration {
        eprintln!("  {what:<24} {k} of {n}");
    }
    eprintln!("\nRows the check got wrong (the worst errors):");
    let mut wrong = 0;
    for c in &checked {
        let bad = match (c.label.as_str(), c.in_coverage) {
            ("real", true) => is_flagged(c.status),
            ("real", false) => c.status == Status::PossiblyHallucinated,
            ("altered", _) | ("invented", _) => !is_flagged(c.status),
            _ => false,
        };
        if bad {
            wrong += 1;
            eprintln!("  {} -> {}: {}", c.id, c.status.as_str(), c.summary);
        }
    }
    if wrong == 0 {
        eprintln!("  none");
    }
    let labelled: BTreeMap<&str, usize> = set.rows.iter().fold(BTreeMap::new(), |mut m, r| {
        *m.entry(r.labelled_by.as_str()).or_default() += 1;
        m
    });
    eprintln!("\nWho labelled the rows: {labelled:?}");
    eprintln!(
        "Requests per service (replay counts what the checks asked): {:?}",
        transport.requests.lock().unwrap()
    );
    let _ = bad_total;
    report.assert_met("Reference check");
}

// ---------------------------------------------------------------------------------------------
// Retraction flags.
// ---------------------------------------------------------------------------------------------

#[derive(Deserialize)]
struct Retractions {
    list: Vec<ListRow>,
    rows: Vec<RetractionRow>,
}

#[derive(Deserialize)]
struct ListRow {
    record_id: serde_json::Value,
    original_doi: String,
    nature: String,
    date: Vec<u32>,
    notice_doi: String,
}

#[derive(Deserialize)]
struct RetractionRow {
    id: String,
    doi: String,
    expected: String,
    kind: String,
}

const RETRACTION_HEADER: &str = "Record ID,Title,Subject,Institution,Journal,Publisher,Country,Author,URLS,ArticleType,RetractionDate,RetractionDOI,RetractionPubMedID,OriginalPaperDate,OriginalPaperDOI,OriginalPaperPubMedID,RetractionNature,Reason,Paywalled,Notes,";

fn nature_word(nature: notebarn_lib::retraction::notice::Nature) -> &'static str {
    nature.as_str()
}

#[test]
fn retraction_flags_meet_the_floors() {
    let floors: Floors = read("thresholds.json");
    let data: Retractions = read("retractions.json");
    let dir = tempfile::tempdir().unwrap();
    let mut csv = format!("{RETRACTION_HEADER}\n");
    for row in &data.list {
        let id = row.record_id.to_string().trim_matches('"').to_string();
        let date = format!("{}/{}/{} 0:00", row.date[1], row.date[2], row.date[0]);
        csv.push_str(&format!(
            "{id},\"Title {id}\",,,J,P,,A,,,{date},{},0,1/1/2020 0:00,{},,{},Error in Data;,No,,\n",
            row.notice_doi, row.original_doi, row.nature
        ));
    }
    let csv_path = dir.path().join("list.csv");
    fs::write(&csv_path, csv).unwrap();
    let dest = dir.path().join("retraction.sqlite");
    build(
        &csv_path,
        &dest,
        &Source {
            url: "evaluation".into(),
            downloaded_at: "2026-12-10T00:00:00Z".into(),
            ..Source::default()
        },
        1,
    )
    .unwrap();
    let reader = ListReader::open(&dest).expect("the list opens");

    let (mut tp, mut fp, mut fn_, mut lookalike_hits, mut lookalikes) = (0, 0, 0, 0, 0);
    let mut wrong = Vec::new();
    for row in &data.rows {
        let notices = reader
            .notices_for(Some(&normalize_doi(&row.doi)), None)
            .unwrap();
        let positive = row.expected != "none";
        let matched = if positive {
            notices
                .iter()
                .any(|n| nature_word(n.nature) == row.expected)
        } else {
            !notices.is_empty()
        };
        match (positive, matched) {
            (true, true) => tp += 1,
            (true, false) => {
                fn_ += 1;
                wrong.push(format!(
                    "{} ({}) was not matched: {}",
                    row.id, row.kind, row.doi
                ));
            }
            (false, true) => {
                fp += 1;
                wrong.push(format!(
                    "{} ({}) was matched but is not on the list: {}",
                    row.id, row.kind, row.doi
                ));
            }
            (false, false) => {}
        }
        if row.kind == "lookalike" {
            lookalikes += 1;
            if matched {
                lookalike_hits += 1;
            }
        }
    }
    let mut report = Report::default();
    let f = &floors.retraction_flags;
    report.at_least(
        "precision (matches that were on the list)",
        Ratio::new(tp, tp + fp),
        floor(f, "precision_at_least"),
    );
    report.at_least(
        "recall (listed papers matched)",
        Ratio::new(tp, tp + fn_),
        floor(f, "recall_at_least"),
    );
    report.at_most(
        "lookalike DOIs matched (count)",
        Ratio::new(lookalike_hits, lookalikes),
        floor(f, "false_matches_on_lookalikes_at_most"),
    );
    report.print("Retraction flags");
    for line in &wrong {
        eprintln!("  {line}");
    }
    report.assert_met("Retraction flags");
}

// ---------------------------------------------------------------------------------------------
// Source notes.
// ---------------------------------------------------------------------------------------------

#[derive(Deserialize)]
struct Hints {
    preprint: Vec<PreprintCase>,
    journal_list: JournalList,
    journal: Vec<JournalCase>,
}

#[derive(Deserialize)]
struct PreprintCase {
    id: String,
    expected_preprint: bool,
    item_type: String,
    doi: Option<String>,
    arxiv_id: Option<String>,
    journal: Option<String>,
    crossref_posted: bool,
}

#[derive(Deserialize)]
struct JournalList {
    name: String,
    rows: Vec<JournalRow>,
}

#[derive(Deserialize)]
struct JournalRow {
    title: String,
    issn: String,
}

#[derive(Deserialize)]
struct JournalCase {
    id: String,
    expected_on_list: bool,
    journal: String,
    issns: Vec<String>,
}

#[test]
fn source_notes_meet_the_floors() {
    let floors: Floors = read("thresholds.json");
    let hints: Hints = read("source_hints.json");

    let (mut tp, mut fp, mut fn_) = (0, 0, 0);
    let mut wrong = Vec::new();
    for case in &hints.preprint {
        let found = preprint::detect(
            &case.item_type,
            case.doi.as_deref(),
            case.arxiv_id.as_deref(),
            case.journal.as_deref(),
            case.crossref_posted,
        )
        .is_some();
        match (case.expected_preprint, found) {
            (true, true) => tp += 1,
            (true, false) => {
                fn_ += 1;
                wrong.push(format!("{} was not recognised as a preprint", case.id));
            }
            (false, true) => {
                fp += 1;
                wrong.push(format!("{} was called a preprint but is not one", case.id));
            }
            (false, false) => {}
        }
    }
    let (pre_tp, pre_fp, pre_fn) = (tp, fp, fn_);

    let dir = tempfile::tempdir().unwrap();
    let path = lists::lists_path(dir.path());
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    let mut csv = String::from("title,issn\n");
    for row in &hints.journal_list.rows {
        csv.push_str(&format!("{},{}\n", row.title, row.issn));
    }
    let parsed = lists::parse_import(&csv);
    assert_eq!(
        parsed.rows.len(),
        hints.journal_list.rows.len(),
        "every row of the evaluation list is read"
    );
    lists::add(
        &path,
        &lists::NewList {
            kind: lists::ListKind::Imported,
            name: &hints.journal_list.name,
            source_url: "tests/eval/source_hints.json",
            list_date: "2026-12-10",
        },
        &parsed.rows,
    )
    .unwrap();
    let reader = lists::Reader::open(&path).expect("the list opens");
    let (mut tp, mut fp, mut fn_) = (0, 0, 0);
    for case in &hints.journal {
        let issns: Vec<String> = case
            .issns
            .iter()
            .filter_map(|i| issn::normalize(i))
            .collect();
        let on_list = !reader
            .matches(&issns, Some(&case.journal))
            .unwrap()
            .is_empty();
        match (case.expected_on_list, on_list) {
            (true, true) => tp += 1,
            (true, false) => {
                fn_ += 1;
                wrong.push(format!(
                    "{} should be on the list but was not matched",
                    case.id
                ));
            }
            (false, true) => {
                fp += 1;
                wrong.push(format!(
                    "{} should not be on the list but was matched",
                    case.id
                ));
            }
            (false, false) => {}
        }
    }

    let mut report = Report::default();
    let f = &floors.source_hints;
    report.at_least(
        "preprint: precision",
        Ratio::new(pre_tp, pre_tp + pre_fp),
        floor(f, "preprint_precision_at_least"),
    );
    report.at_least(
        "preprint: recall",
        Ratio::new(pre_tp, pre_tp + pre_fn),
        floor(f, "preprint_recall_at_least"),
    );
    report.at_least(
        "journal list: precision",
        Ratio::new(tp, tp + fp),
        floor(f, "journal_list_precision_at_least"),
    );
    report.at_least(
        "journal list: recall",
        Ratio::new(tp, tp + fn_),
        floor(f, "journal_list_recall_at_least"),
    );
    report.print("Source notes");
    for line in &wrong {
        eprintln!("  {line}");
    }
    report.assert_met("Source notes");
}

// ---------------------------------------------------------------------------------------------
// The set itself, and the harness.
// ---------------------------------------------------------------------------------------------

#[test]
fn the_set_is_big_enough_and_well_formed() {
    let floors: Floors = read("thresholds.json");
    let citations: Citations = read("citations.json");
    let retractions: Retractions = read("retractions.json");
    let hints: Hints = read("source_hints.json");
    let min = &floors.minimum_rows;
    let count = |label: &str| citations.rows.iter().filter(|r| r.label == label).count();
    let need = |key: &str| {
        *min.get(key)
            .unwrap_or_else(|| panic!("no minimum for {key}"))
    };
    assert!(count("real") >= need("citations_real"));
    assert!(count("altered") >= need("citations_altered"));
    assert!(count("invented") >= need("citations_invented"));
    assert!(
        citations
            .rows
            .iter()
            .filter(|r| r.coverage == "out")
            .count()
            >= need("citations_out_of_coverage")
    );
    assert!(
        retractions
            .rows
            .iter()
            .filter(|r| r.expected != "none")
            .count()
            >= need("retraction_positive")
    );
    assert!(
        retractions
            .rows
            .iter()
            .filter(|r| r.expected == "none")
            .count()
            >= need("retraction_negative")
    );
    assert!(hints.preprint.len() >= need("preprint_cases"));
    assert!(hints.journal.len() >= need("journal_cases"));

    let mut ids: Vec<&str> = citations.rows.iter().map(|r| r.id.as_str()).collect();
    ids.sort_unstable();
    let total = ids.len();
    ids.dedup();
    assert_eq!(ids.len(), total, "every citation row has its own id");
    for row in &citations.rows {
        assert!(
            matches!(row.label.as_str(), "real" | "altered" | "invented"),
            "{} has an unknown label",
            row.id
        );
        assert!(
            matches!(row.coverage.as_str(), "in" | "out"),
            "{} has an unknown coverage",
            row.id
        );
        assert!(
            matches!(
                row.labelled_by.as_str(),
                "founder" | "agent_reviewed_by_founder" | "agent"
            ),
            "{} says who labelled it with an unknown word",
            row.id
        );
    }
    let ids: Vec<&str> = retractions.rows.iter().map(|r| r.id.as_str()).collect();
    assert_eq!(
        ids.len(),
        ids.iter().collect::<std::collections::BTreeSet<_>>().len(),
        "every retraction row has its own id"
    );
}

#[test]
fn wilson_intervals_match_known_values() {
    let (low, high) = Ratio::new(8, 10).wilson();
    assert!((low - 0.490).abs() < 0.002, "low was {low}");
    assert!((high - 0.943).abs() < 0.002, "high was {high}");
    let (low, high) = Ratio::new(10, 10).wilson();
    assert!((low - 0.722).abs() < 0.002, "low was {low}");
    assert!((high - 1.0).abs() < 1e-9, "high was {high}");
    let (low, high) = Ratio::new(0, 10).wilson();
    assert!(low.abs() < 1e-9);
    assert!((high - 0.278).abs() < 0.002, "high was {high}");
    assert_eq!(Ratio::new(0, 0).wilson(), (0.0, 1.0));
}

#[test]
fn a_figure_below_its_floor_fails_the_run_and_names_it() {
    let mut report = Report::default();
    report.at_least("recall", Ratio::new(8, 10), 0.90);
    report.at_most("false flags", Ratio::new(0, 10), 0.0);
    let missed = report.missed();
    assert_eq!(missed.len(), 1);
    assert!(missed[0].starts_with("recall: 0.80"), "{}", missed[0]);
    let failed = std::panic::catch_unwind(|| {
        let mut r = Report::default();
        r.at_least("recall", Ratio::new(8, 10), 0.90);
        r.assert_met("Test");
    });
    assert!(failed.is_err(), "a missed floor must fail the run");

    let mut met = Report::default();
    met.at_least("recall", Ratio::new(9, 10), 0.90);
    met.at_most("false flags", Ratio::new(1, 10), 0.10);
    assert!(met.missed().is_empty());
    let mut empty = Report::default();
    empty.at_least("nothing measured", Ratio::new(0, 0), 0.5);
    assert_eq!(empty.missed().len(), 1, "a figure with no rows is a miss");
}

#[test]
fn recorded_bodies_lose_abstracts_and_reference_lists() {
    let body = r#"{"message":{"title":["A"],"abstract":"text","reference":[{"key":"x"}],"author":[{"family":"F","affiliation":[{"name":"U"}]}]}}"#;
    let trimmed = trim_body(body);
    assert!(trimmed.contains("\"title\""));
    assert!(!trimmed.contains("abstract"));
    assert!(!trimmed.contains("reference"));
    assert!(!trimmed.contains("affiliation"));
    let with_address = r#"{"a":"DeepMind, London, UK. jane.doe@example.org and more","b":"x@y"}"#;
    let scrubbed = trim_body(with_address);
    assert!(!scrubbed.contains("jane.doe"), "{scrubbed}");
    assert!(scrubbed.contains("removed@example.invalid"));
    assert!(
        scrubbed.contains("\"x@y\""),
        "text that is not an address is kept"
    );
    let atom = "<entry><title>T</title><summary>Long abstract text.</summary></entry>";
    let trimmed = trim_body(atom);
    assert!(trimmed.contains("<title>T</title>"));
    assert!(!trimmed.contains("Long abstract"));
}

#[test]
fn the_recordings_hold_no_email_addresses() {
    let text = fs::read_to_string(cassette_path()).unwrap_or_default();
    let found: Vec<&str> = text
        .split(|c: char| c.is_whitespace() || "\"',;<>()[]{}".contains(c))
        .filter(|w| {
            w.split_once('@')
                .is_some_and(|(local, domain)| !local.is_empty() && domain.contains('.'))
        })
        .filter(|w| !w.ends_with("@example.invalid"))
        .collect();
    assert!(
        found.is_empty(),
        "the recordings hold email addresses; scrub them: {found:?}"
    );
}
