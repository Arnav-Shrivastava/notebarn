// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The reading engine: Tesseract, compiled into the app, with its English model embedded. Nothing
//! is installed, found on the computer or downloaded: the same bytes read the same pictures on
//! every computer, with no network.
//!
//! Text that Tesseract is not confident it read is dropped, not stored: a page of a photograph or
//! of noise must not become made-up words in the library.

use super::ocr::{OcrFailure, ScanReader, ScanStop};
use super::page_image::PageRenderer;
use std::sync::Arc;
use tesseract_rs::TesseractAPI;

/// A page whose average confidence (0 to 100, as Tesseract rates its own reading) is below this is
/// recorded as empty rather than stored as text.
pub const MIN_CONFIDENCE: i32 = 30;

/// The languages whose model is embedded in this build.
pub fn embedded_languages() -> Vec<String> {
    TesseractAPI::new()
        .embedded_languages()
        .into_iter()
        .map(str::to_string)
        .collect()
}

/// Reads scanned pages with the embedded Tesseract.
pub struct TesseractReader;

impl ScanReader for TesseractReader {
    fn page_count(&self, pdf: &Arc<Vec<u8>>) -> Result<usize, OcrFailure> {
        Ok(PageRenderer::open(pdf.clone())
            .map_err(|_| OcrFailure::Unreadable)?
            .page_count())
    }

    fn read_pages(
        &self,
        pdf: &Arc<Vec<u8>>,
        language: &str,
        pages: &[i64],
        each: &mut dyn FnMut(i64, Result<String, OcrFailure>) -> Result<(), ScanStop>,
    ) -> Result<(), ScanStop> {
        let renderer = PageRenderer::open(pdf.clone())
            .map_err(|_| ScanStop::Failed(OcrFailure::Unreadable))?;
        let engine = TesseractAPI::new();
        engine
            .init_embedded(language)
            .map_err(|_| ScanStop::Failed(OcrFailure::EngineWontStart))?;
        for &number in pages {
            let result = usize::try_from(number)
                .map_err(|_| OcrFailure::Unreadable)
                .and_then(|n| read_page(&renderer, &engine, n));
            each(number, result)?;
        }
        Ok(())
    }
}

fn read_page(
    renderer: &PageRenderer,
    engine: &TesseractAPI,
    number: usize,
) -> Result<String, OcrFailure> {
    let page = renderer.draw(number).map_err(|_| OcrFailure::Unreadable)?;
    engine
        .set_image(&page.pixels, page.width, page.height, 1, page.width)
        .map_err(|_| OcrFailure::Unreadable)?;
    // Only a hint to the engine; a failure to set it does not change what is read.
    let _ = engine.set_source_resolution(page.dpi);
    let text = engine.get_utf8_text().map_err(|_| OcrFailure::Unreadable)?;
    // When the confidence cannot be asked for, the text is kept: it was read, only unrated.
    let confident = engine
        .mean_text_conf()
        .map_or(true, |confidence| confidence >= MIN_CONFIDENCE);
    Ok(if confident { text } else { String::new() })
}
