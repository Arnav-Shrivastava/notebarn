// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Helpers shared by the database engine tests. Each test file uses a different subset.
#![allow(dead_code)]

use notebarn_lib::db::database_query::query_rows;
use notebarn_lib::db::databases::{create_database, create_property, create_row, list_properties};
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::error::AppError;
use notebarn_lib::models::*;
use serde_json::{Map, Value};
use tempfile::tempdir;

pub struct Fixture {
    pub db: Db,
    _dir: tempfile::TempDir,
    pub database: Database,
}

pub fn setup() -> Fixture {
    let dir = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(dir.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths).expect("init db");
    let ws = notebarn_lib::db::workspaces::create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Query".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("workspace");
    let database = create_database(
        &db,
        CreateDatabaseInput {
            workspace_id: ws.id,
            name: "Papers".to_string(),
            description: None,
            icon: None,
            page_id: None,
        },
    )
    .expect("database");
    Fixture {
        db,
        _dir: dir,
        database,
    }
}

impl Fixture {
    pub fn prop(&self, name: &str, kind: &str, config: Option<Value>) -> Property {
        create_property(
            &self.db,
            CreatePropertyInput {
                database_id: self.database.id.clone(),
                name: name.to_string(),
                property_type: kind.to_string(),
                config: config.map(|c| c.to_string()),
                description: None,
            },
        )
        .unwrap_or_else(|e| panic!("create property {name}: {e}"))
    }

    pub fn title_id(&self) -> String {
        list_properties(&self.db, &self.database.id)
            .expect("properties")
            .into_iter()
            .find(|p| p.property_type == "title")
            .expect("title property")
            .id
    }

    pub fn row(&self, cells: &[(&str, Value)]) -> DatabaseRow {
        let mut values = Map::new();
        for (id, v) in cells {
            values.insert((*id).to_string(), v.clone());
        }
        create_row(
            &self.db,
            CreateRowInput {
                database_id: self.database.id.clone(),
                values: Some(values),
            },
        )
        .expect("create row")
    }

    pub fn query(&self, spec: QuerySpec) -> QueryResult {
        query_rows(&self.db, &self.database.id, &spec).expect("query")
    }

    pub fn titles(&self, result: &QueryResult) -> Vec<String> {
        let title_id = self.title_id();
        result
            .rows
            .iter()
            .map(|r| {
                let v: Value = serde_json::from_str(&r.values_json).unwrap();
                v[&title_id].as_str().unwrap_or("").to_string()
            })
            .collect()
    }
}

pub fn cond(property_id: &str, operator: FilterOperator, value: Option<Value>) -> FilterNode {
    FilterNode::Condition {
        property_id: property_id.to_string(),
        operator,
        value,
    }
}

pub fn spec_with(filter: FilterNode) -> QuerySpec {
    QuerySpec {
        filter: Some(filter),
        ..Default::default()
    }
}

pub fn sort(property_id: &str, direction: SortDirection) -> SortSpec {
    SortSpec {
        property_id: property_id.to_string(),
        direction,
    }
}

pub fn validation_message(err: AppError) -> String {
    match err {
        AppError::Validation(m) => m,
        other => panic!("expected a validation error, got {other}"),
    }
}

pub mod canvas_seed;

/// TypeScript source with every `t('key')` replaced by the English words it shows, quoted as a
/// plain string, so a test can compare those words with the app's.
pub fn with_words(source: &str) -> String {
    let catalogue = include_str!("../../../src/locales/en.ts");
    let call = regex::Regex::new(r"\bt\('([\w.]+)'\)").unwrap();
    call.replace_all(source, |found: &regex::Captures| {
        let message = regex::Regex::new(&format!(
            r#"'{}':\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")"#,
            regex::escape(&found[1])
        ))
        .unwrap();
        let words = message
            .captures(catalogue)
            .and_then(|m| m.get(1).or_else(|| m.get(2)))
            .unwrap_or_else(|| panic!("{} is not in the message catalogue", &found[1]));
        format!("'{}'", words.as_str())
    })
    .into_owned()
}
