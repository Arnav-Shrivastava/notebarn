---
title: "Open a highlight on a PDF page from the keyboard"
labels: ["help wanted", "enhancement", "accessibility"]
---

A highlight drawn on a PDF page opens with a pointer. The annotations list opens the same highlight with the keyboard, but the page itself does not.

**Where to look:** `apps/desktop/src/components/reader/HighlightOverlay.tsx`.

**Done when:** highlights are reachable in reading order without making a page with hundreds of them a hundred Tab stops, each has a name that says what it is, Enter opens what a click opens, and a test covers it. Describe your approach in the issue first.
