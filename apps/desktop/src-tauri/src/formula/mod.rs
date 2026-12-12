// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Sandboxed formula language for database properties.
//!
//! A formula is parsed into a syntax tree and evaluated by walking it. There is no `eval`, no
//! access to the file system, network or process, and no user-defined recursion, so the only
//! things a formula can do are the built-in functions listed in `docs/formulas.md`.
//!
//! Pipeline: [`compile`] (lex, parse, check types) then [`evaluate`] once per row.

mod check;
mod eval;
mod lexer;
mod parser;

pub use eval::{evaluate, format_date, EvalContext, EvalError, FValue};
pub use parser::rename_property_reference;

use std::fmt;

/// Stack reserved for formula work. Nesting limits keep real use far below this; the margin
/// means a hostile formula can never overflow the stack and abort the app.
const FORMULA_STACK_BYTES: usize = 16 * 1024 * 1024;

/// Runs `work` on a thread with a large dedicated stack and returns its result. Use it around
/// [`compile`] and [`evaluate`] whenever the formula text comes from a user.
pub fn with_formula_stack<R: Send>(work: impl FnOnce() -> R + Send) -> Result<R, std::io::Error> {
    std::thread::scope(|scope| {
        let handle = std::thread::Builder::new()
            .name("formula".to_string())
            .stack_size(FORMULA_STACK_BYTES)
            .spawn_scoped(scope, work)?;
        Ok(handle
            .join()
            .unwrap_or_else(|panic| std::panic::resume_unwind(panic)))
    })
}

/// Longest formula accepted, in characters.
pub const MAX_FORMULA_CHARS: usize = 10_000;

/// A range of characters in the formula source: `start` is inclusive, `end` exclusive.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Span {
    pub start: usize,
    pub end: usize,
}

impl Span {
    pub fn new(start: usize, end: usize) -> Self {
        Self { start, end }
    }

    pub fn join(self, other: Span) -> Span {
        Span::new(self.start.min(other.start), self.end.max(other.end))
    }
}

/// Why a formula was rejected, and where in the source.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FormulaError {
    pub message: String,
    pub span: Span,
}

impl FormulaError {
    pub(crate) fn new(message: impl Into<String>, span: Span) -> Self {
        Self {
            message: message.into(),
            span,
        }
    }
}

impl fmt::Display for FormulaError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "{} (characters {}-{})",
            self.message,
            self.span.start + 1,
            self.span.end.max(self.span.start + 1)
        )
    }
}

impl std::error::Error for FormulaError {}

/// The type of a formula value, known before any row is evaluated.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FType {
    Number,
    Text,
    Bool,
    Date,
    List(Box<FType>),
    /// The element type of an empty list, which fits any list.
    Any,
}

impl FType {
    pub fn describe(&self) -> &'static str {
        match self {
            FType::Number => "a number",
            FType::Text => "text",
            FType::Bool => "a checkbox (true or false)",
            FType::Date => "a date",
            FType::List(_) => "a list",
            FType::Any => "a value",
        }
    }

    /// Whether a value of `other` can stand where `self` is expected.
    pub(crate) fn accepts(&self, other: &FType) -> bool {
        match (self, other) {
            (FType::Any, _) | (_, FType::Any) => true,
            (FType::List(a), FType::List(b)) => a.accepts(b),
            (a, b) => a == b,
        }
    }
}

/// Looks up the type of a property by name while a formula is being checked.
pub trait PropertyTypes {
    /// The type of `prop("name")`, or a user-facing reason why it cannot be used.
    fn type_of(&self, name: &str) -> Result<FType, String>;
}

/// A formula that passed all checks and is ready to evaluate.
#[derive(Debug, Clone)]
pub struct Formula {
    ast: parser::Expr,
    result_type: FType,
    references: Vec<String>,
}

impl Formula {
    pub fn result_type(&self) -> &FType {
        &self.result_type
    }

    /// Names of the properties the formula reads, in order of first use.
    pub fn references(&self) -> &[String] {
        &self.references
    }
}

/// Parses and type-checks a formula.
pub fn compile(source: &str, props: &dyn PropertyTypes) -> Result<Formula, FormulaError> {
    let length = source.chars().count();
    if length > MAX_FORMULA_CHARS {
        return Err(FormulaError::new(
            format!("This formula is too long (limit {MAX_FORMULA_CHARS} characters). Split it into smaller formulas."),
            Span::new(MAX_FORMULA_CHARS, length),
        ));
    }
    let tokens = lexer::lex(source)?;
    let ast = parser::parse(tokens, length)?;
    let mut references = Vec::new();
    let result_type = check::check(&ast, props, &mut references)?;
    Ok(Formula {
        ast,
        result_type,
        references,
    })
}
