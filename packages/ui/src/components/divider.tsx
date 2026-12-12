// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import * as React from 'react';
import { cn } from '../lib/cn';

export interface DividerProps extends React.HTMLAttributes<HTMLHRElement> {
  orientation?: 'horizontal' | 'vertical';
}

export const Divider = React.forwardRef<HTMLHRElement, DividerProps>(
  ({ className, orientation = 'horizontal', ...props }, ref) => {
    return (
      <hr
        ref={ref}
        aria-orientation={orientation}
        className={cn(
          'shrink-0 border-0 bg-[var(--border)]',
          orientation === 'horizontal' ? 'h-px w-full my-1' : 'h-full w-px mx-1',
          className,
        )}
        {...props}
      />
    );
  },
);

Divider.displayName = 'Divider';
