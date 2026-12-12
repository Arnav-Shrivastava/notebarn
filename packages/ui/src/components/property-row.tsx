// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import * as React from 'react';
import { cn } from '../lib/cn';

export interface PropertyRowProps extends React.HTMLAttributes<HTMLDivElement> {
  icon?: React.ReactNode;
  label: React.ReactNode;
  value?: React.ReactNode;
  children?: React.ReactNode;
}

export const PropertyRow = React.forwardRef<HTMLDivElement, PropertyRowProps>(
  ({ className, icon, label, value, children, ...props }, ref) => {
    return (
      <div
        ref={ref}
        className={cn(
          'group flex min-h-[32px] w-full items-center gap-3 py-1 px-1.5 rounded-[var(--r-sm)] text-[13px] transition-colors duration-fast hover:bg-[var(--bg-hover)]',
          className,
        )}
        {...props}
      >
        {/* Left: icon + label */}
        <div className="flex w-36 shrink-0 items-center gap-2 text-[var(--text-secondary)] select-none">
          {icon && (
            <span className="flex h-4 w-4 shrink-0 items-center justify-center opacity-70">
              {icon}
            </span>
          )}
          <span className="truncate">{label}</span>
        </div>

        {/* Right: editable value or display */}
        <div className="flex min-w-0 flex-1 items-center text-[var(--text-primary)]">
          {children ?? value}
        </div>
      </div>
    );
  },
);

PropertyRow.displayName = 'PropertyRow';
