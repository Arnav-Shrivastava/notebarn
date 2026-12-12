// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import * as pdfjsLib from 'pdfjs-dist';
import { t } from '../../lib/i18n';
import './textLayer.css';
import type { PdfOutlineItem } from './types';

// Bundled locally in public/pdf.worker.min.mjs for 100% offline-first execution
pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

class PdfService {
  private documentCache = new Map<string, { doc: PDFDocumentProxy; openTimeMs: number }>();

  /**
   * Load a PDF document from Uint8Array bytes or a URL/path
   */
  async loadDocument(
    source: Uint8Array | string,
    cacheKey?: string,
  ): Promise<{ doc: PDFDocumentProxy; openTimeMs: number }> {
    const key = cacheKey || (typeof source === 'string' ? source : `bytes-${source.byteLength}`);
    const cached = this.documentCache.get(key);
    if (cached) {
      return cached;
    }

    const start = performance.now();
    const loadingTask =
      typeof source === 'string'
        ? pdfjsLib.getDocument({ url: source })
        : pdfjsLib.getDocument({ data: source });

    const doc = await loadingTask.promise;
    const openTimeMs = performance.now() - start;

    const entry = { doc, openTimeMs };
    this.documentCache.set(key, entry);
    return entry;
  }

  /**
   * Render a specific PDF page to canvas and text layer container
   */
  async renderPage(
    page: PDFPageProxy,
    canvas: HTMLCanvasElement,
    textLayerContainer: HTMLElement,
    scale = 1.0,
    rotation = 0,
  ): Promise<{ width: number; height: number; renderTimeMs: number }> {
    const start = performance.now();
    const effectiveRotation = (page.rotate + rotation) % 360;
    const viewport = page.getViewport({ scale, rotation: effectiveRotation });

    // 1. High-DPI Canvas Rendering
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(viewport.width * dpr);
    canvas.height = Math.floor(viewport.height * dpr);
    canvas.style.width = `${Math.floor(viewport.width)}px`;
    canvas.style.height = `${Math.floor(viewport.height)}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Failed to obtain canvas 2D rendering context');

    ctx.save();
    ctx.scale(dpr, dpr);

    const renderContext = {
      canvas,
      canvasContext: ctx,
      viewport,
    };

    await page.render(renderContext).promise;
    ctx.restore();

    // 2. DOM TextLayer Rendering for selection and search
    textLayerContainer.innerHTML = '';
    textLayerContainer.style.width = `${Math.floor(viewport.width)}px`;
    textLayerContainer.style.height = `${Math.floor(viewport.height)}px`;
    // textLayer.css places and sizes the words from these, as the pdf.js viewer does.
    textLayerContainer.style.setProperty('--scale-factor', `${viewport.scale}`);
    textLayerContainer.style.setProperty('--user-unit', `${viewport.userUnit}`);

    const textContent = await page.getTextContent();
    const textLayer = new pdfjsLib.TextLayer({
      textContentSource: textContent,
      container: textLayerContainer,
      viewport,
    });
    await textLayer.render();

    const renderTimeMs = performance.now() - start;
    return {
      width: Math.floor(viewport.width),
      height: Math.floor(viewport.height),
      renderTimeMs,
    };
  }

  /**
   * Extract outline (table of contents) from document
   */
  async getOutline(doc: PDFDocumentProxy): Promise<PdfOutlineItem[]> {
    try {
      const outline = await doc.getOutline();
      if (!outline) return [];

      const mapItems = async (
        items: Array<{ title?: string; dest?: unknown; items?: unknown[] }>,
      ): Promise<PdfOutlineItem[]> => {
        const result: PdfOutlineItem[] = [];
        for (const item of items) {
          let pageNumber: number | undefined;
          if (item.dest) {
            try {
              const explicitDest =
                typeof item.dest === 'string' ? await doc.getDestination(item.dest) : item.dest;
              if (Array.isArray(explicitDest) && explicitDest[0]) {
                const pageIndex = await doc.getPageIndex(explicitDest[0]);
                pageNumber = pageIndex + 1;
              }
            } catch {
              // Ignore destination resolution failures
            }
          }

          const children =
            item.items && item.items.length > 0
              ? await mapItems(
                  item.items as Array<{ title?: string; dest?: unknown; items?: unknown[] }>,
                )
              : undefined;
          result.push({
            title: item.title || t('pdfService.untitled'),
            pageNumber,
            dest: item.dest,
            children,
          });
        }
        return result;
      };

      return await mapItems(
        outline as Array<{ title?: string; dest?: unknown; items?: unknown[] }>,
      );
    } catch (err) {
      console.warn('Failed to extract PDF outline:', err);
      return [];
    }
  }

  /**
   * Search in document across pages
   */
  async searchInDocument(
    doc: PDFDocumentProxy,
    query: string,
  ): Promise<Array<{ pageNumber: number; count: number; snippets: string[] }>> {
    if (!query?.trim()) return [];
    const cleanQuery = query.toLowerCase().trim();
    const results: Array<{ pageNumber: number; count: number; snippets: string[] }> = [];

    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const textContent = await page.getTextContent();
      const pageText = textContent.items
        .map((item) => ('str' in item && typeof item.str === 'string' ? item.str : ''))
        .join(' ');

      const lower = pageText.toLowerCase();
      let count = 0;
      let pos = lower.indexOf(cleanQuery);
      const snippets: string[] = [];

      while (pos !== -1) {
        count++;
        const start = Math.max(0, pos - 30);
        const end = Math.min(pageText.length, pos + cleanQuery.length + 30);
        snippets.push(pageText.slice(start, end).trim());
        pos = lower.indexOf(cleanQuery, pos + cleanQuery.length);
      }

      if (count > 0) {
        results.push({ pageNumber: p, count, snippets });
      }
    }

    return results;
  }
}

export const pdfService = new PdfService();
