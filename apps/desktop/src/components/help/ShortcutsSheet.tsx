// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@notebarn/ui';
import { t } from '../../lib/i18n';
import {
  formatShortcut,
  type ShortcutCategory,
  type ShortcutDefinition,
} from '../../lib/shortcuts';

interface ShortcutsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  shortcuts: ShortcutDefinition[];
  platform: 'macos' | 'windows' | 'linux';
}

// i18n-ignore-start: these are category ids, shown through help.shortcut_category_*
const ORDER: ShortcutCategory[] = ['General', 'Navigation', 'Pages', 'View'];
// i18n-ignore-end

/** Every keyboard shortcut, from the same list the app listens to, so it cannot go out of date. */
export function ShortcutsSheet({ open, onOpenChange, shortcuts, platform }: ShortcutsSheetProps) {
  const keys = formatShortcut(['Mod', '/'], platform);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[85vh] max-w-lg overflow-y-auto"
        data-testid="shortcuts-sheet"
      >
        <DialogHeader>
          <DialogTitle>{t('help.shortcuts_title')}</DialogTitle>
          <DialogDescription>{t('help.shortcuts_intro', { keys })}</DialogDescription>
        </DialogHeader>
        {ORDER.map((category) => {
          const list = shortcuts.filter((s) => s.category === category);
          if (list.length === 0) return null;
          return (
            <section key={category} className="space-y-1">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                {t(`help.shortcut_category_${category}` as const)}
              </h3>
              <dl className="space-y-1">
                {list.map((shortcut) => (
                  <div
                    key={shortcut.id}
                    className="flex items-center justify-between gap-4 text-sm"
                  >
                    <dt className="text-text-primary">{shortcut.description}</dt>
                    <dd>
                      <kbd className="rounded border border-border bg-sidebar px-1.5 py-0.5 font-mono text-xs text-text-primary">
                        {formatShortcut(shortcut.keys, platform)}
                      </kbd>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          );
        })}
      </DialogContent>
    </Dialog>
  );
}
