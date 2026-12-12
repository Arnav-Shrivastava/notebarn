// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { type Canvas, FractionalIndex } from '@notebarn/core';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
  LayoutGrid,
  SidebarItem,
} from '@notebarn/ui';
import { ArrowDown, ArrowUp, Copy, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
import * as React from 'react';
import { useCanvasDirectory } from '../../lib/canvasDirectory';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';

interface CanvasListProps {
  activeCanvasId: string | null;
  onOpenCanvas: (canvas: Canvas) => void;
  onCreateCanvas: () => void;
  onDeleteCanvas: (canvas: Canvas) => void;
  onError: (message: string) => void;
}

function canvasIcon(canvas: Canvas): React.ReactNode {
  return canvas.icon ? (
    <span className="text-xs">{canvas.icon}</span>
  ) : (
    <LayoutGrid className="h-3.5 w-3.5 text-text-tertiary" aria-hidden="true" />
  );
}

function CanvasRow({
  canvas,
  index,
  all,
  active,
  onOpen,
  onDelete,
  onError,
}: {
  canvas: Canvas;
  index: number;
  all: Canvas[];
  active: boolean;
  onOpen: () => void;
  onDelete: () => void;
  onError: (message: string) => void;
}) {
  const [renaming, setRenaming] = React.useState(false);
  const [name, setName] = React.useState(canvas.name);
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => setName(canvas.name), [canvas.name]);
  React.useEffect(() => {
    if (renaming) inputRef.current?.select();
  }, [renaming]);

  const commit = () => {
    setRenaming(false);
    const trimmed = name.trim();
    if (!trimmed || trimmed === canvas.name) {
      setName(canvas.name);
      return;
    }
    ipc.updateCanvas(canvas.id, { name: trimmed }).catch((e: unknown) => {
      setName(canvas.name);
      onError(e instanceof Error ? e.message : t('canvasList.the_canvas_could_not_be_renamed'));
    });
  };

  /** Moves the canvas one place up or down by giving it a key between its new neighbours. */
  const move = (direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= all.length) return;
    const before = direction === -1 ? all[target - 1] : all[target];
    const after = direction === -1 ? all[target] : all[target + 1];
    const orderKey = FractionalIndex.midpoint(before?.orderKey ?? null, after?.orderKey ?? null);
    ipc.updateCanvas(canvas.id, { orderKey }).catch(() => {
      onError(t('canvasList.the_canvas_could_not_be_moved'));
    });
  };

  return (
    <SidebarItem
      data-testid="canvas-item"
      icon={canvasIcon(canvas)}
      active={active}
      onClick={() => {
        if (!renaming) onOpen();
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        setRenaming(true);
      }}
      label={
        renaming ? (
          <input
            ref={inputRef}
            aria-label={t('canvas.name_label')}
            className="w-full rounded border border-accent bg-page px-1 py-0.5 text-xs text-text-primary focus:outline-none"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={commit}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              // Typing a name must not open the row or trigger the tree's keys.
              if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
              if (e.key === 'Enter') commit();
              if (e.key === 'Escape') {
                setName(canvas.name);
                setRenaming(false);
              }
            }}
          />
        ) : (
          canvas.name || t('canvas.untitled')
        )
      }
      actions={
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton
              icon={<MoreHorizontal className="h-3 w-3" />}
              aria-label={`${t('sidebar.canvas_actions')}: ${canvas.name}`}
              size="sm"
              variant="ghost"
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                // Enter and Space open this menu, not the canvas row around it.
                if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
              }}
            />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-48" onClick={(e) => e.stopPropagation()}>
            <DropdownMenuItem onSelect={() => setRenaming(true)} className="flex gap-2">
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              {t('canvas.rename')}
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => {
                ipc.duplicateCanvas(canvas.id).catch(() => {
                  onError(t('canvasList.the_canvas_could_not_be_duplicated'));
                });
              }}
              className="flex gap-2"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              {t('canvas.duplicate')}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={index === 0}
              onSelect={() => move(-1)}
              className="flex gap-2"
            >
              <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
              {t('canvas.move_up')}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={index === all.length - 1}
              onSelect={() => move(1)}
              className="flex gap-2"
            >
              <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
              {t('canvas.move_down')}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onDelete} className="flex gap-2 text-danger">
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              {t('canvas.delete')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      }
    />
  );
}

/** The "Canvases" section of the sidebar: open, create, rename, duplicate, reorder, delete. */
export function CanvasList({
  activeCanvasId,
  onOpenCanvas,
  onCreateCanvas,
  onDeleteCanvas,
  onError,
}: CanvasListProps) {
  const canvases = useCanvasDirectory();
  return (
    <div className="px-2 py-1" data-testid="sidebar-canvases">
      <div className="flex items-center justify-between px-2 pb-0.5 text-[11px] font-medium uppercase tracking-wide text-text-tertiary">
        <span>{t('sidebar.canvases')}</span>
        <button
          type="button"
          aria-label={t('sidebar.new_canvas')}
          className="rounded p-0.5 hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          onClick={onCreateCanvas}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
      {canvases.length === 0 ? (
        <p className="px-2 py-1 text-xs text-text-tertiary">{t('sidebar.no_canvases')}</p>
      ) : (
        <div role="tree" aria-label={t('sidebar.canvases')}>
          {canvases.map((canvas, index) => (
            <CanvasRow
              key={canvas.id}
              canvas={canvas}
              index={index}
              all={canvases}
              active={canvas.id === activeCanvasId}
              onOpen={() => onOpenCanvas(canvas)}
              onDelete={() => onDeleteCanvas(canvas)}
              onError={onError}
            />
          ))}
        </div>
      )}
    </div>
  );
}
