// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import * as React from 'react';
import { cn } from '../lib/cn';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  sizeVariant?: 'sm' | 'md';
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = 'text', sizeVariant = 'md', disabled, ...props }, ref) => {
    const sizeStyles = {
      sm: 'h-7 px-2 text-[13px] rounded-[var(--r-sm)]',
      md: 'h-9 px-3 text-[14px] rounded-[var(--r-md)]',
    }[sizeVariant];

    return (
      <input
        type={type}
        ref={ref}
        disabled={disabled}
        className={cn(
          'w-full bg-[var(--bg-page)] text-[var(--text-primary)] border border-[var(--border)]',
          'placeholder:text-[var(--text-tertiary)]',
          'transition-colors duration-fast font-sans',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-page)] focus-visible:border-transparent',
          'disabled:cursor-not-allowed disabled:opacity-50 disabled:bg-[var(--bg-hover)]',
          sizeStyles,
          className,
        )}
        {...props}
      />
    );
  },
);

Input.displayName = 'Input';
