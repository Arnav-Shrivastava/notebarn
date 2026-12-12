// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use super::lexer::{describe, lex, Tok, Token};
use super::{FormulaError, Span};

const MAX_PARSE_DEPTH: usize = 32;
const MAX_AST_HEIGHT: usize = 100;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UnOp {
    Neg,
    Not,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BinOp {
    Or,
    And,
    Eq,
    NotEq,
    Lt,
    Le,
    Gt,
    Ge,
    Add,
    Sub,
    Mul,
    Div,
    Rem,
    Pow,
}

impl BinOp {
    pub fn symbol(self) -> &'static str {
        match self {
            BinOp::Or => "||",
            BinOp::And => "&&",
            BinOp::Eq => "==",
            BinOp::NotEq => "!=",
            BinOp::Lt => "<",
            BinOp::Le => "<=",
            BinOp::Gt => ">",
            BinOp::Ge => ">=",
            BinOp::Add => "+",
            BinOp::Sub => "-",
            BinOp::Mul => "*",
            BinOp::Div => "/",
            BinOp::Rem => "%",
            BinOp::Pow => "^",
        }
    }
}

#[derive(Debug, Clone)]
pub struct Expr {
    pub kind: ExprKind,
    pub span: Span,
    /// Height of the tree below this node, so checking and evaluation can never recurse deeply.
    pub height: usize,
}

#[derive(Debug, Clone)]
pub enum ExprKind {
    Number(f64),
    Text(String),
    Bool(bool),
    List(Vec<Expr>),
    /// `prop("name")`; `name_span` covers the quoted name.
    Prop {
        name: String,
        name_span: Span,
    },
    Unary(UnOp, Box<Expr>),
    Binary(BinOp, Box<Expr>, Box<Expr>),
    Call {
        name: String,
        name_span: Span,
        args: Vec<Expr>,
    },
}

const LEVELS: &[&[(Tok, BinOp)]] = &[
    &[(Tok::OrOr, BinOp::Or)],
    &[(Tok::AndAnd, BinOp::And)],
    &[(Tok::EqEq, BinOp::Eq), (Tok::NotEq, BinOp::NotEq)],
    &[
        (Tok::Lt, BinOp::Lt),
        (Tok::Le, BinOp::Le),
        (Tok::Gt, BinOp::Gt),
        (Tok::Ge, BinOp::Ge),
    ],
    &[(Tok::Plus, BinOp::Add), (Tok::Minus, BinOp::Sub)],
    &[
        (Tok::Star, BinOp::Mul),
        (Tok::Slash, BinOp::Div),
        (Tok::Percent, BinOp::Rem),
    ],
];

struct Parser {
    tokens: Vec<Token>,
    pos: usize,
    depth: usize,
    source_len: usize,
}

pub fn parse(tokens: Vec<Token>, source_len: usize) -> Result<Expr, FormulaError> {
    if tokens.is_empty() {
        return Err(FormulaError::new(
            "This formula is empty. Write an expression such as prop(\"Amount\") * 2.",
            Span::new(0, 0),
        ));
    }
    let mut parser = Parser {
        tokens,
        pos: 0,
        depth: 0,
        source_len,
    };
    let expr = parser.parse_expr()?;
    if let Some(token) = parser.peek() {
        let message = match &token.tok {
            Tok::RParen => "There is a ')' without a matching '('.".to_string(),
            Tok::RBracket => "There is a ']' without a matching '['.".to_string(),
            other => format!(
                "Unexpected {} after the end of the formula. Did you forget an operator such as + or &&?",
                describe(other)
            ),
        };
        return Err(FormulaError::new(message, token.span));
    }
    Ok(expr)
}

impl Parser {
    fn peek(&self) -> Option<&Token> {
        self.tokens.get(self.pos)
    }

    fn peek_tok(&self) -> Option<&Tok> {
        self.peek().map(|t| &t.tok)
    }

    fn end_span(&self) -> Span {
        Span::new(self.source_len, self.source_len)
    }

    fn enter(&mut self, at: Span) -> Result<(), FormulaError> {
        self.depth += 1;
        if self.depth > MAX_PARSE_DEPTH {
            return Err(FormulaError::new(
                "This formula is nested too deeply. Split it into smaller formulas.",
                at,
            ));
        }
        Ok(())
    }

    fn node(&self, kind: ExprKind, span: Span, height: usize) -> Result<Expr, FormulaError> {
        if height > MAX_AST_HEIGHT {
            return Err(FormulaError::new(
                "This formula is too complex. Split it into smaller formulas.",
                span,
            ));
        }
        Ok(Expr { kind, span, height })
    }

    fn parse_expr(&mut self) -> Result<Expr, FormulaError> {
        let at = self.peek().map_or_else(|| self.end_span(), |t| t.span);
        self.enter(at)?;
        let expr = self.parse_level(0)?;
        self.depth -= 1;
        Ok(expr)
    }

    fn parse_level(&mut self, level: usize) -> Result<Expr, FormulaError> {
        if level == LEVELS.len() {
            return self.parse_unary();
        }
        let mut left = self.parse_level(level + 1)?;
        loop {
            let Some(op) = self
                .peek_tok()
                .and_then(|t| LEVELS[level].iter().find(|(tok, _)| tok == t))
                .map(|(_, op)| *op)
            else {
                return Ok(left);
            };
            let op_span = self.tokens[self.pos].span;
            self.pos += 1;
            if self.peek().is_none() {
                return Err(FormulaError::new(
                    format!(
                        "Add a value after '{}' to finish the calculation.",
                        op.symbol()
                    ),
                    op_span,
                ));
            }
            let right = self.parse_level(level + 1)?;
            let span = left.span.join(right.span);
            let height = 1 + left.height.max(right.height);
            left = self.node(
                ExprKind::Binary(op, Box::new(left), Box::new(right)),
                span,
                height,
            )?;
        }
    }

    fn parse_unary(&mut self) -> Result<Expr, FormulaError> {
        let op = match self.peek_tok() {
            Some(Tok::Minus) => Some(UnOp::Neg),
            Some(Tok::Bang) => Some(UnOp::Not),
            _ => None,
        };
        let Some(op) = op else {
            return self.parse_power();
        };
        let op_span = self.tokens[self.pos].span;
        self.pos += 1;
        self.enter(op_span)?;
        let operand = self.parse_unary()?;
        self.depth -= 1;
        let span = op_span.join(operand.span);
        let height = 1 + operand.height;
        self.node(ExprKind::Unary(op, Box::new(operand)), span, height)
    }

    fn parse_power(&mut self) -> Result<Expr, FormulaError> {
        let base = self.parse_primary()?;
        if self.peek_tok() == Some(&Tok::Caret) {
            self.pos += 1;
            // Right associative: 2 ^ 3 ^ 2 is 2 ^ (3 ^ 2), and 2 ^ -1 is allowed.
            let at = self.peek().map_or_else(|| self.end_span(), |t| t.span);
            self.enter(at)?;
            let exponent = self.parse_unary()?;
            self.depth -= 1;
            let span = base.span.join(exponent.span);
            let height = 1 + base.height.max(exponent.height);
            return self.node(
                ExprKind::Binary(BinOp::Pow, Box::new(base), Box::new(exponent)),
                span,
                height,
            );
        }
        Ok(base)
    }

    fn parse_primary(&mut self) -> Result<Expr, FormulaError> {
        let Some(token) = self.peek().cloned() else {
            return Err(FormulaError::new(
                "The formula ends unexpectedly. Add a value to finish it.",
                self.end_span(),
            ));
        };
        match token.tok {
            Tok::Number(n) => {
                self.pos += 1;
                self.node(ExprKind::Number(n), token.span, 1)
            }
            Tok::Text(text) => {
                self.pos += 1;
                self.node(ExprKind::Text(text), token.span, 1)
            }
            Tok::LParen => {
                self.pos += 1;
                let inner = self.parse_expr()?;
                match self.peek() {
                    Some(t) if t.tok == Tok::RParen => {
                        let close = t.span;
                        self.pos += 1;
                        Ok(Expr {
                            span: token.span.join(close),
                            ..inner
                        })
                    }
                    Some(t) => Err(FormulaError::new(
                        format!(
                            "Expected ')' to close the '(' at character {} but found {}.",
                            token.span.start + 1,
                            describe(&t.tok)
                        ),
                        t.span,
                    )),
                    None => Err(FormulaError::new(
                        format!(
                            "Missing ')' to close the '(' at character {}.",
                            token.span.start + 1
                        ),
                        token.span,
                    )),
                }
            }
            Tok::LBracket => {
                self.pos += 1;
                let items = self.parse_items(&Tok::RBracket, token.span, "list")?;
                let end = items.1;
                let height = 1 + items.0.iter().map(|e| e.height).max().unwrap_or(0);
                self.node(ExprKind::List(items.0), token.span.join(end), height)
            }
            Tok::Ident(name) => {
                self.pos += 1;
                if self.peek_tok() == Some(&Tok::LParen) {
                    let open = self.tokens[self.pos].span;
                    self.pos += 1;
                    let (args, close) =
                        self.parse_items(&Tok::RParen, open, &format!("{name}()"))?;
                    return self.finish_call(name, token.span, args, token.span.join(close));
                }
                match name.as_str() {
                    "true" => self.node(ExprKind::Bool(true), token.span, 1),
                    "false" => self.node(ExprKind::Bool(false), token.span, 1),
                    _ => Err(FormulaError::new(
                        format!("Unknown name '{name}'. To read a property, write prop(\"{name}\"). Text must be in double quotes."),
                        token.span,
                    )),
                }
            }
            Tok::RParen => Err(FormulaError::new(
                "Unexpected ')'. Add a value before it, or remove it.",
                token.span,
            )),
            other => Err(FormulaError::new(
                format!(
                    "Unexpected {}. A value was expected here.",
                    describe(&other)
                ),
                token.span,
            )),
        }
    }

    /// Parses `item, item, ... <close>` after the opening token has been consumed.
    fn parse_items(
        &mut self,
        close: &Tok,
        open_span: Span,
        what: &str,
    ) -> Result<(Vec<Expr>, Span), FormulaError> {
        let mut items = Vec::new();
        if let Some(t) = self.peek() {
            if &t.tok == close {
                let span = t.span;
                self.pos += 1;
                return Ok((items, span));
            }
        }
        loop {
            items.push(self.parse_expr()?);
            match self.peek().cloned() {
                Some(t) if t.tok == Tok::Comma => {
                    self.pos += 1;
                    if let Some(next) = self.peek() {
                        if &next.tok == close {
                            return Err(FormulaError::new(
                                format!("There is an extra ',' before {}. Remove it or add another value.", describe(close)),
                                t.span,
                            ));
                        }
                    }
                }
                Some(t) if &t.tok == close => {
                    self.pos += 1;
                    return Ok((items, t.span));
                }
                Some(t) => {
                    return Err(FormulaError::new(
                        format!(
                            "Expected ',' or {} in {what} but found {}.",
                            describe(close),
                            describe(&t.tok)
                        ),
                        t.span,
                    ))
                }
                None => {
                    return Err(FormulaError::new(
                        format!(
                            "Missing {} to close {what}, opened at character {}.",
                            describe(close),
                            open_span.start + 1
                        ),
                        open_span,
                    ))
                }
            }
        }
    }

    fn finish_call(
        &self,
        name: String,
        name_span: Span,
        args: Vec<Expr>,
        span: Span,
    ) -> Result<Expr, FormulaError> {
        if name == "prop" {
            return match args.as_slice() {
                [Expr {
                    kind: ExprKind::Text(text),
                    span: arg_span,
                    ..
                }] => self.node(
                    ExprKind::Prop {
                        name: text.clone(),
                        name_span: *arg_span,
                    },
                    span,
                    1,
                ),
                _ => Err(FormulaError::new(
                    "prop() needs the property name in double quotes, like prop(\"Amount\").",
                    span,
                )),
            };
        }
        let height = 1 + args.iter().map(|a| a.height).max().unwrap_or(0);
        self.node(
            ExprKind::Call {
                name,
                name_span,
                args,
            },
            span,
            height,
        )
    }
}

fn collect_prop_spans(expr: &Expr, old: &str, out: &mut Vec<Span>) {
    match &expr.kind {
        ExprKind::Prop { name, name_span } if name == old => out.push(*name_span),
        ExprKind::List(items) | ExprKind::Call { args: items, .. } => {
            items.iter().for_each(|e| collect_prop_spans(e, old, out));
        }
        ExprKind::Unary(_, e) => collect_prop_spans(e, old, out),
        ExprKind::Binary(_, a, b) => {
            collect_prop_spans(a, old, out);
            collect_prop_spans(b, old, out);
        }
        _ => {}
    }
}

/// Rewrites `prop("old")` to `prop("new")` so formulas keep working when a property is renamed.
/// Returns `None` when the formula does not mention `old` or cannot be parsed.
pub fn rename_property_reference(source: &str, old: &str, new: &str) -> Option<String> {
    let length = source.chars().count();
    let ast = parse(lex(source).ok()?, length).ok()?;
    let mut spans = Vec::new();
    collect_prop_spans(&ast, old, &mut spans);
    if spans.is_empty() {
        return None;
    }
    let mut chars: Vec<char> = source.chars().collect();
    let quoted: Vec<char> = format!("\"{}\"", new.replace('\\', "\\\\").replace('"', "\\\""))
        .chars()
        .collect();
    spans.sort_by_key(|s| std::cmp::Reverse(s.start));
    for span in spans {
        chars.splice(span.start..span.end, quoted.iter().copied());
    }
    Some(chars.into_iter().collect())
}
