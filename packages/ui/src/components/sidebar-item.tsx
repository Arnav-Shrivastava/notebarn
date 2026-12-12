// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { ChevronRight } from 'lucide-react';
import * as React from 'react';
import { cn } from '../lib/cn';

export interface SidebarItemProps extends React.HTMLAttributes<HTMLDivElement> {
  level?: number;
  icon?: React.ReactNode;
  label: React.ReactNode;
  active?: boolean;
  expanded?: boolean;
  hasChildren?: boolean;
  onToggleExpand?: (e: React.MouseEvent) => void;
  actions?: React.ReactNode;
  badge?: React.ReactNode;
  onClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
}

export const SidebarItem = React.forwardRef<HTMLDivElement, SidebarItemProps>(
  (
    {
      className,
      level = 0,
      icon,
      label,
      active = false,
      expanded = false,
      hasChildren = false,
      onToggleExpand,
      actions,
      badge,
      onClick,
      ...props
    },
    ref,
  ) => {
    const indentPadding = `${level * 12 + 6}px`;

    return (
      <div
        ref={ref}
        role="treeitem"
        aria-selected={active}
        aria-expanded={hasChildren ? expanded : undefined}
        tabIndex={0}
        onClick={onClick}
        onKeyDown={(e) => {
          // Keys pressed on a button inside the row belong to that button.
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onClick?.(e as unknown as React.MouseEvent<HTMLDivElement>);
          }
        }}
        style={{ paddingLeft: indentPadding }}
        className={cn(
          'group relative flex h-7 min-w-0 cursor-pointer select-none items-center pr-2 rounded-[var(--r-sm)] text-[13px] font-normal transition-colors duration-fast',
          'text-[var(--text-primary)] hover:bg-[var(--bg-hover)] active:bg-[var(--bg-active)]',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-offset-1',
          active && 'bg-[var(--bg-selected)] font-medium text-[var(--accent)]',
          className,
        )}
        {...props}
      >
        {/* Chevron expand/collapse button */}
        <div className="flex h-5 w-5 shrink-0 items-center justify-center">
          {hasChildren ? (
            <button
              type="button"
              aria-label={expanded ? 'Collapse group' : 'Expand group'}
              onClick={(e) => {
                e.stopPropagation();
                onToggleExpand?.(e);
              }}
              className="flex h-4 w-4 items-center justify-center rounded-[var(--r-sm)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-active)] transition-transform duration-fast focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
            >
              <ChevronRight
                className={cn(
                  'h-3.5 w-3.5 transition-transform duration-fast',
                  expanded && 'rotate-90',
                )}
                strokeWidth={1.75}
              />
            </button>
          ) : null}
        </div>

        {/* Item Icon */}
        {icon && (
          <span className="mr-2 flex h-4 w-4 shrink-0 items-center justify-center text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]">
            {icon}
          </span>
        )}

        {/* Title / Label */}
        <span className="min-w-0 flex-1 truncate">{label}</span>

        {/* Optional Badge */}
        {badge && (
          <span className="ml-1.5 shrink-0 text-[11px] text-[var(--text-tertiary)]">{badge}</span>
        )}

        {/* Hover-revealed action buttons */}
        {actions && (
          <span className="ml-1 flex shrink-0 items-center gap-0.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-fast">
            {actions}
          </span>
        )}
      </div>
    );
  },
);

SidebarItem.displayName = 'SidebarItem';
