# @notebarn/ui

Design system for NoteBarn, implementing [`docs/03-design-system.md`](../../docs/03-design-system.md).

Quiet, fast, document-first workspace UI with a left sidebar, blocks, properties, and hover-revealed controls. Local-first, self-hosted fonts, 100% offline with zero external network requests.

---

## Features

- **Design tokens:** CSS variables for surfaces, text, lines, status, shadows, 9 block/highlight pairs (WCAG 4.5:1 compliant), 4px spacing grid, radii, and motion.
- **Dark mode:** Automatic system preference (`@media (prefers-color-scheme: dark)`) plus explicit manual override (`[data-theme="light"]` and `[data-theme="dark"]`).
- **Self-hosted fonts:** Inter variable (UI), Source Serif 4 (Long-form), and JetBrains Mono (Code) packaged as `.woff2` files with OFL licenses. No network requests.
- **Tailwind preset:** Exported preset (`@notebarn/ui/tailwind-preset`) mapping tokens to utility classes.
- **Radix UI primitives:** Fully accessible, keyboard-navigable components with 2px visible focus rings.
- **Composed components:** `SidebarItem`, `Breadcrumbs`, `PropertyRow`, `EmptyState`, `CommandPalette` (cmdk), `BrandMark`.
- **Curated Lucide icons:** 16px (UI) and 20px (large) with 1.75 stroke width.
- **Ladle component gallery:** Instant Vite-powered component gallery with light/dark theme switching and keyboard navigation checklist.
- **Automated WCAG testing:** Vitest + Testing Library + `vitest-axe` checks for automated accessibility compliance.

---

## Installation & Setup

In your app (e.g. `apps/desktop`):

### 1. Import CSS Tokens

Import `tokens.css` at your application root:

```ts
import '@notebarn/ui/tokens.css';
```

### 2. Configure Tailwind

In `tailwind.config.ts`:

```ts
import notebarnPreset from '@notebarn/ui/tailwind-preset';

export default {
  presets: [notebarnPreset],
  content: ['./src/**/*.{ts,tsx}', '../../packages/ui/src/**/*.{ts,tsx}'],
};
```

---

## Usage Example

```tsx
import { Button, IconButton, Input, SidebarItem, BrandMark, Search } from '@notebarn/ui';

export function Example() {
  return (
    <div className="p-4 bg-[var(--bg-page)] text-[var(--text-primary)]">
      <div className="flex items-center gap-2 mb-4">
        <BrandMark size={24} />
        <span className="font-semibold tracking-tight">NoteBarn</span>
      </div>

      <SidebarItem
        level={0}
        label="Attention Is All You Need"
        active
        actions={
          <IconButton
            size="sm"
            aria-label="Search within paper"
            icon={<Search className="h-3.5 w-3.5" />}
          />
        }
      />

      <Button variant="primary" className="mt-4">
        Save changes
      </Button>
    </div>
  );
}
```

---

## Component Gallery (Ladle)

To start the interactive component gallery:

```bash
pnpm --filter @notebarn/ui gallery
```

To build static gallery assets:

```bash
pnpm --filter @notebarn/ui gallery:build
```

The gallery includes stories for every component in both light and dark themes, plus an interactive keyboard navigation and accessibility checklist.

---

## Adding a Component Guide

When contributing a new component to `@notebarn/ui`, follow these quality requirements:

### 1. Tokens Only (No Raw Hex)

Always reference CSS variables or Tailwind token classes:

- Backgrounds: `var(--bg-page)`, `var(--bg-elevated)`, `var(--bg-hover)`, `var(--bg-selected)`
- Text: `var(--text-primary)`, `var(--text-secondary)`, `var(--text-tertiary)`
- Borders: `var(--border)`, `var(--border-strong)`
- Brand/Focus: `var(--accent)`, `var(--focus-ring)`
- Block colors: `var(--hl-<color>-bg)`, `var(--hl-<color>-text)`

### 2. Accessibility Floor

- **Focus ring:** Every interactive element must have `focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-offset-2`.
- **Icon buttons:** Must mandate an `aria-label` prop for screen readers.
- **Roles:** Use proper WAI-ARIA roles (`treeitem`, `dialog`, `separator`, `switch`, etc.).
- **Reduced motion:** Do not use infinite decorative animations. All animations must collapse under `prefers-reduced-motion`.

### 3. Automated Axe Verification

Add unit tests with `vitest-axe` under `src/components/<name>.test.tsx`:

```tsx
import { render } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { MyComponent } from './my-component';

it('passes automated axe audit', async () => {
  const { container } = render(<MyComponent />);
  const results = await axe(container);
  expect(results).toHaveNoViolations();
});
```

### 4. Gallery Story

Add a story in `src/stories/<name>.stories.tsx` demonstrating all variants, sizes, and states in light and dark mode.

### 5. Re-export in `src/index.ts`

Export the component and its prop types from `src/index.ts`.
