// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import * as React from 'react';
import { cn } from '../lib/cn';

export interface KbdProps extends React.HTMLAttributes<HTMLElement> {}

export const Kbd = React.forwardRef<HTMLElement, KbdProps>(
  ({ className, children, ...props }, ref) => {
    return (
      <kbd
        ref={ref}
        className={cn(
          'inline-flex items-center justify-center font-mono text-[11px] font-medium leading-none select-none',
          'h-5 min-w-[20px] px-1 rounded-[var(--r-sm)]',
          'bg-[var(--bg-hover)] text-[var(--text-secondary)] border border-[var(--border)] shadow-[0_1px_0_var(--border-strong)]',
          className,
        )}
        {...props}
      >
        {children}
      </kbd>
    );
  },
);

Kbd.displayName = 'Kbd';
