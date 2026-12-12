// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! A small run of the checklist's link check against the live services, on demand only.
//!
//! It never runs in `cargo test` (it is `#[ignore]`d) and refuses to start unless
//! `INTEGRITY_LIVE=1` is set. It runs the app's own background job on a throwaway library with no
//! contact email: two DOIs at doi.org (one real, one not registered) and two addresses at
//! example.org (one that exists, one that does not). Four requests in all.
//!
//! Run it with:
//! `INTEGRITY_LIVE=1 cargo test --test checklist_live -- --ignored --nocapture`

use std::time::Instant;

use chrono::Utc;
use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::integrity::checklist::job;
use notebarn_lib::integrity::checklist::links::{self, LinkInput, LinkKind, LinkStatus};
use notebarn_lib::models::CreateWorkspaceInput;
use notebarn_lib::queue::control::JobContext;
use notebarn_lib::resolvers::types::ResolverSettings;
use tempfile::tempdir;

#[test]
#[ignore = "talks to the live public services; run on demand with INTEGRITY_LIVE=1"]
fn dois_and_web_addresses() {
    assert_eq!(
        std::env::var("INTEGRITY_LIVE").as_deref(),
        Ok("1"),
        "set INTEGRITY_LIVE=1 to run against the live services"
    );
    let tmp = tempdir().unwrap();
    let (db, _) = Db::init(DbPaths::from_base_dir(tmp.path().to_path_buf()).unwrap()).unwrap();
    let workspace = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Live".into(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .unwrap()
    .id;
    let input = |kind, value: &str| LinkInput {
        kind,
        value: value.into(),
    };
    let inputs = vec![
        input(LinkKind::Doi, "10.1038/nphys1170"),
        input(LinkKind::Doi, "10.5555/this-does-not-exist-0000"),
        input(LinkKind::Web, "https://example.org/"),
        input(LinkKind::Web, "https://example.org/no-such-page-0000"),
    ];

    let (targets, plan) = db
        .with_reader(|c| {
            links::plan(
                c,
                &workspace,
                &inputs,
                true,
                &ResolverSettings::default(),
                Utc::now(),
            )
        })
        .unwrap();
    println!("plan: {plan:?}");
    let queued = job::enqueue(&db, &workspace, targets).unwrap();
    let started = Instant::now();
    job::run(&db, &queued, &JobContext::new(&db, &queued.id, None)).unwrap();
    println!("took {:.1?}", started.elapsed());

    let found = db
        .with_reader(|c| links::results(c, &workspace, &inputs, Utc::now()))
        .unwrap();
    for result in &found {
        println!(
            "{} {:?} http={:?} final={:?}",
            result.target, result.status, result.http_status, result.final_url
        );
    }
    let statuses: Vec<LinkStatus> = found.iter().map(|r| r.status).collect();
    assert_eq!(statuses[..2], [LinkStatus::Ok, LinkStatus::NotFound]);
    assert_eq!(statuses[2], LinkStatus::Ok);
    assert_eq!(statuses.len(), 4);
}
