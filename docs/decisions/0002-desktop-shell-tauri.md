# 0002 — Desktop Shell: Tauri v2 (No Electron Fallback)

## Decision

We adopt **Tauri v2** as NoteBarn's primary desktop application shell on macOS and Windows, and formally **reject the Electron fallback**.

## Context & Rationale

Phase 1 established an explicit decision rule: evaluate Tauri with system webviews (WebKit on macOS, WebView2 on Windows) across five high-risk technical spikes; if rendering parity or performance failed on two or more spikes on Windows, evaluate an Electron fallback before proceeding.

Across all five Phase 1 spikes:
1. **Canvas Performance**: Microsoft Edge WebView2 delivered **$113\text{ fps}$** pan/zoom at 5,000 rich cards with only $30.7\text{ MB}$ JS heap (Spike S1), drastically exceeding the $55\text{ fps}$ acceptance threshold.
2. **PDF Performance**: WebView2 opened a 300-page academic monograph in **$89.5\text{ ms}$** and rendered the first page in $14.1\text{ ms}$ (Spike S2), outperforming the $1.0\text{ s}$ budget by over $11\times$.
3. **Installer & Memory Footprint**: Tauri v2 produces compact native installers ($\sim 15 - 25\text{ MB}$ vs $> 120\text{ MB}$ for Electron) and consumes significantly less idle memory by leveraging the operating system's evergreen webview runtime.
4. **Rust Integration**: Tauri v2 provides direct, zero-overhead memory and FFI integration between the React webview frontend and NoteBarn's native Rust core (`rusqlite`, FTS5, background thread jobs, sidecar supervisors).

Given that zero spikes encountered webview-specific blockers or performance limitations, the Electron fallback is unneeded and dismissed.
