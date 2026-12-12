// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! A manuscript is a page and its sections written out as one document, with citations and a
//! bibliography, in Word, PDF or Markdown.

mod build;
pub mod commands;
mod document;
mod docx;
pub mod export;
mod markdown;
pub mod model;
mod pdf;
mod settings;

#[cfg(test)]
mod tests;
