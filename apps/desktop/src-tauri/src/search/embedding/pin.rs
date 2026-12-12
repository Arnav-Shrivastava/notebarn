// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The pinned model and the rule for checking its files. The data and the rule live in two small
//! files at the crate root so `build.rs` can use the very same ones.

include!("../../../model_pin.rs");
include!("../../../model_check.rs");
