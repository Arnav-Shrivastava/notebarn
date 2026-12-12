// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::models::{Creator, Reference};

pub struct RisExporter;

impl RisExporter {
    pub fn item_type_to_ris(item_type: &str) -> &'static str {
        match item_type
            .to_lowercase()
            .replace(['-', '_', ' '], "")
            .as_str()
        {
            "journalarticle" | "article" => "JOUR",
            "book" => "BOOK",
            "bookchapter" | "chapter" => "CHAP",
            "conferencepaper" | "paperconference" | "proceedings" => "CONF",
            "thesis" | "dissertation" => "THES",
            "report" => "RPRT",
            "dataset" => "DATA",
            "patent" => "PAT",
            "webpage" => "ELEC",
            "software" => "COMP",
            "standard" => "STAND",
            "video" => "VIDEO",
            "podcast" => "SOUND",
            _ => "GEN",
        }
    }

    pub fn export_item(reference: &Reference, creators: &[Creator]) -> String {
        let ty = Self::item_type_to_ris(&reference.item_type);
        let mut lines = Vec::new();
        lines.push(format!("TY  - {ty}"));

        for c in creators {
            if let Some(ref literal) = c.literal_name {
                lines.push(format!("AU  - {literal}"));
            } else {
                match (&c.first_name, &c.last_name) {
                    (Some(first), Some(last)) => lines.push(format!("AU  - {last}, {first}")),
                    (None, Some(last)) => lines.push(format!("AU  - {last}")),
                    (Some(first), None) => lines.push(format!("AU  - {first}")),
                    (None, None) => {}
                }
            }
        }

        lines.push(format!("TI  - {}", reference.title));

        if let Some(ref journal) = reference.publication_title {
            lines.push(format!("T2  - {journal}"));
        }
        if let Some(ref date) = reference.date {
            lines.push(format!("PY  - {date}"));
        }
        if let Some(ref vol) = reference.volume {
            lines.push(format!("VL  - {vol}"));
        }
        if let Some(ref iss) = reference.issue {
            lines.push(format!("IS  - {iss}"));
        }
        if let Some(ref pg) = reference.pages {
            lines.push(format!("SP  - {pg}"));
        }
        if let Some(ref publ) = reference.publisher {
            lines.push(format!("PB  - {publ}"));
        }
        if let Some(ref d) = reference.doi {
            lines.push(format!("DO  - {d}"));
        }
        if let Some(ref is) = reference.isbn {
            lines.push(format!("SN  - {is}"));
        }
        if let Some(ref u) = reference.url {
            lines.push(format!("UR  - {u}"));
        }
        if let Some(ref ab) = reference.abstract_text {
            lines.push(format!("AB  - {ab}"));
        }

        lines.push("ER  - \n".to_string());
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
