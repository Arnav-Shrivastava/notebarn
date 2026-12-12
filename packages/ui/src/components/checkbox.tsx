// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import { Check } from 'lucide-react';
import * as React from 'react';
import { cn } from '../lib/cn';

/**
 * A 16 px box inside a 24 px target (WCAG 2.5.8). The negative margin keeps the space it takes in
 * a row at 16 px.
 */
export const Checkbox = React.forwardRef<
  React.ElementRef<typeof CheckboxPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root>
>(({ className, ...props }, ref) => (
  <CheckboxPrimitive.Root
    ref={ref}
    className={cn(
      'group peer -m-1 flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[var(--r-sm)]',
      'disabled:cursor-not-allowed disabled:opacity-50',
      className,
    )}
    {...props}
  >
    <span
      aria-hidden="true"
      className={cn(
        'flex h-4 w-4 items-center justify-center rounded-[var(--r-sm)] border border-[var(--border-control)] bg-[var(--bg-page)] transition-colors duration-fast',
        'group-data-[state=checked]:border-[var(--accent)] group-data-[state=checked]:bg-[var(--accent)]',
      )}
    >
      <CheckboxPrimitive.Indicator className="flex items-center justify-center">
        <Check className="h-3.5 w-3.5 text-[var(--text-on-accent)]" strokeWidth={2.5} />
      </CheckboxPrimitive.Indicator>
    </span>
  </CheckboxPrimitive.Root>
));
Checkbox.displayName = CheckboxPrimitive.Root.displayName;
