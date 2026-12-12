// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The citation commands the interface calls. None of them uses the network.

use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;

use citationberg::json::Item;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tauri::State;
use ts_rs::TS;

use super::render::{render, CitationCluster, CitationRef, RenderedCitations};
use super::sources;
use super::styles::{StyleInfo, StyleStore};
use crate::db::Db;
use crate::error::UserSafeError;

#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RenderCitationsRequest {
    pub workspace_id: String,
    pub style_id: String,
    #[serde(default)]
    pub locale: Option<String>,
    pub clusters: Vec<CitationCluster>,
    #[serde(default)]
    pub uncited: Vec<String>,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CitationKeyMatch {
    pub reference_id: String,
    pub citation_key: String,
}

/// Every id a request names, once.
pub fn requested_ids(clusters: &[CitationCluster], uncited: &[String]) -> Vec<String> {
    let mut ids: Vec<String> = clusters
        .iter()
        .flat_map(|c| c.items.iter().map(|i| i.reference_id.clone()))
        .chain(uncited.iter().cloned())
        .collect();
    ids.sort();
    ids.dedup();
    ids
}

#[tauri::command]
pub async fn list_citation_styles(
    styles: State<'_, Arc<StyleStore>>,
) -> Result<Vec<StyleInfo>, UserSafeError> {
    Ok(styles.list())
}

#[tauri::command]
pub async fn render_citations(
    db: State<'_, Db>,
    styles: State<'_, Arc<StyleStore>>,
    request: RenderCitationsRequest,
) -> Result<RenderedCitations, UserSafeError> {
    let ids = requested_ids(&request.clusters, &request.uncited);
    let items = sources::load_items(&db, &request.workspace_id, &ids)?;
    Ok(render(
        &styles,
        &request.style_id,
        request.locale.as_deref(),
        &items,
        &request.clusters,
        &request.uncited,
    )?)
}

/// Made-up works, so a style can be previewed before there is anything in the library.
fn sample_items() -> HashMap<String, Item> {
    let samples = json!([
        {
            "id": "sample-article", "type": "article-journal",
            "title": "How readers find their place in long documents",
            "author": [{"family": "Rivera", "given": "Ana"}, {"family": "Okafor", "given": "Chidi"}],
            "container-title": "Journal of Example Studies", "volume": "12", "issue": "3",
            "page": "145-162", "issued": {"date-parts": [[2021, 4]]},
            "DOI": "10.5555/example.2021.145"
        },
        {
            "id": "sample-book", "type": "book", "title": "A handbook of careful notes",
            "author": [{"family": "Lindqvist", "given": "Sam"}],
            "publisher": "Example University Press", "issued": {"date-parts": [[2018]]}
        }
    ]);
    serde_json::from_value::<Vec<Item>>(samples)
        .unwrap_or_default()
        .into_iter()
        .filter_map(|item| Some((item.id()?.into_owned(), item)))
        .collect()
}

pub fn preview(
    styles: &StyleStore,
    style_id: &str,
    locale: Option<&str>,
) -> Result<RenderedCitations, crate::error::AppError> {
    let cite = |id: &str, locator: Option<&str>| CitationCluster {
        items: vec![CitationRef {
            reference_id: id.to_string(),
            locator: locator.map(str::to_string),
        }],
    };
    render(
        styles,
        style_id,
        locale,
        &sample_items(),
        &[
            cite("sample-article", Some("p. 150")),
            cite("sample-book", None),
        ],
        &[],
    )
}

#[tauri::command]
pub async fn preview_citation_style(
    styles: State<'_, Arc<StyleStore>>,
    style_id: String,
    locale: Option<String>,
) -> Result<RenderedCitations, UserSafeError> {
    Ok(preview(&styles, &style_id, locale.as_deref())?)
}

/// Adds a style from the text of a `.csl` file the person chose.
#[tauri::command]
pub async fn import_citation_style(
    styles: State<'_, Arc<StyleStore>>,
    xml: String,
) -> Result<StyleInfo, UserSafeError> {
    let added = styles.import(&xml)?;
    // A style that parses may still fail on real works. Find out now, not while writing.
    if let Err(e) = preview(&styles, &added.id, None) {
        styles.remove(&added.id)?;
        return Err(e.into());
    }
    Ok(added)
}

#[tauri::command]
pub async fn remove_citation_style(
    styles: State<'_, Arc<StyleStore>>,
    style_id: String,
) -> Result<(), UserSafeError> {
    Ok(styles.remove(&style_id)?)
}

#[tauri::command]
pub async fn ensure_citation_keys(
    db: State<'_, Db>,
    workspace_id: String,
    reference_ids: Vec<String>,
) -> Result<BTreeMap<String, String>, UserSafeError> {
    Ok(
        sources::ensure_citation_keys(&db, &workspace_id, &reference_ids)?
            .into_iter()
            .collect(),
    )
}

#[tauri::command]
pub async fn find_by_citation_key(
    db: State<'_, Db>,
    workspace_id: String,
    prefix: String,
) -> Result<Vec<CitationKeyMatch>, UserSafeError> {
    Ok(
        sources::find_by_citation_key(&db, &workspace_id, &prefix, 8)?
            .into_iter()
            .map(|(reference_id, citation_key)| CitationKeyMatch {
                reference_id,
                citation_key,
            })
            .collect(),
    )
}
