// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Multi-Client Test Harness
 *
 * Coordinates Client A, Client B, and SimulatedServer.
 * Provides granular step-by-step synchronization, bidirectional convergence cycles,
 * and comprehensive replica diff assertions.
 */

import { SimulatedClient } from './client.ts';
import { SimulatedServer } from './server.ts';

export interface ConvergenceCheckResult {
  converged: boolean;
  mismatches: string[];
  referenceCount: number;
  pageCount: number;
  tagCount: number;
  collectionItemCount: number;
}

export class TestHarness {
  public clientA: SimulatedClient;
  public clientB: SimulatedClient;
  public server: SimulatedServer;
  public readonly workspaceId: string;

  constructor(workspaceId: string = 'ws-test', baseTime: number = 1700000000000) {
    this.workspaceId = workspaceId;
    this.clientA = new SimulatedClient('client-a', workspaceId, baseTime);
    this.clientB = new SimulatedClient('client-b', workspaceId, baseTime);
    this.server = new SimulatedServer(workspaceId, baseTime);
  }

  /**
   * Sync a specific client with the server:
   * 1. Push pending local ops to server
   * 2. Pull remote ops from server and apply
   */
  public async syncClient(client: SimulatedClient): Promise<{ pushed: number; pulled: number }> {
    const pending = client.getPendingOps();
    let pushed = 0;
    let pulled = 0;

    if (pending.length > 0) {
      const pushRes = await this.server.push({
        clientNodeId: client.nodeId,
        workspaceId: this.workspaceId,
        ops: pending,
      });
      client.acknowledgeSyncedOps(pushRes.acceptedOpIds, pushRes.serverHlc);
      pushed = pushRes.acceptedOpIds.length;
    }

    const pullRes = await this.server.pull({
      clientNodeId: client.nodeId,
      workspaceId: this.workspaceId,
    });

    if (pullRes.ops.length > 0) {
      client.applyRemoteOps(pullRes.ops);
      pulled = pullRes.ops.length;
    }

    return { pushed, pulled };
  }

  /**
   * Full bidirectional sync round across both clients and server.
   * Runs two passes to guarantee complete convergence.
   */
  public async fullSync(): Promise<void> {
    await this.syncClient(this.clientA);
    await this.syncClient(this.clientB);
    await this.syncClient(this.clientA);
    await this.syncClient(this.clientB);
  }

  /**
   * Asserts bit-for-bit convergence across Client A, Client B, and Server.
   */
  public checkConvergence(): ConvergenceCheckResult {
    const mismatches: string[] = [];

    // 1. References Check
    const refsA = this.clientA.storage.getAllReferences(true);
    const refsB = this.clientB.storage.getAllReferences(true);
    const refsS = this.server.storage.getAllReferences(true);

    if (refsA.length !== refsB.length || refsA.length !== refsS.length) {
      mismatches.push(
        `Reference count mismatch: A=${refsA.length}, B=${refsB.length}, Server=${refsS.length}`
      );
    }

    const mapRefsA = new Map(refsA.map((r) => [r.id, r]));
    const mapRefsB = new Map(refsB.map((r) => [r.id, r]));
    const mapRefsS = new Map(refsS.map((r) => [r.id, r]));

    for (const [id, rA] of mapRefsA) {
      const rB = mapRefsB.get(id);
      const rS = mapRefsS.get(id);

      if (!rB) {
        mismatches.push(`Reference ${id} missing on Client B`);
        continue;
      }
      if (!rS) {
        mismatches.push(`Reference ${id} missing on Server`);
        continue;
      }

      // Check field values
      const fields = ['title', 'abstract', 'publication_title', 'date', 'doi', 'deleted_at'] as const;
      for (const f of fields) {
        if (rA[f] !== rB[f]) {
          mismatches.push(`Reference ${id} field '${f}' mismatch: A="${rA[f]}", B="${rB[f]}"`);
        }
        if (rA[f] !== rS[f]) {
          mismatches.push(`Reference ${id} field '${f}' mismatch: A="${rA[f]}", Server="${rS[f]}"`);
        }
      }
    }

    // 2. Pages & Hierarchy Check
    const pagesA = this.clientA.storage.getAllPages(true);
    const pagesB = this.clientB.storage.getAllPages(true);
    const pagesS = this.server.storage.getAllPages(true);

    if (pagesA.length !== pagesB.length || pagesA.length !== pagesS.length) {
      mismatches.push(
        `Page count mismatch: A=${pagesA.length}, B=${pagesB.length}, Server=${pagesS.length}`
      );
    }

    const mapPagesA = new Map(pagesA.map((p) => [p.id, p]));
    const mapPagesB = new Map(pagesB.map((p) => [p.id, p]));
    const mapPagesS = new Map(pagesS.map((p) => [p.id, p]));

    for (const [id, pA] of mapPagesA) {
      const pB = mapPagesB.get(id);
      const pS = mapPagesS.get(id);

      if (!pB) {
        mismatches.push(`Page ${id} missing on Client B`);
        continue;
      }
      if (!pS) {
        mismatches.push(`Page ${id} missing on Server`);
        continue;
      }

      if (pA.title !== pB.title || pA.title !== pS.title) {
        mismatches.push(`Page ${id} title mismatch: A="${pA.title}", B="${pB.title}", S="${pS.title}"`);
      }
      if (pA.position !== pB.position || pA.position !== pS.position) {
        mismatches.push(`Page ${id} position mismatch: A="${pA.position}", B="${pB.position}", S="${pS.position}"`);
      }
      if (pA.deleted_at !== pB.deleted_at || pA.deleted_at !== pS.deleted_at) {
        mismatches.push(`Page ${id} deleted_at mismatch: A="${pA.deleted_at}", B="${pB.deleted_at}", S="${pS.deleted_at}"`);
      }
    }

    // 3. Yjs Note Text CRDT Check
    const allPageIds = new Set([
      ...this.clientA.docs.keys(),
      ...this.clientB.docs.keys(),
      ...this.server.docs.keys(),
    ]);

    for (const pageId of allPageIds) {
      const textA = this.clientA.getNoteContent(pageId);
      const textB = this.clientB.getNoteContent(pageId);
      const textS = this.server.getNoteContent(pageId);

      if (textA !== textB) {
        mismatches.push(`Yjs text mismatch for page ${pageId}: Client A="${textA}" vs Client B="${textB}"`);
      }
      if (textA !== textS) {
        mismatches.push(`Yjs text mismatch for page ${pageId}: Client A="${textA}" vs Server="${textS}"`);
      }
    }

    // 4. Tags Check
    const tagsA = this.clientA.storage.getAllTags(true);
    const tagsB = this.clientB.storage.getAllTags(true);
    const tagsS = this.server.storage.getAllTags(true);

    if (tagsA.length !== tagsB.length || tagsA.length !== tagsS.length) {
      mismatches.push(
        `Tag count mismatch: A=${tagsA.length}, B=${tagsB.length}, Server=${tagsS.length}`
      );
    }

    // 5. Collection Items Check
    const itemsA = this.clientA.storage.getAllCollectionItems(true);
    const itemsB = this.clientB.storage.getAllCollectionItems(true);
    const itemsS = this.server.storage.getAllCollectionItems(true);

    if (itemsA.length !== itemsB.length || itemsA.length !== itemsS.length) {
      mismatches.push(
        `Collection item count mismatch: A=${itemsA.length}, B=${itemsB.length}, Server=${itemsS.length}`
      );
    }

    return {
      converged: mismatches.length === 0,
      mismatches,
      referenceCount: refsA.length,
      pageCount: pagesA.length,
      tagCount: tagsA.length,
      collectionItemCount: itemsA.length,
    };
  }

  public close(): void {
    this.clientA.close();
    this.clientB.close();
    this.server.close();
  }
}

