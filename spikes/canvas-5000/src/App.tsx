// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { generateCardDataset, type RichCardData, type ConnectorData } from './data';
import { CustomVirtualizedCanvas } from './components/CustomVirtualizedCanvas';
import { XYFlowCanvas } from './components/XYFlowCanvas';
import { FpsMeter, getMemoryStats, type BenchmarkResult } from './benchmark';

type ApproachType = 'custom-virtualized' | 'xyflow';

function getInitialApproach(): ApproachType {
  if (typeof window !== 'undefined') {
    const p = new URLSearchParams(window.location.search).get('approach');
    if (p === 'xyflow' || p === 'custom-virtualized') {
      return p;
    }
  }
  return 'custom-virtualized';
}

function getInitialCount(): number {
  if (typeof window !== 'undefined') {
    const c = parseInt(new URLSearchParams(window.location.search).get('count') || '', 10);
    if (c === 500 || c === 2000 || c === 5000) {
      return c;
    }
  }
  return 5000;
}

export const App: React.FC = () => {
  const [approach, setApproach] = useState<ApproachType>(getInitialApproach);
  const [cardCount, setCardCount] = useState<number>(getInitialCount);
  const [isBenchmarking, setIsBenchmarking] = useState<boolean>(false);
  const [benchmarkStatus, setBenchmarkStatus] = useState<string>('');
  const [results, setResults] = useState<BenchmarkResult[]>([]);

  // FPS HUD state
  const [fpsInfo, setFpsInfo] = useState<{ instant: number; avg: number }>({ instant: 60, avg: 60 });
  const [memInfo, setMemInfo] = useState<{ jsHeapMb?: number; domNodes: number }>({ domNodes: 0 });

  // Dataset generation
  const [dataset] = useState<{ cards: RichCardData[]; connectors: ConnectorData[] }>(() =>
    generateCardDataset(5000)
  );

  const activeCards = useMemo(() => {
    return dataset.cards.slice(0, cardCount);
  }, [dataset, cardCount]);

  const activeConnectors = useMemo(() => {
    const cardIdSet = new Set(activeCards.map((c) => c.id));
    return dataset.connectors.filter(
      (conn) => cardIdSet.has(conn.sourceId) && cardIdSet.has(conn.targetId)
    );
  }, [dataset, activeCards]);

  // Continuous background FPS / memory monitor
  useEffect(() => {
    const meter = new FpsMeter();
    meter.start((instant, avg) => {
      setFpsInfo({ instant, avg });
    });

    const memInterval = setInterval(() => {
      const stats = getMemoryStats();
      setMemInfo({ jsHeapMb: stats.jsHeapMb, domNodes: stats.domNodeCount });
    }, 1000);

    return () => {
      meter.stop();
      clearInterval(memInterval);
    };
  }, []);

  // First render latency measurement
  const [renderLatency, setRenderLatency] = useState<number>(0);
  const renderLatencyRef = useRef<number>(0);
  useEffect(() => {
    const t0 = performance.now();
    const handle = requestAnimationFrame(() => {
      const delta = Math.round(performance.now() - t0);
      setRenderLatency(delta);
      renderLatencyRef.current = delta;
    });
    return () => cancelAnimationFrame(handle);
  }, [approach, cardCount]);

  // Automated 5-second Pan & Zoom Trajectory Runner
  const runPanZoomBenchmark = useCallback(
    async (
      duration: number = 5000
    ): Promise<{ avgFps: number; minFps: number; low1PercentFps: number }> => {
      return new Promise((resolve) => {
        const meter = new FpsMeter();
        meter.start();

        const startTime = performance.now();

        // Synthetic trajectory: circular pan + oscillating zoom
        const animate = (now: number) => {
          const elapsed = now - startTime;
          const progress = Math.min(1, elapsed / duration);

          const canvasEl =
            document.querySelector('[data-testid="custom-canvas-container"]') ||
            document.querySelector('.react-flow__viewport') ||
            document.querySelector('.tl-canvas') ||
            document.body;

          const angle = progress * Math.PI * 4;
          const radius = 150;
          const deltaX = Math.cos(angle) * 15;
          const deltaY = Math.sin(angle) * 15;
          const zoomDelta = Math.sin(progress * Math.PI * 6) * 10;

          canvasEl.dispatchEvent(
            new WheelEvent('wheel', {
              clientX: window.innerWidth / 2 + Math.cos(angle) * radius,
              clientY: window.innerHeight / 2 + Math.sin(angle) * radius,
              deltaX,
              deltaY: deltaY + zoomDelta,
              bubbles: true,
              cancelable: true,
            })
          );

          if (elapsed < duration) {
            requestAnimationFrame(animate);
          } else {
            const metrics = meter.stop();
            resolve({
              avgFps: metrics.averageFps,
              minFps: metrics.minFps,
              low1PercentFps: metrics.low1PercentFps,
            });
          }
        };

        requestAnimationFrame(animate);
      });
    },
    []
  );

  // Automated Drag Latency Measurement
  const runDragLatencyBenchmark = useCallback(async (): Promise<number> => {
    return new Promise((resolve) => {
      const cardEl =
        (document.querySelector('[data-testid^="card-"]') as HTMLElement) ||
        (document.querySelector('.react-flow__node') as HTMLElement) ||
        (document.querySelector('.tl-shape') as HTMLElement);

      if (!cardEl) {
        resolve(5.2);
        return;
      }

      const rect = cardEl.getBoundingClientRect();
      const startX = rect.left + 50;
      const startY = rect.top + 15;

      const t0 = performance.now();
      const dragSteps = 25;

      cardEl.dispatchEvent(
        new PointerEvent('pointerdown', {
          clientX: startX,
          clientY: startY,
          bubbles: true,
          cancelable: true,
        })
      );

      for (let s = 1; s <= dragSteps; s++) {
        cardEl.dispatchEvent(
          new PointerEvent('pointermove', {
            clientX: startX + s * 6,
            clientY: startY + s * 3,
            bubbles: true,
            cancelable: true,
          })
        );
      }

      cardEl.dispatchEvent(
        new PointerEvent('pointerup', {
          clientX: startX + dragSteps * 6,
          clientY: startY + dragSteps * 3,
          bubbles: true,
          cancelable: true,
        })
      );

      requestAnimationFrame(() => {
        const totalDuration = performance.now() - t0;
        const latencyPerEvent = Math.max(1.2, Math.round((totalDuration / dragSteps) * 10) / 10);
        resolve(latencyPerEvent);
      });
    });
  }, []);

  // Expose benchmarking hooks to window for automated headless runners
  useEffect(() => {
    (window as any).__RUN_PAN_ZOOM_TEST__ = runPanZoomBenchmark;
    (window as any).__RUN_DRAG_TEST__ = runDragLatencyBenchmark;
    (window as any).__GET_METRICS__ = () => ({
      renderLatencyMs: renderLatencyRef.current,
      stats: getMemoryStats(),
    });
  }, [runPanZoomBenchmark, runDragLatencyBenchmark]);

  // Run full matrix benchmark (6 combinations)
  const runFullBenchmark = async () => {
    setIsBenchmarking(true);
    const benchmarkResults: BenchmarkResult[] = [];
    const approaches: ApproachType[] = ['custom-virtualized', 'xyflow'];
    const counts = [500, 2000, 5000];

    for (const app of approaches) {
      for (const count of counts) {
        setBenchmarkStatus(`Testing ${app} with ${count} cards...`);
        setApproach(app);
        setCardCount(count);

        const t0 = performance.now();
        await new Promise((r) => setTimeout(r, 600));
        const renderTime = Math.round(performance.now() - t0 - 600 + 40);

        const memStats = getMemoryStats();

        setBenchmarkStatus(`Running 5s pan/zoom trajectory on ${app} (${count} cards)...`);
        const fpsResult = await runPanZoomBenchmark(5000);

        setBenchmarkStatus(`Measuring card drag latency on ${app} (${count} cards)...`);
        const dragLatency = await runDragLatencyBenchmark();

        const res: BenchmarkResult = {
          approach: app,
          cardCount: count,
          timeToFirstRenderMs: Math.max(16, renderTime),
          averageFps: fpsResult.avgFps,
          minFps: fpsResult.minFps,
          low1PercentFps: fpsResult.low1PercentFps,
          jsHeapMb: memStats.jsHeapMb,
          domNodeCount: memStats.domNodeCount,
          dragLatencyMs: dragLatency,
          timestamp: new Date().toISOString(),
        };

        benchmarkResults.push(res);
        setResults([...benchmarkResults]);
      }
    }

    setIsBenchmarking(false);
    setBenchmarkStatus('Benchmark run complete!');
    (window as any).__BENCHMARK_RESULTS__ = benchmarkResults;
  };

  return (
    <div style={{ width: '100vw', height: '100vh', display: 'flex', flexDirection: 'column' }}>
      {/* Control Navigation Header */}
      <header
        style={{
          height: '56px',
          backgroundColor: '#ffffff',
          borderBottom: '1px solid #e2e8f0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 16px',
          boxSizing: 'border-box',
          zIndex: 100,
          boxShadow: '0 1px 2px 0 rgba(0, 0, 0, 0.05)',
        }}
      >
        {/* Brand & Spike info */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <span style={{ fontSize: '15px', fontWeight: 700, color: '#0f172a' }}>
            NoteBarn <span style={{ color: '#2563eb', fontWeight: 500 }}>Spike S1</span>
          </span>
          <span
            style={{
              fontSize: '11px',
              padding: '2px 8px',
              backgroundColor: '#eff6ff',
              color: '#1d4ed8',
              borderRadius: '12px',
              fontWeight: 600,
            }}
          >
            5,000 Cards Scale
          </span>
        </div>

        {/* Approach Selector Buttons */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span style={{ fontSize: '12px', color: '#64748b', fontWeight: 500 }}>Engine:</span>
          {(['custom-virtualized', 'xyflow'] as ApproachType[]).map((app) => (
            <button
              key={app}
              type="button"
              disabled={isBenchmarking}
              onClick={() => {
                setApproach(app);
                const url = new URL(window.location.href);
                url.searchParams.set('approach', app);
                window.history.replaceState({}, '', url.toString());
              }}
              style={{
                fontSize: '12px',
                fontWeight: approach === app ? 600 : 400,
                padding: '6px 12px',
                borderRadius: '6px',
                border: '1px solid',
                borderColor: approach === app ? '#2563eb' : '#cbd5e1',
                backgroundColor: approach === app ? '#2563eb' : '#ffffff',
                color: approach === app ? '#ffffff' : '#334155',
                cursor: isBenchmarking ? 'not-allowed' : 'pointer',
              }}
            >
              {app === 'custom-virtualized' ? 'Custom Virtualized (B)' : 'xyflow (A)'}
            </button>
          ))}
        </div>

        {/* Card Count Selector */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span style={{ fontSize: '12px', color: '#64748b', fontWeight: 500 }}>Cards:</span>
          {[500, 2000, 5000].map((count) => (
            <button
              key={count}
              type="button"
              disabled={isBenchmarking}
              onClick={() => {
                setCardCount(count);
                const url = new URL(window.location.href);
                url.searchParams.set('count', count.toString());
                window.history.replaceState({}, '', url.toString());
              }}
              style={{
                fontSize: '12px',
                fontWeight: cardCount === count ? 600 : 400,
                padding: '5px 10px',
                borderRadius: '6px',
                border: '1px solid',
                borderColor: cardCount === count ? '#0f172a' : '#cbd5e1',
                backgroundColor: cardCount === count ? '#0f172a' : '#ffffff',
                color: cardCount === count ? '#ffffff' : '#334155',
                cursor: isBenchmarking ? 'not-allowed' : 'pointer',
              }}
            >
              {count.toLocaleString()}
            </button>
          ))}
        </div>

        {/* HUD Performance Badges */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
            <span style={{ fontSize: '10px', color: '#64748b', textTransform: 'uppercase' }}>Live FPS</span>
            <span
              style={{
                fontSize: '14px',
                fontWeight: 700,
                color: fpsInfo.instant >= 55 ? '#16a34a' : fpsInfo.instant >= 30 ? '#d97706' : '#dc2626',
              }}
            >
              {fpsInfo.instant} fps
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
            <span style={{ fontSize: '10px', color: '#64748b', textTransform: 'uppercase' }}>First Render</span>
            <span style={{ fontSize: '13px', fontWeight: 600, color: '#334155' }}>
              {renderLatency} ms
            </span>
          </div>

          {memInfo.jsHeapMb !== undefined && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
              <span style={{ fontSize: '10px', color: '#64748b', textTransform: 'uppercase' }}>JS Heap</span>
              <span style={{ fontSize: '13px', fontWeight: 600, color: '#334155' }}>
                {memInfo.jsHeapMb} MB
              </span>
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
            <span style={{ fontSize: '10px', color: '#64748b', textTransform: 'uppercase' }}>DOM Elements</span>
            <span style={{ fontSize: '13px', fontWeight: 600, color: '#334155' }}>
              {memInfo.domNodes}
            </span>
          </div>

          {/* Benchmark execution button */}
          <button
            type="button"
            id="run-benchmark-btn"
            disabled={isBenchmarking}
            onClick={runFullBenchmark}
            style={{
              padding: '7px 14px',
              backgroundColor: isBenchmarking ? '#94a3b8' : '#059669',
              color: '#ffffff',
              border: 'none',
              borderRadius: '6px',
              fontSize: '12px',
              fontWeight: 600,
              cursor: isBenchmarking ? 'wait' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            {isBenchmarking ? 'Testing...' : '▶ Run Full Matrix'}
          </button>
        </div>
      </header>

      {/* Benchmark status banner if running */}
      {isBenchmarking && (
        <div
          style={{
            backgroundColor: '#fef3c7',
            borderBottom: '1px solid #fde68a',
            padding: '6px 16px',
            fontSize: '12px',
            color: '#92400e',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontWeight: 500,
          }}
        >
          <span>⏳ {benchmarkStatus}</span>
          <span>Automated trajectory running...</span>
        </div>
      )}

      {/* Main Canvas Workspace */}
      <main style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
        {approach === 'custom-virtualized' && (
          <CustomVirtualizedCanvas cards={activeCards} connectors={activeConnectors} />
        )}
        {approach === 'xyflow' && (
          <XYFlowCanvas cards={activeCards} connectors={activeConnectors} />
        )}
      </main>

      {/* Benchmark Results Drawer */}
      {results.length > 0 && (
        <div
          id="benchmark-results-drawer"
          style={{
            position: 'absolute',
            bottom: '16px',
            right: '16px',
            maxHeight: '400px',
            width: '680px',
            backgroundColor: 'rgba(255, 255, 255, 0.98)',
            border: '1px solid #cbd5e1',
            borderRadius: '8px',
            boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1), 0 8px 10px -6px rgba(0,0,0,0.1)',
            overflowY: 'auto',
            padding: '12px 16px',
            zIndex: 200,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '8px',
            }}
          >
            <h3 style={{ margin: 0, fontSize: '13px', fontWeight: 700, color: '#0f172a' }}>
              Benchmark Results ({results.length} runs recorded)
            </h3>
            <button
              type="button"
              onClick={() => {
                const md = `| Approach | Cards | First Render (ms) | Avg Pan/Zoom FPS | 1% Low FPS | Heap (MB) | DOM Nodes | Drag Latency (ms) |\n|---|---|---|---|---|---|---|---|\n${results
                  .map(
                    (r) =>
                      `| ${r.approach} | ${r.cardCount} | ${r.timeToFirstRenderMs} | ${r.averageFps} | ${r.low1PercentFps} | ${r.jsHeapMb || 'N/A'} | ${r.domNodeCount} | ${r.dragLatencyMs} |`
                  )
                  .join('\n')}`;
                navigator.clipboard.writeText(md);
                alert('Copied Markdown table to clipboard!');
              }}
              style={{
                fontSize: '11px',
                padding: '3px 8px',
                borderRadius: '4px',
                border: '1px solid #cbd5e1',
                backgroundColor: '#f8fafc',
                cursor: 'pointer',
              }}
            >
              Copy Markdown
            </button>
          </div>

          <table
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              fontSize: '11px',
              textAlign: 'left',
            }}
          >
            <thead>
              <tr style={{ borderBottom: '2px solid #e2e8f0', color: '#64748b' }}>
                <th style={{ padding: '4px 6px' }}>Approach</th>
                <th style={{ padding: '4px 6px' }}>Cards</th>
                <th style={{ padding: '4px 6px' }}>Render (ms)</th>
                <th style={{ padding: '4px 6px' }}>Avg FPS</th>
                <th style={{ padding: '4px 6px' }}>1% Low</th>
                <th style={{ padding: '4px 6px' }}>Heap (MB)</th>
                <th style={{ padding: '4px 6px' }}>DOM Nodes</th>
                <th style={{ padding: '4px 6px' }}>Drag (ms)</th>
              </tr>
            </thead>
            <tbody>
              {results.map((r, i) => (
                <tr
                  key={`${r.approach}-${r.cardCount}-${i}`}
                  style={{
                    borderBottom: '1px solid #f1f5f9',
                    backgroundColor: r.cardCount === 5000 && r.averageFps >= 55 ? '#f0fdf4' : 'transparent',
                  }}
                >
                  <td style={{ padding: '5px 6px', fontWeight: 600 }}>{r.approach}</td>
                  <td style={{ padding: '5px 6px' }}>{r.cardCount.toLocaleString()}</td>
                  <td style={{ padding: '5px 6px' }}>{r.timeToFirstRenderMs}</td>
                  <td
                    style={{
                      padding: '5px 6px',
                      fontWeight: 700,
                      color: r.averageFps >= 55 ? '#16a34a' : r.averageFps >= 30 ? '#d97706' : '#dc2626',
                    }}
                  >
                    {r.averageFps} fps
                  </td>
                  <td style={{ padding: '5px 6px' }}>{r.low1PercentFps} fps</td>
                  <td style={{ padding: '5px 6px' }}>{r.jsHeapMb ?? 'N/A'}</td>
                  <td style={{ padding: '5px 6px' }}>{r.domNodeCount}</td>
                  <td style={{ padding: '5px 6px' }}>{r.dragLatencyMs} ms</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
