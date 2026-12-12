// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use chrono::Utc;
use uuid::Uuid;

/// Generate a time-sortable UUIDv7 as a lowercase string.
pub fn generate_uuidv7() -> String {
    Uuid::now_v7().to_string()
}

/// Generate a current RFC3339 UTC timestamp.
pub fn now_rfc3339() -> String {
    Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

/// Generate a hybrid logical clock timestamp for sync operations.
/// Format: <timestamp_rfc3339>-<counter>-<node_id>
pub fn generate_hlc(node_id: &str) -> String {
    let ts = now_rfc3339();
    format!("{ts}-0000-{node_id}")
}
