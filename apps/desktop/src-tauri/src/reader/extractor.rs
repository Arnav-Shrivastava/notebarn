// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::error::AppError;
use crate::models::{generate_uuidv7, now_rfc3339, PdfPageText};
use lopdf::Document;
use rusqlite::{params, Connection};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::Path;

#[derive(Debug, Clone)]
pub struct ExtractionResult {
    pub page_count: i32,
    pub total_words: i32,
    pub is_empty_scan: bool,
    /// At least one page has no text, so it may be a picture of text.
    pub has_empty_pages: bool,
    pub pages: Vec<PdfPageText>,
}

/// What stops a long extraction early.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Interrupt;

pub fn extract_text_from_bytes(bytes: &[u8]) -> Result<Vec<(i32, String)>, AppError> {
    extract_text_from_bytes_with(bytes, &mut |_, _| Ok(())).map_err(|stop| match stop {
        ExtractStop::Failed(e) => e,
        ExtractStop::Interrupted(_) => AppError::Internal("Extraction was interrupted".to_string()),
    })
}

/// Why an extraction did not finish.
#[derive(Debug)]
pub enum ExtractStop {
    Failed(AppError),
    Interrupted(Interrupt),
}

impl From<AppError> for ExtractStop {
    fn from(e: AppError) -> Self {
        Self::Failed(e)
    }
}

/// Extracts every page's text, calling `after_page(done, total)` after each one so the caller can
/// report progress, slow down or stop. This is the heavy part of text extraction and holds no
/// database lock.
pub fn extract_text_from_bytes_with(
    bytes: &[u8],
    after_page: &mut dyn FnMut(usize, usize) -> Result<(), Interrupt>,
) -> Result<Vec<(i32, String)>, ExtractStop> {
    // A PDF is somebody else's file. A parser that panics on one is an unreadable file, not a
    // stopped worker.
    let doc = catch_unwind(|| Document::load_mem(bytes))
        .map_err(|_| unreadable())?
        .map_err(|e| AppError::Internal(format!("Failed to parse PDF document: {e}")))?;

    let pages = catch_unwind(AssertUnwindSafe(|| doc.get_pages())).map_err(|_| unreadable())?;
    let mut page_numbers: Vec<u32> = pages.keys().copied().collect();
    page_numbers.sort_unstable();
    let total = page_numbers.len();

    let mut extracted = Vec::with_capacity(total);

    for (idx, &page_id) in page_numbers.iter().enumerate() {
        let page_num = (idx + 1) as i32;
        let text = catch_unwind(AssertUnwindSafe(|| doc.extract_text(&[page_id])))
            .ok()
            .and_then(Result::ok)
            .unwrap_or_default();
        extracted.push((page_num, text));
        after_page(idx + 1, total).map_err(ExtractStop::Interrupted)?;
    }

    Ok(extracted)
}

fn unreadable() -> AppError {
    AppError::Internal("This PDF could not be read".to_string())
}

pub fn extract_text_from_file(file_path: &Path) -> Result<Vec<(i32, String)>, AppError> {
    if !file_path.exists() {
        return Err(AppError::NotFound {
            entity: "pdf_file",
            id: file_path.to_string_lossy().to_string(),
        });
    }

    let bytes = std::fs::read(file_path)?;
    extract_text_from_bytes(&bytes)
}

pub fn process_and_store_pdf_text(
    conn: &Connection,
    attachment_id: &str,
    file_path: &Path,
) -> Result<ExtractionResult, AppError> {
    let extracted_pages = extract_text_from_file(file_path)?;
    store_extracted_text(conn, attachment_id, extracted_pages)
}

/// Replaces the stored text of one file with freshly extracted pages. Only database work, so a
/// caller that extracted the text itself holds the writer lock for the length of these inserts
/// and no longer.
pub fn store_extracted_text(
    conn: &Connection,
    attachment_id: &str,
    extracted_pages: Vec<(i32, String)>,
) -> Result<ExtractionResult, AppError> {
    let page_count = extracted_pages.len() as i32;
    let mut total_words = 0;
    let mut has_empty_pages = false;
    let mut pages_stored = Vec::new();
    let now = now_rfc3339();

    conn.execute_batch("SAVEPOINT store_extracted_text")?;
    let stored = (|| -> Result<(), AppError> {
        // Clear any previous extracted text for this attachment
        conn.execute(
            "DELETE FROM pdf_page_text WHERE attachment_id = ?1",
            params![attachment_id],
        )?;

        for (page_num, text) in extracted_pages {
            let words = text.split_whitespace().count() as i32;
            total_words += words;
            has_empty_pages |= words == 0;
            let page_id = generate_uuidv7();

            conn.execute(
                r#"
                INSERT INTO pdf_page_text (
                    id, attachment_id, page_number, text, is_ocr, word_count, created_at, updated_at
                ) VALUES (?1, ?2, ?3, ?4, 0, ?5, ?6, ?6);
                "#,
                params![page_id, attachment_id, page_num, text, words, now],
            )?;

            pages_stored.push(PdfPageText {
                id: page_id,
                attachment_id: attachment_id.to_string(),
                page_number: page_num,
                text,
                is_ocr: false,
                word_count: words,
                created_at: now.clone(),
                updated_at: now.clone(),
            });
        }

        let is_empty_scan = total_words == 0 && page_count > 0;
        let extraction_status = if is_empty_scan {
            "needs_ocr"
        } else {
            "completed"
        };
        conn.execute(
            "UPDATE attachment SET text_extraction_status = ?1, updated_at = ?2 WHERE id = ?3",
            params![extraction_status, now, attachment_id],
        )?;
        Ok(())
    })();
    match stored {
        Ok(()) => conn.execute_batch("RELEASE store_extracted_text")?,
        Err(e) => {
            let _ = conn
                .execute_batch("ROLLBACK TO store_extracted_text; RELEASE store_extracted_text");
            return Err(e);
        }
    }

    Ok(ExtractionResult {
        page_count,
        total_words,
        is_empty_scan: total_words == 0 && page_count > 0,
        has_empty_pages,
        pages: pages_stored,
    })
}

/// Helper to generate a valid, conformant minimal PDF for unit tests and benchmarks
pub fn create_test_pdf_bytes(title: &str, pages_content: &[&str]) -> Result<Vec<u8>, AppError> {
    use lopdf::content::{Content, Operation};
    use lopdf::{dictionary, Document, Object, Stream};

    let mut doc = Document::with_version("1.5");
    let pages_id = doc.new_object_id();
    let font_id = doc.add_object(dictionary! {
        "Type" => "Font",
        "Subtype" => "Type1",
        "BaseFont" => "Helvetica",
    });

    let mut page_ids = Vec::new();

    for (i, content_str) in pages_content.iter().enumerate() {
        let page_text = if i == 0 && !title.is_empty() {
            format!("{}\n{}", title, content_str)
        } else {
            content_str.to_string()
        };

        let mut operations = vec![
            Operation::new("BT", vec![]),
            Operation::new("Tf", vec!["F1".into(), 12.into()]),
            Operation::new("TL", vec![14.into()]),
            Operation::new("Td", vec![50.into(), 700.into()]),
        ];

        let lines: Vec<&str> = page_text.split('\n').collect();
        for (line_idx, line) in lines.iter().enumerate() {
            if line_idx > 0 {
                operations.push(Operation::new("T*", vec![]));
            }
            operations.push(Operation::new("Tj", vec![Object::string_literal(*line)]));
        }

        operations.push(Operation::new("ET", vec![]));

        let content = Content { operations };

        let content_id = doc.add_object(Stream::new(dictionary!(), content.encode().unwrap()));

        let page_id = doc.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => pages_id,
            "Contents" => content_id,
            "Resources" => dictionary! {
                "Font" => dictionary! {
                    "F1" => font_id,
                },
            },
            "MediaBox" => vec![0.into(), 0.into(), 612.into(), 792.into()],
        });

        page_ids.push(page_id.into());
    }

    let pages_dict = dictionary! {
        "Type" => "Pages",
        "Kids" => page_ids,
        "Count" => pages_content.len() as i64,
    };
    doc.objects.insert(pages_id, Object::Dictionary(pages_dict));

    let catalog_id = doc.add_object(dictionary! {
        "Type" => "Catalog",
        "Pages" => pages_id,
    });
    doc.trailer.set("Root", catalog_id);

    let mut buffer = Vec::new();
    doc.save_to(&mut buffer)
        .map_err(|e| AppError::Internal(format!("Failed to save PDF to buffer: {e}")))?;

    Ok(buffer)
}
