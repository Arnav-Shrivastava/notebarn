// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Database {
    pub id: String,
    pub workspace_id: String,
    pub page_id: Option<String>,
    pub name: String,
    pub description: Option<String>,
    pub is_builtin: bool,
    pub icon: Option<String>,
    pub cover_url: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
    pub hlc: String,
}

/// A literature-review database and how many papers it started with.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct LiteratureReview {
    pub database: Database,
    pub row_count: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Property {
    pub id: String,
    pub workspace_id: String,
    pub database_id: String,
    pub name: String,
    pub property_type: String,
    pub config: Option<String>,
    pub is_system: bool,
    pub description: Option<String>,
    pub position: f64,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
    pub hlc: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseRow {
    pub id: String,
    pub workspace_id: String,
    pub database_id: String,
    pub page_id: Option<String>,
    pub values_json: String,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
    pub hlc: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseView {
    pub id: String,
    pub workspace_id: String,
    pub database_id: String,
    pub name: String,
    pub view_type: String,
    pub filter_query: Option<String>,
    pub sort_query: Option<String>,
    pub group_by: Option<String>,
    pub layout_config: Option<String>,
    pub position: f64,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
    pub hlc: String,
}

// Inputs

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CreateDatabaseInput {
    pub workspace_id: String,
    pub name: String,
    #[ts(type = "string | null", optional)]
    pub description: Option<String>,
    #[ts(type = "string | null", optional)]
    pub icon: Option<String>,
    #[ts(type = "string | null", optional)]
    pub page_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct UpdateDatabaseInput {
    #[ts(type = "string | null", optional)]
    pub name: Option<String>,
    #[ts(type = "string | null", optional)]
    pub description: Option<String>,
    #[ts(type = "string | null", optional)]
    pub icon: Option<String>,
    #[ts(type = "string | null", optional)]
    pub cover_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CreatePropertyInput {
    pub database_id: String,
    pub name: String,
    /// One of the property types listed in `docs/database-engine.md`.
    pub property_type: String,
    /// Type-specific settings as a JSON object string, for example the options of a select.
    #[ts(type = "string | null", optional)]
    pub config: Option<String>,
    #[ts(type = "string | null", optional)]
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct UpdatePropertyInput {
    #[ts(type = "string | null", optional)]
    pub name: Option<String>,
    #[ts(type = "string | null", optional)]
    pub config: Option<String>,
    #[ts(type = "string | null", optional)]
    pub description: Option<String>,
    #[ts(type = "number | null", optional)]
    pub position: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CreateRowInput {
    pub database_id: String,
    /// Cell values keyed by property id.
    #[ts(type = "Record<string, unknown>", optional)]
    pub values: Option<serde_json::Map<String, serde_json::Value>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct UpdateRowInput {
    /// Cell values to change, keyed by property id. `null` clears a cell.
    #[ts(type = "Record<string, unknown>")]
    pub values: serde_json::Map<String, serde_json::Value>,
}

// Query

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum FilterLogic {
    And,
    Or,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum FilterOperator {
    Equals,
    NotEquals,
    Contains,
    NotContains,
    StartsWith,
    EndsWith,
    IsEmpty,
    IsNotEmpty,
    GreaterThan,
    GreaterThanOrEqual,
    LessThan,
    LessThanOrEqual,
    /// Inclusive range; the value is a two-element array `[from, to]`.
    IsBetween,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum FilterNode {
    Group {
        logic: FilterLogic,
        filters: Vec<FilterNode>,
    },
    Condition {
        #[serde(rename = "propertyId")]
        property_id: String,
        operator: FilterOperator,
        #[serde(default)]
        #[ts(type = "unknown", optional)]
        value: Option<serde_json::Value>,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum SortDirection {
    Asc,
    Desc,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SortSpec {
    pub property_id: String,
    pub direction: SortDirection,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct GroupSpec {
    pub property_id: String,
    pub direction: SortDirection,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum AggregateOp {
    Count,
    CountEmpty,
    CountNotEmpty,
    CountUnique,
    Sum,
    Average,
    Min,
    Max,
    PercentChecked,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AggregateSpec {
    pub property_id: String,
    pub op: AggregateOp,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct QuerySpec {
    #[serde(default)]
    #[ts(type = "FilterNode | null", optional)]
    pub filter: Option<FilterNode>,
    #[serde(default)]
    pub sorts: Vec<SortSpec>,
    #[serde(default)]
    #[ts(type = "GroupSpec | null", optional)]
    pub group_by: Option<GroupSpec>,
    #[serde(default)]
    pub aggregates: Vec<AggregateSpec>,
    #[serde(default)]
    #[ts(type = "number | null", optional)]
    pub limit: Option<i64>,
    #[serde(default)]
    #[ts(type = "number | null", optional)]
    pub offset: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct GroupSummary {
    /// The grouping value (an option id, a date, a number); `null` is the "no value" group.
    #[ts(type = "unknown")]
    pub key: serde_json::Value,
    /// Rows in this group across the whole filtered result, not just the returned page.
    pub count: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AggregateResult {
    pub property_id: String,
    pub op: AggregateOp,
    #[ts(type = "unknown")]
    pub value: serde_json::Value,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct QueryResult {
    pub rows: Vec<DatabaseRow>,
    /// Rows matching the filter, ignoring `limit` and `offset`.
    pub total: i64,
    pub groups: Vec<GroupSummary>,
    pub aggregates: Vec<AggregateResult>,
}

// Relations and rollups

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum RollupCalculation {
    /// Number of related rows.
    Count,
    Sum,
    Average,
    Min,
    Max,
    /// The distinct values of the property across related rows.
    Unique,
    /// Percentage of related rows whose checkbox is checked.
    PercentChecked,
    Earliest,
    Latest,
}

impl RollupCalculation {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Count => "count",
            Self::Sum => "sum",
            Self::Average => "average",
            Self::Min => "min",
            Self::Max => "max",
            Self::Unique => "unique",
            Self::PercentChecked => "percent_checked",
            Self::Earliest => "earliest",
            Self::Latest => "latest",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        Some(match raw {
            "count" => Self::Count,
            "sum" => Self::Sum,
            "average" => Self::Average,
            "min" => Self::Min,
            "max" => Self::Max,
            "unique" => Self::Unique,
            "percent_checked" => Self::PercentChecked,
            "earliest" => Self::Earliest,
            "latest" => Self::Latest,
            _ => return None,
        })
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CreateRelationPropertyInput {
    pub database_id: String,
    pub name: String,
    pub target_database_id: String,
    /// Also add a property to the target database that shows the links from the other side.
    pub two_way: bool,
    /// Name of that property. Defaults to the name of this database.
    #[ts(type = "string | null", optional)]
    pub two_way_name: Option<String>,
    #[ts(type = "string | null", optional)]
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CreateRollupPropertyInput {
    pub database_id: String,
    pub name: String,
    /// The relation property of this database to follow.
    pub relation_property_id: String,
    /// The property of the related rows to calculate over.
    pub target_property_id: String,
    pub calculation: RollupCalculation,
    #[ts(type = "string | null", optional)]
    pub description: Option<String>,
}

// Views

pub const VIEW_TYPES: [&str; 6] = ["table", "board", "list", "gallery", "calendar", "timeline"];

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CreateViewInput {
    pub database_id: String,
    pub name: String,
    /// `table`, `board`, `list`, `gallery`, `calendar` or `timeline`.
    pub view_type: String,
    /// A `FilterNode` as JSON.
    #[ts(type = "string | null", optional)]
    pub filter_query: Option<String>,
    /// A list of `SortSpec` as JSON.
    #[ts(type = "string | null", optional)]
    pub sort_query: Option<String>,
    /// A `GroupSpec` as JSON.
    #[ts(type = "string | null", optional)]
    pub group_by: Option<String>,
    /// Layout settings as a JSON object: visible properties, column widths, card size, and so on.
    #[ts(type = "string | null", optional)]
    pub layout_config: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct UpdateViewInput {
    #[ts(type = "string | null", optional)]
    pub name: Option<String>,
    #[ts(type = "string | null", optional)]
    pub view_type: Option<String>,
    /// An empty string clears the filter.
    #[ts(type = "string | null", optional)]
    pub filter_query: Option<String>,
    /// An empty string clears the sorts.
    #[ts(type = "string | null", optional)]
    pub sort_query: Option<String>,
    /// An empty string clears the grouping.
    #[ts(type = "string | null", optional)]
    pub group_by: Option<String>,
    #[ts(type = "string | null", optional)]
    pub layout_config: Option<String>,
    #[ts(type = "number | null", optional)]
    pub position: Option<f64>,
}
