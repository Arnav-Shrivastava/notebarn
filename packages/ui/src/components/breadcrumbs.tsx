// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { ChevronRight } from 'lucide-react';
import type * as React from 'react';
import { cn } from '../lib/cn';
import { uiStrings } from '../lib/strings';

export interface BreadcrumbItem {
  label: React.ReactNode;
  href?: string;
  onClick?: () => void;
  icon?: React.ReactNode;
}

export interface BreadcrumbsProps extends React.HTMLAttributes<HTMLElement> {
  items: BreadcrumbItem[];
  separator?: React.ReactNode;
}

export function Breadcrumbs({
  items,
  separator = (
    <ChevronRight className="h-3.5 w-3.5 text-[var(--text-tertiary)]" strokeWidth={1.75} />
  ),
  className,
  ...props
}: BreadcrumbsProps) {
  return (
    <nav
      aria-label={uiStrings.breadcrumb}
      className={cn('flex items-center text-[13px]', className)}
      {...props}
    >
      <ol className="flex items-center space-x-1.5 flex-wrap">
        {items.map((item, index) => {
          const isLast = index === items.length - 1;
          const itemKey = `breadcrumb-${index}`;

          return (
            <li key={itemKey} className="inline-flex items-center space-x-1.5">
              {item.onClick ? (
                <button
                  type="button"
                  onClick={item.onClick}
                  aria-current={isLast ? 'page' : undefined}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-[var(--r-sm)] px-1.5 py-0.5 transition-colors duration-fast',
                    'hover:bg-[var(--bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]',
                    isLast
                      ? 'font-medium text-[var(--text-primary)] cursor-default'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                >
                  {item.icon && <span className="h-3.5 w-3.5 shrink-0">{item.icon}</span>}
                  {item.label}
                </button>
              ) : item.href ? (
                <a
                  href={item.href}
                  aria-current={isLast ? 'page' : undefined}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-[var(--r-sm)] px-1.5 py-0.5 transition-colors duration-fast',
                    'hover:bg-[var(--bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]',
                    isLast
                      ? 'font-medium text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                >
                  {item.icon && <span className="h-3.5 w-3.5 shrink-0">{item.icon}</span>}
                  {item.label}
                </a>
              ) : (
                <span
                  aria-current={isLast ? 'page' : undefined}
                  className={cn(
                    'inline-flex items-center gap-1.5 px-1.5 py-0.5',
                    isLast
                      ? 'font-medium text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)]',
                  )}
                >
                  {item.icon && <span className="h-3.5 w-3.5 shrink-0">{item.icon}</span>}
                  {item.label}
                </span>
              )}
              {!isLast && <span aria-hidden="true">{separator}</span>}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
Breadcrumbs.displayName = 'Breadcrumbs';
