// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Computed properties: values the engine derives instead of storing.
//!
//! A formula can read stored properties and other formulas. Formulas are compiled once per
//! request, evaluated in dependency order for every row, and run on a dedicated large stack so
//! a hostile formula can never overflow the stack of the app.

use crate::db::property_types::PropertyKind;
use crate::error::AppError;
use crate::formula::{
    compile, evaluate, format_date, with_formula_stack, EvalContext, FType, FValue, Formula,
    PropertyTypes,
};
use crate::models::Property;
use chrono::{DateTime, NaiveDate, NaiveDateTime, Utc};
use serde_json::{json, Map, Value};
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

/// One row as formulas see it.
pub struct ComputeRow {
    pub id: String,
    pub values: Map<String, Value>,
    pub created_at: String,
    pub updated_at: String,
}

/// The result of evaluating every formula of a database.
#[derive(Default)]
pub struct FormulaOutcome {
    /// For each formula property: its result type, or why the formula cannot be used.
    pub types: HashMap<String, Result<FType, String>>,
    /// For each row id, the value of each formula property as stored-cell JSON.
    /// A problem is `{"error": "..."}`.
    pub cells: HashMap<String, Map<String, Value>>,
}

pub fn is_formula(property: &Property) -> bool {
    property.property_type == "formula"
}

fn expression_of(property: &Property) -> Option<String> {
    let config: Value = serde_json::from_str(property.config.as_deref()?).ok()?;
    config
        .get("expression")
        .and_then(Value::as_str)
        .map(str::to_string)
}

fn stored_type(kind: PropertyKind) -> FType {
    match kind {
        PropertyKind::Number | PropertyKind::Rating | PropertyKind::Id => FType::Number,
        PropertyKind::Checkbox => FType::Bool,
        PropertyKind::Date | PropertyKind::CreatedTime | PropertyKind::LastEditedTime => {
            FType::Date
        }
        PropertyKind::MultiSelect | PropertyKind::Files => FType::List(Box::new(FType::Text)),
        _ => FType::Text,
    }
}

const CYCLE_PREFIX: &str = "These formulas depend on each other";

/// Why a formula could not be compiled. A cycle is reported unchanged to every formula in it,
/// because that is the explanation the user needs.
#[derive(Clone)]
struct Problem {
    message: String,
    is_cycle: bool,
}

struct Resolver<'a> {
    by_name: HashMap<&'a str, &'a Property>,
    memo: RefCell<HashMap<String, Result<Rc<Formula>, Problem>>>,
    stack: RefCell<Vec<String>>,
    /// Formula property ids in the order they finished compiling: dependencies come first.
    order: RefCell<Vec<String>>,
}

impl<'a> Resolver<'a> {
    fn new(properties: &'a [Property]) -> Self {
        Self {
            by_name: properties.iter().map(|p| (p.name.as_str(), p)).collect(),
            memo: RefCell::default(),
            stack: RefCell::default(),
            order: RefCell::default(),
        }
    }

    fn compile_property(&self, property: &Property) -> Result<Rc<Formula>, Problem> {
        if let Some(done) = self.memo.borrow().get(&property.id) {
            return done.clone();
        }
        self.stack.borrow_mut().push(property.name.clone());
        let result = match expression_of(property) {
            None => Err(Problem {
                message: "This formula property has no expression.".to_string(),
                is_cycle: false,
            }),
            Some(source) => compile(&source, self).map(Rc::new).map_err(|e| Problem {
                is_cycle: e.message.starts_with(CYCLE_PREFIX),
                message: e.to_string(),
            }),
        };
        self.stack.borrow_mut().pop();
        if result.is_ok() {
            self.order.borrow_mut().push(property.id.clone());
        }
        self.memo
            .borrow_mut()
            .insert(property.id.clone(), result.clone());
        result
    }
}

impl PropertyTypes for Resolver<'_> {
    fn type_of(&self, name: &str) -> Result<FType, String> {
        let Some(property) = self.by_name.get(name) else {
            let hint = self
                .by_name
                .keys()
                .find(|k| k.eq_ignore_ascii_case(name))
                .map_or(String::new(), |k| {
                    format!(" Did you mean \"{k}\"? Names must match exactly.")
                });
            return Err(format!("There is no property named \"{name}\".{hint}"));
        };
        let kind = PropertyKind::parse(&property.property_type).map_err(|e| e.to_string())?;
        match kind {
            PropertyKind::Formula => {
                let stack = self.stack.borrow().clone();
                if let Some(start) = stack.iter().position(|n| n == name) {
                    let mut cycle = stack[start..].to_vec();
                    cycle.push(name.to_string());
                    return Err(format!(
                        "{CYCLE_PREFIX}: {}. Remove one of the references.",
                        cycle.join(" \u{2192} ")
                    ));
                }
                self.compile_property(property)
                    .map(|f| f.result_type().clone())
                    .map_err(|problem| {
                        if problem.is_cycle {
                            problem.message
                        } else {
                            format!(
                                "\"{name}\" has a formula with a problem, so it cannot be used here."
                            )
                        }
                    })
            }
            PropertyKind::Relation | PropertyKind::Rollup => Err(format!(
                "\"{name}\" is a {} property, which formulas cannot read yet.",
                kind.as_str()
            )),
            other => Ok(stored_type(other)),
        }
    }
}

pub(crate) fn parse_date(text: &str) -> Option<NaiveDateTime> {
    if let Ok(d) = DateTime::parse_from_rfc3339(text) {
        return Some(d.naive_utc());
    }
    if let Ok(d) = NaiveDateTime::parse_from_str(text, "%Y-%m-%dT%H:%M:%S") {
        return Some(d);
    }
    if let Ok(d) = NaiveDateTime::parse_from_str(text, "%Y-%m-%dT%H:%M") {
        return Some(d);
    }
    NaiveDate::parse_from_str(text, "%Y-%m-%d")
        .ok()
        .and_then(|d| d.and_hms_opt(0, 0, 0))
}

fn option_names(property: &Property) -> HashMap<String, String> {
    let Some(Ok(Value::Object(config))) = property
        .config
        .as_deref()
        .map(serde_json::from_str::<Value>)
    else {
        return HashMap::new();
    };
    config
        .get("options")
        .and_then(Value::as_array)
        .map(|options| {
            options
                .iter()
                .filter_map(|o| {
                    Some((
                        o.get("id")?.as_str()?.to_string(),
                        o.get("name")?.as_str()?.to_string(),
                    ))
                })
                .collect()
        })
        .unwrap_or_default()
}

struct RowContext<'a> {
    by_name: &'a HashMap<&'a str, &'a Property>,
    options: &'a HashMap<String, HashMap<String, String>>,
    row: &'a ComputeRow,
    computed: RefCell<HashMap<String, FValue>>,
    now: NaiveDateTime,
}

impl EvalContext for RowContext<'_> {
    fn value_of(&self, name: &str) -> FValue {
        let Some(property) = self.by_name.get(name) else {
            return FValue::Null;
        };
        let Ok(kind) = PropertyKind::parse(&property.property_type) else {
            return FValue::Null;
        };
        let cell = self.row.values.get(&property.id);
        match kind {
            PropertyKind::Formula => self
                .computed
                .borrow()
                .get(&property.id)
                .cloned()
                .unwrap_or(FValue::Null),
            PropertyKind::CreatedTime => {
                parse_date(&self.row.created_at).map_or(FValue::Null, FValue::Date)
            }
            PropertyKind::LastEditedTime => {
                parse_date(&self.row.updated_at).map_or(FValue::Null, FValue::Date)
            }
            PropertyKind::Number | PropertyKind::Rating | PropertyKind::Id => cell
                .and_then(Value::as_f64)
                .map_or(FValue::Null, FValue::Number),
            PropertyKind::Checkbox => cell
                .and_then(Value::as_bool)
                .map_or(FValue::Null, FValue::Bool),
            PropertyKind::Date => cell
                .and_then(|c| c.get("start"))
                .and_then(Value::as_str)
                .and_then(parse_date)
                .map_or(FValue::Null, FValue::Date),
            PropertyKind::Select | PropertyKind::Status => cell
                .and_then(Value::as_str)
                .and_then(|id| self.options.get(&property.id)?.get(id))
                .map_or(FValue::Null, |n| FValue::Text(n.clone())),
            PropertyKind::MultiSelect => FValue::List(
                cell.and_then(Value::as_array)
                    .map(|ids| {
                        ids.iter()
                            .filter_map(Value::as_str)
                            .filter_map(|id| self.options.get(&property.id)?.get(id))
                            .map(|n| FValue::Text(n.clone()))
                            .collect()
                    })
                    .unwrap_or_default(),
            ),
            PropertyKind::Files => FValue::List(
                cell.and_then(Value::as_array)
                    .map(|files| {
                        files
                            .iter()
                            .filter_map(|f| f.get("name")?.as_str())
                            .map(|n| FValue::Text(n.to_string()))
                            .collect()
                    })
                    .unwrap_or_default(),
            ),
            PropertyKind::Relation | PropertyKind::Rollup => FValue::Null,
            _ => cell
                .and_then(Value::as_str)
                .map_or(FValue::Null, |s| FValue::Text(s.to_string())),
        }
    }

    fn now(&self) -> NaiveDateTime {
        self.now
    }
}

/// How a formula result is stored in a cell.
pub fn fvalue_to_json(value: &FValue) -> Value {
    match value {
        FValue::Null => Value::Null,
        FValue::Number(n) if n.fract() == 0.0 && n.abs() < 1e15 => Value::from(*n as i64),
        FValue::Number(n) => serde_json::Number::from_f64(*n).map_or(Value::Null, Value::Number),
        FValue::Text(s) => Value::String(s.clone()),
        FValue::Bool(b) => Value::Bool(*b),
        FValue::Date(d) => Value::String(format_date(d)),
        FValue::List(items) => Value::Array(items.iter().map(fvalue_to_json).collect()),
    }
}

fn run(properties: &[Property], rows: &[ComputeRow]) -> FormulaOutcome {
    let resolver = Resolver::new(properties);
    let formulas: Vec<&Property> = properties.iter().filter(|p| is_formula(p)).collect();
    let mut outcome = FormulaOutcome::default();
    for property in &formulas {
        let result = resolver.compile_property(property);
        outcome.types.insert(
            property.id.clone(),
            result
                .map(|f| f.result_type().clone())
                .map_err(|problem| problem.message),
        );
    }

    // Evaluation order: dependencies first, as recorded while compiling.
    let compiled: Vec<(String, Rc<Formula>)> = resolver
        .order
        .borrow()
        .iter()
        .filter_map(|id| {
            let Some(Ok(formula)) = resolver.memo.borrow().get(id).cloned() else {
                return None;
            };
            Some((id.clone(), formula))
        })
        .collect();

    let options: HashMap<String, HashMap<String, String>> = properties
        .iter()
        .filter(|p| {
            matches!(
                p.property_type.as_str(),
                "select" | "multi_select" | "status"
            )
        })
        .map(|p| (p.id.clone(), option_names(p)))
        .collect();
    let by_id: HashMap<&str, &Property> = properties.iter().map(|p| (p.id.as_str(), p)).collect();
    let now = Utc::now().naive_utc();

    for row in rows {
        let ctx = RowContext {
            by_name: &resolver.by_name,
            options: &options,
            row,
            computed: RefCell::default(),
            now,
        };
        let mut cells = Map::new();
        let mut errored: HashSet<&str> = HashSet::new();
        for (id, formula) in &compiled {
            let broken_input = formula.references().iter().find(|name| {
                resolver
                    .by_name
                    .get(name.as_str())
                    .is_some_and(|p| errored.contains(p.id.as_str()))
            });
            let evaluated = match broken_input {
                Some(name) => Err(format!("\"{name}\" has an error in this row.")),
                None => evaluate(formula, &ctx).map_err(|e| e.0),
            };
            match evaluated {
                Ok(value) => {
                    cells.insert(id.clone(), fvalue_to_json(&value));
                    ctx.computed.borrow_mut().insert(id.clone(), value);
                }
                Err(message) => {
                    cells.insert(id.clone(), json!({ "error": message }));
                    if let Some(p) = by_id.get(id.as_str()) {
                        errored.insert(p.id.as_str());
                    }
                }
            }
        }
        // Formulas that could not be compiled show their problem in every row.
        for property in &formulas {
            if let Some(Err(message)) = outcome.types.get(&property.id) {
                cells.insert(property.id.clone(), json!({ "error": message }));
            }
        }
        outcome.cells.insert(row.id.clone(), cells);
    }
    outcome
}

/// Compiles every formula of a database and evaluates them for `rows`.
/// With no rows this only checks the formulas.
pub fn evaluate_formulas(
    properties: &[Property],
    rows: Vec<ComputeRow>,
) -> Result<FormulaOutcome, AppError> {
    let properties = properties.to_vec();
    with_formula_stack(move || run(&properties, &rows))
        .map_err(|e| AppError::Internal(format!("Could not start formula evaluation: {e}")))
}

/// Checks that a new or changed formula property is valid before it is saved, including that
/// it does not depend on itself through other formulas. `properties` must already contain the
/// property with its new settings. Other formulas are not judged: one that is already broken
/// must not block unrelated edits.
pub fn validate_formula(properties: &[Property], property_id: &str) -> Result<(), AppError> {
    let outcome = evaluate_formulas(properties, Vec::new())?;
    match outcome.types.get(property_id) {
        Some(Err(message)) => Err(AppError::Validation(message.clone())),
        _ => Ok(()),
    }
}

/// New settings for the formulas that mention `old` in `prop("old")`, after a rename to `new`.
pub fn rewrite_references(properties: &[Property], old: &str, new: &str) -> Vec<(String, String)> {
    properties
        .iter()
        .filter(|p| is_formula(p))
        .filter_map(|p| {
            let expression = expression_of(p)?;
            let rewritten = crate::formula::rename_property_reference(&expression, old, new)?;
            let mut config: Value = serde_json::from_str(p.config.as_deref()?).ok()?;
            config["expression"] = Value::String(rewritten);
            Some((p.id.clone(), config.to_string()))
        })
        .collect()
}
