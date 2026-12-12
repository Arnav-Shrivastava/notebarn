// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import React from 'react';
import type { Highlight } from '../types';
import { Bookmark, Trash2, ExternalLink } from 'lucide-react';

interface HighlightSidebarProps {
  highlights: Highlight[];
  currentDocId: string;
  currentPage: number;
  onJumpToPage: (page: number) => void;
  onDeleteHighlight: (id: string) => void;
  onClearHighlights: () => void;
  onClose: () => void;
}

const COLOR_MAP: Record<string, string> = {
  yellow: '#facc15',
  green: '#4ade80',
  blue: '#60a5fa',
  purple: '#c084fc',
};

export const HighlightSidebar: React.FC<HighlightSidebarProps> = ({
  highlights,
  currentDocId,
  currentPage,
  onJumpToPage,
  onDeleteHighlight,
  onClearHighlights,
  onClose,
}) => {
  const docHighlights = highlights.filter((h) => h.docId === currentDocId);

  return (
    <aside className="w-80 border-l border-gray-200 bg-white flex flex-col h-[calc(100vh-64px)] shadow-lg z-20">
      <div className="p-3 border-b border-gray-200 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Bookmark className="w-4 h-4 text-indigo-600" />
          <h2 className="text-xs font-semibold text-gray-800 uppercase tracking-wider">
            Highlights ({docHighlights.length})
          </h2>
        </div>
        {docHighlights.length > 0 && (
          <button
            onClick={onClearHighlights}
            className="text-[11px] text-red-600 hover:text-red-700 font-medium hover:underline"
          >
            Clear All
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {docHighlights.length === 0 ? (
          <div className="text-center py-10 px-4 text-gray-400">
            <Bookmark className="w-8 h-8 mx-auto mb-2 opacity-30" />
            <p className="text-xs font-medium">No highlights yet.</p>
            <p className="text-[11px] mt-1 text-gray-500">
              Drag your mouse across any text in the document to create persistent highlights.
            </p>
          </div>
        ) : (
          docHighlights.map((hl) => {
            const isCurrentPage = hl.pageNumber === currentPage;
            return (
              <div
                key={hl.id}
                className={`p-3 rounded-lg border text-left transition ${
                  isCurrentPage
                    ? 'border-indigo-300 bg-indigo-50/30'
                    : 'border-gray-200 bg-white hover:border-gray-300'
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: COLOR_MAP[hl.color] || '#facc15' }}
                    />
                    <button
                      onClick={() => onJumpToPage(hl.pageNumber)}
                      className="text-[11px] font-mono font-medium text-indigo-600 hover:underline flex items-center gap-0.5"
                    >
                      Page {hl.pageNumber}
                      <ExternalLink className="w-2.5 h-2.5" />
                    </button>
                  </div>
                  <button
                    onClick={() => onDeleteHighlight(hl.id)}
                    className="p-1 text-gray-400 hover:text-red-500 rounded"
                    title="Delete highlight"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <p className="text-xs text-gray-800 font-serif leading-snug line-clamp-3 italic">
                  "{hl.textAnchor.exact}"
                </p>

                <div className="mt-2 pt-2 border-t border-gray-100 flex items-center justify-between text-[10px] text-gray-400 font-mono">
                  <span>{hl.normalizedRects.length} rect segment(s)</span>
                  <span>{hl.source === 'benchmark' ? 'Benchmark' : 'User Selection'}</span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
};

