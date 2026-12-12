// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

export interface BenchmarkResult {
  approach: 'custom-virtualized' | 'xyflow';
  cardCount: number;
  timeToFirstRenderMs: number;
  averageFps: number;
  minFps: number;
  low1PercentFps: number;
  jsHeapMb?: number;
  domNodeCount: number;
  dragLatencyMs: number;
  timestamp: string;
}

export class FpsMeter {
  private lastTime = 0;
  private frameCount = 0;
  private frameDeltas: number[] = [];
  private isRunning = false;
  private animId: number | null = null;
  private onTick?: (instantFps: number, avgFps: number) => void;

  public start(onTick?: (instantFps: number, avgFps: number) => void) {
    this.isRunning = true;
    this.frameCount = 0;
    this.frameDeltas = [];
    this.lastTime = performance.now();
    this.onTick = onTick;

    const loop = (timestamp: number) => {
      if (!this.isRunning) return;

      const delta = timestamp - this.lastTime;
      this.lastTime = timestamp;

      if (delta > 0 && delta < 1000) {
        this.frameDeltas.push(delta);
        this.frameCount++;
        const instantFps = Math.min(120, Math.round(1000 / delta));
        const avgFps = Math.round((this.frameCount * 1000) / this.frameDeltas.reduce((a, b) => a + b, 0));
        this.onTick?.(instantFps, avgFps);
      }

      this.animId = requestAnimationFrame(loop);
    };

    this.animId = requestAnimationFrame(loop);
  }

  public stop(): {
    averageFps: number;
    minFps: number;
    low1PercentFps: number;
  } {
    this.isRunning = false;
    if (this.animId !== null) {
      cancelAnimationFrame(this.animId);
      this.animId = null;
    }

    if (this.frameDeltas.length === 0) {
      return { averageFps: 0, minFps: 0, low1PercentFps: 0 };
    }

    const totalTime = this.frameDeltas.reduce((sum, d) => sum + d, 0);
    const averageFps = Math.round((this.frameDeltas.length * 1000) / totalTime);

    // Calculate 1% low and min FPS
    const sorted = [...this.frameDeltas].sort((a, b) => b - a); // slowest first
    const worstDelta = sorted[0] || 16.6;
    const minFps = Math.max(1, Math.round(1000 / worstDelta));

    const lowIndex = Math.max(0, Math.floor(sorted.length * 0.01));
    const low1PercentDelta = sorted[lowIndex] || worstDelta;
    const low1PercentFps = Math.max(1, Math.round(1000 / low1PercentDelta));

    return {
      averageFps,
      minFps,
      low1PercentFps,
    };
  }
}

export function getMemoryStats(): { jsHeapMb?: number; domNodeCount: number } {
  let jsHeapMb: number | undefined;
  if (typeof window !== 'undefined' && (window.performance as any)?.memory) {
    const mem = (window.performance as any).memory;
    jsHeapMb = Math.round((mem.usedJSHeapSize / (1024 * 1024)) * 10) / 10;
  }
  const domNodeCount = document.querySelectorAll('*').length;
  return { jsHeapMb, domNodeCount };
}

