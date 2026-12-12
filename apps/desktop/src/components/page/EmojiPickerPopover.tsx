// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Button, Popover, PopoverContent, PopoverTrigger } from '@notebarn/ui';
import { Trash2 } from 'lucide-react';
import * as React from 'react';
import { t } from '../../lib/i18n';

interface EmojiPickerPopoverProps {
  currentIcon: string | null;
  onSelectIcon: (emoji: string | null) => void;
  children: React.ReactNode;
}

const COMMON_EMOJIS = [
  '📄',
  '📖',
  '📚',
  '🔬',
  '💡',
  '🧠',
  '✏️',
  '📝',
  '📌',
  '🏷️',
  '🗂️',
  '📊',
  '📈',
  '🧪',
  '🔭',
  '📐',
  '📎',
  '📜',
  '🏛️',
  '🎓',
  '☕',
  '🌿',
  '🌱',
  '⭐',
  '✨',
  '🔥',
  '💻',
  '🔍',
  '⚙️',
  '🎯',
];

export function EmojiPickerPopover({
  currentIcon,
  onSelectIcon,
  children,
}: EmojiPickerPopoverProps) {
  const [isOpen, setIsOpen] = React.useState(false);

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent className="w-64 p-3" align="start">
        <div className="text-xs font-semibold uppercase tracking-wider text-text-tertiary mb-2">
          {t('page.pick_emoji')}
        </div>
        <div className="grid grid-cols-6 gap-1 mb-3">
          {COMMON_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              className="flex h-8 w-8 items-center justify-center rounded text-lg hover:bg-hover transition-colors"
              onClick={() => {
                onSelectIcon(emoji);
                setIsOpen(false);
              }}
            >
              {emoji}
            </button>
          ))}
        </div>
        {currentIcon && (
          <Button
            size="sm"
            variant="ghost"
            className="w-full text-xs text-danger hover:text-danger flex items-center justify-center gap-1.5"
            onClick={() => {
              onSelectIcon(null);
              setIsOpen(false);
            }}
          >
            <Trash2 className="h-3 w-3" />
            <span>{t('page.remove_icon')}</span>
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
