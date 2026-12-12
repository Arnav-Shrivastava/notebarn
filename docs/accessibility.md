# Accessibility

The target is WCAG 2.2 level AA. This page records how it is checked, what was found in stage O5, and what has not been checked.

## How it is checked

| Check | Where | What it covers |
|---|---|---|
| Automated audit | `apps/desktop/e2e/accessibility-audit.spec.ts` | Every surface, in light and dark, with axe's WCAG 2.0, 2.1 and 2.2 AA rules, plus a search for clickable elements the keyboard cannot use |
| Feature scans | most files in `apps/desktop/e2e/` | The same rules on each feature's own panels and dialogs, in their harder states |
| Keyboard | `apps/desktop/e2e/keyboard.spec.ts` | Every Tab stop shows a focus mark; library, tabs, editor menu and canvas work without a mouse |
| Reduced motion | `apps/desktop/e2e/accessibility.spec.ts` | Dialogs open without animation |

Run them with `pnpm exec playwright test accessibility keyboard` in `apps/desktop`. The click-only search reads React's internals, so it needs the dev server.

A change that adds a surface should add it to the audit.

## What stage O5 found and fixed

Found on 2026-12-10 by the first audit at WCAG 2.2 and by reading the code. axe reports the first group; it does not look for the second.

**Reported by the audit**

| Problem | Where | Fix |
|---|---|---|
| Grey text below 4.5:1 on hovered and selected rows (3.9:1 light, 3.4:1 dark) | everywhere | `--text-secondary` and `--text-tertiary` changed |
| White text on the dark theme's red (2.7:1) | buttons, badges, status choices | `--text-on-accent` used |
| Green, amber and red from Tailwind's palette (1.8:1 to 3.8:1) | search timings, verification and settings states | theme status colours, which have dark values |
| A class that did not exist (`text-accent-contrast`) | highlight filters, reader | `--text-on-accent` |
| Native selects and date fields light inside the dark theme | reader toolbar | `color-scheme` set per theme |
| A close button inside each tab | tab bar | not a control any more; Delete closes a tab |
| Lists of options holding other things | command palette, page link menu | separators hidden; an empty menu is not a list |
| Page left focusable while hidden from screen readers | workspace menu | menus are not modal |
| Collection rows outside a tree | library | `tree` and `group` roles |
| Scrolling areas the keyboard could not reach | reader pages, thumbnails, annotations | focusable and named |
| Targets under 24 px | checkboxes, colour filters, tree arrows, links in the detail panel | 24 px targets |
| Selection bar lying over the tool bar | canvas | placed below the selection when there is no room above |
| Unnamed select | export dialog | named |

**Found beyond the audit**

| Problem | Fix |
|---|---|
| "All Items", "Unfiled", "Trash", the smart searches, saved searches, tags, search results, thumbnails, outline entries and import formats could only be clicked | buttons |
| Collections ignored Enter; their menu's entries ignored the arrow keys | tree keys; menu items |
| **A paper could not be opened from the library table with the keyboard** | Shift+Enter opens the row |
| Enter on a sidebar page's "Add sub-page" opened the page instead | the row ignores keys meant for its buttons |
| Many controls removed their focus outline | one rule restores it for the keyboard |
| Buttons shown on hover stayed invisible when focused | shown on focus too |
| A screen reader was not told which entry of the `/`, `@` and `[[` menus was selected | `listbox` roles and `aria-activedescendant` |
| Field and switch edges about 1.2:1 (WCAG 1.4.11) | `--border-control`, at least 3:1 |
| PDF page jumps scrolled smoothly with reduced motion on | they jump |

## Manual keyboard pass in the app

2026-12-11, Windows 11 (build 26300), a Claude Code session driving the installed release build with key presses. Covered: the Tab order of the window, writing a page, making a new one, Settings, search, the command palette, reaching the canvas toolbar, and reduced motion. The library table and each settings tab are covered by `keyboard.spec.ts` only.

| Problem | Fix |
|---|---|
| "Search everything for …" in the command palette opened an empty search, with focus nowhere | the words are kept and the box is focused |
| A new page did not put the keyboard in its title | it does |
| Ctrl+N and Ctrl+, did nothing from the editor or a title | they work there |
| Closing a dialog or the command palette left focus on the page body | it returns to where it was |
| The button that clears the search box had no name and was under 24 px | named, 24 px |

Still open:

- The command palette selects "Search everything for …" ahead of a command with that name, so typing "new page" and pressing Enter searches.
- A button that goes busy while focused ("Back up now") drops focus to the page body. One Tab brings it back into the dialog.

## Not checked

- **No screen reader was listened to.** Names, roles and the selected menu entry are tested through the accessibility tree. A person should use NVDA or Narrator on Windows and VoiceOver on macOS.
- macOS.
- Windows high contrast mode and 200 % text size.
- Reading order inside PDF pages, which comes from the PDF itself.
- Highlights drawn on a PDF page are opened with a pointer. The annotations list opens the same ones with the keyboard.
- Dragging (blocks, cards, rows, tabs) has keyboard alternatives for canvas cards and table rows, not for reordering tabs.
