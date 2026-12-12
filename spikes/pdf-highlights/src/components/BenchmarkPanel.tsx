// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import React, { useState } from 'react';
import type { BenchmarkReport } from '../types';
import { CheckCircle2, XCircle, AlertTriangle, X, Download, Copy, Check } from 'lucide-react';

interface BenchmarkPanelProps {
  report: BenchmarkReport;
  onClose: () => void;
}

export const BenchmarkPanel: React.FC<BenchmarkPanelProps> = ({ report, onClose }) => {
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [copied, setCopied] = useState(false);

  const isGo = report.decision === 'GO';
  const isGoWithChanges = report.decision === 'GO-WITH-CHANGES';

  const doc300 = report.performance.find((p) => p.docId === 'doc-300-pages');

  const filteredResults =
    filterCategory === 'all'
      ? report.accuracy.results
      : report.accuracy.results.filter((r) => r.category === filterCategory);

  const handleCopyJson = () => {
    navigator.clipboard.writeText(JSON.stringify(report, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadJson = () => {
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pdf-highlights-benchmark-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-6">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden border border-gray-200">
        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between bg-gray-50">
          <div className="flex items-center gap-3">
            {isGo ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                DECISION: GO
              </span>
            ) : isGoWithChanges ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800 border border-amber-300">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                DECISION: GO-WITH-CHANGES
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-red-100 text-red-800 border border-red-300">
                <XCircle className="w-4 h-4 text-red-600" />
                DECISION: NO-GO
              </span>
            )}
            <h2 className="text-base font-semibold text-gray-900">
              Spike S2 Automated Verification & Measurement Report
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleCopyJson}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-white hover:bg-gray-100 border border-gray-200 text-xs font-medium text-gray-700 shadow-sm"
              title="Copy JSON Report"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy JSON'}
            </button>
            <button
              onClick={handleDownloadJson}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-white hover:bg-gray-100 border border-gray-200 text-xs font-medium text-gray-700 shadow-sm"
              title="Download JSON Report"
            >
              <Download className="w-3.5 h-3.5" />
              Download
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-200"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6 text-sm">
          {/* Decision Notes Banner */}
          <div
            className={`p-4 rounded-lg border ${
              isGo
                ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                : 'bg-red-50/70 border-red-200 text-red-950'
            }`}
          >
            <h3 className="font-semibold text-xs uppercase tracking-wider mb-2">Decision Rationale:</h3>
            <ul className="list-disc list-inside space-y-1 text-xs">
              {report.decisionNotes.map((note, idx) => (
                <li key={idx}>{note}</li>
              ))}
            </ul>
          </div>

          {/* Key Metric KPI Cards */}
          <div className="grid grid-cols-4 gap-4">
            <div className="p-4 rounded-lg bg-gray-50 border border-gray-200">
              <span className="text-[11px] font-medium text-gray-500 uppercase tracking-wider">
                Highlight Accuracy
              </span>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-gray-900">
                  {report.accuracy.accuracyPercent}%
                </span>
                <span className="text-xs text-gray-500 font-mono">
                  ({report.accuracy.passedCount}/{report.accuracy.totalEvaluated})
                </span>
              </div>
              <span className="text-[10px] text-emerald-600 font-medium">Threshold: ≥ 98%</span>
            </div>

            <div className="p-4 rounded-lg bg-gray-50 border border-gray-200">
              <span className="text-[11px] font-medium text-gray-500 uppercase tracking-wider">
                300-Page Open Time
              </span>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-gray-900">
                  {doc300?.openTimeMs ?? 'N/A'} ms
                </span>
              </div>
              <span className="text-[10px] text-emerald-600 font-medium">Threshold: &lt; 1,000 ms</span>
            </div>

            <div className="p-4 rounded-lg bg-gray-50 border border-gray-200">
              <span className="text-[11px] font-medium text-gray-500 uppercase tracking-wider">
                Zoom Invariance
              </span>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-gray-900">
                  {report.accuracy.zoomInvariancePercent}%
                </span>
              </div>
              <span className="text-[10px] text-gray-500">Scale factors: 0.75x, 1.0x, 1.5x</span>
            </div>

            <div className="p-4 rounded-lg bg-gray-50 border border-gray-200">
              <span className="text-[11px] font-medium text-gray-500 uppercase tracking-wider">
                Rebuild Invariance
              </span>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-gray-900">
                  {report.accuracy.rebuildInvariancePercent}%
                </span>
              </div>
              <span className="text-[10px] text-gray-500">TextLayer rebuilt from scratch</span>
            </div>
          </div>

          {/* Table 1: Document Performance Metrics */}
          <div>
            <h3 className="font-semibold text-gray-900 text-xs uppercase tracking-wider mb-2.5">
              1. Document Loading & Rendering Benchmarks
            </h3>
            <div className="overflow-x-auto rounded-lg border border-gray-200">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-gray-100 text-gray-600 border-b border-gray-200 font-medium">
                  <tr>
                    <th className="py-2.5 px-3">Document Title</th>
                    <th className="py-2.5 px-3">Pages</th>
                    <th className="py-2.5 px-3">File Size</th>
                    <th className="py-2.5 px-3">Open Time</th>
                    <th className="py-2.5 px-3">1st Page Render</th>
                    <th className="py-2.5 px-3">Heap (Initial)</th>
                    <th className="py-2.5 px-3">Heap (Rendered)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 font-mono text-[11px]">
                  {report.performance.map((p) => (
                    <tr key={p.docId} className="hover:bg-gray-50">
                      <td className="py-2.5 px-3 font-sans font-medium text-gray-900">{p.title}</td>
                      <td className="py-2.5 px-3">{p.pageCount}</td>
                      <td className="py-2.5 px-3">{(p.fileSizeBytes / 1024).toFixed(1)} KB</td>
                      <td className="py-2.5 px-3 font-semibold text-indigo-600">{p.openTimeMs} ms</td>
                      <td className="py-2.5 px-3">{p.firstPageRenderMs} ms</td>
                      <td className="py-2.5 px-3">{p.jsHeapInitialMb ? `${p.jsHeapInitialMb} MB` : 'N/A'}</td>
                      <td className="py-2.5 px-3">{p.jsHeapRenderedMb ? `${p.jsHeapRenderedMb} MB` : 'N/A'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Table 2: 50-Selection Accuracy Breakdown */}
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <h3 className="font-semibold text-gray-900 text-xs uppercase tracking-wider">
                2. 50-Selection Re-Anchoring Accuracy Breakdown
              </h3>
              <div className="flex items-center gap-1 text-xs">
                <span className="text-gray-500 mr-1">Filter:</span>
                {['all', 'monograph', 'scanned', 'rotated-90', 'rotated-270', 'multi-column', 'disambiguation'].map(
                  (cat) => (
                    <button
                      key={cat}
                      onClick={() => setFilterCategory(cat)}
                      className={`px-2 py-0.5 rounded text-[11px] capitalize ${
                        filterCategory === cat
                          ? 'bg-indigo-600 text-white font-medium'
                          : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                      }`}
                    >
                      {cat}
                    </button>
                  )
                )}
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border border-gray-200 max-h-72 overflow-y-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-gray-100 text-gray-600 border-b border-gray-200 font-medium sticky top-0 z-10">
                  <tr>
                    <th className="py-2 px-2.5">ID</th>
                    <th className="py-2 px-2.5">Category</th>
                    <th className="py-2 px-2.5">Doc / Page</th>
                    <th className="py-2 px-2.5">Selected Target String</th>
                    <th className="py-2 px-2.5">Disambiguated</th>
                    <th className="py-2 px-2.5">Max Drift</th>
                    <th className="py-2 px-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 font-mono text-[11px]">
                  {filteredResults.map((r) => (
                    <tr key={r.id} className="hover:bg-gray-50">
                      <td className="py-2 px-2.5 font-bold text-gray-700">{r.id}</td>
                      <td className="py-2 px-2.5 font-sans">
                        <span className="px-1.5 py-0.5 rounded bg-gray-100 text-gray-600 text-[10px]">
                          {r.category}
                        </span>
                      </td>
                      <td className="py-2 px-2.5 text-gray-600">p. {r.pageNumber}</td>
                      <td className="py-2 px-2.5 font-serif max-w-xs truncate text-gray-900" title={r.expectedText}>
                        "{r.expectedText}"
                      </td>
                      <td className="py-2 px-2.5 text-gray-600">
                        {r.contextDisambiguated ? (
                          <span className="text-indigo-600 font-semibold">Yes</span>
                        ) : (
                          <span className="text-gray-400">Unique</span>
                        )}
                      </td>
                      <td className="py-2 px-2.5 text-gray-600">{(r.maxCoordinateDrift * 100).toFixed(2)}%</td>
                      <td className="py-2 px-2.5">
                        {r.status === 'PASS' ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            PASS
                          </span>
                        ) : (
                          <span
                            className="inline-flex items-center gap-1 text-red-700 font-semibold"
                            title={r.failureReason}
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            FAIL
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-gray-200 bg-gray-50 flex items-center justify-between text-xs text-gray-500 font-mono">
          <span>Environment: {report.environment.platform} (dpr: {report.environment.devicePixelRatio})</span>
          <span>Timestamp: {report.environment.timestamp}</span>
        </div>
      </div>
    </div>
  );
};

