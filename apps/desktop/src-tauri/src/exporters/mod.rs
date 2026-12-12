// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

pub mod bibtex;
pub mod csl_json;
pub mod csv;
pub mod library_archive;
pub mod markdown;
pub mod ris;

pub use bibtex::BibtexExporter;
pub use csl_json::CslJsonExporter;
pub use csv::CsvExporter;
pub use markdown::MarkdownExporter;
pub use ris::RisExporter;

use crate::error::AppError;
use crate::models::{Creator, Reference};

pub fn export_library(
    format: &str,
    items: &[(Reference, Vec<Creator>)],
) -> Result<String, AppError> {
    match format.to_lowercase().as_str() {
        "bibtex" | "bib" => Ok(BibtexExporter::export_all(items)),
        "ris" => Ok(RisExporter::export_all(items)),
        "csl-json" | "csl_json" | "json" => Ok(CslJsonExporter::export_all(items)),
        "csv" => Ok(CsvExporter::export_all(items)),
        "markdown" | "md" => {
            let files = MarkdownExporter::export_all(items);
            let combined = files
                .into_iter()
                .map(|(name, content)| format!("<!-- FILE: {name} -->\n{content}\n"))
                .collect::<Vec<_>>()
                .join("\n\n");
            Ok(combined)
        }
        _ => Err(AppError::Validation(format!(
            "Unsupported export format: {format}"
        ))),
    }
}
