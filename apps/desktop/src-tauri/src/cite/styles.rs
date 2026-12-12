// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The citation styles on this computer: the bundled ones and those the person added.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use citationberg::{
    CitationFormat, IndependentStyle, Locale, LocaleFile, Style, StyleCategory, StyleClass,
};
use serde::Serialize;
use ts_rs::TS;

use crate::error::AppError;

/// The style used until the person picks another.
pub const DEFAULT_STYLE: &str = "apa";
const CUSTOM_PREFIX: &str = "custom:";
/// A style file larger than this is not a style file.
const MAX_STYLE_BYTES: usize = 2 * 1024 * 1024;

/// How a style marks a citation in the text.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum StyleKind {
    /// Author and year, or author only, in brackets.
    AuthorDate,
    /// A number.
    Numeric,
    /// A footnote.
    Note,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct StyleInfo {
    pub id: String,
    pub title: String,
    pub kind: StyleKind,
    /// Added by the person, so it can be removed again.
    pub custom: bool,
}

/// The languages a bibliography can be written in. The files are in `resources/csl/locales`.
pub const LOCALES: &[&str] = &[
    "en-US", "en-GB", "de-DE", "es-ES", "fr-FR", "it-IT", "pt-BR",
];

pub struct StyleStore {
    bundled_dir: PathBuf,
    custom_dir: PathBuf,
    parsed: Mutex<HashMap<String, Arc<IndependentStyle>>>,
    locales: Vec<Locale>,
}

fn problem(message: impl Into<String>) -> AppError {
    AppError::Validation(message.into())
}

/// Limits on the shape of a style file, far above what any real style needs. The parser behind
/// `citationberg` (quick-xml 0.38) slows down badly on a tag with very many attributes and grows
/// without limit on endless namespace declarations (RUSTSEC-2026-0194 and 0195), and a deeply
/// nested file can exhaust the stack. A style added by the person, or brought in by a restored
/// library, is checked against these before it is parsed.
const MAX_ATTRIBUTES_PER_TAG: usize = 64;
const MAX_STYLE_DEPTH: usize = 64;
const MAX_NAMESPACE_DECLARATIONS: usize = 32;

fn has_safe_shape(xml: &str) -> bool {
    use quick_xml::events::{BytesStart, Event};

    let mut reader = quick_xml::Reader::from_str(xml);
    let mut depth = 0usize;
    let mut namespaces = 0usize;
    let mut tag_is_safe = |tag: &BytesStart<'_>| {
        let mut count = 0usize;
        for attribute in tag.attributes().with_checks(false) {
            let Ok(attribute) = attribute else {
                return false;
            };
            count += 1;
            if attribute.key.as_namespace_binding().is_some() {
                namespaces += 1;
            }
            if count > MAX_ATTRIBUTES_PER_TAG || namespaces > MAX_NAMESPACE_DECLARATIONS {
                return false;
            }
        }
        true
    };
    loop {
        match reader.read_event() {
            Ok(Event::Start(tag)) => {
                depth += 1;
                if depth > MAX_STYLE_DEPTH || !tag_is_safe(&tag) {
                    return false;
                }
            }
            Ok(Event::Empty(tag)) => {
                if !tag_is_safe(&tag) {
                    return false;
                }
            }
            Ok(Event::End(_)) => depth = depth.saturating_sub(1),
            // A style needs no document type, which is where entity tricks live.
            Ok(Event::DocType(_)) => return false,
            Ok(Event::Eof) => return true,
            Ok(_) => {}
            Err(_) => return false,
        }
    }
}

fn parse(xml: &str) -> Result<IndependentStyle, AppError> {
    if xml.len() > MAX_STYLE_BYTES || !has_safe_shape(xml) {
        return Err(problem("This file is not a CSL citation style."));
    }
    match Style::from_xml(xml) {
        Ok(Style::Independent(style)) => Ok(style),
        Ok(Style::Dependent(_)) => Err(problem(
            "This style only points to another style. Add the style it points to instead.",
        )),
        Err(_) => Err(problem("This file is not a CSL citation style.")),
    }
}

fn kind_of(style: &IndependentStyle) -> StyleKind {
    if style.settings.class == StyleClass::Note {
        return StyleKind::Note;
    }
    let numeric = style.info.category.iter().any(|c| {
        matches!(
            c,
            StyleCategory::CitationFormat {
                format: CitationFormat::Numeric | CitationFormat::Label
            }
        )
    });
    if numeric {
        StyleKind::Numeric
    } else {
        StyleKind::AuthorDate
    }
}

fn info(id: String, style: &IndependentStyle, custom: bool) -> StyleInfo {
    StyleInfo {
        title: style.info.title.value.clone(),
        kind: kind_of(style),
        id,
        custom,
    }
}

/// A file name made of the style's own title: letters, numbers and hyphens only.
fn slug(title: &str) -> String {
    let mut out = String::new();
    for c in title.chars() {
        if c.is_ascii_alphanumeric() {
            out.push(c.to_ascii_lowercase());
        } else if !out.is_empty() && !out.ends_with('-') {
            out.push('-');
        }
    }
    let trimmed: String = out.trim_end_matches('-').chars().take(80).collect();
    if trimmed.is_empty() {
        "style".to_string()
    } else {
        trimmed
    }
}

fn safe_stem(stem: &str) -> bool {
    !stem.is_empty() && stem.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

impl StyleStore {
    /// `resources` holds `csl/`; `library_dir` is where added styles are kept. A language file
    /// that cannot be read is left out and logged, so the rest of the app still starts.
    pub fn new(resources: &Path, library_dir: &Path) -> Self {
        let csl = resources.join("csl");
        let locales = LOCALES
            .iter()
            .filter_map(|code| {
                let path = csl.join("locales").join(format!("locales-{code}.xml"));
                let read = fs::read_to_string(&path)
                    .map_err(|e| e.to_string())
                    .and_then(|xml| LocaleFile::from_xml(&xml).map_err(|e| e.to_string()));
                match read {
                    Ok(file) => Some(Locale::from(file)),
                    Err(e) => {
                        log::error!("The citation language file {code} cannot be read: {e}");
                        None
                    }
                }
            })
            .collect();
        Self {
            bundled_dir: csl.join("styles"),
            custom_dir: library_dir.join("styles"),
            parsed: Mutex::new(HashMap::new()),
            locales,
        }
    }

    pub fn locales(&self) -> &[Locale] {
        &self.locales
    }

    fn path_of(&self, id: &str) -> Result<PathBuf, AppError> {
        let (dir, stem) = match id.strip_prefix(CUSTOM_PREFIX) {
            Some(stem) => (&self.custom_dir, stem),
            None => (&self.bundled_dir, id),
        };
        // The id comes from the interface and from files, so it must never name another folder.
        if !safe_stem(stem) {
            return Err(problem("That citation style does not exist."));
        }
        Ok(dir.join(format!("{stem}.csl")))
    }

    pub fn style(&self, id: &str) -> Result<Arc<IndependentStyle>, AppError> {
        let mut cache = self.parsed.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(style) = cache.get(id) {
            return Ok(style.clone());
        }
        let xml = fs::read_to_string(self.path_of(id)?)
            .map_err(|_| problem("That citation style does not exist."))?;
        let style = Arc::new(parse(&xml)?);
        cache.insert(id.to_string(), style.clone());
        Ok(style)
    }

    pub fn info(&self, id: &str) -> Result<StyleInfo, AppError> {
        let style = self.style(id)?;
        Ok(info(id.to_string(), &style, id.starts_with(CUSTOM_PREFIX)))
    }

    /// Every style that can be read, by title. A damaged added file is left out, not an error.
    pub fn list(&self) -> Vec<StyleInfo> {
        let mut found = Vec::new();
        for (dir, custom) in [(&self.bundled_dir, false), (&self.custom_dir, true)] {
            let Ok(entries) = fs::read_dir(dir) else {
                continue;
            };
            for entry in entries.flatten() {
                let path = entry.path();
                if path.extension().and_then(|e| e.to_str()) != Some("csl") {
                    continue;
                }
                let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
                    continue;
                };
                let id = if custom {
                    format!("{CUSTOM_PREFIX}{stem}")
                } else {
                    stem.to_string()
                };
                if let Ok(info) = self.info(&id) {
                    found.push(info);
                }
            }
        }
        found.sort_by_key(|s| s.title.to_lowercase());
        found
    }

    /// Keeps a copy of a style file the person chose, in the library folder.
    pub fn import(&self, xml: &str) -> Result<StyleInfo, AppError> {
        if xml.len() > MAX_STYLE_BYTES {
            return Err(problem("This file is too large to be a citation style."));
        }
        let style = parse(xml)?;
        if style.bibliography.is_none() {
            return Err(problem(
                "This style has no bibliography, so Notebarn cannot use it.",
            ));
        }
        let stem = slug(&style.info.title.value);
        fs::create_dir_all(&self.custom_dir)
            .map_err(|e| AppError::Internal(format!("Could not make the styles folder: {e}")))?;
        fs::write(self.custom_dir.join(format!("{stem}.csl")), xml)
            .map_err(|e| AppError::Internal(format!("Could not save the style: {e}")))?;
        let id = format!("{CUSTOM_PREFIX}{stem}");
        self.parsed
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&id);
        self.info(&id)
    }

    /// Removes a style the person added. Bundled styles cannot be removed.
    pub fn remove(&self, id: &str) -> Result<(), AppError> {
        if !id.starts_with(CUSTOM_PREFIX) {
            return Err(problem("Only styles you added can be removed."));
        }
        let path = self.path_of(id)?;
        if path.exists() {
            fs::remove_file(path)
                .map_err(|e| AppError::Internal(format!("Could not remove the style: {e}")))?;
        }
        self.parsed
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(id);
        Ok(())
    }
}

#[cfg(test)]
mod shape_tests {
    use super::*;

    #[test]
    fn every_bundled_style_has_a_safe_shape() {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("resources/csl/styles");
        let mut seen = 0;
        for entry in fs::read_dir(dir).unwrap() {
            let xml = fs::read_to_string(entry.unwrap().path()).unwrap();
            assert!(has_safe_shape(&xml));
            seen += 1;
        }
        assert!(seen >= 22);
    }

    #[test]
    fn a_style_built_to_stall_the_parser_is_refused_quickly() {
        let many: String = (0..200_000).map(|i| format!(" a{i}=\"\"")).collect();
        let namespaces: String = (0..200_000)
            .map(|i| format!("<x xmlns:p{i}=\"u\">"))
            .collect();
        let hostile = [
            format!("<style{many}/>"),
            format!("<style>{namespaces}"),
            "<a>".repeat(200_000),
            "<!DOCTYPE style [<!ENTITY a \"aaaa\">]><style>&a;</style>".to_string(),
        ];
        let start = std::time::Instant::now();
        for xml in &hostile {
            assert!(!has_safe_shape(xml));
            assert!(parse(xml).is_err());
        }
        assert!(start.elapsed().as_secs() < 5, "{:?}", start.elapsed());
    }
}
