// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // The same program watches an update it is installing (docs/updater-design.md).
    if let Some(folder) = notebarn_lib::update::guard::guard_argument(std::env::args_os()) {
        notebarn_lib::update::guard::run(folder);
        return;
    }
    notebarn_lib::run();
}
