// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use serde::{Deserialize, Deserializer, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct CslName {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub family: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub given: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub literal: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub orcid: Option<String>,
}

impl CslName {
    pub fn display_name(&self) -> String {
        if let Some(ref lit) = self.literal {
            if !lit.trim().is_empty() {
                return lit.trim().to_string();
            }
        }
        match (&self.given, &self.family) {
            (Some(g), Some(f)) => format!("{} {}", g.trim(), f.trim()),
            (None, Some(f)) => f.trim().to_string(),
            (Some(g), None) => g.trim().to_string(),
            (None, None) => "Unknown".to_string(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "kebab-case")]
pub struct CslDate {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub date_parts: Option<Vec<Vec<i32>>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub raw: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub literal: Option<String>,
}

impl CslDate {
    pub fn from_year(year: i32) -> Self {
        Self {
            date_parts: Some(vec![vec![year]]),
            raw: Some(year.to_string()),
            literal: None,
        }
    }

    pub fn from_date_str(s: &str) -> Self {
        let trimmed = s.trim();
        // Check for 4-digit year e.g. "2023"
        if trimmed.len() == 4 && trimmed.chars().all(|c| c.is_ascii_digit()) {
            if let Ok(y) = trimmed.parse::<i32>() {
                return Self::from_year(y);
            }
        }
        // Check for YYYY-MM-DD or YYYY-MM
        let parts: Vec<&str> = trimmed.split(['-', '/']).collect();
        if (parts.len() == 2 || parts.len() == 3) && parts[0].len() == 4 {
            let nums: Vec<Result<i32, _>> = parts.iter().map(|p| p.parse::<i32>()).collect();
            if nums.iter().all(Result::is_ok) {
                let parsed: Vec<i32> = nums.into_iter().map(Result::unwrap).collect();
                return Self {
                    date_parts: Some(vec![parsed]),
                    raw: Some(trimmed.to_string()),
                    literal: None,
                };
            }
        }

        Self {
            date_parts: None,
            raw: Some(trimmed.to_string()),
            literal: None,
        }
    }

    pub fn to_date_string(&self) -> Option<String> {
        if let Some(ref parts) = self.date_parts {
            if let Some(first) = parts.first() {
                if !first.is_empty() {
                    let formatted = first
                        .iter()
                        .map(|n| format!("{:02}", n))
                        .collect::<Vec<_>>()
                        .join("-");
                    return Some(formatted);
                }
            }
        }
        if let Some(ref raw) = self.raw {
            if !raw.trim().is_empty() {
                return Some(raw.trim().to_string());
            }
        }
        if let Some(ref lit) = self.literal {
            if !lit.trim().is_empty() {
                return Some(lit.trim().to_string());
            }
        }
        None
    }
}

fn deserialize_optional_string_or_seq<'de, D>(deserializer: D) -> Result<Option<String>, D::Error>
where
    D: Deserializer<'de>,
{
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum StringOrVec {
        Str(String),
        Vec(Vec<String>),
    }

    match Option::<StringOrVec>::deserialize(deserializer)? {
        Some(StringOrVec::Str(s)) => Ok(Some(s)),
        Some(StringOrVec::Vec(v)) => Ok(Some(v.join(", "))),
        None => Ok(None),
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "kebab-case")]
pub struct CslItem {
    pub id: String,
    #[serde(rename = "type")]
    pub type_: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub author: Option<Vec<CslName>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub editor: Option<Vec<CslName>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub translator: Option<Vec<CslName>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub container_title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub collection_title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub volume: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub issue: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub page: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub publisher: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub publisher_place: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub issued: Option<CslDate>,
    #[serde(rename = "DOI", skip_serializing_if = "Option::is_none")]
    pub doi: Option<String>,
    #[serde(rename = "ISBN", skip_serializing_if = "Option::is_none")]
    pub isbn: Option<String>,
    #[serde(rename = "PMID", skip_serializing_if = "Option::is_none")]
    pub pmid: Option<String>,
    #[serde(rename = "URL", skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(rename = "abstract", skip_serializing_if = "Option::is_none")]
    pub abstract_text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub language: Option<String>,
    #[serde(
        default,
        deserialize_with = "deserialize_optional_string_or_seq",
        skip_serializing_if = "Option::is_none"
    )]
    pub keyword: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub citation_key: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub arxiv: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
}
