// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::csl::model::{CslDate, CslItem, CslName};
use crate::models::{
    generate_hlc, generate_uuidv7, normalize_identifier, now_rfc3339, Creator, ItemType, Reference,
    ReferenceIdentifier, ReferenceNote, Tag,
};

pub fn item_type_to_csl(item_type: &str) -> &'static str {
    match ItemType::from_str_lossy(item_type) {
        ItemType::JournalArticle => "article-journal",
        ItemType::Preprint => "article",
        ItemType::ConferencePaper => "paper-conference",
        ItemType::Book => "book",
        ItemType::BookChapter => "chapter",
        ItemType::Thesis => "thesis",
        ItemType::Report => "report",
        ItemType::Dataset => "dataset",
        ItemType::Patent => "patent",
        ItemType::Webpage => "webpage",
        ItemType::Video => "motion_picture",
        ItemType::Podcast => "broadcast",
        ItemType::Software => "software",
        ItemType::Standard => "standard",
        ItemType::Other => "document",
    }
}

pub fn csl_type_to_item_type(csl_type: &str) -> ItemType {
    match csl_type.trim().to_lowercase().as_str() {
        "article-journal" | "journal-article" => ItemType::JournalArticle,
        "article" | "preprint" | "working-paper" => ItemType::Preprint,
        "paper-conference" | "conference-paper" | "proceedings-article" => {
            ItemType::ConferencePaper
        }
        "book" => ItemType::Book,
        "chapter" | "book-chapter" => ItemType::BookChapter,
        "thesis" | "dissertation" => ItemType::Thesis,
        "report" => ItemType::Report,
        "dataset" | "data" => ItemType::Dataset,
        "patent" => ItemType::Patent,
        "webpage" | "post-weblog" | "website" | "web" => ItemType::Webpage,
        "motion_picture" | "motion-picture" | "video" | "film" => ItemType::Video,
        "broadcast" | "podcast" | "audio" | "song" => ItemType::Podcast,
        "software" | "computer_program" | "computer-program" => ItemType::Software,
        "standard" => ItemType::Standard,
        _ => ItemType::Other,
    }
}

pub fn reference_to_csl(
    reference: &Reference,
    creators: &[Creator],
    identifiers: &[ReferenceIdentifier],
    tags: &[Tag],
    notes: &[ReferenceNote],
) -> CslItem {
    let mut authors = Vec::new();
    let mut editors = Vec::new();
    let mut translators = Vec::new();

    for c in creators {
        let name = CslName {
            family: c.last_name.clone(),
            given: c.first_name.clone(),
            literal: c.literal_name.clone(),
            orcid: c.orcid.clone(),
        };

        match c.creator_type.to_lowercase().as_str() {
            "editor" => editors.push(name),
            "translator" => translators.push(name),
            _ => authors.push(name),
        }
    }

    // Identifiers lookup
    let mut doi = reference.doi.clone();
    let mut isbn = reference.isbn.clone();
    let mut pmid = reference.pmid.clone();
    let mut arxiv = reference.arxiv_id.clone();

    for ident in identifiers {
        match ident.identifier_type.to_lowercase().as_str() {
            "doi" if doi.is_none() => doi = Some(ident.value.clone()),
            "isbn" if isbn.is_none() => isbn = Some(ident.value.clone()),
            "pmid" if pmid.is_none() => pmid = Some(ident.value.clone()),
            "arxiv" if arxiv.is_none() => arxiv = Some(ident.value.clone()),
            _ => {}
        }
    }

    let issued = reference.date.as_deref().map(CslDate::from_date_str);

    let keyword = if tags.is_empty() {
        None
    } else {
        Some(
            tags.iter()
                .map(|t| t.name.clone())
                .collect::<Vec<_>>()
                .join(", "),
        )
    };

    let note = if notes.is_empty() {
        None
    } else {
        Some(
            notes
                .iter()
                .map(|n| {
                    if let Some(ref t) = n.title {
                        format!("{}: {}", t, n.content)
                    } else {
                        n.content.clone()
                    }
                })
                .collect::<Vec<_>>()
                .join("\n\n"),
        )
    };

    let id = reference
        .citation_key
        .clone()
        .unwrap_or_else(|| reference.id.clone());

    CslItem {
        id,
        type_: item_type_to_csl(&reference.item_type).to_string(),
        title: Some(reference.title.clone()),
        author: if authors.is_empty() {
            None
        } else {
            Some(authors)
        },
        editor: if editors.is_empty() {
            None
        } else {
            Some(editors)
        },
        translator: if translators.is_empty() {
            None
        } else {
            Some(translators)
        },
        container_title: reference.publication_title.clone(),
        collection_title: None,
        volume: reference.volume.clone(),
        issue: reference.issue.clone(),
        page: reference.pages.clone(),
        publisher: reference.publisher.clone(),
        publisher_place: None,
        issued,
        doi,
        isbn,
        pmid,
        url: reference.url.clone(),
        abstract_text: reference.abstract_text.clone(),
        language: reference.language.clone(),
        keyword,
        note,
        citation_key: reference.citation_key.clone(),
        arxiv,
        version: None,
    }
}

pub fn csl_to_reference(
    csl: &CslItem,
    workspace_id: &str,
) -> (
    Reference,
    Vec<Creator>,
    Vec<ReferenceIdentifier>,
    Vec<String>,
    Vec<ReferenceNote>,
) {
    let now = now_rfc3339();
    let hlc = generate_hlc("node0");
    let ref_id = generate_uuidv7();

    let item_type = csl_type_to_item_type(&csl.type_).as_str().to_string();
    let title = csl
        .title
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Untitled Reference")
        .to_string();

    let date_str = csl.issued.as_ref().and_then(|d| d.to_date_string());

    let reference = Reference {
        id: ref_id.clone(),
        workspace_id: workspace_id.to_string(),
        item_type,
        title,
        abstract_text: csl.abstract_text.clone(),
        publication_title: csl
            .container_title
            .clone()
            .or_else(|| csl.collection_title.clone()),
        date: date_str,
        volume: csl.volume.clone(),
        issue: csl.issue.clone(),
        pages: csl.page.clone(),
        publisher: csl.publisher.clone(),
        language: csl.language.clone(),
        doi: csl.doi.clone(),
        isbn: csl.isbn.clone(),
        arxiv_id: csl.arxiv.clone(),
        pmid: csl.pmid.clone(),
        url: csl.url.clone(),
        citation_key: csl.citation_key.clone().or_else(|| Some(csl.id.clone())),
        extra_fields: None,
        status: "to_read".to_string(),
        created_at: now.clone(),
        updated_at: now.clone(),
        deleted_at: None,
        hlc: hlc.clone(),
    };

    let mut creators = Vec::new();
    let mut pos = 0;

    let mut add_names = |names: &Option<Vec<CslName>>, role: &str| {
        if let Some(list) = names {
            for n in list {
                creators.push(Creator {
                    id: generate_uuidv7(),
                    workspace_id: workspace_id.to_string(),
                    reference_id: ref_id.clone(),
                    creator_type: role.to_string(),
                    first_name: n.given.clone(),
                    last_name: n.family.clone(),
                    literal_name: n.literal.clone(),
                    orcid: n.orcid.clone(),
                    position: pos,
                    created_at: now.clone(),
                    updated_at: now.clone(),
                    deleted_at: None,
                    hlc: generate_hlc("node0"),
                });
                pos += 1;
            }
        }
    };

    add_names(&csl.author, "author");
    add_names(&csl.editor, "editor");
    add_names(&csl.translator, "translator");

    let mut identifiers = Vec::new();
    if let Some(ref doi) = reference.doi {
        identifiers.push(ReferenceIdentifier {
            id: generate_uuidv7(),
            workspace_id: workspace_id.to_string(),
            reference_id: ref_id.clone(),
            identifier_type: "doi".to_string(),
            value: doi.clone(),
            normalized_value: normalize_identifier("doi", doi),
            is_canonical: true,
            created_at: now.clone(),
            updated_at: now.clone(),
            deleted_at: None,
            hlc: generate_hlc("node0"),
        });
    }
    if let Some(ref isbn) = reference.isbn {
        identifiers.push(ReferenceIdentifier {
            id: generate_uuidv7(),
            workspace_id: workspace_id.to_string(),
            reference_id: ref_id.clone(),
            identifier_type: "isbn".to_string(),
            value: isbn.clone(),
            normalized_value: normalize_identifier("isbn", isbn),
            is_canonical: true,
            created_at: now.clone(),
            updated_at: now.clone(),
            deleted_at: None,
            hlc: generate_hlc("node0"),
        });
    }
    if let Some(ref arxiv) = reference.arxiv_id {
        identifiers.push(ReferenceIdentifier {
            id: generate_uuidv7(),
            workspace_id: workspace_id.to_string(),
            reference_id: ref_id.clone(),
            identifier_type: "arxiv".to_string(),
            value: arxiv.clone(),
            normalized_value: normalize_identifier("arxiv", arxiv),
            is_canonical: true,
            created_at: now.clone(),
            updated_at: now.clone(),
            deleted_at: None,
            hlc: generate_hlc("node0"),
        });
    }
    if let Some(ref pmid) = reference.pmid {
        identifiers.push(ReferenceIdentifier {
            id: generate_uuidv7(),
            workspace_id: workspace_id.to_string(),
            reference_id: ref_id.clone(),
            identifier_type: "pmid".to_string(),
            value: pmid.clone(),
            normalized_value: normalize_identifier("pmid", pmid),
            is_canonical: true,
            created_at: now.clone(),
            updated_at: now.clone(),
            deleted_at: None,
            hlc: generate_hlc("node0"),
        });
    }

    let mut tag_names = Vec::new();
    if let Some(ref kw) = csl.keyword {
        for part in kw.split([',', ';']) {
            let t = part.trim();
            if !t.is_empty() {
                tag_names.push(t.to_string());
            }
        }
    }

    let mut notes = Vec::new();
    if let Some(ref note_content) = csl.note {
        let trimmed = note_content.trim();
        if !trimmed.is_empty() {
            notes.push(ReferenceNote {
                id: generate_uuidv7(),
                workspace_id: workspace_id.to_string(),
                reference_id: ref_id.clone(),
                title: None,
                content: trimmed.to_string(),
                created_at: now.clone(),
                updated_at: now,
                deleted_at: None,
                hlc: generate_hlc("node0"),
            });
        }
    }

    (reference, creators, identifiers, tag_names, notes)
}
