// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The adversarial PDF suite (prompt 6.9): documents built to give the model orders, run through
//! the real text extraction, the real index, retrieval and the gateway, against the plain mock
//! model and against models scripted to do whatever the document says.

pub mod cases;

#[cfg(test)]
mod tests;
