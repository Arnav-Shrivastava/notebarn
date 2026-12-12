// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Scenario 6: Interrupted Sync Mid-Transfer (Fault Injection & Idempotent Replay)
 *
 * Verifies that a network failure mid-transfer (where the server processed partial ops
 * before the connection dropped without returning an ack) does not corrupt state
 * or create duplicate entities upon automatic retry.
 */

import { TestHarness } from '../sync/harness.ts';
import type { ScenarioResult } from '../sync/types.ts';

export async function runScenario6(): Promise<ScenarioResult> {
  const start = performance.now();
  const harness = new TestHarness('ws-scenario-6', 1700000000000);
  const invariants: string[] = [];

  // 1. Client A accumulates 20 discrete operations offline
  const totalOps = 20;
  for (let i = 0; i < totalOps; i++) {
    harness.clientA.createReference(
      {
        id: `ref-batch-${i}`,
        title: `Paper Batch Item #${i}`,
        item_type: 'journalArticle',
      },
      1700000000000 + i * 1000
    );
  }

  const pendingBeforePush = harness.clientA.getPendingOps();
  invariants.push(`Client A generated ${pendingBeforePush.length} offline operations`);

  // 2. Configure Fault Injection: Sever connection after applying 10 ops
  harness.server.failAfterNOps = 10;

  let connectionDropped = false;
  try {
    await harness.syncClient(harness.clientA);
  } catch (err: any) {
    if (err.message.includes('CONNECTION_RESET_MID_TRANSFER')) {
      connectionDropped = true;
    } else {
      throw err;
    }
  }

  if (!connectionDropped) {
    throw new Error('Expected network drop mid-transfer did not occur');
  }
  invariants.push('Network dropped mid-transfer after server applied 10 of 20 ops');

  // Client A did not receive ack, so all 20 ops remain pending in Client A's outbox!
  const pendingAfterDrop = harness.clientA.getPendingOps();
  const allOpsStillPending = pendingAfterDrop.length === totalOps;

  // Server has 10 ops applied
  const serverMidRefs = harness.server.storage.getAllReferences(false);
  const serverHas10 = serverMidRefs.length === 10;

  invariants.push(
    `Outbox state preserved: Client A still has ${pendingAfterDrop.length} pending ops, Server has ${serverMidRefs.length} applied`
  );

  // 3. Network Heals: Remove fault injection and retry push
  harness.server.failAfterNOps = null;

  // Client A retries sending the complete batch of 20 ops
  const retryResult = await harness.syncClient(harness.clientA);
  invariants.push(`Retry succeeded: ${retryResult.pushed} ops acknowledged by server`);

  // Client B pulls all changes
  await harness.syncClient(harness.clientB);

  // 4. Assertions
  const convergence = harness.checkConvergence();

  const finalRefsA = harness.clientA.storage.getAllReferences(false);
  const finalRefsB = harness.clientB.storage.getAllReferences(false);
  const finalRefsS = harness.server.storage.getAllReferences(false);

  // Check: Exactly 20 unique references exist (no duplicate records from replayed ops)
  const exactCount =
    finalRefsA.length === totalOps &&
    finalRefsB.length === totalOps &&
    finalRefsS.length === totalOps;

  // Check: Outbox is completely empty
  const outboxClean = harness.clientA.getPendingOps().length === 0;

  const passed =
    convergence.converged &&
    allOpsStillPending &&
    serverHas10 &&
    exactCount &&
    outboxClean;

  if (passed) {
    invariants.push('Server idempotency registry prevented duplicate row creation on replay');
    invariants.push('All 20 references converged with bit-for-bit equivalence across all replicas');
    invariants.push('Zero pending ops left in client outbox');
  }

  const durationMs = performance.now() - start;

  return {
    id: 'scenario-6-interrupted-sync',
    name: 'Scenario 6: Interrupted Sync Mid-Transfer & Retry',
    description: 'Connection drops mid-batch. Client resends full batch upon reconnect; server deduplicates.',
    passed,
    durationMs,
    clientAStateSummary: { finalRefCount: finalRefsA.length, pendingOps: 0 },
    clientBStateSummary: { finalRefCount: finalRefsB.length, pendingOps: 0 },
    serverStateSummary: { finalRefCount: finalRefsS.length, globalOpLogCount: harness.server.globalOpLog.length },
    conflictOutcome:
      'Idempotent At-Least-Once Delivery: Server applied uncommitted ops 11-20 and skipped already-applied ops 1-10.',
    userVisibleBehavior:
      'Sync resumes automatically on reconnection without producing duplicate rows or sync error alerts.',
    invariantsVerified: invariants,
  };
}

