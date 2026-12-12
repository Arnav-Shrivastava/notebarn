// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The built-in References database.
//!
//! The Library is a database, but its rows are never copied into `row`. Every reference stays in
//! the `reference` table and the tables around it (`creator`, `tag`, `collection`, `attachment`),
//! which remain the only source of truth. This module makes those tables answer database queries:
//!
//! * The columns of the database are system properties, one per reference field. A system
//!   property's id is the database id, a colon and the field key, so the field of a column is
//!   known without looking anything up.
//! * Filters, sorts, groups and calculations run in the shared query engine, which asks
//!   [`Field::sql`] for the SQL of a column. Properties the user adds are read from
//!   `reference_custom_property`.
//! * Only the rows of the returned page are turned into cells ([`hydrate_rows`]).
//! * Edits are routed back: system properties update `reference`, custom properties update
//!   `reference_custom_property`.

use crate::db::database_query::{run_query_on, DatabaseProvider, RowSource};
use crate::db::databases::{fetch_database, load_properties, validate_values, NODE_ID};
use crate::db::property_types::PropertyKind;
use crate::error::AppError;
use crate::models::{
    generate_hlc, generate_uuidv7, now_rfc3339, Database, DatabaseRow, Property, QueryResult,
    QuerySpec,
};
use rusqlite::types::Value as SqlValue;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension};
use serde_json::{Map, Value};
use std::collections::{HashMap, HashSet};

pub const DATABASE_ID_PREFIX: &str = "db-references-builtin-";

/// The id of the References database of a workspace.
pub fn references_database_id(workspace_id: &str) -> String {
    format!("{DATABASE_ID_PREFIX}{workspace_id}")
}

pub fn is_references_database(database: &Database) -> bool {
    database.is_builtin && database.id == references_database_id(&database.workspace_id)
}

/// A reference field shown as a system property.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Field {
    Title,
    ItemType,
    Creators,
    Year,
    Date,
    PublicationTitle,
    Status,
    Doi,
    CitationKey,
    Tags,
    Collections,
    Attachments,
    DateAdded,
    LastEdited,
    Verification,
    RetractionNotice,
    SourceNotes,
}

const CREATORS_SQL: &str = "coalesce((SELECT group_concat(coalesce(c.literal_name, \
    trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))), ', ') \
    FROM creator c WHERE c.reference_id = r.id AND c.deleted_at IS NULL), '')";
const YEAR_SQL: &str = "CASE \
    WHEN substr(r.date, 1, 4) GLOB '[0-9][0-9][0-9][0-9]' THEN CAST(substr(r.date, 1, 4) AS INTEGER) \
    WHEN substr(r.date, -4) GLOB '[0-9][0-9][0-9][0-9]' THEN CAST(substr(r.date, -4) AS INTEGER) END";
const TAGS_SQL: &str = "(SELECT json_group_array(t.id) FROM reference_tag rt \
    JOIN tag t ON rt.tag_id = t.id \
    WHERE rt.reference_id = r.id AND rt.deleted_at IS NULL AND t.deleted_at IS NULL)";
const COLLECTIONS_SQL: &str = "(SELECT json_group_array(ci.collection_id) FROM collection_item ci \
    WHERE ci.reference_id = r.id AND ci.deleted_at IS NULL)";
const ATTACHMENTS_SQL: &str = "(SELECT count(*) FROM attachment a \
    WHERE a.reference_id = r.id AND a.deleted_at IS NULL)";

const ITEM_TYPE_CONFIG: &str = r#"{"options":[{"id":"journalArticle","name":"Journal article","color":"default"},{"id":"preprint","name":"Preprint","color":"default"},{"id":"conferencePaper","name":"Conference paper","color":"default"},{"id":"book","name":"Book","color":"default"},{"id":"bookChapter","name":"Book chapter","color":"default"},{"id":"thesis","name":"Thesis","color":"default"},{"id":"report","name":"Report","color":"default"},{"id":"dataset","name":"Dataset","color":"default"},{"id":"patent","name":"Patent","color":"default"},{"id":"webpage","name":"Web page","color":"default"},{"id":"video","name":"Video","color":"default"},{"id":"podcast","name":"Podcast","color":"default"},{"id":"software","name":"Software","color":"default"},{"id":"standard","name":"Standard","color":"default"},{"id":"other","name":"Other","color":"default"}]}"#;
const STATUS_CONFIG: &str = r#"{"options":[{"id":"to_read","name":"To read","color":"gray","group":"todo"},{"id":"reading","name":"Reading","color":"blue","group":"in_progress"},{"id":"done","name":"Done","color":"green","group":"done"}]}"#;
/// The last check of the reference (`reference_verification`), empty when it was never checked.
const VERIFICATION_SQL: &str = "(SELECT v.status FROM reference_verification v     WHERE v.reference_id = r.id AND v.deleted_at IS NULL)";
const VERIFICATION_CONFIG: &str = r#"{"readOnly":true,"options":[{"id":"verified","name":"Verified","color":"green"},{"id":"details_differ","name":"Details differ","color":"yellow"},{"id":"not_found","name":"Not found","color":"orange"},{"id":"possibly_hallucinated","name":"Possibly hallucinated","color":"red"},{"id":"could_not_check","name":"Could not check","color":"gray"}]}"#;
/// The most serious notice that is still open for the reference (`retraction_alert`), empty when
/// there is none. A dismissed or resolved alert does not show.
const RETRACTION_SQL: &str = "(SELECT a.nature FROM retraction_alert a     WHERE a.reference_id = r.id AND a.deleted_at IS NULL AND a.state IN ('new', 'seen')       AND a.nature IN ('retraction', 'expression_of_concern', 'correction')     ORDER BY CASE a.nature WHEN 'retraction' THEN 0 WHEN 'expression_of_concern' THEN 1 ELSE 2 END     LIMIT 1)";
const RETRACTION_CONFIG: &str = r#"{"readOnly":true,"options":[{"id":"retraction","name":"Retraction notice","color":"red"},{"id":"expression_of_concern","name":"Expression of concern","color":"orange"},{"id":"correction","name":"Correction notice","color":"yellow"}]}"#;
/// Whether the reference has a source note (`reference_source_note`) that was not dismissed.
const SOURCE_NOTES_SQL: &str = "(SELECT 'has_notes' FROM reference_source_note n     WHERE n.reference_id = r.id AND n.deleted_at IS NULL AND NOT EXISTS (       SELECT 1 FROM integrity_dismissal d WHERE d.subject_type = 'reference'         AND d.subject_id = r.id AND d.fingerprint = n.fingerprint         AND d.check_kind = 'source:' || n.kind || ':' || n.subject_key         AND d.deleted_at IS NULL)     LIMIT 1)";
const SOURCE_NOTES_CONFIG: &str =
    r#"{"readOnly":true,"options":[{"id":"has_notes","name":"Source notes","color":"gray"}]}"#;
const READ_ONLY_CONFIG: &str = r#"{"readOnly":true}"#;
const READ_ONLY_OPTIONS_CONFIG: &str = r#"{"readOnly":true,"options":[]}"#;

impl Field {
    pub const ALL: [Field; 17] = [
        Field::Title,
        Field::ItemType,
        Field::Creators,
        Field::Year,
        Field::Date,
        Field::PublicationTitle,
        Field::Status,
        Field::Doi,
        Field::CitationKey,
        Field::Tags,
        Field::Collections,
        Field::Attachments,
        Field::DateAdded,
        Field::LastEdited,
        Field::Verification,
        Field::RetractionNotice,
        Field::SourceNotes,
    ];

    pub fn key(self) -> &'static str {
        match self {
            Field::Title => "title",
            Field::ItemType => "item_type",
            Field::Creators => "creators",
            Field::Year => "year",
            Field::Date => "date",
            Field::PublicationTitle => "publication_title",
            Field::Status => "status",
            Field::Doi => "doi",
            Field::CitationKey => "citation_key",
            Field::Tags => "tags",
            Field::Collections => "collections",
            Field::Attachments => "attachments",
            Field::DateAdded => "date_added",
            Field::LastEdited => "last_edited",
            Field::Verification => "verification",
            Field::RetractionNotice => "retraction",
            Field::SourceNotes => "source_notes",
        }
    }

    pub fn from_key(key: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|f| f.key() == key)
    }

    pub fn name(self) -> &'static str {
        match self {
            Field::Title => "Title",
            Field::ItemType => "Item type",
            Field::Creators => "Authors",
            Field::Year => "Year",
            Field::Date => "Publication date",
            Field::PublicationTitle => "Publication",
            Field::Status => "Reading status",
            Field::Doi => "DOI",
            Field::CitationKey => "Citation key",
            Field::Tags => "Tags",
            Field::Collections => "Collections",
            Field::Attachments => "Attachments",
            Field::DateAdded => "Date added",
            Field::LastEdited => "Last edited",
            Field::Verification => "Verification",
            Field::RetractionNotice => "Retraction notice",
            Field::SourceNotes => "Source notes",
        }
    }

    pub fn kind(self) -> &'static str {
        match self {
            Field::Title => "title",
            Field::ItemType => "select",
            Field::Creators | Field::Date | Field::PublicationTitle | Field::CitationKey => "text",
            Field::Year | Field::Attachments => "number",
            Field::Status => "status",
            Field::Doi => "doi",
            Field::Tags | Field::Collections => "multi_select",
            Field::Verification | Field::RetractionNotice | Field::SourceNotes => "select",
            Field::DateAdded => "created_time",
            Field::LastEdited => "last_edited_time",
        }
    }

    pub fn config(self) -> Option<&'static str> {
        match self {
            Field::ItemType => Some(ITEM_TYPE_CONFIG),
            Field::Status => Some(STATUS_CONFIG),
            Field::Creators | Field::Year | Field::Attachments => Some(READ_ONLY_CONFIG),
            Field::Tags | Field::Collections => Some(READ_ONLY_OPTIONS_CONFIG),
            Field::Verification => Some(VERIFICATION_CONFIG),
            Field::RetractionNotice => Some(RETRACTION_CONFIG),
            Field::SourceNotes => Some(SOURCE_NOTES_CONFIG),
            _ => None,
        }
    }

    pub fn position(self) -> f64 {
        Self::ALL
            .iter()
            .position(|f| *f == self)
            .map_or(0.0, |i| (i + 1) as f64)
    }

    /// Whether editing the cell changes the reference. The others are derived from other
    /// tables and are edited in the item panel.
    pub fn writable(self) -> bool {
        matches!(
            self,
            Field::Title
                | Field::ItemType
                | Field::Date
                | Field::PublicationTitle
                | Field::Status
                | Field::Doi
                | Field::CitationKey
        )
    }

    /// SQL for the value of the field of the reference `r`.
    pub fn sql(self) -> &'static str {
        match self {
            Field::Title => "r.title",
            Field::ItemType => "r.item_type",
            Field::Creators => CREATORS_SQL,
            Field::Year => YEAR_SQL,
            Field::Date => "r.date",
            Field::PublicationTitle => "r.publication_title",
            Field::Status => "r.status",
            Field::Doi => "r.doi",
            Field::CitationKey => "r.citation_key",
            Field::Tags => TAGS_SQL,
            Field::Collections => COLLECTIONS_SQL,
            Field::Attachments => ATTACHMENTS_SQL,
            Field::DateAdded => "r.created_at",
            Field::LastEdited => "r.updated_at",
            Field::Verification => VERIFICATION_SQL,
            Field::RetractionNotice => RETRACTION_SQL,
            Field::SourceNotes => SOURCE_NOTES_SQL,
        }
    }
}

/// The field a property of the References database shows, or `None` for a property the user
/// added.
pub fn field_of(database_id: &str, property_id: &str) -> Option<Field> {
    property_id
        .strip_prefix(database_id)?
        .strip_prefix(':')
        .and_then(Field::from_key)
}

/// SQL for the value of a user-added property of the reference `r`. Both arguments are
/// placeholders.
pub fn custom_cell_sql(path: &str, property: &str) -> String {
    format!(
        "(SELECT json_extract(p.value_json, {path}) FROM reference_custom_property p \
         WHERE p.reference_id = r.id AND p.property_id = {property})"
    )
}

/// The kinds of property a user can add to references. Calculated and relational kinds read
/// the `row` table, which references are not stored in.
pub fn check_new_property_kind(database: &Database, kind: PropertyKind) -> Result<(), AppError> {
    if !is_references_database(database) {
        return Ok(());
    }
    if matches!(
        kind,
        PropertyKind::Formula
            | PropertyKind::Relation
            | PropertyKind::Rollup
            | PropertyKind::Files
            | PropertyKind::Id
            | PropertyKind::CreatedTime
            | PropertyKind::LastEditedTime
    ) {
        return Err(AppError::Validation(format!(
            "A {} property cannot be added to References yet. Use text, number, select, date, \
             checkbox, rating or another simple type.",
            kind.as_str().replace('_', " ")
        )));
    }
    Ok(())
}

struct DefaultView {
    slug: &'static str,
    name: &'static str,
    filter: Option<&'static str>,
    sort: &'static str,
    group: Option<&'static str>,
    layout: &'static str,
}

/// The columns Phase 2's library table showed, in its order and widths.
const LIBRARY_LAYOUT: &str = r#"{"hidden":["@date","@doi","@citation_key","@collections","@last_edited"],"order":["@title","@item_type","@creators","@year","@publication_title","@tags","@status","@verification","@retraction","@source_notes","@date_added","@attachments"],"widths":{"@title":320,"@item_type":110,"@creators":180,"@year":70,"@publication_title":160,"@tags":150,"@status":110,"@verification":180,"@retraction":150,"@source_notes":130,"@date_added":110,"@attachments":48}}"#;
/// The "By status" view left out the date added.
const LIBRARY_LAYOUT_BY_STATUS: &str = r#"{"hidden":["@date","@doi","@citation_key","@collections","@last_edited","@date_added"],"order":["@title","@item_type","@creators","@year","@publication_title","@tags","@status","@verification","@retraction","@source_notes","@date_added","@attachments"],"widths":{"@title":320,"@item_type":110,"@creators":180,"@year":70,"@publication_title":160,"@tags":150,"@status":110,"@verification":180,"@retraction":150,"@source_notes":130,"@date_added":110,"@attachments":48}}"#;

/// The library views Phase 2 started with. `@field` stands for the property id of the field.
const DEFAULT_VIEWS: [DefaultView; 4] = [
    DefaultView {
        slug: "view-all",
        name: "All items",
        filter: None,
        sort: r#"[{"propertyId":"@date_added","direction":"desc"}]"#,
        group: None,
        layout: LIBRARY_LAYOUT,
    },
    DefaultView {
        slug: "view-to-read",
        name: "To read",
        filter: Some(
            r#"{"kind":"group","logic":"and","filters":[{"kind":"condition","propertyId":"@status","operator":"equals","value":"to_read"}]}"#,
        ),
        sort: r#"[{"propertyId":"@date_added","direction":"desc"}]"#,
        group: None,
        layout: LIBRARY_LAYOUT,
    },
    DefaultView {
        slug: "view-reading",
        name: "Reading",
        filter: Some(
            r#"{"kind":"group","logic":"and","filters":[{"kind":"condition","propertyId":"@status","operator":"equals","value":"reading"}]}"#,
        ),
        sort: r#"[{"propertyId":"@date_added","direction":"desc"}]"#,
        group: None,
        layout: LIBRARY_LAYOUT,
    },
    DefaultView {
        slug: "view-by-status",
        name: "By status",
        filter: None,
        sort: r#"[{"propertyId":"@title","direction":"asc"}]"#,
        group: Some(r#"{"propertyId":"@status","direction":"asc"}"#),
        layout: LIBRARY_LAYOUT_BY_STATUS,
    },
];

/// Creates the References database of a workspace, with its system properties and the default
/// views, if it does not exist yet. Safe to call again: it never changes what is there.
pub fn ensure_references_database(
    conn: &Connection,
    workspace_id: &str,
) -> Result<Database, AppError> {
    let workspace_exists: bool = conn
        .prepare("SELECT 1 FROM workspace WHERE id = ?1 AND deleted_at IS NULL")?
        .exists(params![workspace_id])?;
    if !workspace_exists {
        return Err(AppError::NotFound {
            entity: "workspace",
            id: workspace_id.to_string(),
        });
    }
    let id = references_database_id(workspace_id);
    let now = now_rfc3339();
    let created = conn.execute(
        "INSERT OR IGNORE INTO database \
         (id, workspace_id, name, description, is_builtin, icon, created_at, updated_at, hlc) \
         VALUES (?1, ?2, 'References', 'Your reference library', 1, 'book-open', ?3, ?3, ?4)",
        params![id, workspace_id, now, generate_hlc(NODE_ID)],
    )? > 0;
    for field in Field::ALL {
        conn.execute(
            "INSERT OR IGNORE INTO property \
             (id, workspace_id, database_id, name, property_type, config, is_system, position, \
              created_at, updated_at, hlc) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, ?7, ?8, ?8, ?9)",
            params![
                format!("{id}:{}", field.key()),
                workspace_id,
                id,
                field.name(),
                field.kind(),
                field.config(),
                field.position(),
                now,
                generate_hlc(NODE_ID)
            ],
        )?;
    }
    if created {
        for (index, view) in DEFAULT_VIEWS.iter().enumerate() {
            let resolve = |text: &str| {
                let mut out = text.to_string();
                for field in Field::ALL {
                    out = out.replace(
                        &format!("\"@{}\"", field.key()),
                        &format!("\"{id}:{}\"", field.key()),
                    );
                }
                out
            };
            conn.execute(
                "INSERT OR IGNORE INTO view \
                 (id, workspace_id, database_id, name, view_type, filter_query, sort_query, \
                  group_by, layout_config, position, created_at, updated_at, hlc) \
                 VALUES (?1, ?2, ?3, ?4, 'table', ?5, ?6, ?7, ?8, ?9, ?10, ?10, ?11)",
                params![
                    format!("{id}:{}", view.slug),
                    workspace_id,
                    id,
                    view.name,
                    view.filter.map(resolve),
                    resolve(view.sort),
                    view.group.map(resolve),
                    resolve(view.layout),
                    (index + 1) as f64,
                    now,
                    generate_hlc(NODE_ID)
                ],
            )?;
        }
    }
    fetch_database(conn, &id)
}

/// Lists the current tags and collections as the options of their properties.
fn decorate(
    conn: &Connection,
    database: &Database,
    properties: &mut [Property],
) -> Result<(), AppError> {
    for property in properties.iter_mut() {
        let sql = match field_of(&database.id, &property.id) {
            Some(Field::Tags) => {
                "SELECT id, name FROM tag WHERE workspace_id = ?1 AND deleted_at IS NULL \
                 ORDER BY name COLLATE NOCASE"
            }
            Some(Field::Collections) => {
                "SELECT id, name FROM collection WHERE workspace_id = ?1 AND deleted_at IS NULL \
                 ORDER BY name COLLATE NOCASE"
            }
            _ => continue,
        };
        let mut stmt = conn.prepare(sql)?;
        let options = stmt
            .query_map(params![database.workspace_id], |r| {
                let id: String = r.get(0)?;
                let name: String = r.get(1)?;
                Ok(serde_json::json!({ "id": id, "name": name, "color": "default" }))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        property.config =
            Some(serde_json::json!({ "readOnly": true, "options": options }).to_string());
    }
    Ok(())
}

/// Answers database queries about the References database from the reference tables.
pub struct ReferenceProjection;

impl DatabaseProvider for ReferenceProjection {
    fn handles(&self, database: &Database) -> bool {
        is_references_database(database)
    }

    fn decorate_properties(
        &self,
        conn: &Connection,
        database: &Database,
        properties: &mut Vec<Property>,
    ) -> Result<(), AppError> {
        decorate(conn, database, properties)
    }

    fn query(
        &self,
        conn: &Connection,
        database: &Database,
        spec: &QuerySpec,
    ) -> Result<QueryResult, AppError> {
        let mut properties = load_properties(conn, &database.id)?;
        decorate(conn, database, &mut properties)?;
        run_query_on(
            conn,
            RowSource::References(database),
            &database.id,
            &properties,
            spec,
        )
    }
}

const CELL_FIELDS: [Field; 15] = [
    Field::Title,
    Field::ItemType,
    Field::Creators,
    Field::Year,
    Field::Date,
    Field::PublicationTitle,
    Field::Status,
    Field::Doi,
    Field::CitationKey,
    Field::Tags,
    Field::Collections,
    Field::Attachments,
    Field::Verification,
    Field::RetractionNotice,
    Field::SourceNotes,
];

/// A row that holds only its id, to be filled by [`hydrate_rows`].
pub(crate) fn bare_row(id: String, database_id: &str) -> DatabaseRow {
    DatabaseRow {
        id,
        workspace_id: String::new(),
        database_id: database_id.to_string(),
        page_id: None,
        values_json: "{}".to_string(),
        created_at: String::new(),
        updated_at: String::new(),
        deleted_at: None,
        hlc: String::new(),
    }
}

/// Fills reference rows that hold only an id: their timestamps, the system properties from the
/// reference tables and the user-added properties from `reference_custom_property`.
pub(crate) fn hydrate_rows(
    conn: &Connection,
    database: &Database,
    properties: &[Property],
    rows: &mut [DatabaseRow],
) -> Result<(), AppError> {
    if rows.is_empty() {
        return Ok(());
    }
    let ids = Value::Array(rows.iter().map(|r| Value::String(r.id.clone())).collect()).to_string();
    let columns: Vec<&str> = CELL_FIELDS.iter().map(|f| f.sql()).collect();
    let mut cells: HashMap<String, Map<String, Value>> = HashMap::with_capacity(rows.len());
    // Workspace, created, updated and hlc of each reference.
    let mut meta: HashMap<String, [String; 4]> = HashMap::with_capacity(rows.len());
    {
        let mut stmt = conn.prepare(&format!(
            "SELECT r.id, r.workspace_id, r.created_at, r.updated_at, r.hlc, {} FROM reference r              WHERE r.id IN (SELECT value FROM json_each(?1))",
            columns.join(", ")
        ))?;
        let mut found = stmt.query(params![ids])?;
        while let Some(row) = found.next()? {
            let id: String = row.get(0)?;
            meta.insert(
                id.clone(),
                [row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?],
            );
            let mut map = Map::new();
            for (index, field) in CELL_FIELDS.iter().enumerate() {
                let value: SqlValue = row.get(index + 5)?;
                let cell = match (field, value) {
                    (_, SqlValue::Null) => continue,
                    (Field::Tags | Field::Collections, SqlValue::Text(json)) => {
                        match serde_json::from_str::<Value>(&json) {
                            Ok(Value::Array(items)) if !items.is_empty() => Value::Array(items),
                            _ => continue,
                        }
                    }
                    (_, SqlValue::Text(text)) if text.is_empty() => continue,
                    (_, SqlValue::Text(text)) => Value::String(text),
                    (_, SqlValue::Integer(n)) => Value::from(n),
                    (_, SqlValue::Real(n)) => {
                        serde_json::Number::from_f64(n).map_or(Value::Null, Value::Number)
                    }
                    (_, SqlValue::Blob(_)) => continue,
                };
                map.insert(format!("{}:{}", database.id, field.key()), cell);
            }
            cells.insert(id, map);
        }
    }
    let known: HashSet<&str> = properties.iter().map(|p| p.id.as_str()).collect();
    {
        let mut stmt = conn.prepare(
            "SELECT reference_id, property_id, value_json FROM reference_custom_property \
             WHERE reference_id IN (SELECT value FROM json_each(?1))",
        )?;
        let mut found = stmt.query(params![ids])?;
        while let Some(row) = found.next()? {
            let (reference_id, property_id, json): (String, String, String) =
                (row.get(0)?, row.get(1)?, row.get(2)?);
            if !known.contains(property_id.as_str()) {
                continue;
            }
            if let Ok(value) = serde_json::from_str::<Value>(&json) {
                if !value.is_null() {
                    cells
                        .entry(reference_id)
                        .or_default()
                        .insert(property_id, value);
                }
            }
        }
    }
    for row in rows {
        if let Some([workspace_id, created_at, updated_at, hlc]) = meta.remove(&row.id) {
            row.workspace_id = workspace_id;
            row.created_at = created_at;
            row.updated_at = updated_at;
            row.hlc = hlc;
        }
        let map = cells.remove(&row.id).unwrap_or_default();
        row.values_json = Value::Object(map).to_string();
    }
    Ok(())
}

/// The References database a reference belongs to, if the reference exists.
pub(crate) fn database_of_reference(
    conn: &Connection,
    reference_id: &str,
) -> Result<Option<Database>, AppError> {
    let workspace_id: Option<String> = conn
        .query_row(
            "SELECT workspace_id FROM reference WHERE id = ?1 AND deleted_at IS NULL",
            params![reference_id],
            |r| r.get(0),
        )
        .optional()?;
    match workspace_id {
        None => Ok(None),
        Some(workspace_id) => match fetch_database(conn, &references_database_id(&workspace_id)) {
            Ok(database) => Ok(Some(database)),
            Err(AppError::NotFound { .. }) => Ok(None),
            Err(other) => Err(other),
        },
    }
}

/// One reference as a row of the References database.
pub(crate) fn get_row(
    conn: &Connection,
    database: &Database,
    reference_id: &str,
) -> Result<DatabaseRow, AppError> {
    let mut rows = vec![conn
        .query_row(
            "SELECT id, workspace_id, ?2, NULL, '{}', created_at, updated_at, NULL, hlc \
             FROM reference WHERE id = ?1 AND workspace_id = ?3 AND deleted_at IS NULL",
            params![reference_id, database.id, database.workspace_id],
            crate::db::databases::row_from_row,
        )
        .optional()?
        .ok_or_else(|| AppError::NotFound {
            entity: "row",
            id: reference_id.to_string(),
        })?];
    let properties = load_properties(conn, &database.id)?;
    hydrate_rows(conn, database, &properties, &mut rows)?;
    rows.pop()
        .ok_or_else(|| AppError::Internal("A row went missing.".to_string()))
}

fn read_only_error(name: &str) -> AppError {
    AppError::Validation(format!(
        "'{name}' is calculated from the reference and cannot be edited in the table. \
         Open the item to change it."
    ))
}

/// Applies edits to a reference row. Built-in properties update the reference; properties the
/// user added update `reference_custom_property`.
pub(crate) fn update_row(
    conn: &Connection,
    database: &Database,
    reference_id: &str,
    values: &Map<String, Value>,
) -> Result<DatabaseRow, AppError> {
    let properties = load_properties(conn, &database.id)?;
    for property_id in values.keys() {
        let property = properties
            .iter()
            .find(|p| &p.id == property_id)
            .ok_or_else(|| AppError::NotFound {
                entity: "property",
                id: property_id.clone(),
            })?;
        if let Some(field) = field_of(&database.id, property_id) {
            if !field.writable() {
                return Err(read_only_error(&property.name));
            }
        }
    }
    let validated = validate_values(conn, &database.workspace_id, &properties, values)?;

    let mut columns: Vec<(&str, SqlValue)> = Vec::new();
    let mut doi_change: Option<String> = None;
    let mut custom: Vec<(String, Value)> = Vec::new();
    for (property_id, value) in validated {
        let text = value.as_str().map(|s| s.trim().to_string());
        match field_of(&database.id, &property_id) {
            Some(Field::Title) => match text {
                Some(title) if !title.is_empty() => {
                    columns.push(("title", SqlValue::Text(title)));
                }
                _ => {
                    return Err(AppError::Validation(
                        "A reference needs a title. Type one, or undo your change.".to_string(),
                    ))
                }
            },
            Some(Field::ItemType) => match text {
                Some(item_type) if !item_type.is_empty() => {
                    columns.push(("item_type", SqlValue::Text(item_type)));
                }
                _ => {
                    return Err(AppError::Validation(
                        "A reference needs an item type. Choose one from the list.".to_string(),
                    ))
                }
            },
            Some(Field::Status) => columns.push((
                "status",
                SqlValue::Text(text.unwrap_or_else(|| "to_read".to_string())),
            )),
            Some(Field::Date) => columns.push(("date", optional_text(text))),
            Some(Field::PublicationTitle) => {
                columns.push(("publication_title", optional_text(text)));
            }
            Some(Field::CitationKey) => columns.push(("citation_key", optional_text(text))),
            Some(Field::Doi) => {
                doi_change = Some(text.clone().unwrap_or_default());
                columns.push(("doi", optional_text(text)));
            }
            Some(_) => return Err(read_only_error(&property_id)),
            None => custom.push((property_id, value)),
        }
    }

    let now = now_rfc3339();
    for (property_id, value) in &custom {
        if value.is_null() {
            conn.execute(
                "DELETE FROM reference_custom_property WHERE reference_id = ?1 AND property_id = ?2",
                params![reference_id, property_id],
            )?;
        } else {
            conn.execute(
                "INSERT INTO reference_custom_property \
                 (id, workspace_id, reference_id, property_id, value_json, created_at, updated_at, hlc) \
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6, ?7) \
                 ON CONFLICT(reference_id, property_id) DO UPDATE SET \
                 value_json = excluded.value_json, updated_at = excluded.updated_at, hlc = excluded.hlc",
                params![
                    generate_uuidv7(),
                    database.workspace_id,
                    reference_id,
                    property_id,
                    value.to_string(),
                    now,
                    generate_hlc(NODE_ID)
                ],
            )?;
        }
    }

    // Edits to custom properties never write to the reference tables: they are kept in
    // `reference_custom_property` only. The reference is updated only when one of its own fields
    // changed.
    if !columns.is_empty() {
        // Column names come from the fixed list above, never from the caller.
        let mut sql = String::from("UPDATE reference SET ");
        let mut bound: Vec<SqlValue> = Vec::new();
        for (column, value) in columns {
            bound.push(value);
            sql.push_str(&format!("{column} = ?{}, ", bound.len()));
        }
        bound.push(SqlValue::Text(now.clone()));
        sql.push_str(&format!("updated_at = ?{}, ", bound.len()));
        bound.push(SqlValue::Text(generate_hlc(NODE_ID)));
        sql.push_str(&format!("hlc = ?{} ", bound.len()));
        bound.push(SqlValue::Text(reference_id.to_string()));
        sql.push_str(&format!(
            "WHERE id = ?{} AND deleted_at IS NULL",
            bound.len()
        ));
        let changed = conn.execute(&sql, params_from_iter(bound.iter()))?;
        if changed == 0 {
            return Err(AppError::NotFound {
                entity: "row",
                id: reference_id.to_string(),
            });
        }
    } else {
        let exists: bool = conn
            .prepare("SELECT 1 FROM reference WHERE id = ?1 AND deleted_at IS NULL")?
            .exists(params![reference_id])?;
        if !exists {
            return Err(AppError::NotFound {
                entity: "row",
                id: reference_id.to_string(),
            });
        }
    }
    if let Some(doi) = doi_change {
        crate::db::references::sync_identifier(
            conn,
            &database.workspace_id,
            reference_id,
            "doi",
            &doi,
            &now,
        )?;
    }
    get_row(conn, database, reference_id)
}

fn optional_text(text: Option<String>) -> SqlValue {
    match text {
        Some(t) if !t.is_empty() => SqlValue::Text(t),
        _ => SqlValue::Null,
    }
}

/// Adds a reference, for a row added in a view of the References database.
pub(crate) fn create_row(
    conn: &Connection,
    database: &Database,
    values: &Map<String, Value>,
) -> Result<DatabaseRow, AppError> {
    let id = generate_uuidv7();
    let now = now_rfc3339();
    conn.execute(
        "INSERT INTO reference (id, workspace_id, item_type, title, status, created_at, \
         updated_at, hlc) VALUES (?1, ?2, 'journalArticle', 'Untitled', 'to_read', ?3, ?3, ?4)",
        params![id, database.workspace_id, now, generate_hlc(NODE_ID)],
    )?;
    if values.is_empty() {
        get_row(conn, database, &id)
    } else {
        update_row(conn, database, &id, values)
    }
}

/// Moves a reference to the trash, like deleting it in the item panel.
pub(crate) fn delete_row(conn: &Connection, reference_id: &str) -> Result<(), AppError> {
    let changed = conn.execute(
        "UPDATE reference SET deleted_at = ?1, hlc = ?2 WHERE id = ?3 AND deleted_at IS NULL",
        params![now_rfc3339(), generate_hlc(NODE_ID), reference_id],
    )?;
    if changed == 0 {
        return Err(AppError::NotFound {
            entity: "row",
            id: reference_id.to_string(),
        });
    }
    Ok(())
}
