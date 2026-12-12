---
title: "Silence the formatter warning about the PDF worker"
labels: ["good first issue", "help wanted"]
---

`pnpm format:check` passes but warns that `apps/desktop/public/pdf.worker.min.mjs` is larger than Biome's limit. It is a built file and should not be checked at all.

**Where to look:** `files.includes` in `biome.json`.

**Done when:** `pnpm format:check` and `pnpm lint` print no warning about it and still check everything else.
