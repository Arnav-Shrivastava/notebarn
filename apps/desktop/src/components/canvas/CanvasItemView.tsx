// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  type CanvasItem,
  type CanvasSourceStatus,
  displayRect,
  parseSnapshot,
  parseStyle,
} from '@notebarn/core';
import { LayoutGrid } from '@notebarn/ui';
import {
  AlertTriangle,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Database,
  FileText,
  Image as ImageIcon,
  Lock,
  Trash2,
} from 'lucide-react';
import * as React from 'react';
import { shortLabel } from '../../lib/citationLabel';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { useReference } from '../../lib/referenceStore';
import { loadCanvasImage } from './imageCache';
import { itemBackground, itemTitle } from './presentation';

/** What a chip on a card opens. Stable between renders so the memoised cards do not redraw. */
export interface CardActions {
  /** The PDF at the card's page with its annotation selected. */
  openPdf(item: CanvasItem): void;
  /** The peek panel for a paper. */
  openReference(referenceId: string): void;
  openTrash(): void;
  /** Collapses an open section or opens a collapsed one. */
  toggleCollapse(sectionId: string): void;
  /** Ends editing a section's title: the new text, or `null` to leave it as it was. */
  finishTitle(sectionId: string, title: string | null): void;
}

interface CanvasItemViewProps {
  item: CanvasItem;
  status: CanvasSourceStatus | undefined;
  actions?: CardActions;
  /** Replaces the static preview while the card is being edited. */
  editor?: React.ReactNode;
  /** For a section: how many cards it holds. */
  memberCount?: number;
  /** For a section: its title is being edited in place. */
  titleEditing?: boolean;
}

const BASE = 'absolute overflow-hidden text-text-primary [contain:layout_paint] select-none';

const CHIP =
  'rounded bg-surface/80 px-1.5 py-0.5 font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] hover:bg-[var(--bg-hover)]';

/** The author and year of a paper in the active citation style; opens the paper's panel. */
function ReferenceChip({
  referenceId,
  fallback,
  onOpen,
}: {
  referenceId: string;
  fallback: string | null;
  onOpen?: (referenceId: string) => void;
}) {
  const reference = useReference(referenceId);
  const label = reference.status === 'ready' ? shortLabel(reference.source) : fallback;
  if (!label) return null;
  return (
    <button
      type="button"
      data-card-chip="reference"
      data-testid="chip-reference"
      aria-label={t('canvas.chip_open_reference', { title: label })}
      className={`${CHIP} text-accent`}
      onClick={() => onOpen?.(referenceId)}
    >
      {label}
    </button>
  );
}

/** "p. 14": opens the PDF at that page with the highlight selected. */
function PageChip({ page, onOpen }: { page: number; onOpen?: () => void }) {
  return (
    <button
      type="button"
      data-card-chip="page"
      data-testid="chip-page"
      aria-label={t('canvas.chip_open_page', { page })}
      className={`${CHIP} text-text-secondary`}
      onClick={onOpen}
    >
      {t('canvas.chip_page', { page })}
    </button>
  );
}

/** The amber "Source missing" or "In Trash" badge: icon and words, never colour alone. */
function SourceBadge({
  status,
  onOpenTrash,
}: {
  status: CanvasSourceStatus | undefined;
  onOpenTrash?: () => void;
}) {
  if (status === 'missing') {
    return (
      <span
        data-testid="source-badge"
        data-status="missing"
        title={t('canvas.source_missing_hint')}
        className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-300"
      >
        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
        {t('canvas.source_missing')}
      </span>
    );
  }
  if (status === 'in_trash') {
    return (
      <span
        data-testid="source-badge"
        data-status="in_trash"
        title={t('canvas.source_in_trash_hint')}
        className="inline-flex items-center gap-1 rounded bg-sidebar px-1.5 py-0.5 text-[11px] font-medium text-text-secondary"
      >
        <Trash2 className="h-3 w-3" aria-hidden="true" />
        {t('canvas.source_in_trash')}
        {onOpenTrash ? (
          <button
            type="button"
            data-card-chip="trash"
            data-testid="chip-trash"
            className="ml-1 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
            onClick={onOpenTrash}
          >
            {t('canvas.source_trash_link')}
          </button>
        ) : null}
      </span>
    );
  }
  return null;
}

function Clamp({ text, lines, className }: { text: string; lines: number; className?: string }) {
  return (
    <p
      className={className}
      style={{
        display: '-webkit-box',
        WebkitLineClamp: lines,
        WebkitBoxOrient: 'vertical',
        overflow: 'hidden',
      }}
    >
      {text}
    </p>
  );
}

function ImageBody({ item }: { item: CanvasItem }) {
  const [url, setUrl] = React.useState<string | null | undefined>(undefined);
  React.useEffect(() => {
    let cancelled = false;
    if (!item.sourceId) {
      setUrl(null);
      return;
    }
    loadCanvasImage(item.sourceId).then((u) => {
      if (!cancelled) setUrl(u);
    });
    return () => {
      cancelled = true;
    };
  }, [item.sourceId]);
  const alt = (item.textPreview ?? '').trim() || t('canvas.type.image');
  if (url) {
    return (
      <img
        src={url}
        alt={alt}
        draggable={false}
        className="h-full w-full object-cover"
        style={{ imageRendering: 'auto' }}
      />
    );
  }
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-sidebar text-xs text-text-secondary">
      <ImageIcon className="h-5 w-5" aria-hidden="true" />
      {url === null ? t('canvas.image_unavailable') : null}
    </div>
  );
}

const rowCache = new Map<string, Promise<string[]>>();

/** The titles of a database's first rows, for a read-only preview (founder decision P-9). */
function loadRowTitles(databaseId: string): Promise<string[]> {
  let pending = rowCache.get(databaseId);
  if (!pending) {
    pending = (async () => {
      const [props, result] = await Promise.all([
        ipc.listProperties(databaseId),
        ipc.queryDatabaseRows(databaseId, { sorts: [], aggregates: [], limit: 4, offset: 0 }),
      ]);
      const title = props.find((p) => p.propertyType === 'title');
      return result.rows.map((row) => {
        try {
          const values = JSON.parse(row.valuesJson) as Record<string, unknown>;
          const v = title ? values[title.id] : null;
          return typeof v === 'string' && v.trim() ? v : t('canvas.untitled_item');
        } catch {
          return t('canvas.untitled_item');
        }
      });
    })().catch(() => []);
    rowCache.set(databaseId, pending);
    // A later open shows fresh rows.
    setTimeout(() => rowCache.delete(databaseId), 10_000);
  }
  return pending;
}

function DatabaseBody({ item, title }: { item: CanvasItem; title: string }) {
  const [rows, setRows] = React.useState<string[] | null>(null);
  React.useEffect(() => {
    let cancelled = false;
    if (!item.sourceId) return;
    loadRowTitles(item.sourceId).then((r) => {
      if (!cancelled) setRows(r);
    });
    return () => {
      cancelled = true;
    };
  }, [item.sourceId]);
  return (
    <>
      <div className="flex items-center gap-1.5 border-b border-border px-3 py-2 text-sm font-medium">
        <Database className="h-3.5 w-3.5 shrink-0 text-text-tertiary" aria-hidden="true" />
        <span className="truncate">{title}</span>
      </div>
      <ul className="space-y-0.5 px-3 py-1.5 text-xs text-text-secondary">
        {rows === null ? (
          <li>{t('canvas.loading_rows')}</li>
        ) : rows.length === 0 ? (
          <li>{t('canvas.no_rows')}</li>
        ) : (
          rows.map((r, i) => (
            // Rows have no stable key in this preview; their order is the key.
            // biome-ignore lint/suspicious/noArrayIndexKey: see above
            <li key={i} className="truncate border-b border-border/60 py-0.5 last:border-0">
              {r}
            </li>
          ))
        )}
      </ul>
    </>
  );
}

const countCache = new Map<string, Promise<number | null>>();

function NestedCanvasBody({ item, title }: { item: CanvasItem; title: string }) {
  const [count, setCount] = React.useState<number | null>(null);
  React.useEffect(() => {
    let cancelled = false;
    const id = item.sourceId;
    if (!id) return;
    let pending = countCache.get(id);
    if (!pending) {
      pending = ipc
        .listCanvasContents(id)
        .then((c) => c.items.length)
        .catch(() => null);
      countCache.set(id, pending);
      setTimeout(() => countCache.delete(id), 10_000);
    }
    pending.then((n) => {
      if (!cancelled) setCount(n);
    });
    return () => {
      cancelled = true;
    };
  }, [item.sourceId]);
  return (
    <div className="flex h-full flex-col justify-center gap-1 p-3">
      <div className="flex items-center gap-1.5 text-sm font-medium">
        <LayoutGrid className="h-4 w-4 shrink-0 text-text-tertiary" aria-hidden="true" />
        <span className="truncate">{title}</span>
      </div>
      {count !== null ? (
        <span className="text-xs text-text-secondary">
          {t('canvas.items_count', { count: count.toLocaleString() })}
        </span>
      ) : null}
    </div>
  );
}

function ShapeBody({ item, text }: { item: CanvasItem; text: string }) {
  const kind = parseStyle(item.style).shape ?? 'rectangle';
  const fill = itemBackground(item);
  const stroke = 'var(--text-tertiary)';
  return (
    <div className="relative h-full w-full">
      <svg
        className="absolute inset-0 h-full w-full"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {kind === 'ellipse' ? (
          <ellipse
            cx="50"
            cy="50"
            rx="49"
            ry="49"
            fill={fill}
            stroke={stroke}
            vectorEffect="non-scaling-stroke"
          />
        ) : kind === 'diamond' ? (
          <polygon
            points="50,1 99,50 50,99 1,50"
            fill={fill}
            stroke={stroke}
            vectorEffect="non-scaling-stroke"
          />
        ) : (
          <rect
            x="1"
            y="1"
            width="98"
            height="98"
            rx={kind === 'rounded' ? 12 : 0}
            fill={fill}
            stroke={stroke}
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
      {text ? (
        <div className="absolute inset-0 flex items-center justify-center p-4 text-center text-sm">
          <Clamp text={text} lines={4} />
        </div>
      ) : null}
    </div>
  );
}

/**
 * The title strip of a section: the collapse toggle, the title (an input while it is edited) and
 * the number of cards. It is the only part of an open section that takes the pointer; the rest
 * lets clicks through to the cards and the empty space inside.
 */
function SectionHeader({
  item,
  title,
  collapsed,
  count,
  editing,
  actions,
}: {
  item: CanvasItem;
  title: string;
  collapsed: boolean;
  count: number;
  editing: boolean;
  actions?: CardActions;
}) {
  const finished = React.useRef(false);
  React.useEffect(() => {
    if (editing) finished.current = false;
  }, [editing]);
  const finish = (value: string | null) => {
    if (finished.current) return;
    finished.current = true;
    actions?.finishTitle(item.id, value);
  };
  const color = parseStyle(item.style).color;
  return (
    <div
      data-section-header
      data-testid="section-header"
      className="pointer-events-auto flex h-10 items-center gap-1 px-2"
      style={color ? { color: `var(--hl-${color}-text)` } : undefined}
    >
      <button
        type="button"
        data-card-chip="collapse"
        data-testid="section-toggle"
        aria-expanded={!collapsed}
        aria-label={t(collapsed ? 'canvas.section.expand' : 'canvas.section.collapse')}
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded hover:bg-[var(--bg-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
        onClick={() => actions?.toggleCollapse(item.id)}
      >
        {collapsed ? (
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
        )}
      </button>
      {editing ? (
        <input
          type="text"
          data-card-chip="title"
          data-testid="section-title-input"
          aria-label={t('canvas.section.title_label')}
          defaultValue={item.content ?? ''}
          className="h-7 min-w-0 flex-1 rounded border border-[var(--focus-ring)] bg-[var(--bg-elevated)] px-1.5 text-base font-semibold text-text-primary outline-none"
          ref={(el) => {
            if (el && document.activeElement !== el) {
              el.focus();
              el.select();
            }
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') {
              e.preventDefault();
              finish(e.currentTarget.value);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              finish(null);
            }
          }}
          onBlur={(e) => finish(e.currentTarget.value)}
        />
      ) : (
        <span
          className="min-w-0 flex-1 truncate text-base font-semibold"
          data-testid="section-title"
        >
          {title}
        </span>
      )}
      <span
        data-testid="section-count"
        className="shrink-0 rounded bg-[var(--bg-elevated)]/70 px-1.5 py-0.5 text-[11px] font-medium"
      >
        {count === 1
          ? t('canvas.section.count_one')
          : t('canvas.section.count_many', { count: count.toLocaleString() })}
      </span>
    </div>
  );
}

const TEXT_SIZES: Record<string, string> = {
  small: 'text-xs',
  medium: 'text-sm',
  large: 'text-lg',
  heading: 'text-2xl font-semibold',
};

/**
 * One item drawn from its stored preview and snapshot. Memoised on the item object, its status
 * and the detail level, so panning (which only changes the layer's transform) re-renders
 * nothing. Only the card being edited mounts an editor, passed in as `editor`.
 */
export const CanvasItemView = React.memo(function CanvasItemView({
  item,
  status,
  actions,
  editor,
  memberCount = 0,
  titleEditing = false,
}: CanvasItemViewProps) {
  const snap = parseSnapshot(item.sourceSnapshot);
  const style = parseStyle(item.style);
  const title = itemTitle(item);
  const text = (item.textPreview ?? '').trim();
  const box = displayRect(item);
  const position: React.CSSProperties = {
    left: box.x,
    top: box.y,
    width: box.width,
    height: box.height,
  };
  const common = {
    'data-item-id': item.id,
    'data-item-type': item.itemType,
    'data-source-status': status ?? 'none',
    'data-testid': 'canvas-card',
  };

  const badge =
    status && status !== 'ok' ? (
      <SourceBadge status={status} onOpenTrash={actions?.openTrash} />
    ) : null;
  let body: React.ReactNode;
  let frame = 'rounded-lg border border-border shadow-sm';
  let background = itemBackground(item);

  switch (item.itemType) {
    case 'note':
      body = (
        <div className="flex h-full flex-col gap-1 p-3">
          <div className="flex items-center gap-1.5 text-sm font-medium">
            <FileText className="h-3.5 w-3.5 shrink-0 text-text-tertiary" aria-hidden="true" />
            <span className="truncate">{snap.title || t('canvas.untitled_item')}</span>
          </div>
          {text ? <Clamp text={text} lines={6} className="text-xs text-text-secondary" /> : null}
          {badge ? <div className="mt-auto">{badge}</div> : null}
        </div>
      );
      break;
    case 'reference':
      body = (
        <div className="flex h-full flex-col gap-1 p-3">
          <div className="flex items-start gap-1.5 text-sm font-medium">
            <BookOpen
              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-text-tertiary"
              aria-hidden="true"
            />
            <Clamp text={snap.title || t('canvas.untitled_item')} lines={3} />
          </div>
          {snap.authors ? (
            <p className="truncate text-xs text-text-secondary">{snap.authors}</p>
          ) : null}
          <div className="mt-auto flex flex-wrap items-center gap-1">
            {item.sourceId ? (
              <ReferenceChip
                referenceId={item.sourceId}
                fallback={snap.year ?? null}
                onOpen={actions?.openReference}
              />
            ) : null}
            {badge}
          </div>
        </div>
      );
      break;
    case 'highlight': {
      const color = (snap.color && /^[a-z]+$/.test(snap.color) ? snap.color : 'yellow') as string;
      background = `var(--hl-${color}-bg, var(--hl-yellow-bg))`;
      frame = 'rounded-r-md';
      body = (
        <div
          className="flex h-full flex-col gap-1.5 py-2 pl-3 pr-3"
          style={{ borderLeft: `4px solid var(--hl-${color}-text, var(--hl-yellow-text))` }}
        >
          <Clamp
            text={snap.quote || text || ' '}
            lines={7}
            className="text-[0.9rem] italic leading-relaxed"
          />
          <div className="mt-auto flex flex-wrap items-center gap-1 text-[11px] not-italic">
            {snap.referenceId ? (
              <ReferenceChip
                referenceId={snap.referenceId}
                fallback={snap.citationKey ?? null}
                onOpen={actions?.openReference}
              />
            ) : snap.citationKey ? (
              <span className="rounded bg-surface/80 px-1.5 py-0.5 font-medium text-accent">
                {snap.citationKey}
              </span>
            ) : null}
            {snap.pageNumber ? (
              <PageChip
                page={snap.pageNumber}
                onOpen={snap.attachmentId ? () => actions?.openPdf(item) : undefined}
              />
            ) : null}
            {badge}
          </div>
        </div>
      );
      break;
    }
    case 'image':
      frame = 'rounded-md border border-border';
      body = (
        <div className="relative h-full w-full">
          <ImageBody item={item} />
          {badge ? <div className="absolute bottom-1 left-1">{badge}</div> : null}
        </div>
      );
      break;
    case 'database_view':
      body = (
        <div className="flex h-full flex-col">
          <DatabaseBody item={item} title={snap.title || t('canvas.type.database_view')} />
          {badge ? <div className="mt-auto p-2">{badge}</div> : null}
        </div>
      );
      break;
    case 'section':
      // Only the title strip takes the pointer; the body lets clicks through to what is inside.
      frame = 'pointer-events-none rounded-xl border-2 border-dashed border-border';
      background = style.color ? `var(--hl-${style.color}-bg)` : 'transparent';
      body = (
        <SectionHeader
          item={item}
          title={title}
          collapsed={style.collapsed === true}
          count={memberCount}
          editing={titleEditing}
          actions={actions}
        />
      );
      break;
    case 'sticky':
      frame = 'rounded-sm shadow-md';
      body = editor ?? (
        <div className="h-full p-3 text-sm">
          <Clamp text={text} lines={10} />
        </div>
      );
      break;
    case 'shape':
      frame = '';
      background = 'transparent';
      body = <ShapeBody item={item} text={text} />;
      break;
    case 'text':
      frame = '';
      background = 'transparent';
      body = editor ?? (
        <Clamp
          text={text}
          lines={12}
          className={TEXT_SIZES[style.textSize ?? 'medium'] ?? 'text-sm'}
        />
      );
      break;
    case 'canvas':
      body = (
        <div className="flex h-full flex-col">
          <NestedCanvasBody item={item} title={snap.title || t('canvas.type.canvas')} />
          {badge ? <div className="mt-auto p-2">{badge}</div> : null}
        </div>
      );
      break;
    default:
      body = editor ?? (
        <div className="flex h-full flex-col gap-1 p-3">
          {text ? (
            <Clamp
              text={text}
              lines={Math.max(2, Math.floor(item.height / 20) - 1)}
              className="text-sm leading-5"
            />
          ) : null}
          {badge ? <div className="mt-auto">{badge}</div> : null}
        </div>
      );
  }

  return (
    <div
      {...common}
      data-locked={item.isLocked ? 'true' : undefined}
      data-grouped={item.groupId ? 'true' : undefined}
      data-collapsed={style.collapsed === true && item.itemType === 'section' ? 'true' : undefined}
      className={`${BASE} ${frame}`}
      style={{ ...position, background }}
    >
      {body}
      {item.isLocked ? (
        <span
          role="img"
          aria-label={t('canvas.locked')}
          data-testid="canvas-lock-icon"
          className="pointer-events-none absolute right-1 top-1 rounded bg-[var(--bg-elevated)] p-0.5 text-text-secondary shadow-sm"
        >
          <Lock className="h-3 w-3" aria-hidden="true" />
        </span>
      ) : null}
    </div>
  );
});
