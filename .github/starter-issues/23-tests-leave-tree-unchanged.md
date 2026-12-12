---
title: "Running the tests should not change tracked files"
labels: ["good first issue", "help wanted", "testing"]
---

After `cargo test` and the browser tests, `git status` shows changed files that nobody meant to change:

- `packages/core/src/generated/types.ts` is rewritten by the Rust tests, without the formatting the repository uses, so `pnpm check` then fails.
- Screenshots under `docs/screenshots/` are overwritten by some browser tests.

**Done when:** a full test run leaves `git status` clean. Generated types should come out formatted and in a stable order, and the screenshots should be written somewhere ignored unless someone asks for new ones.
