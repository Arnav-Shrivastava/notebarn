// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Rollups: a value calculated over the rows a relation links to, such as the total amount of
//! all grants linked to a project.
//!
//! Results are cached per row in `rollup_cache`. Anything that can change a result (a link added
//! or removed, a linked row edited or deleted) drops exactly the affected cache entries inside
//! the same transaction (see `relations.rs`); missing entries are recomputed on the next read.
//! Entries are filled through the writer connection so a slow read can never store a value that
//! a concurrent write has already made stale.

use crate::db::computed::{fvalue_to_json, parse_date};
use crate::db::databases::{
    clean_name, ensure_unique_name, fetch_database, fetch_property, insert_property, NODE_ID,
};
use crate::db::property_types::PropertyKind;
use crate::db::relations::relation_config;
use crate::db::Db;
use crate::error::AppError;
use crate::formula::FValue;
use crate::models::{
    generate_hlc, generate_uuidv7, now_rfc3339, CreateRollupPropertyInput, Property,
    RollupCalculation,
};
use rusqlite::types::Value as SqlValue;
use rusqlite::{params, params_from_iter, Connection};
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};

pub(crate) struct RollupSpec {
    pub relation_property_id: String,
    pub target_property_id: String,
    pub calculation: RollupCalculation,
}

/// The kind of value a rollup produces.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum RollupResult {
    Number,
    Date,
    List,
}

pub(crate) fn result_of(calculation: RollupCalculation) -> RollupResult {
    match calculation {
        RollupCalculation::Earliest | RollupCalculation::Latest => RollupResult::Date,
        RollupCalculation::Unique => RollupResult::List,
        _ => RollupResult::Number,
    }
}

/// The calculation of a rollup property, from the settings kept on the property.
pub(crate) fn calculation_of(property: &Property) -> Option<RollupCalculation> {
    let config: Value = serde_json::from_str(property.config.as_deref()?).ok()?;
    RollupCalculation::parse(config.get("calculation")?.as_str()?)
}

fn check_calculation(
    target: &Property,
    kind: PropertyKind,
    calculation: RollupCalculation,
) -> Result<(), AppError> {
    use PropertyKind as K;
    use RollupCalculation as C;
    let ok = match calculation {
        C::Count => {
            !kind.is_computed() || matches!(kind, K::CreatedTime | K::LastEditedTime | K::Id)
        }
        C::Sum | C::Average | C::Min | C::Max => matches!(kind, K::Number | K::Rating | K::Id),
        C::Unique => !matches!(
            kind,
            K::MultiSelect | K::Files | K::Relation | K::Rollup | K::Formula
        ),
        C::PercentChecked => kind == K::Checkbox,
        C::Earliest | C::Latest => matches!(kind, K::Date | K::CreatedTime | K::LastEditedTime),
    };
    if ok {
        return Ok(());
    }
    let hint = match calculation {
        C::Sum | C::Average | C::Min | C::Max => "This needs a number, rating or ID property.",
        C::PercentChecked => "This needs a checkbox property.",
        C::Earliest | C::Latest => "This needs a date property.",
        C::Unique => {
            "Multi-select, files, relation, rollup and formula properties are not supported."
        }
        C::Count => "Choose a stored property of the related rows.",
    };
    Err(AppError::Validation(format!(
        "'{}' ({}) cannot be used with the '{}' calculation. {hint}",
        target.name,
        kind.as_str(),
        calculation.as_str()
    )))
}

/// Creates a rollup property over a relation of the same database.
pub fn create_rollup_property(
    db: &Db,
    input: CreateRollupPropertyInput,
) -> Result<Property, AppError> {
    let name = clean_name(&input.name, "The property name")?;
    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        let database = fetch_database(&tx, &input.database_id)?;
        let relation = fetch_property(&tx, &input.relation_property_id)?;
        if relation.property_type != "relation" || relation.database_id != database.id {
            return Err(AppError::Validation(
                "Choose a relation property of this database to roll up.".to_string(),
            ));
        }
        let config = relation_config(&tx, &relation.id)?.ok_or_else(|| {
            AppError::Internal(format!("Relation '{}' has no settings.", relation.name))
        })?;
        let target = fetch_property(&tx, &input.target_property_id)?;
        if target.database_id != config.target_database_id {
            return Err(AppError::Validation(format!(
                "Choose a property of the database that '{}' links to.",
                relation.name
            )));
        }
        let kind = PropertyKind::parse(&target.property_type)?;
        check_calculation(&target, kind, input.calculation)?;
        ensure_unique_name(&tx, &database.id, &name, None)?;

        let settings = json!({
            "relationPropertyId": relation.id,
            "targetPropertyId": target.id,
            "calculation": input.calculation.as_str(),
        })
        .to_string();
        let created = insert_property(
            &tx,
            &database,
            &name,
            PropertyKind::Rollup,
            Some(settings),
            false,
            input.description,
        )?;
        tx.execute(
            "INSERT INTO property_rollup_config \
             (id, property_id, relation_property_id, target_property_id, calculation, \
              created_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                generate_uuidv7(),
                created.id,
                relation.id,
                target.id,
                input.calculation.as_str(),
                now_rfc3339(),
                generate_hlc(NODE_ID)
            ],
        )?;
        tx.commit()?;
        Ok(created)
    })
}

fn rollup_specs(
    conn: &Connection,
    property_ids: &[String],
) -> Result<HashMap<String, RollupSpec>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT property_id, relation_property_id, target_property_id, calculation \
         FROM property_rollup_config WHERE property_id IN (SELECT value FROM json_each(?1))",
    )?;
    let rows = stmt.query_map(params![json!(property_ids).to_string()], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, String>(3)?,
        ))
    })?;
    let mut out = HashMap::new();
    for item in rows {
        let (property_id, relation, target, calculation) = item?;
        if let Some(calculation) = RollupCalculation::parse(&calculation) {
            out.insert(
                property_id,
                RollupSpec {
                    relation_property_id: relation,
                    target_property_id: target,
                    calculation,
                },
            );
        }
    }
    Ok(out)
}

fn cell_json(value: SqlValue) -> Value {
    match value {
        SqlValue::Null | SqlValue::Blob(_) => Value::Null,
        SqlValue::Integer(i) => Value::from(i),
        SqlValue::Real(f) => serde_json::Number::from_f64(f).map_or(Value::Null, Value::Number),
        SqlValue::Text(t) => Value::String(t),
    }
}

enum Related {
    Values(HashMap<String, Vec<Value>>),
    /// The rollup cannot be calculated, for a reason the user can fix.
    Broken(String),
}

/// The target property of every row linked from each of `row_ids`, in one query.
fn related_values(
    conn: &Connection,
    spec: &RollupSpec,
    row_ids: &[String],
) -> Result<Related, AppError> {
    let Ok(relation) = fetch_property(conn, &spec.relation_property_id) else {
        return Ok(Related::Broken(
            "The relation this rollup follows was deleted. Delete this rollup or restore the relation."
                .to_string(),
        ));
    };
    let Ok(target) = fetch_property(conn, &spec.target_property_id) else {
        return Ok(Related::Broken(
            "The property this rollup calculates was deleted. Delete this rollup or restore the property."
                .to_string(),
        ));
    };
    let kind = PropertyKind::parse(&target.property_type)?;
    if let Err(AppError::Validation(message)) = check_calculation(&target, kind, spec.calculation) {
        return Ok(Related::Broken(message));
    }

    let mut args: Vec<SqlValue> = vec![
        SqlValue::Text(relation.id.clone()),
        SqlValue::Text(json!(row_ids).to_string()),
    ];
    let cell = match (spec.calculation, kind) {
        (RollupCalculation::Count, _) => "1".to_string(),
        (_, PropertyKind::CreatedTime) => "t.created_at".to_string(),
        (_, PropertyKind::LastEditedTime) => "t.updated_at".to_string(),
        (_, other) => {
            let suffix = if other == PropertyKind::Date {
                ".start"
            } else {
                ""
            };
            if target.id.contains('"') || target.id.contains('\\') {
                return Ok(Related::Broken("This property cannot be used.".to_string()));
            }
            args.push(SqlValue::Text(format!("$.\"{}\"{suffix}", target.id)));
            "json_extract(t.values_json, ?3)".to_string()
        }
    };
    let mut stmt = conn.prepare(&format!(
        "SELECT rr.source_row_id, {cell} FROM row_relation rr \
         JOIN row t ON t.id = rr.target_row_id AND t.deleted_at IS NULL \
         WHERE rr.property_id = ?1 AND rr.deleted_at IS NULL \
           AND rr.source_row_id IN (SELECT value FROM json_each(?2))"
    ))?;
    let rows = stmt.query_map(params_from_iter(args.iter()), |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, SqlValue>(1)?))
    })?;
    let mut out: HashMap<String, Vec<Value>> = HashMap::new();
    for item in rows {
        let (source, value) = item?;
        out.entry(source).or_default().push(cell_json(value));
    }
    Ok(Related::Values(out))
}

fn numbers(values: &[Value]) -> Vec<f64> {
    values.iter().filter_map(Value::as_f64).collect()
}

fn number_json(x: f64) -> Value {
    fvalue_to_json(&FValue::Number(x))
}

fn aggregate(calculation: RollupCalculation, values: &[Value]) -> Value {
    match calculation {
        RollupCalculation::Count => Value::from(values.len() as i64),
        RollupCalculation::Sum => number_json(numbers(values).iter().sum()),
        RollupCalculation::Average => {
            let n = numbers(values);
            if n.is_empty() {
                Value::Null
            } else {
                number_json(n.iter().sum::<f64>() / n.len() as f64)
            }
        }
        RollupCalculation::Min => numbers(values)
            .into_iter()
            .reduce(f64::min)
            .map_or(Value::Null, number_json),
        RollupCalculation::Max => numbers(values)
            .into_iter()
            .reduce(f64::max)
            .map_or(Value::Null, number_json),
        RollupCalculation::PercentChecked => {
            if values.is_empty() {
                return Value::from(0);
            }
            let checked = values
                .iter()
                .filter(|v| matches!(v, Value::Bool(true)) || v.as_i64() == Some(1))
                .count();
            number_json(100.0 * checked as f64 / values.len() as f64)
        }
        RollupCalculation::Unique => {
            let mut seen = HashSet::new();
            let mut unique: Vec<&Value> = values
                .iter()
                .filter(|v| !v.is_null() && !matches!(v, Value::String(s) if s.is_empty()))
                .filter(|v| seen.insert(v.to_string()))
                .collect();
            unique.sort_by(|a, b| match (a.as_f64(), b.as_f64()) {
                (Some(x), Some(y)) => x.total_cmp(&y),
                _ => a.to_string().cmp(&b.to_string()),
            });
            Value::Array(unique.into_iter().cloned().collect())
        }
        RollupCalculation::Earliest | RollupCalculation::Latest => {
            let dated = values
                .iter()
                .filter_map(|v| Some((parse_date(v.as_str()?)?, v)));
            let picked = if calculation == RollupCalculation::Earliest {
                dated.min_by_key(|(d, _)| *d)
            } else {
                dated.max_by_key(|(d, _)| *d)
            };
            picked.map_or(Value::Null, |(_, v)| v.clone())
        }
    }
}

type CellMap = HashMap<String, Map<String, Value>>;

/// Rollup values for rows of a database, by row id then property id. `scope` limits the rows;
/// `None` means every live row. Cached values are reused; the rest are calculated and cached.
pub(crate) fn rollup_cells(
    db: &Db,
    database_id: &str,
    properties: &[Property],
    scope: Option<&[String]>,
) -> Result<CellMap, AppError> {
    let rollups: Vec<&Property> = properties
        .iter()
        .filter(|p| p.property_type == "rollup")
        .collect();
    if rollups.is_empty() {
        return Ok(HashMap::new());
    }
    let property_ids: Vec<String> = rollups.iter().map(|p| p.id.clone()).collect();

    let (specs, row_ids, mut found) = db.with_reader(|conn| {
        let specs = rollup_specs(conn, &property_ids)?;
        let row_ids: Vec<String> = match scope {
            Some(ids) => ids.to_vec(),
            None => {
                let mut stmt = conn
                    .prepare("SELECT id FROM row WHERE database_id = ?1 AND deleted_at IS NULL")?;
                let rows = stmt.query_map(params![database_id], |r| r.get::<_, String>(0))?;
                rows.collect::<Result<_, _>>()?
            }
        };
        let mut found: HashMap<(String, String), Value> = HashMap::new();
        let mut stmt = conn.prepare(
            "SELECT property_id, row_id, value_json FROM rollup_cache \
             WHERE property_id IN (SELECT value FROM json_each(?1)) \
               AND row_id IN (SELECT value FROM json_each(?2))",
        )?;
        let cached = stmt.query_map(
            params![json!(property_ids).to_string(), json!(row_ids).to_string()],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                ))
            },
        )?;
        for item in cached {
            let (property_id, row_id, json_text) = item?;
            if let Ok(value) = serde_json::from_str::<Value>(&json_text) {
                found.insert((property_id, row_id), value);
            }
        }
        Ok((specs, row_ids, found))
    })?;

    let mut missing: Vec<(&Property, Vec<String>)> = Vec::new();
    for property in &rollups {
        let ids: Vec<String> = row_ids
            .iter()
            .filter(|id| !found.contains_key(&(property.id.clone(), (*id).clone())))
            .cloned()
            .collect();
        if !ids.is_empty() {
            missing.push((property, ids));
        }
    }

    if !missing.is_empty() {
        let filled = db.with_writer(|conn| {
            let tx = conn.transaction()?;
            let mut filled: HashMap<(String, String), Value> = HashMap::new();
            {
                let mut store = tx.prepare(
                    "INSERT OR REPLACE INTO rollup_cache (property_id, row_id, value_json, computed_at) \
                     VALUES (?1, ?2, ?3, ?4)",
                )?;
                let now = now_rfc3339();
                for (property, ids) in &missing {
                    let Some(spec) = specs.get(&property.id) else {
                        for id in ids {
                            filled.insert(
                                (property.id.clone(), id.clone()),
                                json!({"error": "This rollup has lost its settings. Delete it and create it again."}),
                            );
                        }
                        continue;
                    };
                    match related_values(&tx, spec, ids)? {
                        Related::Broken(message) => {
                            for id in ids {
                                filled.insert(
                                    (property.id.clone(), id.clone()),
                                    json!({ "error": message }),
                                );
                            }
                        }
                        Related::Values(by_row) => {
                            let empty = Vec::new();
                            for id in ids {
                                let value = aggregate(
                                    spec.calculation,
                                    by_row.get(id).unwrap_or(&empty),
                                );
                                store.execute(params![property.id, id, value.to_string(), now])?;
                                filled.insert((property.id.clone(), id.clone()), value);
                            }
                        }
                    }
                }
            }
            tx.commit()?;
            Ok(filled)
        })?;
        found.extend(filled);
    }

    let mut out: CellMap = HashMap::new();
    for id in &row_ids {
        let mut cells = Map::new();
        for property in &rollups {
            if let Some(value) = found.get(&(property.id.clone(), id.clone())) {
                cells.insert(property.id.clone(), value.clone());
            }
        }
        out.insert(id.clone(), cells);
    }
    Ok(out)
}
