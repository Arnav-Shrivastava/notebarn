// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Hybrid Logical Clock (HLC) Implementation
 *
 * Implements Kulkarni et al. HLC algorithm.
 * Guarantees:
 * 1. Strict causal monotonicity (if e1 -> e2 then HLC(e1) < HLC(e2)).
 * 2. Monotonicity even with physical clock skew or backwards clock jumps.
 * 3. Fixed-width hex string serialization that is lexicographically sortable in SQLite.
 */

export interface HLCComponents {
  time: number;       // Physical millisecond timestamp
  counter: number;    // Logical tick counter
  nodeId: string;     // Globally unique node/client identifier
}

export class HybridLogicalClock {
  private lastTime: number = 0;
  private counter: number = 0;
  public readonly nodeId: string;

  constructor(nodeId: string, initialTime?: number) {
    this.nodeId = nodeId;
    this.lastTime = initialTime !== undefined ? initialTime : Date.now();
    this.counter = 0;
  }

  public getLastTime(): number {
    return this.lastTime;
  }

  public getCounter(): number {
    return this.counter;
  }

  /**
   * Generates a new HLC timestamp for a local operation.
   */
  public now(physicalNow?: number): string {
    const now = physicalNow !== undefined ? physicalNow : (this.lastTime > 0 ? this.lastTime : Date.now());
    if (now > this.lastTime) {
      this.lastTime = now;
      this.counter = 0;
    } else {
      this.counter += 1;
    }
    return HybridLogicalClock.format({
      time: this.lastTime,
      counter: this.counter,
      nodeId: this.nodeId,
    });
  }

  /**
   * Updates the local HLC upon receiving an event with a remote HLC timestamp.
   * Guarantees the local clock advances past both the local state and the incoming remote state.
   */
  public receive(remoteHlcStr: string, physicalNow?: number): string {
    const remote = HybridLogicalClock.parse(remoteHlcStr);
    const now = physicalNow !== undefined ? physicalNow : this.lastTime;
    const maxTime = Math.max(this.lastTime, remote.time, now);

    if (maxTime === this.lastTime && maxTime === remote.time) {
      this.counter = Math.max(this.counter, remote.counter) + 1;
    } else if (maxTime === this.lastTime) {
      this.counter += 1;
    } else if (maxTime === remote.time) {
      this.counter = remote.counter + 1;
    } else {
      this.counter = 0;
    }

    this.lastTime = maxTime;

    return HybridLogicalClock.format({
      time: this.lastTime,
      counter: this.counter,
      nodeId: this.nodeId,
    });
  }

  /**
   * Serializes an HLC into a fixed-width lexicographically sortable string.
   * Format: `TTTTTTTTTTTT:CCCC:NODEID`
   * 12 hex chars for time (supports up to year 33658 AD)
   * 4 hex chars for counter (up to 65535 logical events per millisecond)
   */
  public static format(hlc: HLCComponents): string {
    const timeHex = hlc.time.toString(16).padStart(12, '0');
    const counterHex = hlc.counter.toString(16).padStart(4, '0');
    return `${timeHex}:${counterHex}:${hlc.nodeId}`;
  }

  /**
   * Parses an HLC string back into its constituent components.
   */
  public static parse(hlcStr: string): HLCComponents {
    const parts = hlcStr.split(':');
    if (parts.length < 3) {
      throw new Error(`Invalid HLC format: "${hlcStr}"`);
    }
    const time = parseInt(parts[0]!, 16);
    const counter = parseInt(parts[1]!, 16);
    const nodeId = parts.slice(2).join(':');
    return { time, counter, nodeId };
  }

  /**
   * Compares two HLC strings.
   * Returns negative if a < b, positive if a > b, 0 if identical.
   */
  public static compare(a: string, b: string): number {
    if (a === b) return 0;
    return a < b ? -1 : 1;
  }
}
