// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  blocksFromDoc,
  buildScene,
  type CanvasConnector,
  type CanvasItem,
  type CanvasSourceStatus,
  canvasToMarkdown,
  type DocNode,
  PAGE_COLOR,
  parseSnapshot,
  pdfPageSize,
  planRaster,
  type Rect,
  sceneToSvg,
} from '@notebarn/core';
import { PDFDocument } from 'pdf-lib';
import { yXmlFragmentToProsemirrorJSON } from 'y-prosemirror';
import * as Y from 'yjs';
import { loadCanvasImage } from '../../components/canvas/imageCache';
import { itemTypeLabel } from '../../components/canvas/presentation';
import { t } from '../i18n';
import { ipc } from '../ipc';
import { decodeSceneImages, drawScene, ensureExportFonts } from './drawScene';

export type ExportFormat = 'png' | 'pdf' | 'svg' | 'md';
export type ExportScope = 'all' | 'view' | 'selection';

export interface ExportOptions {
  format: ExportFormat;
  scope: ExportScope;
  scale: 1 | 2 | 3;
  transparent: boolean;
}

export interface ExportSource {
  canvasName: string;
  items: CanvasItem[];
  connectors: CanvasConnector[];
  selection: string[];
  /** The part of the canvas on screen, in world units. */
  viewRect: Rect | null;
  statuses: ReadonlyMap<string, CanvasSourceStatus>;
}

export interface ExportResult {
  bytes: Uint8Array;
  filename: string;
  mime: string;
  /** What could not be shown exactly, in words. */
  notes: string[];
}

export type ExportProgress = (message: string, done?: number, total?: number) => void;

/** At most this many card documents are read for rich text; beyond it the preview text is used. */
export const MAX_RICH_TEXT_CARDS = 1000;
const CHUNK = 50;

function aborted(signal: AbortSignal): void {
  if (signal.aborted) throw new DOMException(t('runExport.export_cancelled'), 'AbortError');
}

function safeName(name: string): string {
  const forbidden = '\\/:*?"<>|';
  const clean = Array.from(name)
    .filter((ch) => ch.charCodeAt(0) >= 32 && !forbidden.includes(ch))
    .join('')
    .trim()
    .replace(/\s+/g, ' ');
  return clean === '' ? 'canvas' : clean.slice(0, 80);
}

const MIME: Record<ExportFormat, string> = {
  png: 'image/png',
  pdf: 'application/pdf',
  svg: 'image/svg+xml',
  md: 'text/markdown;charset=utf-8',
};

/** "Fowler, 2012": the first author's surname and the year from a card's snapshot. */
export function citationOf(item: CanvasItem): string | null {
  const snap = parseSnapshot(item.sourceSnapshot);
  const first = snap.authors?.split(/[,;&]| and /)[0]?.trim();
  if (first && snap.year) return `${first}, ${snap.year}`;
  if (snap.citationKey) return snap.citationKey;
  return first || snap.year || null;
}

function linkOf(item: CanvasItem): string | null {
  const snap = parseSnapshot(item.sourceSnapshot);
  if (item.itemType === 'reference' && item.sourceId) return `notebarn://item/${item.sourceId}`;
  if (item.itemType === 'highlight' && snap.referenceId) {
    const query = [
      snap.pageNumber ? `page=${snap.pageNumber}` : '',
      item.sourceId ? `annotation=${item.sourceId}` : '',
    ]
      .filter(Boolean)
      .join('&');
    return `notebarn://item/${snap.referenceId}${query ? `?${query}` : ''}`;
  }
  if (item.itemType === 'note' && item.sourceId) return `notebarn://page/${item.sourceId}`;
  return null;
}

async function loadCardDocs(
  items: CanvasItem[],
  signal: AbortSignal,
  progress: ExportProgress,
): Promise<Map<string, DocNode>> {
  const cards = items
    .filter((i) => ['card', 'sticky', 'text'].includes(i.itemType))
    .slice(0, MAX_RICH_TEXT_CARDS);
  const docs = new Map<string, DocNode>();
  for (let at = 0; at < cards.length; at += CHUNK) {
    aborted(signal);
    progress(t('canvas.export.reading_cards'), at, cards.length);
    await Promise.all(
      cards.slice(at, at + CHUNK).map(async (card) => {
        try {
          const stored = await ipc.getCanvasItemYjsDoc(card.id);
          if (!stored.snapshot?.length && stored.updates.length === 0) return;
          const doc = new Y.Doc();
          if (stored.snapshot?.length) Y.applyUpdate(doc, new Uint8Array(stored.snapshot));
          for (const u of stored.updates) if (u.length > 0) Y.applyUpdate(doc, new Uint8Array(u));
          docs.set(
            card.id,
            yXmlFragmentToProsemirrorJSON(doc.getXmlFragment('prosemirror')) as DocNode,
          );
          doc.destroy();
        } catch (err) {
          console.error('Could not read a card for export:', err);
        }
      }),
    );
  }
  progress(t('canvas.export.reading_cards'), cards.length, cards.length);
  return docs;
}

/**
 * Makes the file for an export. Everything runs here, on this device: the scene is built from the
 * canvas, then drawn to a picture, written as SVG, or turned into an outline. Throws an
 * `AbortError` when `signal` is aborted, and an `Error` with a message to show when the canvas is
 * too large for a picture.
 */
export async function runExport(
  source: ExportSource,
  options: ExportOptions,
  signal: AbortSignal,
  progress: ExportProgress,
): Promise<ExportResult> {
  const only = options.scope === 'selection' ? new Set(source.selection) : undefined;
  const view = options.scope === 'view' ? (source.viewRect ?? undefined) : undefined;
  const notes: string[] = [];
  const title = source.canvasName;
  const base = safeName(title);

  const docs =
    options.format === 'md' ||
    options.format === 'png' ||
    options.format === 'pdf' ||
    options.format === 'svg'
      ? await loadCardDocs(source.items, signal, progress)
      : new Map<string, DocNode>();
  if (
    source.items.filter((i) => ['card', 'sticky', 'text'].includes(i.itemType)).length >
    MAX_RICH_TEXT_CARDS
  ) {
    notes.push(t('canvas.export.note_text_preview', { count: MAX_RICH_TEXT_CARDS }));
  }
  aborted(signal);

  if (options.format === 'md') {
    progress(t('canvas.export.writing'));
    const md = canvasToMarkdown({
      canvasName: title,
      items: source.items,
      connectors: source.connectors,
      only,
      view,
      docFor: (i) => docs.get(i.id) ?? null,
      statusOf: (i) => source.statuses.get(i.id),
      citationOf,
      linkFor: linkOf,
      labels: {
        unsorted: t('canvas.export.md_unsorted'),
        connections: t('canvas.export.md_connections'),
        untitledSection: t('canvas.export.md_untitled_section'),
        sourceMissing: t('canvas.export.md_source_missing'),
        inTrash: t('canvas.export.md_in_trash'),
        open: t('canvas.export.md_open'),
        collapsed: (count) => t('shared.collapsed_cards', { count }),
        source: t('shared.source'),
        page: (n) => t('shared.page_number', { page: n }),
        image: t('shared.image'),
        shape: t('shared.shape'),
        database: t('shared.database'),
        canvas: t('shared.canvas'),
      },
    });
    return { bytes: new TextEncoder().encode(md), filename: `${base}.md`, mime: MIME.md, notes };
  }

  // Images first, so the scene knows which can be drawn.
  const images = new Map<string, string | null>();
  const wanted = source.items.filter((i) => i.itemType === 'image' && i.sourceId);
  for (const [n, img] of wanted.entries()) {
    aborted(signal);
    progress(t('canvas.export.reading_images'), n, wanted.length);
    images.set(img.id, await loadCanvasImage(img.sourceId as string));
  }
  progress(t('canvas.export.drawing'));
  const scene = buildScene({
    items: source.items,
    connectors: source.connectors,
    only,
    view,
    blocksFor: (i) => (docs.has(i.id) ? blocksFromDoc(docs.get(i.id)) : null),
    imageFor: (i) => images.get(i.id) ?? null,
    statusOf: (i) => source.statuses.get(i.id),
    citationOf,
    typeLabel: (type) => itemTypeLabel(type),
    sourceMissingLabel: t('canvas.source_missing'),
    inTrashLabel: t('canvas.source_in_trash'),
    collapsedLabel: (count) => t('count.cards', { count }),
  });
  if (scene.itemCount === 0) throw new Error(t('canvas.export.nothing'));
  for (const code of scene.notes)
    notes.push(t(`canvas.export.note_${code}` as Parameters<typeof t>[0]));
  aborted(signal);

  const background = options.transparent && options.format !== 'pdf' ? null : PAGE_COLOR;
  if (options.format === 'svg') {
    const svg = sceneToSvg(scene, { background, title });
    return { bytes: new TextEncoder().encode(svg), filename: `${base}.svg`, mime: MIME.svg, notes };
  }

  // A picture, for PNG and for the PDF page.
  const { width, height } = scene.bounds;
  const requested = options.format === 'pdf' ? 2 : options.scale;
  const plan = planRaster(width, height, requested);
  if (plan.tooLarge) throw new Error(t('canvas.export.too_large'));
  if (plan.lowered) {
    notes.push(
      t('canvas.export.note_scale_lowered', {
        requested: `${plan.requested}x`,
        scale: `${Math.max(0.01, plan.scale)}x`,
      }),
    );
  }
  progress(t('canvas.export.drawing'));
  await ensureExportFonts();
  const decoded = await decodeSceneImages(scene);
  aborted(signal);
  const canvas = document.createElement('canvas');
  canvas.width = plan.width;
  canvas.height = plan.height;
  drawScene(canvas, scene, plan.scale, background, decoded);
  progress(t('canvas.export.encoding'));
  const png = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error(t('canvas.export.encode_failed')))),
      'image/png',
    ),
  );
  canvas.width = 0;
  canvas.height = 0;
  aborted(signal);
  const pngBytes = new Uint8Array(await png.arrayBuffer());
  if (options.format === 'png') {
    return { bytes: pngBytes, filename: `${base}.png`, mime: MIME.png, notes };
  }

  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  pdf.setProducer('Notebarn');
  pdf.setCreator('Notebarn');
  const page = pdf.addPage([pdfPageSize(width, height).width, pdfPageSize(width, height).height]);
  const embedded = await pdf.embedPng(pngBytes);
  page.drawImage(embedded, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
  notes.push(t('canvas.export.note_pdf_picture'));
  return { bytes: await pdf.save(), filename: `${base}.pdf`, mime: MIME.pdf, notes };
}
