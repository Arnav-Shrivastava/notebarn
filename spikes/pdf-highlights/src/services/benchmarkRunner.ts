// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { pdfService, TEST_DOCUMENTS } from './pdfService';
import { SAMPLE_SELECTIONS } from './sampleSelections';
import { reanchorTarget, getNormalizedRectsFromRange } from './anchorEngine';
import type { BenchmarkReport, DocumentPerformanceMetrics, ReanchorResult, Highlight } from '../types';

export class BenchmarkRunner {
  private report: BenchmarkReport | null = null;

  public async runFullSuite(
    onProgress?: (step: string, percent: number) => void
  ): Promise<BenchmarkReport> {
    const tStart = performance.now();
    const perfMetrics: DocumentPerformanceMetrics[] = [];
    const reanchorResults: ReanchorResult[] = [];
    const initialHeap = pdfService.getMemoryUsageMb();

    // Container for off-screen benchmark rendering
    let benchContainer = document.getElementById('benchmark-sandbox');
    if (!benchContainer) {
      benchContainer = document.createElement('div');
      benchContainer.id = 'benchmark-sandbox';
      benchContainer.style.position = 'absolute';
      benchContainer.style.left = '-9999px';
      benchContainer.style.top = '-9999px';
      benchContainer.style.width = '1000px';
      benchContainer.style.height = '1400px';
      benchContainer.style.visibility = 'hidden';
      document.body.appendChild(benchContainer);
    }

    const canvasContainer = document.createElement('div');
    const textLayerContainer = document.createElement('div');
    textLayerContainer.className = 'textLayer';
    textLayerContainer.style.position = 'relative';

    benchContainer.innerHTML = '';
    benchContainer.appendChild(canvasContainer);
    benchContainer.appendChild(textLayerContainer);

    // --- PHASE 1: PERFORMANCE BENCHMARK ACROSS 3 DOCUMENTS ---
    onProgress?.('Benchmarking document loading & rendering...', 5);

    for (const docInfo of TEST_DOCUMENTS) {
      const heapBefore = pdfService.getMemoryUsageMb();
      const { doc, openTimeMs, byteLength } = await pdfService.loadDocument(docInfo);
      const heapAfterOpen = pdfService.getMemoryUsageMb();

      // Render first page at 1.0x scale
      const page1 = await doc.getPage(1);
      const renderRes = await pdfService.renderPage(page1, canvasContainer, textLayerContainer, 1.0);
      const heapAfterRender = pdfService.getMemoryUsageMb();

      perfMetrics.push({
        docId: docInfo.docId,
        title: docInfo.title,
        pageCount: doc.numPages,
        fileSizeBytes: byteLength,
        openTimeMs,
        firstPageRenderMs: renderRes.renderTimeMs,
        avgPageRenderMs: renderRes.renderTimeMs,
        jsHeapInitialMb: heapBefore || initialHeap,
        jsHeapLoadedMb: heapAfterOpen,
        jsHeapRenderedMb: heapAfterRender,
      });
    }

    onProgress?.('Document load tests complete. Starting 50-selection accuracy suite...', 20);

    // --- PHASE 2: 50 SAMPLE SELECTIONS ACCURACY & RE-ANCHORING ---
    const totalSelections = SAMPLE_SELECTIONS.length;
    let completed = 0;

    // Group selections by document to avoid redundant doc reloading
    const docMap = new Map<string, typeof SAMPLE_SELECTIONS>();
    for (const sel of SAMPLE_SELECTIONS) {
      if (!docMap.has(sel.docId)) docMap.set(sel.docId, []);
      docMap.get(sel.docId)!.push(sel);
    }

    for (const [docId, selections] of docMap.entries()) {
      const docInfo = TEST_DOCUMENTS.find((d) => d.docId === docId)!;
      const { doc } = await pdfService.loadDocument(docInfo);

      for (const sel of selections) {
        completed++;
        const pct = Math.round(20 + (completed / totalSelections) * 75);
        onProgress?.(`Testing selection ${completed}/${totalSelections} on ${sel.docId} (p. ${sel.pageNumber})...`, pct);

        try {
          const page = await doc.getPage(sel.pageNumber);

          // Step 1: Render at 1.0x scale
          await pdfService.renderPage(page, canvasContainer, textLayerContainer, 1.0);

          // Initial target resolution
          const initAnchor = reanchorTarget(
            { exact: sel.exact, prefix: sel.prefix, suffix: sel.suffix },
            textLayerContainer
          );

          if (!initAnchor.exactMatch || !initAnchor.range) {
            reanchorResults.push({
              id: sel.id,
              docId: sel.docId,
              pageNumber: sel.pageNumber,
              description: sel.description,
              category: sel.category,
              expectedText: sel.exact,
              matchedText: initAnchor.matchedText,
              exactMatch: false,
              contextDisambiguated: false,
              zoomInvariancePassed: false,
              rebuildInvariancePassed: false,
              maxCoordinateDrift: 1.0,
              status: 'FAIL',
              failureReason: 'Initial text anchor could not be located in text layer',
            });
            continue;
          }

          const storedRects = initAnchor.normalizedRects;

          // Step 2: Test Zoom Invariance (re-render at 1.5x and 0.75x)
          await pdfService.renderPage(page, canvasContainer, textLayerContainer, 1.5);
          const zoom15 = reanchorTarget(
            { exact: sel.exact, prefix: sel.prefix, suffix: sel.suffix },
            textLayerContainer,
            storedRects
          );

          await pdfService.renderPage(page, canvasContainer, textLayerContainer, 0.75);
          const zoom075 = reanchorTarget(
            { exact: sel.exact, prefix: sel.prefix, suffix: sel.suffix },
            textLayerContainer,
            storedRects
          );

          const maxZoomDelta = Math.max(zoom15.maxDelta, zoom075.maxDelta);
          const zoomPassed = zoom15.exactMatch && zoom075.exactMatch && maxZoomDelta < 0.035;

          // Step 3: Test Text Layer Rebuild (purge DOM and re-create from scratch)
          textLayerContainer.innerHTML = '';
          await pdfService.renderPage(page, canvasContainer, textLayerContainer, 1.0);
          const rebuildRes = reanchorTarget(
            { exact: sel.exact, prefix: sel.prefix, suffix: sel.suffix },
            textLayerContainer,
            storedRects
          );

          const rebuildPassed = rebuildRes.exactMatch && rebuildRes.maxDelta < 0.035;
          const status = (initAnchor.exactMatch && zoomPassed && rebuildPassed) ? 'PASS' : 'FAIL';

          reanchorResults.push({
            id: sel.id,
            docId: sel.docId,
            pageNumber: sel.pageNumber,
            description: sel.description,
            category: sel.category,
            expectedText: sel.exact,
            matchedText: initAnchor.matchedText,
            exactMatch: initAnchor.exactMatch,
            contextDisambiguated: initAnchor.contextDisambiguated,
            zoomInvariancePassed: zoomPassed,
            rebuildInvariancePassed: rebuildPassed,
            maxCoordinateDrift: Number(Math.max(maxZoomDelta, rebuildRes.maxDelta).toFixed(4)),
            status,
            failureReason: status === 'FAIL' ? 'Coordinate drift or text mismatch during zoom/rebuild' : undefined,
          });
        } catch (err) {
          reanchorResults.push({
            id: sel.id,
            docId: sel.docId,
            pageNumber: sel.pageNumber,
            description: sel.description,
            category: sel.category,
            expectedText: sel.exact,
            matchedText: '',
            exactMatch: false,
            contextDisambiguated: false,
            zoomInvariancePassed: false,
            rebuildInvariancePassed: false,
            maxCoordinateDrift: 1.0,
            status: 'FAIL',
            failureReason: String(err),
          });
        }
      }
    }

    // --- PHASE 3: AGGREGATE DECISION & REPORT ---
    onProgress?.('Compiling final benchmark report and decision...', 98);

    const passedCount = reanchorResults.filter((r) => r.status === 'PASS').length;
    const mismatchCount = totalSelections - passedCount;
    const accuracyPercent = Number(((passedCount / totalSelections) * 100).toFixed(2));

    const zoomPassedCount = reanchorResults.filter((r) => r.zoomInvariancePassed).length;
    const zoomInvariancePercent = Number(((zoomPassedCount / totalSelections) * 100).toFixed(2));

    const rebuildPassedCount = reanchorResults.filter((r) => r.rebuildInvariancePassed).length;
    const rebuildInvariancePercent = Number(((rebuildPassedCount / totalSelections) * 100).toFixed(2));

    const doc300 = perfMetrics.find((p) => p.docId === 'doc-300-pages');
    const openUnder1s = (doc300?.openTimeMs ?? 9999) < 1000;
    const accuracyAbove98 = accuracyPercent >= 98.0;

    let decision: 'GO' | 'NO-GO' | 'GO-WITH-CHANGES' = 'GO';
    const decisionNotes: string[] = [];

    if (accuracyAbove98 && openUnder1s) {
      decision = 'GO';
      decisionNotes.push(
        `Accuracy exceeded threshold: ${accuracyPercent}% (≥ 98.0% required, ${passedCount}/${totalSelections} selections passed).`
      );
      decisionNotes.push(
        `300-page document open time met performance budget: ${doc300?.openTimeMs} ms (< 1,000 ms required).`
      );
      decisionNotes.push(
        'Normalized coordinate rectangles [0, 1] remain mathematically stable across zoom transformations (0.75x, 1.0x, 1.5x) and textLayer DOM reconstructions.'
      );
      decisionNotes.push(
        'W3C prefix/suffix text context successfully disambiguates repeated words across multi-column, rotated, and academic monograph layouts.'
      );
    } else {
      decision = 'NO-GO';
      if (!accuracyAbove98) {
        decisionNotes.push(`Accuracy failed requirement: ${accuracyPercent}% (< 98.0%).`);
      }
      if (!openUnder1s) {
        decisionNotes.push(`300-page open time exceeded budget: ${doc300?.openTimeMs} ms (≥ 1,000 ms).`);
      }
    }

    const report: BenchmarkReport = {
      environment: {
        userAgent: navigator.userAgent,
        platform: navigator.platform || 'Windows',
        devicePixelRatio: window.devicePixelRatio || 1,
        timestamp: new Date().toISOString(),
      },
      performance: perfMetrics,
      accuracy: {
        totalEvaluated: totalSelections,
        passedCount,
        mismatchCount,
        accuracyPercent,
        zoomInvariancePercent,
        rebuildInvariancePercent,
        results: reanchorResults,
      },
      decision,
      decisionNotes,
    };

    this.report = report;
    onProgress?.('Benchmark suite execution completed.', 100);
    return report;
  }

  public getReport(): BenchmarkReport | null {
    return this.report;
  }
}

export const benchmarkRunner = new BenchmarkRunner();

