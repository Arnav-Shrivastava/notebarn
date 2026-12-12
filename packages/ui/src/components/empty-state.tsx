// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type * as React from 'react';
import { cn } from '../lib/cn';

export interface EmptyStateProps extends React.HTMLAttributes<HTMLDivElement> {
  icon?: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
  ...props
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center p-8 max-w-sm mx-auto',
        className,
      )}
      {...props}
    >
      {icon && (
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--bg-hover)] text-[var(--accent)]">
          {icon}
        </div>
      )}
      <h3 className="text-[15px] font-medium text-[var(--text-primary)] mb-1">{title}</h3>
      <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed mb-4">{description}</p>
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}

EmptyState.displayName = 'EmptyState';
