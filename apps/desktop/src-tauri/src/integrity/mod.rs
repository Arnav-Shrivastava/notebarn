// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Integrity checks (Phase 7): does a reference exist, do its details match a public record, has
//! it been retracted. Every result is a flag with a reason, never a verdict, and every check is
//! free: no account, no key, no AI.

pub mod checklist;
pub mod commands;
pub mod job;
pub mod matching;
pub mod maturity;
pub mod pipeline;
pub mod plan;
pub mod source_hints;
pub mod store;
pub mod subject;
pub mod thresholds;
pub mod verify;
