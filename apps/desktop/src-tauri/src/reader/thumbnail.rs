// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::error::AppError;
use image::{ImageBuffer, Rgba};
use std::fs;
use std::path::{Path, PathBuf};

pub fn get_thumbnail_path(library_dir: &Path, content_hash: &str, page_number: i32) -> PathBuf {
    library_dir
        .join("thumbnails")
        .join(format!("{content_hash}_p{page_number}.png"))
}

pub fn get_or_generate_thumbnail(
    library_dir: &Path,
    content_hash: &str,
    page_number: i32,
    _page_text: Option<&str>,
) -> Result<PathBuf, AppError> {
    // The hash becomes part of a file name and comes from the page: letters and digits only.
    if content_hash.is_empty()
        || content_hash.len() > 128
        || !content_hash
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err(AppError::Validation(
            "That document has no usable fingerprint.".to_string(),
        ));
    }
    let thumbs_dir = library_dir.join("thumbnails");
    fs::create_dir_all(&thumbs_dir)?;

    let target_path = get_thumbnail_path(library_dir, content_hash, page_number);
    if target_path.exists() {
        return Ok(target_path);
    }

    // Generate a calm Notion-style document card thumbnail:
    // Dimensions: 160px width x 220px height
    // Off-white paper background, subtle slate border, and document text placeholder rows
    let width = 160;
    let height = 220;
    let mut img: ImageBuffer<Rgba<u8>, Vec<u8>> = ImageBuffer::new(width, height);

    let paper_bg = Rgba([250, 250, 250, 255]);
    let border_color = Rgba([225, 225, 227, 255]);
    let title_bar_color = Rgba([70, 70, 75, 255]);
    let text_line_color = Rgba([185, 185, 190, 255]);
    let subtle_line_color = Rgba([215, 215, 220, 255]);

    for (x, y, pixel) in img.enumerate_pixels_mut() {
        if x == 0 || y == 0 || x == width - 1 || y == height - 1 {
            *pixel = border_color;
        } else if (25..=35).contains(&y) && x >= 20 && x <= width - 30 {
            // Heading block
            *pixel = title_bar_color;
        } else if ((50..=53).contains(&y) && x >= 20 && x <= width - 20)
            || ((62..=65).contains(&y) && x >= 20 && x <= width - 25)
            || ((74..=77).contains(&y) && x >= 20 && x <= width - 35)
            || ((92..=95).contains(&y) && x >= 20 && x <= width - 20)
            || ((104..=107).contains(&y) && x >= 20 && x <= width - 30)
            || ((116..=119).contains(&y) && x >= 20 && x <= width - 22)
            || ((134..=137).contains(&y) && x >= 20 && x <= width - 20)
            || ((146..=149).contains(&y) && x >= 20 && x <= width - 40)
        {
            // Paragraph text lines
            *pixel = text_line_color;
        } else if (170..=172).contains(&y) && x >= 20 && x <= width - 50 {
            // Footnote line
            *pixel = subtle_line_color;
        } else {
            *pixel = paper_bg;
        }
    }

    img.save(&target_path)
        .map_err(|e| AppError::Internal(format!("Failed to save thumbnail PNG: {e}")))?;

    Ok(target_path)
}

#[cfg(test)]
mod tests {
    use super::get_or_generate_thumbnail;

    #[test]
    fn a_hash_cannot_name_a_file_outside_the_thumbnail_folder() {
        let dir = tempfile::tempdir().unwrap();
        let library = dir.path().join("library");
        for hash in [
            "../../escape",
            "..\\..\\escape",
            "/etc/escape",
            "C:\\escape",
            "",
        ] {
            assert!(
                get_or_generate_thumbnail(&library, hash, 1, None).is_err(),
                "{hash}"
            );
        }
        assert!(!dir.path().join("escape_p1.png").exists());
        assert!(get_or_generate_thumbnail(&library, "0a1b2c", 1, None).is_ok());
    }
}
