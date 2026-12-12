---
title: "Remove the ts-rs warning from the Rust build"
labels: ["good first issue", "help wanted"]
---

Building the app prints `failed to parse serde attribute ... deserialize_with ... ts-rs failed to parse this attribute`.

**Where to look:** `apps/desktop/src-tauri/src/csl/model.rs`, and the ts-rs documentation for its features and per-field attributes.

**Done when:** a clean build has no such warning, the generated TypeScript types are unchanged, and the Rust tests pass.
