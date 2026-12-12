// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use super::{FormulaError, Span};

#[derive(Debug, Clone, PartialEq)]
pub enum Tok {
    Number(f64),
    Text(String),
    Ident(String),
    LParen,
    RParen,
    LBracket,
    RBracket,
    Comma,
    Plus,
    Minus,
    Star,
    Slash,
    Percent,
    Caret,
    EqEq,
    NotEq,
    Lt,
    Le,
    Gt,
    Ge,
    AndAnd,
    OrOr,
    Bang,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Token {
    pub tok: Tok,
    pub span: Span,
}

/// Short description of a token for error messages.
pub fn describe(tok: &Tok) -> String {
    match tok {
        Tok::Number(n) => format!("the number {n}"),
        Tok::Text(_) => "a piece of text".to_string(),
        Tok::Ident(name) => format!("'{name}'"),
        Tok::LParen => "'('".to_string(),
        Tok::RParen => "')'".to_string(),
        Tok::LBracket => "'['".to_string(),
        Tok::RBracket => "']'".to_string(),
        Tok::Comma => "','".to_string(),
        Tok::Plus => "'+'".to_string(),
        Tok::Minus => "'-'".to_string(),
        Tok::Star => "'*'".to_string(),
        Tok::Slash => "'/'".to_string(),
        Tok::Percent => "'%'".to_string(),
        Tok::Caret => "'^'".to_string(),
        Tok::EqEq => "'=='".to_string(),
        Tok::NotEq => "'!='".to_string(),
        Tok::Lt => "'<'".to_string(),
        Tok::Le => "'<='".to_string(),
        Tok::Gt => "'>'".to_string(),
        Tok::Ge => "'>='".to_string(),
        Tok::AndAnd => "'&&'".to_string(),
        Tok::OrOr => "'||'".to_string(),
        Tok::Bang => "'!'".to_string(),
    }
}

pub fn lex(source: &str) -> Result<Vec<Token>, FormulaError> {
    let chars: Vec<char> = source.chars().collect();
    let mut tokens = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        let start = i;
        if c.is_whitespace() {
            i += 1;
            continue;
        }
        if c.is_ascii_digit() {
            while i < chars.len() && chars[i].is_ascii_digit() {
                i += 1;
            }
            if i < chars.len() && chars[i] == '.' {
                i += 1;
                let digits_start = i;
                while i < chars.len() && chars[i].is_ascii_digit() {
                    i += 1;
                }
                if i == digits_start {
                    return Err(FormulaError::new(
                        "A number cannot end with a decimal point. Add digits after the '.' or remove it.",
                        Span::new(start, i),
                    ));
                }
                if i < chars.len() && chars[i] == '.' {
                    let mut end = i + 1;
                    while end < chars.len() && (chars[end].is_ascii_digit() || chars[end] == '.') {
                        end += 1;
                    }
                    return Err(FormulaError::new(
                        format!(
                            "'{}' is not a valid number. A number can have only one decimal point.",
                            chars[start..end].iter().collect::<String>()
                        ),
                        Span::new(start, end),
                    ));
                }
            }
            let text: String = chars[start..i].iter().collect();
            let value: f64 = text.parse().map_err(|_| {
                FormulaError::new(
                    format!("'{text}' is not a valid number."),
                    Span::new(start, i),
                )
            })?;
            if !value.is_finite() {
                return Err(FormulaError::new(
                    "This number is too large.",
                    Span::new(start, i),
                ));
            }
            tokens.push(Token {
                tok: Tok::Number(value),
                span: Span::new(start, i),
            });
            continue;
        }
        if c.is_alphabetic() || c == '_' {
            while i < chars.len() && (chars[i].is_alphanumeric() || chars[i] == '_') {
                i += 1;
            }
            let name: String = chars[start..i].iter().collect();
            tokens.push(Token {
                tok: Tok::Ident(name),
                span: Span::new(start, i),
            });
            continue;
        }
        if c == '"' {
            i += 1;
            let mut text = String::new();
            let mut closed = false;
            while i < chars.len() {
                match chars[i] {
                    '"' => {
                        i += 1;
                        closed = true;
                        break;
                    }
                    '\\' => {
                        let Some(next) = chars.get(i + 1) else {
                            return Err(FormulaError::new(
                                "This text ends with a backslash. Write \\\\ for a backslash.",
                                Span::new(start, chars.len()),
                            ));
                        };
                        match next {
                            '"' => text.push('"'),
                            '\\' => text.push('\\'),
                            'n' => text.push('\n'),
                            't' => text.push('\t'),
                            other => {
                                return Err(FormulaError::new(
                                    format!("'\\{other}' is not a valid escape. Use \\\", \\\\, \\n or \\t."),
                                    Span::new(i, i + 2),
                                ))
                            }
                        }
                        i += 2;
                    }
                    other => {
                        text.push(other);
                        i += 1;
                    }
                }
            }
            if !closed {
                return Err(FormulaError::new(
                    "This text is missing its closing quote. Add a \" at the end.",
                    Span::new(start, chars.len()),
                ));
            }
            tokens.push(Token {
                tok: Tok::Text(text),
                span: Span::new(start, i),
            });
            continue;
        }
        let next = chars.get(i + 1).copied();
        let (tok, width) = match (c, next) {
            ('(', _) => (Tok::LParen, 1),
            (')', _) => (Tok::RParen, 1),
            ('[', _) => (Tok::LBracket, 1),
            (']', _) => (Tok::RBracket, 1),
            (',', _) => (Tok::Comma, 1),
            ('+', _) => (Tok::Plus, 1),
            ('-', _) => (Tok::Minus, 1),
            ('*', _) => (Tok::Star, 1),
            ('/', _) => (Tok::Slash, 1),
            ('%', _) => (Tok::Percent, 1),
            ('^', _) => (Tok::Caret, 1),
            ('=', Some('=')) => (Tok::EqEq, 2),
            ('!', Some('=')) => (Tok::NotEq, 2),
            ('<', Some('=')) => (Tok::Le, 2),
            ('>', Some('=')) => (Tok::Ge, 2),
            ('&', Some('&')) => (Tok::AndAnd, 2),
            ('|', Some('|')) => (Tok::OrOr, 2),
            ('<', _) => (Tok::Lt, 1),
            ('>', _) => (Tok::Gt, 1),
            ('!', _) => (Tok::Bang, 1),
            ('=', _) => {
                return Err(FormulaError::new(
                    "A single '=' is not allowed. Use '==' to check whether two values are equal.",
                    Span::new(i, i + 1),
                ))
            }
            ('&', _) => {
                return Err(FormulaError::new(
                    "A single '&' is not allowed. Use '&&' (or the and() function) to require both conditions.",
                    Span::new(i, i + 1),
                ))
            }
            ('|', _) => {
                return Err(FormulaError::new(
                    "A single '|' is not allowed. Use '||' (or the or() function) to accept either condition.",
                    Span::new(i, i + 1),
                ))
            }
            ('\'', _) => {
                return Err(FormulaError::new(
                    "Text must be wrapped in double quotes (\"like this\"), not single quotes.",
                    Span::new(i, i + 1),
                ))
            }
            (other, _) => {
                return Err(FormulaError::new(
                    format!("'{other}' is not allowed in a formula."),
                    Span::new(i, i + 1),
                ))
            }
        };
        i += width;
        tokens.push(Token {
            tok,
            span: Span::new(start, i),
        });
    }
    Ok(tokens)
}
