// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import React, { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import { pdfService } from '../services/pdfService';
import { HighlightLayer } from './HighlightLayer';
import { getNormalizedRectsFromRange, createTextAnchor } from '../services/anchorEngine';
import type { Highlight } from '../types';

interface PdfViewerProps {
  doc: PDFDocumentProxy | null;
  docId: string;
  currentPage: number;
  scale: number;
  highlights: Highlight[];
  activeColor: string;
  onAddHighlight: (highlight: Highlight) => void;
  onPageRendered?: (renderTimeMs: number) => void;
}

export const PdfViewer: React.FC<PdfViewerProps> = ({
  doc,
  docId,
  currentPage,
  scale,
  highlights,
  activeColor,
  onAddHighlight,
  onPageRendered,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasContainerRef = useRef<HTMLDivElement>(null);
  const textLayerContainerRef = useRef<HTMLDivElement>(null);

  const [loading, setLoading] = useState(false);
  const [dimensions, setDimensions] = useState<{ width: number; height: number }>({ width: 612, height: 792 });
  const [lastRenderTime, setLastRenderTime] = useState<number | null>(null);

  // Render current page
  useEffect(() => {
    let isCancelled = false;

    async function render() {
      if (!doc || !canvasContainerRef.current || !textLayerContainerRef.current) return;
      setLoading(true);

      try {
        const page: PDFPageProxy = await doc.getPage(currentPage);
        if (isCancelled) return;

        const res = await pdfService.renderPage(
          page,
          canvasContainerRef.current,
          textLayerContainerRef.current,
          scale
        );

        if (!isCancelled) {
          setDimensions({ width: res.width, height: res.height });
          setLastRenderTime(res.renderTimeMs);
          onPageRendered?.(res.renderTimeMs);
        }
      } catch (err) {
        if (!isCancelled) {
          console.error(`Error rendering page ${currentPage}:`, err);
        }
      } finally {
        if (!isCancelled) {
          setLoading(false);
        }
      }
    }

    render();

    return () => {
      isCancelled = true;
    };
  }, [doc, currentPage, scale]);

  // Handle user mouseup text selection
  const handleMouseUp = () => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || !containerRef.current) return;

    const range = selection.getRangeAt(0);
    const selectedText = range.toString().trim();
    if (!selectedText) return;

    // Check that selection belongs to this page container
    if (!containerRef.current.contains(range.commonAncestorContainer)) return;

    const normalizedRects = getNormalizedRectsFromRange(range, containerRef.current);
    if (normalizedRects.length === 0) return;

    const textAnchor = createTextAnchor(range, containerRef.current);

    const newHighlight: Highlight = {
      id: `hl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      docId,
      pageNumber: currentPage,
      color: activeColor,
      normalizedRects,
      textAnchor,
      createdAt: new Date().toISOString(),
      source: 'manual',
    };

    onAddHighlight(newHighlight);
    selection.removeAllRanges();
  };

  return (
    <div className="pdf-viewport-container flex justify-center items-center p-8 bg-[#f5f5f6] min-h-[calc(100vh-64px)] overflow-auto">
      <div
        ref={containerRef}
        onMouseUp={handleMouseUp}
        className="pdf-page-surface relative shadow-xl bg-white transition-[width,height] duration-150"
        style={{
          width: `${dimensions.width}px`,
          height: `${dimensions.height}px`,
        }}
        data-page-number={currentPage}
      >
        {/* Layer 0: Canvas (Rendered PDF graphics) */}
        <div ref={canvasContainerRef} className="pdf-canvas-layer absolute inset-0 z-0" />

        {/* Layer 1: Highlights Overlay (Normalized rects mapped to CSS %) */}
        <HighlightLayer highlights={highlights} pageNumber={currentPage} />

        {/* Layer 2: TextLayer (Invisible selectable spans matching PDF glyphs) */}
        <div
          ref={textLayerContainerRef}
          className="textLayer absolute inset-0 z-[2]"
          style={{
            userSelect: 'text',
            cursor: 'text',
          }}
        />

        {/* Loading Spinner */}
        {loading && (
          <div className="absolute inset-0 bg-white/50 backdrop-blur-[1px] flex items-center justify-center z-10">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-white shadow-md border border-gray-200 text-xs font-medium text-gray-700">
              <span className="w-2.5 h-2.5 rounded-full border-2 border-indigo-600 border-t-transparent animate-spin" />
              Rendering page {currentPage}...
            </div>
          </div>
        )}

        {/* Page Render Watermark / Metric Badge */}
        {lastRenderTime !== null && !loading && (
          <div className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/60 text-white text-[10px] font-mono pointer-events-none z-20">
            {lastRenderTime} ms
          </div>
        )}
      </div>
    </div>
  );
};

