// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { GripVertical } from 'lucide-react';
import type * as React from 'react';
import { Group, Panel, Separator } from 'react-resizable-panels';
import { cn } from '../lib/cn';

export interface ResizablePanelGroupProps extends React.ComponentProps<typeof Group> {
  direction?: 'horizontal' | 'vertical';
}

export function ResizablePanelGroup({
  className,
  direction = 'horizontal',
  orientation,
  ...props
}: ResizablePanelGroupProps) {
  return (
    <Group
      orientation={orientation ?? direction}
      className={cn('flex h-full w-full data-[panel-group-direction=vertical]:flex-col', className)}
      {...props}
    />
  );
}
ResizablePanelGroup.displayName = 'ResizablePanelGroup';

export const ResizablePanel = Panel;

export interface ResizableHandleProps extends React.ComponentProps<typeof Separator> {
  withHandle?: boolean;
}

export function ResizableHandle({
  withHandle,
  className,
  children,
  ...props
}: ResizableHandleProps) {
  return (
    <Separator
      className={cn(
        'relative flex w-px items-center justify-center bg-[var(--border)] transition-colors hover:bg-[var(--accent)]',
        'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-offset-1',
        className,
      )}
      {...props}
    >
      {withHandle ? (
        <div className="z-10 flex h-4 w-3 items-center justify-center rounded-xs border border-[var(--border)] bg-[var(--bg-elevated)] shadow-xs">
          <GripVertical className="h-2.5 w-2.5 text-[var(--text-tertiary)]" />
        </div>
      ) : (
        children
      )}
    </Separator>
  );
}
ResizableHandle.displayName = 'ResizableHandle';
