// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  type AlignMode,
  type ArrangeMode,
  CANVAS_COLORS,
  type CanvasColor,
  type DistributeAxis,
  type ZOrderCommand,
} from '@notebarn/core';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@notebarn/ui';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  ArrowDownToLine,
  ArrowUpToLine,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  ExternalLink,
  Frame,
  Group,
  ImagePlus,
  Lasso,
  Layers,
  LayoutList,
  Lock,
  LockOpen,
  MousePointer2,
  Network,
  Palette,
  Pencil,
  Redo2,
  Spline,
  Square,
  StickyNote,
  Table2,
  Trash2,
  Type,
  Undo2,
  Ungroup,
} from 'lucide-react';
import type * as React from 'react';
import { t } from '../../lib/i18n';

export type Tool =
  | 'select'
  | 'lasso'
  | 'card'
  | 'sticky'
  | 'text'
  | 'shape'
  | 'section'
  | 'connector';

export const SHAPES = ['rectangle', 'rounded', 'ellipse', 'diamond'] as const;
export type ShapeKind = (typeof SHAPES)[number];

/** The look of every small button on the canvas: 28 px at least, visible 2 px focus ring. */
export const BUTTON =
  'inline-flex h-7 min-w-7 items-center justify-center gap-1 rounded px-1.5 text-xs text-text-secondary hover:bg-[var(--bg-hover)] hover:text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] aria-pressed:bg-[var(--bg-selected)] aria-pressed:text-accent disabled:opacity-50';

const ICON = 'h-4 w-4';

interface ToolDef {
  tool: Tool;
  key: string;
  shortcut: string;
  icon: React.ReactNode;
}

const TOOLS: ToolDef[] = [
  {
    tool: 'select',
    key: 'canvas.tool.select',
    shortcut: 'V',
    icon: <MousePointer2 className={ICON} aria-hidden="true" />,
  },
  {
    tool: 'lasso',
    key: 'canvas.tool.lasso',
    shortcut: 'L',
    icon: <Lasso className={ICON} aria-hidden="true" />,
  },
  {
    tool: 'card',
    key: 'canvas.tool.card',
    shortcut: 'N',
    icon: <Square className={ICON} aria-hidden="true" />,
  },
  {
    tool: 'sticky',
    key: 'canvas.tool.sticky',
    shortcut: 'S',
    icon: <StickyNote className={ICON} aria-hidden="true" />,
  },
  {
    tool: 'text',
    key: 'canvas.tool.text',
    shortcut: 'T',
    icon: <Type className={ICON} aria-hidden="true" />,
  },
];

interface ToolsProps {
  tool: Tool;
  shape: ShapeKind;
  canUndo: boolean;
  canRedo: boolean;
  onTool: (tool: Tool, shape?: ShapeKind) => void;
  onImage: () => void;
  onUndo: () => void;
  onRedo: () => void;
}

/** The creation and selection tools. Every one has a shortcut and a command palette entry. */
export function CanvasTools({
  tool,
  shape,
  canUndo,
  canRedo,
  onTool,
  onImage,
  onUndo,
  onRedo,
}: ToolsProps) {
  const label = (key: string, shortcut: string) =>
    `${t(key as Parameters<typeof t>[0])} (${shortcut})`;
  return (
    <div
      role="toolbar"
      aria-label={t('canvas.tools')}
      data-chrome
      data-testid="canvas-tools"
      className="absolute left-1/2 top-3 z-20 flex -translate-x-1/2 items-center gap-0.5 rounded-md border border-border bg-[var(--bg-elevated)] p-0.5 shadow-sm"
    >
      {TOOLS.map((def) => (
        <button
          key={def.tool}
          type="button"
          className={BUTTON}
          aria-label={label(def.key, def.shortcut)}
          aria-pressed={tool === def.tool}
          data-testid={`canvas-tool-${def.tool}`}
          data-tour={def.tool === 'card' ? 'canvas-card-tool' : undefined}
          onClick={() => onTool(def.tool)}
        >
          {def.icon}
        </button>
      ))}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className={BUTTON}
            aria-label={label('canvas.tool.shape', 'R')}
            aria-pressed={tool === 'shape'}
            data-testid="canvas-tool-shape"
          >
            <Square className={`${ICON} rotate-12`} aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" data-testid="canvas-shape-menu">
          <DropdownMenuLabel>{t('canvas.tool.shape')}</DropdownMenuLabel>
          {SHAPES.map((s) => (
            <DropdownMenuItem
              key={s}
              data-testid={`canvas-shape-${s}`}
              onSelect={() => onTool('shape', s)}
            >
              {t(`canvas.shape.${s}` as Parameters<typeof t>[0])}
              {s === shape ? ` ${t('canvas.shape_current')}` : ''}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <button
        type="button"
        className={BUTTON}
        aria-label={label('canvas.tool.section', 'E')}
        aria-pressed={tool === 'section'}
        data-testid="canvas-tool-section"
        onClick={() => onTool('section')}
      >
        <Frame className={ICON} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={BUTTON}
        aria-label={label('canvas.tool.image', 'I')}
        data-testid="canvas-tool-image"
        onClick={onImage}
      >
        <ImagePlus className={ICON} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={BUTTON}
        aria-label={label('canvas.tool.connector', 'C')}
        aria-pressed={tool === 'connector'}
        data-testid="canvas-tool-connector"
        data-tour="canvas-connector-tool"
        onClick={() => onTool('connector')}
      >
        <Spline className={ICON} aria-hidden="true" />
      </button>
      <span className="mx-0.5 h-5 w-px bg-border" aria-hidden="true" />
      <button
        type="button"
        className={BUTTON}
        aria-label={t('canvasTools.ctrl_z', { value: t('action.undo') })}
        disabled={!canUndo}
        data-testid="canvas-undo"
        onClick={onUndo}
      >
        <Undo2 className={ICON} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={BUTTON}
        aria-label={t('canvasTools.ctrl_shift_z', { value: t('action.redo') })}
        disabled={!canRedo}
        data-testid="canvas-redo"
        onClick={onRedo}
      >
        <Redo2 className={ICON} aria-hidden="true" />
      </button>
    </div>
  );
}

interface SelectionBarProps {
  count: number;
  /** An item whose text can be edited or whose source can be opened, with the label to show. */
  primary: { kind: 'edit' | 'open'; onRun: () => void } | null;
  anyLocked: boolean;
  allLocked: boolean;
  anyGrouped: boolean;
  onDuplicate: () => void;
  onGroup: () => void;
  onUngroup: () => void;
  onLock: (locked: boolean) => void;
  onDelete: () => void;
  onOrder: (command: ZOrderCommand) => void;
  onAlign: (mode: AlignMode) => void;
  onDistribute: (axis: DistributeAxis) => void;
  /** Set when the one selected item is a section. */
  section?: {
    collapsed: boolean;
    color: CanvasColor | null;
    onToggleCollapse: () => void;
    onRename: () => void;
    onColour: (color: CanvasColor | null) => void;
  };
  /** A section (or a card in one) is selected, so its cards can be arranged. */
  canArrange?: boolean;
  onArrange?: (mode: ArrangeMode) => void;
  /** Open the selection as a table, or as a graph, in its own tab. */
  onOpenTable?: () => void;
  onOpenGraph?: () => void;
}

const ARRANGE_MODES: ArrangeMode[] = ['grid', 'list', 'row', 'mindmap'];

const ALIGN_ITEMS: { mode: AlignMode; icon: React.ReactNode }[] = [
  { mode: 'left', icon: <AlignStartVertical className={ICON} aria-hidden="true" /> },
  { mode: 'centre', icon: <AlignCenterVertical className={ICON} aria-hidden="true" /> },
  { mode: 'right', icon: <AlignEndVertical className={ICON} aria-hidden="true" /> },
  { mode: 'top', icon: <AlignStartHorizontal className={ICON} aria-hidden="true" /> },
  { mode: 'middle', icon: <AlignCenterHorizontal className={ICON} aria-hidden="true" /> },
  { mode: 'bottom', icon: <AlignEndHorizontal className={ICON} aria-hidden="true" /> },
];

/** What can be done to the selection: duplicate, group, lock, delete, order, align, distribute. */
export function SelectionBar({
  count,
  primary,
  anyLocked,
  allLocked,
  anyGrouped,
  onDuplicate,
  onGroup,
  onUngroup,
  onLock,
  onDelete,
  onOrder,
  onAlign,
  onDistribute,
  section,
  canArrange = false,
  onArrange,
  onOpenTable,
  onOpenGraph,
}: SelectionBarProps) {
  return (
    <div
      role="toolbar"
      aria-label={t('canvas.selection_actions')}
      className="flex items-center gap-0.5 rounded-md border border-border bg-[var(--bg-elevated)] p-0.5 shadow-sm"
    >
      {primary ? (
        <button
          type="button"
          className={`${BUTTON} px-2`}
          onClick={primary.onRun}
          data-testid={primary.kind === 'edit' ? 'canvas-edit' : 'canvas-open'}
        >
          {primary.kind === 'edit' ? (
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {primary.kind === 'edit' ? t('canvas.edit_card') : t('canvas.open_item')}
        </button>
      ) : null}
      {section ? (
        <>
          <button
            type="button"
            className={BUTTON}
            aria-label={t('canvasTools.enter', { value: t('canvas.section.rename') })}
            data-testid="canvas-section-rename"
            onClick={section.onRename}
          >
            <Pencil className={ICON} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={BUTTON}
            aria-label={t('canvasTools.shift_e', {
              value: t(section.collapsed ? 'canvas.section.expand' : 'canvas.section.collapse'),
            })}
            aria-pressed={section.collapsed}
            data-testid="canvas-section-collapse"
            onClick={section.onToggleCollapse}
          >
            {section.collapsed ? (
              <ChevronsUpDown className={ICON} aria-hidden="true" />
            ) : (
              <ChevronsDownUp className={ICON} aria-hidden="true" />
            )}
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className={BUTTON}
                aria-label={t('canvas.section.colour')}
                data-testid="canvas-section-colour"
              >
                <Palette className={ICON} aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" data-testid="canvas-colour-menu">
              <DropdownMenuLabel>{t('canvas.section.colour')}</DropdownMenuLabel>
              <DropdownMenuItem
                data-testid="canvas-colour-none"
                onSelect={() => section.onColour(null)}
              >
                {t('canvas.section.colour_none')}
                {section.color === null ? ` ${t('canvas.current_choice')}` : ''}
              </DropdownMenuItem>
              {CANVAS_COLORS.map((c) => (
                <DropdownMenuItem
                  key={c}
                  data-testid={`canvas-colour-${c}`}
                  onSelect={() => section.onColour(c)}
                >
                  <span
                    aria-hidden="true"
                    className="mr-2 inline-block h-3.5 w-3.5 rounded-sm border border-border"
                    style={{ background: `var(--hl-${c}-bg)` }}
                  />
                  {t(`canvas.colour.${c}` as Parameters<typeof t>[0])}
                  {section.color === c ? ` ${t('canvas.current_choice')}` : ''}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      ) : null}
      <button
        type="button"
        className={BUTTON}
        aria-label={t('canvasTools.ctrl_d', { value: t('canvas.duplicate_items') })}
        data-testid="canvas-duplicate"
        onClick={onDuplicate}
      >
        <Copy className={ICON} aria-hidden="true" />
      </button>
      {anyGrouped ? (
        <button
          type="button"
          className={BUTTON}
          aria-label={t('canvasTools.ctrl_shift_g', { value: t('canvas.ungroup') })}
          data-testid="canvas-ungroup"
          onClick={onUngroup}
        >
          <Ungroup className={ICON} aria-hidden="true" />
        </button>
      ) : (
        <button
          type="button"
          className={BUTTON}
          aria-label={t('canvasTools.ctrl_g', { value: t('canvas.group') })}
          disabled={count < 2}
          data-testid="canvas-group"
          onClick={onGroup}
        >
          <Group className={ICON} aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        className={BUTTON}
        aria-label={t('canvasTools.ctrl_shift_l', {
          value: allLocked ? t('canvas.unlock') : t('canvas.lock'),
        })}
        aria-pressed={allLocked}
        data-testid="canvas-lock"
        onClick={() => onLock(!allLocked && !anyLocked ? true : !allLocked)}
      >
        {allLocked ? (
          <LockOpen className={ICON} aria-hidden="true" />
        ) : (
          <Lock className={ICON} aria-hidden="true" />
        )}
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className={BUTTON}
            aria-label={t('canvas.arrange')}
            data-testid="canvas-arrange"
          >
            <Layers className={ICON} aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" data-testid="canvas-arrange-menu">
          <DropdownMenuLabel>{t('canvas.order')}</DropdownMenuLabel>
          <DropdownMenuItem data-testid="canvas-order-front" onSelect={() => onOrder('front')}>
            <ArrowUpToLine className="mr-2 h-4 w-4" aria-hidden="true" />
            {t('canvas.order.front_label')}
          </DropdownMenuItem>
          <DropdownMenuItem data-testid="canvas-order-forward" onSelect={() => onOrder('forward')}>
            {t('canvas.order.forward_label')}
          </DropdownMenuItem>
          <DropdownMenuItem
            data-testid="canvas-order-backward"
            onSelect={() => onOrder('backward')}
          >
            {t('canvas.order.backward_label')}
          </DropdownMenuItem>
          <DropdownMenuItem data-testid="canvas-order-back" onSelect={() => onOrder('back')}>
            <ArrowDownToLine className="mr-2 h-4 w-4" aria-hidden="true" />
            {t('canvas.order.back_label')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuLabel>{t('canvas.align_label')}</DropdownMenuLabel>
          {ALIGN_ITEMS.map(({ mode, icon }) => (
            <DropdownMenuItem
              key={mode}
              disabled={count < 2}
              data-testid={`canvas-align-${mode}`}
              onSelect={() => onAlign(mode)}
            >
              <span className="mr-2">{icon}</span>
              {t(`canvas.align.${mode}` as Parameters<typeof t>[0])}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            disabled={count < 3}
            data-testid="canvas-distribute-horizontal"
            onSelect={() => onDistribute('horizontal')}
          >
            <AlignHorizontalSpaceAround className="mr-2 h-4 w-4" aria-hidden="true" />
            {t('canvas.distribute.horizontal')}
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={count < 3}
            data-testid="canvas-distribute-vertical"
            onSelect={() => onDistribute('vertical')}
          >
            <AlignVerticalSpaceAround className="mr-2 h-4 w-4" aria-hidden="true" />
            {t('canvas.distribute.vertical')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {onArrange && canArrange ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className={BUTTON}
              aria-label={t('canvas.arrange_section')}
              data-testid="canvas-arrange-section"
            >
              <LayoutList className={ICON} aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" data-testid="canvas-arrange-section-menu">
            <DropdownMenuLabel>{t('canvas.arrange_section')}</DropdownMenuLabel>
            {ARRANGE_MODES.map((mode) => (
              <DropdownMenuItem
                key={mode}
                data-testid={`canvas-arrange-${mode}`}
                onSelect={() => onArrange(mode)}
              >
                {t(`canvas.arrange_mode.${mode}` as Parameters<typeof t>[0])}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {onOpenTable ? (
        <button
          type="button"
          className={BUTTON}
          aria-label={t('canvas.open_as_table')}
          data-testid="canvas-open-table"
          onClick={onOpenTable}
        >
          <Table2 className={ICON} aria-hidden="true" />
        </button>
      ) : null}
      {onOpenGraph ? (
        <button
          type="button"
          className={BUTTON}
          aria-label={t('canvas.open_as_graph')}
          data-testid="canvas-open-graph"
          onClick={onOpenGraph}
        >
          <Network className={ICON} aria-hidden="true" />
        </button>
      ) : null}
      <button
        type="button"
        className={BUTTON}
        aria-label={t('canvasTools.delete', { value: t('canvas.delete_items') })}
        data-testid="canvas-delete"
        onClick={onDelete}
      >
        <Trash2 className={ICON} aria-hidden="true" />
      </button>
    </div>
  );
}
