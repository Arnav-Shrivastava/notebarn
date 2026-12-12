// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Drawing a PDF page as a picture, so a scan can be read. All in Rust, on the worker's own thread:
//! the reader in the window cannot be used for background work.
//!
//! The renderer is `hayro` (pure Rust, no unsafe code, no native library). A page that makes it
//! panic is reported as unreadable rather than taking the worker down.

use hayro::hayro_interpret::InterpreterSettings;
use hayro::hayro_syntax::Pdf;
use hayro::vello_cpu::color::palette::css::WHITE;
use hayro::{render, PixmapSettings, RenderCache, RenderSettings};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::Arc;

/// Tesseract reads best at about 300 dots per inch.
const TARGET_DPI: f32 = 300.0;
/// No picture is drawn larger than this on its longest side, so a poster-sized page cannot use a
/// huge amount of memory. A letter page at 300 dpi is 3,300 pixels tall.
const LONGEST_SIDE_PIXELS: f32 = 4_200.0;
/// A page is 72 points to the inch.
const POINTS_PER_INCH: f32 = 72.0;

/// A page as a picture: one byte per pixel, 0 black to 255 white.
pub struct GrayPage {
    pub width: i32,
    pub height: i32,
    pub pixels: Vec<u8>,
    /// How many dots per inch the picture was drawn at.
    pub dpi: i32,
}

/// Why a page could not be drawn.
#[derive(Debug, PartialEq, Eq)]
pub enum RenderFailure {
    /// The file is not a PDF this renderer can open (damaged, or protected by a password).
    CannotOpen,
    /// This page is missing or could not be drawn.
    CannotDraw,
}

/// A PDF opened for drawing pages. The pages are drawn one at a time.
pub struct PageRenderer {
    document: Pdf,
}

impl PageRenderer {
    pub fn open(bytes: Arc<Vec<u8>>) -> Result<Self, RenderFailure> {
        let document = catch_unwind(AssertUnwindSafe(|| Pdf::new(bytes)))
            .map_err(|_| RenderFailure::CannotOpen)?
            .map_err(|_| RenderFailure::CannotOpen)?;
        Ok(Self { document })
    }

    pub fn page_count(&self) -> usize {
        self.document.pages().len()
    }

    /// Draws page `number` (the first page is 1) in grays.
    pub fn draw(&self, number: usize) -> Result<GrayPage, RenderFailure> {
        let pages = self.document.pages();
        let page = number
            .checked_sub(1)
            .and_then(|index| pages.get(index))
            .ok_or(RenderFailure::CannotDraw)?;
        catch_unwind(AssertUnwindSafe(|| {
            let (width_pt, height_pt) = page.render_dimensions();
            let longest_pt = width_pt.max(height_pt).max(1.0);
            let scale = (TARGET_DPI / POINTS_PER_INCH).min(LONGEST_SIDE_PIXELS / longest_pt);
            let pixmap = render(
                page,
                &RenderCache::new(),
                &InterpreterSettings::default(),
                &RenderSettings::default(),
                &PixmapSettings {
                    x_scale: scale,
                    y_scale: scale,
                    bg_color: WHITE,
                },
            );
            let pixels = pixmap
                .data_as_u8_slice()
                .as_chunks::<4>()
                .0
                .iter()
                .map(|p| {
                    ((u32::from(p[0]) * 30 + u32::from(p[1]) * 59 + u32::from(p[2]) * 11) / 100)
                        as u8
                })
                .collect();
            GrayPage {
                width: i32::from(pixmap.width()),
                height: i32::from(pixmap.height()),
                pixels,
                dpi: (scale * POINTS_PER_INCH).round() as i32,
            }
        }))
        .map_err(|_| RenderFailure::CannotDraw)
    }
}
