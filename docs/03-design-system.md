# 03 — Design System (Notion-style feel, original identity)

Goal: the product *feels* like Notion — a quiet, fast, document-first workspace with a left sidebar, blocks, properties, and hover-revealed controls — while every asset, icon, illustration, and line of copy is our own.

## Do and don't

**Do** match the interaction model: sidebar page tree, blocks with drag handles, slash menu, `@` and `[[` mentions, properties rows, peek panel, command palette, toggles, callouts, hairline dividers, soft hover states.

**Don't** copy Notion's logo, icons, black-and-white line illustrations, wording, or any code. Don't use the Notion name in the UI. Don't clone its exact color values; use the tokens below.

## Brand

- Name: Notebarn. Wordmark in the UI font, semibold, tight tracking.
- Mark: a simple barn silhouette formed from a page with a folded corner (single-weight outline, 1.75 px stroke, rounded joins). Ships as inline SVG. Works at 16 px and in one color.
- Accent: **barn red** `#B4372E`, used sparingly: links, focus rings, active states, logo.

## Color tokens

Define as CSS variables on `:root`; dark values under `@media (prefers-color-scheme: dark)` guarded by `:root:not([data-theme="light"])`, and again under `:root[data-theme="dark"]`. Components use tokens only, never raw hex.

```css
:root {
  /* surfaces */
  --bg-page: #ffffff;
  --bg-sidebar: #f7f6f3;
  --bg-elevated: #ffffff;
  --bg-hover: rgba(43, 42, 39, 0.06);
  --bg-active: rgba(43, 42, 39, 0.10);
  --bg-selected: rgba(180, 55, 46, 0.08);

  /* text */
  --text-primary: #2b2a27;
  --text-secondary: #55544f;
  --text-tertiary: #65635d;
  --text-on-accent: #ffffff;

  /* lines */
  --border: rgba(43, 42, 39, 0.09);
  --border-strong: rgba(43, 42, 39, 0.16);
  --border-control: #8c8a83; /* edges of fields and switches, 3:1 */

  /* brand + status */
  --accent: #b4372e;
  --accent-hover: #9c2f27;
  --focus-ring: #b4372e;
  --success: #276b43;
  --warning: #8f5408;
  --danger: #b4372e;
  --info: #2b6cb0;

  /* shadows (popovers, menus, modals) */
  --shadow-popover: 0 0 0 1px rgba(15,15,15,.05), 0 3px 6px rgba(15,15,15,.10), 0 9px 24px rgba(15,15,15,.16);
  --shadow-modal: 0 0 0 1px rgba(15,15,15,.06), 0 12px 32px rgba(15,15,15,.22);
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --bg-page: #191918;
    --bg-sidebar: #202020;
    --bg-elevated: #252525;
    --bg-hover: rgba(255,255,255,.07);
    --bg-active: rgba(255,255,255,.11);
    --bg-selected: rgba(224,98,88,.16);
    --text-primary: #e8e6e1;
    --text-secondary: #bdbbb4;
    --text-tertiary: #a9a69f;
    --border: rgba(255,255,255,.09);
    --border-strong: rgba(255,255,255,.17);
    --border-control: #76746e;
    --accent: #ee7f75;
    --accent-hover: #f39088;
    --focus-ring: #e06258;
    --success: #5cc189;
    --warning: #e0a14b;
    --danger: #ee7f75;
    --info: #6aa8e8;
    --shadow-popover: 0 0 0 1px rgba(0,0,0,.4), 0 3px 6px rgba(0,0,0,.4), 0 9px 24px rgba(0,0,0,.5);
    --shadow-modal: 0 0 0 1px rgba(0,0,0,.5), 0 12px 32px rgba(0,0,0,.6);
  }
}
:root[data-theme="dark"] { /* same values as the dark block above */ }
```

### Block and highlight colors (text / background pairs, light mode)

Use for callouts, tags, select options, PDF highlights, canvas cards. Each pair must meet 4.5:1 for text on its background.

| Name | Text | Background |
|---|---|---|
| gray | `#5f5e5a` | `#efeeeb` |
| brown | `#7a5a43` | `#f1e9e3` |
| orange | `#a8570f` | `#fbebdb` |
| yellow | `#8a6a05` | `#fbf1c7` |
| green | `#2f6b47` | `#e3f2e8` |
| blue | `#2b5f94` | `#e1edf8` |
| purple | `#5f4a8f` | `#ebe5f6` |
| pink | `#9b3a66` | `#f8e3ec` |
| red | `#a33a33` | `#f9e2df` |

Define dark counterparts with lower-luminance backgrounds and lighter text. PDF highlight colors use the same background hues at higher opacity so text stays readable.

## Typography

| Role | Font | Notes |
|---|---|---|
| UI + default page font | **Inter** (variable, self-hosted) | `font-feature-settings: "cv11", "ss01"`; fallback `system-ui, sans-serif` |
| Serif page option | **Source Serif 4** (self-hosted) | For long-form writing pages |
| Mono page option / code | **JetBrains Mono** (self-hosted) | |

Scale (px / line-height / weight):

| Token | Size | Line | Weight | Use |
|---|---|---|---|---|
| `page-title` | 40 | 1.15 | 700 | Page title |
| `h1` | 30 | 1.25 | 650 | Heading 1 |
| `h2` | 24 | 1.3 | 650 | Heading 2 |
| `h3` | 20 | 1.35 | 600 | Heading 3 |
| `body` | 16 | 1.6 | 400 | Editor text |
| `ui` | 14 | 1.45 | 450 | Sidebar, menus, properties |
| `small` | 13 | 1.4 | 450 | Secondary text |
| `caption` | 12 | 1.35 | 450 | Meta, badges |

Editor measure: default 720 px content width, "wide" 1100 px, "full" edge to edge. Line length under about 80 characters in prose.

## Spacing, radius, layout

- 4 px base grid. Spacing tokens: 2, 4, 6, 8, 12, 16, 24, 32, 48, 64.
- Radius: `--r-sm: 3px` (inline chips, hover rows), `--r-md: 6px` (buttons, inputs, menus), `--r-lg: 10px` (modals, windows, cards).
- Sidebar width 240 px default, resizable 200–420, collapsible to 0 with a hover-reveal edge.
- Page padding: 96 px horizontal at default width on large screens, 24 px under 700 px.
- Dividers are 1 px hairlines using `--border`. Avoid heavy borders and box-shadows on in-page elements.

## App layout

```
┌───────────────┬───────────────────────────────────────────┬──────────────┐
│ Sidebar       │ Top bar: breadcrumb · share · ⋯             │ Peek panel   │
│  Workspace ▾  │──────────────────────────────────────────  │ (details,    │
│  Search       │  [icon] Page title                          │  comments,   │
│  Library      │  properties rows                            │  backlinks)  │
│  Reading      │  ─────────────────────────────              │              │
│  Favorites    │  blocks…                                    │              │
│  Pages tree   │                                             │              │
│  Trash        │                                             │              │
└───────────────┴───────────────────────────────────────────┴──────────────┘
```

Tabs sit above the top bar. Split view opens a second page side by side.

## Component inventory (build in `packages/ui`)

**Primitives:** Button (primary, secondary, ghost, danger), IconButton, Input, Textarea, Select, Switch, Checkbox, Radio, Kbd, Badge/Tag, Tooltip, Popover, Dropdown/Context menu, Dialog (modal), Sheet/Peek panel, Tabs, Toast, Skeleton, Avatar, Divider, ScrollArea, Resizable.

**Composed:** Sidebar tree item (drag, expand, hover actions), Breadcrumbs, Command palette, Slash menu, Floating selection toolbar, Block handle (`+` and drag), Property row (typed editors), Table view cell editors, Board card, Empty state, Icon/emoji picker, Cover image picker, Template picker, Search results list, Command-style filter builder.

**Behaviors that create the Notion feel:**
- Controls appear on hover with a 100 ms fade; the page looks empty and calm at rest.
- Block handle appears at the left of the hovered block; dragging shows a thin insertion line.
- Slash menu opens at the caret, filters as you type, arrow keys + Enter, Esc closes.
- Rows highlight with `--bg-hover`; selected rows use `--bg-selected`.
- Everything has a keyboard path. Command palette is `Cmd/Ctrl + K`.
- Optimistic UI: changes appear instantly; failures show an inline, recoverable message.

**Contrast (stage O5).** Text greys are chosen to keep 4.5:1 on hovered, selected and sidebar backgrounds, not only on the page. Status colours come from `--success`, `--warning`, `--danger` and `--info`; do not use Tailwind's palette (`text-red-500` and similar) for text, because it has no dark value and fails on light surfaces.

## Motion

- Durations: 100 ms (hover/fade), 150 ms (popovers, menus), 200 ms (panels). Easing `cubic-bezier(0.2, 0, 0, 1)`.
- No decorative or scroll-triggered animation in the app. Motion answers an action (open, expand, confirm).
- Respect `prefers-reduced-motion`: replace transitions with instant state changes.

## Iconography

- Lucide icons at 16 px (UI) and 20 px (large), stroke 1.5–1.75, `currentColor`.
- Page icons: emoji or custom upload. Provide our own small icon pack for object types (paper, book, thesis, dataset, canvas, database).
- No illustration in-app except empty states, drawn in our own simple style with `--text-tertiary` and one accent.

## Accessibility floor

- 4.5:1 for text, 3:1 for UI boundaries and icons.
- Visible focus ring: 2 px `--focus-ring` with 2 px offset on every interactive element.
- All menus, dialogs, and popovers follow WAI-ARIA patterns (Radix handles most).
- Screen-reader labels on icon-only buttons; live regions for toasts.
- Minimum hit target 28 px in dense UI, 40 px on touch-capable layouts.
- Never rely on color alone (add icon or text for status, e.g. verification flags).

## Copy rules

- Sentence case everywhere. Plain verbs. No exclamation marks in UI.
- Buttons say what happens: "Save changes", "Add to library", "Export as BibTeX".
- Errors say what happened and what to do next. They don't apologize.
- Empty states are invitations: one sentence + one action.
- Use the same word for the same thing: "library", "item", "highlight", "card", "canvas", "page".

## Quality bar for every screen

Responsive down to 900 px window width (desktop app minimum), dark mode parity, keyboard-complete, no layout shift on load, skeletons instead of spinners for content, and a designed empty state.
