// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use super::parser::{BinOp, Expr, ExprKind, UnOp};
use super::{FType, FormulaError, PropertyTypes, Span};

pub const DATE_UNITS: [&str; 6] = ["minutes", "hours", "days", "weeks", "months", "years"];

struct FnSpec {
    name: &'static str,
    min: usize,
    max: usize,
}

const MANY: usize = usize::MAX;

const FUNCTIONS: &[FnSpec] = &[
    FnSpec {
        name: "abs",
        min: 1,
        max: 1,
    },
    FnSpec {
        name: "round",
        min: 1,
        max: 2,
    },
    FnSpec {
        name: "floor",
        min: 1,
        max: 1,
    },
    FnSpec {
        name: "ceil",
        min: 1,
        max: 1,
    },
    FnSpec {
        name: "min",
        min: 1,
        max: MANY,
    },
    FnSpec {
        name: "max",
        min: 1,
        max: MANY,
    },
    FnSpec {
        name: "sum",
        min: 1,
        max: MANY,
    },
    FnSpec {
        name: "concat",
        min: 1,
        max: MANY,
    },
    FnSpec {
        name: "contains",
        min: 2,
        max: 2,
    },
    FnSpec {
        name: "substring",
        min: 2,
        max: 3,
    },
    FnSpec {
        name: "length",
        min: 1,
        max: 1,
    },
    FnSpec {
        name: "lower",
        min: 1,
        max: 1,
    },
    FnSpec {
        name: "upper",
        min: 1,
        max: 1,
    },
    FnSpec {
        name: "replace",
        min: 3,
        max: 3,
    },
    FnSpec {
        name: "now",
        min: 0,
        max: 0,
    },
    FnSpec {
        name: "dateAdd",
        min: 3,
        max: 3,
    },
    FnSpec {
        name: "dateBetween",
        min: 3,
        max: 3,
    },
    FnSpec {
        name: "formatDate",
        min: 2,
        max: 2,
    },
    FnSpec {
        name: "if",
        min: 3,
        max: 3,
    },
    FnSpec {
        name: "and",
        min: 1,
        max: MANY,
    },
    FnSpec {
        name: "or",
        min: 1,
        max: MANY,
    },
    FnSpec {
        name: "not",
        min: 1,
        max: 1,
    },
    FnSpec {
        name: "empty",
        min: 1,
        max: 1,
    },
    FnSpec {
        name: "slice",
        min: 2,
        max: 3,
    },
    FnSpec {
        name: "join",
        min: 2,
        max: 2,
    },
];

fn edit_distance(a: &str, b: &str) -> usize {
    let a: Vec<char> = a.chars().collect();
    let b: Vec<char> = b.chars().collect();
    let mut previous: Vec<usize> = (0..=b.len()).collect();
    for (i, ca) in a.iter().enumerate() {
        let mut current = vec![i + 1];
        for (j, cb) in b.iter().enumerate() {
            let cost = usize::from(ca != cb);
            current.push(
                (previous[j] + cost)
                    .min(previous[j + 1] + 1)
                    .min(current[j] + 1),
            );
        }
        previous = current;
    }
    previous[b.len()]
}

fn suggest_function(name: &str) -> Option<&'static str> {
    FUNCTIONS
        .iter()
        .map(|f| {
            (
                f.name,
                edit_distance(&name.to_lowercase(), &f.name.to_lowercase()),
            )
        })
        .filter(|(_, d)| *d <= 2)
        .min_by_key(|(_, d)| *d)
        .map(|(n, _)| n)
}

/// The more specific of two compatible types, or `None` if they do not fit together.
fn unify(a: &FType, b: &FType) -> Option<FType> {
    match (a, b) {
        (FType::Any, other) | (other, FType::Any) => Some(other.clone()),
        (FType::List(x), FType::List(y)) => unify(x, y).map(|t| FType::List(Box::new(t))),
        (x, y) if x == y => Some(x.clone()),
        _ => None,
    }
}

fn is_scalar(t: &FType) -> bool {
    matches!(t, FType::Number | FType::Text | FType::Bool | FType::Date)
}

pub fn check(
    expr: &Expr,
    props: &dyn PropertyTypes,
    refs: &mut Vec<String>,
) -> Result<FType, FormulaError> {
    match &expr.kind {
        ExprKind::Number(_) => Ok(FType::Number),
        ExprKind::Text(_) => Ok(FType::Text),
        ExprKind::Bool(_) => Ok(FType::Bool),
        ExprKind::List(items) => {
            let mut element = FType::Any;
            for item in items {
                let t = check(item, props, refs)?;
                element = unify(&element, &t).ok_or_else(|| {
                    FormulaError::new(
                        "A list can only hold one kind of value, such as all numbers or all text.",
                        item.span,
                    )
                })?;
            }
            Ok(FType::List(Box::new(element)))
        }
        ExprKind::Prop { name, name_span } => {
            if !refs.contains(name) {
                refs.push(name.clone());
            }
            props
                .type_of(name)
                .map_err(|message| FormulaError::new(message, *name_span))
        }
        ExprKind::Unary(op, operand) => {
            let t = check(operand, props, refs)?;
            match (op, &t) {
                (UnOp::Neg, FType::Number) => Ok(FType::Number),
                (UnOp::Not, FType::Bool) => Ok(FType::Bool),
                (UnOp::Neg, other) => Err(FormulaError::new(
                    format!("'-' needs a number but got {}.", other.describe()),
                    expr.span,
                )),
                (UnOp::Not, other) => Err(FormulaError::new(
                    format!(
                        "'!' needs a checkbox (true or false) but got {}.",
                        other.describe()
                    ),
                    expr.span,
                )),
            }
        }
        ExprKind::Binary(op, left, right) => {
            let l = check(left, props, refs)?;
            let r = check(right, props, refs)?;
            check_binary(*op, &l, &r, expr.span)
        }
        ExprKind::Call {
            name,
            name_span,
            args,
        } => check_call(expr, name, *name_span, args, props, refs),
    }
}

fn check_binary(op: BinOp, l: &FType, r: &FType, span: Span) -> Result<FType, FormulaError> {
    let mismatch = || {
        FormulaError::new(
            format!(
                "'{}' cannot be used with {} and {}.{}",
                op.symbol(),
                l.describe(),
                r.describe(),
                if op == BinOp::Add && (l == &FType::Text || r == &FType::Text) {
                    " To join text with other values, use concat()."
                } else {
                    ""
                }
            ),
            span,
        )
    };
    match op {
        BinOp::Add => match (l, r) {
            (FType::Number, FType::Number) => Ok(FType::Number),
            (FType::Text, FType::Text) => Ok(FType::Text),
            _ => Err(mismatch()),
        },
        BinOp::Sub | BinOp::Mul | BinOp::Div | BinOp::Rem | BinOp::Pow => match (l, r) {
            (FType::Number, FType::Number) => Ok(FType::Number),
            _ => Err(mismatch()),
        },
        BinOp::Eq | BinOp::NotEq => {
            if is_scalar(l) && l == r {
                Ok(FType::Bool)
            } else {
                Err(FormulaError::new(
                    format!(
                        "'{}' can only compare two values of the same kind, but got {} and {}.",
                        op.symbol(),
                        l.describe(),
                        r.describe()
                    ),
                    span,
                ))
            }
        }
        BinOp::Lt | BinOp::Le | BinOp::Gt | BinOp::Ge => match (l, r) {
            (FType::Number, FType::Number) | (FType::Text, FType::Text) | (FType::Date, FType::Date) => Ok(FType::Bool),
            _ => Err(FormulaError::new(
                format!(
                    "'{}' can compare two numbers, two pieces of text or two dates, but got {} and {}.",
                    op.symbol(),
                    l.describe(),
                    r.describe()
                ),
                span,
            )),
        },
        BinOp::And | BinOp::Or => match (l, r) {
            (FType::Bool, FType::Bool) => Ok(FType::Bool),
            _ => Err(FormulaError::new(
                format!(
                    "'{}' needs two checkbox (true or false) values, but got {} and {}.",
                    op.symbol(),
                    l.describe(),
                    r.describe()
                ),
                span,
            )),
        },
    }
}

fn check_call(
    expr: &Expr,
    name: &str,
    name_span: Span,
    args: &[Expr],
    props: &dyn PropertyTypes,
    refs: &mut Vec<String>,
) -> Result<FType, FormulaError> {
    let Some(spec) = FUNCTIONS.iter().find(|f| f.name == name) else {
        let hint =
            suggest_function(name).map_or(String::new(), |s| format!(" Did you mean '{s}'?"));
        return Err(FormulaError::new(
            format!("Unknown function '{name}'.{hint}"),
            name_span,
        ));
    };
    if args.len() < spec.min || args.len() > spec.max {
        let expected = if spec.max == MANY {
            format!("at least {}", spec.min)
        } else if spec.min == spec.max {
            spec.min.to_string()
        } else {
            format!("{} to {}", spec.min, spec.max)
        };
        return Err(FormulaError::new(
            format!("{name}() needs {expected} value(s) but got {}.", args.len()),
            expr.span,
        ));
    }
    let mut types = Vec::with_capacity(args.len());
    for arg in args {
        types.push(check(arg, props, refs)?);
    }

    let expect = |index: usize, wanted: &FType| -> Result<(), FormulaError> {
        if wanted.accepts(&types[index]) {
            Ok(())
        } else {
            Err(FormulaError::new(
                format!(
                    "{name}() expects {} for value {} but got {}.",
                    wanted.describe(),
                    index + 1,
                    types[index].describe()
                ),
                args[index].span,
            ))
        }
    };
    let list_of = |t: FType| FType::List(Box::new(t));
    let unit_literal = |index: usize| -> Result<(), FormulaError> {
        match &args[index].kind {
            ExprKind::Text(unit) if DATE_UNITS.contains(&unit.as_str()) => Ok(()),
            _ => Err(FormulaError::new(
                format!("{name}() needs a unit in quotes: one of \"minutes\", \"hours\", \"days\", \"weeks\", \"months\" or \"years\"."),
                args[index].span,
            )),
        }
    };

    match name {
        "abs" | "floor" | "ceil" => {
            expect(0, &FType::Number)?;
            Ok(FType::Number)
        }
        "round" => {
            for i in 0..args.len() {
                expect(i, &FType::Number)?;
            }
            Ok(FType::Number)
        }
        "min" | "max" | "sum" => {
            if args.len() == 1 && matches!(types[0], FType::List(_)) {
                expect(0, &list_of(FType::Number))?;
            } else {
                for i in 0..args.len() {
                    expect(i, &FType::Number)?;
                }
            }
            Ok(FType::Number)
        }
        "concat" => {
            for (i, t) in types.iter().enumerate() {
                if !is_scalar(t) {
                    return Err(FormulaError::new(
                        format!("concat() can join numbers, text, checkboxes and dates, but value {} is {}. Use join() for lists.", i + 1, t.describe()),
                        args[i].span,
                    ));
                }
            }
            Ok(FType::Text)
        }
        "contains" => match &types[0] {
            FType::List(element) => {
                if element.accepts(&types[1]) {
                    Ok(FType::Bool)
                } else {
                    expect(1, element)?;
                    Ok(FType::Bool)
                }
            }
            _ => {
                expect(0, &FType::Text)?;
                expect(1, &FType::Text)?;
                Ok(FType::Bool)
            }
        },
        "substring" => {
            expect(0, &FType::Text)?;
            expect(1, &FType::Number)?;
            if args.len() == 3 {
                expect(2, &FType::Number)?;
            }
            Ok(FType::Text)
        }
        "length" => {
            if matches!(types[0], FType::Text | FType::List(_)) {
                Ok(FType::Number)
            } else {
                Err(FormulaError::new(
                    format!(
                        "length() expects text or a list but got {}.",
                        types[0].describe()
                    ),
                    args[0].span,
                ))
            }
        }
        "lower" | "upper" => {
            expect(0, &FType::Text)?;
            Ok(FType::Text)
        }
        "replace" => {
            for i in 0..3 {
                expect(i, &FType::Text)?;
            }
            Ok(FType::Text)
        }
        "now" => Ok(FType::Date),
        "dateAdd" => {
            expect(0, &FType::Date)?;
            expect(1, &FType::Number)?;
            unit_literal(2)?;
            Ok(FType::Date)
        }
        "dateBetween" => {
            expect(0, &FType::Date)?;
            expect(1, &FType::Date)?;
            unit_literal(2)?;
            Ok(FType::Number)
        }
        "formatDate" => {
            expect(0, &FType::Date)?;
            expect(1, &FType::Text)?;
            Ok(FType::Text)
        }
        "if" => {
            expect(0, &FType::Bool)?;
            unify(&types[1], &types[2]).ok_or_else(|| {
                FormulaError::new(
                    format!(
                        "if() must return the same kind of value in both branches, but got {} and {}.",
                        types[1].describe(),
                        types[2].describe()
                    ),
                    args[2].span,
                )
            })
        }
        "and" | "or" => {
            for i in 0..args.len() {
                expect(i, &FType::Bool)?;
            }
            Ok(FType::Bool)
        }
        "not" => {
            expect(0, &FType::Bool)?;
            Ok(FType::Bool)
        }
        "empty" => Ok(FType::Bool),
        "slice" => {
            if !matches!(types[0], FType::List(_)) {
                return Err(FormulaError::new(
                    format!(
                        "slice() expects a list for value 1 but got {}.",
                        types[0].describe()
                    ),
                    args[0].span,
                ));
            }
            for i in 1..args.len() {
                expect(i, &FType::Number)?;
            }
            Ok(types[0].clone())
        }
        "join" => {
            match &types[0] {
                FType::List(element) if is_scalar(element) || **element == FType::Any => {}
                other => {
                    return Err(FormulaError::new(
                        format!("join() expects a list of numbers, text, checkboxes or dates for value 1 but got {}.", other.describe()),
                        args[0].span,
                    ))
                }
            }
            expect(1, &FType::Text)?;
            Ok(FType::Text)
        }
        other => unreachable!("function '{other}' is in the table but not handled"),
    }
}
