// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::csl::mapping::reference_to_csl;
use crate::models::{Creator, Reference};

pub struct CslJsonExporter;

impl CslJsonExporter {
    pub fn export_all(items: &[(Reference, Vec<Creator>)]) -> String {
        let csl_items: Vec<_> = items
            .iter()
            .map(|(r, c)| reference_to_csl(r, c, &[], &[], &[]))
            .collect();
        serde_json::to_string_pretty(&csl_items).unwrap_or_else(|_| "[]".to_string())
    }
}
