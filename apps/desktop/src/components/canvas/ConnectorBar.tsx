// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  CANVAS_COLORS,
  type CanvasConnector,
  CONNECTOR_ARROWS,
  CONNECTOR_LINE_STYLES,
  CONNECTOR_ROUTES,
} from '@notebarn/core';
import { Pencil, Trash2 } from 'lucide-react';
import type * as React from 'react';
import { t } from '../../lib/i18n';
import { BUTTON } from './CanvasTools';

interface ConnectorBarProps {
  connector: CanvasConnector;
  barRef: React.RefObject<HTMLDivElement | null>;
  onChange: (patch: Partial<CanvasConnector>) => void;
  onEditLabel: () => void;
  onDelete: () => void;
}

const SELECT =
  'h-7 rounded border border-border bg-surface px-1 text-xs text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]';

/**
 * The small popover for the selected connector: route, arrow ends, line style, colour, label and
 * delete. It sits at the middle of the connector (placed by the canvas frame) at every zoom.
 */
export function ConnectorBar({
  connector,
  barRef,
  onChange,
  onEditLabel,
  onDelete,
}: ConnectorBarProps) {
  const field = (id: string, label: string, children: React.ReactNode) => (
    <label className="flex items-center gap-1 text-[11px] text-text-secondary" htmlFor={id}>
      {label}
      {children}
    </label>
  );
  const named = (prefix: string, value: string) =>
    t(`${prefix}.${value}` as Parameters<typeof t>[0]);
  return (
    <div
      ref={barRef}
      role="toolbar"
      aria-label={t('canvas.connector_options')}
      data-testid="canvas-connector-bar"
      className="absolute left-0 top-0 z-20 flex flex-wrap items-center gap-1.5 rounded-md border border-border bg-[var(--bg-elevated)] p-1 shadow-md"
      style={{ maxWidth: 520 }}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {field(
        'connector-route',
        t('canvas.connector.route'),
        <select
          id="connector-route"
          className={SELECT}
          value={connector.route}
          onChange={(e) => onChange({ route: e.target.value })}
        >
          {CONNECTOR_ROUTES.map((r) => (
            <option key={r} value={r}>
              {named('canvas.route', r)}
            </option>
          ))}
        </select>,
      )}
      {field(
        'connector-arrow-start',
        t('canvas.connector.arrow_start'),
        <select
          id="connector-arrow-start"
          className={SELECT}
          value={connector.arrowStart}
          onChange={(e) => onChange({ arrowStart: e.target.value })}
        >
          {CONNECTOR_ARROWS.map((a) => (
            <option key={a} value={a}>
              {named('canvas.arrow', a)}
            </option>
          ))}
        </select>,
      )}
      {field(
        'connector-arrow-end',
        t('canvas.connector.arrow_end'),
        <select
          id="connector-arrow-end"
          className={SELECT}
          value={connector.arrowEnd}
          onChange={(e) => onChange({ arrowEnd: e.target.value })}
        >
          {CONNECTOR_ARROWS.map((a) => (
            <option key={a} value={a}>
              {named('canvas.arrow', a)}
            </option>
          ))}
        </select>,
      )}
      {field(
        'connector-line',
        t('canvas.connector.line'),
        <select
          id="connector-line"
          className={SELECT}
          value={connector.lineStyle}
          onChange={(e) => onChange({ lineStyle: e.target.value })}
        >
          {CONNECTOR_LINE_STYLES.map((l) => (
            <option key={l} value={l}>
              {named('canvas.line', l)}
            </option>
          ))}
        </select>,
      )}
      <div
        role="group"
        aria-label={t('canvas.connector.colour')}
        className="flex items-center gap-0.5"
      >
        <button
          type="button"
          className={`${BUTTON} px-1.5`}
          aria-pressed={!connector.color}
          onClick={() => onChange({ color: null })}
        >
          {t('canvas.colour.none')}
        </button>
        {CANVAS_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={t(`canvas.colour.${c}` as Parameters<typeof t>[0])}
            aria-pressed={connector.color === c}
            data-testid={`connector-colour-${c}`}
            className="h-7 w-7 rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] aria-pressed:ring-2 aria-pressed:ring-[var(--text-primary)]"
            style={{
              background: `var(--hl-${c}-bg)`,
              boxShadow: `inset 0 0 0 2px var(--hl-${c}-text)`,
            }}
            onClick={() => onChange({ color: c })}
          />
        ))}
      </div>
      <button
        type="button"
        className={`${BUTTON} px-2`}
        data-testid="connector-edit-label"
        onClick={onEditLabel}
      >
        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
        {t('canvas.connector.edit_label')}
      </button>
      <button
        type="button"
        className={BUTTON}
        aria-label={t('connectorBar.delete', { value: t('canvas.connector.delete') })}
        data-testid="connector-delete"
        onClick={onDelete}
      >
        <Trash2 className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
