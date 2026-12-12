// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use super::attachment::Attachment;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum ItemType {
    JournalArticle,
    Preprint,
    ConferencePaper,
    Book,
    BookChapter,
    Thesis,
    Report,
    Dataset,
    Patent,
    Webpage,
    Video,
    Podcast,
    Software,
    Standard,
    Other,
}

impl std::str::FromStr for ItemType {
    type Err = std::convert::Infallible;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        let val = match s
            .trim()
            .to_lowercase()
            .replace(['-', '_', ' '], "")
            .as_str()
        {
            "journalarticle" | "articlejournal" => Self::JournalArticle,
            "preprint" => Self::Preprint,
            "conferencepaper" | "paperconference" | "proceedings" => Self::ConferencePaper,
            "book" => Self::Book,
            "bookchapter" | "chapter" => Self::BookChapter,
            "thesis" | "dissertation" => Self::Thesis,
            "report" => Self::Report,
            "dataset" | "data" => Self::Dataset,
            "patent" => Self::Patent,
            "webpage" | "website" | "web" => Self::Webpage,
            "video" | "motionpicture" | "film" => Self::Video,
            "podcast" | "audio" | "broadcast" => Self::Podcast,
            "software" | "computerprogram" => Self::Software,
            "standard" => Self::Standard,
            _ => Self::Other,
        };
        Ok(val)
    }
}

impl ItemType {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::JournalArticle => "journalArticle",
            Self::Preprint => "preprint",
            Self::ConferencePaper => "conferencePaper",
            Self::Book => "book",
            Self::BookChapter => "bookChapter",
            Self::Thesis => "thesis",
            Self::Report => "report",
            Self::Dataset => "dataset",
            Self::Patent => "patent",
            Self::Webpage => "webpage",
            Self::Video => "video",
            Self::Podcast => "podcast",
            Self::Software => "software",
            Self::Standard => "standard",
            Self::Other => "other",
        }
    }

    pub fn from_str_lossy(s: &str) -> Self {
        s.parse().unwrap_or(Self::Other)
    }

    pub fn standard_fields(&self) -> &'static [&'static str] {
        match self {
            Self::JournalArticle => &[
                "title",
                "creators",
                "container_title",
                "volume",
                "issue",
                "pages",
                "date",
                "doi",
                "url",
                "abstract",
                "language",
                "issn",
                "extra",
            ],
            Self::Preprint => &[
                "title",
                "creators",
                "publisher",
                "date",
                "doi",
                "arxiv_id",
                "url",
                "abstract",
                "language",
                "extra",
            ],
            Self::ConferencePaper => &[
                "title",
                "creators",
                "container_title",
                "volume",
                "issue",
                "pages",
                "publisher",
                "date",
                "doi",
                "url",
                "abstract",
                "language",
                "extra",
            ],
            Self::Book => &[
                "title",
                "creators",
                "publisher",
                "volume",
                "date",
                "isbn",
                "doi",
                "url",
                "abstract",
                "language",
                "extra",
            ],
            Self::BookChapter => &[
                "title",
                "creators",
                "container_title",
                "volume",
                "pages",
                "publisher",
                "date",
                "isbn",
                "doi",
                "url",
                "abstract",
                "language",
                "extra",
            ],
            Self::Thesis => &[
                "title",
                "creators",
                "publisher",
                "date",
                "doi",
                "url",
                "abstract",
                "language",
                "thesis_type",
                "extra",
            ],
            Self::Report => &[
                "title",
                "creators",
                "publisher",
                "date",
                "doi",
                "url",
                "abstract",
                "language",
                "report_number",
                "extra",
            ],
            Self::Dataset => &[
                "title",
                "creators",
                "publisher",
                "date",
                "doi",
                "url",
                "abstract",
                "version",
                "extra",
            ],
            Self::Patent => &[
                "title",
                "creators",
                "publisher",
                "date",
                "patent_number",
                "url",
                "abstract",
                "country",
                "extra",
            ],
            Self::Webpage => &[
                "title",
                "creators",
                "container_title",
                "date",
                "url",
                "abstract",
                "language",
                "access_date",
                "extra",
            ],
            Self::Video => &[
                "title",
                "creators",
                "publisher",
                "date",
                "url",
                "abstract",
                "duration",
                "extra",
            ],
            Self::Podcast => &[
                "title",
                "creators",
                "container_title",
                "publisher",
                "date",
                "url",
                "abstract",
                "episode_number",
                "extra",
            ],
            Self::Software => &[
                "title",
                "creators",
                "publisher",
                "date",
                "doi",
                "url",
                "abstract",
                "version",
                "repository",
                "extra",
            ],
            Self::Standard => &[
                "title",
                "creators",
                "publisher",
                "date",
                "doi",
                "url",
                "abstract",
                "standard_number",
                "extra",
            ],
            Self::Other => &[
                "title",
                "creators",
                "container_title",
                "volume",
                "issue",
                "pages",
                "publisher",
                "date",
                "doi",
                "isbn",
                "arxiv_id",
                "pmid",
                "url",
                "abstract",
                "language",
                "extra",
                "custom_fields",
            ],
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Reference {
    pub id: String,
    pub workspace_id: String,
    pub item_type: String,
    pub title: String,
    pub abstract_text: Option<String>,
    pub publication_title: Option<String>,
    pub date: Option<String>,
    pub volume: Option<String>,
    pub issue: Option<String>,
    pub pages: Option<String>,
    pub publisher: Option<String>,
    pub language: Option<String>,
    pub doi: Option<String>,
    pub isbn: Option<String>,
    pub arxiv_id: Option<String>,
    pub pmid: Option<String>,
    pub url: Option<String>,
    pub citation_key: Option<String>,
    pub extra_fields: Option<String>,
    pub status: String,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
    pub hlc: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Creator {
    pub id: String,
    pub workspace_id: String,
    pub reference_id: String,
    pub creator_type: String,
    pub first_name: Option<String>,
    pub last_name: Option<String>,
    pub literal_name: Option<String>,
    pub orcid: Option<String>,
    pub position: i32,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
    pub hlc: String,
}

impl Creator {
    pub fn display_name(&self) -> String {
        if let Some(ref literal) = self.literal_name {
            if !literal.trim().is_empty() {
                return literal.trim().to_string();
            }
        }
        match (&self.first_name, &self.last_name) {
            (Some(first), Some(last)) => format!("{} {}", first.trim(), last.trim()),
            (None, Some(last)) => last.trim().to_string(),
            (Some(first), None) => first.trim().to_string(),
            (None, None) => "Unknown Creator".to_string(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Collection {
    pub id: String,
    pub workspace_id: String,
    pub parent_id: Option<String>,
    pub name: String,
    pub description: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
    pub hlc: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CollectionItem {
    pub id: String,
    pub workspace_id: String,
    pub collection_id: String,
    pub reference_id: String,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
    pub hlc: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CollectionWithCount {
    pub id: String,
    pub workspace_id: String,
    pub parent_id: Option<String>,
    pub name: String,
    pub description: Option<String>,
    pub item_count: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Tag {
    pub id: String,
    pub workspace_id: String,
    pub name: String,
    pub color: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
    pub hlc: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct TagWithCount {
    pub id: String,
    pub workspace_id: String,
    pub name: String,
    pub color: Option<String>,
    pub item_count: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ReferenceTag {
    pub id: String,
    pub workspace_id: String,
    pub reference_id: String,
    pub tag_id: String,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
    pub hlc: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ReferenceRelation {
    pub id: String,
    pub workspace_id: String,
    pub source_reference_id: String,
    pub target_reference_id: String,
    pub relation_type: String, // "related", "cites", "cited-by"
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
    pub hlc: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ReferenceNote {
    pub id: String,
    pub workspace_id: String,
    pub reference_id: String,
    pub title: Option<String>,
    pub content: String,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
    pub hlc: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ReferenceIdentifier {
    pub id: String,
    pub workspace_id: String,
    pub reference_id: String,
    pub identifier_type: String, // "doi", "arxiv", "pmid", "isbn"
    pub value: String,
    pub normalized_value: String,
    pub is_canonical: bool,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
    pub hlc: String,
}

pub fn normalize_identifier(identifier_type: &str, raw: &str) -> String {
    crate::identifiers::normalize_identifier(identifier_type, raw)
}

// IPC Input and Output DTOs

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CreateItemInput {
    pub workspace_id: String,
    pub item_type: String,
    pub title: String,
    pub abstract_text: Option<String>,
    pub publication_title: Option<String>,
    pub date: Option<String>,
    pub volume: Option<String>,
    pub issue: Option<String>,
    pub pages: Option<String>,
    pub publisher: Option<String>,
    pub language: Option<String>,
    pub doi: Option<String>,
    pub isbn: Option<String>,
    pub arxiv_id: Option<String>,
    pub pmid: Option<String>,
    pub url: Option<String>,
    pub citation_key: Option<String>,
    pub extra_fields: Option<String>,
    pub status: Option<String>,
    pub creators: Option<Vec<AddCreatorInput>>,
    pub collection_ids: Option<Vec<String>>,
    pub tags: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct UpdateItemInput {
    pub item_type: Option<String>,
    pub title: Option<String>,
    pub abstract_text: Option<String>,
    pub publication_title: Option<String>,
    pub date: Option<String>,
    pub volume: Option<String>,
    pub issue: Option<String>,
    pub pages: Option<String>,
    pub publisher: Option<String>,
    pub language: Option<String>,
    pub doi: Option<String>,
    pub isbn: Option<String>,
    pub arxiv_id: Option<String>,
    pub pmid: Option<String>,
    pub url: Option<String>,
    pub citation_key: Option<String>,
    pub extra_fields: Option<String>,
    pub status: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AddCreatorInput {
    pub creator_type: String,
    pub first_name: Option<String>,
    pub last_name: Option<String>,
    pub literal_name: Option<String>,
    pub orcid: Option<String>,
    pub position: Option<i32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ItemSummary {
    pub id: String,
    pub workspace_id: String,
    pub item_type: String,
    pub title: String,
    pub creators_summary: String,
    pub date: Option<String>,
    pub publication_title: Option<String>,
    pub citation_key: Option<String>,
    pub doi: Option<String>,
    pub status: String,
    pub tags: Vec<String>,
    pub collection_ids: Vec<String>,
    pub attachments_count: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AddAttachmentInput {
    pub workspace_id: String,
    pub reference_id: String,
    pub filename: String,
    pub mime_type: String,
    pub file_size: i64,
    pub path: Option<String>,
    pub attachment_type: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AddNoteInput {
    pub workspace_id: String,
    pub reference_id: String,
    pub title: Option<String>,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SavedView {
    pub id: String,
    pub name: String,
    pub filter_query: Option<String>,
    pub sort_query: Option<String>,
    pub group_by: Option<String>,
    pub layout_config: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ItemDetail {
    pub reference: Reference,
    pub creators: Vec<Creator>,
    pub identifiers: Vec<ReferenceIdentifier>,
    pub collections: Vec<Collection>,
    pub tags: Vec<Tag>,
    pub notes: Vec<ReferenceNote>,
    pub relations: Vec<ReferenceRelation>,
    pub attachments: Vec<Attachment>,
}
