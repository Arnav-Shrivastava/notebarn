// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import React, { useState, useEffect, useCallback } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { pdfService, TEST_DOCUMENTS } from './services/pdfService';
import { benchmarkRunner } from './services/benchmarkRunner';
import { Toolbar } from './components/Toolbar';
import { PdfViewer } from './components/PdfViewer';
import { HighlightSidebar } from './components/HighlightSidebar';
import { BenchmarkPanel } from './components/BenchmarkPanel';
import type { Highlight, BenchmarkReport } from './types';

// Sample pre-populated highlights so user immediately sees re-anchored highlights
const INITIAL_SAMPLE_HIGHLIGHTS: Highlight[] = [
  {
    id: 'sample-hl-1',
    docId: 'doc-300-pages',
    pageNumber: 1,
    color: 'yellow',
    normalizedRects: [
      { x: 0.088235, y: 0.088384, width: 0.627451, height: 0.022727 },
      { x: 0.088235, y: 0.113636, width: 0.54902, height: 0.017677 },
    ],
    textAnchor: {
      exact: 'local-first software models prioritize data ownership, zero-latency local operations',
      prefix: 'contemporary distributed computing, ',
      suffix: ', and seamless asynchronous convergence.',
    },
    createdAt: new Date().toISOString(),
    source: 'manual',
  },
  {
    id: 'sample-hl-2',
    docId: 'doc-300-pages',
    pageNumber: 1,
    color: 'green',
    normalizedRects: [
      { x: 0.088235, y: 0.239899, width: 0.45098, height: 0.017677 },
    ],
    textAnchor: {
      exact: 'strong eventual consistency (SEC)',
      prefix: 'When state transitions satisfy ',
      suffix: ', concurrent replicas that have ',
    },
    createdAt: new Date().toISOString(),
    source: 'manual',
  },
  {
    id: 'sample-hl-3',
    docId: 'doc-scanned',
    pageNumber: 2,
    color: 'blue',
    normalizedRects: [
      { x: 0.088235, y: 0.20202, width: 0.529412, height: 0.021465 },
    ],
    textAnchor: {
      exact: 'tropical ultisol horizons at 15 cm depth',
      prefix: 'residues were incorporated into ',
      suffix: '. Initial soil organic carbon',
    },
    createdAt: new Date().toISOString(),
    source: 'manual',
  },
  {
    id: 'sample-hl-4',
    docId: 'doc-rotated-multicolumn',
    pageNumber: 1,
    color: 'purple',
    normalizedRects: [
      { x: 0.088235, y: 0.075758, width: 0.823529, height: 0.025253 },
    ],
    textAnchor: {
      exact: 'Asynchronous Conflict Resolution in Heterogeneous Visual Workspaces',
      prefix: '',
      suffix: 'Mira Okonkwo, Linus K. Okafor',
    },
    createdAt: new Date().toISOString(),
    source: 'manual',
  },
];

export const App: React.FC = () => {
  const [currentDocId, setCurrentDocId] = useState<string>('doc-300-pages');
  const [docProxy, setDocProxy] = useState<PDFDocumentProxy | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [scale, setScale] = useState<number>(1.0);
  const [activeColor, setActiveColor] = useState<string>('yellow');
  const [highlights, setHighlights] = useState<Highlight[]>(() => {
    try {
      const stored = localStorage.getItem('notebarn_spike_highlights');
      return stored ? JSON.parse(stored) : INITIAL_SAMPLE_HIGHLIGHTS;
    } catch {
      return INITIAL_SAMPLE_HIGHLIGHTS;
    }
  });

  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(true);
  const [isBenchmarking, setIsBenchmarking] = useState<boolean>(false);
  const [benchmarkProgress, setBenchmarkProgress] = useState<{ step: string; percent: number } | null>(null);
  const [benchmarkReport, setBenchmarkReport] = useState<BenchmarkReport | null>(null);
  const [isBenchmarkModalOpen, setIsBenchmarkModalOpen] = useState<boolean>(false);

  // Load document whenever currentDocId changes
  useEffect(() => {
    let cancelled = false;

    async function loadDoc() {
      const docInfo = TEST_DOCUMENTS.find((d) => d.docId === currentDocId);
      if (!docInfo) return;

      try {
        const { doc } = await pdfService.loadDocument(docInfo);
        if (!cancelled) {
          setDocProxy(doc);
          setTotalPages(doc.numPages);
          setCurrentPage(1);
        }
      } catch (err) {
        if (!cancelled) {
          console.error('Failed to load PDF document:', err);
        }
      }
    }

    loadDoc();
    return () => {
      cancelled = true;
    };
  }, [currentDocId]);

  // Persist highlights to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('notebarn_spike_highlights', JSON.stringify(highlights));
    } catch {
      // ignore
    }
  }, [highlights]);

  // Handle adding highlights
  const handleAddHighlight = useCallback((newHl: Highlight) => {
    setHighlights((prev) => [newHl, ...prev]);
  }, []);

  const handleDeleteHighlight = useCallback((id: string) => {
    setHighlights((prev) => prev.filter((h) => h.id !== id));
  }, []);

  const handleClearHighlights = useCallback(() => {
    setHighlights((prev) => prev.filter((h) => h.docId !== currentDocId));
  }, [currentDocId]);

  // Run benchmark suite
  const handleRunBenchmark = useCallback(async () => {
    setIsBenchmarking(true);
    setBenchmarkProgress({ step: 'Initializing benchmark suite...', percent: 0 });

    try {
      const report = await benchmarkRunner.runFullSuite((step, percent) => {
        setBenchmarkProgress({ step, percent });
      });

      setBenchmarkReport(report);
      setIsBenchmarkModalOpen(true);
    } catch (err) {
      console.error('Benchmark execution error:', err);
    } finally {
      setIsBenchmarking(false);
      setBenchmarkProgress(null);
    }
  }, []);

  // Expose global methods for automated test harness & Playwright
  useEffect(() => {
    (window as unknown as { __RUN_BENCHMARK__: () => Promise<BenchmarkReport> }).__RUN_BENCHMARK__ = async () => {
      return await benchmarkRunner.runFullSuite();
    };

    (window as unknown as { __GET_BENCHMARK_REPORT__: () => BenchmarkReport | null }).__GET_BENCHMARK_REPORT__ = () => {
      return benchmarkReport || benchmarkRunner.getReport();
    };

    (window as unknown as { __GET_HIGHLIGHTS__: () => Highlight[] }).__GET_HIGHLIGHTS__ = () => {
      return highlights;
    };

    // Auto-run benchmark if query param is set
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('autoBenchmark') === 'true') {
      handleRunBenchmark();
    }
    if (urlParams.get('doc')) {
      setCurrentDocId(urlParams.get('doc')!);
    }
    if (urlParams.get('page')) {
      setCurrentPage(Number(urlParams.get('page')));
    }
  }, [benchmarkReport, handleRunBenchmark, highlights]);

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-gray-100">
      {/* Top Navigation & Controls */}
      <Toolbar
        currentDocId={currentDocId}
        onSelectDoc={(id) => setCurrentDocId(id)}
        currentPage={currentPage}
        totalPages={totalPages}
        onPageChange={(p) => setCurrentPage(p)}
        scale={scale}
        onScaleChange={(s) => setScale(s)}
        activeColor={activeColor}
        onColorChange={(c) => setActiveColor(c)}
        onRunBenchmark={handleRunBenchmark}
        isBenchmarking={isBenchmarking}
        benchmarkProgress={benchmarkProgress}
        onToggleBenchmarkModal={() => setIsBenchmarkModalOpen(true)}
        hasBenchmarkReport={benchmarkReport !== null}
        highlightCount={highlights.filter((h) => h.docId === currentDocId).length}
        onToggleSidebar={() => setIsSidebarOpen((v) => !v)}
        isSidebarOpen={isSidebarOpen}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* PDF Page Viewport */}
        <main className="flex-1 overflow-auto">
          <PdfViewer
            doc={docProxy}
            docId={currentDocId}
            currentPage={currentPage}
            scale={scale}
            highlights={highlights}
            activeColor={activeColor}
            onAddHighlight={handleAddHighlight}
          />
        </main>

        {/* Highlights Sidebar */}
        {isSidebarOpen && (
          <HighlightSidebar
            highlights={highlights}
            currentDocId={currentDocId}
            currentPage={currentPage}
            onJumpToPage={(p) => setCurrentPage(p)}
            onDeleteHighlight={handleDeleteHighlight}
            onClearHighlights={handleClearHighlights}
            onClose={() => setIsSidebarOpen(false)}
          />
        )}
      </div>

      {/* Benchmark Results Modal */}
      {isBenchmarkModalOpen && benchmarkReport && (
        <BenchmarkPanel
          report={benchmarkReport}
          onClose={() => setIsBenchmarkModalOpen(false)}
        />
      )}
    </div>
  );
};

