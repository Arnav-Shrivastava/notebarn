// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

pub mod mapping;
pub mod model;

pub use mapping::{csl_to_reference, reference_to_csl};
pub use model::{CslDate, CslItem, CslName};
