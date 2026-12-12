// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Slot } from '@radix-ui/react-slot';
import * as React from 'react';
import { cn } from '../lib/cn';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'secondary', size = 'md', asChild = false, disabled, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';

    const baseStyles =
      'inline-flex items-center justify-center font-medium transition-colors select-none ' +
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-page)] ' +
      'disabled:pointer-events-none disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed';

    const sizeStyles = {
      sm: 'h-7 px-2.5 text-[13px] rounded-[var(--r-sm)] gap-1.5 min-w-[28px]',
      md: 'h-9 px-3.5 text-[14px] rounded-[var(--r-md)] gap-2 min-w-[36px]',
    }[size];

    const variantStyles = {
      primary:
        'bg-[var(--accent)] text-[var(--text-on-accent)] hover:bg-[var(--accent-hover)] active:opacity-90 shadow-sm',
      secondary:
        'bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border)] hover:bg-[var(--bg-hover)] active:bg-[var(--bg-active)] shadow-sm',
      ghost:
        'bg-transparent text-[var(--text-primary)] hover:bg-[var(--bg-hover)] active:bg-[var(--bg-active)]',
      danger:
        'bg-transparent text-[var(--danger)] border border-[var(--border)] hover:bg-[var(--hl-red-bg)] active:opacity-90',
    }[variant];

    return (
      <Comp
        ref={ref}
        className={cn(baseStyles, sizeStyles, variantStyles, className)}
        disabled={disabled}
        {...props}
      />
    );
  },
);

Button.displayName = 'Button';
