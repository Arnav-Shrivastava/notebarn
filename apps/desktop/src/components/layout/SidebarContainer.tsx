// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { cn } from '@notebarn/ui';
import * as React from 'react';
import { t } from '../../lib/i18n';

interface SidebarContainerProps {
  width: number;
  isCollapsed: boolean;
  onWidthChange: (width: number) => void;
  children: React.ReactNode;
}

const MIN_WIDTH = 200;
const MAX_WIDTH = 420;

export function SidebarContainer({
  width,
  isCollapsed,
  onWidthChange,
  children,
}: SidebarContainerProps) {
  const [isResizing, setIsResizing] = React.useState(false);
  const startXRef = React.useRef(0);
  const startWidthRef = React.useRef(width);

  const startResizing = React.useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      setIsResizing(true);
      startXRef.current = e.clientX;
      startWidthRef.current = width;

      const handleMouseMove = (moveEvent: MouseEvent) => {
        const delta = moveEvent.clientX - startXRef.current;
        const newWidth = Math.min(Math.max(startWidthRef.current + delta, MIN_WIDTH), MAX_WIDTH);
        onWidthChange(newWidth);
      };

      const handleMouseUp = () => {
        setIsResizing(false);
        window.removeEventListener('mousemove', handleMouseMove);
        window.removeEventListener('mouseup', handleMouseUp);
      };

      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    },
    [width, onWidthChange],
  );

  return (
    <aside
      className={cn(
        'relative flex h-full flex-col bg-sidebar border-r border-border select-none shrink-0 transition-[width] duration-200 ease-in-out',
        isCollapsed ? 'w-0 border-r-0 overflow-hidden' : '',
        isResizing ? 'transition-none pointer-events-none select-none' : '',
      )}
      style={{ width: isCollapsed ? 0 : `${width}px` }}
      aria-label={t('sidebarContainer.sidebar_navigation')}
    >
      <div
        className="flex h-full w-full flex-col overflow-hidden"
        style={{ minWidth: `${MIN_WIDTH}px` }}
      >
        {children}
      </div>

      {/* Resize Handle */}
      {!isCollapsed && (
        <div
          aria-hidden="true"
          onMouseDown={startResizing}
          className={cn(
            'absolute top-0 right-0 z-20 h-full w-1.5 cursor-col-resize transition-colors hover:bg-accent/40',
            isResizing ? 'bg-accent/60' : 'bg-transparent',
          )}
          title={t('sidebarContainer.drag_to_resize_sidebar')}
        />
      )}
    </aside>
  );
}
