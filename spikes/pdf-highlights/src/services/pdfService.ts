// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';

// Ensure worker is configured to point to local bundled worker
pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

export interface DocumentInfo {
  docId: string;
  filename: string;
  url: string;
  title: string;
  description: string;
}

export const TEST_DOCUMENTS: DocumentInfo[] = [
  {
    docId: 'doc-300-pages',
    filename: 'doc-300-pages.pdf',
    url: '/fixtures/doc-300-pages.pdf',
    title: 'Monograph (300 Pages)',
    description: '300-page academic text evaluating large document load, virtualization, and page navigation.',
  },
  {
    docId: 'doc-scanned',
    filename: 'doc-scanned.pdf',
    url: '/fixtures/doc-scanned.pdf',
    title: 'Archival Scanned PDF with OCR',
    description: 'Historical memorandum & soil core field trial scans with simulated aged raster and OCR text.',
  },
  {
    docId: 'doc-rotated-multicolumn',
    filename: 'doc-rotated-multicolumn.pdf',
    url: '/fixtures/doc-rotated-multicolumn.pdf',
    title: 'Rotated (90°/270°) & Multi-Column',
    description: '2-column academic paper, 90° clockwise landscape table, and 270° pipeline flowchart.',
  },
];

class PdfService {
  private documentCache = new Map<string, { doc: PDFDocumentProxy; openTimeMs: number; byteLength: number }>();

  public getMemoryUsageMb(): number {
    const perf = window.performance as unknown as { memory?: { usedJSHeapSize: number } };
    if (perf && perf.memory && perf.memory.usedJSHeapSize) {
      return Number((perf.memory.usedJSHeapSize / (1024 * 1024)).toFixed(2));
    }
    return 0;
  }

  public async loadDocument(
    docInfo: DocumentInfo
  ): Promise<{ doc: PDFDocumentProxy; openTimeMs: number; byteLength: number }> {
    if (this.documentCache.has(docInfo.docId)) {
      return this.documentCache.get(docInfo.docId)!;
    }

    const t0 = performance.now();
    const response = await fetch(docInfo.url);
    const arrayBuffer = await response.arrayBuffer();
    const byteLength = arrayBuffer.byteLength;

    const loadingTask = pdfjsLib.getDocument({
      data: arrayBuffer,
      cMapUrl: '/cmaps/',
      cMapPacked: true,
      enableXfa: false,
    });

    const doc = await loadingTask.promise;
    const openTimeMs = Number((performance.now() - t0).toFixed(2));

    const result = { doc, openTimeMs, byteLength };
    this.documentCache.set(docInfo.docId, result);
    return result;
  }

  public async renderPage(
    page: PDFPageProxy,
    canvasContainer: HTMLElement,
    textLayerContainer: HTMLElement,
    scale: number
  ): Promise<{ renderTimeMs: number; canvasTimeMs: number; textLayerTimeMs: number; width: number; height: number }> {
    const t0 = performance.now();

    const dpr = window.devicePixelRatio || 1;
    const viewport = page.getViewport({ scale });

    // Set page container dimensions in CSS pixels
    const width = Math.floor(viewport.width);
    const height = Math.floor(viewport.height);

    // 1. Prepare HTML5 Canvas
    let canvas = canvasContainer.querySelector('canvas') as HTMLCanvasElement | null;
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvasContainer.appendChild(canvas);
    }
    canvas.width = Math.floor(viewport.width * dpr);
    canvas.height = Math.floor(viewport.height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Could not get 2D canvas context');

    ctx.save();
    ctx.scale(dpr, dpr);

    const tCanvasStart = performance.now();
    const renderTask = page.render({
      canvas,
      canvasContext: ctx,
      viewport,
    });
    await renderTask.promise;
    ctx.restore();
    const canvasTimeMs = Number((performance.now() - tCanvasStart).toFixed(2));

    // 2. Prepare TextLayer
    const tTextStart = performance.now();
    textLayerContainer.innerHTML = '';
    textLayerContainer.style.width = `${width}px`;
    textLayerContainer.style.height = `${height}px`;

    const textContent = await page.getTextContent();
    const textLayer = new pdfjsLib.TextLayer({
      textContentSource: textContent,
      container: textLayerContainer,
      viewport,
    });

    await textLayer.render();
    const textLayerTimeMs = Number((performance.now() - tTextStart).toFixed(2));
    const renderTimeMs = Number((performance.now() - t0).toFixed(2));

    return {
      renderTimeMs,
      canvasTimeMs,
      textLayerTimeMs,
      width,
      height,
    };
  }
}

export const pdfService = new PdfService();

