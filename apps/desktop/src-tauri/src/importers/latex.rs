// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! BibTeX fields are LaTeX source: `M{\"u}ller`, `{DNA}`, `Smith \& Sons`. The library and the
//! bibliography want the text it stands for, and a `.bib` export wants it written back.

use unicode_normalization::UnicodeNormalization;

/// A field as plain text: accents and escapes become characters, grouping braces go, and LaTeX's
/// dashes and quotation marks become the marks they print. Math is left as written, and so is a
/// command this does not know.
pub fn text(source: &str) -> String {
    Decoder::new(source, Mode::Text).run()
}

/// Accents and escapes only, for a name list: braces stay, because `{World Health Organization}`
/// means one name.
pub fn names(source: &str) -> String {
    Decoder::new(source, Mode::Names).run()
}

/// A name stored by an earlier version, which removed the braces first and so joined an accent
/// command to the letters after it: `Fran\ccois` was `Fran\c{c}ois`.
pub fn stored_name(source: &str) -> String {
    Decoder::new(source, Mode::StoredName).run()
}

/// A DOI or web address, where only the escapes mean something.
pub fn address(source: &str) -> String {
    let mut out = source
        .strip_prefix("\\url{")
        .and_then(|rest| rest.strip_suffix('}'))
        .unwrap_or(source)
        .to_string();
    for escaped in ['_', '&', '%', '#'] {
        out = out.replace(&format!("\\{escaped}"), &escaped.to_string());
    }
    out
}

/// Plain text as a `.bib` field: the characters LaTeX reserves are escaped, and words with a
/// capital inside them are braced so that a style does not lower them. Math, commands and
/// anything already escaped or braced are left alone.
pub fn to_bibtex(plain: &str, protect_capitals: bool) -> String {
    let chars: Vec<char> = plain.chars().collect();
    // An odd one cannot be math, so it is a currency sign.
    let math = chars
        .iter()
        .enumerate()
        .filter(|(i, c)| **c == '$' && (*i == 0 || chars[i - 1] != '\\'))
        .count()
        % 2
        == 0;
    let mut out = String::with_capacity(plain.len());
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if c == '\\' {
            out.push(c);
            i += 1;
            while i < chars.len() && chars[i].is_ascii_alphabetic() {
                out.push(chars[i]);
                i += 1;
            }
            if i < chars.len() && chars[i - 1] == '\\' {
                out.push(chars[i]);
                i += 1;
            }
        } else if c == '$' && math {
            let end = closing_dollar(&chars, i).unwrap_or(i);
            out.extend(&chars[i..=end]);
            i = end + 1;
        } else if matches!(c, '&' | '%' | '#' | '_' | '$') {
            out.push('\\');
            out.push(c);
            i += 1;
        } else if c.is_alphanumeric() {
            let end = chars[i..]
                .iter()
                .position(|c| !c.is_alphanumeric())
                .map_or(chars.len(), |n| i + n);
            let word: String = chars[i..end].iter().collect();
            let braced = i > 0 && chars[i - 1] == '{';
            if protect_capitals && !braced && word.chars().skip(1).any(char::is_uppercase) {
                out.push_str(&format!("{{{word}}}"));
            } else {
                out.push_str(&word);
            }
            i = end;
        } else {
            out.push(c);
            i += 1;
        }
    }
    out
}

fn closing_dollar(chars: &[char], open: usize) -> Option<usize> {
    (open + 1..chars.len()).find(|&i| chars[i] == '$' && chars[i - 1] != '\\')
}

#[derive(Clone, Copy, PartialEq)]
enum Mode {
    Text,
    Names,
    StoredName,
}

/// Commands that stand for a letter of their own.
const LETTERS: &[(&str, char)] = &[
    ("ss", 'ß'),
    ("ae", 'æ'),
    ("AE", 'Æ'),
    ("oe", 'œ'),
    ("OE", 'Œ'),
    ("aa", 'å'),
    ("AA", 'Å'),
    ("o", 'ø'),
    ("O", 'Ø'),
    ("l", 'ł'),
    ("L", 'Ł'),
    ("i", 'ı'),
    ("j", 'ȷ'),
];

/// Commands that only style their argument: the command goes and the argument stays.
const STYLING: &[&str] = &[
    "emph",
    "enquote",
    "mbox",
    "text",
    "textbf",
    "textit",
    "textnormal",
    "textrm",
    "textsc",
    "textsf",
    "textsl",
    "textsubscript",
    "textsuperscript",
    "texttt",
    "textup",
];

/// The combining mark an accent command puts on a letter.
fn mark(accent: char) -> Option<char> {
    Some(match accent {
        '`' => '\u{300}',
        '\'' => '\u{301}',
        '^' => '\u{302}',
        '~' => '\u{303}',
        '=' => '\u{304}',
        'u' => '\u{306}',
        '.' => '\u{307}',
        '"' => '\u{308}',
        'r' => '\u{30a}',
        'H' => '\u{30b}',
        'v' => '\u{30c}',
        'd' => '\u{323}',
        'c' => '\u{327}',
        'k' => '\u{328}',
        'b' => '\u{331}',
        _ => return None,
    })
}

struct Decoder {
    chars: Vec<char>,
    at: usize,
    mode: Mode,
    out: String,
}

impl Decoder {
    fn new(source: &str, mode: Mode) -> Self {
        Self {
            chars: source.chars().collect(),
            at: 0,
            mode,
            out: String::with_capacity(source.len()),
        }
    }

    fn peek(&self, ahead: usize) -> Option<char> {
        self.chars.get(self.at + ahead).copied()
    }

    fn run(mut self) -> String {
        let prose = self.mode == Mode::Text;
        while let Some(c) = self.peek(0) {
            match c {
                '$' => match closing_dollar(&self.chars, self.at) {
                    Some(end) => {
                        self.out.extend(&self.chars[self.at..=end]);
                        self.at = end + 1;
                    }
                    None => self.take(c, 1),
                },
                '\\' => self.command(),
                '{' | '}' if prose => self.at += 1,
                '~' => self.take(' ', 1),
                '-' if prose && self.peek(1) == Some('-') => {
                    if self.peek(2) == Some('-') {
                        self.take('—', 3);
                    } else {
                        self.take('–', 2);
                    }
                }
                '`' if prose && self.peek(1) == Some('`') => self.take('“', 2),
                '\'' if prose && self.peek(1) == Some('\'') => self.take('”', 2),
                _ => self.take(c, 1),
            }
        }
        self.out
    }

    fn take(&mut self, c: char, length: usize) {
        self.out.push(c);
        self.at += length;
    }

    fn command(&mut self) {
        let start = self.at;
        self.at += 1;
        let Some(first) = self.peek(0) else {
            self.out.push('\\');
            return;
        };
        if !first.is_ascii_alphabetic() {
            self.at += 1;
            match first {
                '&' | '%' | '#' | '_' | '$' | '{' | '}' => self.out.push(first),
                '\\' | ' ' | ',' => self.out.push(' '),
                '-' | '/' | '@' => {}
                _ => match mark(first) {
                    Some(mark) => self.accent(start, mark),
                    None => self.out.extend(['\\', first]),
                },
            }
            return;
        }
        let mut name = String::new();
        while let Some(c) = self.peek(0).filter(char::is_ascii_alphabetic) {
            name.push(c);
            self.at += 1;
        }
        if let Some((_, letter)) = LETTERS.iter().find(|(known, _)| *known == name) {
            self.out.push(*letter);
            self.end_of_command();
        } else if let Some(mark) = single(&name).and_then(mark) {
            self.accent(start, mark);
        } else if name == "url" && self.peek(0) == Some('{') {
            self.url();
        } else if STYLING.contains(&name.as_str()) {
            self.end_of_command();
        } else if matches!(name.as_str(), "TeX" | "LaTeX" | "BibTeX") {
            self.out.push_str(&name);
            self.end_of_command();
        } else if name == "textendash" || name == "textemdash" {
            self.out.push(if name == "textendash" { '–' } else { '—' });
            self.end_of_command();
        } else if self.mode != Mode::StoredName || !self.joined(start, &name) {
            self.keep(start);
        }
    }

    /// Copies the address in `\url{...}` as it stands.
    fn url(&mut self) {
        let from = self.at + 1;
        let to = (from..self.chars.len())
            .find(|&i| self.chars[i] == '}')
            .unwrap_or(self.chars.len());
        let written: String = self.chars[from..to].iter().collect();
        self.out.push_str(&address(&written));
        self.at = (to + 1).min(self.chars.len());
    }

    /// The space or `{}` that only ends a command's name.
    fn end_of_command(&mut self) {
        if self.peek(0) == Some(' ') {
            self.at += 1;
        } else if self.peek(0) == Some('{') && self.peek(1) == Some('}') {
            self.at += 2;
        }
    }

    /// Puts a mark on the letter that follows: `\"u`, `\"{u}`, `\c c`, `\'{\i}`.
    fn accent(&mut self, start: usize, mark: char) {
        while self.peek(0) == Some(' ') {
            self.at += 1;
        }
        let braced = self.peek(0) == Some('{');
        if braced {
            self.at += 1;
        }
        // The dotless letters are written so that an accent can take the dot's place.
        let letter = match (self.peek(0), self.peek(1)) {
            (Some('\\'), Some(dotless @ ('i' | 'j'))) => {
                self.at += 2;
                Some(dotless)
            }
            (Some(c), _) if c.is_alphabetic() => {
                self.at += 1;
                Some(c)
            }
            _ => None,
        };
        let Some(letter) = letter else {
            self.at = start;
            self.keep(start);
            return;
        };
        let written = self.out.len();
        self.out.extend([letter, mark].into_iter().nfc());
        if braced && self.peek(0) == Some('}') {
            self.at += 1;
        } else if braced && self.mode != Mode::Text {
            // The brace opened before the letter has to stay paired with its end.
            self.out.insert(written, '{');
        }
    }

    /// `\orensen` is `\o` followed by "rensen", and `\vz` is `\v` on a "z".
    fn joined(&mut self, start: usize, name: &str) -> bool {
        let after = start + 1;
        if let Some((known, letter)) = LETTERS.iter().find(|(known, _)| name.starts_with(known)) {
            self.out.push(*letter);
            self.at = after + known.len();
            return true;
        }
        match name.chars().next().and_then(mark) {
            Some(mark) => {
                self.at = after + 1;
                self.accent(start, mark);
                true
            }
            None => false,
        }
    }

    /// Writes an unknown command, with its argument, as it was.
    fn keep(&mut self, start: usize) {
        let mut end = start + 1;
        while self.chars.get(end).is_some_and(char::is_ascii_alphabetic) {
            end += 1;
        }
        if end == start + 1 {
            end = (end + 1).min(self.chars.len());
        }
        let mut depth = 0;
        while let Some(&c) = self.chars.get(end) {
            match c {
                '{' => depth += 1,
                '}' if depth > 0 => depth -= 1,
                _ if depth > 0 => {}
                _ => break,
            }
            end += 1;
        }
        self.out.extend(&self.chars[start..end]);
        self.at = end;
    }
}

fn single(name: &str) -> Option<char> {
    let mut chars = name.chars();
    let first = chars.next()?;
    chars.next().is_none().then_some(first)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn latex_source_reads_as_the_text_it_stands_for() {
        for (source, plain) in [
            (r#"M{\"u}ller"#, "Müller"),
            (r#"{\"U}ber \"{o}ffnung"#, "Über öffnung"),
            (
                r"Erd{\H{o}}s, Ren\'e, Fran\c{c}ois, Proch\'{a}zka",
                "Erdős, René, François, Procházka",
            ),
            (
                r#"Garc{\'\i}a, S{\o}rensen, Stra{\ss}e, {\AA}str{\"o}m"#,
                "García, Sørensen, Straße, Åström",
            ),
            (r"\v{Z}i{\v z}ek and \c c", "Žižek and ç"),
            (r"The {DNA} of {RNA}: {A Study}", "The DNA of RNA: A Study"),
            (
                r"Smith \& Sons, 50\% off, a\_b, \$5, \{x\}",
                "Smith & Sons, 50% off, a_b, $5, {x}",
            ),
            (
                r"\textit{Homo sapiens} and \emph{more}",
                "Homo sapiens and more",
            ),
            (
                r"Pages 1--2 --- ``quoted'' text~here",
                "Pages 1–2 — “quoted” text here",
            ),
            (r"The \LaTeX{} book", "The LaTeX book"),
            (
                r"See \url{https://example.org/a--b~c\_d}",
                "See https://example.org/a--b~c_d",
            ),
            (
                r"Rates of $x_{i} \to \infty$ in {NLP}",
                r"Rates of $x_{i} \to \infty$ in NLP",
            ),
            (r"An \unknown{thing} stays", r"An \unknown{thing} stays"),
            (r"A trailing \", r"A trailing \"),
            ("Plain text, as it is", "Plain text, as it is"),
        ] {
            assert_eq!(text(source), plain, "{source}");
        }
    }

    #[test]
    fn a_name_list_keeps_its_braces_and_a_stored_name_is_repaired() {
        assert_eq!(
            names(r#"{World Health Organization} and M{\"u}ller, A."#),
            "{World Health Organization} and M{ü}ller, A."
        );
        assert_eq!(names(r"\c{co}te and \'{}x"), r"{ço}te and \'{}x");
        assert_eq!(
            address(r"\url{https://example.org/a\_b}"),
            "https://example.org/a_b"
        );
        for (stored, name) in [
            (r#"M\"uller"#, "Müller"),
            (r"Fran\ccois", "François"),
            (r"S\orensen", "Sørensen"),
            (r"Proch\vzka", "Prochžka"),
            (r"Stra\sse", "Straße"),
            ("Okafor", "Okafor"),
        ] {
            assert_eq!(stored_name(stored), name, "{stored}");
        }
    }

    #[test]
    fn an_export_escapes_what_latex_reserves_and_keeps_capitals() {
        assert_eq!(
            to_bibtex("Smith & Sons: 50% of mRNA_1 #2", true),
            r"Smith \& Sons: 50\% of {mRNA}\_1 \#2"
        );
        assert_eq!(
            to_bibtex("Rates of $x_i$ in DNA", true),
            "Rates of $x_i$ in {DNA}"
        );
        assert_eq!(to_bibtex("It costs $5", true), r"It costs \$5");
        // Text an earlier version stored as LaTeX is not escaped twice.
        assert_eq!(to_bibtex(r"{DNA} \& \LaTeX", true), r"{DNA} \& \LaTeX");
        assert_eq!(to_bibtex("IEEE & ACM", false), r"IEEE \& ACM");
        for plain in ["Smith & Sons", "50% of mRNA", "Über DNA_2 #1"] {
            assert_eq!(text(&to_bibtex(plain, true)), plain);
        }
    }
}
