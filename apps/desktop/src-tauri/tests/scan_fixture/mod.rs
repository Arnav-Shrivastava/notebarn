// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Makes a scanned PDF for tests: pages that are pictures of text, with no text layer at all.
//!
//! Each page is first drawn from an ordinary text PDF with the standard fonts, then the picture is
//! put in a new PDF in place of the text, as a scanner would.
#![allow(dead_code)]

use hayro::hayro_interpret::InterpreterSettings;
use hayro::hayro_syntax::Pdf;
use hayro::vello_cpu::color::palette::css::WHITE;
use hayro::{render, PixmapSettings, RenderCache, RenderSettings};
use lopdf::{dictionary, Document, Object, Stream};
use notebarn_lib::reader::extractor::create_test_pdf_bytes;

/// Dots per inch of the picture; a flatbed scan is usually 200 to 300.
const SCAN_DPI: f32 = 250.0;

/// A PDF with one picture per entry: the text of the entry drawn as an image. An empty entry is a
/// blank white page.
pub fn scanned_pdf(pages: &[&str]) -> Vec<u8> {
    let mut doc = Document::with_version("1.5");
    let pages_id = doc.new_object_id();
    let mut kids = Vec::new();
    for text in pages {
        let (width, height, gray) = picture_of(text);
        let mut image = Stream::new(
            dictionary! {
                "Type" => "XObject",
                "Subtype" => "Image",
                "Width" => i64::from(width),
                "Height" => i64::from(height),
                "ColorSpace" => "DeviceGray",
                "BitsPerComponent" => 8,
            },
            gray,
        );
        image.compress().expect("compress the picture");
        let image_id = doc.add_object(image);
        let content = doc.add_object(Stream::new(
            dictionary! {},
            b"q 612 0 0 792 0 0 cm /Scan Do Q".to_vec(),
        ));
        let page_id = doc.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => pages_id,
            "MediaBox" => vec![0.into(), 0.into(), 612.into(), 792.into()],
            "Contents" => content,
            "Resources" => dictionary! { "XObject" => dictionary! { "Scan" => image_id } },
        });
        kids.push(Object::Reference(page_id));
    }
    doc.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages",
            "Count" => kids.len() as i64,
            "Kids" => kids,
        }),
    );
    let catalog = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => pages_id });
    doc.trailer.set("Root", catalog);
    let mut out = Vec::new();
    doc.save_to(&mut out).expect("save the scan");
    out
}

/// One page's text drawn as grays.
fn picture_of(text: &str) -> (u32, u32, Vec<u8>) {
    let source = create_test_pdf_bytes("", &[text]).expect("a text page to draw");
    let pdf = Pdf::new(source).expect("open the text page");
    let scale = SCAN_DPI / 72.0;
    let pixmap = render(
        &pdf.pages()[0],
        &RenderCache::new(),
        &InterpreterSettings::default(),
        &RenderSettings::default(),
        &PixmapSettings {
            x_scale: scale,
            y_scale: scale,
            bg_color: WHITE,
        },
    );
    let gray = pixmap
        .data_as_u8_slice()
        .as_chunks::<4>()
        .0
        .iter()
        .map(|p| ((u32::from(p[0]) * 30 + u32::from(p[1]) * 59 + u32::from(p[2]) * 11) / 100) as u8)
        .collect();
    (u32::from(pixmap.width()), u32::from(pixmap.height()), gray)
}
