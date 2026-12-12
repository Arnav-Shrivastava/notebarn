// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Simulated Cloudflare Durable Object Server
 *
 * Represents NoteBarn's backend hub: centralizes workspace synchronization,
 * Yjs CRDT document merge, row-level LWW SQLite persistence, and idempotency.
 * Includes fault injection hooks for testing interrupted transfers.
 */

import { HybridLogicalClock } from './hlc.ts';
import { SyncStorage } from './storage.ts';
import { NoteDocument } from './crdt.ts';
import type {
  SyncOp,
  PushRequest,
  PushResponse,
  PullRequest,
  PullResponse,
} from './types.ts';

export class SimulatedServer {
  public readonly workspaceId: string;
  public readonly clock: HybridLogicalClock;
  public readonly storage: SyncStorage;
  public readonly docs: Map<string, NoteDocument> = new Map();
  public readonly globalOpLog: SyncOp[] = [];

  // Fault Injection Flags for Testing
  public isNetworkDown: boolean = false;
  public failAfterNOps: number | null = null;
  public simulatedDelayMs: number = 0;

  constructor(workspaceId: string = 'ws-default', initialTime?: number) {
    this.workspaceId = workspaceId;
    this.clock = new HybridLogicalClock('server-hub', initialTime);
    this.storage = new SyncStorage(':memory:');
  }

  public getOrCreateNoteDoc(pageId: string, initialContent?: string): NoteDocument {
    let doc = this.docs.get(pageId);
    if (!doc) {
      doc = new NoteDocument(pageId, initialContent);
      this.docs.set(pageId, doc);
    }
    return doc;
  }

  public getNoteContent(pageId: string): string {
    const doc = this.docs.get(pageId);
    return doc ? doc.getText() : '';
  }

  /**
   * Process incoming batch of operations from a client.
   * Atomic within the batch, idempotent across retries.
   */
  public async push(req: PushRequest): Promise<PushResponse> {
    if (this.isNetworkDown) {
      throw new Error('NETWORK_TIMEOUT: Server unreachable (simulated partition)');
    }

    if (this.simulatedDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.simulatedDelayMs));
    }

    const acceptedOpIds: string[] = [];
    let opCounter = 0;

    for (const op of req.ops) {
      if (this.failAfterNOps !== null && opCounter >= this.failAfterNOps) {
        // Drop connection abruptly mid-transfer!
        // Server already processed the first N ops, but client receives network error!
        throw new Error(`CONNECTION_RESET_MID_TRANSFER: Network dropped after applying ${opCounter} of ${req.ops.length} ops`);
      }

      this.clock.receive(op.hlc);

      if (op.opType === 'YJS_UPDATE') {
        const doc = this.getOrCreateNoteDoc(op.entityId);
        const updateBytes = NoteDocument.fromBase64(op.value);
        doc.applyUpdate(updateBytes);
      }

      const applied = this.storage.applySyncOp(op, false);
      if (applied) {
        this.globalOpLog.push(op);
      }
      acceptedOpIds.push(op.id);
      opCounter++;
    }

    return {
      acceptedOpIds,
      serverHlc: this.clock.now(this.clock.getLastTime()),
      serverClockTime: this.clock.getLastTime(),
    };
  }

  /**
   * Pull operations that a client has not yet received.
   */
  public async pull(req: PullRequest): Promise<PullResponse> {
    if (this.isNetworkDown) {
      throw new Error('NETWORK_TIMEOUT: Server unreachable (simulated partition)');
    }

    if (this.simulatedDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.simulatedDelayMs));
    }

    const sinceHlc = req.sinceHlc || '000000000000:0000:none';
    const knownOps = new Set(req.knownOpIds || []);

    const filteredOps = this.globalOpLog.filter((op) => {
      // Exclude operations originated by the requesting client
      if (op.clientOrigin === req.clientNodeId) return false;
      // Exclude already known op IDs
      if (knownOps.has(op.id)) return false;
      // Include if strictly greater than sinceHlc or not yet known
      return HybridLogicalClock.compare(op.hlc, sinceHlc) > 0;
    });

    return {
      ops: filteredOps,
      latestHlc: this.clock.now(this.clock.getLastTime()),
      hasMore: false,
    };
  }

  public close(): void {
    this.storage.close();
  }
}
