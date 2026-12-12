// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! From the request to a file: gather the citations, run the style over them, build the document,
//! write it. Everything happens on this computer.

use std::fs;
use std::io::Write as _;
use std::path::{Path, PathBuf};

use super::build::{build, survey, Source};
use super::model::{ExportKind, ExportOutcome, ExportRequest};
use super::{docx, markdown, pdf};
use crate::cite::commands::requested_ids;
use crate::cite::render::render;
use crate::cite::{sources, StyleStore};
use crate::db::Db;
use crate::error::AppError;

/// What a finished export holds, before it is saved anywhere.
pub struct Rendered {
    pub bytes: Vec<u8>,
    pub extension: &'static str,
    pub outcome: ExportOutcome,
}

/// A name that is safe as a file name on Windows and macOS.
pub fn file_stem(title: &str) -> String {
    let cleaned: String = title
        .chars()
        .map(|c| {
            if c.is_control() || "<>:\"/\\|?*".contains(c) {
                ' '
            } else {
                c
            }
        })
        .collect();
    let joined = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let short: String = joined.chars().take(80).collect();
    let short = short.trim_end_matches(['.', ' ']).trim_start_matches('.');
    if short.is_empty() {
        "Manuscript".to_string()
    } else {
        short.to_string()
    }
}

pub fn produce(
    db: &Db,
    styles: &StyleStore,
    resources: &Path,
    request: &ExportRequest,
) -> Result<Rendered, AppError> {
    if request.sections.is_empty() {
        return Err(AppError::Validation(
            "There is nothing to export. Include at least one section.".into(),
        ));
    }
    let source = Source::read(request)?;
    let found = survey(&source);
    let ids = requested_ids(&found.clusters, &[]);
    let items = sources::load_items(db, &request.workspace_id, &ids)?;
    let rendered = render(
        styles,
        &request.style_id,
        request.locale.as_deref(),
        &items,
        &found.clusters,
        &[],
    )?;
    let mut document = build(request, &source, &found, &rendered);
    let citations = document.citations;
    let references = document.bibliography.len() as u32;
    let mut pages = 0;

    let (bytes, extension) = match request.kind {
        ExportKind::Docx => (docx::write(&document)?, ExportKind::Docx.extension()),
        ExportKind::Pdf => {
            let written = pdf::write(&document, &resources.join("fonts"))?;
            pages = written.pages;
            for _ in 0..written.damaged {
                document
                    .warnings
                    .add("A damaged picture was left out of the PDF.");
            }
            if !written.missing.is_empty() {
                let shown: String = written.missing.iter().take(12).collect();
                document.warnings.add(format!(
                    "The PDF fonts have no shape for some characters ({shown}). Export to Word to \
                     keep them."
                ));
            }
            (written.bytes, ExportKind::Pdf.extension())
        }
        ExportKind::Markdown => markdown::write(&document, &file_stem(&document.title))?,
    };

    Ok(Rendered {
        bytes,
        extension,
        outcome: ExportOutcome {
            path: String::new(),
            citations,
            references,
            pages,
            warnings: document.warnings.into_list(),
        },
    })
}

/// Writes a new file in `folder`. A file that is already there is never replaced: the new one
/// gets a number.
pub fn save(folder: &Path, stem: &str, extension: &str, bytes: &[u8]) -> Result<PathBuf, AppError> {
    let failed = |e: std::io::Error| {
        AppError::Internal(format!(
            "Could not save to {}: {e}. Check that the folder exists and has space.",
            folder.display()
        ))
    };
    fs::create_dir_all(folder).map_err(failed)?;
    for attempt in 1..1000 {
        let name = if attempt == 1 {
            format!("{stem}.{extension}")
        } else {
            format!("{stem} ({attempt}).{extension}")
        };
        let path = folder.join(name);
        match fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
        {
            Ok(mut file) => {
                file.write_all(bytes).map_err(failed)?;
                return Ok(path);
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(e) => return Err(failed(e)),
        }
    }
    Err(AppError::Validation(format!(
        "There are too many files called {stem} in {}. Move some and try again.",
        folder.display()
    )))
}
