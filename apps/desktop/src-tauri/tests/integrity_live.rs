// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! A small, paced run against the live public services, on demand only.
//!
//! It never runs in `cargo test` (it is `#[ignore]`d) and refuses to start unless
//! `INTEGRITY_LIVE=1` is set. It checks five or thirty references on a throwaway database with no contact
//! email and no OpenAlex key, counts every request per service, and prints what OpenAlex said
//! each request cost, so the numbers can be copied into `docs/phase-7-tracker.md`.
//!
//! Run it with:
//! `INTEGRITY_LIVE=1 cargo test --test integrity_live thirty -- --ignored --nocapture`
//! (or `five` for the short run).

use std::collections::BTreeMap;
use std::sync::Mutex;
use std::time::Instant;

use notebarn_lib::db::references::create_item;
use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::integrity::job::{enqueue, run_with};
use notebarn_lib::integrity::store;
use notebarn_lib::models::{AddCreatorInput, CreateItemInput, CreateWorkspaceInput};
use notebarn_lib::queue::control::JobContext;
use notebarn_lib::resolvers::transport::{
    HttpResponse, ReqwestTransport, Transport, TransportError,
};
use notebarn_lib::resolvers::types::ResolverSettings;
use tempfile::tempdir;

/// Wraps the real transport and writes down what happened.
struct Counting {
    inner: ReqwestTransport,
    log: Mutex<Vec<(&'static str, String)>>,
    costs: Mutex<Vec<f64>>,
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
            Ok(r) => {
                if let Some(cost) = r.cost_usd {
                    self.costs.lock().unwrap().push(cost);
                }
                r.status.to_string()
            }
            // The transport turns a 429 into `LimitReached`, so that is what counts as one.
            Err(TransportError::LimitReached {
                retry_after, daily, ..
            }) => format!("limit(wait={retry_after:?},daily={daily})"),
            Err(e) => format!("{e:?}")
                .split('(')
                .next()
                .unwrap_or("error")
                .to_string(),
        };
        self.log.lock().unwrap().push((provider, outcome));
        answer
    }
}

struct Case {
    label: &'static str,
    item_type: &'static str,
    title: &'static str,
    family: &'static str,
    year: &'static str,
    venue: &'static str,
    doi: Option<&'static str>,
}

const CASES: [Case; 5] = [
    Case {
        label: "real, with its DOI",
        item_type: "journalArticle",
        title: "Nanometre-scale thermometry in a living cell",
        family: "Kucsko",
        year: "2013",
        venue: "Nature",
        doi: Some("10.1038/nature12373"),
    },
    Case {
        label: "real, no DOI (found by title)",
        item_type: "journalArticle",
        title: "Deep learning",
        family: "LeCun",
        year: "2015",
        venue: "Nature",
        doi: None,
    },
    Case {
        label: "altered (year changed), with its DOI",
        item_type: "journalArticle",
        title: "Nanometre-scale thermometry in a living cell",
        family: "Kucsko",
        year: "2009",
        venue: "Nature",
        doi: Some("10.1038/nature12373"),
    },
    Case {
        label: "invented, no DOI",
        item_type: "journalArticle",
        title: "Lunar phase and the grading of undergraduate chemistry examinations",
        family: "Okonkwo",
        year: "2018",
        venue: "Journal of Chemical Education",
        doi: None,
    },
    Case {
        label: "invented title with a DOI that is not registered",
        item_type: "journalArticle",
        title: "Tidal effects on library borrowing among first-year students",
        family: "Okonkwo",
        year: "2019",
        venue: "Nature",
        doi: Some("10.1038/zz-not-a-real-doi-0000"),
    },
];

/// Checks the cases on a throwaway database, prints what happened, and fails on any 429.
async fn run_live(cases: &[Case]) {
    assert_eq!(
        std::env::var("INTEGRITY_LIVE").as_deref(),
        Ok("1"),
        "set INTEGRITY_LIVE=1 to run against the live services"
    );
    let tmp = tempdir().unwrap();
    let (db, _) = Db::init(DbPaths::from_base_dir(tmp.path().to_path_buf()).unwrap()).unwrap();
    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Live run".into(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .unwrap();

    let mut ids = Vec::new();
    for case in cases {
        let id = create_item(
            &db,
            CreateItemInput {
                workspace_id: ws.id.clone(),
                item_type: case.item_type.into(),
                title: case.title.into(),
                abstract_text: None,
                publication_title: Some(case.venue.into()),
                date: Some(case.year.into()),
                volume: None,
                issue: None,
                pages: None,
                publisher: None,
                language: None,
                doi: case.doi.map(str::to_string),
                isbn: None,
                arxiv_id: None,
                pmid: None,
                url: None,
                citation_key: None,
                extra_fields: None,
                status: None,
                creators: Some(vec![AddCreatorInput {
                    creator_type: "author".into(),
                    first_name: None,
                    last_name: Some(case.family.into()),
                    literal_name: None,
                    orcid: None,
                    position: Some(0),
                }]),
                collection_ids: None,
                tags: None,
            },
        )
        .unwrap()
        .reference
        .id;
        ids.push(id);
    }

    let transport = Counting {
        inner: ReqwestTransport::new("", 20),
        log: Mutex::new(Vec::new()),
        costs: Mutex::new(Vec::new()),
    };
    let job = enqueue(&db, &ws.id, ids.clone(), 50).unwrap();
    let started = Instant::now();
    run_with(
        &db,
        &job,
        &JobContext::new(&db, &job.id, None),
        &transport,
        &ResolverSettings::default(),
    )
    .await
    .map_err(|_| "the job failed")
    .unwrap();
    let seconds = started.elapsed().as_secs_f64();

    eprintln!(
        "\n=== live run of {} references, {seconds:.1} s ===",
        cases.len()
    );
    for (case, id) in cases.iter().zip(&ids) {
        let result = db.with_reader(|c| store::get(c, id)).unwrap().unwrap();
        eprintln!("{:<52} -> {}", case.label, result.status.as_str());
    }
    let mut per_service: BTreeMap<&str, Vec<String>> = BTreeMap::new();
    for (provider, outcome) in transport.log.lock().unwrap().iter() {
        per_service
            .entry(provider)
            .or_default()
            .push(outcome.clone());
    }
    let mut total = 0;
    let mut limited = 0;
    for (provider, outcomes) in &per_service {
        total += outcomes.len();
        limited += outcomes
            .iter()
            .filter(|o| *o == "429" || o.starts_with("limit"))
            .count();
        eprintln!(
            "{provider:<10} {} requests: {}",
            outcomes.len(),
            outcomes.join(" ")
        );
    }
    eprintln!("total requests: {total}; limit answers (429 and the like): {limited}");
    eprintln!(
        "OpenAlex cost header values: {:?}",
        transport.costs.lock().unwrap()
    );
    let budget = notebarn_lib::resolvers::openalex_budget::snapshot(chrono::Utc::now(), false);
    eprintln!(
        "OpenAlex ledger: spent {:.4} of {:.2} dollars ({:.1} %)",
        budget.spent_usd,
        budget.allowance_usd,
        budget.used_fraction * 100.0
    );
    assert_eq!(limited, 0, "a paced run must not be told to slow down");
}

/// Twenty-five more published papers, so that a run of thirty can be paced against the limits.
/// Eleven carry no DOI, which makes them searches by title, the tighter limit.
const MORE: [Case; 25] = [
    Case {
        label: "Deep residual learning for image recognition",
        item_type: "conferencePaper",
        title: "Deep residual learning for image recognition",
        family: "He",
        year: "2016",
        venue: "",
        doi: Some("10.1109/CVPR.2016.90"),
    },
    Case {
        label: "Long short-term memory",
        item_type: "journalArticle",
        title: "Long short-term memory",
        family: "Hochreiter",
        year: "1997",
        venue: "Neural Computation",
        doi: Some("10.1162/neco.1997.9.8.1735"),
    },
    Case {
        label: "Molecular structure of nucleic acids",
        item_type: "journalArticle",
        title: "Molecular structure of nucleic acids",
        family: "Watson",
        year: "1953",
        venue: "Nature",
        doi: Some("10.1038/171737a0"),
    },
    Case {
        label: "A mathematical theory of communication",
        item_type: "journalArticle",
        title: "A mathematical theory of communication",
        family: "Shannon",
        year: "1948",
        venue: "Bell System Technical Journal",
        doi: Some("10.1002/j.1538-7305.1948.tb01338.x"),
    },
    Case {
        label: "Mastering the game of Go with deep neural ne",
        item_type: "journalArticle",
        title: "Mastering the game of Go with deep neural networks and tree search",
        family: "Silver",
        year: "2016",
        venue: "Nature",
        doi: Some("10.1038/nature16961"),
    },
    Case {
        label: "Human-level control through deep reinforceme",
        item_type: "journalArticle",
        title: "Human-level control through deep reinforcement learning",
        family: "Mnih",
        year: "2015",
        venue: "Nature",
        doi: Some("10.1038/nature14236"),
    },
    Case {
        label: "Highly accurate protein structure prediction",
        item_type: "journalArticle",
        title: "Highly accurate protein structure prediction with AlphaFold",
        family: "Jumper",
        year: "2021",
        venue: "Nature",
        doi: Some("10.1038/s41586-021-03819-2"),
    },
    Case {
        label: "A programmable dual-RNA-guided DNA endonucle",
        item_type: "journalArticle",
        title: "A programmable dual-RNA-guided DNA endonuclease in adaptive bacterial immunity",
        family: "Jinek",
        year: "2012",
        venue: "Science",
        doi: Some("10.1126/science.1225829"),
    },
    Case {
        label: "Observation of gravitational waves from a bi",
        item_type: "journalArticle",
        title: "Observation of gravitational waves from a binary black hole merger",
        family: "Abbott",
        year: "2016",
        venue: "Physical Review Letters",
        doi: Some("10.1103/PhysRevLett.116.061102"),
    },
    Case {
        label: "Basic local alignment search tool",
        item_type: "journalArticle",
        title: "Basic local alignment search tool",
        family: "Altschul",
        year: "1990",
        venue: "Journal of Molecular Biology",
        doi: Some("10.1016/S0022-2836(05)80360-2"),
    },
    Case {
        label: "Cleavage of structural proteins during the a",
        item_type: "journalArticle",
        title:
            "Cleavage of structural proteins during the assembly of the head of bacteriophage T4",
        family: "Laemmli",
        year: "1970",
        venue: "Nature",
        doi: Some("10.1038/227680a0"),
    },
    Case {
        label: "Collective dynamics of small-world networks",
        item_type: "journalArticle",
        title: "Collective dynamics of small-world networks",
        family: "Watts",
        year: "1998",
        venue: "Nature",
        doi: Some("10.1038/30918"),
    },
    Case {
        label: "Emergence of scaling in random networks",
        item_type: "journalArticle",
        title: "Emergence of scaling in random networks",
        family: "Barabasi",
        year: "1999",
        venue: "Science",
        doi: Some("10.1126/science.286.5439.509"),
    },
    Case {
        label: "Random forests",
        item_type: "journalArticle",
        title: "Random forests",
        family: "Breiman",
        year: "2001",
        venue: "Machine Learning",
        doi: Some("10.1023/A:1010933404324"),
    },
    Case {
        label: "Support-vector networks",
        item_type: "journalArticle",
        title: "Support-vector networks",
        family: "Cortes",
        year: "1995",
        venue: "Machine Learning",
        doi: None,
    },
    Case {
        label: "Gradient-based learning applied to document ",
        item_type: "journalArticle",
        title: "Gradient-based learning applied to document recognition",
        family: "LeCun",
        year: "1998",
        venue: "Proceedings of the IEEE",
        doi: None,
    },
    Case {
        label: "Learning representations by back-propagating",
        item_type: "journalArticle",
        title: "Learning representations by back-propagating errors",
        family: "Rumelhart",
        year: "1986",
        venue: "Nature",
        doi: None,
    },
    Case {
        label: "Computing machinery and intelligence",
        item_type: "journalArticle",
        title: "Computing machinery and intelligence",
        family: "Turing",
        year: "1950",
        venue: "Mind",
        doi: None,
    },
    Case {
        label: "A relational model of data for large shared ",
        item_type: "journalArticle",
        title: "A relational model of data for large shared data banks",
        family: "Codd",
        year: "1970",
        venue: "Communications of the ACM",
        doi: None,
    },
    Case {
        label: "New directions in cryptography",
        item_type: "journalArticle",
        title: "New directions in cryptography",
        family: "Diffie",
        year: "1976",
        venue: "IEEE Transactions on Information Theory",
        doi: None,
    },
    Case {
        label: "Time, clocks, and the ordering of events in ",
        item_type: "journalArticle",
        title: "Time, clocks, and the ordering of events in a distributed system",
        family: "Lamport",
        year: "1978",
        venue: "Communications of the ACM",
        doi: None,
    },
    Case {
        label: "Prospect theory: an analysis of decision und",
        item_type: "journalArticle",
        title: "Prospect theory: an analysis of decision under risk",
        family: "Kahneman",
        year: "1979",
        venue: "Econometrica",
        doi: None,
    },
    Case {
        label: "The magical number seven, plus or minus two",
        item_type: "journalArticle",
        title: "The magical number seven, plus or minus two",
        family: "Miller",
        year: "1956",
        venue: "Psychological Review",
        doi: None,
    },
    Case {
        label: "Judgment under uncertainty: heuristics and b",
        item_type: "journalArticle",
        title: "Judgment under uncertainty: heuristics and biases",
        family: "Tversky",
        year: "1974",
        venue: "Science",
        doi: None,
    },
    Case {
        label: "The anatomy of a large-scale hypertextual we",
        item_type: "journalArticle",
        title: "The anatomy of a large-scale hypertextual web search engine",
        family: "Brin",
        year: "1998",
        venue: "Computer Networks and ISDN Systems",
        doi: None,
    },
];

#[tokio::test]
#[ignore = "talks to the live public services; run on demand with INTEGRITY_LIVE=1"]
async fn five_references_against_the_live_services() {
    run_live(&CASES).await;
}

#[tokio::test]
#[ignore = "talks to the live public services; run on demand with INTEGRITY_LIVE=1"]
async fn thirty_references_against_the_live_services() {
    let all: Vec<Case> = CASES.into_iter().chain(MORE).collect();
    assert_eq!(all.len(), 30);
    run_live(&all).await;
}
