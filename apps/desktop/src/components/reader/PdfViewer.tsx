// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Annotation } from '@notebarn/core';
import { Button, useToast } from '@notebarn/ui';
import { BookmarkPlus } from 'lucide-react';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import * as React from 'react';
import { requireActiveWorkspaceId } from '../../lib/activeWorkspace';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { prefersReducedMotion } from '../editor/research/scrollToPos';
import { createTextAnchor, getNormalizedRectsFromRange } from './anchorEngine';
import { createBurnedPdf, exportAnnotationsToMarkdown, triggerDownload } from './exportService';
import { HighlightOverlay } from './HighlightOverlay';
import { PassageMark } from './PassageMark';
import { pdfService } from './pdfService';
import { ReaderAnnotationSidebar } from './ReaderAnnotationSidebar';
import { ReaderThumbnailsOutline } from './ReaderThumbnailsOutline';
import { ReaderToolbar } from './ReaderToolbar';
import {
  ANNOTATION_COLORS,
  type AnnotationColor,
  type AnnotationPositionData,
  type InkPoint,
  type NormalizedRect,
  type PdfOutlineItem,
  type ReaderTheme,
  type ReaderTool,
} from './types';

interface PdfViewerProps {
  attachmentId: string;
  referenceId?: string;
  title: string;
  initialPage?: number;
  initialAnnotationId?: string;
  /** Words to mark on `initialPage`: the passage an answer pointed to. */
  initialQuote?: string;
  /** Opens "Ask your sources" about this paper. */
  onAskSources?: () => void;
  /** Opens reading help (summary, key claims, methods, glossary) for this paper. */
  onReadingHelp?: () => void;
  /** Opens "what this paper cites that I don't have". */
  onCitedReferences?: () => void;
  /** Explains the selected text, which is on this page. */
  onExplain?: (selection: string, pageNumber: number) => void;
  onClose?: () => void;
}

export const PdfViewer: React.FC<PdfViewerProps> = ({
  attachmentId,
  referenceId,
  title,
  initialPage,
  initialAnnotationId,
  initialQuote,
  onAskSources,
  onReadingHelp,
  onCitedReferences,
  onExplain,
  onClose: _onClose,
}) => {
  const { toast } = useToast();
  const toastRef = React.useRef(toast);
  toastRef.current = toast;

  // Storage key for last read position
  const storagePosKey = `notebarn_reader_pos_${attachmentId}`;

  // PDF Document & Outline State
  const [doc, setDoc] = React.useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = React.useState(0);
  const [outline, setOutline] = React.useState<PdfOutlineItem[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [loadFailed, setLoadFailed] = React.useState(false);
  const [loadAttempt, setLoadAttempt] = React.useState(0);
  const [rawPdfBytes, setRawPdfBytes] = React.useState<Uint8Array | null>(null);

  // Position, Zoom & Orientation State
  const [currentPage, setCurrentPage] = React.useState<number>(() => {
    if (initialPage && initialPage >= 1) return initialPage;
    const saved = localStorage.getItem(storagePosKey);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed.page && parsed.page >= 1) return parsed.page;
      } catch {}
    }
    return 1;
  });

  const [scale, setScale] = React.useState<number>(() => {
    const saved = localStorage.getItem(storagePosKey);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed.scale && parsed.scale > 0) return parsed.scale;
      } catch {}
    }
    return 1.15;
  });

  const [rotation, setRotation] = React.useState<number>(0);
  const [theme, setTheme] = React.useState<ReaderTheme>('default');

  // Tools & Colors
  const [activeTool, setActiveTool] = React.useState<ReaderTool>('select');
  const [activeColor, setActiveColor] = React.useState<AnnotationColor>('yellow');

  // Sidebars
  const [sidebarOpen, setSidebarOpen] = React.useState(false);
  const [annotationSidebarOpen, setAnnotationSidebarOpen] = React.useState(false);

  // In-Document Search State
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState('');
  const [searchMatches, setSearchMatches] = React.useState<
    Array<{ pageNumber: number; count: number }>
  >([]);
  const [currentMatchIndex, setCurrentMatchIndex] = React.useState(0);

  // Annotations State
  const [annotations, setAnnotations] = React.useState<Annotation[]>([]);
  const [activeAnnotationId, setActiveAnnotationId] = React.useState<string | null>(
    initialAnnotationId || null,
  );

  // Area Capture / Marquee State
  const [isCapturingArea, setIsCapturingArea] = React.useState(false);
  const [areaStartPt, setAreaStartPt] = React.useState<{
    x: number;
    y: number;
    pageNumber: number;
  } | null>(null);
  const [currentAreaRect, setCurrentAreaRect] = React.useState<{
    x: number;
    y: number;
    w: number;
    h: number;
    pageNumber: number;
  } | null>(null);

  // Freehand Ink Drawing State
  const [isDrawingInk, setIsDrawingInk] = React.useState(false);
  const [currentInkPoints, setCurrentInkPoints] = React.useState<{
    points: InkPoint[];
    pageNumber: number;
  } | null>(null);

  // Text Selection Popup State
  const [selectionPopup, setSelectionPopup] = React.useState<{
    range: Range;
    pageNumber: number;
    rect: DOMRect;
    text: string;
  } | null>(null);

  const containerRef = React.useRef<HTMLDivElement>(null);
  const pageRefs = React.useRef<Map<number, HTMLDivElement>>(new Map());

  // Save read position to localStorage
  React.useEffect(() => {
    if (attachmentId && currentPage >= 1) {
      localStorage.setItem(storagePosKey, JSON.stringify({ page: currentPage, scale, rotation }));
    }
  }, [attachmentId, currentPage, scale, rotation, storagePosKey]);

  // Load PDF Bytes & Document
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new attempt loads the same file again.
  React.useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setLoadFailed(false);

    async function loadPdf() {
      try {
        const bytes = await ipc.getAttachmentBytes(attachmentId);

        if (cancelled) return;
        setRawPdfBytes(bytes);

        const { doc: loadedDoc } = await pdfService.loadDocument(bytes, attachmentId);
        if (cancelled) return;

        setDoc(loadedDoc);
        setNumPages(loadedDoc.numPages);
        setIsLoading(false);

        // Load outline and annotations concurrently without blocking document rendering
        pdfService
          .getOutline(loadedDoc)
          .then((outlineItems) => {
            if (!cancelled) setOutline(outlineItems);
          })
          .catch((err) => {
            console.warn('Failed to load outline:', err);
          });

        ipc
          .listAnnotations(attachmentId)
          .then((annList) => {
            if (!cancelled) setAnnotations(annList);
          })
          .catch((err) => {
            console.warn('Failed to load annotations:', err);
          });
      } catch (err) {
        if (!cancelled) {
          console.error('Failed to load PDF document:', err);
          setLoadFailed(true);
          setIsLoading(false);
        }
      }
    }

    loadPdf();

    return () => {
      cancelled = true;
    };
  }, [attachmentId, loadAttempt]);

  // Jump to specific page
  const handleJumpToPage = React.useCallback(
    (pageNum: number) => {
      const clamped = Math.max(1, Math.min(pageNum, numPages || 1));
      setCurrentPage(clamped);
      const targetEl = pageRefs.current.get(clamped);
      if (targetEl) {
        targetEl.scrollIntoView({
          behavior: prefersReducedMotion() ? 'auto' : 'smooth',
          block: 'start',
        });
      }
    },
    [numPages],
  );

  // Handle Initial Deep Link Navigation (page and annotationId)
  React.useEffect(() => {
    if (initialPage && initialPage >= 1 && doc) {
      handleJumpToPage(initialPage);
    }
    if (initialAnnotationId) {
      setActiveAnnotationId(initialAnnotationId);
      setAnnotationSidebarOpen(true);
    }
  }, [initialPage, initialAnnotationId, doc, handleJumpToPage]);

  // Perform In-Document Search
  React.useEffect(() => {
    if (!doc || !searchQuery.trim()) {
      setSearchMatches([]);
      setCurrentMatchIndex(0);
      return;
    }

    const timer = setTimeout(async () => {
      const results = await pdfService.searchInDocument(doc, searchQuery);
      setSearchMatches(results);
      setCurrentMatchIndex(0);
      if (results.length > 0 && results[0]) {
        handleJumpToPage(results[0].pageNumber);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [doc, searchQuery, handleJumpToPage]);

  // Navigate Search Matches
  const handleNextSearchMatch = () => {
    if (searchMatches.length === 0) return;
    const nextIdx = (currentMatchIndex + 1) % searchMatches.length;
    setCurrentMatchIndex(nextIdx);
    const match = searchMatches[nextIdx];
    if (match) handleJumpToPage(match.pageNumber);
  };

  const handlePrevSearchMatch = () => {
    if (searchMatches.length === 0) return;
    const prevIdx = (currentMatchIndex - 1 + searchMatches.length) % searchMatches.length;
    setCurrentMatchIndex(prevIdx);
    const match = searchMatches[prevIdx];
    if (match) handleJumpToPage(match.pageNumber);
  };

  // Create Highlight / Underline from Range
  const createTextAnnotation = React.useCallback(
    async (
      type: 'highlight' | 'underline',
      color: AnnotationColor,
      range: Range,
      pageNumber: number,
      comment?: string,
    ) => {
      const pageContainer = pageRefs.current.get(pageNumber);
      if (!pageContainer) return;

      const normalizedRects = getNormalizedRectsFromRange(range, pageContainer);
      if (normalizedRects.length === 0) return;

      const textAnchor = createTextAnchor(range, pageContainer);
      const positionData: AnnotationPositionData = {
        normalizedRects,
        textAnchor,
      };

      try {
        const newAnn = await ipc.createAnnotation({
          workspaceId: requireActiveWorkspaceId(),
          attachmentId,
          pageNumber,
          annotationType: type,
          text: textAnchor.exact,
          comment: comment || null,
          color,
          positionData: JSON.stringify(positionData),
        });

        setAnnotations((prev) => [...prev, newAnn]);
        setActiveAnnotationId(newAnn.id);
        window.getSelection()?.removeAllRanges();
        setSelectionPopup(null);
      } catch (err) {
        console.error('Failed to create annotation:', err);
        toastRef.current({
          title: t('pdfViewer.error_creating_annotation'),
          description: err instanceof Error ? err.message : t('pdfViewer.could_not_save_highlight'),
          variant: 'danger',
        });
      }
    },
    [attachmentId],
  );

  // One-click text selection to card flow
  const createCardFromSelection = React.useCallback(
    async (range: Range, pageNumber: number) => {
      const pageContainer = pageRefs.current.get(pageNumber);
      if (!pageContainer) return;

      const normalizedRects = getNormalizedRectsFromRange(range, pageContainer);
      if (normalizedRects.length === 0) return;

      const textAnchor = createTextAnchor(range, pageContainer);
      const positionData: AnnotationPositionData = {
        normalizedRects,
        textAnchor,
      };

      try {
        const newAnn = await ipc.createAnnotation({
          workspaceId: requireActiveWorkspaceId(),
          attachmentId,
          pageNumber,
          annotationType: 'highlight',
          text: textAnchor.exact,
          comment: null,
          color: activeColor,
          positionData: JSON.stringify(positionData),
        });

        setAnnotations((prev) => [...prev, newAnn]);
        setActiveAnnotationId(newAnn.id);

        await ipc.createCard({
          workspaceId: requireActiveWorkspaceId(),
          referenceId: referenceId ?? null,
          attachmentId,
          pageId: null,
          annotationId: newAnn.id,
          pageNumber,
          quote: textAnchor.exact,
          comment: null,
          color: activeColor,
          citationChip: referenceId ? `@${referenceId.slice(0, 8)}` : null,
          tags: null,
        });

        window.getSelection()?.removeAllRanges();
        setSelectionPopup(null);

        toastRef.current({
          title: t('pdfViewer.card_created'),
          description: t('pdfViewer.highlight_saved_as_a_card_with', { pageNumber }),
        });
      } catch (err) {
        console.error('Failed to create highlight card:', err);
        toastRef.current({
          title: t('pdfViewer.error_creating_card'),
          description: err instanceof Error ? err.message : t('pdfViewer.could_not_save_card'),
          variant: 'danger',
        });
      }
    },
    [attachmentId, referenceId, activeColor],
  );

  // Create Sticky Note
  const createStickyNote = React.useCallback(
    async (pageNumber: number, x: number, y: number, comment?: string) => {
      const positionData: AnnotationPositionData = {
        notePosition: { x, y },
      };

      try {
        const newAnn = await ipc.createAnnotation({
          workspaceId: requireActiveWorkspaceId(),
          attachmentId,
          pageNumber,
          annotationType: 'note',
          text: null,
          comment: comment || t('pdfViewer.new_note'),
          color: activeColor,
          positionData: JSON.stringify(positionData),
        });

        setAnnotations((prev) => [...prev, newAnn]);
        setActiveAnnotationId(newAnn.id);
        setAnnotationSidebarOpen(true);
      } catch (err) {
        console.error('Failed to create sticky note:', err);
      }
    },
    [attachmentId, activeColor],
  );

  // Update Annotation
  const handleUpdateAnnotation = async (id: string, comment: string, color?: string) => {
    try {
      const updated = await ipc.updateAnnotation(id, {
        comment,
        color: color || null,
        positionData: null,
      });
      setAnnotations((prev) => prev.map((a) => (a.id === id ? updated : a)));
      toast({ title: t('pdfViewer.annotation_updated') });
    } catch (err) {
      console.error('Failed to update annotation:', err);
    }
  };

  // Delete Annotation
  const handleDeleteAnnotation = async (id: string) => {
    try {
      await ipc.deleteAnnotation(id);
      setAnnotations((prev) => prev.filter((a) => a.id !== id));
      if (activeAnnotationId === id) setActiveAnnotationId(null);
      toast({ title: t('pdfViewer.annotation_deleted') });
    } catch (err) {
      console.error('Failed to delete annotation:', err);
    }
  };

  // Handle Global Keyboard Shortcuts (Keys 1-5 for highlight, N for note)
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't intercept if user is typing in input or textarea
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) {
        return;
      }

      const sel = window.getSelection();
      const hasTextSelection =
        sel && sel.rangeCount > 0 && !sel.isCollapsed && sel.toString().trim().length > 0;

      // 1-5 keys for highlight colors
      if (['1', '2', '3', '4', '5'].includes(e.key)) {
        const colorIndex = parseInt(e.key, 10) - 1;
        const colors: AnnotationColor[] = ['yellow', 'green', 'blue', 'purple', 'red'];
        const chosenColor = colors[colorIndex] || 'yellow';
        setActiveColor(chosenColor);

        if (hasTextSelection && selectionPopup) {
          e.preventDefault();
          createTextAnnotation(
            'highlight',
            chosenColor,
            selectionPopup.range,
            selectionPopup.pageNumber,
          );
        }
      }

      // 'N' adds a note
      if (e.key === 'n' || e.key === 'N') {
        if (hasTextSelection && selectionPopup) {
          e.preventDefault();
          createTextAnnotation(
            'highlight',
            activeColor,
            selectionPopup.range,
            selectionPopup.pageNumber,
            t('pdfViewer.note_2'),
          );
        } else {
          // Add note to current page center
          e.preventDefault();
          createStickyNote(currentPage, 0.5, 0.3, t('pdfViewer.quick_note'));
        }
      }

      // 'C' creates a card from selection (one-click thought)
      if ((e.key === 'c' || e.key === 'C') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (hasTextSelection && selectionPopup) {
          e.preventDefault();
          createCardFromSelection(selectionPopup.range, selectionPopup.pageNumber);
        }
      }

      // 'E' explains the selection, when this paper is in the library.
      if ((e.key === 'e' || e.key === 'E') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (hasTextSelection && selectionPopup && onExplain) {
          e.preventDefault();
          onExplain(selectionPopup.text, selectionPopup.pageNumber);
        }
      }

      // Escape cancels selection or tool
      if (e.key === 'Escape') {
        setSelectionPopup(null);
        window.getSelection()?.removeAllRanges();
        setActiveTool('select');
      }

      // Ctrl+F / Cmd+F opens search
      if ((e.ctrlKey || e.metaKey) && (e.key === 'f' || e.key === 'F')) {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    selectionPopup,
    activeColor,
    currentPage,
    createTextAnnotation,
    createCardFromSelection,
    createStickyNote,
    onExplain,
  ]);

  // Something else added highlights to this paper (the first-run tour does): read them again.
  React.useEffect(() => {
    const reload = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== attachmentId) return;
      ipc
        .listAnnotations(attachmentId)
        .then(setAnnotations)
        .catch((err) => console.warn('Failed to load annotations:', err));
    };
    window.addEventListener('notebarn:annotations-changed', reload);
    return () => window.removeEventListener('notebarn:annotations-changed', reload);
  }, [attachmentId]);

  // Handle Text Selection Mouseup
  const handlePageMouseUp = (pageNumber: number) => {
    // If we're capturing area or ink, don't trigger text selection
    if (activeTool === 'area' || activeTool === 'ink') return;

    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      setSelectionPopup(null);
      return;
    }

    const range = sel.getRangeAt(0);
    const selectedText = sel.toString().trim();
    if (selectedText.length === 0) {
      setSelectionPopup(null);
      return;
    }

    const rect = range.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      setSelectionPopup({
        range,
        pageNumber,
        rect,
        text: selectedText,
      });

      // If active tool is highlight or underline, apply immediately!
      if (activeTool === 'highlight') {
        createTextAnnotation('highlight', activeColor, range, pageNumber);
      } else if (activeTool === 'underline') {
        createTextAnnotation('underline', activeColor, range, pageNumber);
      }
    }
  };

  // Area Capture Handlers
  const handlePageMouseDown = (e: React.MouseEvent, pageNumber: number) => {
    const pageEl = pageRefs.current.get(pageNumber);
    if (!pageEl) return;
    const bounds = pageEl.getBoundingClientRect();

    const normalizedX = (e.clientX - bounds.left) / bounds.width;
    const normalizedY = (e.clientY - bounds.top) / bounds.height;

    if (activeTool === 'area') {
      setIsCapturingArea(true);
      setAreaStartPt({ x: normalizedX, y: normalizedY, pageNumber });
      setCurrentAreaRect({ x: normalizedX, y: normalizedY, w: 0, h: 0, pageNumber });
    } else if (activeTool === 'ink') {
      setIsDrawingInk(true);
      setCurrentInkPoints({
        points: [{ x: normalizedX, y: normalizedY }],
        pageNumber,
      });
    } else if (activeTool === 'note') {
      createStickyNote(pageNumber, normalizedX, normalizedY);
      setActiveTool('select');
    }
  };

  const handlePageMouseMove = (e: React.MouseEvent, pageNumber: number) => {
    const pageEl = pageRefs.current.get(pageNumber);
    if (!pageEl) return;
    const bounds = pageEl.getBoundingClientRect();

    const currX = Math.max(0, Math.min(1, (e.clientX - bounds.left) / bounds.width));
    const currY = Math.max(0, Math.min(1, (e.clientY - bounds.top) / bounds.height));

    if (isCapturingArea && areaStartPt && areaStartPt.pageNumber === pageNumber) {
      const x = Math.min(areaStartPt.x, currX);
      const y = Math.min(areaStartPt.y, currY);
      const w = Math.abs(currX - areaStartPt.x);
      const h = Math.abs(currY - areaStartPt.y);
      setCurrentAreaRect({ x, y, w, h, pageNumber });
    } else if (isDrawingInk && currentInkPoints && currentInkPoints.pageNumber === pageNumber) {
      setCurrentInkPoints((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          points: [...prev.points, { x: currX, y: currY }],
        };
      });
    }
  };

  const handlePageMouseUpAction = async (pageNumber: number) => {
    if (isCapturingArea && currentAreaRect && currentAreaRect.pageNumber === pageNumber) {
      if (currentAreaRect.w > 0.02 && currentAreaRect.h > 0.02) {
        const boundingRect: NormalizedRect = {
          x: currentAreaRect.x,
          y: currentAreaRect.y,
          width: currentAreaRect.w,
          height: currentAreaRect.h,
        };
        const posData: AnnotationPositionData = {
          boundingRect,
          normalizedRects: [boundingRect],
        };

        try {
          const newAnn = await ipc.createAnnotation({
            workspaceId: requireActiveWorkspaceId(),
            attachmentId,
            pageNumber,
            annotationType: 'area',
            text: null,
            comment: t('pdfViewer.figure_capture'),
            color: activeColor,
            positionData: JSON.stringify(posData),
          });
          setAnnotations((prev) => [...prev, newAnn]);
          setActiveAnnotationId(newAnn.id);
          setAnnotationSidebarOpen(true);
        } catch (err) {
          console.error('Failed to create area capture:', err);
        }
      }
      setIsCapturingArea(false);
      setAreaStartPt(null);
      setCurrentAreaRect(null);
      setActiveTool('select');
    } else if (isDrawingInk && currentInkPoints && currentInkPoints.pageNumber === pageNumber) {
      if (currentInkPoints.points.length >= 2) {
        const posData: AnnotationPositionData = {
          strokes: [
            {
              points: currentInkPoints.points,
              color: ANNOTATION_COLORS[activeColor].hex,
              width: 3,
            },
          ],
        };

        try {
          const newAnn = await ipc.createAnnotation({
            workspaceId: requireActiveWorkspaceId(),
            attachmentId,
            pageNumber,
            annotationType: 'ink',
            text: null,
            comment: t('pdfViewer.ink_annotation'),
            color: activeColor,
            positionData: JSON.stringify(posData),
          });
          setAnnotations((prev) => [...prev, newAnn]);
          setActiveAnnotationId(newAnn.id);
        } catch (err) {
          console.error('Failed to save ink stroke:', err);
        }
      }
      setIsDrawingInk(false);
      setCurrentInkPoints(null);
    }
  };

  // Export handlers
  const handleExportMarkdown = () => {
    const md = exportAnnotationsToMarkdown(title, annotations);
    triggerDownload(md, `${title.replace(/[^a-zA-Z0-9_-]/g, '_')}-annotations.md`, 'text/markdown');
    toast({
      title: t('pdfViewer.exported_to_markdown'),
      description: t('pdfViewer.annotations_downloaded_as_md'),
    });
  };

  const handleExportBurnedPdf = async () => {
    if (!rawPdfBytes) {
      toast({ title: t('pdfViewer.pdf_data_not_ready'), variant: 'danger' });
      return;
    }
    try {
      toast({ title: t('pdfViewer.generating_annotated_pdf_copy') });
      const burnedBytes = await createBurnedPdf(rawPdfBytes, annotations);
      triggerDownload(
        burnedBytes,
        `${title.replace(/[^a-zA-Z0-9_-]/g, '_')}-annotated.pdf`,
        'application/pdf',
      );
      toast({
        title: t('pdfViewer.annotated_pdf_exported'),
        description: t('pdfViewer.original_pdf_file_remains_untouched'),
      });
    } catch (err) {
      console.error('Failed to export burned PDF:', err);
      toast({
        title: t('pdfViewer.failed_to_export_pdf'),
        description: err instanceof Error ? err.message : t('pdfViewer.export_failed'),
        variant: 'danger',
      });
    }
  };

  return (
    <div
      className={`flex flex-col h-full w-full bg-canvas text-text overflow-hidden ${
        theme === 'dark' ? 'reader-theme-dark' : theme === 'sepia' ? 'reader-theme-sepia' : ''
      }`}
    >
      {/* Top Reader Toolbar */}
      <ReaderToolbar
        currentPage={currentPage}
        numPages={numPages}
        scale={scale}
        rotation={rotation}
        theme={theme}
        activeTool={activeTool}
        activeColor={activeColor}
        sidebarOpen={sidebarOpen}
        annotationSidebarOpen={annotationSidebarOpen}
        onAskSources={referenceId ? onAskSources : undefined}
        onReadingHelp={referenceId ? onReadingHelp : undefined}
        onCitedReferences={referenceId ? onCitedReferences : undefined}
        searchOpen={searchOpen}
        searchQuery={searchQuery}
        totalSearchMatches={searchMatches.reduce((acc, m) => acc + m.count, 0)}
        currentMatchIndex={currentMatchIndex}
        totalAnnotations={annotations.filter((a) => !a.deletedAt).length}
        onPageChange={handleJumpToPage}
        onZoomChange={(newScale) => setScale(Number(newScale.toFixed(2)))}
        onRotate={() => setRotation((r) => (r + 90) % 360)}
        onThemeChange={setTheme}
        onToolChange={setActiveTool}
        onColorChange={setActiveColor}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        onToggleAnnotationSidebar={() => setAnnotationSidebarOpen((v) => !v)}
        onToggleSearch={() => setSearchOpen((v) => !v)}
        onSearchQueryChange={setSearchQuery}
        onNextSearchMatch={handleNextSearchMatch}
        onPrevSearchMatch={handlePrevSearchMatch}
        onExportMarkdown={handleExportMarkdown}
        onExportBurnedPdf={handleExportBurnedPdf}
      />

      {/* Main Workspace with Split Panes */}
      <div className="flex flex-1 min-h-0 overflow-hidden relative">
        {/* Left Thumbnails / Outline Sidebar */}
        {sidebarOpen && (
          <ReaderThumbnailsOutline
            doc={doc}
            numPages={numPages}
            currentPage={currentPage}
            outline={outline}
            onPageSelect={handleJumpToPage}
            onClose={() => setSidebarOpen(false)}
          />
        )}

        {/* Center Continuous Scroll PDF Canvas Viewport */}
        <section
          aria-label={t('pdfViewer.document_pages')}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling area must be reachable by keyboard.
          tabIndex={0}
          ref={containerRef}
          className="flex-1 h-full overflow-y-auto overflow-x-auto p-6 flex flex-col items-center gap-6 select-text"
          style={{
            cursor: activeTool === 'area' ? 'crosshair' : activeTool === 'ink' ? 'cell' : 'default',
          }}
        >
          {isLoading ? (
            <div className="flex flex-col items-center justify-center h-64 gap-2 text-text-tertiary">
              <div className="h-6 w-6 animate-spin rounded-full border-2 border-accent border-t-transparent" />
              <span className="text-xs">{t('pdfViewer.loading_document')}</span>
            </div>
          ) : loadFailed ? (
            <div
              role="alert"
              className="flex max-w-md flex-col items-center gap-3 py-16 text-center"
            >
              <h2 className="text-sm font-semibold text-text-primary">
                {t('pdfViewer.could_not_open_title')}
              </h2>
              <p className="text-xs text-text-secondary">{t('pdfViewer.could_not_open_body')}</p>
              <Button variant="secondary" size="sm" onClick={() => setLoadAttempt((n) => n + 1)}>
                {t('pdfViewer.try_again')}
              </Button>
            </div>
          ) : (
            Array.from({ length: numPages }, (_, i) => i + 1).map((pageNum) => (
              <div
                key={pageNum}
                ref={(el) => {
                  if (el) pageRefs.current.set(pageNum, el);
                  else pageRefs.current.delete(pageNum);
                }}
                className="relative bg-background shadow-md rounded-xs border border-border"
                onMouseUp={() => handlePageMouseUp(pageNum)}
                onMouseDown={(e) => handlePageMouseDown(e, pageNum)}
                onMouseMove={(e) => handlePageMouseMove(e, pageNum)}
                onMouseLeave={() => handlePageMouseUpAction(pageNum)}
              >
                <PdfPageItem
                  doc={doc}
                  pageNumber={pageNum}
                  scale={scale}
                  rotation={rotation}
                  currentPage={currentPage}
                  onVisible={() => setCurrentPage(pageNum)}
                />

                {/* Highlight & Annotations Layer */}
                <HighlightOverlay
                  annotations={annotations}
                  attachmentId={attachmentId}
                  referenceId={referenceId}
                  pageNumber={pageNum}
                  activeAnnotationId={activeAnnotationId}
                  onSelectAnnotation={(a) => {
                    setActiveAnnotationId(a.id);
                    setAnnotationSidebarOpen(true);
                  }}
                />

                {initialQuote && initialPage === pageNum ? (
                  <PassageMark quote={initialQuote} />
                ) : null}

                {/* Area Marquee Preview while dragging */}
                {isCapturingArea && currentAreaRect && currentAreaRect.pageNumber === pageNum && (
                  <div
                    className="absolute pointer-events-none border-2 border-dashed border-accent bg-accent/20 rounded-xs"
                    style={{
                      left: `${currentAreaRect.x * 100}%`,
                      top: `${currentAreaRect.y * 100}%`,
                      width: `${currentAreaRect.w * 100}%`,
                      height: `${currentAreaRect.h * 100}%`,
                      zIndex: 30,
                    }}
                  />
                )}

                {/* Real-time Ink Path while dragging */}
                {isDrawingInk && currentInkPoints && currentInkPoints.pageNumber === pageNum && (
                  <svg
                    className="absolute inset-0 w-full h-full pointer-events-none"
                    style={{ zIndex: 30 }}
                  >
                    <title>{t('pdfViewer.real_time_ink_path_preview')}</title>
                    <path
                      d={currentInkPoints.points.reduce((acc, pt, idx) => {
                        const cmd = idx === 0 ? 'M' : 'L';
                        return `${acc} ${cmd} ${pt.x * 100}% ${pt.y * 100}%`;
                      }, '')}
                      stroke={ANNOTATION_COLORS[activeColor].hex}
                      strokeWidth={3}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      fill="none"
                    />
                  </svg>
                )}
              </div>
            ))
          )}
        </section>

        {/* Right Annotations Sidebar */}
        {annotationSidebarOpen && (
          <ReaderAnnotationSidebar
            annotations={annotations}
            activeAnnotationId={activeAnnotationId}
            referenceId={referenceId}
            attachmentId={attachmentId}
            referenceTitle={title}
            onSelectAnnotation={(a) => {
              setActiveAnnotationId(a.id);
              handleJumpToPage(a.pageNumber);
            }}
            onUpdateAnnotation={handleUpdateAnnotation}
            onDeleteAnnotation={handleDeleteAnnotation}
            onClose={() => setAnnotationSidebarOpen(false)}
          />
        )}
      </div>

      {/* Floating Text Selection Popup */}
      {selectionPopup && (
        <div
          className="fixed z-50 flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 shadow-lg text-xs"
          style={{
            top: `${Math.max(10, selectionPopup.rect.top - 44)}px`,
            left: `${Math.max(10, selectionPopup.rect.left + selectionPopup.rect.width / 2 - 120)}px`,
          }}
        >
          {/* Quick Highlight Buttons (Keys 1-5) */}
          {(['yellow', 'green', 'blue', 'purple', 'red'] as AnnotationColor[]).map((c, idx) => {
            const themeColor = ANNOTATION_COLORS[c];
            return (
              <button
                key={c}
                type="button"
                onClick={() =>
                  createTextAnnotation(
                    'highlight',
                    c,
                    selectionPopup.range,
                    selectionPopup.pageNumber,
                  )
                }
                className="h-5 w-5 rounded-full transition-transform hover:scale-115 flex items-center justify-center text-[10px] font-bold text-white shadow-xs"
                style={{ backgroundColor: themeColor.hex }}
                title={t('pdfViewer.highlight', { name: themeColor.name, value: idx + 1 })}
                aria-label={t('pdfViewer.highlight_2', { name: themeColor.name })}
              >
                {idx + 1}
              </button>
            );
          })}

          <div className="h-4 w-px bg-border mx-1" />

          {/* Underline Action */}
          <button
            type="button"
            onClick={() =>
              createTextAnnotation(
                'underline',
                activeColor,
                selectionPopup.range,
                selectionPopup.pageNumber,
              )
            }
            className="p-1 hover:bg-hover rounded text-text transition-colors"
            title={t('pdfViewer.underline')}
            aria-label={t('pdfViewer.underline_text')}
          >
            <span className="underline font-bold text-xs">U</span>
          </button>

          {/* Note Action */}
          <button
            type="button"
            onClick={() =>
              createTextAnnotation(
                'highlight',
                activeColor,
                selectionPopup.range,
                selectionPopup.pageNumber,
                t('pdfViewer.new_thought'),
              )
            }
            className="flex items-center gap-1 p-1 hover:bg-hover rounded text-text text-[11px] transition-colors"
            title={t('pdfViewer.add_note_n')}
            aria-label={t('pdfViewer.add_note_to_selection')}
          >
            <span className="text-xs">💬</span>
            <span>{t('pdfViewer.note')}</span>
          </button>

          {/* Create Card Action */}
          <button
            type="button"
            onClick={() => createCardFromSelection(selectionPopup.range, selectionPopup.pageNumber)}
            className="flex items-center gap-1 px-2 py-1 hover:bg-accent/15 rounded text-accent text-[11px] font-medium transition-colors border border-accent/25"
            title={t('pdfViewer.create_card_c')}
            aria-label={t('pdfViewer.create_card_from_selection')}
          >
            <BookmarkPlus className="h-3.5 w-3.5" />
            <span>{t('pdfViewer.card')}</span>
          </button>

          {/* Explain: sends the selection and the text around it, after a preview. */}
          {onExplain ? (
            <button
              type="button"
              onClick={() => onExplain(selectionPopup.text, selectionPopup.pageNumber)}
              className="flex items-center gap-1 px-2 py-1 hover:bg-hover rounded text-text text-[11px] transition-colors border border-border"
              title={t('reading.explain_hint')}
              aria-label={t('reading.explain_menu')}
              aria-keyshortcuts="E"
              data-testid="reader-explain"
            >
              <span>{t('reading.explain_button')}</span>
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
};

interface PdfPageItemProps {
  doc: PDFDocumentProxy | null;
  pageNumber: number;
  scale: number;
  rotation: number;
  currentPage: number;
  onVisible: () => void;
}

const PdfPageItem: React.FC<PdfPageItemProps> = ({
  doc,
  pageNumber,
  scale,
  rotation,
  currentPage,
  onVisible,
}) => {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const textLayerRef = React.useRef<HTMLDivElement>(null);

  const [_isRendered, setIsRendered] = React.useState(false);
  const [pageSize, setPageSize] = React.useState<{ width: number; height: number }>({
    width: Math.floor(612 * scale),
    height: Math.floor(792 * scale),
  });

  // Viewport IntersectionObserver: Only render active and adjacent pages!
  // Unmounted pages remain sized placeholders to preserve memory under ~15 MB!
  const isNearViewport = Math.abs(currentPage - pageNumber) <= 2;

  React.useEffect(() => {
    let cancelled = false;
    const canvas = canvasRef.current;
    const textLayer = textLayerRef.current;
    if (!doc || !isNearViewport || !canvas || !textLayer) return;

    const activeDoc = doc;
    const activeCanvas = canvas;
    const activeTextLayer = textLayer;

    async function render() {
      try {
        const page: PDFPageProxy = await activeDoc.getPage(pageNumber);
        if (cancelled) return;

        const res = await pdfService.renderPage(
          page,
          activeCanvas,
          activeTextLayer,
          scale,
          rotation,
        );

        if (!cancelled) {
          setPageSize({ width: res.width, height: res.height });
          setIsRendered(true);
        }
      } catch (err) {
        if (!cancelled) console.error(`Error rendering page ${pageNumber}:`, err);
      }
    }

    render();

    return () => {
      cancelled = true;
    };
  }, [doc, pageNumber, scale, rotation, isNearViewport]);

  // Track page entering viewport center
  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const [entry] = entries;
        if (entry?.isIntersecting) {
          onVisible();
        }
      },
      { threshold: 0.5 },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [onVisible]);

  return (
    <div
      ref={containerRef}
      className="relative select-text overflow-hidden"
      style={{
        width: `${pageSize.width}px`,
        height: `${pageSize.height}px`,
      }}
    >
      {isNearViewport ? (
        <>
          <canvas ref={canvasRef} className="block absolute inset-0 z-0" />
          <div
            ref={textLayerRef}
            className="textLayer absolute inset-0 z-2 select-text"
            style={{
              opacity: 1,
            }}
          />
        </>
      ) : (
        <div className="absolute inset-0 flex items-center justify-center bg-surface/30 text-text-tertiary text-xs">
          {t('pdfViewer.page', { pageNumber })}
        </div>
      )}
    </div>
  );
};
