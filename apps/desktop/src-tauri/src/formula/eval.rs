// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use super::parser::{BinOp, Expr, ExprKind, UnOp};
use super::Formula;
use chrono::{Datelike, Months, NaiveDateTime, TimeDelta, Timelike};
use std::cmp::Ordering;
use std::fmt;

const MAX_TEXT_BYTES: usize = 200_000;

/// A value produced while evaluating a formula.
#[derive(Debug, Clone, PartialEq)]
pub enum FValue {
    /// An empty cell. It behaves as 0, "" or false where a value is needed, and
    /// `empty()` reports it as empty.
    Null,
    Number(f64),
    Text(String),
    Bool(bool),
    Date(NaiveDateTime),
    List(Vec<FValue>),
}

/// A problem found while evaluating one row. It never stops other rows from being evaluated.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EvalError(pub String);

impl fmt::Display for EvalError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for EvalError {}

fn fail<T>(message: impl Into<String>) -> Result<T, EvalError> {
    Err(EvalError(message.into()))
}

/// Supplies the values a formula reads while it runs.
pub trait EvalContext {
    /// The value of `prop("name")` for the row being evaluated.
    fn value_of(&self, name: &str) -> FValue;
    /// The current time, so tests can fix it.
    fn now(&self) -> NaiveDateTime;
}

pub fn evaluate(formula: &Formula, ctx: &dyn EvalContext) -> Result<FValue, EvalError> {
    eval(&formula.ast, ctx)
}

fn num(v: &FValue) -> f64 {
    match v {
        FValue::Number(n) => *n,
        FValue::Bool(b) => f64::from(u8::from(*b)),
        _ => 0.0,
    }
}

fn truthy(v: &FValue) -> bool {
    matches!(v, FValue::Bool(true))
}

pub fn format_number(x: f64) -> String {
    if x.fract() == 0.0 && x.abs() < 1e15 {
        return format!("{}", x as i64);
    }
    let fixed = format!("{x:.10}");
    fixed
        .trim_end_matches('0')
        .trim_end_matches('.')
        .to_string()
}

pub fn format_date(d: &NaiveDateTime) -> String {
    if d.hour() == 0 && d.minute() == 0 && d.second() == 0 {
        d.format("%Y-%m-%d").to_string()
    } else {
        d.format("%Y-%m-%dT%H:%M:%S").to_string()
    }
}

/// Text form of a scalar, as used by `concat`, `join` and `+` on text.
fn text_of(v: &FValue) -> String {
    match v {
        FValue::Null | FValue::List(_) => String::new(),
        FValue::Number(n) => format_number(*n),
        FValue::Text(s) => s.clone(),
        FValue::Bool(b) => b.to_string(),
        FValue::Date(d) => format_date(d),
    }
}

fn check_text(s: String) -> Result<FValue, EvalError> {
    if s.len() > MAX_TEXT_BYTES {
        return fail("The result is too long to store. Shorten the text this formula builds.");
    }
    Ok(FValue::Text(s))
}

fn finite(x: f64, what: &str) -> Result<FValue, EvalError> {
    if x.is_finite() {
        Ok(FValue::Number(x))
    } else {
        fail(format!(
            "{what} gave a result that is too large or undefined."
        ))
    }
}

fn compare(a: &FValue, b: &FValue) -> Option<Ordering> {
    use FValue::{Bool, Date, Null, Number, Text};
    match (a, b) {
        (Null, Null) => Some(Ordering::Equal),
        (Number(x), Number(y)) => x.partial_cmp(y),
        (Null, Number(y)) => 0.0f64.partial_cmp(y),
        (Number(x), Null) => x.partial_cmp(&0.0),
        (Text(x), Text(y)) => Some(x.cmp(y)),
        (Null, Text(y)) => Some("".cmp(y.as_str())),
        (Text(x), Null) => Some(x.as_str().cmp("")),
        (Bool(x), Bool(y)) => Some(x.cmp(y)),
        (Null, Bool(y)) => Some(false.cmp(y)),
        (Bool(x), Null) => Some(x.cmp(&false)),
        (Date(x), Date(y)) => Some(x.cmp(y)),
        _ => None,
    }
}

fn items_equal(a: &FValue, b: &FValue) -> bool {
    compare(a, b) == Some(Ordering::Equal)
}

fn eval(expr: &Expr, ctx: &dyn EvalContext) -> Result<FValue, EvalError> {
    match &expr.kind {
        ExprKind::Number(n) => Ok(FValue::Number(*n)),
        ExprKind::Text(s) => Ok(FValue::Text(s.clone())),
        ExprKind::Bool(b) => Ok(FValue::Bool(*b)),
        ExprKind::List(items) => Ok(FValue::List(
            items
                .iter()
                .map(|e| eval(e, ctx))
                .collect::<Result<_, _>>()?,
        )),
        ExprKind::Prop { name, .. } => Ok(ctx.value_of(name)),
        ExprKind::Unary(op, operand) => {
            let v = eval(operand, ctx)?;
            Ok(match op {
                UnOp::Neg => FValue::Number(-num(&v)),
                UnOp::Not => FValue::Bool(!truthy(&v)),
            })
        }
        ExprKind::Binary(op, left, right) => eval_binary(*op, left, right, ctx),
        ExprKind::Call { name, args, .. } => eval_call(name, args, ctx),
    }
}

fn eval_binary(
    op: BinOp,
    left: &Expr,
    right: &Expr,
    ctx: &dyn EvalContext,
) -> Result<FValue, EvalError> {
    // Short-circuit so `a && b` never evaluates `b` (and its possible errors) when `a` decides.
    match op {
        BinOp::And => {
            return Ok(FValue::Bool(
                truthy(&eval(left, ctx)?) && truthy(&eval(right, ctx)?),
            ))
        }
        BinOp::Or => {
            return Ok(FValue::Bool(
                truthy(&eval(left, ctx)?) || truthy(&eval(right, ctx)?),
            ))
        }
        _ => {}
    }
    let l = eval(left, ctx)?;
    let r = eval(right, ctx)?;
    match op {
        BinOp::Add => match (&l, &r) {
            (FValue::Null, FValue::Null) => Ok(FValue::Null),
            (FValue::Text(_), _) | (_, FValue::Text(_)) => check_text(text_of(&l) + &text_of(&r)),
            _ => finite(num(&l) + num(&r), "'+'"),
        },
        BinOp::Sub => finite(num(&l) - num(&r), "'-'"),
        BinOp::Mul => finite(num(&l) * num(&r), "'*'"),
        BinOp::Div => {
            if num(&r) == 0.0 {
                fail("Cannot divide by zero.")
            } else {
                finite(num(&l) / num(&r), "'/'")
            }
        }
        BinOp::Rem => {
            if num(&r) == 0.0 {
                fail("Cannot divide by zero.")
            } else {
                finite(num(&l) % num(&r), "'%'")
            }
        }
        BinOp::Pow => finite(num(&l).powf(num(&r)), "'^'"),
        BinOp::Eq => Ok(FValue::Bool(items_equal(&l, &r))),
        BinOp::NotEq => Ok(FValue::Bool(!items_equal(&l, &r))),
        BinOp::Lt => Ok(FValue::Bool(compare(&l, &r) == Some(Ordering::Less))),
        BinOp::Le => Ok(FValue::Bool(matches!(
            compare(&l, &r),
            Some(Ordering::Less | Ordering::Equal)
        ))),
        BinOp::Gt => Ok(FValue::Bool(compare(&l, &r) == Some(Ordering::Greater))),
        BinOp::Ge => Ok(FValue::Bool(matches!(
            compare(&l, &r),
            Some(Ordering::Greater | Ordering::Equal)
        ))),
        BinOp::And | BinOp::Or => unreachable!("handled above"),
    }
}

/// Resolves a possibly negative position against a length, clamped to `0..=len`.
fn position(value: f64, len: usize) -> usize {
    let n = value.trunc();
    let len_f = len as f64;
    let resolved = if n < 0.0 { len_f + n } else { n };
    resolved.clamp(0.0, len_f) as usize
}

fn numbers_of(values: &[FValue]) -> Vec<f64> {
    values
        .iter()
        .flat_map(|v| match v {
            FValue::List(items) => items.iter().collect::<Vec<_>>(),
            other => vec![other],
        })
        .filter_map(|v| match v {
            FValue::Number(n) => Some(*n),
            FValue::Bool(_)
            | FValue::Null
            | FValue::Text(_)
            | FValue::Date(_)
            | FValue::List(_) => None,
        })
        .collect()
}

fn add_to_date(d: NaiveDateTime, n: f64, unit: &str) -> Result<NaiveDateTime, EvalError> {
    let out_of_range = || EvalError("That date is out of the supported range.".to_string());
    if !n.is_finite() || n.abs() > 1e9 {
        return Err(out_of_range());
    }
    let n = n.trunc() as i64;
    let delta = match unit {
        "minutes" => TimeDelta::try_minutes(n),
        "hours" => TimeDelta::try_hours(n),
        "days" => TimeDelta::try_days(n),
        "weeks" => TimeDelta::try_weeks(n),
        "months" | "years" => {
            let months = if unit == "years" {
                n.checked_mul(12)
            } else {
                Some(n)
            }
            .ok_or_else(out_of_range)?;
            let count =
                Months::new(u32::try_from(months.unsigned_abs()).map_err(|_| out_of_range())?);
            return if months >= 0 {
                d.checked_add_months(count)
            } else {
                d.checked_sub_months(count)
            }
            .ok_or_else(out_of_range);
        }
        _ => None,
    };
    delta
        .and_then(|d2| d.checked_add_signed(d2))
        .ok_or_else(out_of_range)
}

fn months_between(a: NaiveDateTime, b: NaiveDateTime) -> i64 {
    let mut months =
        i64::from(a.year() - b.year()) * 12 + i64::from(a.month()) - i64::from(b.month());
    let a_rest = (a.day(), a.time());
    let b_rest = (b.day(), b.time());
    if months > 0 && a_rest < b_rest {
        months -= 1;
    } else if months < 0 && a_rest > b_rest {
        months += 1;
    }
    months
}

fn between(a: NaiveDateTime, b: NaiveDateTime, unit: &str) -> f64 {
    let delta = a - b;
    match unit {
        "minutes" => delta.num_minutes() as f64,
        "hours" => delta.num_hours() as f64,
        "days" => delta.num_days() as f64,
        "weeks" => delta.num_weeks() as f64,
        "months" => months_between(a, b) as f64,
        _ => (months_between(a, b) / 12) as f64,
    }
}

fn format_date_pattern(d: &NaiveDateTime, pattern: &str) -> String {
    const TOKENS: [(&str, &str); 10] = [
        ("YYYY", "%Y"),
        ("MMMM", "%B"),
        ("dddd", "%A"),
        ("MMM", "%b"),
        ("ddd", "%a"),
        ("MM", "%m"),
        ("DD", "%d"),
        ("HH", "%H"),
        ("mm", "%M"),
        ("ss", "%S"),
    ];
    let chars: Vec<char> = pattern.chars().collect();
    let mut out = String::new();
    let mut i = 0;
    'outer: while i < chars.len() {
        for (token, chrono_format) in TOKENS {
            let width = token.len();
            if chars.len() - i >= width && chars[i..i + width].iter().copied().eq(token.chars()) {
                out.push_str(&d.format(chrono_format).to_string());
                i += width;
                continue 'outer;
            }
        }
        out.push(chars[i]);
        i += 1;
    }
    out
}

fn eval_call(name: &str, args: &[Expr], ctx: &dyn EvalContext) -> Result<FValue, EvalError> {
    // Special forms: only the branch that is needed gets evaluated.
    match name {
        "if" => {
            return if truthy(&eval(&args[0], ctx)?) {
                eval(&args[1], ctx)
            } else {
                eval(&args[2], ctx)
            };
        }
        "and" => {
            for arg in args {
                if !truthy(&eval(arg, ctx)?) {
                    return Ok(FValue::Bool(false));
                }
            }
            return Ok(FValue::Bool(true));
        }
        "or" => {
            for arg in args {
                if truthy(&eval(arg, ctx)?) {
                    return Ok(FValue::Bool(true));
                }
            }
            return Ok(FValue::Bool(false));
        }
        _ => {}
    }

    let values: Vec<FValue> = args
        .iter()
        .map(|a| eval(a, ctx))
        .collect::<Result<_, _>>()?;
    let unit = |index: usize| -> &str {
        match args.get(index).map(|a| &a.kind) {
            Some(ExprKind::Text(u)) => u.as_str(),
            _ => "days",
        }
    };

    match name {
        "abs" => Ok(FValue::Number(num(&values[0]).abs())),
        "floor" => Ok(FValue::Number(num(&values[0]).floor())),
        "ceil" => Ok(FValue::Number(num(&values[0]).ceil())),
        "round" => {
            let digits = values.get(1).map_or(0.0, num).trunc().clamp(-15.0, 15.0);
            let factor = 10f64.powf(digits);
            finite((num(&values[0]) * factor).round() / factor, "round()")
        }
        "min" | "max" | "sum" => {
            let numbers = numbers_of(&values);
            Ok(match name {
                "sum" => FValue::Number(numbers.iter().sum()),
                _ if numbers.is_empty() => FValue::Null,
                "min" => FValue::Number(numbers.iter().copied().fold(f64::INFINITY, f64::min)),
                _ => FValue::Number(numbers.iter().copied().fold(f64::NEG_INFINITY, f64::max)),
            })
        }
        "concat" => check_text(values.iter().map(text_of).collect()),
        "contains" => Ok(FValue::Bool(match &values[0] {
            FValue::List(items) => items.iter().any(|i| items_equal(i, &values[1])),
            other => text_of(other).contains(&text_of(&values[1])),
        })),
        "substring" => {
            let chars: Vec<char> = text_of(&values[0]).chars().collect();
            let start = position(num(&values[1]), chars.len());
            let end = values
                .get(2)
                .map_or(chars.len(), |e| position(num(e), chars.len()));
            Ok(FValue::Text(if start < end {
                chars[start..end].iter().collect()
            } else {
                String::new()
            }))
        }
        "length" => Ok(FValue::Number(match &values[0] {
            FValue::List(items) => items.len() as f64,
            other => text_of(other).chars().count() as f64,
        })),
        "lower" => Ok(FValue::Text(text_of(&values[0]).to_lowercase())),
        "upper" => Ok(FValue::Text(text_of(&values[0]).to_uppercase())),
        "replace" => {
            let find = text_of(&values[1]);
            if find.is_empty() {
                return Ok(FValue::Text(text_of(&values[0])));
            }
            check_text(text_of(&values[0]).replace(&find, &text_of(&values[2])))
        }
        "not" => Ok(FValue::Bool(!truthy(&values[0]))),
        "empty" => Ok(FValue::Bool(match &values[0] {
            FValue::Null => true,
            FValue::Text(s) => s.is_empty(),
            FValue::List(items) => items.is_empty(),
            _ => false,
        })),
        "now" => Ok(FValue::Date(ctx.now())),
        "dateAdd" => match &values[0] {
            FValue::Date(d) => Ok(FValue::Date(add_to_date(*d, num(&values[1]), unit(2))?)),
            _ => Ok(FValue::Null),
        },
        "dateBetween" => match (&values[0], &values[1]) {
            (FValue::Date(a), FValue::Date(b)) => Ok(FValue::Number(between(*a, *b, unit(2)))),
            _ => Ok(FValue::Null),
        },
        "formatDate" => match &values[0] {
            FValue::Date(d) => check_text(format_date_pattern(d, &text_of(&values[1]))),
            _ => Ok(FValue::Text(String::new())),
        },
        "slice" => {
            let items = match &values[0] {
                FValue::List(items) => items.as_slice(),
                _ => &[],
            };
            let start = position(num(&values[1]), items.len());
            let end = values
                .get(2)
                .map_or(items.len(), |e| position(num(e), items.len()));
            Ok(FValue::List(if start < end {
                items[start..end].to_vec()
            } else {
                Vec::new()
            }))
        }
        "join" => {
            let items = match &values[0] {
                FValue::List(items) => items.as_slice(),
                _ => &[],
            };
            let separator = text_of(&values[1]);
            check_text(
                items
                    .iter()
                    .map(text_of)
                    .collect::<Vec<_>>()
                    .join(&separator),
            )
        }
        other => fail(format!("The function '{other}' is not available.")),
    }
}
