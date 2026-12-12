// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import * as React from 'react';
import { cn } from '../lib/cn';

export interface BrandMarkProps extends React.SVGProps<SVGSVGElement> {
  size?: number | string;
}

/**
 * NoteBarn brand mark:
 * A simple barn silhouette formed from a page with a folded corner.
 * Works at 16px and in one color (currentColor or accent).
 */
export const BrandMark = React.forwardRef<SVGSVGElement, BrandMarkProps>(
  ({ size = 20, className, ...props }, ref) => {
    return (
      <svg
        ref={ref}
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={cn('shrink-0 text-[var(--accent)]', className)}
        {...props}
      >
        <path d="M4 20.5V10.5L7.5 6L12 3.5L16 6L20 10.5V20.5H4Z" />
        <path d="M16 6V10.5H20" />
        <path d="M9.5 20.5V15C9.5 13.6 10.6 12.5 12 12.5C13.4 12.5 14.5 13.6 14.5 15V20.5" />
      </svg>
    );
  },
);

BrandMark.displayName = 'BrandMark';
export const BarnMark = BrandMark;
