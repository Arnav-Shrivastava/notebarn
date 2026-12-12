// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::models::{Creator, Reference};

pub struct MarkdownExporter;

impl MarkdownExporter {
    pub fn export_item(reference: &Reference, creators: &[Creator]) -> String {
        let mut lines = Vec::new();
        lines.push("---".to_string());
        lines.push(format!("title: {:?}", reference.title));
        if let Some(ref ck) = reference.citation_key {
            lines.push(format!("citation_key: {ck}"));
        }
        lines.push(format!("item_type: {}", reference.item_type));

        if !creators.is_empty() {
            lines.push("creators:".to_string());
            for c in creators {
                lines.push(format!("  - name: {:?}", c.display_name()));
                lines.push(format!("    role: {}", c.creator_type));
            }
        }

        if let Some(ref d) = reference.date {
            lines.push(format!("date: {:?}", d));
        }
        if let Some(ref publ) = reference.publication_title {
            lines.push(format!("publication_title: {:?}", publ));
        }
        if let Some(ref doi) = reference.doi {
            lines.push(format!("doi: {:?}", doi));
        }
        if let Some(ref url) = reference.url {
            lines.push(format!("url: {:?}", url));
        }
        lines.push("---".to_string());
        lines.push(format!("\n# {}\n", reference.title));

        if let Some(ref ab) = reference.abstract_text {
            lines.push("## Abstract\n".to_string());
            lines.push(format!("{ab}\n"));
        }

        lines.join("\n")
    }

    pub fn export_all(items: &[(Reference, Vec<Creator>)]) -> Vec<(String, String)> {
        // Returns list of (filename, content)
        items
            .iter()
            .map(|(r, c)| {
                let key = r.citation_key.as_deref().unwrap_or(&r.id);
                let fname = format!("{key}.md");
                let content = Self::export_item(r, c);
                (fname, content)
            })
            .collect()
    }
}
