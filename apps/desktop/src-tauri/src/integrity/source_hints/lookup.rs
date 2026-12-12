// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! "Look for a published version": one preprint, on the person's action.
//!
//! arXiv is asked when there is an arXiv id, Crossref when there is another DOI, and OpenAlex by
//! DOI (a free lookup) when neither named one. It stops at the first service that does. Only the
//! identifier is sent.

use serde::Serialize;
use ts_rs::TS;

use super::preprint::{self, Published};
use crate::integrity::matching::normalize_doi;
use crate::resolvers::providers::{arxiv, crossref, openalex};
use crate::resolvers::transport::{HttpResponse, Transport, TransportError};
use crate::resolvers::types::ResolverSettings;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "PublishedAnswer")]
pub enum Answer {
    Found,
    Nothing,
    SwitchedOff,
    Offline,
    Limit,
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "PublishedAsked")]
pub struct Asked {
    pub service: String,
    pub answer: Answer,
}

#[derive(Debug, Clone, Default)]
pub struct Looked {
    pub asked: Vec<Asked>,
    pub published: Option<Published>,
}

fn answer_for(
    reply: Result<HttpResponse, TransportError>,
    read: impl FnOnce(&str) -> Option<Published>,
) -> (Answer, Option<Published>) {
    match reply {
        Ok(response) => match read(&response.body) {
            Some(found) => (Answer::Found, Some(found)),
            None => (Answer::Nothing, None),
        },
        Err(TransportError::NotFound) => (Answer::Nothing, None),
        Err(TransportError::LimitReached { .. }) => (Answer::Limit, None),
        Err(e) if e.is_unreachable() => (Answer::Offline, None),
        Err(_) => (Answer::Failed, None),
    }
}

impl Looked {
    fn finished(&self) -> bool {
        self.published.is_some() || self.asked.iter().any(|a| a.answer == Answer::Offline)
    }

    fn add(&mut self, service: &str, (answer, published): (Answer, Option<Published>)) {
        self.asked.push(Asked {
            service: service.to_string(),
            answer,
        });
        self.published = self.published.take().or(published);
    }
}

pub async fn look(
    transport: &dyn Transport,
    settings: &ResolverSettings,
    doi: Option<&str>,
    arxiv_id: Option<&str>,
) -> Looked {
    let doi = doi.map(normalize_doi).filter(|d| !d.is_empty());
    let arxiv_id = arxiv_id
        .map(|a| crate::identifiers::normalize_identifier("arxiv", a))
        .filter(|a| !a.is_empty())
        .or_else(|| doi.as_deref().and_then(preprint::arxiv_id_of_doi));
    let own = doi.as_deref();
    let mut looked = Looked::default();

    if let Some(id) = &arxiv_id {
        let outcome = if settings.is_enabled("arxiv") {
            answer_for(arxiv::resolve_arxiv(transport, id).await, |b| {
                preprint::published_from_arxiv(b, own)
            })
        } else {
            (Answer::SwitchedOff, None)
        };
        looked.add("arXiv", outcome);
    }
    // Crossref does not register arXiv's own DOIs.
    if let Some(d) = own.filter(|d| preprint::arxiv_id_of_doi(d).is_none()) {
        if !looked.finished() {
            let outcome = if settings.is_enabled("crossref") {
                answer_for(
                    crossref::resolve_crossref(transport, d, settings.contact()).await,
                    |b| preprint::published_from_crossref(b, own),
                )
            } else {
                (Answer::SwitchedOff, None)
            };
            looked.add("Crossref", outcome);
        }
    }
    let for_openalex = doi
        .clone()
        .or_else(|| arxiv_id.as_ref().map(|id| format!("10.48550/arxiv.{id}")));
    if let Some(d) = for_openalex {
        if !looked.finished() {
            let outcome = if settings.is_enabled("openalex") {
                answer_for(openalex::resolve_openalex(transport, &d).await, |b| {
                    preprint::published_from_openalex(b, own)
                })
            } else {
                (Answer::SwitchedOff, None)
            };
            looked.add("OpenAlex", outcome);
        }
    }
    looked
}
