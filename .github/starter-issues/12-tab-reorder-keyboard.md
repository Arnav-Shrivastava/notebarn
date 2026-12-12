---
title: "Reorder tabs with the keyboard"
labels: ["good first issue", "help wanted"]
---

Tabs can be reordered by dragging only. Canvas cards and table rows already have keyboard alternatives ([docs/accessibility.md](https://github.com/Arnav-Shrivastava/notebarn/blob/main/docs/accessibility.md)).

**Where to look:** `apps/desktop/src/components/tabs/TabBar.tsx`. Pick a shortcut that does not clash with the ones in Settings, Shortcuts, and list it there.

**Done when:** the focused tab can be moved left and right with the keyboard, focus stays on it, the move is announced to a screen reader, and a Playwright test covers it.
