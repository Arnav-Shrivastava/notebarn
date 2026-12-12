// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { X } from 'lucide-react';
import * as React from 'react';
import { cn } from '../lib/cn';

export type BadgeColor =
  | 'default'
  | 'gray'
  | 'brown'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'blue'
  | 'purple'
  | 'pink'
  | 'red';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  color?: BadgeColor;
  size?: 'sm' | 'md';
  onRemove?: () => void;
  removeLabel?: string;
}

export const Badge = React.forwardRef<HTMLSpanElement, BadgeProps>(
  (
    {
      className,
      color = 'default',
      size = 'sm',
      children,
      onRemove,
      removeLabel = 'Remove tag',
      ...props
    },
    ref,
  ) => {
    const colorStyles: Record<BadgeColor, string> = {
      default: 'bg-[var(--bg-hover)] text-[var(--text-secondary)] border-transparent',
      gray: 'bg-[var(--hl-gray-bg)] text-[var(--hl-gray-text)] border-transparent',
      brown: 'bg-[var(--hl-brown-bg)] text-[var(--hl-brown-text)] border-transparent',
      orange: 'bg-[var(--hl-orange-bg)] text-[var(--hl-orange-text)] border-transparent',
      yellow: 'bg-[var(--hl-yellow-bg)] text-[var(--hl-yellow-text)] border-transparent',
      green: 'bg-[var(--hl-green-bg)] text-[var(--hl-green-text)] border-transparent',
      blue: 'bg-[var(--hl-blue-bg)] text-[var(--hl-blue-text)] border-transparent',
      purple: 'bg-[var(--hl-purple-bg)] text-[var(--hl-purple-text)] border-transparent',
      pink: 'bg-[var(--hl-pink-bg)] text-[var(--hl-pink-text)] border-transparent',
      red: 'bg-[var(--hl-red-bg)] text-[var(--hl-red-text)] border-transparent',
    };

    const sizeStyles = {
      sm: 'h-5 px-1.5 text-[12px] rounded-[var(--r-sm)] gap-1',
      md: 'h-6 px-2 text-[13px] rounded-[var(--r-sm)] gap-1.5',
    }[size];

    return (
      <span
        ref={ref}
        className={cn(
          'inline-flex items-center font-medium leading-none select-none border',
          colorStyles[color],
          sizeStyles,
          className,
        )}
        {...props}
      >
        <span>{children}</span>
        {onRemove && (
          <button
            type="button"
            aria-label={removeLabel}
            onClick={(e) => {
              e.stopPropagation();
              onRemove();
            }}
            className="inline-flex items-center justify-center rounded-sm hover:opacity-75 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)] cursor-pointer"
          >
            <X className="h-3 w-3" strokeWidth={2} />
          </button>
        )}
      </span>
    );
  },
);

Badge.displayName = 'Badge';
export const Tag = Badge;
