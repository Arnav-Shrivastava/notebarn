// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

export interface NormalizedRect {
  x: number; // 0..1 ratio of page width
  y: number; // 0..1 ratio of page height
  width: number; // 0..1 ratio of page width
  height: number; // 0..1 ratio of page height
}

export interface TextAnchor {
  exact: string; // The exact selected string
  prefix: string; // Up to 32 chars of preceding text
  suffix: string; // Up to 32 chars of following text
}

export interface Highlight {
  id: string;
  docId: string;
  pageNumber: number; // 1-based page index
  color: string; // color token or CSS color
  normalizedRects: NormalizedRect[];
  textAnchor: TextAnchor;
  createdAt: string;
  source?: 'manual' | 'benchmark';
}

export interface SampleSelectionTarget {
  id: string;
  docId: string;
  pageNumber: number;
  exact: string;
  prefix: string;
  suffix: string;
  category: 'monograph' | 'scanned' | 'rotated-90' | 'rotated-270' | 'multi-column' | 'disambiguation';
  description: string;
}

export interface ReanchorResult {
  id: string;
  docId: string;
  pageNumber: number;
  description: string;
  category: string;
  expectedText: string;
  matchedText: string;
  exactMatch: boolean;
  contextDisambiguated: boolean;
  zoomInvariancePassed: boolean;
  rebuildInvariancePassed: boolean;
  maxCoordinateDrift: number; // in pixels or normalized ratio
  status: 'PASS' | 'FAIL';
  failureReason?: string;
}

export interface DocumentPerformanceMetrics {
  docId: string;
  title: string;
  pageCount: number;
  fileSizeBytes: number;
  openTimeMs: number;
  firstPageRenderMs: number;
  avgPageRenderMs: number;
  jsHeapInitialMb: number;
  jsHeapLoadedMb: number;
  jsHeapRenderedMb: number;
}

export interface BenchmarkReport {
  environment: {
    userAgent: string;
    platform: string;
    devicePixelRatio: number;
    timestamp: string;
  };
  performance: DocumentPerformanceMetrics[];
  accuracy: {
    totalEvaluated: number;
    passedCount: number;
    mismatchCount: number;
    accuracyPercent: number;
    zoomInvariancePercent: number;
    rebuildInvariancePercent: number;
    results: ReanchorResult[];
  };
  decision: 'GO' | 'NO-GO' | 'GO-WITH-CHANGES';
  decisionNotes: string[];
}

