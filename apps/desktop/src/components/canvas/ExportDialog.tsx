// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { displayRect, planRaster, unionRects } from '@notebarn/core';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@notebarn/ui';
import * as React from 'react';
import { type ExportOptions, type ExportSource, runExport } from '../../lib/canvasExport/runExport';
import { downloadBytes } from '../../lib/export/exportWorkspace';
import { t } from '../../lib/i18n';

interface ExportDialogProps {
  open: boolean;
  onClose: () => void;
  /** The canvas as it is when the dialog opens. */
  getSource: () => ExportSource;
}

const DEFAULTS: ExportOptions = { format: 'png', scope: 'all', scale: 2, transparent: false };

function Group<T extends string | number>({
  legend,
  name,
  value,
  options,
  onChange,
}: {
  legend: string;
  name: string;
  value: T;
  options: { value: T; label: string; disabled?: boolean }[];
  onChange: (v: T) => void;
}) {
  return (
    <fieldset className="m-0 border-0 p-0">
      <legend className="mb-1 text-xs font-semibold text-text-primary">{legend}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {options.map((o) => (
          <label key={String(o.value)} className="flex items-center gap-1.5 text-sm">
            <input
              type="radio"
              name={name}
              data-testid={`export-${name}-${o.value}`}
              checked={value === o.value}
              disabled={o.disabled}
              onChange={() => onChange(o.value)}
            />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** What the chosen export cannot show, worked out before anything is made. */
function limitsFor(source: ExportSource, o: ExportOptions): { lines: string[]; tooLarge: boolean } {
  const inScope = source.items.filter((i) => {
    if (o.scope === 'selection') return source.selection.includes(i.id);
    if (o.scope === 'view' && source.viewRect) {
      const r = displayRect(i);
      return (
        r.x < source.viewRect.x + source.viewRect.width &&
        r.x + r.width > source.viewRect.x &&
        r.y < source.viewRect.y + source.viewRect.height &&
        r.y + r.height > source.viewRect.y
      );
    }
    return true;
  });
  const lines: string[] = [];
  let tooLarge = false;
  if (o.format === 'md') {
    lines.push(t('canvas.export.limit_md'));
  } else {
    if (o.format === 'pdf') lines.push(t('canvas.export.limit_pdf'));
    if (inScope.some((i) => (i.textPreview ?? '').includes('$')))
      lines.push(t('canvas.export.limit_maths'));
    if (inScope.some((i) => i.itemType === 'image')) lines.push(t('canvas.export.limit_images'));
    lines.push(t('canvas.export.limit_text'));
    if (o.format !== 'svg') {
      const box = unionRects(inScope.map(displayRect));
      if (box) {
        const plan = planRaster(box.width + 96, box.height + 96, o.format === 'pdf' ? 2 : o.scale);
        if (plan.tooLarge) tooLarge = true;
        else if (plan.lowered) {
          lines.push(
            t('canvas.export.limit_scale', {
              scale: `${plan.scale}x`,
              requested: `${plan.requested}x`,
            }),
          );
        }
      }
    }
  }
  if (inScope.some((i) => i.itemType === 'section' && parseSnapshotCollapsed(i.style))) {
    lines.push(t('canvas.export.limit_collapsed'));
  }
  return { lines, tooLarge };
}

function parseSnapshotCollapsed(style: string | null): boolean {
  try {
    return (JSON.parse(style ?? '{}') as { collapsed?: boolean }).collapsed === true;
  } catch {
    return false;
  }
}

/**
 * Export as PNG, PDF, SVG or a Markdown outline: format, scope, picture size and background, the
 * limits that apply in plain words, progress that is announced, and Cancel.
 */
export function ExportDialog({ open, onClose, getSource }: ExportDialogProps) {
  const [options, setOptions] = React.useState<ExportOptions>(DEFAULTS);
  const [source, setSource] = React.useState<ExportSource | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const [notes, setNotes] = React.useState<string[]>([]);
  const abort = React.useRef<AbortController | null>(null);

  React.useEffect(() => {
    if (open) {
      setSource(getSource());
      setMessage('');
      setNotes([]);
    }
  }, [open, getSource]);

  const hasSelection = (source?.selection.length ?? 0) > 0;
  const limits = source ? limitsFor(source, options) : { lines: [], tooLarge: false };
  const set = (patch: Partial<ExportOptions>) => setOptions((o) => ({ ...o, ...patch }));

  const run = async () => {
    if (!source) return;
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true);
    setNotes([]);
    setMessage(t('canvas.export.working'));
    try {
      const result = await runExport(source, options, controller.signal, (m, done, total) =>
        setMessage(total ? t('canvas.export.progress', { message: m, done: done ?? 0, total }) : m),
      );
      downloadBytes(result.bytes, result.filename, result.mime);
      setNotes(result.notes);
      setMessage(t('canvas.export.done', { name: result.filename }));
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setMessage(t('canvas.export.cancelled'));
      } else {
        console.error('Export failed:', err);
        setMessage(
          t('canvas.export.failed', { reason: err instanceof Error ? err.message : String(err) }),
        );
      }
    } finally {
      abort.current = null;
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          abort.current?.abort();
          onClose();
        }
      }}
    >
      <DialogContent className="max-w-lg" data-testid="export-dialog">
        <DialogHeader>
          <DialogTitle>{t('canvas.export.title')}</DialogTitle>
          <DialogDescription>{t('canvas.export.desc')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Group
            legend={t('canvas.export.format')}
            name="format"
            value={options.format}
            onChange={(format) => set({ format })}
            options={[
              { value: 'png', label: t('canvas.export.format_png') },
              { value: 'pdf', label: t('canvas.export.format_pdf') },
              { value: 'svg', label: t('canvas.export.format_svg') },
              { value: 'md', label: t('canvas.export.format_md') },
            ]}
          />
          <Group
            legend={t('canvas.export.scope')}
            name="scope"
            value={options.scope}
            onChange={(scope) => set({ scope })}
            options={[
              { value: 'all', label: t('canvas.export.scope_all') },
              { value: 'view', label: t('canvas.export.scope_view') },
              {
                value: 'selection',
                label: t('canvas.export.scope_selection'),
                disabled: !hasSelection,
              },
            ]}
          />
          {options.format === 'png' ? (
            <Group
              legend={t('canvas.export.scale')}
              name="scale"
              value={options.scale}
              onChange={(scale) => set({ scale })}
              options={[
                { value: 1, label: '1x' },
                { value: 2, label: '2x' },
                { value: 3, label: '3x' },
              ]}
            />
          ) : null}
          {options.format === 'png' || options.format === 'svg' ? (
            <Group
              legend={t('canvas.export.background')}
              name="background"
              value={options.transparent ? 'transparent' : 'page'}
              onChange={(v) => set({ transparent: v === 'transparent' })}
              options={[
                { value: 'page', label: t('canvas.export.background_page') },
                { value: 'transparent', label: t('canvas.export.background_transparent') },
              ]}
            />
          ) : null}
          <section aria-label={t('canvas.export.limits')} data-testid="export-limits">
            <h3 className="mb-1 text-xs font-semibold text-text-primary">
              {t('canvas.export.limits')}
            </h3>
            <ul className="list-disc space-y-0.5 pl-5 text-xs text-text-secondary">
              {limits.lines.map((l) => (
                <li key={l}>{l}</li>
              ))}
              {limits.tooLarge ? (
                <li className="text-text-primary">{t('canvas.export.limit_too_large')}</li>
              ) : null}
            </ul>
          </section>
          <div
            aria-live="polite"
            className="min-h-5 text-xs text-text-primary"
            data-testid="export-progress"
          >
            {message}
          </div>
          {notes.length > 0 ? (
            <ul className="list-disc pl-5 text-xs text-text-secondary" data-testid="export-notes">
              {notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          ) : null}
        </div>
        <DialogFooter>
          {busy ? (
            <Button
              variant="ghost"
              data-testid="export-cancel"
              onClick={() => abort.current?.abort()}
            >
              {t('canvas.export.cancel')}
            </Button>
          ) : (
            <Button variant="ghost" onClick={onClose}>
              {t('canvas.export.close')}
            </Button>
          )}
          <Button
            variant="primary"
            autoFocus
            disabled={busy || !source || limits.tooLarge}
            data-testid="export-run"
            onClick={() => void run()}
          >
            {t('canvas.export.run')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
