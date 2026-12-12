// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::importers::latex::to_bibtex;
use crate::models::{Creator, Reference};

pub struct BibtexExporter;

impl BibtexExporter {
    pub fn item_type_to_bib(item_type: &str) -> &'static str {
        match item_type
            .to_lowercase()
            .replace(['-', '_', ' '], "")
            .as_str()
        {
            "journalarticle" | "article" => "article",
            "book" => "book",
            "bookchapter" | "chapter" => "incollection",
            "conferencepaper" | "paperconference" | "proceedings" => "inproceedings",
            "thesis" | "dissertation" => "phdthesis",
            "report" => "techreport",
            "dataset" => "misc",
            "patent" => "misc",
            "webpage" => "misc",
            "software" => "misc",
            _ => "misc",
        }
    }

    pub fn format_authors(creators: &[Creator]) -> String {
        let mut author_strings = Vec::new();
        for c in creators {
            if let Some(ref literal) = c.literal_name {
                author_strings.push(format!("{{{}}}", to_bibtex(literal, false)));
            } else {
                let escaped = |name: &Option<String>| name.as_deref().map(|n| to_bibtex(n, false));
                match (escaped(&c.first_name), escaped(&c.last_name)) {
                    (Some(first), Some(last)) => author_strings.push(format!("{last}, {first}")),
                    (None, Some(last)) => author_strings.push(last),
                    (Some(first), None) => author_strings.push(first),
                    (None, None) => {}
                }
            }
        }
        author_strings.join(" and ")
    }

    pub fn export_item(reference: &Reference, creators: &[Creator]) -> String {
        let entry_type = Self::item_type_to_bib(&reference.item_type);
        let key = reference.citation_key.as_deref().unwrap_or(&reference.id);

        let mut lines = Vec::new();
        lines.push(format!("@{entry_type}{{{key},"));

        // Authors
        let authors = Self::format_authors(creators);
        if !authors.is_empty() {
            lines.push(format!("  author = {{{authors}}},"));
        }

        // Title
        lines.push(format!(
            "  title = {{{}}},",
            to_bibtex(&reference.title, true)
        ));

        // Publication
        if let Some(ref journal) = reference.publication_title {
            let journal = to_bibtex(journal, true);
            if entry_type == "article" {
                lines.push(format!("  journal = {{{journal}}},"));
            } else if entry_type == "inproceedings" || entry_type == "incollection" {
                lines.push(format!("  booktitle = {{{journal}}},"));
            } else {
                lines.push(format!("  publisher = {{{journal}}},"));
            }
        }

        if let Some(ref year) = reference.date {
            lines.push(format!("  year = {{{year}}},"));
        }
        if let Some(ref vol) = reference.volume {
            lines.push(format!("  volume = {{{vol}}},"));
        }
        if let Some(ref iss) = reference.issue {
            lines.push(format!("  number = {{{iss}}},"));
        }
        if let Some(ref pg) = reference.pages {
            lines.push(format!("  pages = {{{pg}}},"));
        }
        if let Some(ref publ) = reference.publisher {
            let publ = to_bibtex(publ, true);
            lines.push(format!("  publisher = {{{publ}}},"));
        }
        if let Some(ref d) = reference.doi {
            lines.push(format!("  doi = {{{d}}},"));
        }
        if let Some(ref is) = reference.isbn {
            lines.push(format!("  isbn = {{{is}}},"));
        }
        if let Some(ref arx) = reference.arxiv_id {
            lines.push(format!("  eprint = {{{arx}}},"));
        }
        if let Some(ref u) = reference.url {
            lines.push(format!("  url = {{{u}}},"));
        }
        if let Some(ref ab) = reference.abstract_text {
            let ab = to_bibtex(ab, false);
            lines.push(format!("  abstract = {{{ab}}},"));
        }

        lines.push("}\n".to_string());
        lines.join("\n")
    }

    pub fn export_all(items: &[(Reference, Vec<Creator>)]) -> String {
        items
            .iter()
            .map(|(r, c)| Self::export_item(r, c))
            .collect::<Vec<_>>()
            .join("\n")
    }
}
