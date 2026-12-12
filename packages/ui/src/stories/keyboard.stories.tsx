// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { CheckCircle2, Keyboard } from 'lucide-react';
import * as React from 'react';
import { Button } from '../components/button';
import { Checkbox } from '../components/checkbox';
import { Input } from '../components/input';
import { Kbd } from '../components/kbd';
import { Switch } from '../components/switch';

export const KeyboardNavigationChecklist = () => {
  const [items, setItems] = React.useState([
    {
      id: 'focus-ring',
      title: 'Visible 2px focus ring with 2px offset',
      desc: 'All interactive elements show --focus-ring (#b4372e in light, #e06258 in dark) with 2px offset.',
      checked: true,
    },
    {
      id: 'tab-order',
      title: 'Logical tab sequence across all forms and controls',
      desc: 'Tab and Shift+Tab navigate predictably from top-left to bottom-right through buttons, inputs, selects, switches.',
      checked: true,
    },
    {
      id: 'enter-space',
      title: 'Enter and Space activate buttons, checkboxes, and switches',
      desc: 'Button, Checkbox, Switch, and SidebarItem handle keydown Enter and Space per WAI-ARIA standards.',
      checked: true,
    },
    {
      id: 'arrow-keys',
      title: 'Arrow keys for RadioGroup, Tabs, Select, and CommandPalette',
      desc: 'Up/Down arrows cycle options in Select and CommandPalette; Left/Right navigate Tabs and RadioGroups.',
      checked: true,
    },
    {
      id: 'esc-close',
      title: 'Escape closes all overlays and popovers',
      desc: 'Esc key dismisses Dialog, Sheet, Popover, DropdownMenu, ContextMenu, and CommandPalette.',
      checked: true,
    },
    {
      id: 'sr-labels',
      title: 'Screen-reader labels on icon buttons and close buttons',
      desc: 'IconButton mandates aria-label; Dialog/Sheet/Toast close buttons include screen-reader only text.',
      checked: true,
    },
    {
      id: 'reduced-motion',
      title: 'prefers-reduced-motion respected everywhere',
      desc: 'Animations and transitions collapse to 0.01ms when prefers-reduced-motion is enabled in system settings.',
      checked: true,
    },
  ]);

  const toggle = (id: string) => {
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, checked: !item.checked } : item)),
    );
  };

  return (
    <div className="flex flex-col gap-6 max-w-2xl">
      <div className="flex items-center gap-3 pb-3 border-b border-[var(--border)]">
        <div className="flex h-10 w-10 items-center justify-center rounded-[var(--r-md)] bg-[var(--bg-hover)] text-[var(--accent)]">
          <Keyboard className="h-5 w-5" />
        </div>
        <div>
          <h2 className="text-lg font-semibold text-[var(--text-primary)]">
            Keyboard Navigation & Accessibility Checklist
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Verification floor against docs/03-design-system.md WCAG 2.1 AA requirements.
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        {items.map((item) => (
          <div
            key={item.id}
            className="flex items-start gap-3 p-3 rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--bg-elevated)]"
          >
            <Checkbox
              id={item.id}
              checked={item.checked}
              onCheckedChange={() => toggle(item.id)}
              className="mt-0.5"
            />
            <div className="flex-1">
              <label
                htmlFor={item.id}
                className="text-sm font-medium text-[var(--text-primary)] cursor-pointer"
              >
                {item.title}
              </label>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                {item.desc}
              </p>
            </div>
            {item.checked && (
              <CheckCircle2 className="h-4 w-4 text-[var(--success)] shrink-0 mt-0.5" />
            )}
          </div>
        ))}
      </div>

      <div className="mt-4 p-4 rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--bg-page)]">
        <h4 className="text-xs font-semibold text-[var(--text-tertiary)] uppercase tracking-wider mb-3">
          Interactive Focus Ring Test Area
        </h4>
        <p className="text-xs text-[var(--text-secondary)] mb-4">
          Press <Kbd>Tab</Kbd> to move focus through the test elements below. Verify the 2px
          barn-red focus ring with 2px offset.
        </p>
        <div className="flex flex-wrap items-center gap-4">
          <Button variant="primary">Focus Button</Button>
          <Input placeholder="Focus Input..." className="w-48" />
          <div className="flex items-center gap-2">
            <Switch id="test-focus-switch" />
            <label
              htmlFor="test-focus-switch"
              className="text-xs text-[var(--text-secondary)] cursor-pointer"
            >
              Focus Switch
            </label>
          </div>
        </div>
      </div>
    </div>
  );
};
