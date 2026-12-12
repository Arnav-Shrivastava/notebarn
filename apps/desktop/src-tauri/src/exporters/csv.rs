// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::models::{Creator, Reference};

pub struct CsvExporter;

impl CsvExporter {
    fn escape_csv(val: &str) -> String {
        if val.contains(',') || val.contains('"') || val.contains('\n') || val.contains('\r') {
            format!("\"{}\"", val.replace('"', "\"\""))
        } else {
            val.to_string()
        }
    }

    pub fn export_all(items: &[(Reference, Vec<Creator>)]) -> String {
        let mut lines = Vec::new();
        lines.push("id,citation_key,item_type,title,authors,year,publication_title,volume,issue,pages,publisher,doi,isbn,url,abstract,status".to_string());

        for (r, creators) in items {
            let authors = creators
                .iter()
                .map(|c| c.display_name())
                .collect::<Vec<_>>()
                .join("; ");

            let row = vec![
                Self::escape_csv(&r.id),
                Self::escape_csv(r.citation_key.as_deref().unwrap_or("")),
                Self::escape_csv(&r.item_type),
                Self::escape_csv(&r.title),
                Self::escape_csv(&authors),
                Self::escape_csv(r.date.as_deref().unwrap_or("")),
                Self::escape_csv(r.publication_title.as_deref().unwrap_or("")),
                Self::escape_csv(r.volume.as_deref().unwrap_or("")),
                Self::escape_csv(r.issue.as_deref().unwrap_or("")),
                Self::escape_csv(r.pages.as_deref().unwrap_or("")),
                Self::escape_csv(r.publisher.as_deref().unwrap_or("")),
                Self::escape_csv(r.doi.as_deref().unwrap_or("")),
                Self::escape_csv(r.isbn.as_deref().unwrap_or("")),
                Self::escape_csv(r.url.as_deref().unwrap_or("")),
                Self::escape_csv(r.abstract_text.as_deref().unwrap_or("")),
                Self::escape_csv(&r.status),
            ];
            lines.push(row.join(","));
        }

        lines.join("\n")
    }
}
