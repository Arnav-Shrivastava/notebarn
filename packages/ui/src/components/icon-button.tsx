// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import * as React from 'react';
import { cn } from '../lib/cn';
import { Button, type ButtonProps } from './button';

export interface IconButtonProps extends Omit<ButtonProps, 'asChild'> {
  /**
   * Accessible description of the button's action for screen readers. Required.
   */
  'aria-label': string;
  icon?: React.ReactNode;
  children?: React.ReactNode;
}

export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(
  (
    {
      className,
      size = 'sm',
      variant = 'ghost',
      icon,
      children,
      'aria-label': ariaLabel,
      ...props
    },
    ref,
  ) => {
    const sizeStyles = {
      sm: 'h-7 w-7 p-0',
      md: 'h-9 w-9 p-0',
    }[size];

    return (
      <Button
        ref={ref}
        variant={variant}
        size={size}
        aria-label={ariaLabel}
        className={cn(sizeStyles, className)}
        {...props}
      >
        {icon ?? children}
      </Button>
    );
  },
);

IconButton.displayName = 'IconButton';
