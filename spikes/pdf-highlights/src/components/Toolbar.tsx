// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import React from 'react';
import { TEST_DOCUMENTS } from '../services/pdfService';
import {
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Play,
  FileText,
  BarChart2,
  Bookmark,
} from 'lucide-react';

interface ToolbarProps {
  currentDocId: string;
  onSelectDoc: (docId: string) => void;
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  scale: number;
  onScaleChange: (scale: number) => void;
  activeColor: string;
  onColorChange: (color: string) => void;
  onRunBenchmark: () => void;
  isBenchmarking: boolean;
  benchmarkProgress: { step: string; percent: number } | null;
  onToggleBenchmarkModal: () => void;
  hasBenchmarkReport: boolean;
  highlightCount: number;
  onToggleSidebar: () => void;
  isSidebarOpen: boolean;
}

const COLORS = [
  { id: 'yellow', label: 'Yellow', bg: '#facc15' },
  { id: 'green', label: 'Green', bg: '#4ade80' },
  { id: 'blue', label: 'Blue', bg: '#60a5fa' },
  { id: 'purple', label: 'Purple', bg: '#c084fc' },
];

export const Toolbar: React.FC<ToolbarProps> = ({
  currentDocId,
  onSelectDoc,
  currentPage,
  totalPages,
  onPageChange,
  scale,
  onScaleChange,
  activeColor,
  onColorChange,
  onRunBenchmark,
  isBenchmarking,
  benchmarkProgress,
  onToggleBenchmarkModal,
  hasBenchmarkReport,
  highlightCount,
  onToggleSidebar,
  isSidebarOpen,
}) => {
  return (
    <header className="h-16 border-b border-gray-200 bg-white px-4 flex items-center justify-between shadow-sm select-none z-30">
      {/* Left: Document Switcher */}
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2">
          <FileText className="w-5 h-5 text-indigo-600" />
          <span className="font-semibold text-gray-800 text-sm">Spike S2: PDF Highlights</span>
        </div>

        <div className="h-5 w-px bg-gray-200 mx-1" />

        <select
          value={currentDocId}
          onChange={(e) => onSelectDoc(e.target.value)}
          className="text-xs bg-gray-50 hover:bg-gray-100 border border-gray-300 rounded-md px-2.5 py-1.5 font-medium text-gray-700 outline-none focus:ring-2 focus:ring-indigo-500"
        >
          {TEST_DOCUMENTS.map((doc) => (
            <option key={doc.docId} value={doc.docId}>
              {doc.title}
            </option>
          ))}
        </select>
      </div>

      {/* Middle: Page & Zoom Controls */}
      <div className="flex items-center gap-4">
        {/* Page Nav */}
        <div className="flex items-center gap-1.5 bg-gray-50 border border-gray-200 rounded-md px-1.5 py-1">
          <button
            onClick={() => onPageChange(Math.max(1, currentPage - 1))}
            disabled={currentPage <= 1}
            className="p-1 rounded hover:bg-white disabled:opacity-30 disabled:hover:bg-transparent"
            title="Previous Page"
          >
            <ChevronLeft className="w-4 h-4 text-gray-600" />
          </button>

          <span className="text-xs font-mono text-gray-700 px-1 min-w-[70px] text-center">
            {currentPage} / {totalPages || 1}
          </span>

          <button
            onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
            disabled={currentPage >= totalPages}
            className="p-1 rounded hover:bg-white disabled:opacity-30 disabled:hover:bg-transparent"
            title="Next Page"
          >
            <ChevronRight className="w-4 h-4 text-gray-600" />
          </button>
        </div>

        {/* Zoom Controls */}
        <div className="flex items-center gap-1 bg-gray-50 border border-gray-200 rounded-md px-1.5 py-1">
          <button
            onClick={() => onScaleChange(Math.max(0.5, Number((scale - 0.25).toFixed(2))))}
            className="p-1 rounded hover:bg-white"
            title="Zoom Out"
          >
            <ZoomOut className="w-4 h-4 text-gray-600" />
          </button>

          <span className="text-xs font-mono text-gray-700 px-1.5 min-w-[45px] text-center">
            {Math.round(scale * 100)}%
          </span>

          <button
            onClick={() => onScaleChange(Math.min(3.0, Number((scale + 0.25).toFixed(2))))}
            className="p-1 rounded hover:bg-white"
            title="Zoom In"
          >
            <ZoomIn className="w-4 h-4 text-gray-600" />
          </button>

          <button
            onClick={() => onScaleChange(1.0)}
            className="p-1 rounded hover:bg-white ml-0.5"
            title="Reset Zoom (100%)"
          >
            <Maximize2 className="w-3.5 h-3.5 text-gray-500" />
          </button>
        </div>

        {/* Highlight Color Picker */}
        <div className="flex items-center gap-1.5 bg-gray-50 border border-gray-200 rounded-md p-1">
          {COLORS.map((c) => (
            <button
              key={c.id}
              onClick={() => onColorChange(c.id)}
              title={`Highlight Color: ${c.label}`}
              className="w-5 h-5 rounded-full transition-transform"
              style={{
                backgroundColor: c.bg,
                transform: activeColor === c.id ? 'scale(1.25)' : 'scale(1.0)',
                outline: activeColor === c.id ? '2px solid #4f46e5' : 'none',
                outlineOffset: '1px',
              }}
            />
          ))}
        </div>
      </div>

      {/* Right: Benchmark Trigger & Sidebar */}
      <div className="flex items-center gap-2">
        <button
          onClick={onRunBenchmark}
          disabled={isBenchmarking}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium shadow-sm transition disabled:opacity-50"
          id="btn-run-benchmark"
        >
          <Play className="w-3.5 h-3.5 fill-current" />
          {isBenchmarking ? `Running (${benchmarkProgress?.percent ?? 0}%)` : 'Run 50-Selection Benchmark'}
        </button>

        {hasBenchmarkReport && (
          <button
            onClick={onToggleBenchmarkModal}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-300 text-xs font-medium"
            id="btn-view-results"
          >
            <BarChart2 className="w-3.5 h-3.5" />
            Report
          </button>
        )}

        <button
          onClick={onToggleSidebar}
          className={`flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium border ${
            isSidebarOpen
              ? 'bg-gray-100 border-gray-300 text-gray-800'
              : 'bg-white hover:bg-gray-50 border-gray-200 text-gray-600'
          }`}
          title="Toggle Highlights Sidebar"
        >
          <Bookmark className="w-3.5 h-3.5" />
          <span>{highlightCount}</span>
        </button>
      </div>
    </header>
  );
};

