// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Query engine for databases: nested AND/OR filters, multi-column sorts, grouping, aggregates
//! and pagination, compiled to one parameterised SQLite query per request.
//!
//! Safety rule: no user-supplied text is ever concatenated into SQL. Property ids are looked up
//! in the database's own property list before use, and every filter value, JSON path, option id
//! and page size is passed as a bound parameter.

use crate::db::computed::{evaluate_formulas, is_formula, ComputeRow, FormulaOutcome};
use crate::db::databases::{fetch_database, load_properties, row_from_row};
use crate::db::projections::canvas_selection::{self, CanvasSource};
use crate::db::projections::references::{self, Field as ReferenceField};
use crate::db::property_types::PropertyKind;
use crate::db::relations::attach_relation_ids;
use crate::db::rollups::{calculation_of, result_of, rollup_cells, RollupResult};
use crate::db::Db;
use crate::error::AppError;
use crate::formula::FType;
use crate::models::{
    AggregateOp, AggregateResult, AggregateSpec, Database, DatabaseRow, FilterLogic, FilterNode,
    FilterOperator, GroupSpec, GroupSummary, Property, QueryResult, QuerySpec, SortDirection,
    SortSpec,
};
use rusqlite::types::Value as SqlValue;
use rusqlite::{params, params_from_iter, Connection};
use serde_json::{Map, Value};
use std::collections::{HashMap, HashSet};

/// Calculated cells by row id, then property id.
pub(crate) type CellMap = HashMap<String, Map<String, Value>>;

pub const DEFAULT_PAGE_SIZE: i64 = 100;
pub const MAX_PAGE_SIZE: i64 = 20_000;
const MAX_FILTER_DEPTH: usize = 8;
const MAX_FILTER_CONDITIONS: usize = 100;
const MAX_SORTS: usize = 8;
const MAX_AGGREGATES: usize = 50;

/// A source of database rows that is not the generic `row` table, such as the built-in
/// References database that reads from the reference tables without copying them.
pub trait DatabaseProvider: Send + Sync {
    /// Whether this provider answers for the database.
    fn handles(&self, database: &Database) -> bool;
    /// Adjusts the stored properties of the database, for example to list the current tags as
    /// the options of a select. The default leaves them as stored.
    fn decorate_properties(
        &self,
        _conn: &Connection,
        _database: &Database,
        _properties: &mut Vec<Property>,
    ) -> Result<(), AppError> {
        Ok(())
    }
    /// Runs a query against the virtual rows.
    fn query(
        &self,
        conn: &Connection,
        database: &Database,
        spec: &QuerySpec,
    ) -> Result<QueryResult, AppError>;
}

/// Providers shipped with the app.
pub fn builtin_providers() -> &'static [&'static dyn DatabaseProvider] {
    &[
        &references::ReferenceProjection,
        &canvas_selection::CanvasSelectionProjection,
    ]
}

/// Where the rows of a query are read from.
#[derive(Clone, Copy)]
pub(crate) enum RowSource<'a> {
    /// The generic `row` table.
    Rows,
    /// The reference tables, as the built-in References database of a workspace.
    References(&'a Database),
    /// Some items of a canvas, as a read-only table. Every property is a calculated value.
    Canvas(&'a CanvasSource<'a>),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Category {
    Text,
    Number,
    Bool,
    Choice,
    Multi,
    /// Stored as ISO text; compared by prefix so a day matches every time on that day.
    Date,
    /// Links to rows of another database, kept in `row_relation` instead of the cell.
    Relation,
}

fn category_of(kind: PropertyKind, name: &str) -> Result<Category, AppError> {
    Ok(match kind {
        PropertyKind::Title
        | PropertyKind::Text
        | PropertyKind::Url
        | PropertyKind::Email
        | PropertyKind::Phone
        | PropertyKind::Citation
        | PropertyKind::PageRange
        | PropertyKind::Doi => Category::Text,
        PropertyKind::Number | PropertyKind::Rating | PropertyKind::Id => Category::Number,
        PropertyKind::Checkbox => Category::Bool,
        PropertyKind::Select | PropertyKind::Status => Category::Choice,
        PropertyKind::MultiSelect | PropertyKind::Files => Category::Multi,
        PropertyKind::Date | PropertyKind::CreatedTime | PropertyKind::LastEditedTime => {
            Category::Date
        }
        PropertyKind::Relation => Category::Relation,
        PropertyKind::Rollup | PropertyKind::Formula => {
            return Err(AppError::Validation(format!(
                "'{name}' is calculated and cannot be used here until it has been calculated."
            )))
        }
    })
}

fn invalid(message: impl Into<String>) -> AppError {
    AppError::Validation(message.into())
}

/// Collects bound parameters and hands out `?N` placeholders for them.
#[derive(Clone, Default)]
pub(crate) struct Binder {
    params: Vec<SqlValue>,
    /// Placeholder of the JSON path of each property already referenced.
    paths: HashMap<String, usize>,
}

impl Binder {
    pub(crate) fn bind(&mut self, value: SqlValue) -> String {
        self.params.push(value);
        format!("?{}", self.params.len())
    }
}

struct Column<'a> {
    property: &'a Property,
    kind: PropertyKind,
    category: Category,
    /// Set for calculated properties: the column of the temporary table holding their values.
    computed_index: Option<usize>,
    /// Set when the rows are references: the reference field a system property shows, or `None`
    /// for a property the user added, whose values live in `reference_custom_property`.
    reference: Option<Option<ReferenceField>>,
}

struct Schema<'a> {
    by_id: HashMap<&'a str, &'a Property>,
    /// Calculated properties of this query: column index and category of each.
    computed: HashMap<String, (usize, Category)>,
    source: RowSource<'a>,
}

impl<'a> Schema<'a> {
    fn new(
        properties: &'a [Property],
        computed: HashMap<String, (usize, Category)>,
        source: RowSource<'a>,
    ) -> Self {
        Self {
            by_id: properties.iter().map(|p| (p.id.as_str(), p)).collect(),
            computed,
            source,
        }
    }

    fn column(&self, property_id: &str) -> Result<Column<'a>, AppError> {
        let property = self.by_id.get(property_id).copied().ok_or_else(|| {
            invalid("A property used here no longer exists. Remove it from the view and try again.")
        })?;
        let kind = PropertyKind::parse(&property.property_type)?;
        if matches!(kind, PropertyKind::Formula | PropertyKind::Rollup) {
            let (index, category) = self.computed.get(property_id).copied().ok_or_else(|| {
                invalid(format!(
                    "'{}' cannot be used here because its {} has a problem. Open the property and fix it.",
                    property.name,
                    kind.as_str()
                ))
            })?;
            return Ok(Column {
                property,
                kind,
                category,
                computed_index: Some(index),
                reference: None,
            });
        }
        if let RowSource::Canvas(_) = self.source {
            // Every value of a selection table is calculated for the query.
            if let Some((index, category)) = self.computed.get(property_id).copied() {
                return Ok(Column {
                    property,
                    kind,
                    category,
                    computed_index: Some(index),
                    reference: None,
                });
            }
        }
        let category = category_of(kind, &property.name)?;
        let reference = match self.source {
            RowSource::Rows | RowSource::Canvas(_) => None,
            RowSource::References(database) => {
                Some(references::field_of(&database.id, &property.id))
            }
        };
        Ok(Column {
            property,
            kind,
            category,
            computed_index: None,
            reference,
        })
    }
}

fn category_of_type(t: &FType) -> Category {
    match t {
        FType::Number => Category::Number,
        FType::Bool => Category::Bool,
        FType::Date => Category::Date,
        FType::List(_) => Category::Multi,
        FType::Text | FType::Any => Category::Text,
    }
}

fn json_path(column: &Column<'_>, suffix: &str) -> Result<String, AppError> {
    let id = &column.property.id;
    if id.contains('"') || id.contains('\\') {
        return Err(invalid("This property cannot be queried."));
    }
    Ok(format!("$.\"{id}\"{suffix}"))
}

/// Placeholder of the JSON path of a cell, bound once per query and reused.
fn path_placeholder(
    b: &mut Binder,
    c: &Column<'_>,
    key: String,
    suffix: &str,
) -> Result<String, AppError> {
    if let Some(index) = b.paths.get(&key).copied() {
        return Ok(format!("?{index}"));
    }
    let placeholder = b.bind(SqlValue::Text(json_path(c, suffix)?));
    b.paths.insert(key, b.params.len());
    Ok(placeholder)
}

/// SQL for the value of one cell.
fn cell_expr(b: &mut Binder, c: &Column<'_>) -> Result<String, AppError> {
    if let Some(index) = c.computed_index {
        return Ok(format!("k.c{index}"));
    }
    if c.category == Category::Relation {
        return Err(invalid(format!(
            "'{}' links to other rows, so it can only be filtered by whether it is empty or contains a row.",
            c.property.name
        )));
    }
    match c.kind {
        PropertyKind::CreatedTime => return Ok("r.created_at".to_string()),
        PropertyKind::LastEditedTime => return Ok("r.updated_at".to_string()),
        _ => {}
    }
    let suffix = if c.category == Category::Date && c.kind == PropertyKind::Date {
        ".start"
    } else {
        ""
    };
    match c.reference {
        Some(Some(field)) => return Ok(field.sql().to_string()),
        Some(None) => {
            // A custom value is stored as the bare cell, not keyed by property id.
            let path = b.bind(SqlValue::Text(format!("${suffix}")));
            let property = b.bind(SqlValue::Text(c.property.id.clone()));
            return Ok(references::custom_cell_sql(&path, &property));
        }
        None => {}
    }
    let key = format!("{}{suffix}", c.property.id);
    let placeholder = path_placeholder(b, c, key, suffix)?;
    Ok(format!("json_extract(r.values_json, {placeholder})"))
}

/// SQL table-valued function listing the items of an array cell.
fn each_expr(b: &mut Binder, c: &Column<'_>) -> Result<String, AppError> {
    if c.computed_index.is_some() {
        return Err(invalid(format!(
            "'{}' does not support that filter. Choose a different filter for this property.",
            c.property.name
        )));
    }
    if c.reference.is_some() {
        return Ok(format!("json_each({})", cell_expr(b, c)?));
    }
    let key = c.property.id.clone();
    let placeholder = path_placeholder(b, c, key, "")?;
    Ok(format!("json_each(r.values_json, {placeholder})"))
}

fn sql_scalar(value: &Value, what: &str) -> Result<SqlValue, AppError> {
    match value {
        Value::String(s) => Ok(SqlValue::Text(s.clone())),
        Value::Bool(v) => Ok(SqlValue::Integer(i64::from(*v))),
        Value::Number(n) => match n.as_i64() {
            Some(i) => Ok(SqlValue::Integer(i)),
            None => n
                .as_f64()
                .filter(|f| f.is_finite())
                .map(SqlValue::Real)
                .ok_or_else(|| invalid(format!("{what} is not a valid number."))),
        },
        _ => Err(invalid(format!(
            "{what} must be text, a number or a checkbox value."
        ))),
    }
}

fn required_value<'v>(
    value: &'v Option<Value>,
    column: &Column<'_>,
) -> Result<&'v Value, AppError> {
    match value {
        Some(v) if !v.is_null() => Ok(v),
        _ => Err(invalid(format!(
            "The filter on '{}' needs a value.",
            column.property.name
        ))),
    }
}

/// Whether the row links to at least one live row through a relation property, optionally
/// to one particular row.
fn relation_exists(b: &mut Binder, c: &Column<'_>, target: Option<&str>) -> String {
    let property = b.bind(SqlValue::Text(c.property.id.clone()));
    let mut sql = format!(
        "EXISTS (SELECT 1 FROM row_relation x          JOIN row t ON t.id = x.target_row_id AND t.deleted_at IS NULL          WHERE x.property_id = {property} AND x.source_row_id = r.id AND x.deleted_at IS NULL"
    );
    if let Some(target) = target {
        let target = b.bind(SqlValue::Text(target.to_string()));
        sql.push_str(&format!(" AND x.target_row_id = {target}"));
    }
    sql.push(')');
    sql
}

fn is_empty_sql(b: &mut Binder, c: &Column<'_>) -> Result<String, AppError> {
    if c.category == Category::Relation {
        return Ok(format!("NOT {}", relation_exists(b, c, None)));
    }
    let expr = cell_expr(b, c)?;
    Ok(match c.category {
        Category::Text | Category::Choice | Category::Date => {
            format!("({expr} IS NULL OR {expr} = '')")
        }
        Category::Number => format!("{expr} IS NULL"),
        Category::Bool => format!("COALESCE({expr}, 0) = 0"),
        Category::Multi | Category::Relation => {
            format!("COALESCE(json_array_length({expr}), 0) = 0")
        }
    })
}

fn condition_sql(
    b: &mut Binder,
    schema: &Schema<'_>,
    property_id: &str,
    operator: FilterOperator,
    value: &Option<Value>,
) -> Result<String, AppError> {
    let c = schema.column(property_id)?;
    let name = &c.property.name;
    let unsupported = || {
        invalid(format!(
            "'{name}' does not support that filter. Choose a different filter for this property."
        ))
    };

    use FilterOperator as Op;
    if c.category == Category::Relation {
        return match operator {
            Op::IsEmpty => is_empty_sql(b, &c),
            Op::IsNotEmpty => Ok(relation_exists(b, &c, None)),
            Op::Contains | Op::NotContains => {
                let row_id = required_value(value, &c)?
                    .as_str()
                    .ok_or_else(|| invalid(format!("The filter on '{name}' needs a row.")))?;
                let linked = relation_exists(b, &c, Some(row_id));
                Ok(if operator == Op::Contains {
                    linked
                } else {
                    format!("NOT {linked}")
                })
            }
            _ => Err(unsupported()),
        };
    }
    match operator {
        Op::IsEmpty => is_empty_sql(b, &c),
        Op::IsNotEmpty => Ok(format!("NOT ({})", is_empty_sql(b, &c)?)),
        Op::Equals | Op::NotEquals => {
            let v = required_value(value, &c)?;
            let expr = cell_expr(b, &c)?;
            let positive = match c.category {
                Category::Text => {
                    let p = b.bind(sql_scalar(v, name)?);
                    format!("{expr} = {p} COLLATE NOCASE")
                }
                Category::Number => {
                    let p = b.bind(sql_scalar(v, name)?);
                    format!("{expr} = {p}")
                }
                Category::Bool => {
                    let wanted = v.as_bool().ok_or_else(|| {
                        invalid(format!(
                            "The filter on '{name}' needs checked or unchecked."
                        ))
                    })?;
                    format!("COALESCE({expr}, 0) = {}", i64::from(wanted))
                }
                Category::Choice => {
                    let p = b.bind(sql_scalar(v, name)?);
                    format!("{expr} = {p}")
                }
                Category::Date => {
                    let text = v
                        .as_str()
                        .ok_or_else(|| invalid(format!("The filter on '{name}' needs a date.")))?;
                    let p = b.bind(SqlValue::Text(crate::db::relative_dates::resolve(text)));
                    format!("substr({expr}, 1, length({p})) = {p}")
                }
                Category::Multi | Category::Relation => return Err(unsupported()),
            };
            if operator == Op::Equals {
                Ok(positive)
            } else {
                Ok(format!("({expr} IS NULL OR NOT ({positive}))"))
            }
        }
        Op::Contains | Op::NotContains => {
            let v = required_value(value, &c)?;
            let positive = match c.category {
                Category::Text => {
                    let expr = cell_expr(b, &c)?;
                    let p = b.bind(sql_scalar(v, name)?);
                    format!("instr(lower({expr}), lower({p})) > 0")
                }
                Category::Multi => {
                    if c.kind == PropertyKind::Files {
                        return Err(unsupported());
                    }
                    let each = each_expr(b, &c)?;
                    let p = b.bind(sql_scalar(v, name)?);
                    format!("EXISTS (SELECT 1 FROM {each} WHERE json_each.value = {p})")
                }
                _ => return Err(unsupported()),
            };
            if operator == Op::Contains {
                Ok(positive)
            } else {
                Ok(format!("NOT COALESCE({positive}, 0)"))
            }
        }
        Op::StartsWith | Op::EndsWith => {
            if c.category != Category::Text {
                return Err(unsupported());
            }
            let text = required_value(value, &c)?
                .as_str()
                .filter(|t| !t.is_empty())
                .ok_or_else(|| invalid(format!("The filter on '{name}' needs some text.")))?
                .to_string();
            let expr = cell_expr(b, &c)?;
            let p = b.bind(SqlValue::Text(text));
            Ok(if operator == Op::StartsWith {
                format!("lower(substr({expr}, 1, length({p}))) = lower({p})")
            } else {
                format!("lower(substr({expr}, -length({p}))) = lower({p})")
            })
        }
        Op::GreaterThan | Op::GreaterThanOrEqual | Op::LessThan | Op::LessThanOrEqual => {
            let v = required_value(value, &c)?;
            let symbol = match operator {
                Op::GreaterThan => ">",
                Op::GreaterThanOrEqual => ">=",
                Op::LessThan => "<",
                _ => "<=",
            };
            compare_sql(b, &c, symbol, v)
        }
        Op::IsBetween => {
            let pair = required_value(value, &c)?
                .as_array()
                .filter(|a| a.len() == 2)
                .ok_or_else(|| {
                    invalid(format!(
                        "The range filter on '{name}' needs a start and an end."
                    ))
                })?;
            let low = compare_sql(b, &c, ">=", &pair[0])?;
            let high = compare_sql(b, &c, "<=", &pair[1])?;
            Ok(format!("({low} AND {high})"))
        }
    }
}

fn compare_sql(
    b: &mut Binder,
    c: &Column<'_>,
    symbol: &str,
    value: &Value,
) -> Result<String, AppError> {
    let name = &c.property.name;
    match c.category {
        Category::Number => {
            if !value.is_number() {
                return Err(invalid(format!("The filter on '{name}' needs a number.")));
            }
            let expr = cell_expr(b, c)?;
            let p = b.bind(sql_scalar(value, name)?);
            Ok(format!("{expr} {symbol} {p}"))
        }
        Category::Text => {
            let text = value
                .as_str()
                .ok_or_else(|| invalid(format!("The filter on '{name}' needs text.")))?;
            let expr = cell_expr(b, c)?;
            let p = b.bind(SqlValue::Text(text.to_string()));
            Ok(format!("{expr} {symbol} {p} COLLATE NOCASE"))
        }
        Category::Date => {
            let text = value
                .as_str()
                .ok_or_else(|| invalid(format!("The filter on '{name}' needs a date.")))?;
            let expr = cell_expr(b, c)?;
            let p = b.bind(SqlValue::Text(crate::db::relative_dates::resolve(text)));
            Ok(format!("substr({expr}, 1, length({p})) {symbol} {p}"))
        }
        Category::Bool | Category::Choice | Category::Multi | Category::Relation => {
            Err(invalid(format!(
                "'{name}' does not support that filter. Choose a different filter for this property."
            )))
        }
    }
}

struct FilterBudget {
    conditions: usize,
}

fn filter_sql(
    b: &mut Binder,
    schema: &Schema<'_>,
    node: &FilterNode,
    depth: usize,
    budget: &mut FilterBudget,
) -> Result<Option<String>, AppError> {
    if depth > MAX_FILTER_DEPTH {
        return Err(invalid(format!(
            "Filters can be nested at most {MAX_FILTER_DEPTH} levels deep."
        )));
    }
    match node {
        FilterNode::Condition {
            property_id,
            operator,
            value,
        } => {
            budget.conditions += 1;
            if budget.conditions > MAX_FILTER_CONDITIONS {
                return Err(invalid(format!(
                    "A view can have at most {MAX_FILTER_CONDITIONS} filter conditions."
                )));
            }
            condition_sql(b, schema, property_id, *operator, value).map(Some)
        }
        FilterNode::Group { logic, filters } => {
            let mut parts = Vec::new();
            for child in filters {
                if let Some(sql) = filter_sql(b, schema, child, depth + 1, budget)? {
                    parts.push(sql);
                }
            }
            if parts.is_empty() {
                return Ok(None);
            }
            let joiner = match logic {
                FilterLogic::And => " AND ",
                FilterLogic::Or => " OR ",
            };
            Ok(Some(format!("({})", parts.join(joiner))))
        }
    }
}

/// Sort key that follows the order of the options of a select, not their alphabet.
fn choice_rank(b: &mut Binder, c: &Column<'_>, expr: &str) -> String {
    let ids = option_order(c.property.config.as_deref());
    if ids.is_empty() {
        return expr.to_string();
    }
    let mut sql = format!("CASE {expr}");
    for (rank, id) in ids.iter().enumerate() {
        let p = b.bind(SqlValue::Text(id.clone()));
        sql.push_str(&format!(" WHEN {p} THEN {rank}"));
    }
    sql.push_str(&format!(" ELSE {} END", ids.len()));
    sql
}

fn option_order(config: Option<&str>) -> Vec<String> {
    let Some(raw) = config else {
        return Vec::new();
    };
    let Ok(Value::Object(map)) = serde_json::from_str::<Value>(raw) else {
        return Vec::new();
    };
    map.get("options")
        .and_then(Value::as_array)
        .map(|options| {
            options
                .iter()
                .filter_map(|o| o.get("id").and_then(Value::as_str).map(str::to_string))
                .collect()
        })
        .unwrap_or_default()
}

fn direction_sql(direction: SortDirection) -> &'static str {
    match direction {
        SortDirection::Asc => "ASC",
        SortDirection::Desc => "DESC",
    }
}

/// `ORDER BY` terms for one property: empty cells always come last.
fn order_term(
    b: &mut Binder,
    c: &Column<'_>,
    direction: SortDirection,
) -> Result<String, AppError> {
    let expr = cell_expr(b, c)?;
    let key = match c.category {
        Category::Text => format!("{expr} COLLATE NOCASE"),
        Category::Number | Category::Date | Category::Bool => expr.clone(),
        Category::Choice => choice_rank(b, c, &expr),
        Category::Multi | Category::Relation => {
            return Err(invalid(format!(
                "'{}' cannot be used to sort or group because it holds several values.",
                c.property.name
            )))
        }
    };
    Ok(format!(
        "({expr} IS NULL), {key} {}",
        direction_sql(direction)
    ))
}

fn group_key_expr(b: &mut Binder, c: &Column<'_>) -> Result<String, AppError> {
    let expr = cell_expr(b, c)?;
    match c.category {
        Category::Bool => Ok(format!("COALESCE({expr}, 0)")),
        Category::Date => Ok(format!("substr({expr}, 1, 10)")),
        Category::Multi => Err(invalid(format!(
            "'{}' cannot be used to sort or group because it holds several values.",
            c.property.name
        ))),
        _ => Ok(expr),
    }
}

fn group_order_term(b: &mut Binder, c: &Column<'_>, key: &str, direction: SortDirection) -> String {
    let rank = if c.category == Category::Choice {
        choice_rank(b, c, key)
    } else {
        key.to_string()
    };
    format!("({key} IS NULL), {rank} {}", direction_sql(direction))
}

fn sql_to_json(value: SqlValue) -> Value {
    match value {
        SqlValue::Null => Value::Null,
        SqlValue::Integer(i) => Value::from(i),
        SqlValue::Real(f) => serde_json::Number::from_f64(f).map_or(Value::Null, Value::Number),
        SqlValue::Text(t) => Value::String(t),
        SqlValue::Blob(_) => Value::Null,
    }
}

fn aggregate_sql(
    b: &mut Binder,
    schema: &Schema<'_>,
    spec: &AggregateSpec,
) -> Result<String, AppError> {
    use AggregateOp as Op;
    let c = schema.column(&spec.property_id)?;
    let name = &c.property.name;
    let unsupported = || {
        invalid(format!(
            "'{name}' does not support that calculation. Choose a different one for this property."
        ))
    };
    if spec.op == Op::Count {
        return Ok("COUNT(*)".to_string());
    }
    let expr = cell_expr(b, &c)?;
    match spec.op {
        Op::Count => unreachable!("handled above"),
        Op::CountEmpty => {
            let empty = is_empty_sql(b, &c)?;
            Ok(format!("COALESCE(SUM(CASE WHEN {empty} THEN 1 ELSE 0 END), 0)"))
        }
        Op::CountNotEmpty => {
            let empty = is_empty_sql(b, &c)?;
            Ok(format!("COALESCE(SUM(CASE WHEN {empty} THEN 0 ELSE 1 END), 0)"))
        }
        Op::CountUnique => {
            if c.category == Category::Multi {
                return Err(unsupported());
            }
            Ok(format!("COUNT(DISTINCT {expr})"))
        }
        Op::Sum => match c.category {
            Category::Number => Ok(format!("COALESCE(SUM({expr}), 0)")),
            _ => Err(unsupported()),
        },
        Op::Average => match c.category {
            Category::Number => Ok(format!("AVG({expr})")),
            _ => Err(unsupported()),
        },
        Op::Min | Op::Max => {
            let func = if spec.op == Op::Min { "MIN" } else { "MAX" };
            match c.category {
                Category::Number | Category::Date => Ok(format!("{func}({expr})")),
                _ => Err(unsupported()),
            }
        }
        Op::PercentChecked => match c.category {
            Category::Bool => Ok(format!(
                "CASE WHEN COUNT(*) = 0 THEN 0.0 ELSE 100.0 * SUM(COALESCE({expr}, 0)) / COUNT(*) END"
            )),
            _ => Err(unsupported()),
        },
    }
}

/// Runs a query against a database. Virtual databases (built-ins) are answered by their provider.
pub fn query_rows(db: &Db, database_id: &str, spec: &QuerySpec) -> Result<QueryResult, AppError> {
    query_rows_with(db, database_id, spec, builtin_providers())
}

/// Like [`query_rows`] with an explicit provider list, so providers can be tested in isolation.
pub fn query_rows_with(
    db: &Db,
    database_id: &str,
    spec: &QuerySpec,
    providers: &[&dyn DatabaseProvider],
) -> Result<QueryResult, AppError> {
    let properties = {
        let looked_up = db.with_reader(|conn| {
            let database = fetch_database(conn, database_id)?;
            if let Some(provider) = providers.iter().find(|p| p.handles(&database)) {
                return provider.query(conn, &database, spec).map(Err);
            }
            load_properties(conn, database_id).map(Ok)
        })?;
        match looked_up {
            Ok(properties) => properties,
            Err(answered_by_provider) => return Ok(answered_by_provider),
        }
    };

    // Rollups used to filter, sort, group or calculate are needed for every row; otherwise only
    // the returned rows need theirs.
    let referenced = referenced_property_ids(spec);
    let all_rollups = if properties
        .iter()
        .any(|p| p.property_type == "rollup" && referenced.contains(&p.id))
    {
        Some(rollup_cells(db, database_id, &properties, None)?)
    } else {
        None
    };

    let mut result = db.with_reader(|conn| {
        run_query(
            conn,
            database_id,
            &properties,
            spec,
            all_rollups.as_ref(),
            RowSource::Rows,
        )
    })?;

    db.with_reader(|conn| attach_relation_ids(conn, &properties, &mut result.rows))?;
    if properties.iter().any(|p| p.property_type == "rollup") && !result.rows.is_empty() {
        let page_cells = match all_rollups {
            Some(all) => all,
            None => {
                let ids: Vec<String> = result.rows.iter().map(|r| r.id.clone()).collect();
                rollup_cells(db, database_id, &properties, Some(&ids))?
            }
        };
        merge_cells(&mut result.rows, &page_cells);
    }
    Ok(result)
}

/// Runs a query over the rows of a database. Used by providers that read their rows from other
/// tables but want the same filters, sorts, groups and calculations.
pub(crate) fn run_query_on(
    conn: &Connection,
    source: RowSource<'_>,
    database_id: &str,
    properties: &[Property],
    spec: &QuerySpec,
) -> Result<QueryResult, AppError> {
    run_query(conn, database_id, properties, spec, None, source)
}

fn run_query(
    conn: &Connection,
    database_id: &str,
    properties: &[Property],
    spec: &QuerySpec,
    rollups: Option<&CellMap>,
    source: RowSource<'_>,
) -> Result<QueryResult, AppError> {
    let limit = spec.limit.unwrap_or(DEFAULT_PAGE_SIZE);
    let offset = spec.offset.unwrap_or(0);
    if !(1..=MAX_PAGE_SIZE).contains(&limit) {
        return Err(invalid(format!(
            "A page can hold between 1 and {MAX_PAGE_SIZE} rows."
        )));
    }
    if offset < 0 {
        return Err(invalid("The page offset cannot be negative."));
    }
    if spec.sorts.len() > MAX_SORTS {
        return Err(invalid(format!(
            "A view can have at most {MAX_SORTS} sorts."
        )));
    }
    if spec.aggregates.len() > MAX_AGGREGATES {
        return Err(invalid(format!(
            "A view can have at most {MAX_AGGREGATES} calculations."
        )));
    }

    // Calculated properties used by this query are computed for every row up front and joined in
    // from a temporary table, so they can be filtered, sorted, grouped and aggregated like any
    // stored value.
    let referenced = referenced_property_ids(spec);
    let canvas_rows = matches!(source, RowSource::Canvas(_));
    let needed: Vec<&Property> = properties
        .iter()
        .filter(|p| {
            (canvas_rows || is_formula(p) || p.property_type == "rollup")
                && referenced.contains(&p.id)
        })
        .collect();
    let mut computed_columns = HashMap::new();
    let mut materialized: Option<FormulaOutcome> = None;
    let mut _temp_table = None;
    if !needed.is_empty() {
        let formula_outcome = if needed.iter().any(|p| is_formula(p)) {
            Some(evaluate_formulas(
                properties,
                load_compute_rows(conn, database_id)?,
            )?)
        } else {
            None
        };
        for (index, property) in needed.iter().enumerate() {
            if canvas_rows {
                let category = if property.property_type == "number" {
                    Category::Number
                } else {
                    Category::Text
                };
                computed_columns.insert(property.id.clone(), (index, category));
            } else if is_formula(property) {
                if let Some(Ok(result_type)) = formula_outcome
                    .as_ref()
                    .and_then(|o| o.types.get(&property.id))
                {
                    computed_columns
                        .insert(property.id.clone(), (index, category_of_type(result_type)));
                }
            } else if let Some(calculation) = calculation_of(property) {
                let category = match result_of(calculation) {
                    RollupResult::Number => Category::Number,
                    RollupResult::Date => Category::Date,
                    RollupResult::List => Category::Multi,
                };
                computed_columns.insert(property.id.clone(), (index, category));
            }
        }
        let mut sources: Vec<&HashMap<String, Map<String, Value>>> = Vec::new();
        if let Some(outcome) = &formula_outcome {
            sources.push(&outcome.cells);
        }
        if let Some(rollups) = rollups {
            sources.push(rollups);
        }
        if let RowSource::Canvas(canvas) = source {
            sources.push(canvas.cells);
        }
        _temp_table = Some(TempTable::create(conn, &needed, &sources)?);
        materialized = formula_outcome;
    }
    let from_sql = match source {
        RowSource::References(_) => "reference r",
        RowSource::Canvas(_) if needed.is_empty() => "canvas_item r",
        RowSource::Canvas(_) => "canvas_item r LEFT JOIN temp.nb_computed k ON k.row_id = r.id",
        RowSource::Rows if needed.is_empty() => "row r",
        RowSource::Rows => "row r LEFT JOIN temp.nb_computed k ON k.row_id = r.id",
    };
    let schema = Schema::new(properties, computed_columns, source);

    // WHERE clause: bound once, every statement below starts from a copy of this binder.
    let mut base = Binder::default();
    let mut where_sql = match source {
        RowSource::Rows => {
            let database_placeholder = base.bind(SqlValue::Text(database_id.to_string()));
            format!("r.database_id = {database_placeholder} AND r.deleted_at IS NULL")
        }
        RowSource::References(database) => {
            let workspace_placeholder = base.bind(SqlValue::Text(database.workspace_id.clone()));
            format!("r.workspace_id = {workspace_placeholder} AND r.deleted_at IS NULL")
        }
        RowSource::Canvas(canvas) => {
            let canvas_placeholder = base.bind(SqlValue::Text(canvas.canvas_id.to_string()));
            let ids_placeholder = base.bind(SqlValue::Text(canvas.ids_json.clone()));
            format!(
                "r.canvas_id = {canvas_placeholder} AND r.deleted_at IS NULL                  AND r.id IN (SELECT value FROM json_each({ids_placeholder}))"
            )
        }
    };
    if let Some(filter) = &spec.filter {
        let mut budget = FilterBudget { conditions: 0 };
        if let Some(sql) = filter_sql(&mut base, &schema, filter, 0, &mut budget)? {
            where_sql.push_str(&format!(" AND {sql}"));
        }
    }

    // Group summaries.
    let mut groups = Vec::new();
    let mut group_column: Option<Column<'_>> = None;
    if let Some(GroupSpec {
        property_id,
        direction,
    }) = &spec.group_by
    {
        let c = schema.column(property_id)?;
        let mut b = base.clone();
        let key = group_key_expr(&mut b, &c)?;
        let order = group_order_term(&mut b, &c, &key, *direction);
        let sql = format!(
            "SELECT {key} AS group_key, COUNT(*) FROM {from_sql} WHERE {where_sql} \
             GROUP BY {key} ORDER BY {order}"
        );
        let mut stmt = conn.prepare(&sql)?;
        let mapped = stmt.query_map(params_from_iter(b.params.iter()), |r| {
            Ok((r.get::<_, SqlValue>(0)?, r.get::<_, i64>(1)?))
        })?;
        for item in mapped {
            let (key, count) = item?;
            let json = match (c.category, sql_to_json(key)) {
                (Category::Bool, Value::Number(n)) => Value::Bool(n.as_i64() == Some(1)),
                (_, other) => other,
            };
            groups.push(GroupSummary { key: json, count });
        }
        group_column = Some(c);
    }

    // Total matching rows. With grouping, the group counts already add up to it, which saves a
    // full pass over the rows.
    let total: i64 = if spec.group_by.is_some() {
        groups.iter().map(|g| g.count).sum()
    } else {
        let sql = format!("SELECT COUNT(*) FROM {from_sql} WHERE {where_sql}");
        conn.query_row(&sql, params_from_iter(base.params.iter()), |r| r.get(0))?
    };

    // Aggregates over the whole filtered set.
    let mut aggregates = Vec::new();
    if !spec.aggregates.is_empty() {
        let mut b = base.clone();
        let mut selects = Vec::with_capacity(spec.aggregates.len());
        for agg in &spec.aggregates {
            selects.push(aggregate_sql(&mut b, &schema, agg)?);
        }
        let sql = format!(
            "SELECT {} FROM {from_sql} WHERE {where_sql}",
            selects.join(", ")
        );
        let values: Vec<SqlValue> =
            conn.query_row(&sql, params_from_iter(b.params.iter()), |r| {
                (0..spec.aggregates.len())
                    .map(|i| r.get::<_, SqlValue>(i))
                    .collect()
            })?;
        for (agg, value) in spec.aggregates.iter().zip(values) {
            aggregates.push(AggregateResult {
                property_id: agg.property_id.clone(),
                op: agg.op,
                value: sql_to_json(value),
            });
        }
    }

    // The requested page of rows.
    let mut b = base.clone();
    let mut order_terms = Vec::new();
    if let (Some(c), Some(group)) = (&group_column, &spec.group_by) {
        let key = group_key_expr(&mut b, c)?;
        order_terms.push(group_order_term(&mut b, c, &key, group.direction));
    }
    for SortSpec {
        property_id,
        direction,
    } in &spec.sorts
    {
        let c = schema.column(property_id)?;
        order_terms.push(order_term(&mut b, &c, *direction)?);
    }
    order_terms.push("r.created_at ASC".to_string());
    order_terms.push("r.id ASC".to_string());
    let limit_p = b.bind(SqlValue::Integer(limit));
    let offset_p = b.bind(SqlValue::Integer(offset));
    // Reference rows are chosen by id alone, which keeps the sorted rows narrow (a deep page of a
    // large library sorts every row first); their cells are then read for the returned page.
    let columns = match source {
        RowSource::Rows => {
            "r.id, r.workspace_id, r.database_id, r.page_id, r.values_json, r.created_at,              r.updated_at, r.deleted_at, r.hlc"
        }
        RowSource::References(_) | RowSource::Canvas(_) => "r.id",
    };
    let sql = format!(
        "SELECT {columns} FROM {from_sql} WHERE {where_sql}          ORDER BY {} LIMIT {limit_p} OFFSET {offset_p}",
        order_terms.join(", ")
    );
    let mut stmt = conn.prepare(&sql)?;
    let mut rows: Vec<DatabaseRow> = match source {
        RowSource::Rows => stmt
            .query_map(params_from_iter(b.params.iter()), row_from_row)?
            .collect::<Result<_, _>>()?,
        RowSource::References(_) | RowSource::Canvas(_) => stmt
            .query_map(params_from_iter(b.params.iter()), |r| {
                Ok(references::bare_row(r.get(0)?, database_id))
            })?
            .collect::<Result<_, _>>()?,
    };
    match source {
        RowSource::Rows => attach_computed_values(properties, &mut rows, materialized)?,
        RowSource::References(database) => {
            references::hydrate_rows(conn, database, properties, &mut rows)?;
        }
        RowSource::Canvas(canvas) => merge_cells(&mut rows, canvas.cells),
    }

    Ok(QueryResult {
        rows,
        total,
        groups,
        aggregates,
    })
}

fn collect_filter_ids(node: &FilterNode, out: &mut HashSet<String>) {
    match node {
        FilterNode::Condition { property_id, .. } => {
            out.insert(property_id.clone());
        }
        FilterNode::Group { filters, .. } => {
            filters.iter().for_each(|f| collect_filter_ids(f, out));
        }
    }
}

/// Every property a query reads, so only the calculated ones that matter are materialized.
fn referenced_property_ids(spec: &QuerySpec) -> HashSet<String> {
    let mut ids = HashSet::new();
    if let Some(filter) = &spec.filter {
        collect_filter_ids(filter, &mut ids);
    }
    ids.extend(spec.sorts.iter().map(|s| s.property_id.clone()));
    ids.extend(spec.group_by.iter().map(|g| g.property_id.clone()));
    ids.extend(spec.aggregates.iter().map(|a| a.property_id.clone()));
    ids
}

fn compute_row(
    id: String,
    values_json: &str,
    created_at: String,
    updated_at: String,
) -> ComputeRow {
    let values = match serde_json::from_str::<Value>(values_json) {
        Ok(Value::Object(map)) => map,
        _ => Map::new(),
    };
    ComputeRow {
        id,
        values,
        created_at,
        updated_at,
    }
}

fn load_compute_rows(conn: &Connection, database_id: &str) -> Result<Vec<ComputeRow>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT id, values_json, created_at, updated_at FROM row \
         WHERE database_id = ?1 AND deleted_at IS NULL",
    )?;
    let rows = stmt.query_map(params![database_id], |r| {
        Ok(compute_row(
            r.get(0)?,
            &r.get::<_, String>(1)?,
            r.get(2)?,
            r.get(3)?,
        ))
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

/// Adds the calculated cells (formulas) to the rows of a result, so callers see every property
/// of a row in `values_json`. Calculated cells are never written to the database.
fn attach_computed_values(
    properties: &[Property],
    rows: &mut [DatabaseRow],
    materialized: Option<FormulaOutcome>,
) -> Result<(), AppError> {
    if rows.is_empty() || !properties.iter().any(is_formula) {
        return Ok(());
    }
    let outcome = match materialized {
        Some(outcome) => outcome,
        None => {
            let inputs = rows
                .iter()
                .map(|r| {
                    compute_row(
                        r.id.clone(),
                        &r.values_json,
                        r.created_at.clone(),
                        r.updated_at.clone(),
                    )
                })
                .collect();
            evaluate_formulas(properties, inputs)?
        }
    };
    merge_cells(rows, &outcome.cells);
    Ok(())
}

/// Writes calculated cells into the rows' `values_json`. They are never stored.
fn merge_cells(rows: &mut [DatabaseRow], cells: &CellMap) {
    for row in rows {
        let Some(row_cells) = cells.get(&row.id) else {
            continue;
        };
        let mut values = match serde_json::from_str::<Value>(&row.values_json) {
            Ok(Value::Object(map)) => map,
            _ => Map::new(),
        };
        values.extend(row_cells.iter().map(|(k, v)| (k.clone(), v.clone())));
        row.values_json = Value::Object(values).to_string();
    }
}

fn json_to_sql(value: &Value) -> SqlValue {
    match value {
        Value::Null | Value::Object(_) => SqlValue::Null,
        Value::Bool(b) => SqlValue::Integer(i64::from(*b)),
        Value::Number(n) => n
            .as_i64()
            .map(SqlValue::Integer)
            .or_else(|| n.as_f64().map(SqlValue::Real))
            .unwrap_or(SqlValue::Null),
        Value::String(s) => SqlValue::Text(s.clone()),
        Value::Array(_) => SqlValue::Text(value.to_string()),
    }
}

/// Per-query table of calculated values, dropped again when the query finishes.
struct TempTable<'a> {
    conn: &'a Connection,
}

impl<'a> TempTable<'a> {
    /// `sources` hold calculated cells by row id then property id. Every row appears in each
    /// source that has any cells for it, so the first source decides which rows get a line.
    fn create(
        conn: &'a Connection,
        needed: &[&Property],
        sources: &[&CellMap],
    ) -> Result<Self, AppError> {
        conn.execute_batch("DROP TABLE IF EXISTS temp.nb_computed;")?;
        let columns: String = (0..needed.len()).map(|i| format!(", c{i}")).collect();
        conn.execute_batch(&format!(
            "CREATE TEMP TABLE nb_computed (row_id TEXT PRIMARY KEY{columns}) WITHOUT ROWID;"
        ))?;
        let table = Self { conn };
        let placeholders: String = (0..needed.len()).map(|i| format!(", ?{}", i + 2)).collect();
        let tx = conn.unchecked_transaction()?;
        {
            let mut insert = tx.prepare(&format!(
                "INSERT INTO temp.nb_computed VALUES (?1{placeholders})"
            ))?;
            let row_ids: Vec<&String> = sources
                .first()
                .map_or_else(Vec::new, |s| s.keys().collect());
            for row_id in row_ids {
                let mut values: Vec<SqlValue> = vec![SqlValue::Text(row_id.clone())];
                values.extend(needed.iter().map(|p| {
                    sources
                        .iter()
                        .find_map(|source| source.get(row_id)?.get(&p.id))
                        .map_or(SqlValue::Null, json_to_sql)
                }));
                insert.execute(params_from_iter(values.iter()))?;
            }
        }
        tx.commit()?;
        Ok(table)
    }
}

impl Drop for TempTable<'_> {
    fn drop(&mut self) {
        let _ = self
            .conn
            .execute_batch("DROP TABLE IF EXISTS temp.nb_computed;");
    }
}
