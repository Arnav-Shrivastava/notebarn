// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { ChevronDown, ChevronRight, FileText, Image as ImageIcon, X } from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import * as React from 'react';
import { t } from '../../lib/i18n';
import type { PdfOutlineItem } from './types';

interface ReaderThumbnailsOutlineProps {
  doc: PDFDocumentProxy | null;
  numPages: number;
  currentPage: number;
  outline: PdfOutlineItem[];
  onPageSelect: (pageNumber: number) => void;
  onClose: () => void;
}

export const ReaderThumbnailsOutline: React.FC<ReaderThumbnailsOutlineProps> = ({
  doc,
  numPages,
  currentPage,
  outline,
  onPageSelect,
  onClose,
}) => {
  const [tab, setTab] = React.useState<'thumbnails' | 'outline'>('thumbnails');
  const [expandedNodes, setExpandedNodes] = React.useState<Record<string, boolean>>({});

  const toggleNode = (nodeId: string) => {
    setExpandedNodes((prev) => ({ ...prev, [nodeId]: !prev[nodeId] }));
  };

  const renderOutlineTree = (items: PdfOutlineItem[], depth = 0) => {
    return (
      <ul className="space-y-0.5">
        {items.map((item, idx) => {
          const nodeId = `${depth}-${idx}-${item.title}`;
          const isExpanded = expandedNodes[nodeId] ?? true;
          const hasChildren = item.children && item.children.length > 0;

          return (
            <li key={nodeId} className="text-xs">
              <div
                data-pointer-shortcut
                className={`flex items-center gap-1.5 py-1 px-2 rounded-xs hover:bg-hover cursor-pointer text-text transition-colors ${
                  item.pageNumber === currentPage ? 'bg-accent/10 font-semibold text-accent' : ''
                }`}
                style={{ paddingLeft: `${Math.max(8, depth * 14 + 8)}px` }}
                onClick={() => {
                  if (item.pageNumber) {
                    onPageSelect(item.pageNumber);
                  }
                }}
              >
                {hasChildren ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleNode(nodeId);
                    }}
                    className="p-0.5 hover:bg-surface rounded text-text-tertiary"
                  >
                    {isExpanded ? (
                      <ChevronDown className="h-3 w-3" />
                    ) : (
                      <ChevronRight className="h-3 w-3" />
                    )}
                  </button>
                ) : (
                  <span className="w-3" />
                )}
                <button type="button" className="truncate flex-1 text-left" title={item.title}>
                  {item.title}
                </button>
                {item.pageNumber && (
                  <span className="text-[10px] text-text-tertiary tabular-nums shrink-0">
                    {item.pageNumber}
                  </span>
                )}
              </div>
              {hasChildren &&
                isExpanded &&
                item.children &&
                renderOutlineTree(item.children, depth + 1)}
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <div className="flex flex-col h-full w-64 border-r border-border bg-sidebar shrink-0 select-none">
      {/* Top Header & Tab Switcher */}
      <div className="flex h-11 items-center justify-between border-b border-border px-3">
        <div className="flex items-center gap-1 bg-surface p-0.5 rounded border border-border">
          <button
            type="button"
            onClick={() => setTab('thumbnails')}
            className={`flex items-center gap-1 px-2 py-1 text-xs font-medium rounded transition-colors ${
              tab === 'thumbnails'
                ? 'bg-background text-text shadow-xs'
                : 'text-text-tertiary hover:text-text'
            }`}
          >
            <ImageIcon className="h-3.5 w-3.5" />
            <span>{t('readerThumbnailsOutline.thumbnails')}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('outline')}
            className={`flex items-center gap-1 px-2 py-1 text-xs font-medium rounded transition-colors ${
              tab === 'outline'
                ? 'bg-background text-text shadow-xs'
                : 'text-text-tertiary hover:text-text'
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            <span>{t('readerThumbnailsOutline.outline', { count: outline.length })}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="p-1 text-text-tertiary hover:text-text hover:bg-hover rounded transition-colors"
          title={t('readerThumbnailsOutline.close_sidebar')}
          aria-label={t('readerThumbnailsOutline.close_sidebar')}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Content Area */}
      <section
        aria-label={t('readerThumbnailsOutline.pages_and_outline')}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling area must be reachable by keyboard.
        tabIndex={0}
        className="flex-1 overflow-y-auto p-3"
      >
        {tab === 'thumbnails' && (
          <div className="grid grid-cols-2 gap-3">
            {Array.from({ length: numPages }, (_, i) => i + 1).map((pageNum) => {
              const isCurrent = pageNum === currentPage;
              return (
                <button
                  type="button"
                  key={pageNum}
                  aria-label={t('readerThumbnailsOutline.go_to_page', { pageNum })}
                  aria-current={isCurrent ? 'page' : undefined}
                  onClick={() => onPageSelect(pageNum)}
                  className={`flex w-full flex-col items-center gap-1 cursor-pointer group p-1.5 rounded border transition-all ${
                    isCurrent
                      ? 'border-accent bg-accent/5 ring-2 ring-accent'
                      : 'border-border hover:border-text-tertiary bg-surface'
                  }`}
                >
                  <ThumbnailCanvas doc={doc} pageNumber={pageNum} />
                  <span
                    className={`text-[10px] font-medium tabular-nums ${
                      isCurrent
                        ? 'text-accent font-bold'
                        : 'text-text-tertiary group-hover:text-text'
                    }`}
                  >
                    {pageNum}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {tab === 'outline' && (
          <div>
            {outline.length === 0 ? (
              <div className="flex flex-col items-center justify-center p-6 text-center text-text-tertiary text-xs">
                <FileText className="h-8 w-8 mb-2 stroke-[1.2]" />
                <p>{t('readerThumbnailsOutline.no_table_of_contents_embedded_in')}</p>
              </div>
            ) : (
              renderOutlineTree(outline)
            )}
          </div>
        )}
      </section>
    </div>
  );
};

interface ThumbnailCanvasProps {
  doc: PDFDocumentProxy | null;
  pageNumber: number;
}

const ThumbnailCanvas: React.FC<ThumbnailCanvasProps> = ({ doc, pageNumber }) => {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const [rendered, setRendered] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    if (!doc || !canvasRef.current || rendered) return;

    // Use IntersectionObserver or render thumbnail lazily
    const renderThumb = async () => {
      try {
        const page = await doc.getPage(pageNumber);
        if (cancelled || !canvasRef.current) return;

        const viewport = page.getViewport({ scale: 0.2 });
        const canvas = canvasRef.current;
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        await page.render({ canvas, canvasContext: ctx, viewport }).promise;
        if (!cancelled) setRendered(true);
      } catch {
        // Thumbnail failure ignored
      }
    };

    renderThumb();

    return () => {
      cancelled = true;
    };
  }, [doc, pageNumber, rendered]);

  return (
    <div className="w-full flex items-center justify-center bg-background rounded overflow-hidden min-h-[90px] shadow-xs">
      <canvas ref={canvasRef} className="max-w-full h-auto block" />
    </div>
  );
};
